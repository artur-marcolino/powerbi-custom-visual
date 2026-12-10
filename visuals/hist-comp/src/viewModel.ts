"use strict";

// Modelo de dados do Histórico Comparativo: lê a matriz do Power BI (Eixo nas linhas, Legenda nas colunas)
// e monta a vista (o que é desenhado) a partir das escolhas do usuário: medida ativa, Mensal / Acumulado,
// séries escondidas na legenda e ordenação. Sem DOM: testado com Jest.

import powerbi from "powerbi-visuals-api";

import { runningTotal } from "../../common/src/variation";

import DataViewMatrix = powerbi.DataViewMatrix;
import DataViewMatrixNode = powerbi.DataViewMatrixNode;
import DataViewMetadataColumn = powerbi.DataViewMetadataColumn;
import PrimitiveValue = powerbi.PrimitiveValue;

export const MAX_CATEGORIES = 400;
export const MAX_MEMBERS = 30;

export type SeriesKind = "column" | "comparison" | "line" | "indicator" | "tooltip" | "milestone" | "average";
export type ColumnMode = "stack" | "group" | "switch" | "pick";
/** Várias medidas escolhidas no seletor: lado a lado, empilhadas, ou a 1ª em colunas e as outras em linha (escala própria). */
export type PickCombine = "auto" | "group" | "stack" | "lines";
export type LegendMode = "stack" | "group";
export type ResetMode = "auto" | "never";
export type SortMode = "model" | "desc" | "asc";

export interface AxisCategory {
    index: number;
    /** Chave estável (valores do caminho), para lembrar estado entre atualizações. */
    key: string;
    /** Rótulo do nível de baixo (ex.: "nov"). */
    label: string;
    /** Rótulos do caminho, de cima para baixo (ex.: ["2026", "nov"]). */
    path: string[];
    /** Valores do caminho, de cima para baixo (ex.: [2026, "nov"]), para achar a data de um marco. */
    raw: PrimitiveValue[];
    /** Grupo = nível de cima do eixo (ex.: o ano). Vazio com um nível só. */
    groupKey: string;
    groupLabel: string;
    /** Recomeça o acumulado aqui (primeira categoria de um grupo ou de um ano). */
    reset: boolean;
    node: DataViewMatrixNode;
}

export interface LegendMember {
    index: number;
    key: string;
    label: string;
    node: DataViewMatrixNode;
}

export interface Series {
    key: string;
    kind: SeriesKind;
    /** Nome mostrado (legenda, dica): o personalizado no painel ou o do campo. */
    name: string;
    /** Nome original (da medida ou do item da legenda), para o painel de formatação. */
    field: string;
    source: DataViewMetadataColumn;
    /** Posição da medida dentro do seu campo (Colunas, Comparação, …). */
    metric: number;
    member?: LegendMember;
    values: Array<number | null>;
    /** Valor original quando a medida devolve texto (indicadores, dicas). */
    texts: Array<string | null>;
}

export interface HcData {
    categories: AxisCategory[];
    levels: number;
    axisName: string;
    legendName: string;
    hasLegend: boolean;
    members: LegendMember[];
    /** Com Legenda: medida × item da legenda; sem Legenda: uma por medida. */
    columns: Series[];
    /** Medidas de coluna, na ordem do campo. */
    metrics: DataViewMetadataColumn[];
    /** Nomes das medidas de coluna no seletor de métrica (personalizados ou do campo). */
    metricNames: string[];
    comparisons: Series[];
    lines: Series[];
    indicators: Series[];
    tooltips: Series[];
    /** Medida de texto com o nome do marco nos períodos que têm um. */
    milestones: Series[];
    truncated: { categories: boolean; members: boolean };
}

export interface ReadResult {
    data?: HcData;
    missing: string[];
}

export type LabelOf = (value: PrimitiveValue | undefined, source: DataViewMetadataColumn | undefined) => string;
/** Nome personalizado no painel: da medida ou, com `member`, do item da legenda. Vazio = o original. */
export type NameOf = (source: DataViewMetadataColumn, member?: LegendMember) => string | undefined;

