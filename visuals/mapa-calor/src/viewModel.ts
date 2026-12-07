"use strict";

// Modelo de dados do Mapa de Calor: lê a matriz do Power BI (Linhas em hierarquia, Colunas = períodos)
// e monta a tabela que é desenhada: colunas (períodos × medidas, Total, Resumo), linhas visíveis
// (hierarquia aberta ou fechada, ordenação) e a escala de cor de cada célula. Sem DOM: testado com Jest.

import powerbi from "powerbi-visuals-api";

import DataViewMatrix = powerbi.DataViewMatrix;
import DataViewMatrixNode = powerbi.DataViewMatrixNode;
import DataViewMetadataColumn = powerbi.DataViewMetadataColumn;
import PrimitiveValue = powerbi.PrimitiveValue;

export const MAX_ROWS = 1000;
export const MAX_MEMBERS = 60;

export type Cell = PrimitiveValue | null;
export type MultiMode = "auto" | "side" | "switch";
export type Scope = "table" | "row" | "column";
export type SortDir = "desc" | "asc";

export interface ColumnMember {
    index: number;
    key: string;
    label: string;
    /** Rótulos do caminho (ex.: ["2026", "nov"]). */
    path: string[];
    groupKey: string;
    groupLabel: string;
    node: DataViewMatrixNode;
    /** Nós de cima (ex.: o ano), para a identidade da seleção. */
    parents: DataViewMatrixNode[];
}

export interface RowNode {
    key: string;
    label: string;
    level: number;
    path: string[];
    node: DataViewMatrixNode;
    parents: DataViewMatrixNode[];
    children: RowNode[];
    /** values[medida][período]; sem Colunas, um só período. */
    values: Cell[][];
    /** Total da linha em todos os períodos, por medida (subtotal de colunas do Power BI). */
    totals: Cell[];
    /** Medidas de Resumo, avaliadas na linha inteira. */
    summary: Cell[];
    /** Dicas: tips[medida][período] e tipTotals[medida]. */
    tips: Cell[][];
    tipTotals: Cell[];
    isGrandTotal: boolean;
}

export interface HmData {
    rows: RowNode[];
    grandTotal?: RowNode;
    members: ColumnMember[];
    hasColumns: boolean;
    columnLevels: number;
    measures: DataViewMetadataColumn[];
    summaries: DataViewMetadataColumn[];
    tooltips: DataViewMetadataColumn[];
    rowLevels: number;
    rowName: string;
    columnName: string;
    truncated: { rows: boolean; members: boolean };
}

export interface ReadResult {
    data?: HmData;
    missing: string[];
}

export type LabelOf = (value: PrimitiveValue | undefined, source: DataViewMetadataColumn | undefined) => string;

const SEP = "\u001f";

export function toNumber(value: Cell | undefined): number | null {
    if (value === null || value === undefined || value === "" || typeof value === "boolean" || value instanceof Date) {
        return null;
    }
    const n = typeof value === "number" ? value : Number(value);
    return isFinite(n) ? n : null;
}

function keyOf(value: PrimitiveValue | undefined): string {
    return value instanceof Date ? "d" + value.getTime() : String(value);
}

function nodeValue(node: DataViewMatrixNode): PrimitiveValue | undefined {
    return node.levelValues?.[0]?.value ?? node.value;
}

function hasValues(node: DataViewMatrixNode | undefined): boolean {
    return !!node?.values && Object.keys(node.values).length > 0;
}

