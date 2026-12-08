"use strict";

import powerbi from "powerbi-visuals-api";

import DataViewCategoryColumn = powerbi.DataViewCategoryColumn;
import DataViewMetadataColumn = powerbi.DataViewMetadataColumn;
import PrimitiveValue = powerbi.PrimitiveValue;

import { valueKey } from "./filters";

/** Valores distintos de uma coluna, numerados na ordem em que chegaram. */
export interface ColumnDict {
    ids: Map<string, number>;
    keys: string[];
    raws: PrimitiveValue[];
}

/** Identifica o conjunto de colunas do visual (muda quando um campo é adicionado, removido ou trocado de espaço). */
export function columnsSignature(categories: DataViewCategoryColumn[]): string {
    return categories
        .map(c => (c.source.queryName || c.source.displayName) + "#" + Object.keys(c.source.roles || {}).join(","))
        .join("|");
}

const INITIAL_CAPACITY = 1024;
let nextId = 1;

/** Mistura de bits (murmur3) para o hash das linhas. */
function mix(h: number, value: number): number {
    let k = Math.imul(value, 0xcc9e2d51);
    k = (k << 15) | (k >>> 17);
    h ^= Math.imul(k, 0x1b873593);
    h = (h << 13) | (h >>> 19);
    return (Math.imul(h, 5) + 0xe6546b64) | 0;
}

function finish(h: number): number {
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    return h ^ (h >>> 16);
}

/**
 * Combinações distintas entre todas as colunas do visual, como o Power BI envia, guardadas
 * de forma compacta: cada valor vira um número (um dicionário por coluna) e cada linha é
 * um número por coluna. Isso permite:
 * - montar a lista de cada filtro (valores distintos de cada coluna, na ordem do Power BI);
 * - filtros em cascata no próprio visual: a lista de um filtro mostra só os valores que
 *   existem junto com o que está marcado nos outros (ex.: só as squads da tribo escolhida);
 * - somar consultas sem repetir linhas (uma consulta repetida não apaga o que já foi lido).
 */
export class RowStore {
    /** Identifica esta leitura (uma consulta nova é outro RowStore, mesmo com as mesmas colunas). */
    public readonly id = nextId++;
    public readonly signature: string;
    public readonly sources: DataViewMetadataColumn[];
    public readonly dicts: ColumnDict[];
    public rowCount = 0;
    /** Muda sempre que entra uma combinação nova. */
    public version = 0;
    /** A leitura terminou (o Power BI não tem mais partes, ou o limite foi atingido). */
    public complete = false;
    /** A leitura parou no limite de combinações (alguma lista pode estar incompleta). */
    public truncated = false;

    private columns: Int32Array[];
    private capacity = INITIAL_CAPACITY;
    /** Tabela de hash das linhas (número da linha + 1; 0 = vazio), para não guardar linhas repetidas. */
    private table = new Int32Array(INITIAL_CAPACITY * 2);
    private cache: DataViewCategoryColumn[] | undefined;

    constructor(categories: DataViewCategoryColumn[]) {
        this.signature = columnsSignature(categories);
        this.sources = categories.map(c => c.source);
        this.dicts = categories.map(() => ({ ids: new Map<string, number>(), keys: [], raws: [] }));
        this.columns = categories.map(() => new Int32Array(this.capacity));
    }

    public get width(): number {
        return this.dicts.length;
    }

    /** Junta uma parte dos dados (mesmas colunas, na mesma ordem). Linhas já conhecidas são ignoradas. */
    public add(categories: DataViewCategoryColumn[]): void {
        const width = this.width;
        if (width === 0 || categories.length !== width) {
            return;
        }
        const values = categories.map(c => c.values);
        const count = values[0]?.length || 0;
        const ids = new Int32Array(width);
        let changed = false;

        for (let r = 0; r < count; r++) {
            let h = 0;
            for (let c = 0; c < width; c++) {
                ids[c] = this.idOf(c, values[c][r]);
                h = mix(h, ids[c]);
            }
            const slot = this.slotOf(finish(h), ids);
            if (this.table[slot] !== 0) {
                continue;
            }
            if (this.rowCount === this.capacity) {
                this.grow();
            }
            for (let c = 0; c < width; c++) {
                this.columns[c][this.rowCount] = ids[c];
            }
            this.rowCount++;
            this.table[slot] = this.rowCount;
            if (this.rowCount * 2 > this.table.length) {
                this.rehash();
            }
            changed = true;
        }
        if (changed) {
            this.version++;
            this.cache = undefined;
        }
    }

    /** Números (ids do dicionário) da coluna em cada linha. */
    public column(index: number): Int32Array {
        return this.columns[index].subarray(0, this.rowCount);
    }

    /** Colunas no mesmo formato do Power BI (usado no modo catálogo, que é pequeno). */
    public categories(): DataViewCategoryColumn[] {
        if (!this.cache) {
            this.cache = this.sources.map((source, c) => {
                const raws = this.dicts[c].raws;
                const ids = this.column(c);
                const values: PrimitiveValue[] = new Array(ids.length);
                for (let r = 0; r < ids.length; r++) {
                    values[r] = raws[ids[r]];
                }
                return { source, values } as DataViewCategoryColumn;
            });
        }
        return this.cache;
    }

    private idOf(column: number, raw: PrimitiveValue): number {
        const dict = this.dicts[column];
        const key = valueKey(raw);
        let id = dict.ids.get(key);
        if (id === undefined) {
            id = dict.keys.length;
            dict.ids.set(key, id);
            dict.keys.push(key);
            dict.raws.push(raw);
        }
        return id;
    }

    /** Posição da linha na tabela de hash: a da linha igual já guardada, ou a vaga onde ela entra. */
    private slotOf(hash: number, ids: Int32Array): number {
        const mask = this.table.length - 1;
        let slot = hash & mask;
        for (;;) {
            const stored = this.table[slot];
            if (stored === 0 || this.rowEquals(stored - 1, ids)) {
                return slot;
            }
            slot = (slot + 1) & mask;
        }
    }

    private rowEquals(row: number, ids: Int32Array): boolean {
        for (let c = 0; c < ids.length; c++) {
            if (this.columns[c][row] !== ids[c]) {
                return false;
            }
        }
        return true;
    }

    private rehash(): void {
        const table = new Int32Array(this.table.length * 2);
        const mask = table.length - 1;
        for (let r = 0; r < this.rowCount; r++) {
            let h = 0;
            for (let c = 0; c < this.columns.length; c++) {
                h = mix(h, this.columns[c][r]);
            }
            let slot = finish(h) & mask;
            while (table[slot] !== 0) {
                slot = (slot + 1) & mask;
            }
            table[slot] = r + 1;
        }
        this.table = table;
    }

    private grow(): void {
        this.capacity *= 2;
        this.columns = this.columns.map(old => {
            const next = new Int32Array(this.capacity);
            next.set(old);
            return next;
        });
    }
}