const SEP = "\u001f";

export function toNumber(value: PrimitiveValue | undefined): number | null {
    if (value === null || value === undefined || value === "" || typeof value === "boolean") {
        return null;
    }
    const n = typeof value === "number" ? value : value instanceof Date ? NaN : Number(value);
    return isFinite(n) ? n : null;
}

function keyOf(value: PrimitiveValue | undefined): string {
    return value instanceof Date ? "d" + value.getTime() : String(value);
}

function nodeValue(node: DataViewMatrixNode): PrimitiveValue | undefined {
    return node.levelValues?.[0]?.value ?? node.value;
}

/** Lê a matriz. `labelOf` formata os valores do eixo e da legenda (idioma e formato do campo). */
export function readMatrix(matrix: DataViewMatrix | undefined, labelOf: LabelOf, nameOf: NameOf = () => undefined): ReadResult {
    const sources = matrix?.valueSources || [];
    const rowRoot = matrix?.rows?.root;
    const rowLevels = matrix?.rows?.levels || [];
    const has = (role: string): boolean => sources.some(s => !!s.roles?.[role]);
    const missing: string[] = [];
    if (!rowRoot || rowLevels.length === 0) {
        missing.push("axis");
    }
    if (!has("columns") && !has("lines")) {
        missing.push("columns");
    }
    if (!matrix || missing.length) {
        return { missing };
    }

    // ---- colunas da matriz: folhas = (item da legenda ou subtotal) × medida
    const colLevels = matrix.columns?.levels || [];
    const lastIsMeasure = colLevels.length > 0 && !!colLevels[colLevels.length - 1].sources?.[0]?.isMeasure;
    const memberLevels = lastIsMeasure ? colLevels.length - 1 : colLevels.length;
    const leafIndex = new Map<string, number>();
    const memberNodes: DataViewMatrixNode[] = [];
    let leafCounter = 0;
    const walk = (node: DataViewMatrixNode, group: string): void => {
        const children = node.children || [];
        if (children.length === 0) {
            const isMeasureLeaf = lastIsMeasure && node.level === colLevels.length - 1;
            const measure = isMeasureLeaf ? (node.levelValues?.[0]?.levelSourceIndex ?? node.levelSourceIndex ?? 0) : 0;
            leafIndex.set(group + SEP + measure, leafCounter++);
            return;
        }
        for (const child of children) {
            if (child.level !== undefined && child.level < memberLevels) {
                if (child.isSubtotal) {
                    walk(child, "#total");
                } else {
                    memberNodes.push(child);
                    walk(child, "m" + (memberNodes.length - 1));
                }
            } else {
                walk(child, group);
            }
        }
    };
    if (matrix.columns?.root) {
        walk(matrix.columns.root, "");
    }
    if (leafIndex.size === 0) {
        sources.forEach((_, i) => leafIndex.set(SEP + i, i));
    }
    const legendSource = memberLevels > 0 ? colLevels[0]?.sources?.[0] : undefined;
    const allMembers: LegendMember[] = memberNodes.map((node, index) => ({
        index, key: keyOf(nodeValue(node)), label: labelOf(nodeValue(node), legendSource), node
    }));
    const members = allMembers.slice(0, MAX_MEMBERS);
    const hasLegend = members.length > 0;

    // ---- categorias: folhas das linhas da matriz
    const leaves: Array<{ node: DataViewMatrixNode; path: string[]; keys: string[]; raw: PrimitiveValue[]; inner: PrimitiveValue | undefined }> = [];
    const collect = (node: DataViewMatrixNode, path: string[], keys: string[], raw: PrimitiveValue[]): void => {
        for (const child of node.children || []) {
            if (child.isSubtotal) {
                continue;
            }
            const level = child.level ?? path.length;
            const value = nodeValue(child);
            const source = rowLevels[level]?.sources?.[child.levelValues?.[0]?.levelSourceIndex ?? 0];
            const nextPath = path.concat(labelOf(value, source));
            const nextKeys = keys.concat(keyOf(value));
            const nextRaw = raw.concat([value as PrimitiveValue]);
            const kids = (child.children || []).filter(c => !c.isSubtotal);
            if (kids.length && level < rowLevels.length - 1) {
                collect(child, nextPath, nextKeys, nextRaw);
            } else {
                leaves.push({ node: child, path: nextPath, keys: nextKeys, raw: nextRaw, inner: value });
            }
        }
    };
    collect(rowRoot!, [], [], []);
    const truncatedCategories = leaves.length > MAX_CATEGORIES;
    const used = leaves.slice(0, MAX_CATEGORIES);
    const levels = used.reduce((m, l) => Math.max(m, l.path.length), 0);
    let previousGroup: string | undefined;
    const categories: AxisCategory[] = used.map((leaf, index) => {
        // Grupo: o nível de cima (ex.: Ano). Com um nível só e datas no eixo, o ano da data.
        let groupKey = "";
        let groupLabel = "";
        if (leaf.path.length > 1) {
            groupKey = leaf.keys.slice(0, -1).join(SEP);
            groupLabel = leaf.path.slice(0, -1).join(" ");
        } else if (leaf.inner instanceof Date) {
            groupKey = String(leaf.inner.getFullYear());
            groupLabel = groupKey;
        }
        const reset = index === 0 || groupKey !== previousGroup;
        previousGroup = groupKey;
        return {
            index,
            key: leaf.keys.join(SEP),
            label: leaf.path[leaf.path.length - 1] ?? "",
            path: leaf.path,
            raw: leaf.raw,
            groupKey,
            groupLabel,
            reset,
            node: leaf.node
        };
    });
    const rowNodes = used.map(l => l.node);

    const cell = (row: DataViewMatrixNode, group: string, measure: number): PrimitiveValue | undefined => {
        const j = leafIndex.get(group + SEP + measure);
        return j === undefined ? undefined : row.values?.[j]?.value;
    };
    /** Valor da medida na categoria inteira (sem o filtro da legenda). */
    const whole = (row: DataViewMatrixNode, measure: number): PrimitiveValue | undefined => {
        if (leafIndex.has("#total" + SEP + measure)) {
            return cell(row, "#total", measure);
        }
        if (leafIndex.has(SEP + measure)) {
            return cell(row, "", measure);
        }
        // Sem subtotal: soma dos itens da legenda.
        let sum: number | null = null;
        allMembers.forEach((_, k) => {
            const v = toNumber(cell(row, "m" + k, measure));
            if (v !== null) {
                sum = (sum ?? 0) + v;
            }
        });
        return sum;
    };
    const textOf = (v: PrimitiveValue | undefined): string | null => (typeof v === "string" && v !== "" ? v : null);
    const named = (source: DataViewMetadataColumn, original: string, member?: LegendMember): string => {
        const custom = nameOf(source, member)?.trim();
        return custom ? custom : original;
    };
    const measuresFor = (role: string): number[] => sources.map((_, i) => i).filter(i => !!sources[i].roles?.[role]);
    const wholeSeries = (role: string, kind: SeriesKind): Series[] => measuresFor(role).map((measure, metric) => {
        const raw = rowNodes.map(row => whole(row, measure));
        return {
            key: `${kind}:${sources[measure].queryName || sources[measure].displayName}`,
            kind,
            name: named(sources[measure], sources[measure].displayName),
            field: sources[measure].displayName,
            source: sources[measure],
            metric,
            values: raw.map(toNumber),
            texts: raw.map(textOf)
        };
    });

    const columnMeasures = measuresFor("columns");
    let columns: Series[];
    if (hasLegend) {
        columns = [];
        columnMeasures.forEach((measure, metric) => {
            for (const member of members) {
                const raw = rowNodes.map(row => cell(row, "m" + member.index, measure));
                columns.push({
                    key: `column:${metric}:${member.key}`,
                    kind: "column",
                    name: named(sources[measure], member.label, member),
                    field: member.label,
                    source: sources[measure],
                    metric,
                    member,
                    values: raw.map(toNumber),
                    texts: raw.map(textOf)
                });
            }
        });
    } else {
        columns = wholeSeries("columns", "column");
    }
    const axisName = rowLevels.map(l => l.sources?.[0]?.displayName || "").filter(Boolean).join(" › ");
    return {
        missing: [],
        data: {
            categories,
            levels,
            axisName,
            legendName: legendSource?.displayName || "",
            hasLegend,
            members,
            columns,
            metrics: columnMeasures.map(m => sources[m]),
            metricNames: columnMeasures.map(m => named(sources[m], sources[m].displayName)),
            comparisons: wholeSeries("comparison", "comparison"),
            lines: wholeSeries("lines", "line"),
            indicators: wholeSeries("indicators", "indicator"),
            tooltips: wholeSeries("tooltips", "tooltip"),
            milestones: wholeSeries("milestones", "milestone"),
            truncated: { categories: truncatedCategories, members: allMembers.length > members.length }
        }
    };
}

