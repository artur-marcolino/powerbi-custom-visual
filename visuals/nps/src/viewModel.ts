"use strict";

// Modelo de dados do Painel de NPS: lê a matriz do Power BI (Período nas linhas, Nota nas colunas)
// e calcula, em cada contexto (todo o período ou cada mês), promotores, neutros, detratores, o NPS,
// a margem de erro, a distribuição das notas e as comparações. Sem DOM: testado com Jest.

import powerbi from "powerbi-visuals-api";

import { isPercentFormat } from "../../common/src/variation";

import DataViewMatrix = powerbi.DataViewMatrix;
import DataViewMatrixNode = powerbi.DataViewMatrixNode;
import DataViewMetadataColumn = powerbi.DataViewMetadataColumn;
import PrimitiveValue = powerbi.PrimitiveValue;

export const MAX_PERIODS = 120;
/** z da margem de erro de 95%. */
export const Z95 = 1.96;

export type Cell = PrimitiveValue | null;
export type LabelOf = (value: PrimitiveValue | undefined, source: DataViewMetadataColumn | undefined) => string;

/** Índices das medidas (na ordem de `valueSources`) de cada campo. */
export interface Roles {
    nps?: number;
    promoters?: number;
    passives?: number;
    detractors?: number;
    responses?: number;
    comparisons: number[];
    comparisonTexts: number[];
    target?: number;
    title?: number;
    tooltips: number[];
}

/** Uma nota (coluna da matriz). `score` é null quando a nota não é um número (ex.: em branco). */
export interface ScoreMember {
    index: number;
    score: number | null;
    label: string;
    node: DataViewMatrixNode;
}

/** Valores de um contexto: no total das notas e em cada nota. */
export interface Cells {
    /** total[medida] (todas as notas). */
    total: Cell[];
    /** byScore[nota][medida]. */
    byScore: Cell[][];
}

export interface PeriodRow {
    key: string;
    label: string;
    /** Rótulos do caminho (ex.: ["2026", "nov"]). */
    path: string[];
    node: DataViewMatrixNode;
    parents: DataViewMatrixNode[];
    cells: Cells;
}

export interface NpsRead {
    sources: DataViewMetadataColumn[];
    roles: Roles;
    scores: ScoreMember[];
    periods: PeriodRow[];
    overall?: Cells;
    hasPeriod: boolean;
    hasScore: boolean;
    periodName: string;
    scoreName: string;
    truncated: boolean;
}

export interface ReadResult {
    data?: NpsRead;
    /** O que falta para calcular o NPS (vazio quando dá). */
    missing: boolean;
}

const SEP = "\u001f";