export function readMatrix(matrix: DataViewMatrix | undefined, labelOf: LabelOf): ReadResult {
    const sources = matrix?.valueSources || [];
    const rowRoot = matrix?.rows?.root;
    const rowLevels = matrix?.rows?.levels || [];
    const missing: string[] = [];
    if (!rowRoot || rowLevels.length === 0) {
        missing.push("rows");
    }
    if (!sources.some(s => !!s.roles?.["values"])) {
        missing.push("values");
    }
    if (!matrix || missing.length) {
        return { missing };
    }

    // ---- colunas da matriz: períodos (folhas), subtotal geral e medidas
    const colLevels = matrix.columns?.levels || [];
    const lastIsMeasure = colLevels.length > 0 && !!colLevels[colLevels.length - 1].sources?.[0]?.isMeasure;
    const memberLevels = lastIsMeasure ? colLevels.length - 1 : colLevels.length;
    const leafIndex = new Map<string, number>();
    const allMembers: ColumnMember[] = [];
    let leafCounter = 0;
    let ignored = 0;
    const walk = (node: DataViewMatrixNode, group: string, path: string[], keys: string[], parents: DataViewMatrixNode[]): void => {
        const children = node.children || [];
        if (children.length === 0) {
            const isMeasureLeaf = lastIsMeasure && node.level === colLevels.length - 1;
            const measure = isMeasureLeaf ? (node.levelValues?.[0]?.levelSourceIndex ?? node.levelSourceIndex ?? 0) : 0;
            leafIndex.set(group + SEP + measure, leafCounter++);
            return;
        }
        for (const child of children) {
            const level = child.level ?? 0;
            if (level >= memberLevels) {
                walk(child, group, path, keys, parents);
                continue;
            }
            if (child.isSubtotal) {
                // Subtotal geral (nível de cima) = coluna Total; subtotais intermediários (ex.: do ano) não são usados.
                walk(child, level === 0 ? "#total" : "#ignore" + ignored++, path, keys, parents);
                continue;
            }
            const value = nodeValue(child);
            const source = colLevels[level]?.sources?.[child.levelValues?.[0]?.levelSourceIndex ?? 0];
            const nextPath = path.concat(labelOf(value, source));
            const nextKeys = keys.concat(keyOf(value));
            if (level === memberLevels - 1) {
                const member: ColumnMember = {
                    index: allMembers.length,
                    key: nextKeys.join(SEP),
                    label: nextPath[nextPath.length - 1],
                    path: nextPath,
                    groupKey: nextKeys.slice(0, -1).join(SEP),
                    groupLabel: nextPath.slice(0, -1).join(" "),
                    node: child,
                    parents
                };
                allMembers.push(member);
                walk(child, "m" + member.index, nextPath, nextKeys, parents);
            } else {
                walk(child, group, nextPath, nextKeys, parents.concat(child));
            }
        }
    };
    if (matrix.columns?.root) {
        walk(matrix.columns.root, "", [], [], []);
    }
    if (leafIndex.size === 0) {
        sources.forEach((_, i) => leafIndex.set(SEP + i, i));
    }
    const members = allMembers.slice(0, MAX_MEMBERS);
    const hasColumns = memberLevels > 0 && members.length > 0;

    const measuresFor = (role: string): number[] => sources.map((_, i) => i).filter(i => !!sources[i].roles?.[role]);
    const valueMeasures = measuresFor("values");
    const summaryMeasures = measuresFor("summary");
    const tipMeasures = measuresFor("tooltips");

    const cellOf = (node: DataViewMatrixNode | undefined, group: string, measure: number): Cell => {
        const j = leafIndex.get(group + SEP + measure);
        const v = j === undefined ? undefined : node?.values?.[j]?.value;
        return v === undefined ? null : v;
    };
    /** Valor na linha inteira (todos os períodos): subtotal de colunas ou, sem Colunas, a própria célula. */
    const whole = (node: DataViewMatrixNode | undefined, measure: number): Cell => {
        if (leafIndex.has("#total" + SEP + measure)) {
            return cellOf(node, "#total", measure);
        }
        if (leafIndex.has(SEP + measure)) {
            return cellOf(node, "", measure);
        }
        return null;
    };
    const fill = (target: RowNode, source: DataViewMatrixNode | undefined): void => {
        target.values = valueMeasures.map(m => (hasColumns ? members.map(mb => cellOf(source, "m" + mb.index, m)) : [whole(source, m)]));
        target.totals = valueMeasures.map(m => whole(source, m));
        target.summary = summaryMeasures.map(m => whole(source, m));
        target.tips = tipMeasures.map(m => (hasColumns ? members.map(mb => cellOf(source, "m" + mb.index, m)) : [whole(source, m)]));
        target.tipTotals = tipMeasures.map(m => whole(source, m));
    };

    // ---- linhas: hierarquia (valores do pai no próprio nó ou no subtotal dele)
    let count = 0;
    let truncatedRows = false;
    const build = (node: DataViewMatrixNode, level: number, path: string[], keys: string[], parents: DataViewMatrixNode[]): RowNode[] => {
        const out: RowNode[] = [];
        for (const child of node.children || []) {
            if (child.isSubtotal) {
                continue;
            }
            if (count >= MAX_ROWS) {
                truncatedRows = true;
                break;
            }
            count++;
            const value = nodeValue(child);
            const source = rowLevels[level]?.sources?.[child.levelValues?.[0]?.levelSourceIndex ?? 0];
            const label = labelOf(value, source);
            const nextKeys = keys.concat(keyOf(value));
            const row: RowNode = {
                key: nextKeys.join(SEP), label, level, path: path.concat(label), node: child, parents,
                children: [], values: [], totals: [], summary: [], tips: [], tipTotals: [], isGrandTotal: false
            };
            const kids = (child.children || []).filter(c => !c.isSubtotal);
            if (kids.length && level < rowLevels.length - 1) {
                row.children = build(child, level + 1, row.path, nextKeys, parents.concat(child));
                const subtotal = (child.children || []).find(c => c.isSubtotal);
                fill(row, hasValues(child) ? child : subtotal);
            } else {
                fill(row, child);
            }
            out.push(row);
        }
        return out;
    };
    const rows = build(rowRoot!, 0, [], [], []);
    const rootSubtotal = (rowRoot!.children || []).find(c => c.isSubtotal);
    let grandTotal: RowNode | undefined;
    const totalSource = hasValues(rootSubtotal) ? rootSubtotal : hasValues(rowRoot) ? rowRoot : undefined;
    if (totalSource) {
        grandTotal = {
            key: "#grand", label: "", level: 0, path: [], node: totalSource, parents: [], children: [],
            values: [], totals: [], summary: [], tips: [], tipTotals: [], isGrandTotal: true
        };
        fill(grandTotal, totalSource);
    }
    return {
        missing: [],
        data: {
            rows,
            grandTotal,
            members,
            hasColumns,
            columnLevels: memberLevels,
            measures: valueMeasures.map(m => sources[m]),
            summaries: summaryMeasures.map(m => sources[m]),
            tooltips: tipMeasures.map(m => sources[m]),
            rowLevels: rowLevels.length,
            rowName: rowLevels.map(l => l.sources?.[0]?.displayName || "").filter(Boolean).join(" › "),
            columnName: colLevels.slice(0, memberLevels).map(l => l.sources?.[0]?.displayName || "").filter(Boolean).join(" › "),
            truncated: { rows: truncatedRows, members: allMembers.length > members.length }
        }
    };
}