// ------------------------------------------------------------------ vista

export interface ViewOptions {
    columnMode: ColumnMode;
    legendMode: LegendMode;
    /** Medida ativa no seletor. */
    metric: number;
    /** Medidas escolhidas no seletor com várias (modo "pick"), pela posição no campo; vazio = a primeira. */
    picked?: number[];
    /** Como desenhar várias escolhidas juntas (modo "pick"). */
    combine?: PickCombine;
    cumulative: boolean;
    reset: ResetMode;
    accumulateLines: boolean;
    /** Chaves das séries escondidas pela legenda. */
    hidden: Set<string>;
    sort: SortMode;
    /** Média móvel (sem = desligada). */
    average?: AverageOptions;
}

export interface AverageOptions {
    /** Períodos em cada ponto (ex.: 3 = o mês e os 2 anteriores). */
    window: number;
    /** Nos primeiros períodos, média com o que houver (senão a linha começa com a janela inteira). */
    partial: boolean;
    /** Sobre as colunas (a altura de cada uma; lado a lado, uma média por coluna) ou sobre a comparação. */
    base: "columns" | "comparison";
    /** Nome na legenda e na dica. */
    name: string;
}

/** Chave da média móvel na legenda (esconder e mostrar); lado a lado, `average:<chave da coluna>`. */
export const AVERAGE_KEY = "average";