export function toNumber(value: Cell | undefined): number | null {
    if (value === null || value === undefined || value === "" || typeof value === "boolean" || value instanceof Date) {
        return null;
    }
    const n = typeof value === "number" ? value : Number(String(value).replace(",", "."));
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

export function rolesOf(sources: DataViewMetadataColumn[]): Roles {
    const all = (role: string): number[] => sources.map((_, i) => i).filter(i => !!sources[i].roles?.[role]);
    const one = (role: string): number | undefined => all(role)[0];
    return {
        nps: one("nps"),
        promoters: one("promoters"),
        passives: one("passives"),
        detractors: one("detractors"),
        responses: one("responses"),
        comparisons: all("comparison"),
        comparisonTexts: all("comparisonText"),
        target: one("target"),
        title: one("title"),
        tooltips: all("tooltips")
    };
}

/** Dá para calcular o NPS com estes campos? */
export function canCompute(roles: Roles, hasScore: boolean): boolean {
    return roles.nps !== undefined
        || (roles.promoters !== undefined && roles.detractors !== undefined)
        || (hasScore && roles.responses !== undefined);
}

/**
 * Lê a matriz. Linhas = Período (opcional, até 2 níveis), Colunas = Nota (opcional).
 * O total geral vem do subtotal das linhas (ou da raiz, sem Período): assim o NPS do período inteiro
 * respeita medidas não aditivas.
 */
export function readMatrix(matrix: DataViewMatrix | undefined, labelOf: LabelOf): ReadResult {
    const sources = matrix?.valueSources || [];
    if (!matrix || sources.length === 0) {
        return { missing: true };
    }
    const roles = rolesOf(sources);

    // ---- colunas: notas (folhas), subtotal (todas as notas) e medidas
    const colLevels = matrix.columns?.levels || [];
    const lastIsMeasure = colLevels.length > 0 && !!colLevels[colLevels.length - 1].sources?.[0]?.isMeasure;
    const memberLevels = lastIsMeasure ? colLevels.length - 1 : colLevels.length;
    const leafIndex = new Map<string, number>();
    const scores: ScoreMember[] = [];
    let counter = 0;
    const walk = (node: DataViewMatrixNode, group: string): void => {
        const children = node.children || [];
        if (children.length === 0) {
            const isMeasureLeaf = lastIsMeasure && node.level === colLevels.length - 1;
            const measure = isMeasureLeaf ? (node.levelValues?.[0]?.levelSourceIndex ?? node.levelSourceIndex ?? 0) : 0;
            leafIndex.set(group + SEP + measure, counter++);
            return;
        }
        for (const child of children) {
            const level = child.level ?? 0;
            if (level >= memberLevels) {
                walk(child, group);
            } else if (child.isSubtotal) {
                walk(child, "#total");
            } else {
                const value = nodeValue(child);
                const source = colLevels[level]?.sources?.[child.levelValues?.[0]?.levelSourceIndex ?? 0];
                const score = toNumber(value as Cell);
                const member: ScoreMember = {
                    index: scores.length,
                    score: score !== null && Math.round(score) === score ? score : null,
                    label: labelOf(value, source),
                    node: child
                };
                scores.push(member);
                walk(child, "s" + member.index);
            }
        }
    };
    if (matrix.columns?.root) {
        walk(matrix.columns.root, "");
    }
    if (leafIndex.size === 0) {
        sources.forEach((_, i) => leafIndex.set(SEP + i, i));
    }
    const hasScore = memberLevels > 0 && scores.length > 0;

    const cellOf = (node: DataViewMatrixNode | undefined, group: string, measure: number): Cell => {
        const j = leafIndex.get(group + SEP + measure);
        const v = j === undefined ? undefined : node?.values?.[j]?.value;
        return v === undefined ? null : v;
    };
    const cellsOf = (node: DataViewMatrixNode | undefined): Cells => ({
        total: sources.map((_, m) => (leafIndex.has("#total" + SEP + m) ? cellOf(node, "#total", m) : cellOf(node, "", m))),
        byScore: hasScore ? scores.map(s => sources.map((_, m) => cellOf(node, "s" + s.index, m))) : []
    });

    // ---- linhas: períodos (folhas da hierarquia)
    const rowRoot = matrix.rows?.root;
    const rowLevels = matrix.rows?.levels || [];
    const hasPeriodLevels = rowLevels.some(l => l.sources?.some(s => !!s.roles?.["period"]));
    const periods: PeriodRow[] = [];
    let truncated = false;
    const build = (node: DataViewMatrixNode, level: number, path: string[], keys: string[], parents: DataViewMatrixNode[]): void => {
        for (const child of node.children || []) {
            if (child.isSubtotal) {
                continue;
            }
            const value = nodeValue(child);
            const source = rowLevels[level]?.sources?.[child.levelValues?.[0]?.levelSourceIndex ?? 0];
            const label = labelOf(value, source);
            const nextPath = path.concat(label);
            const nextKeys = keys.concat(keyOf(value));
            const kids = (child.children || []).filter(c => !c.isSubtotal);
            if (kids.length && level < rowLevels.length - 1) {
                build(child, level + 1, nextPath, nextKeys, parents.concat(child));
                continue;
            }
            if (periods.length >= MAX_PERIODS) {
                truncated = true;
                return;
            }
            periods.push({
                key: nextKeys.join(SEP),
                label: nextPath.slice().reverse().join(" "),
                path: nextPath,
                node: child,
                parents,
                cells: cellsOf(child)
            });
        }
    };
    if (rowRoot && hasPeriodLevels) {
        build(rowRoot, 0, [], [], []);
    }
    const hasPeriod = periods.length > 0;

    // ---- total geral: subtotal das linhas; sem Período, a própria raiz (ou o único nó dela)
    let totalNode: DataViewMatrixNode | undefined;
    if (rowRoot) {
        const subtotal = (rowRoot.children || []).find(c => c.isSubtotal);
        if (hasValues(subtotal)) {
            totalNode = subtotal;
        } else if (hasValues(rowRoot)) {
            totalNode = rowRoot;
        } else if (!hasPeriod) {
            totalNode = (rowRoot.children || []).find(hasValues);
        }
    }

    const data: NpsRead = {
        sources,
        roles,
        scores,
        periods,
        overall: totalNode ? cellsOf(totalNode) : undefined,
        hasPeriod,
        hasScore,
        periodName: rowLevels.map(l => l.sources?.[0]?.displayName || "").filter(Boolean).join(" › "),
        scoreName: colLevels.slice(0, memberLevels).map(l => l.sources?.[0]?.displayName || "").filter(Boolean).join(" › "),
        truncated
    };
    return { data, missing: !canCompute(roles, hasScore) };
}

// ------------------------------------------------------------------ cálculo

export interface ScoreRules {
    /** Nota mínima de promotor (padrão 9). */
    promoterMin: number;
    /** Nota máxima de detrator (padrão 6). */
    detractorMax: number;
}

export const DEFAULT_RULES: ScoreRules = { promoterMin: 9, detractorMax: 6 };

export interface Shares {
    promoters: number;
    passives: number;
    detractors: number;
}

export interface ScoreBar {
    member: ScoreMember;
    count: number | null;
    share: number | null;
    group: "promoters" | "passives" | "detractors";
}

export interface Comparison {
    /** NPS da comparação (na escala do NPS). */
    value: number | null;
    /** Variação em pontos (NPS − comparação). */
    delta: number | null;
    /** Índice da medida (para o rótulo e as dicas). */
    source: number;
    text: string | null;
}

export interface NpsStats {
    nps: number | null;
    /** NPS calculado pela composição (mesmo quando há a medida NPS). */
    computed: number | null;
    shares: Shares | null;
    counts: Shares | null;
    responses: number | null;
    /** Margem de erro de 95%, em pontos de NPS. */
    margin: number | null;
    distribution: ScoreBar[] | null;
    comparisons: Comparison[];
    target: number | null;
    title: string | null;
    tips: Cell[];
}

export function groupOf(score: number, rules: ScoreRules): ScoreBar["group"] {
    return score >= rules.promoterMin ? "promoters" : score <= rules.detractorMax ? "detractors" : "passives";
}

/**
 * Margem de erro do NPS (95%): o NPS é a diferença de duas proporções da mesma amostra,
 * com variância (p + d − (p − d)²) / n.
 */
export function marginOfError(shares: Shares | null, n: number | null): number | null {
    if (!shares || n === null || n < 2) {
        return null;
    }
    const p = shares.promoters;
    const d = shares.detractors;
    const variance = Math.max(0, p + d - (p - d) * (p - d)) / n;
    return 100 * Z95 * Math.sqrt(variance);
}

const npsScale = (source: DataViewMetadataColumn | undefined, v: number | null): number | null =>
    v === null ? null : isPercentFormat(source?.format) ? v * 100 : v;

/** Estatísticas de um contexto (todo o período ou um período). */
export function computeStats(data: NpsRead, cells: Cells, rules: ScoreRules = DEFAULT_RULES): NpsStats {
    const { roles, sources } = data;
    const num = (m: number | undefined): number | null => (m === undefined ? null : toNumber(cells.total[m]));

    let counts: Shares | null = null;
    let shares: Shares | null = null;
    let responses: number | null = num(roles.responses);
    let distribution: ScoreBar[] | null = null;

    if (data.hasScore && roles.responses !== undefined) {
        // Nota e Respostas: a conta sai da distribuição.
        const bars: ScoreBar[] = [];
        const c: Shares = { promoters: 0, passives: 0, detractors: 0 };
        let any = false;
        for (const member of data.scores) {
            if (member.score === null) {
                continue;
            }
            const count = toNumber(cells.byScore[member.index]?.[roles.responses]);
            const group = groupOf(member.score, rules);
            if (count !== null) {
                any = true;
                c[group] += count;
            }
            bars.push({ member, count, share: null, group });
        }
        const n = c.promoters + c.passives + c.detractors;
        if (any && n > 0) {
            counts = c;
            responses = n;
            shares = { promoters: c.promoters / n, passives: c.passives / n, detractors: c.detractors / n };
            bars.forEach(b => (b.share = b.count === null ? null : b.count / n));
        }
        distribution = bars.sort((a, b) => (a.member.score ?? 0) - (b.member.score ?? 0));
    } else if (roles.promoters !== undefined && roles.detractors !== undefined) {
        const p = num(roles.promoters);
        const d = num(roles.detractors);
        const pct = isPercentFormat(sources[roles.promoters].format) || isPercentFormat(sources[roles.detractors].format);
        if (p !== null && d !== null) {
            if (pct) {
                const passive = num(roles.passives);
                shares = { promoters: p, detractors: d, passives: passive ?? Math.max(0, 1 - p - d) };
            } else {
                let passive = num(roles.passives);
                if (passive === null && responses !== null) {
                    passive = Math.max(0, responses - p - d);
                }
                if (passive !== null) {
                    const n = p + passive + d;
                    counts = { promoters: p, passives: passive, detractors: d };
                    responses = responses ?? n;
                    if (n > 0) {
                        shares = { promoters: p / n, passives: passive / n, detractors: d / n };
                    }
                }
            }
        }
    }

    const computed = shares ? 100 * (shares.promoters - shares.detractors) : null;
    const given = roles.nps !== undefined ? npsScale(sources[roles.nps], num(roles.nps)) : null;
    const nps = given ?? computed;

    const npsSource = roles.nps !== undefined ? sources[roles.nps] : undefined;
    const comparisons: Comparison[] = roles.comparisons.map((m, i) => {
        // A comparação está na escala dela: em %, vira pontos (0,81 → 81); sem formato, segue a do NPS.
        const raw = num(m);
        const own = sources[m].format;
        const value = raw === null ? null : own ? npsScale(sources[m], raw) : npsScale(npsSource, raw);
        const textCell = roles.comparisonTexts[i] !== undefined ? cells.total[roles.comparisonTexts[i]] : null;
        return {
            value,
            delta: value !== null && nps !== null ? nps - value : null,
            source: m,
            text: typeof textCell === "string" && textCell.trim() !== "" ? textCell : null
        };
    });

    const targetRaw = num(roles.target);
    const target = roles.target !== undefined && targetRaw !== null
        ? (sources[roles.target].format ? npsScale(sources[roles.target], targetRaw) : npsScale(npsSource, targetRaw))
        : null;
    const titleCell = roles.title !== undefined ? cells.total[roles.title] : null;

    return {
        nps,
        computed,
        shares,
        counts,
        responses,
        margin: marginOfError(shares, responses),
        distribution,
        comparisons,
        target,
        title: titleCell !== null && titleCell !== undefined && String(titleCell).trim() !== "" ? String(titleCell) : null,
        tips: roles.tooltips.map(m => cells.total[m] ?? null)
    };
}

// ------------------------------------------------------------------ faixas e escala

export interface Zones {
    min: number;
    max: number;
    /** Limites entre as faixas, em ordem, dentro de (min, max). */
    bounds: number[];
}

/** Lê "0;50;75" (aceita vírgula decimal e espaços). Limites fora da escala são descartados. */
export function parseZones(min: number, max: number, text: string): Zones {
    let lo = isFinite(min) ? min : -100;
    let hi = isFinite(max) ? max : 100;
    if (hi <= lo) {
        [lo, hi] = hi < lo ? [hi, lo] : [lo, lo + 1];
    }
    const bounds = (text || "")
        .split(";")
        .map(s => Number(s.trim().replace(",", ".")))
        .filter(v => isFinite(v) && v > lo && v < hi)
        .sort((a, b) => a - b)
        .filter((v, i, all) => i === 0 || v !== all[i - 1]);
    return { min: lo, max: hi, bounds };
}

/**
 * Faixa de um valor. Os limites pertencem à faixa de baixo, como na régua do NPS:
 * até 0 é Crítica, de 1 a 50 Aperfeiçoamento, de 51 a 75 Qualidade, acima de 75 Excelência.
 */
export function zoneOf(value: number, zones: Zones): number {
    let i = 0;
    while (i < zones.bounds.length && value > zones.bounds[i]) {
        i++;
    }
    return i;
}

/** Posição (0 a 1) no medidor: proporcional ou com as faixas do mesmo tamanho. */
export function gaugePosition(value: number, zones: Zones, equal: boolean): number {
    const v = Math.min(zones.max, Math.max(zones.min, value));
    if (!equal) {
        return (v - zones.min) / (zones.max - zones.min);
    }
    const edges = [zones.min, ...zones.bounds, zones.max];
    const count = edges.length - 1;
    for (let i = 0; i < count; i++) {
        if (v <= edges[i + 1] || i === count - 1) {
            const span = edges[i + 1] - edges[i] || 1;
            return (i + (v - edges[i]) / span) / count;
        }
    }
    return 1;
}

/** Arredonda como o número exibido (a faixa segue o número que a pessoa vê). */
export function roundTo(value: number, decimals: number): number {
    const f = Math.pow(10, Math.max(0, Math.min(6, Math.round(decimals))));
    return Math.round(value * f) / f;
}

/**
 * Arredonda parcelas que somam 1 (frações) para `decimals` casas em %, sem perder a soma de 100%
 * (método do maior resto). Se não somarem 1, arredonda cada uma.
 */
export function roundShares(shares: number[], decimals: number): number[] {
    const unit = Math.pow(10, Math.max(0, Math.min(4, Math.round(decimals))) + 2);
    const total = shares.reduce((a, b) => a + b, 0);
    if (shares.some(v => !isFinite(v) || v < 0) || Math.abs(total - 1) > 1e-6) {
        return shares.map(v => Math.round(v * unit) / unit);
    }
    const scaled = shares.map(v => v * unit);
    const floors = scaled.map(v => Math.floor(v + 1e-9));
    let rest = Math.round(unit - floors.reduce((a, b) => a + b, 0));
    const order = scaled.map((v, i) => ({ i, r: v - floors[i] })).sort((a, b) => b.r - a.r || a.i - b.i);
    for (let k = 0; rest > 0 && k < order.length; k++, rest--) {
        floors[order[k].i]++;
    }
    return floors.map(f => f / unit);
}

/**
 * Valores da conta "% promotores − % detratores = NPS" que fecham com o NPS mostrado: primeiro os da legenda
 * (já arredondados) e, se a conta não fechar, com uma ou duas casas a mais.
 */
export function formulaParts(
    promoters: number, detractors: number, shown: { promoters: number; detractors: number }, nps: number, pctDecimals: number, npsDecimals: number
): { promoters: number; detractors: number; decimals: number } {
    const target = roundTo(nps, npsDecimals);
    const closes = (p: number, d: number): boolean => roundTo(roundTo(p * 100 - d * 100, 6), npsDecimals) === target;
    if (closes(shown.promoters, shown.detractors)) {
        return { promoters: shown.promoters, detractors: shown.detractors, decimals: pctDecimals };
    }
    for (let k = pctDecimals + 1; k <= pctDecimals + 2; k++) {
        const p = roundTo(promoters * 100, k) / 100;
        const d = roundTo(detractors * 100, k) / 100;
        if (closes(p, d) || k === pctDecimals + 2) {
            return { promoters: p, detractors: d, decimals: k };
        }
    }
    return { promoters, detractors, decimals: pctDecimals + 2 };
}

/** Domínio da tendência: ajustado aos dados (com folga e no mínimo 20 pontos) ou a escala inteira. */
export function trendDomain(values: Array<number | null>, extra: Array<number | null>, zones: Zones, full: boolean): [number, number] {
    if (full) {
        return [zones.min, zones.max];
    }
    const all = values.concat(extra).filter((v): v is number => v !== null && isFinite(v));
    if (!all.length) {
        return [zones.min, zones.max];
    }
    let lo = Math.min(...all);
    let hi = Math.max(...all);
    const minSpan = Math.min(20, zones.max - zones.min);
    if (hi - lo < minSpan) {
        const mid = (hi + lo) / 2;
        lo = mid - minSpan / 2;
        hi = mid + minSpan / 2;
    }
    const pad = (hi - lo) * 0.12;
    lo = Math.max(zones.min, lo - pad);
    hi = Math.min(zones.max, hi + pad);
    // Números redondos nas pontas (múltiplos de 5).
    return [Math.max(zones.min, Math.floor(lo / 5) * 5), Math.min(zones.max, Math.ceil(hi / 5) * 5)];
}
