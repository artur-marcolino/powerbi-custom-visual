"use strict";

// dataView -> modelo do Painel de KPIs. Função pura (sem DOM e sem host), coberta pelos testes em test/.
// Regras: um bloco por medida em Valor; Detalhes e Comparações vão para os blocos pela ordem
// (ou pelo bloco escolhido no painel); com Eixo, o número do bloco é o último ponto preenchido, e o eixo
// vai do primeiro ao último ponto em que algum Valor tem dado (ver axisRange).

import powerbi from "powerbi-visuals-api";

import { allByRole, byRole, parseNumberList, toNumber } from "../../common/src/values";
import {
    DeltaCalc, Direction, Polarity, Tone, computeDelta, directionOf, isPercentFormat, toneOf
} from "../../common/src/variation";

import DataViewCategorical = powerbi.DataViewCategorical;
import DataViewMetadataColumn = powerbi.DataViewMetadataColumn;
import DataViewValueColumn = powerbi.DataViewValueColumn;
import PrimitiveValue = powerbi.PrimitiveValue;

export const MAX_BLOCKS = 12;
export const MAX_POINTS = 400;

/** Segundo número da pílula: nada, diferença, variação % ou diferença em pontos. */
export type SecondCalc = "none" | "diff" | "pct" | "pts";

export type BlockDisplay = "auto" | "number" | "sparkline" | "gauge";
export type Aggregation = "last" | "sum" | "avg";

export interface KpiSettings {
    /** Com Eixo: de onde sai o número do bloco. */
    aggregation: Aggregation;
    /** Prefixo do texto da comparação quando não há "Texto da comparação" (ex.: "vs "). */
    comparisonPrefix: string;
    /** Segundo número das pílulas, entre parênteses (cada comparação pode trocar). */
    comparisonSecond: SecondCalc;
    /** Texto do título quando não há Título dinâmico. */
    headerText: string;
    /** Limites das faixas do medidor (em ordem crescente) e rótulos (um a mais que os limites). */
    gaugeThresholds: number[];
    gaugeLabels: string[];
    gaugeMin: number;
    gaugeMax: number;
}

type Format = (value: PrimitiveValue) => string;

/** O que o modelo precisa do host. Nos testes, são funções simples. */
export interface KpiDeps {
    /** Formatador do número principal (unidades e casas do painel). */
    valueFormat(source: DataViewMetadataColumn, basis: number | undefined): Format;
    /** Formatador dos detalhes e da base das comparações. */
    plainFormat(source: DataViewMetadataColumn): Format;
    /** Formato dos detalhes: unidades como no valor, casas automáticas, cada número com a sua unidade. */
    detailFormat(source: DataViewMetadataColumn): Format;
    /** Texto do número da comparação (em módulo; a seta mostra o sinal). */
    deltaText(calc: DeltaCalc, magnitude: number, valueSource: DataViewMetadataColumn, percentMeasure: boolean): string;
    /** Rótulo de um ponto do eixo. */
    axisLabel(value: PrimitiveValue, format: string | undefined): string;
    /** Texto do mês de referência de uma comparação (data formatada, ou o texto como está). */
    referenceText(value: PrimitiveValue, source: DataViewMetadataColumn): string;
}

export interface TooltipValue {
    name: string;
    value: string;
}

export interface KpiDetail {
    name: string;
    text: string;
    /** O campo é uma medida de texto (sai como está, sem "Nome:"). */
    isText: boolean;
}

export interface KpiComparison {
    key: string;
    queryName: string;
    /** Nome do campo (no painel). */
    fieldName: string;
    /** Texto ao lado do número (ex.: "vs out/26"). */
    label: string;
    calc: DeltaCalc;
    base: number | null;
    baseText: string;
    /** Número da comparação (fração na variação %), ou null sem base. */
    delta: number | null;
    deltaText: string;
    /** Segundo número, com sinal, para ficar entre parênteses (ex.: "−75"), ou "". */
    secondText: string;
    direction: Direction;
    tone: Tone;
}

export interface SparkPoint {
    label: string;
    value: number | null;
    text: string;
}

export interface GaugeZone {
    /** Início e fim da faixa na escala, de 0 a 1. */
    from: number;
    to: number;
    /** Índice da faixa na lista de limites (0 = abaixo do primeiro limite). */
    index: number;
    label: string;
    /** Valor em que a faixa começa (na escala do medidor). */
    start: number;
}