/** Uma linha de média móvel. */
export interface ViewAverage {
    key: string;
    name: string;
    /** Coluna lado a lado de que ela é a média (-1 = a coluna do período ou a comparação). */
    slot: number;
    /** Série de origem (formato do número): a coluna, a comparação ou a primeira coluna visível. */
    series?: Series;
    /** Por categoria, na ordem original. */
    values: Array<number | null>;
}

/**
 * Média móvel: em cada período, a média dos `window` períodos que terminam nele. Período sem valor (mês futuro)
 * fica sem ponto; vazio no meio da janela não entra na conta (como AVERAGEX no DAX). No começo, só com a janela
 * inteira dentro do eixo, ou com o que houver se `partial`.
 */
export function movingAverage(values: Array<number | null>, window: number, partial: boolean): Array<number | null> {
    const w = Math.max(1, Math.round(window));
    return values.map((v, i) => {
        if (v === null || (!partial && i < w - 1)) {
            return null;
        }
        let sum = 0;
        let count = 0;
        for (let j = Math.max(0, i - w + 1); j <= i; j++) {
            const x = values[j];
            if (x !== null) {
                sum += x;
                count++;
            }
        }
        return count ? sum / count : null;
    });
}

export interface ViewSeries {
    series: Series;
    /** Valores já no modo (mensal ou acumulado), na ordem original das categorias. */
    values: Array<number | null>;
    /** Posição dentro da categoria (colunas lado a lado). */
    slot: number;
    /** Índice de cor estável (ordem do campo / da legenda). */
    colorIndex: number;
}

