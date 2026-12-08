"use strict";

// Vários campos em Linhas ou Colunas: aninhados (hierarquia, como sempre) ou um por vez, com botões no
// visual para alternar, como um parâmetro de campo. A troca usa o drill do Power BI ("ir para o próximo
// nível" e "subir"), que refaz a consulta só com o campo escolhido: totais e medidas não aditivas saem
// certos. Aqui fica só a lógica (sem host nem DOM), testada com Jest.

import powerbi from "powerbi-visuals-api";

import DataViewHierarchyLevel = powerbi.DataViewHierarchyLevel;

export type FieldRole = "rows" | "columns";
export type FieldMode = "nested" | "switch";

/** Campo de um papel: nome da consulta (identidade) e nome exibido. */
export interface FieldName {
    q: string;
    n: string;
}

/** Tipos de drill (os mesmos valores de powerbi.DrillType). */
export const DRILL_UP = 1;
export const DRILL_DOWN = 2;
export const DRILL_NEXT = 3;
export type DrillStep = typeof DRILL_UP | typeof DRILL_DOWN | typeof DRILL_NEXT;

/** Campos presentes nos níveis da matriz (sem o nível das medidas, que fica por último nas colunas). */
export function levelFields(levels: DataViewHierarchyLevel[] | undefined): FieldName[] {
    const out: FieldName[] = [];
    for (const level of levels || []) {
        const source = level.sources?.[0];
        if (!source || source.isMeasure) {
            continue;
        }
        out.push({ q: source.queryName || source.displayName || "", n: source.displayName || "" });
    }
    return out;
}

/**
 * Campos do papel nos metadados, na ordem do campo (`rolesIndex`). Com o drill ligado, o Power BI pode mandar
 * só os campos da consulta; quando vêm mais campos que os da consulta, a lista dos metadados é a completa.
 */
export function roleFields(columns: powerbi.DataViewMetadataColumn[] | undefined, role: string): FieldName[] {
    const list = (columns || []).filter(c => !!c.roles?.[role] && !c.isMeasure);
    // `rolesIndex` (posição no campo) vem do Power BI, mas não está nos tipos da API.
    const order = (c: powerbi.DataViewMetadataColumn): number =>
        (c as { rolesIndex?: Record<string, number[]> }).rolesIndex?.[role]?.[0] ?? Number.MAX_SAFE_INTEGER;
    const seen = new Set<string>();
    return list
        .map((c, i) => ({ c, i }))
        .sort((a, b) => order(a.c) - order(b.c) || a.i - b.i)
        .map(({ c }) => ({ q: c.queryName || c.displayName || "", n: c.displayName || "" }))
        .filter(f => (seen.has(f.q) ? false : (seen.add(f.q), true)));
}

/**
 * O último passo levou aonde devia? "Próximo nível" leva ao campo seguinte ao último ativo; "subir" (de um
 * campo só) leva ao anterior. Se não, a lista de campos está velha (campo removido, trocado ou reordenado).
 */
export function stepLanded(step: DrillStep, before: number[], after: number[] | undefined): boolean {
    if (!after || !after.length || !before.length) {
        return false;
    }
    if (step === DRILL_NEXT) {
        return after.length === 1 && after[0] === before[before.length - 1] + 1;
    }
    if (step === DRILL_UP && before.length === 1) {
        return after.length === 1 && after[0] === before[0] - 1;
    }
    return true;
}

/** Lista salva no relatório (texto JSON); qualquer coisa inválida vira lista vazia. */
export function parseFields(text: unknown): FieldName[] {
    if (typeof text !== "string" || !text) {
        return [];
    }
    try {
        const list = JSON.parse(text);
        return Array.isArray(list)
            ? list.filter(f => f && typeof f.q === "string" && typeof f.n === "string").map(f => ({ q: f.q, n: f.n }))
            : [];
    } catch {
        return [];
    }
}

export function sameFields(a: FieldName[], b: FieldName[]): boolean {
    return a.length === b.length && a.every((f, i) => f.q === b[i].q && f.n === b[i].n);
}

/** Posição de cada campo ativo na lista completa; `undefined` se algum não está nela (lista velha). */
export function activeIndexes(all: FieldName[], active: FieldName[]): number[] | undefined {
    const out: number[] = [];
    for (const f of active) {
        const i = all.findIndex(a => a.q === f.q);
        if (i < 0) {
            return undefined;
        }
        out.push(i);
    }
    return out;
}

export interface RoleDrill {
    mode: FieldMode;
    /** Todos os campos do papel, na ordem do campo (aprendidos com o drill desligado). */
    all: FieldName[];
    /** Campos na consulta atual. */
    active: FieldName[];
    /** Operações de drill possíveis agora (metadata.dataRoles.drillableRoles). */
    ops: number[];
    /** Campo pedido pelos botões (posição em `all`). */
    target?: number;
}

export interface DrillPlan {
    /** Próximo passo de drill (um por atualização). */
    step?: DrillStep;
    /** A lista de campos está velha (campo novo ou trocado): reaprender com o drill desligado. */
    stale?: boolean;
    /** Chegou ao pedido (ou não dá para chegar): o pedido pode ser esquecido. */
    done?: boolean;
}

/**
 * Próximo passo para o papel ficar como deve:
 * - aninhado: todos os campos abertos (sobe até o primeiro e expande até o último);
 * - um por vez: só o campo pedido (sobe ou vai para o próximo nível, um passo por vez). Sem pedido, aceita o
 *   estado atual (inclusive um nível expandido pelos botões de drill do Power BI).
 */
export function planDrill(r: RoleDrill): DrillPlan {
    if (r.active.length === 0) {
        return { done: true };
    }
    const idx = activeIndexes(r.all, r.active);
    if (!idx) {
        return { stale: true };
    }
    const can = (op: number): boolean => r.ops.includes(op);
    const last = idx[idx.length - 1];
    // No último campo conhecido e o Power BI ainda oferece descer: há campos que a lista não tem.
    if (last === r.all.length - 1 && (can(DRILL_DOWN) || can(DRILL_NEXT))) {
        return { stale: true };
    }
    if (r.mode === "nested" || r.all.length <= 1) {
        if (idx[0] > 0 && can(DRILL_UP)) {
            return { step: DRILL_UP };
        }
        if (idx.length < r.all.length && can(DRILL_DOWN)) {
            return { step: DRILL_DOWN };
        }
        return { done: true };
    }
    const target = r.target;
    if (target === undefined) {
        return { done: true };
    }
    if (idx.length > 1) {
        // Expandido: fica assim se o campo de cima é o pedido; senão recolhe antes de andar.
        return idx[0] === target ? { done: true } : can(DRILL_UP) ? { step: DRILL_UP } : { done: true };
    }
    const current = idx[0];
    if (current < target && can(DRILL_NEXT)) {
        return { step: DRILL_NEXT };
    }
    if (current > target && can(DRILL_UP)) {
        return { step: DRILL_UP };
    }
    return { done: true };
}

/** Campo mostrado nos botões: o pedido (enquanto o drill anda) ou o de cima da consulta atual. */
export function shownField(r: RoleDrill): number {
    if (r.target !== undefined) {
        return r.target;
    }
    const idx = activeIndexes(r.all, r.active);
    return idx && idx.length ? idx[0] : 0;
}