export interface GaugeState {
    min: number;
    max: number;
    /** Posição do valor de 0 a 1 (fora da escala fica na ponta). */
    position: number;
    /** Faixa em que o valor cai (índice na lista de limites), ou -1 sem valor. */
    zone: number;
    zoneLabel: string;
    /** Faixas visíveis dentro da escala. */
    zones: GaugeZone[];
}

export interface KpiBlock {
    index: number;
    key: string;
    queryName: string;
    name: string;
    value: number | null;
    /** Número formatado (ou o texto, numa medida de texto). */
    valueText: string;
    isText: boolean;
    polarity: Polarity;
    display: "number" | "sparkline" | "gauge";
    span: number;
    /** Tamanho do nome só deste bloco (px), ou null = o do card Blocos. */
    labelSize: number | null;
    details: KpiDetail[];
    comparisons: KpiComparison[];
    /** Pontos do minigráfico (só com Eixo e bloco de minigráfico). */
    spark: SparkPoint[] | null;
    /** Ponto que deu o número do bloco (último preenchido), ou -1. */
    current: number;
    gauge: GaugeState | null;
    tooltips: TooltipValue[];
}

export interface KpiModel {
    blocks: KpiBlock[];
    header: string;
    hasAxis: boolean;
    axisName: string;
    truncated: { blocks: boolean; points: boolean };
}

export interface KpiResult {
    model?: KpiModel;
    missing: string[];
}

// ------------------------------------------------------------------ opções por campo (painel)

const BLOCK_OPTIONS = "blockItem";
const COMPARISON_OPTIONS = "comparisonItem";
const DETAIL_OPTIONS = "detailItem";

function option(source: DataViewMetadataColumn, objectName: string, property: string): powerbi.DataViewPropertyValue | undefined {
    return source.objects?.[objectName]?.[property];
}

function stringOption(source: DataViewMetadataColumn, objectName: string, property: string, fallback: string): string {
    const v = option(source, objectName, property);
    return typeof v === "string" && v !== "" ? v : fallback;
}

/** Tamanho do nome escolhido para um bloco (6 a 40 px), ou null = 0 ou vazio, vale o do card Blocos. */
export function blockLabelSize(source: DataViewMetadataColumn): number | null {
    const v = option(source, BLOCK_OPTIONS, "labelSize");
    return typeof v === "number" && isFinite(v) && v > 0 ? Math.max(6, Math.min(40, Math.round(v))) : null;
}

/** Bloco escolhido no painel (1 a 12), ou null = automático. */
export function chosenBlock(source: DataViewMetadataColumn, objectName: string): number | null {
    const v = option(source, objectName, "block");
    const n = typeof v === "string" ? parseInt(v, 10) : typeof v === "number" ? v : NaN;
    return isFinite(n) && n >= 1 ? Math.floor(n) : null;
}

/**
 * Distribui itens pelos blocos. O bloco escolhido no painel vale; os demais vão em ordem,
 * enchendo cada bloco com a mesma quantidade (ex.: 6 comparações em 3 blocos = 2 por bloco).
 */
export function assignBlocks(explicit: Array<number | null>, blockCount: number): number[] {
    if (blockCount <= 0) {
        return explicit.map(() => -1);
    }
    const autoCount = explicit.filter(b => b === null).length;
    const capacity = Math.max(1, Math.ceil(autoCount / blockCount));
    let k = 0;
    return explicit.map(b => {
        if (b !== null) {
            return Math.min(blockCount, b) - 1;
        }
        const index = Math.min(blockCount - 1, Math.floor(k / capacity));
        k++;
        return index;
    });
}

// ------------------------------------------------------------------ medidor de faixas

export const MAX_ZONES = 6;
/** Padrão das faixas (escala do NPS): onde cada faixa da 2ª em diante começa, e os nomes. */
export const DEFAULT_GAUGE_STARTS = "0;50;75";
export const DEFAULT_GAUGE_NAMES = "Crítica;Aperfeiçoamento;Qualidade;Excelência";

export interface GaugeSetup {
    /** Quantidade de faixas (1 a 6). */
    count: number;
    /** Valor em que começa cada faixa da 2ª em diante (a 1ª começa no mínimo), em ordem e dentro da escala. */
    starts: number[];
    names: string[];
}

/**
 * Faixas do medidor a partir do que está salvo no relatório (objeto "gauge"). Cada faixa tem nome e, da 2ª em diante,
 * o valor em que começa. Relatórios de antes (lista "0;50;75" e nomes separados por ;) continuam valendo para cada faixa
 * que não foi mexida. Faixa nova sem valor: divide o espaço entre a anterior e a próxima (ou o máximo).
 */