export interface ViewComparison extends ViewSeries {
    /** Coluna lado a lado com que se compara; -1 = total da pilha. */
    target: number;
}

export interface ViewLine extends ViewSeries {
    /** Medida de Colunas escolhida no seletor que virou linha: sempre na própria faixa (escala própria). */
    ownScale: boolean;
}

export interface HcView {
    /** Ordem das categorias no desenho (índices de `categories`). */
    order: number[];
    /** Colunas lado a lado por categoria (1 = uma pilha). */
    slots: number;
    columns: ViewSeries[];
    comparisons: ViewComparison[];
    lines: ViewLine[];
    /** Indicadores: escondidos no acumulado. */
    indicators: Series[];
    /** Total de cada coluna lado a lado (só séries visíveis): totals[slot][categoria]. */
    totals: Array<Array<number | null>>;
    /** Nomes das medidas que o seletor alterna (vazio = sem seletor). */
    switchable: string[];
    metric: number;
    /** Seletor com várias escolhas (modo "pick"): as escolhidas, em ordem; vazio nos outros modos. */
    picked: number[];
    /** Como as escolhidas estão juntas (null com uma só ou fora do modo "pick"). */
    combine: Exclude<PickCombine, "auto"> | null;
    /** Itens da legenda, na ordem. */
    legend: Array<{ key: string; name: string; kind: SeriesKind; colorIndex: number; hidden: boolean }>;
    sorted: boolean;
    /** Médias móveis visíveis (vazio quando desligada, escondida, no acumulado ou com o eixo ordenado). */
    averages: ViewAverage[];
}

function sumOrNull(values: Array<number | null>): number | null {
    let sum: number | null = null;
    for (const v of values) {
        if (v !== null) {
            sum = (sum ?? 0) + v;
        }
    }
    return sum;
}

/** Tipo de unidade pelo formato: porcentagem, moeda ou número. */
export function unitOf(format: string | undefined): "pct" | "cur" | "num" {
    const f = (format || "").replace(/"[^"]*"|'[^']*'|\\./g, "");
    if (/%/.test(f)) {
        return "pct";
    }
    return /[$€£¥]|R\$/.test(format || "") ? "cur" : "num";
}

/** Escolhidas válidas, em ordem e sem repetir; nenhuma = a primeira. */
export function normalizePicked(picked: number[] | undefined, count: number): number[] {
    const list = Array.from(new Set((picked || []).filter(i => Number.isInteger(i) && i >= 0 && i < count))).sort((a, b) => a - b);
    return list.length ? list : [0];
}

/**
 * Como juntar as medidas escolhidas. Automático: lado a lado quando dá para comparar na mesma escala (mesma unidade
 * pelo formato, e a maior até 10 vezes a menor); senão a primeira fica em colunas e as outras viram linha numa faixa
 * própria, cada uma com a sua escala (sem eixo duplo).
 */
export function resolveCombine(combine: PickCombine | undefined, data: HcData, picked: number[]): Exclude<PickCombine, "auto"> {
    if (combine === "group" || combine === "stack" || combine === "lines") {
        return combine;
    }
    const units = new Set(picked.map(i => unitOf(data.metrics[i]?.format)));
    if (units.size > 1) {
        return "lines";
    }
    const peaks = picked.map(i => {
        let peak = 0;
        for (const s of data.columns) {
            if (s.metric === i) {
                for (const v of s.values) {
                    peak = Math.max(peak, Math.abs(v ?? 0));
                }
            }
        }
        return peak;
    }).filter(p => p > 0);
    return peaks.length > 1 && Math.max(...peaks) / Math.min(...peaks) > 10 ? "lines" : "group";
}