// ------------------------------------------------------------------ tabela

export type ColumnKind = "value" | "total" | "summary";

export interface TableColumn {
    key: string;
    kind: ColumnKind;
    /** Medida (posição em measures ou summaries). */
    measure: number;
    /** Período (posição em members); -1 no Total, no Resumo e sem Colunas. */
    member: number;
    label: string;
    /** Rótulo do grupo do cabeçalho (ex.: o ano, ou o período quando há várias medidas lado a lado). */
    group: string;
    groupKey: string;
}

/** Chave de ordenação da primeira coluna (rótulos das linhas). */
export const LABEL_COLUMN = "#label";

export interface VisibleRow {
    row: RowNode;
    depth: number;
    expandable: boolean;
    expanded: boolean;
}

export interface TableOptions {
    multi: MultiMode;
    metric: number;
    showTotal: boolean;
    /** Linhas abertas e fechadas pelo usuário (chave → aberta?). */
    expanded: Map<string, boolean>;
    /** Níveis abertos ao abrir o visual: 0 = tudo aberto; 1 = só o primeiro nível; 2 = primeiro e segundo; … */
    openLevel: number;
    sort?: { column: string; dir: SortDir };
}

export interface HmTable {
    columns: TableColumn[];
    rows: VisibleRow[];
    /** Medidas que o seletor alterna (vazio = sem seletor). */
    switchable: DataViewMetadataColumn[];
    metric: number;
    /** Há grupos no cabeçalho (2 linhas de cabeçalho). */
    grouped: boolean;
}

export function cellValue(row: RowNode, column: TableColumn): Cell {
    if (column.kind === "summary") {
        return row.summary[column.measure] ?? null;
    }
    if (column.kind === "total") {
        return row.totals[column.measure] ?? null;
    }
    return row.values[column.measure]?.[Math.max(0, column.member)] ?? null;
}