export function gaugeSetup(saved: powerbi.DataViewObject | undefined, min: number, max: number): GaugeSetup {
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    const text = (key: string): string | undefined => (typeof saved?.[key] === "string" ? saved[key] as string : undefined);
    const number = (key: string): number | undefined => {
        const v = saved?.[key];
        return typeof v === "number" && isFinite(v) ? v : undefined;
    };
    const oldStarts = parseNumberList(text("thresholds") ?? DEFAULT_GAUGE_STARTS).sort((a, b) => a - b);
    const oldNames = (text("labels") ?? DEFAULT_GAUGE_NAMES).split(";").map(t => t.trim());
    const savedCount = number("count");
    const count = Math.max(1, Math.min(MAX_ZONES, Math.round(savedCount ?? oldStarts.length + 1)));

    const given: Array<number | undefined> = [];
    for (let k = 2; k <= count; k++) {
        given.push(number("start" + k) ?? oldStarts[k - 2]);
    }
    const starts: number[] = [];
    for (let i = 0; i < given.length; i++) {
        const previous = i > 0 ? starts[i - 1] : lo;
        let v = given[i];
        if (v === undefined) {
            let j = i;
            while (j < given.length && given[j] === undefined) {
                j++;
            }
            const next = j < given.length ? Math.max(previous, given[j] as number) : hi;
            v = previous + (next - previous) / (j - i + 1);
            if (hi - lo >= 20) {
                v = Math.round(v);
            }
        }
        starts.push(Math.min(hi, Math.max(previous, v)));
    }
    const names: string[] = [];
    for (let k = 1; k <= count; k++) {
        names.push((text("name" + k) ?? oldNames[k - 1] ?? `Faixa ${k}`).trim());
    }
    return { count, starts, names };
}

/** Casas decimais para os números da escala: as que os valores pedem (até 2). Ex.: 0 a 10 com 7,5 → 1. */
export function scaleDecimals(values: number[]): number {
    let decimals = 0;
    for (const v of values) {
        while (decimals < 2 && Math.abs(v * 10 ** decimals - Math.round(v * 10 ** decimals)) > 1e-9) {
            decimals++;
        }
    }
    return decimals;
}

/** Faixa e posição do valor no medidor. Os rótulos acompanham os limites (um rótulo a mais que os limites). */
export function gaugeState(value: number | null, min: number, max: number, thresholds: number[], labels: string[]): GaugeState {
    const lo = Math.min(min, max);
    const hi = Math.max(min, max) === lo ? lo + 1 : Math.max(min, max);
    const span = hi - lo;
    const sorted = thresholds.filter(t => isFinite(t)).sort((a, b) => a - b);
    const zones: GaugeZone[] = [];
    let previous = lo;
    for (let i = 0; i <= sorted.length; i++) {
        const end = i < sorted.length ? Math.min(hi, Math.max(lo, sorted[i])) : hi;
        if (end > previous) {
            zones.push({ from: (previous - lo) / span, to: (end - lo) / span, index: i, label: labels[i] ?? "", start: previous });
            previous = end;
        }
    }
    if (value === null) {
        return { min: lo, max: hi, position: 0, zone: -1, zoneLabel: "", zones };
    }
    const zone = sorted.filter(t => value >= t).length;
    return {
        min: lo,
        max: hi,
        position: Math.min(1, Math.max(0, (value - lo) / span)),
        zone,
        zoneLabel: labels[zone] ?? "",
        zones
    };
}

// ------------------------------------------------------------------ montagem

function isTextColumn(column: DataViewValueColumn): boolean {
    if (column.source.type?.text) {
        return true;
    }
    return column.values.some(v => typeof v === "string" && v !== "");
}

function lastFilled(values: PrimitiveValue[], numeric: boolean): number {
    for (let i = values.length - 1; i >= 0; i--) {
        const v = values[i];
        if (numeric ? toNumber(v) !== null : (v !== null && v !== undefined && v !== "")) {
            return i;
        }
    }
    return -1;
}