/** Monta o que é desenhado a partir dos dados e das escolhas do usuário. */
export function buildView(data: HcData, options: ViewOptions): HcView {
    const resetAt = data.categories.map(c => (options.reset === "never" ? c.index === 0 : c.reset));
    const mode = (values: Array<number | null>, accumulate = true): Array<number | null> =>
        options.cumulative && accumulate ? runningTotal(values, resetAt) : values.slice();

    // Seletor: várias medidas de coluna com Legenda (sempre, uma por vez), sem Legenda no modo "alternar" (uma por vez)
    // ou no modo "escolher" (uma ou várias juntas).
    const metricCount = data.metrics.length;
    const picking = metricCount > 1 && !data.hasLegend && options.columnMode === "pick";
    const switching = metricCount > 1 && (data.hasLegend || options.columnMode === "switch");
    const picked = picking ? normalizePicked(options.picked, metricCount) : [];
    const combine = picking && picked.length > 1 ? resolveCombine(options.combine, data, picked) : null;
    const metric = switching ? Math.max(0, Math.min(metricCount - 1, options.metric)) : picking ? picked[0] : 0;
    // Nas escolhidas juntas em "linha": só a primeira em colunas; as outras viram linha com escala própria.
    const inColumns = picking ? (combine === "lines" ? [picked[0]] : picked) : null;
    const active = data.columns.filter(s => (switching ? s.metric === metric : inColumns ? inColumns.includes(s.metric) : true));
    const asLines = combine === "lines" ? data.columns.filter(s => picked.indexOf(s.metric) > 0) : [];

    // Colunas lado a lado: itens da legenda (modo agrupado) ou medidas (modo lado a lado, ou escolhidas lado a lado).
    const grouped = data.hasLegend ? options.legendMode === "group"
        : picking ? combine === "group"
            : (!switching && options.columnMode === "group" && active.length > 1);
    const visible = active.filter(s => !options.hidden.has(s.key));
    const slotOf = new Map<string, number>();
    if (grouped) {
        visible.forEach((s, i) => slotOf.set(s.key, i));
    }
    const columns: ViewSeries[] = visible.map(s => ({
        series: s,
        values: mode(s.values),
        slot: slotOf.get(s.key) ?? 0,
        colorIndex: s.member ? s.member.index : s.metric
    }));
    const slots = grouped ? Math.max(1, visible.length) : 1;
    const totals: Array<Array<number | null>> = [];
    for (let slot = 0; slot < slots; slot++) {
        const inSlot = columns.filter(c => c.slot === slot);
        totals.push(data.categories.map((_, i) => sumOrNull(inSlot.map(c => c.values[i]))));
    }

    // Comparações: no seletor, a da medida ativa (mesma posição); lado a lado, cada uma com a sua coluna;
    // numa pilha (ou com Legenda), todas contra o total.
    // Escolhidas: a comparação de cada medida que está em colunas.
    let comparisonList: Array<{ series: Series; target: number }>;
    if (switching || (picking && combine !== "group" && combine !== "stack")) {
        comparisonList = data.comparisons.filter(c => c.metric === metric).map(series => ({ series, target: -1 }));
    } else if (grouped && !data.hasLegend) {
        comparisonList = data.comparisons
            .map(series => {
                const column = active.find(s => s.metric === series.metric);
                return { series, target: column ? slotOf.get(column.key) ?? -2 : -2 };
            })
            .filter(c => c.target >= 0);
    } else {
        comparisonList = data.comparisons.filter(c => !inColumns || inColumns.includes(c.metric)).map(series => ({ series, target: -1 }));
    }
    const comparisons: ViewComparison[] = comparisonList
        .filter(c => !options.hidden.has(c.series.key))
        .map(c => ({ series: c.series, values: mode(c.series.values), slot: Math.max(0, c.target), target: c.target, colorIndex: c.series.metric }));

    const lines: ViewLine[] = [
        ...data.lines.map(s => ({ series: s, values: mode(s.values, options.accumulateLines), slot: 0, colorIndex: s.metric, ownScale: false })),
        // Medidas de Colunas que viraram linha: somam como as colunas no acumulado e ficam logo acima delas.
        ...asLines.map(s => ({ series: s, values: mode(s.values), slot: 0, colorIndex: s.metric, ownScale: true }))
    ].filter(l => !options.hidden.has(l.series.key));

    const order = data.categories.map(c => c.index);
    const sorted = options.sort !== "model";
    if (sorted) {
        const total = (i: number): number => totals.reduce((sum, t) => sum + (t[i] ?? 0), 0);
        order.sort((a, b) => (options.sort === "desc" ? total(b) - total(a) : total(a) - total(b)) || a - b);
    }

    const legend: HcView["legend"] = [];
    for (const s of active) {
        legend.push({ key: s.key, name: s.name, kind: "column", colorIndex: s.member ? s.member.index : s.metric, hidden: options.hidden.has(s.key) });
    }
    for (const c of comparisonList) {
        legend.push({ key: c.series.key, name: c.series.name, kind: "comparison", colorIndex: c.series.metric, hidden: options.hidden.has(c.series.key) });
    }
    for (const s of [...data.lines, ...asLines]) {
        legend.push({ key: s.key, name: s.name, kind: "line", colorIndex: s.metric, hidden: options.hidden.has(s.key) });
    }

    // Média móvel dos valores das colunas (no acumulado e com o eixo ordenado por valor não faz sentido):
    // a altura da coluna de cada período (numa pilha, o total); lado a lado, uma média para cada coluna.
    const averages: ViewAverage[] = [];
    const avg = options.average;
    if (avg && !options.cumulative && !sorted) {
        const add = (key: string, name: string, slot: number, series: Series | undefined, base: Array<number | null>): void => {
            const hidden = options.hidden.has(key);
            legend.push({ key, name, kind: "average", colorIndex: Math.max(0, slot), hidden });
            if (!hidden) {
                averages.push({ key, name, slot, series, values: movingAverage(base, avg.window, avg.partial) });
            }
        };
        if (avg.base === "comparison" && comparisons.length) {
            add(AVERAGE_KEY, avg.name, -1, comparisons[0].series, comparisons[0].values);
        } else if (slots > 1) {
            for (let slot = 0; slot < slots; slot++) {
                const c = columns.find(col => col.slot === slot);
                if (c) {
                    add(AVERAGE_KEY + ":" + c.series.key, avg.name + " · " + c.series.name, slot, c.series, totals[slot]);
                }
            }
        } else if (columns.length) {
            add(AVERAGE_KEY, avg.name, -1, columns[0].series, totals[0]);
        }
    }

    return {
        order,
        slots,
        columns,
        comparisons,
        lines,
        indicators: options.cumulative ? [] : data.indicators,
        totals,
        switchable: switching || picking ? data.metricNames : [],
        metric,
        picked,
        combine,
        legend,
        sorted,
        averages
    };
}