/** Colunas da tabela e linhas visíveis a partir das escolhas do usuário. */
export function buildTable(data: HmData, options: TableOptions): HmTable {
    const measureCount = data.measures.length;
    const side = options.multi === "side" || (options.multi === "auto" && !data.hasColumns);
    const switching = measureCount > 1 && !side;
    const metric = switching ? Math.max(0, Math.min(measureCount - 1, options.metric)) : 0;
    const active = switching ? [metric] : data.measures.map((_, i) => i);
    const columns: TableColumn[] = [];
    if (data.hasColumns) {
        const byMeasure = active.length > 1;
        for (const member of data.members) {
            for (const m of active) {
                columns.push({
                    key: `v:${m}:${member.key}`, kind: "value", measure: m, member: member.index,
                    label: byMeasure ? data.measures[m].displayName : member.label,
                    group: byMeasure ? member.path.join(" ") : member.groupLabel,
                    groupKey: byMeasure ? member.key : member.groupKey
                });
            }
        }
        if (options.showTotal) {
            for (const m of active) {
                columns.push({
                    key: `t:${m}`, kind: "total", measure: m, member: -1,
                    label: byMeasure ? data.measures[m].displayName : "", group: byMeasure ? "#total" : "", groupKey: byMeasure ? "#total" : ""
                });
            }
        }
    } else {
        for (const m of active) {
            columns.push({ key: `v:${m}`, kind: "value", measure: m, member: -1, label: data.measures[m].displayName, group: "", groupKey: "" });
        }
    }
    data.summaries.forEach((s, i) => columns.push({ key: `s:${i}`, kind: "summary", measure: i, member: -1, label: s.displayName, group: "", groupKey: "" }));

    const sort = options.sort;
    const sortColumn = sort ? columns.find(c => c.key === sort.column) : undefined;
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
    const ordered = (list: RowNode[]): RowNode[] => {
        if (!sort) {
            return list;
        }
        const dir = sort.dir === "asc" ? 1 : -1;
        if (sort.column === LABEL_COLUMN) {
            return list.slice().sort((a, b) => collator.compare(a.label, b.label) * dir);
        }
        if (!sortColumn) {
            return list;
        }
        return list.slice().sort((a, b) => {
            const va = toNumber(cellValue(a, sortColumn));
            const vb = toNumber(cellValue(b, sortColumn));
            if (va === null && vb === null) {
                return 0;
            }
            if (va === null) {
                return 1;
            }
            if (vb === null) {
                return -1;
            }
            return (va - vb) * dir;
        });
    };
    const rows: VisibleRow[] = [];
    const visit = (list: RowNode[], depth: number): void => {
        for (const row of ordered(list)) {
            const expandable = row.children.length > 0;
            const saved = options.expanded.get(row.key);
            const expanded = expandable && (saved ?? (options.openLevel <= 0 || depth + 1 < options.openLevel));
            rows.push({ row, depth, expandable, expanded });
            if (expanded) {
                visit(row.children, depth + 1);
            }
        }
    };
    visit(data.rows, 0);
    const grouped = columns.some(c => c.group !== "");
    return { columns, rows, switchable: switching ? data.measures : [], metric, grouped };
}

// ------------------------------------------------------------------ escala de cor

export interface Domain {
    min: number;
    max: number;
}

/** Todas as linhas (abertas ou não), por nível da hierarquia. */
function rowsByDepth(data: HmData): RowNode[][] {
    const out: RowNode[][] = [];
    const visit = (list: RowNode[]): void => {
        for (const row of list) {
            (out[row.level] = out[row.level] || []).push(row);
            visit(row.children);
        }
    };
    visit(data.rows);
    return out;
}

/**
 * Faixa de valores de cada célula para a cor e as barras.
 * - Tabela inteira: por medida e por nível da hierarquia (pais com pais, filhos com filhos: os subtotais
 *   não apagam o resto). Conta todas as linhas, abertas ou não: abrir um grupo não muda as cores.
 * - Por linha: os períodos da linha, por medida.
 * - Por coluna: a coluna, por nível.
 * Total e Resumo têm sempre escala própria (a coluna, por nível).
 */
export function domainFor(data: HmData, table: HmTable, scope: Scope): (row: RowNode, column: TableColumn) => Domain | undefined {
    const cache = new Map<string, Domain | undefined>();
    const byDepth = rowsByDepth(data);
    const extend = (d: Domain | undefined, v: number | null): Domain | undefined => {
        if (v === null) {
            return d;
        }
        return d ? { min: Math.min(d.min, v), max: Math.max(d.max, v) } : { min: v, max: v };
    };
    const valueColumns = (measure: number): TableColumn[] => table.columns.filter(c => c.kind === "value" && c.measure === measure);
    return (row, column) => {
        const own = column.kind !== "value" || scope === "column";
        const key = own ? `col|${column.key}|${row.level}`
            : scope === "row" ? `row|${row.key}|${column.measure}`
            : `tab|${column.measure}|${row.level}`;
        if (cache.has(key)) {
            return cache.get(key);
        }
        let d: Domain | undefined;
        const peers = byDepth[row.level] || [row];
        if (own) {
            for (const r of peers) {
                d = extend(d, toNumber(cellValue(r, column)));
            }
        } else if (scope === "row") {
            for (const c of valueColumns(column.measure)) {
                d = extend(d, toNumber(cellValue(row, c)));
            }
        } else {
            const columns = valueColumns(column.measure);
            for (const r of peers) {
                for (const c of columns) {
                    d = extend(d, toNumber(cellValue(r, c)));
                }
            }
        }
        cache.set(key, d);
        return d;
    };
}

/** Posição de um valor na escala: 0..1 (sequencial) ou −1..1 (divergente, com o zero no meio). */
export function scalePosition(value: number, domain: Domain, diverging: boolean): number {
    if (diverging) {
        const extent = Math.max(Math.abs(domain.min), Math.abs(domain.max));
        return extent > 0 ? Math.max(-1, Math.min(1, value / extent)) : 0;
    }
    const span = domain.max - domain.min;
    return span > 0 ? Math.max(0, Math.min(1, (value - domain.min) / span)) : 0.5;
}