/** Número de uma medida para o bloco: ponto atual, soma ou média dos pontos. */
function aggregate(values: PrimitiveValue[], current: number, aggregation: Aggregation, hasAxis: boolean): number | null {
    if (!hasAxis || aggregation === "last") {
        return current >= 0 ? toNumber(values[current]) : null;
    }
    let sum = 0;
    let n = 0;
    for (const v of values) {
        const x = toNumber(v);
        if (x !== null) {
            sum += x;
            n++;
        }
    }
    if (n === 0) {
        return null;
    }
    return aggregation === "sum" ? sum : sum / n;
}

function textAt(values: PrimitiveValue[], current: number): string {
    const i = current >= 0 && values[current] !== null && values[current] !== undefined && values[current] !== ""
        ? current : lastFilled(values, false);
    return i >= 0 ? String(values[i]) : "";
}

/**
 * Formato de data no estilo do Excel e do DAX ("mmm/yy"): sem horas nem segundos, "m" é mês. O formatador
 * do Power BI lê "m" como minuto, então vira "M" (textos entre aspas ficam como estão).
 */
export function monthFormat(format: string | undefined): string | undefined {
    if (!format || /[hHs]/.test(format.replace(/"[^"]*"|'[^']*'|\\./g, ""))) {
        return format;
    }
    return format.replace(/("[^"]*"|'[^']*'|\\.)|m+/g, (match: string, literal: string | undefined) => literal ?? match.toUpperCase());
}

/** Mês de referência no ponto atual (ou no último preenchido), já como texto. */
function referenceAt(values: PrimitiveValue[], current: number, text: (value: PrimitiveValue) => string): string {
    const i = current >= 0 && values[current] !== null && values[current] !== undefined && values[current] !== ""
        ? current : lastFilled(values, false);
    return i >= 0 ? text(values[i]).trim() : "";
}

/**
 * Texto da pílula. Texto escolhido no painel > Texto da comparação (medida) > prefixo + nome do campo.
 * Com o mês de referência: depois do texto escolhido ou da medida ("vs mês anterior · out/26"), ou no lugar
 * do nome do campo ("vs out/26").
 */
export function comparisonLabel(custom: string, dynamic: string, reference: string, fieldName: string, prefix: string): string {
    const chosen = custom || dynamic;
    if (chosen) {
        return reference ? `${chosen} · ${reference}` : chosen;
    }
    return reference ? `${prefix}${reference}` : defaultComparisonLabel(fieldName, prefix);
}

/** Segundo número escolhido para a comparação (a opção do campo, ou a do card Comparações). */
function secondOf(source: DataViewMetadataColumn, fallback: SecondCalc): SecondCalc {
    const v = stringOption(source, COMPARISON_OPTIONS, "second", "inherit");
    return v === "none" || v === "diff" || v === "pct" || v === "pts" ? v : fallback;
}

/**
 * Texto do segundo número, com sinal (ex.: "−75", "+1,4%"). Vazio quando não há o que mostrar: sem base,
 * o mesmo cálculo do número principal, ou um campo que já é a variação (não há o valor comparado).
 */
export function secondDelta(
    value: number | null, base: number | null, delta: number | null, calc: DeltaCalc, second: SecondCalc, percentMeasure: boolean,
    text: (calc: DeltaCalc, magnitude: number) => string
): string {
    if (second === "none" || second === calc || delta === null || calc === "givenPct" || calc === "givenValue") {
        return "";
    }
    const d = computeDelta(value, base, second, percentMeasure);
    if (d === null || !isFinite(d)) {
        return "";
    }
    const direction = directionOf(d);
    return (direction > 0 ? "+" : direction < 0 ? "−" : "") + text(second, Math.abs(d));
}

/** Nome mostrado no bloco: o escolhido no painel (Blocos — por campo) ou o nome da medida. */
export function blockName(source: DataViewMetadataColumn): string {
    return stringOption(source, BLOCK_OPTIONS, "label", "").trim() || source.displayName;
}

function polarityOf(source: DataViewMetadataColumn, fallback: Polarity): Polarity {
    const v = stringOption(source, BLOCK_OPTIONS, "polarity", fallback);
    return v === "lower" || v === "neutral" || v === "higher" ? v : fallback;
}

/** Comparação: "vs " + nome do campo, a não ser que o nome já comece com "vs". */
export function defaultComparisonLabel(fieldName: string, prefix: string): string {
    const name = fieldName.trim();
    if (!prefix || /^vs\b/i.test(name)) {
        return name;
    }
    return prefix + name;
}

function hasData(value: PrimitiveValue | undefined): boolean {
    return toNumber(value) !== null || (typeof value === "string" && value.trim() !== "");
}

export interface AxisRange {
    /** Primeiro ponto do eixo que entra no painel. */
    start: number;
    /** Ponto depois do último que entra. */
    end: number;
    /** Havia mais de MAX_POINTS pontos com dado (ficam os últimos). */
    truncated: boolean;
}

/**
 * Pontos do eixo que entram no painel: do primeiro ao último em que algum Valor tem dado. O Power BI cria um ponto
 * do eixo para cada período em que qualquer medida do visual tem valor, e comparações como mês anterior e ano anterior
 * continuam respondendo onde o Valor está vazio: o mês depois do último, o ano seguinte, ou o calendário inteiro
 * quando a medida ignora o eixo. Sem esse corte, o minigráfico ficava espremido num canto. Acima de MAX_POINTS
 * pontos, ficam os últimos (os mais recentes). Sem nenhum Valor preenchido, vale o eixo todo.
 */
export function axisRange(columns: PrimitiveValue[][], total: number): AxisRange {
    let first = total;
    let last = -1;
    for (const values of columns) {
        for (let i = 0; i < first; i++) {
            if (hasData(values[i])) {
                first = i;
                break;
            }
        }
        for (let i = total - 1; i > last; i--) {
            if (hasData(values[i])) {
                last = i;
                break;
            }
        }
    }
    const end = last >= 0 ? last + 1 : total;
    let start = last >= 0 ? first : 0;
    const truncated = end - start > MAX_POINTS;
    if (truncated) {
        start = end - MAX_POINTS;
    }
    return { start, end, truncated };
}

export function buildKpiModel(categorical: DataViewCategorical | undefined, settings: KpiSettings, deps: KpiDeps): KpiResult {
    const values = categorical?.values;
    const allValues = values ? Array.from(values) : [];
    const valueColumns = allByRole(allValues, "value");
    if (valueColumns.length === 0) {
        return { missing: ["value"] };
    }
    const truncatedBlocks = valueColumns.length > MAX_BLOCKS;
    const blockColumns = valueColumns.slice(0, MAX_BLOCKS);
    const category = categorical?.categories?.find(c => c.source.roles?.["axis"]);
    const hasAxis = !!category && category.values.length > 0;
    const range = hasAxis ? axisRange(blockColumns.map(c => c.values), category!.values.length) : { start: 0, end: 1, truncated: false };
    const cut = (list: PrimitiveValue[]): PrimitiveValue[] => list.slice(range.start, range.end);

    const detailColumns = allByRole(allValues, "detail");
    const comparisonColumns = allByRole(allValues, "comparison");
    const labelColumns = allByRole(allValues, "comparisonLabel");
    const referenceColumns = allByRole(allValues, "comparisonDate");
    const tooltipColumns = allByRole(allValues, "tooltips");
    const headerColumn = byRole(allValues, "header");

    const detailBlock = assignBlocks(detailColumns.map(c => chosenBlock(c.source, DETAIL_OPTIONS)), blockColumns.length);
    const comparisonBlock = assignBlocks(comparisonColumns.map(c => chosenBlock(c.source, COMPARISON_OPTIONS)), blockColumns.length);

    const axisLabels = hasAxis ? cut(category!.values).map(v => deps.axisLabel(v, category!.source.format)) : [];

    const blocks: KpiBlock[] = blockColumns.map((column, index) => {
        const source = column.source;
        const raw = cut(column.values);
        const isText = isTextColumn(column);
        const current = lastFilled(raw, !isText);
        const value = isText ? null : aggregate(raw, current, settings.aggregation, hasAxis);
        const chosen = stringOption(source, BLOCK_OPTIONS, "display", "auto") as BlockDisplay;
        let display: KpiBlock["display"] = chosen === "auto" ? (hasAxis && !isText ? "sparkline" : "number") : chosen;
        if (display === "sparkline" && (!hasAxis || isText)) {
            display = "number";
        }
        if (display === "gauge" && isText) {
            display = "number";
        }
        const polarity = polarityOf(source, "higher");
        const spanOption = option(source, BLOCK_OPTIONS, "span");
        const span = typeof spanOption === "number" && isFinite(spanOption) ? Math.max(1, Math.min(4, Math.round(spanOption))) : 1;
        const labelSize = blockLabelSize(source);
        const percentMeasure = isPercentFormat(source.format);
        const basis = value === null ? undefined : Math.abs(value);
        const valueText = isText ? textAt(raw, current) : (value === null ? "" : deps.valueFormat(source, basis)(value));

        const details: KpiDetail[] = [];
        detailColumns.forEach((detail, j) => {
            if (detailBlock[j] !== index) {
                return;
            }
            const draw = cut(detail.values);
            const text = isTextColumn(detail);
            if (text) {
                const t = textAt(draw, current);
                if (t) {
                    details.push({ name: detail.source.displayName.trim(), text: t, isText: true });
                }
                return;
            }
            const n = aggregate(draw, current >= 0 ? current : lastFilled(draw, true), settings.aggregation, hasAxis);
            if (n !== null) {
                details.push({ name: detail.source.displayName.trim(), text: deps.detailFormat(detail.source)(n), isText: false });
            }
        });

        const comparisons: KpiComparison[] = [];
        comparisonColumns.forEach((comp, j) => {
            if (comparisonBlock[j] !== index) {
                return;
            }
            const cs = comp.source;
            const calc = stringOption(cs, COMPARISON_OPTIONS, "calc", "pct") as DeltaCalc;
            const compPolarity = stringOption(cs, COMPARISON_OPTIONS, "polarity", "inherit");
            const effective: Polarity = compPolarity === "higher" || compPolarity === "lower" || compPolarity === "neutral" ? compPolarity : polarity;
            const draw = cut(comp.values);
            const base = aggregate(draw, current >= 0 ? current : lastFilled(draw, true), settings.aggregation, hasAxis);
            const delta = isText ? null : computeDelta(value, base, calc, percentMeasure);
            const direction = directionOf(delta);
            const secondText = isText ? "" : secondDelta(value, base, delta, calc, secondOf(cs, settings.comparisonSecond), percentMeasure,
                (c, m) => deps.deltaText(c, m, source, percentMeasure));
            const labelColumn = labelColumns[j];
            const dynamicLabel = labelColumn ? textAt(cut(labelColumn.values), current) : "";
            const referenceColumn = referenceColumns[j];
            const reference = referenceColumn ? referenceAt(cut(referenceColumn.values), current, v => deps.referenceText(v, referenceColumn.source)) : "";
            const customLabel = stringOption(cs, COMPARISON_OPTIONS, "label", "").trim();
            const label = comparisonLabel(customLabel, dynamicLabel, reference, cs.displayName.trim(), settings.comparisonPrefix);
            comparisons.push({
                key: `c${j}`,
                queryName: cs.queryName || cs.displayName,
                fieldName: cs.displayName,
                label,
                calc,
                base,
                baseText: base === null ? "" : deps.plainFormat(cs.format ? cs : source)(base),
                delta,
                deltaText: delta === null ? "" : deps.deltaText(calc, Math.abs(delta), source, percentMeasure),
                secondText,
                direction,
                tone: toneOf(direction, effective)
            });
        });

        const tooltips: TooltipValue[] = tooltipColumns.map(t => {
            const draw = cut(t.values);
            if (isTextColumn(t)) {
                return { name: t.source.displayName, value: textAt(draw, current) };
            }
            const n = aggregate(draw, current >= 0 ? current : lastFilled(draw, true), settings.aggregation, hasAxis);
            return { name: t.source.displayName, value: n === null ? "" : deps.plainFormat(t.source)(n) };
        }).filter(t => t.value !== "");

        const spark = display === "sparkline"
            ? raw.map((v, i) => {
                const n = toNumber(v);
                return { label: axisLabels[i] ?? "", value: n, text: n === null ? "" : deps.plainFormat(source)(n) };
            })
            : null;
        const gauge = display === "gauge"
            ? gaugeState(value, settings.gaugeMin, settings.gaugeMax, settings.gaugeThresholds, settings.gaugeLabels)
            : null;

        return {
            index,
            key: `b${index}:${source.queryName || source.displayName}`,
            queryName: source.queryName || source.displayName,
            name: blockName(source),
            value,
            valueText,
            isText,
            polarity,
            display,
            span,
            labelSize,
            details,
            comparisons,
            spark,
            current,
            gauge,
            tooltips
        };
    });

    let header = settings.headerText;
    if (headerColumn) {
        const raw = cut(headerColumn.values);
        const text = textAt(raw, lastFilled(raw, false));
        if (text) {
            header = text;
        }
    }

    return {
        missing: [],
        model: {
            blocks,
            header,
            hasAxis,
            axisName: hasAxis ? category!.source.displayName : "",
            truncated: { blocks: truncatedBlocks, points: hasAxis && range.truncated }
        }
    };
}