/** Rótulos seletivos: todos quando cabem; senão só o último, o maior e o menor. */
export function selectiveLabels(values: Array<number | null>, fits: boolean): Set<number> {
    const shown = new Set<number>();
    const filled = values.map((v, i) => [v, i] as [number | null, number]).filter((p): p is [number, number] => p[0] !== null);
    if (filled.length === 0) {
        return shown;
    }
    if (fits) {
        filled.forEach(([, i]) => shown.add(i));
        return shown;
    }
    shown.add(filled[filled.length - 1][1]);
    let max = filled[0];
    let min = filled[0];
    for (const p of filled) {
        if (p[0] > max[0]) {
            max = p;
        }
        if (p[0] < min[0]) {
            min = p;
        }
    }
    shown.add(max[1]);
    shown.add(min[1]);
    return shown;
}

/** De quantos em quantos rótulos do eixo mostrar para não se sobreporem (o último sempre aparece). */
export function labelStep(slotWidth: number, widestLabel: number, gap = 6): number {
    if (slotWidth <= 0) {
        return 1;
    }
    return Math.max(1, Math.ceil((widestLabel + gap) / slotWidth));
}

/** Escala "bonita" para um eixo de 0 até o máximo (e o mínimo, se negativo). */
export function niceDomain(lo: number, hi: number): [number, number] {
    const a = Math.min(0, lo);
    const b = Math.max(0, hi);
    if (a === b) {
        return [0, 1];
    }
    return [a, b];
}
