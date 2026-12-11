"use strict";

// Desenho do Histórico Comparativo: cabeçalho (título, seletor de métrica, Mensal / Acumulado), legenda
// interativa, faixas das linhas, colunas com a comparação, eixo (com o ano agrupado) e indicadores.
// Só DOM e SVG, sem innerHTML. Cores e tamanhos vêm do painel de formatação (HcConfig).

import powerbi from "powerbi-visuals-api";

import { ContrastColors, mix, readableText } from "../../common/src/colors";
import { ControlStyle, MultiState, checkDropdown, chooser, dropdown, multiChooser, segmented, toggleButtons } from "../../common/src/controls";
import { el, svgEl } from "../../common/src/dom";
import { renderEmptyState } from "../../common/src/emptyState";
import { textWidth } from "../../common/src/format";
import { Strings } from "../../common/src/i18n";
import { tint } from "../../common/src/presets";
import { KeyboardTarget, bindKeyboard } from "../../common/src/selection";
import { TooltipHelper } from "../../common/src/tooltip";
import { Tone } from "../../common/src/variation";
import { Box, InsidePlace, barLayout, insideSpot, placeMarkLabels, polylineBand, stackAbove, stackBelow } from "./labels";
import { HcData, HcView, Series, ViewComparison, ViewSeries, labelStep, selectiveLabels } from "./viewModel";

import ISelectionId = powerbi.visuals.ISelectionId;
import VisualTooltipDataItem = powerbi.extensibility.VisualTooltipDataItem;

type LegendItem = HcView["legend"][number];

export interface HcConfig {
    font: string;
    text: string;
    muted: string;
    panel: string;
    card: { background: string; padding: number; radius: number; borderWidth: number; borderColor: string; shadow: boolean };
    header: { text: string; fontSize: number; bold: boolean; uppercase: boolean; color: string };
    mode: { show: boolean; monthlyText: string; cumulativeText: string; fontSize: number; background: string; activeBackground: string; activeColor: string };
    metric: { style: "auto" | "buttons" | "dropdown"; label: string };
    columns: {
        maxWidth: number; ratio: number; radius: number; highlightLast: boolean; hoverColor: string;
        /** 1 = cor cheia; menos que 1 deixa ver o fundo (o contorno continua na cor cheia). */
        fillOpacity: number;
        /** 0 = sem borda. */
        borderWidth: number;
        /** null = a cor da própria coluna. */
        borderColor: string | null;
    };
    comparison: { style: "line" | "tick" | "ghost" | "side"; width: number; markers: boolean; labels: boolean; labelColor: string };
    lines: { placement: "band" | "same"; bandHeight: number; labels: "auto" | "last" | "none"; width: number; markers: boolean; showName: boolean };
    indicators: { show: boolean; fontSize: number; color: string; background: string };
    labels: {
        totals: boolean; position: "outside" | InsidePlace; segments: boolean; fontSize: number; color: string;
        insideAuto: boolean; insideColor: string;
    };
    xAxis: { fontSize: number; color: string; groups: boolean };
    yAxis: { show: boolean; grid: boolean; fontSize: number; color: string; gridColor: string };
    legend: { show: boolean; top: boolean; fontSize: number; color: string; seriesColor: boolean };
    /** Médias móveis (os valores vêm em view.averages); `colors` por chave da legenda. */
    average: {
        color: string; colors: Record<string, string>; width: number; dash: string;
        /** Valores escritos na linha: no primeiro e no último ponto, só no último ou nenhum. */
        labels: "ends" | "last" | "none";
        /** Valor da média no período de cada marco. */
        markValues: boolean;
        /** band: faixa própria logo acima das colunas (escala própria); same: sobre as colunas, na escala delas. */
        placement: "band" | "same";
        /** Parte da altura do gráfico ocupada pela faixa (0,1 a 0,6). */
        bandShare: number;
    };
    milestones: { width: number; dash: string; fontSize: number; bold: boolean; items: Milestone[] };
    hc: ContrastColors;
}

/** Marco num período do eixo: linha vertical com texto no alto do gráfico. */
export interface Milestone {
    /** Índice do período em data.categories. */
    index: number;
    text: string;
    color: string;
}

/** Traço da linha: contínua, tracejada ou pontilhada, proporcional à espessura. */
export function dashFor(style: string, width: number): string {
    const w = Math.max(1, width);
    return style === "dashed" ? `${w * 3} ${w * 2}` : style === "dotted" ? `${w} ${w * 1.6}` : "";
}

export type NumText = (value: number | null) => string;

export interface HcContext {
    data: HcData;
    view: HcView;
    cfg: HcConfig;
    strings: Strings;
    cumulative: boolean;
    /** Cor de cada série desenhada. */
    colorOf(series: Series, kind: "column" | "comparison" | "line", position: number): string;
    /** Rótulo curto (unidades iguais no gráfico todo). */
    labelText(series: Series): NumText;
    /** Valor exato (dicas). */
    exactText(series: Series): NumText;
    /** Variação para a dica: texto e tom. */
    delta(series: Series, current: number | null, base: number | null): { text: string; tone: Tone } | null;
    categoryId(index: number): ISelectionId;
    segmentId(index: number, series: Series): ISelectionId;
    isSelected(id: ISelectionId): boolean;
    hasSelection: boolean;
    select(ids: ISelectionId[], multi: boolean): void;
    contextMenu(id: ISelectionId | undefined, e: MouseEvent): void;
    toggleSeries(key: string): void;
    setMetric(metric: number): void;
    /** Medidas escolhidas no seletor com várias (posições no campo Colunas). */
    setPicked(metrics: number[]): void;
    setCumulative(on: boolean): void;
}

interface Segment {
    series: Series;
    x0: number;
    x1: number;
    y0: number;
    y1: number;
}

const BOLD = 600;
/** Linha de base do texto a partir do topo da caixa do rótulo (altura = tamanho da fonte). */
const BASE = 0.78;

interface LabelArgs {
    n: number;
    slot: number;
    slots: number;
    /** Colunas lado a lado em cada período (medidas e, no estilo "Coluna ao lado", comparações). */
    bars: number;
    subW: number;
    y0: number;
    lf: number;
    clf: number;
    geo: ColumnGeo[][];
    cmpPoints: Array<Array<{ x: number; y: number; v: number } | null>>;
    markBoxes(pos: number, x0: number, x1: number, inside: boolean): Box[];
    fade(pos: number, index: number): number;
    insideInk(fill: string): string;
    haloAt(pos: number, x: number, y: number): string;
    center(pos: number): number;
    /** Rótulo de cada posição lado a lado, no formato da sua medida. */
    slotLabels: NumText[];
    /** Espessura da borda das colunas (o rótulo de dentro não encosta nela). */
    border: number;
    cmpLabelsOn: boolean;
}

/** Onde a comparação é desenhada em cada período (centro e largura da sua marca). */
interface MarkGeometry {
    x(pos: number): number;
    w: number;
    yOf(v: number): number;
    y0: number;
    surface: string;
    fade(pos: number, index: number): number;
    /** Cor do período: com "Destaque do último período", os anteriores ficam numa versão clara. */
    muted(pos: number, color: string): string;
}

/** Cor da coluna da comparação no estilo "Coluna ao lado": versão clara, para a coluna atual continuar em evidência. */
const SIDE_TINT = 0.55;
function sideFill(color: string, hcOn: boolean): string {
    return hcOn ? "none" : tint(color, SIDE_TINT);
}
/** Borda da coluna da comparação ao lado: mais forte que o preenchimento, mas sem disputar com a coluna atual. */
function sideBorder(color: string, fixed: string | null): string {
    return fixed || tint(color, 0.3);
}

interface ColumnGeo {
    x: number;
    /** Topo da parte positiva (= linha do zero quando não há) e base da parte negativa. */
    posTop: number;
    negBottom: number;
    parts: number;
    /** Cor da parte da ponta (rótulo dentro da coluna). */
    fill: string;
}

function barPath(x: number, y: number, w: number, h: number, rTop: number, rBottom: number): string {
    const rt = Math.max(0, Math.min(rTop, w / 2, h));
    const rb = Math.max(0, Math.min(rBottom, w / 2, h - rt));
    return `M${x},${y + rt}` +
        (rt ? `Q${x},${y} ${x + rt},${y}` : "") +
        `L${x + w - rt},${y}` +
        (rt ? `Q${x + w},${y} ${x + w},${y + rt}` : "") +
        `L${x + w},${y + h - rb}` +
        (rb ? `Q${x + w},${y + h} ${x + w - rb},${y + h}` : "") +
        `L${x + rb},${y + h}` +
        (rb ? `Q${x},${y + h} ${x},${y + h - rb}` : "") +
        "Z";
}

/** Coluna com borda: o contorno fica por dentro (a coluna não cresce) e o arredondamento acompanha. */
function borderedPath(x: number, y: number, w: number, h: number, rTop: number, rBottom: number, border: number): string {
    const i = border / 2;
    return barPath(x + i, y + i, Math.max(0, w - border), Math.max(0, h - border), Math.max(0, rTop - i), Math.max(0, rBottom - i));
}

function niceTicks(lo: number, hi: number, count: number): number[] {
    const span = hi - lo;
    if (!(span > 0)) {
        return [lo];
    }
    const raw = span / Math.max(1, count);
    const pow = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map(m => m * pow).find(s => s >= raw) || raw;
    const ticks: number[] = [];
    for (let t = Math.ceil(lo / step) * step; t <= hi + step * 1e-6; t += step) {
        ticks.push(Math.abs(t) < step * 1e-9 ? 0 : t);
    }
    return ticks;
}

function text(parent: Element, x: number, y: number, value: string, attrs: Record<string, string | number> = {}): SVGTextElement {
    const t = svgEl("text", { x, y, ...attrs });
    t.textContent = value;
    parent.appendChild(t);
    return t;
}

export class HcRenderer {
    public readonly element: HTMLElement;
    private scrollLeft: number | undefined;
    /** Lista de várias escolhas aberta (continua aberta depois do redesenho ao marcar um item). */
    private pickState: MultiState = { open: false };
    private categoryCount = 0;

    constructor(container: HTMLElement, private tooltip: TooltipHelper, private strings: Strings) {
        this.element = el("div", "cv-root hc-root");
        container.appendChild(this.element);
    }

    public renderEmpty(title: string, missing: string[]): void {
        this.tooltip.hide();
        this.element.replaceChildren();
        renderEmptyState(this.element, title, this.strings("Empty_Text"), missing);
    }

    public render(ctx: HcContext, width: number, height: number, notes: string[]): void {
        this.tooltip.hide();
        const { cfg, view } = ctx;
        const hc = cfg.hc;
        const root = this.element;
        // O foco volta para o mesmo controle depois do redesenho (ex.: botão de métrica marcado pelo teclado).
        const active = document.activeElement as HTMLElement | null;
        const focusKey = active && root.contains(active) ? active.dataset?.focusKey : undefined;
        root.replaceChildren();
        root.style.width = width + "px";
        root.style.height = height + "px";
        root.style.fontFamily = cfg.font;
        root.style.color = hc.on ? hc.foreground : cfg.text;

        const card = el("div", "hc-card");
        const c = cfg.card;
        card.style.background = hc.on ? hc.background : c.background;
        card.style.padding = c.padding + "px";
        card.style.borderRadius = c.radius + "px";
        card.style.border = c.borderWidth > 0 ? `${c.borderWidth}px solid ${hc.on ? hc.foreground : c.borderColor}` : "none";
        card.style.boxShadow = c.shadow && !hc.on ? "0 1px 2px rgba(0,0,0,.06), 0 4px 14px rgba(0,0,0,.06)" : "none";
        root.appendChild(card);

        const head = this.header(ctx);
        if (head) {
            card.appendChild(head);
        }
        const legend = cfg.legend.show && view.legend.length >= 2 ? this.legend(ctx) : undefined;
        if (legend && cfg.legend.top) {
            card.appendChild(legend);
        }
        const body = el("div", "hc-body");
        card.appendChild(body);
        if (legend && !cfg.legend.top) {
            card.appendChild(legend);
        }
        if (notes.length) {
            root.appendChild(el("div", "cv-note", notes.join(" · ")));
        }
        const bw = body.clientWidth;
        const bh = body.clientHeight;
        if (bw > 40 && bh > 50) {
            this.chart(ctx, body, bw, bh);
        }
        if (focusKey) {
            for (const node of Array.from(root.querySelectorAll<HTMLElement>("[data-focus-key]"))) {
                if (node.dataset.focusKey === focusKey) {
                    node.focus();
                    break;
                }
            }
        }
    }

    // ------------------------------------------------------------- cabeçalho e legenda

    private header(ctx: HcContext): HTMLElement | undefined {
        const { cfg, view } = ctx;
        const hc = cfg.hc;
        const head = el("div", "hc-head");
        if (cfg.header.text) {
            const title = el("div", "hc-title", cfg.header.uppercase ? cfg.header.text.toUpperCase() : cfg.header.text);
            title.setAttribute("role", "heading");
            title.setAttribute("aria-level", "2");
            title.style.fontSize = cfg.header.fontSize + "px";
            title.style.fontWeight = cfg.header.bold ? String(BOLD + 100) : "400";
            title.style.color = hc.on ? hc.foreground : cfg.header.color;
            if (cfg.header.uppercase) {
                title.style.letterSpacing = ".06em";
            }
            title.title = cfg.header.text;
            head.appendChild(title);
        }
        const controls = el("div", "hc-controls");
        const style: ControlStyle = {
            fontFamily: cfg.font,
            fontSize: cfg.mode.fontSize,
            background: hc.on ? hc.background : cfg.mode.background,
            text: hc.on ? hc.foreground : cfg.muted,
            activeBackground: hc.on ? hc.foreground : cfg.mode.activeBackground,
            activeText: hc.on ? hc.background : cfg.mode.activeColor
        };
        if (view.picked.length) {
            // Várias escolhidas: botões que ligam e desligam, ou lista com caixas de marcar.
            const options = view.switchable.map((name, i) => ({ value: String(i), label: name }));
            const active = view.picked.map(String);
            const onChange = (v: string[]): void => ctx.setPicked(v.map(Number));
            const label = cfg.metric.label;
            const all = this.strings("Pick_All");
            controls.appendChild(cfg.metric.style === "buttons" ? toggleButtons(options, active, label, style, onChange)
                : cfg.metric.style === "dropdown" ? checkDropdown(options, active, label, style, onChange, this.pickState, all)
                    : multiChooser(options, active, label, style, onChange, this.pickState, all));
        } else if (view.switchable.length > 1) {
            const options = view.switchable.map((name, i) => ({ value: String(i), label: name }));
            const onChange = (v: string): void => ctx.setMetric(Number(v));
            const active = String(view.metric);
            const label = cfg.metric.label;
            controls.appendChild(cfg.metric.style === "buttons" ? segmented(options, active, label, style, onChange)
                : cfg.metric.style === "dropdown" ? dropdown(options, active, label, style, onChange)
                    : chooser(options, active, label, style, onChange));
        }
        if (cfg.mode.show) {
            controls.appendChild(segmented(
                [{ value: "m", label: cfg.mode.monthlyText || "Mensal" }, { value: "c", label: cfg.mode.cumulativeText || "Acumulado" }],
                ctx.cumulative ? "c" : "m", this.strings("Mode_Label"), style, v => ctx.setCumulative(v === "c")
            ));
        }
        if (controls.childElementCount) {
            head.appendChild(controls);
        }
        return head.childElementCount ? head : undefined;
    }

    private legend(ctx: HcContext): HTMLElement {
        const { cfg, view } = ctx;
        const hc = cfg.hc;
        const wrap = el("div", "hc-legend");
        wrap.setAttribute("role", "group");
        wrap.setAttribute("aria-label", this.strings("Legend_Label"));
        wrap.style.fontSize = cfg.legend.fontSize + "px";
        wrap.style.color = hc.on ? hc.foreground : cfg.legend.color;
        view.legend.forEach(item => {
            if (item.kind === "average") {
                const avgColor = hc.on ? hc.foreground : cfg.average.colors[item.key] || cfg.average.color;
                wrap.appendChild(this.legendButton(ctx, item, avgColor, sw => {
                    sw.appendChild(svgEl("line", {
                        x1: 1, x2: 17, y1: 5, y2: 5, stroke: avgColor, "stroke-width": 2,
                        "stroke-dasharray": dashFor(cfg.average.dash, 1.4), "stroke-linecap": cfg.average.dash === "dotted" ? "round" : "butt"
                    }));
                }));
                return;
            }
            const series = this.seriesByKey(ctx, item.key);
            if (!series) {
                return;
            }
            const kind = item.kind === "column" ? "column" : item.kind === "comparison" ? "comparison" : "line";
            const position = kind === "comparison" ? this.comparisonPosition(ctx, series) : item.colorIndex;
            const color = hc.on ? hc.foreground : ctx.colorOf(series, kind, position);
            wrap.appendChild(this.legendButton(ctx, item, color, sw => {
                this.legendSwatch(ctx, sw, kind, color, item.hidden);
            }));
        });
        return wrap;
    }

    private legendSwatch(ctx: HcContext, sw: SVGSVGElement, kind: "column" | "comparison" | "line", color: string, hidden: boolean): void {
        const { cfg } = ctx;
        const hc = cfg.hc;
        const border = hc.on ? 0 : Math.min(2, cfg.columns.borderWidth);
        if (kind === "column") {
            // Amostra como a coluna: preenchimento transparente e borda (contorno por dentro, como no gráfico).
            const b = hidden ? 1.5 : border;
            const i = hidden ? 0 : b;
            sw.appendChild(svgEl("rect", {
                x: 4 + i / 2, y: i / 2, width: 10 - i, height: 10 - i, rx: Math.max(0, 2 - i / 2),
                fill: hidden ? "none" : color, "fill-opacity": hc.on ? 1 : cfg.columns.fillOpacity,
                stroke: hidden ? color : cfg.columns.borderColor || color, "stroke-width": b
            }));
        } else if (kind === "comparison" && cfg.comparison.style === "ghost") {
            sw.appendChild(svgEl("rect", { x: 3, y: 0, width: 12, height: 10, rx: 2, fill: hidden ? "none" : tint(color, 0.72), stroke: color, "stroke-width": hidden ? 1.5 : 0 }));
        } else if (kind === "comparison" && cfg.comparison.style === "side") {
            const b = hidden || hc.on ? 1.5 : border;
            const i = hidden || hc.on ? 0 : b;
            sw.appendChild(svgEl("rect", {
                x: 4 + i / 2, y: i / 2, width: 10 - i, height: 10 - i, rx: Math.max(0, 2 - i / 2),
                fill: hidden ? "none" : sideFill(color, hc.on), "fill-opacity": hc.on ? 1 : cfg.columns.fillOpacity,
                stroke: hidden || hc.on ? color : sideBorder(color, cfg.columns.borderColor), "stroke-width": b
            }));
        } else if (kind === "comparison" && cfg.comparison.style === "tick") {
            sw.appendChild(svgEl("line", { x1: 2, x2: 16, y1: 5, y2: 5, stroke: color, "stroke-width": 2.5 }));
        } else {
            sw.appendChild(svgEl("line", {
                x1: 1, x2: 17, y1: 5, y2: 5, stroke: color, "stroke-width": 2,
                "stroke-dasharray": kind === "comparison" ? "4 3" : ""
            }));
            if (kind === "line") {
                sw.appendChild(svgEl("circle", { cx: 9, cy: 5, r: 3, fill: color }));
            }
        }
    }

    /** Botão da legenda: amostra, nome e clique para mostrar ou esconder. */
    private legendButton(ctx: HcContext, item: LegendItem, color: string, swatch: (sw: SVGSVGElement) => void): HTMLButtonElement {
        const { cfg } = ctx;
        const hc = cfg.hc;
        const button = el("button", "hc-leg-item" + (item.hidden ? " hc-off" : ""));
        button.type = "button";
        button.setAttribute("aria-pressed", String(!item.hidden));
        button.title = item.hidden ? this.strings("Legend_Show", item.name) : this.strings("Legend_Hide", item.name);
        const sw = svgEl("svg", { width: 18, height: 10, viewBox: "0 0 18 10", "aria-hidden": "true" });
        swatch(sw);
        button.appendChild(sw);
        const label = el("span", "hc-leg-text", item.name);
        if (cfg.legend.seriesColor && !hc.on) {
            // Texto na cor da série (opção): seminegrito para a cor clara continuar legível.
            label.style.color = color;
            label.style.fontWeight = String(BOLD);
        }
        button.appendChild(label);
        button.style.fontFamily = cfg.font;
        button.addEventListener("click", e => {
            e.stopPropagation();
            ctx.toggleSeries(item.key);
        });
        return button;
    }

    /** Posição da comparação na legenda: a primeira usa a cor da Comparação; as outras, as cores das séries. */
    private comparisonPosition(ctx: HcContext, series: Series): number {
        return Math.max(0, ctx.view.legend.filter(l => l.kind === "comparison").findIndex(l => l.key === series.key));
    }

    private seriesByKey(ctx: HcContext, key: string): Series | undefined {
        const d = ctx.data;
        return d.columns.find(s => s.key === key) || d.comparisons.find(s => s.key === key) || d.lines.find(s => s.key === key);
    }

    // ------------------------------------------------------------- gráfico

    private chart(ctx: HcContext, body: HTMLElement, bw: number, bh: number): void {
        const { cfg, view, data } = ctx;
        const hc = cfg.hc;
        const surface = hc.on ? hc.background : cfg.card.background;
        const ink = hc.on ? hc.foreground : cfg.text;
        const n = view.order.length;
        const xf = cfg.xAxis.fontSize;
        const lf = cfg.labels.fontSize;
        const indicators = cfg.indicators.show ? view.indicators : [];
        const showGroups = cfg.xAxis.groups && data.levels > 1 && !view.sorted;
        // Linhas em faixa própria: todas (card Linhas) ou só as medidas escolhidas no seletor que viraram linha
        // (unidade diferente da das colunas: nunca na escala delas).
        const bandLines = view.lines.filter(l => l.ownScale || cfg.lines.placement === "band");
        const sameLines = view.lines.filter(l => bandLines.indexOf(l) < 0);
        const lineBand = bandLines.length > 0;
        // Médias na faixa própria: uma faixa para cada média (cada uma com a sua escala, como as linhas).
        const avgBandCount = cfg.average.placement === "band" ? view.averages.length : 0;
        const avgBand = avgBandCount > 0;
        const positionOf = new Map<number, number>();
        view.order.forEach((index, pos) => positionOf.set(index, pos));

        // ---- escala das colunas (pilhas positivas e negativas, comparações e linhas na mesma escala)
        let hi = 0;
        let lo = 0;
        const stackRange = (index: number, slot: number): [number, number] => {
            let pos = 0;
            let neg = 0;
            for (const c of view.columns) {
                const v = c.slot === slot ? c.values[index] : null;
                if (v !== null && v > 0) {
                    pos += v;
                } else if (v !== null) {
                    neg += v;
                }
            }
            return [neg, pos];
        };
        for (const index of view.order) {
            for (let s = 0; s < view.slots; s++) {
                const [neg, pos] = stackRange(index, s);
                hi = Math.max(hi, pos);
                lo = Math.min(lo, neg);
            }
            for (const cmp of view.comparisons) {
                const v = cmp.values[index];
                if (v !== null) {
                    hi = Math.max(hi, v);
                    lo = Math.min(lo, v);
                }
            }
            for (const ln of sameLines) {
                const v = ln.values[index];
                if (v !== null) {
                    hi = Math.max(hi, v);
                    lo = Math.min(lo, v);
                }
            }
            for (const a of avgBand ? [] : view.averages) {
                const v = a.values[index];
                if (v !== null) {
                    hi = Math.max(hi, v);
                    lo = Math.min(lo, v);
                }
            }
        }
        if (hi === lo) {
            hi = lo + 1;
        }
        const yTicksAll = cfg.yAxis.show || cfg.yAxis.grid ? niceTicks(lo, hi, 4) : [];
        if (yTicksAll.length) {
            hi = Math.max(hi, yTicksAll[yTicksAll.length - 1]);
            lo = Math.min(lo, yTicksAll[0]);
        }
        const firstColumn = view.columns[0]?.series || data.columns[0] || data.lines[0];
        const yLabel = ctx.labelText(firstColumn);
        // Lado a lado, cada posição mostra o número no formato da sua medida (ex.: quantidade e R$ juntos).
        const slotLabels = view.totals.map((_, s) => {
            const own = view.columns.find(c => c.slot === s)?.series;
            return own ? ctx.labelText(own) : yLabel;
        });

        // ---- margem esquerda fixa: eixo Y e nomes dos indicadores
        let gutter = 0;
        if (cfg.yAxis.show && yTicksAll.length) {
            gutter = Math.max(gutter, ...yTicksAll.map(t => textWidth(yLabel(t), cfg.yAxis.fontSize, cfg.font)));
        }
        for (const ind of indicators) {
            gutter = Math.max(gutter, textWidth(ind.name, cfg.indicators.fontSize, cfg.font, true));
        }
        gutter = gutter > 0 ? Math.min(Math.round(bw * 0.32), Math.ceil(gutter) + 12) : 0;

        // ---- largura: rolagem horizontal quando não cabe (abre mostrando o período mais recente)
        const available = bw - gutter;
        const layout = barLayout(view.slots, view.comparisons.map(c => c.target), cfg.comparison.style === "side");
        const bars = layout.bars;
        const minSlot = Math.max(18, Math.min(cfg.columns.maxWidth, 32) * bars * 0.7 + layout.gaps + 6);
        const contentWidth = Math.max(available, n * minSlot);
        const scrolls = contentWidth > available + 0.5;
        const slot = n > 0 ? contentWidth / n : contentWidth;
        const H = Math.max(40, bh - (scrolls ? 12 : 0));

        // ---- marcos: texto no alto (uma linha por vez, descendo quando encosta) e linha vertical até o eixo
        const mk = cfg.milestones;
        const markRow = mk.fontSize + 6;
        const center = (pos: number): number => (pos + 0.5) * slot;
        const markItems = view.sorted ? [] : mk.items.filter(m => positionOf.has(m.index));
        const markPlaces = placeMarkLabels(
            markItems.map(m => ({ x: center(positionOf.get(m.index)!), width: m.text ? textWidth(m.text, mk.fontSize, cfg.font, mk.bold) : 0 })),
            contentWidth, Math.max(1, Math.min(4, Math.floor((H * 0.16) / markRow)))
        );
        const markRows = markPlaces.reduce((r, p) => Math.max(r, p.row + 1), 0);
        const markRoom = markRows ? markRows * markRow + 2 : 0;

        // ---- alturas
        const bandCount = bandLines.length;
        // Nome da linha na faixa só quando a legenda não aparece (senão repetiria a legenda).
        const legendShown = cfg.legend.show && view.legend.length >= 2;
        const showBandName = lineBand && cfg.lines.showName && !legendShown;
        const nameRow = showBandName ? xf + 6 : 0;
        // Faixas acima das colunas: uma por linha e, por último (logo acima das colunas), as das médias.
        // A das médias ocupa uma parte da altura do gráfico (para as subidas e descidas aparecerem), sem deixar
        // as colunas com menos de um terço da altura; cada média tem pelo menos 44 px.
        const bandsAll = bandCount + avgBandCount;
        const bandHeight = bandCount ? Math.max(30, Math.min(cfg.lines.bandHeight, (H * 0.42) / bandCount)) : 0;
        const bandsBottom = bandCount * bandHeight;
        const avgArea = avgBand ? Math.max(44 * avgBandCount, Math.min(H * cfg.average.bandShare, H * 0.66 - markRoom - bandsBottom)) : 0;
        const avgBandHeight = avgBand ? avgArea / avgBandCount : 0;
        const clf = Math.max(8, lf - 1);
        const cmpLabelsOn = cfg.comparison.labels && view.comparisons.length > 0;
        // Rótulos da comparação ficam acima do da coluna: reserva uma linha para cada um que se empilha.
        // Coluna ao lado: cada rótulo fica sobre a própria coluna (uma linha basta para quando dois se encostam).
        const cmpStack = cmpLabelsOn ? (view.slots > 1 || layout.side ? 1 : view.comparisons.length) : 0;
        // Lado a lado com números mais largos que a coluna: o rótulo da coluna baixa sobe por cima da vizinha alta
        // e os do mesmo período se empilham. Reserva uma linha para cada rótulo que acaba acima da coluna mais
        // alta de um período perto do topo (até 3).
        const estGroup = Math.min(slot * Math.max(0.1, Math.min(1, cfg.columns.ratio)), cfg.columns.maxWidth * bars + layout.gaps);
        const estSubW = Math.max(1, Math.min(cfg.columns.maxWidth, (estGroup - layout.gaps) / bars));
        let totalRows = 1;
        if (cfg.labels.totals && view.slots > 1) {
            const heights = view.order.map(index => {
                const h: number[] = new Array(bars).fill(0);
                view.totals.forEach((t, s) => (h[layout.slotBar[s]] = Math.max(0, t[index] ?? 0)));
                view.comparisons.forEach((c, k) => {
                    if (layout.cmpBar[k] >= 0) {
                        h[layout.cmpBar[k]] = Math.max(0, c.values[index] ?? 0);
                    }
                });
                return h;
            });
            const peak = Math.max(0, ...heights.map(h => Math.max(...h)));
            view.order.forEach((index, pos) => {
                const h = heights[pos];
                const top = Math.max(...h);
                if (peak <= 0 || top < peak * 0.8) {
                    return;
                }
                let rows = 0;
                view.totals.forEach((t, s) => {
                    const v = t[index];
                    const b = layout.slotBar[s];
                    if (v === null || v < 0) {
                        return;
                    }
                    const wide = textWidth(slotLabels[s](v), lf, cfg.font, true) > estSubW + 4;
                    if (h[b] >= top * 0.9 || (wide && [b - 1, b + 1].some(o => o >= 0 && o < bars && h[o] > h[b] && h[o] >= top * 0.9))) {
                        rows++;
                    }
                });
                totalRows = Math.max(totalRows, Math.min(3, rows));
            });
        }
        const totalsRoom = Math.max(6, (cfg.labels.totals ? lf + 8 + (totalRows - 1) * (lf + 3) : 0) + cmpStack * (clf + 4));
        const sameLineRoom = sameLines.length && cfg.lines.labels !== "none" ? lf + 8 : 0;
        const axisRoom = xf + 8 + (showGroups ? xf + 10 : 0);
        const indRow = cfg.indicators.fontSize + 10;
        const indRoom = indicators.length ? indicators.length * indRow + 6 : 0;
        const avgTop = (k: number): number => markRoom + bandsBottom + k * avgBandHeight;
        const colTop = avgTop(avgBandCount) + (bandsAll ? 6 : 0) + Math.max(totalsRoom, sameLineRoom);
        // Com negativos, os rótulos podem ir para baixo das colunas: espaço entre elas e o eixo.
        const belowRoom = lo < 0 ? (cfg.labels.totals ? lf + 6 : 0) + cmpStack * (clf + 4) : 0;
        const colBottom = Math.max(colTop + 20, H - axisRoom - indRoom - belowRoom);
        const axisTop = colBottom + belowRoom;
        const yOf = (v: number): number => colBottom - ((v - lo) / (hi - lo)) * (colBottom - colTop);
        const y0 = yOf(0);

        // ---- elementos
        const chartWrap = el("div", "hc-chart");
        body.appendChild(chartWrap);
        let gutterSvg: SVGSVGElement | undefined;
        if (gutter) {
            gutterSvg = svgEl("svg", { class: "hc-gutter", width: gutter, height: H, "aria-hidden": "true" });
            chartWrap.appendChild(gutterSvg);
        }
        const scroller = el("div", "hc-scroller");
        scroller.style.left = gutter + "px";
        scroller.style.width = available + "px";
        scroller.style.overflowX = scrolls ? "auto" : "hidden";
        chartWrap.appendChild(scroller);
        const overlay = el("div", "hc-overlay");
        overlay.style.left = gutter + "px";
        chartWrap.appendChild(overlay);
        const svg = svgEl("svg", { class: "hc-svg", width: contentWidth, height: H });
        svg.setAttribute("role", "img");
        svg.setAttribute("aria-label", this.strings("Chart_Aria", data.axisName, n));
        scroller.appendChild(svg);

        const layer = (cls: string): SVGGElement => {
            const g = svgEl("g", { class: cls });
            svg.appendChild(g);
            return g;
        };
        const gridLayer = layer("hc-grid");
        const hoverLayer = layer("hc-hover");
        const ghostLayer = layer("hc-ghosts");
        const columnLayer = layer("hc-columns");
        const comparisonLayer = layer("hc-comparisons");
        const markLayer = layer("hc-milestones");
        const averageLayer = layer("hc-average");
        const labelLayer = layer("hc-labels");
        const lineLayer = layer("hc-lines");
        const axisLayer = layer("hc-axis");
        const indicatorLayer = layer("hc-indicators");
        const hitLayer = layer("hc-hits");

        const slots = Math.max(1, view.slots);
        // Colunas de cada período lado a lado (as das medidas e, no estilo "Coluna ao lado", as das comparações).
        const groupMax = Math.min(slot * Math.max(0.1, Math.min(1, cfg.columns.ratio)), cfg.columns.maxWidth * bars + layout.gaps);
        const subW = Math.max(1, Math.min(cfg.columns.maxWidth, (groupMax - layout.gaps) / bars));
        const groupW = subW * bars + layout.gaps;
        const barX = (pos: number, b: number): number => center(pos) - groupW / 2 + b * subW + layout.offset[b];
        const subX = (pos: number, s: number): number => barX(pos, layout.slotBar[s]);
        /** Centro e largura da marca da comparação `k`: a própria coluna, a coluna que ela compara ou o grupo todo. */
        const cmpX = (pos: number, k: number): number => {
            const target = view.comparisons[k].target;
            return layout.side ? barX(pos, layout.cmpBar[k]) + subW / 2 : target < 0 ? center(pos) : subX(pos, target) + subW / 2;
        };
        const cmpW = (k: number): number => (layout.side || view.comparisons[k].target >= 0 ? subW : groupW);
        const lastPos = n - 1;
        // Período atual = o último com valor (meses futuros vazios no calendário não contam).
        let currentPos = lastPos;
        while (currentPos > 0 && view.columns.every(c => c.values[view.order[currentPos]] === null)) {
            currentPos--;
        }
        // Seleção: o que não está selecionado fica esmaecido (não some).
        const fade = (_pos: number, index: number): number => (ctx.hasSelection && !ctx.isSelected(ctx.categoryId(index)) ? 0.35 : 1);
        // Destaque do último período: os anteriores ficam numa versão clara da cor (sem transparência).
        const muted = (pos: number, color: string): string =>
            cfg.columns.highlightLast && !view.sorted && pos !== currentPos && !hc.on ? tint(color, 0.5) : color;
        /** Texto dentro da coluna: contraste automático com a cor da coluna ou a cor escolhida. */
        const insideInk = (fill: string): string => (cfg.labels.insideAuto ? readableText(fill, cfg.labels.color) : cfg.labels.insideColor);
        // Preenchimento transparente e borda (por dentro da coluna, sem mudar a largura). A cor que aparece é a da
        // coluna sobre o fundo: é ela que decide a cor do texto dentro.
        const fillOpacity = hc.on ? 1 : Math.max(0, Math.min(1, cfg.columns.fillOpacity));
        const border = hc.on ? 0 : Math.max(0, Math.min(cfg.columns.borderWidth, subW / 2));
        const seen = (color: string): string => (fillOpacity < 1 ? mix(color, surface, 1 - fillOpacity) : color);
        const borderOf = (pos: number, color: string): string => muted(pos, cfg.columns.borderColor || color);

        // ---- marcas da comparação (para os rótulos não ficarem por cima delas)
        const cmpStyle = cfg.comparison.style;
        const markPad = (Math.max(1, cfg.comparison.width) + 3) / 2;
        const cmpPoints = view.comparisons.map((cmp, k) => view.order.map((index, pos) => {
            const v = cmp.values[index];
            return v === null ? null : { x: cmpX(pos, k), y: yOf(v), v };
        }));
        // Médias móveis (pontos por posição): no centro da coluna de que são a média (lado a lado) ou do período.
        // Os rótulos desviam delas como desviam da linha da comparação.
        // Na faixa própria, cada média com a sua escala (do menor ao maior valor), como nas faixas das linhas.
        const avgNameRow = avgBand && !(cfg.legend.show && view.legend.length >= 2) ? xf + 6 : 0;
        const avgScale = (values: Array<number | null>, k: number): ((v: number) => number) => {
            if (!avgBand) {
                return yOf;
            }
            const vals = view.order.map(index => values[index]).filter((v): v is number => v !== null);
            let a0 = vals.length ? Math.min(...vals) : 0;
            let b0 = vals.length ? Math.max(...vals) : 1;
            if (a0 === b0) {
                const pad = Math.abs(a0) * 0.1 || 1;
                a0 -= pad;
                b0 += pad;
            }
            // Margem de meio rótulo em cima e embaixo: o valor cabe acima ou abaixo do ponto, dentro da faixa.
            const inset = cfg.average.labels !== "none" ? lf / 2 + 4 : 5;
            const plotTop = avgTop(k) + avgNameRow + inset;
            const plotBottom = avgTop(k) + avgBandHeight - inset;
            return v => plotBottom - ((v - a0) / (b0 - a0)) * Math.max(4, plotBottom - plotTop);
        };
        const avgLines = view.averages.map((a, k) => {
            const y = avgScale(a.values, k);
            return {
                average: a,
                band: k,
                color: hc.on ? hc.foreground : cfg.average.colors[a.key] || cfg.average.color,
                points: view.order.map((index, pos) => {
                    const v = a.values[index];
                    return v === null ? null : { x: a.slot >= 0 && a.slot < slots ? subX(pos, a.slot) + subW / 2 : center(pos), y: y(v), v, pos };
                })
            };
        });
        const avgPad = (Math.max(1, cfg.average.width) + 3) / 2;
        /** Marcas da comparação e as linhas das médias (sobre as colunas) no período `pos` entre x0 e x1. */
        const markBoxes = (pos: number, x0: number, x1: number, inside: boolean): Box[] => {
            const out = cmpBoxes(pos, x0, x1, inside);
            for (const line of avgBand ? [] : avgLines) {
                const band = polylineBand(line.points, pos, x0, x1, avgPad);
                if (band) {
                    out.push({ x0, x1, y0: band.y0, y1: band.y1 });
                }
            }
            return out;
        };
        /** Marcas da comparação no período `pos` entre x0 e x1. Dentro da coluna, a coluna clara atrás não atrapalha. */
        const cmpBoxes = (pos: number, x0: number, x1: number, inside: boolean): Box[] => {
            const out: Box[] = [];
            view.comparisons.forEach((cmp, k) => {
                const p = cmpPoints[k][pos];
                if (!p) {
                    return;
                }
                if (cmpStyle === "line") {
                    const band = polylineBand(cmpPoints[k], pos, x0, x1, cfg.comparison.markers ? Math.max(markPad, 5) : markPad);
                    if (band) {
                        out.push({ x0, x1, y0: band.y0, y1: band.y1 });
                    }
                    return;
                }
                if (cmpStyle === "ghost" && inside) {
                    return;
                }
                if (cmpStyle === "side") {
                    // A coluna da comparação inteira, da linha do zero até o valor.
                    out.push({ x0: p.x - subW / 2, x1: p.x + subW / 2, y0: Math.min(p.y, y0), y1: Math.max(p.y, y0) });
                    return;
                }
                const half = cmpW(k) / 2 + 4;
                const t = cmpStyle === "tick" ? markPad : 1;
                out.push({ x0: p.x - half, x1: p.x + half, y0: p.y - t, y1: p.y + t });
            });
            return out;
        };

        // ---- grade e eixo Y
        if (yTicksAll.length) {
            for (const t of yTicksAll) {
                const y = yOf(t);
                if (cfg.yAxis.grid && t !== 0) {
                    gridLayer.appendChild(svgEl("line", { x1: 0, x2: contentWidth, y1: y, y2: y, stroke: hc.on ? hc.foreground : cfg.yAxis.gridColor, "stroke-width": 1 }));
                }
                if (gutterSvg && cfg.yAxis.show) {
                    text(gutterSvg, gutter - 6, y + cfg.yAxis.fontSize * 0.35, yLabel(t), {
                        "text-anchor": "end", "font-size": cfg.yAxis.fontSize, fill: hc.on ? hc.foreground : cfg.yAxis.color
                    });
                }
            }
        }

        // ---- comparação atrás (coluna clara)
        const comparisonColors = view.comparisons.map(cmp => (hc.on ? hc.foreground : ctx.colorOf(cmp.series, "comparison", this.comparisonPosition(ctx, cmp.series))));
        /** Contorno do rótulo: a cor do fundo ou, sobre a coluna clara atrás, a cor dela (sem "adesivo" branco). */
        const haloAt = (pos: number, x: number, y: number): string => {
            if (cmpStyle !== "ghost" || hc.on) {
                return surface;
            }
            for (let k = 0; k < view.comparisons.length; k++) {
                const p = cmpPoints[k][pos];
                const half = (cmpW(k) + 8) / 2;
                if (p && Math.abs(x - p.x) <= half && y >= Math.min(p.y, y0) && y <= Math.max(p.y, y0)) {
                    return tint(comparisonColors[k], 0.78);
                }
            }
            return surface;
        };
        if (cfg.comparison.style === "ghost") {
            view.comparisons.forEach((cmp, k) => {
                for (const index of view.order) {
                    const v = cmp.values[index];
                    if (v === null || v === 0) {
                        continue;
                    }
                    const pos = positionOf.get(index)!;
                    const w = cmpW(k) + 8;
                    const x = cmpX(pos, k) - w / 2;
                    const top = Math.min(yOf(v), y0);
                    const h = Math.abs(yOf(v) - y0);
                    ghostLayer.appendChild(svgEl("path", {
                        d: barPath(x, top, w, h, v > 0 ? cfg.columns.radius : 0, v < 0 ? cfg.columns.radius : 0),
                        fill: hc.on ? "none" : tint(comparisonColors[k], 0.78),
                        stroke: hc.on ? hc.foreground : "none",
                        opacity: fade(pos, index)
                    }));
                }
            });
        }

        // ---- colunas
        const segments: Segment[][] = data.categories.map(() => []);
        const geo: ColumnGeo[][] = view.order.map(() => []);
        const columnColor = (c: ViewSeries): string => (hc.on ? hc.foreground : ctx.colorOf(c.series, "column", c.colorIndex));
        for (const index of view.order) {
            const pos = positionOf.get(index)!;
            const g = svgEl("g", { opacity: fade(pos, index) });
            columnLayer.appendChild(g);
            for (let s = 0; s < slots; s++) {
                const inSlot = view.columns.filter(c => c.slot === s && c.values[index] !== null && c.values[index] !== 0);
                const positives = inSlot.filter(c => (c.values[index] as number) > 0);
                const negatives = inSlot.filter(c => (c.values[index] as number) < 0);
                const x = subX(pos, s);
                const stack = (list: ViewSeries[], up: boolean): void => {
                    let acc = 0;
                    list.forEach((c, k) => {
                        const v = c.values[index] as number;
                        const from = yOf(acc);
                        acc += v;
                        const to = yOf(acc);
                        const top = Math.min(from, to);
                        const h = Math.max(0.5, Math.abs(to - from));
                        const outer = k === list.length - 1;
                        const rTop = up && outer ? cfg.columns.radius : 0;
                        const rBottom = !up && outer ? cfg.columns.radius : 0;
                        if (border > 0) {
                            // Com borda, as partes da pilha ficam a 2px uma da outra (no lugar do fio na cor do fundo).
                            const gapTop = (up ? !outer : k > 0) ? 1 : 0;
                            const gapBottom = (up ? k > 0 : !outer) ? 1 : 0;
                            const ph = Math.max(0.5, h - gapTop - gapBottom);
                            g.appendChild(svgEl("path", {
                                d: borderedPath(x, top + gapTop, subW, ph, rTop, rBottom, Math.min(border, ph)),
                                fill: muted(pos, columnColor(c)), "fill-opacity": fillOpacity,
                                stroke: borderOf(pos, columnColor(c)), "stroke-width": Math.min(border, ph)
                            }));
                        } else {
                            g.appendChild(svgEl("path", {
                                d: barPath(x, top, subW, h, rTop, rBottom),
                                fill: hc.on ? (k % 2 ? hc.background : hc.foreground) : muted(pos, columnColor(c)),
                                "fill-opacity": fillOpacity,
                                stroke: hc.on ? hc.foreground : "none"
                            }));
                        }
                        segments[index].push({ series: c.series, x0: x, x1: x + subW, y0: top, y1: top + h });
                        // Fio de 2px na cor do fundo entre as partes da pilha.
                        if (!outer && border === 0) {
                            g.appendChild(svgEl("line", { x1: x, x2: x + subW, y1: to, y2: to, stroke: surface, "stroke-width": 2 }));
                        }
                        if (cfg.labels.segments && list.length > 1) {
                            // Valor dentro da parte: no meio, desviando do traço ou da linha da comparação.
                            const t = ctx.labelText(c.series)(v);
                            const half = textWidth(t, lf, cfg.font) / 2 + 2;
                            const cx = x + subW / 2;
                            const spot = half * 2 + 2 <= subW
                                ? insideSpot(cx - half, cx + half, top + 2, top + h - 2, lf, "center", up, markBoxes(pos, cx - half, cx + half, true))
                                : null;
                            if (spot !== null) {
                                text(g, cx, spot + lf * BASE, t, {
                                    "text-anchor": "middle", "font-size": lf,
                                    fill: hc.on ? (k % 2 ? hc.foreground : hc.background) : insideInk(seen(muted(pos, columnColor(c))))
                                });
                            }
                        }
                    });
                };
                stack(positives, true);
                stack(negatives, false);
                const [neg, posSum] = stackRange(index, s);
                const end = positives.length ? positives[positives.length - 1] : negatives[negatives.length - 1];
                geo[pos][s] = {
                    x, posTop: yOf(posSum), negBottom: yOf(neg), parts: inSlot.length,
                    fill: end ? seen(muted(pos, columnColor(end))) : surface
                };
            }
        }

        // ---- comparações: coluna ao lado, linha tracejada ou traço sobre a coluna
        view.comparisons.forEach((cmp, k) => this.comparison(ctx, cmp, comparisonColors[k], comparisonLayer, positionOf, {
            x: pos => cmpX(pos, k), w: cmpW(k), yOf, y0, surface, fade, muted
        }));

        // ---- marcos: linha vertical no período, do alto da linha do texto até o eixo; os textos por cima de todas
        const markTop = (k: number): number => (markPlaces[k].row >= 0 ? markPlaces[k].row * markRow + 1 : markRoom + 1);
        markItems.forEach((m, k) => {
            const x = center(positionOf.get(m.index)!);
            const top = markTop(k);
            const color = hc.on ? hc.foreground : m.color;
            const width = Math.max(0.5, mk.width);
            markLayer.appendChild(svgEl("line", { x1: x, x2: x, y1: top, y2: axisTop, stroke: surface, "stroke-width": width + 2, opacity: 0.7 }));
            markLayer.appendChild(svgEl("line", {
                x1: x, x2: x, y1: top, y2: axisTop, stroke: color, "stroke-width": width,
                "stroke-dasharray": dashFor(mk.dash, width), "stroke-linecap": mk.dash === "dotted" ? "round" : "butt"
            }));
            markLayer.appendChild(svgEl("circle", { cx: x, cy: top + 2, r: 3, fill: color, stroke: surface, "stroke-width": 1.5 }));
        });
        markItems.forEach((m, k) => {
            const place = markPlaces[k];
            const room = place.x1 - place.x0;
            const full = textWidth(m.text, mk.fontSize, cfg.font, mk.bold);
            // Encurtado sem espaço nem para "A…": fica só a linha (o texto aparece na dica).
            if (place.row < 0 || (room + 0.5 < full && room < 14)) {
                return;
            }
            const value = this.fitText(m.text, room + 0.5, mk.fontSize, cfg.font, mk.bold);
            text(markLayer, place.anchor === "start" ? place.x0 : place.x1, markTop(k) + mk.fontSize * BASE + 1, value, {
                "text-anchor": place.anchor, "font-size": mk.fontSize, "font-weight": mk.bold ? BOLD : 400,
                fill: ink, stroke: surface, "stroke-width": 3, "paint-order": "stroke"
            });
        });

        // ---- médias móveis: na faixa própria ou na escala das colunas, interrompidas onde não há valor
        const avgWidth = Math.max(0.5, cfg.average.width);
        for (const line of avgNameRow ? avgLines : []) {
            // Sem legenda, o nome da média fica no alto da sua faixa (como nas faixas das linhas).
            const name = el("div", "hc-band-name", line.average.name);
            name.style.top = avgTop(line.band) + "px";
            name.style.fontSize = xf + "px";
            name.style.color = hc.on ? hc.foreground : cfg.muted;
            const dot = el("span", "hc-band-dot");
            dot.style.background = line.color;
            name.prepend(dot);
            overlay.appendChild(name);
        }
        for (const line of avgLines) {
            let d = "";
            let open = false;
            line.points.forEach(p => {
                if (!p) {
                    open = false;
                    return;
                }
                d += (open ? "L" : "M") + p.x + "," + p.y;
                open = true;
            });
            if (!d) {
                continue;
            }
            averageLayer.appendChild(svgEl("path", { d, fill: "none", stroke: surface, "stroke-width": avgWidth + 3, "stroke-linejoin": "round", opacity: 0.85 }));
            averageLayer.appendChild(svgEl("path", {
                d, fill: "none", stroke: line.color, "stroke-width": avgWidth, "stroke-linejoin": "round",
                "stroke-linecap": cfg.average.dash === "dotted" ? "round" : "butt", "stroke-dasharray": dashFor(cfg.average.dash, avgWidth)
            }));
            const last = [...line.points].reverse().find(p => p !== null);
            if (last) {
                averageLayer.appendChild(svgEl("circle", { cx: last.x, cy: last.y, r: 3.5, fill: line.color, stroke: surface, "stroke-width": 2 }));
            }
        }

        // ---- rótulos de dados (coluna e comparação), seletivos quando não cabem
        const placedLabels = this.dataLabels(ctx, labelLayer, {
            n, slot, slots, bars, subW, y0, lf, clf, geo, cmpPoints, markBoxes, fade, insideInk, haloAt,
            center, slotLabels, cmpLabelsOn, border
        });

        // ---- valores da média: no primeiro e no último ponto (ou só no último) e no período de cada marco
        const avgTaken: Box[] = [];
        const overlaps = (a: Box, b: Box): boolean => a.x0 < b.x1 + 2 && b.x0 < a.x1 + 2 && a.y0 < b.y1 + 1 && b.y0 < a.y1 + 1;
        const markPositions = new Set(cfg.average.markValues ? markItems.map(m => positionOf.get(m.index)!) : []);
        for (const line of avgLines) {
            const filled = line.points.filter((p): p is NonNullable<typeof p> => p !== null);
            if (!filled.length) {
                continue;
            }
            // Pontas sempre aparecem; os marcos, quando há lugar. Ponta que cai num marco fica ao lado da linha dele.
            const requests: Array<{ k: number; end: boolean }> = [];
            if (cfg.average.labels !== "none") {
                const ends = cfg.average.labels === "ends" && filled.length > 1 ? [0, filled.length - 1] : [filled.length - 1];
                ends.forEach(k => requests.push({ k, end: true }));
            }
            filled.forEach((p, k) => {
                if (markPositions.has(p.pos) && !requests.some(r => r.k === k)) {
                    requests.push({ k, end: false });
                }
            });
            for (const { k, end } of requests) {
                const p = filled[k];
                const mark = markPositions.has(p.pos);
                const t = (line.average.series ? ctx.labelText(line.average.series) : yLabel)(p.v);
                const w = textWidth(t, lf, cfg.font) + 4;
                // No marco, o número fica ao lado da linha vertical (à direita; perto da borda, à esquerda), sem
                // encostar nela nem no ponto (lado a lado, o ponto fica no centro da coluna, fora da linha);
                // nas pontas, centrado no ponto.
                const lineX = center(p.pos);
                const right = Math.max(p.x, lineX) + 4 + w <= contentWidth;
                const x0 = mark
                    ? (right ? Math.max(p.x, lineX) + 4 : Math.min(p.x, lineX) - 4 - w)
                    : Math.min(contentWidth - w, Math.max(0, p.x - w / 2));
                const x1 = x0 + w;
                // Vizinho na linha do lado do número: ele vai para o lado oposto ao do traço (acima se o traço desce).
                const next = mark ? filled[right ? k + 1 : k - 1] : filled[k === 0 ? 1 : k - 1];
                const preferBelow = next !== undefined && next.y < p.y;
                const above: Box = { x0, x1, y0: p.y - 5 - lf, y1: p.y - 5 };
                const below: Box = { x0, x1, y0: p.y + 5, y1: p.y + 5 + lf };
                let box: Box | undefined;
                if (avgBand) {
                    const top = avgTop(line.band) + avgNameRow;
                    const bottom = avgTop(line.band) + avgBandHeight;
                    const ok = (b: Box): boolean => b.y0 >= top && b.y1 <= bottom && !avgTaken.some(o => overlaps(o, b));
                    const order = preferBelow ? [below, above] : [above, below];
                    box = order.find(ok);
                    if (!box && end) {
                        // Ponta sem lugar livre: fica no lado que cabe na faixa mesmo assim.
                        box = preferBelow ? (below.y1 <= bottom ? below : above) : (above.y0 >= top ? above : below);
                    }
                } else {
                    // Sobre as colunas: acima do ponto, desviando dos rótulos delas, da comparação e das outras médias.
                    const taken = placedLabels[p.pos] || (placedLabels[p.pos] = []);
                    const blockers = cmpBoxes(p.pos, x0, x1, false).concat(taken, avgTaken);
                    box = stackAbove(x0, x1, p.y - 6, lf, blockers);
                    if (box.y0 < markRoom) {
                        box = stackBelow(x0, x1, p.y + 6, lf, blockers);
                    }
                    taken.push(box);
                }
                if (!box) {
                    continue;
                }
                avgTaken.push(box);
                if (mark) {
                    averageLayer.appendChild(svgEl("circle", { cx: p.x, cy: p.y, r: 3, fill: line.color, stroke: surface, "stroke-width": 1.5 }));
                }
                // Sem negrito, para não se confundir com o total da coluna.
                text(averageLayer, (box.x0 + box.x1) / 2, box.y0 + lf * BASE, t, {
                    "text-anchor": "middle", "font-size": lf, fill: ink,
                    stroke: surface, "stroke-width": 3, "paint-order": "stroke"
                });
            }
        }

        // ---- linha de base
        axisLayer.appendChild(svgEl("line", { x1: 0, x2: contentWidth, y1: y0, y2: y0, stroke: hc.on ? hc.foreground : cfg.yAxis.gridColor, "stroke-width": 1 }));

        // ---- linhas: faixa própria (uma por linha) ou na escala das colunas
        view.lines.forEach(ln => {
            const color = hc.on ? hc.foreground : ctx.colorOf(ln.series, "line", ln.colorIndex);
            const k = bandLines.indexOf(ln);
            if (k >= 0) {
                const top = markRoom + k * bandHeight;
                const plotTop = top + nameRow + lf + 6;
                const plotBottom = top + bandHeight - 6;
                if (showBandName) {
                    const name = el("div", "hc-band-name", ln.series.name);
                    name.style.top = top + "px";
                    name.style.fontSize = xf + "px";
                    name.style.color = hc.on ? hc.foreground : cfg.muted;
                    const dot = el("span", "hc-band-dot");
                    dot.style.background = color;
                    name.prepend(dot);
                    overlay.appendChild(name);
                }
                const vals = ln.values.filter((v): v is number => v !== null);
                let a = vals.length ? Math.min(...vals) : 0;
                let b = vals.length ? Math.max(...vals) : 1;
                if (a === b) {
                    const pad = Math.abs(a) * 0.1 || 1;
                    a -= pad;
                    b += pad;
                }
                const yLine = (v: number): number => plotBottom - ((v - a) / (b - a)) * Math.max(4, plotBottom - plotTop);
                this.line(ctx, ln, color, lineLayer, positionOf, center, yLine, slot, surface, ink);
            } else {
                this.line(ctx, ln, color, lineLayer, positionOf, center, yOf, slot, surface, ink);
            }
        });

        // ---- eixo X: rótulos (com passo quando não cabem) e o nível de cima agrupado
        const labels = view.order.map(index => {
            const cat = data.categories[index];
            return view.sorted ? cat.path.join(" ") : cat.label;
        });
        const widest = labels.reduce((m, t) => Math.max(m, textWidth(t, xf, cfg.font)), 0);
        const step = labelStep(slot, widest);
        const axisY = axisTop + xf + 4;
        labels.forEach((label, pos) => {
            if ((lastPos - pos) % step !== 0) {
                return;
            }
            const strong = cfg.columns.highlightLast && !view.sorted && pos === currentPos;
            text(axisLayer, center(pos), axisY, label, {
                "text-anchor": "middle", "font-size": xf, fill: hc.on ? hc.foreground : strong ? ink : cfg.xAxis.color,
                "font-weight": strong ? BOLD : 400
            });
        });
        if (showGroups) {
            const gy = axisY + xf + 8;
            let start = 0;
            for (let pos = 1; pos <= n; pos++) {
                const current = data.categories[view.order[start]];
                const next = pos < n ? data.categories[view.order[pos]] : undefined;
                if (next && next.groupKey === current.groupKey) {
                    continue;
                }
                const x0 = start * slot;
                const x1 = pos * slot;
                const label = current.groupLabel;
                if (textWidth(label, xf, cfg.font, true) <= x1 - x0 - 4) {
                    text(axisLayer, (x0 + x1) / 2, gy, label, { "text-anchor": "middle", "font-size": xf, "font-weight": BOLD, fill: hc.on ? hc.foreground : cfg.xAxis.color });
                }
                if (start > 0) {
                    axisLayer.appendChild(svgEl("line", { x1: x0, x2: x0, y1: axisTop + 4, y2: gy + 3, stroke: hc.on ? hc.foreground : cfg.yAxis.gridColor, "stroke-width": 1 }));
                }
                start = pos;
            }
        }

        // ---- indicadores (faixas sob o eixo)
        indicators.forEach((ind, r) => {
            const top = axisTop + axisRoom + 4 + r * indRow;
            const h = indRow - 4;
            const fill = hc.on ? hc.background : cfg.indicators.background;
            indicatorLayer.appendChild(svgEl("rect", { x: 0, y: top, width: contentWidth, height: h, rx: 6, fill, stroke: hc.on ? hc.foreground : "none" }));
            if (gutterSvg) {
                gutterSvg.appendChild(svgEl("rect", { x: 0, y: top, width: gutter + 8, height: h, rx: 6, fill, stroke: "none" }));
                text(gutterSvg, 8, top + h / 2 + cfg.indicators.fontSize * 0.35, this.fitText(ind.name, gutter - 10, cfg.indicators.fontSize, cfg.font), {
                    "font-size": cfg.indicators.fontSize, "font-weight": BOLD, fill: hc.on ? hc.foreground : cfg.indicators.color
                });
            }
            const format = ctx.labelText(ind);
            view.order.forEach((index, pos) => {
                const raw = ind.texts[index] ?? (ind.values[index] === null ? "" : format(ind.values[index]));
                if (!raw || textWidth(raw, cfg.indicators.fontSize, cfg.font) > slot - 2) {
                    return;
                }
                text(indicatorLayer, center(pos), top + h / 2 + cfg.indicators.fontSize * 0.35, raw, {
                    "text-anchor": "middle", "font-size": cfg.indicators.fontSize, fill: hc.on ? hc.foreground : cfg.indicators.color
                });
            });
        });

        // ---- interação: área de cada período (dica, clique, menu de contexto, teclado)
        const hover = svgEl("rect", { class: "hc-hover-band", x: 0, y: colTop - totalsRoom + 2, width: Math.max(0, slot - 2), height: Math.max(0, axisTop - colTop + totalsRoom + xf + 6), rx: 6, fill: hc.on ? "none" : cfg.columns.hoverColor, stroke: hc.on ? hc.foreground : "none" });
        hover.style.display = "none";
        hoverLayer.appendChild(hover);
        const live = el("div", "cv-sr-only");
        live.setAttribute("aria-live", "polite");
        chartWrap.appendChild(live);
        const showHover = (pos: number): void => {
            if (pos < 0) {
                hover.style.display = "none";
                return;
            }
            hover.setAttribute("x", String(pos * slot + 1));
            hover.style.display = "";
        };
        const segmentAt = (index: number, x: number, y: number): Segment | undefined =>
            segments[index].find(sg => x >= sg.x0 - 1 && x <= sg.x1 + 1 && y >= sg.y0 - 1 && y <= sg.y1 + 1);
        const pointer = (e: MouseEvent): [number, number] => {
            const box = svg.getBoundingClientRect();
            return [e.clientX - box.left, e.clientY - box.top];
        };
        view.order.forEach((index, pos) => {
            const hit = svgEl("rect", { class: "hc-hit", x: pos * slot, y: 0, width: slot, height: H, fill: "transparent" });
            const move = (e: MouseEvent): void => {
                showHover(pos);
                const [x, y] = pointer(e);
                const sg = segmentAt(index, x, y);
                this.tooltip.show(e, { items: this.tooltipItems(ctx, index, sg?.series), ids: [ctx.categoryId(index)] });
            };
            hit.addEventListener("mouseenter", move);
            hit.addEventListener("mousemove", move);
            hit.addEventListener("mouseleave", () => {
                showHover(-1);
                this.tooltip.hide();
            });
            hit.addEventListener("click", (e: MouseEvent) => {
                e.stopPropagation();
                const [x, y] = pointer(e);
                const sg = data.hasLegend ? segmentAt(index, x, y) : undefined;
                ctx.select([sg ? ctx.segmentId(index, sg.series) : ctx.categoryId(index)], e.ctrlKey || e.metaKey || e.shiftKey);
            });
            hit.addEventListener("contextmenu", (e: MouseEvent) => {
                const [x, y] = pointer(e);
                const sg = data.hasLegend ? segmentAt(index, x, y) : undefined;
                ctx.contextMenu(sg ? ctx.segmentId(index, sg.series) : ctx.categoryId(index), e);
            });
            hitLayer.appendChild(hit);
        });

        // Teclado: Tab entra, setas percorrem os períodos, Enter seleciona, Esc sai.
        scroller.tabIndex = 0;
        scroller.setAttribute("role", "listbox");
        scroller.setAttribute("aria-label", this.strings("Chart_Aria", data.axisName, n));
        const keyboard: KeyboardTarget = {
            count: () => n,
            focus: pos => {
                showHover(pos);
                if (pos < 0) {
                    this.tooltip.hide();
                    return;
                }
                const left = pos * slot;
                if (left < scroller.scrollLeft || left + slot > scroller.scrollLeft + available) {
                    scroller.scrollLeft = Math.max(0, left - available / 2);
                }
                const index = view.order[pos];
                const items = this.tooltipItems(ctx, index);
                live.textContent = items.map(i => `${i.displayName}: ${i.value}`).join("; ");
                const box = svg.getBoundingClientRect();
                const at = new MouseEvent("mousemove", { clientX: box.left + center(pos), clientY: box.top + colTop });
                this.tooltip.show(at, { items, ids: [ctx.categoryId(index)] });
            },
            activate: (pos, multi) => ctx.select([ctx.categoryId(view.order[pos])], multi),
            leave: () => {
                showHover(-1);
                this.tooltip.hide();
            }
        };
        bindKeyboard(scroller, keyboard);

        // Rolagem: lembra a posição; na primeira vez mostra o período mais recente.
        if (scrolls) {
            const remembered = this.categoryCount === n ? this.scrollLeft : undefined;
            scroller.scrollLeft = remembered ?? contentWidth;
            scroller.addEventListener("scroll", () => {
                this.scrollLeft = scroller.scrollLeft;
            });
        } else {
            this.scrollLeft = undefined;
        }
        this.categoryCount = n;
    }

    /**
     * Rótulos de dados de cada período. O da coluna fica acima dela ou dentro (topo, meio ou base); dentro,
     * encosta no traço ou na linha da comparação em vez de ficar embaixo deles, e vai para cima quando não cabe.
     * O da comparação fica logo acima da sua marca ou, se a marca está dentro da coluna, acima do rótulo da coluna.
     */
    /** Desenha os rótulos de dados e devolve as caixas ocupadas em cada período. */
    private dataLabels(ctx: HcContext, parent: SVGGElement, a: LabelArgs): Box[][] {
        const { cfg, view } = ctx;
        const hc = cfg.hc;
        const columnsOn = cfg.labels.totals && view.columns.length > 0;
        const occupied: Box[][] = [];
        if (!columnsOn && !a.cmpLabelsOn) {
            return occupied;
        }
        const { lf, clf, slots, subW } = a;
        // Rótulo inteiro dentro do gráfico: nas pontas, desliza para dentro; sem lugar abaixo do topo, não aparece.
        const width = a.n * a.slot;
        const fitX = (cx: number, half: number): number => Math.max(half, Math.min(width - half, cx));
        const ink = hc.on ? hc.foreground : cfg.labels.color;
        const cmpInk = hc.on ? hc.foreground : cfg.comparison.labelColor;
        const halo = (pos: number, x: number, box: Box): Record<string, string | number> =>
            ({ stroke: a.haloAt(pos, x, (box.y0 + box.y1) / 2), "stroke-width": 3, "stroke-linejoin": "round", "paint-order": "stroke" });

        // Textos e quais períodos mostram rótulo: todos quando cabem; senão o último, o maior e o menor
        // (a comparação acompanha os períodos escolhidos para as colunas).
        const colTexts = view.totals.map((t, s) => view.order.map(index => (t[index] === null ? "" : a.slotLabels[s](t[index]))));
        const cmpTexts = view.comparisons.map(cmp => {
            const f = ctx.labelText(cmp.series);
            return view.order.map(index => (cmp.values[index] === null ? "" : f(cmp.values[index])));
        });
        const room = a.bars > 1 ? subW + 4 : a.slot - 4;
        const side = cfg.comparison.style === "side";
        let fits = true;
        if (columnsOn) {
            fits = colTexts.every(ts => ts.every(t => textWidth(t, lf, cfg.font, true) <= room));
        }
        if (a.cmpLabelsOn) {
            fits = fits && view.comparisons.every((cmp, k) =>
                cmpTexts[k].every(t => textWidth(t, clf, cfg.font) <= (cmp.target < 0 && !side ? a.slot - 4 : room)));
        }
        const colShown = view.totals.map(t => selectiveLabels(view.order.map(index => t[index]), fits));
        const cmpShown = view.comparisons.map(cmp => {
            const values = view.order.map(index => cmp.values[index]);
            if (fits || !columnsOn) {
                return selectiveLabels(values, fits);
            }
            const shown = new Set<number>();
            colShown.forEach((set, s) => {
                if (cmp.target < 0 || cmp.target === s) {
                    set.forEach(pos => shown.add(pos));
                }
            });
            return shown;
        });
        // Dentro da coluna só quando todos os números mostrados cabem na largura dela (senão, todos acima:
        // misturar dentro e fora pela largura do texto fica irregular). Coluna baixa demais vai para cima sozinha.
        const fitsInside = colTexts.every((ts, s) => ts.every((t, pos) =>
            !colShown[s].has(pos) || a.geo[pos][s]?.parts !== 1 || textWidth(t, lf, cfg.font, true) + 6 <= subW));
        const inside = cfg.labels.position !== "outside" && fitsInside ? cfg.labels.position : undefined;

        for (let pos = 0; pos < a.n; pos++) {
            const index = view.order[pos];
            const opacity = a.fade(pos, index);
            const placed: Box[] = [];
            occupied[pos] = placed;
            const bodies: Box[] = [];
            // Coluna ao lado: rótulo mais largo que a coluna desliza para o lado (sem sair do período) quando
            // isso evita subir por cima da coluna vizinha.
            const left = a.center(pos) - a.slot / 2 + 1;
            const right = a.center(pos) + a.slot / 2 - 1;
            const settle = (cx: number, half: number, barX: number, ref: number, h: number, below: boolean): { cx: number; box: Box } => {
                const at = (c: number): Box => {
                    const blockers = a.markBoxes(pos, c - half, c + half, false).concat(bodies, placed);
                    return below ? stackBelow(c - half, c + half, ref, h, blockers) : stackAbove(c - half, c + half, ref, h, blockers);
                };
                const shift = (b: Box): number => (below ? b.y0 - ref : ref - b.y1);
                let best = { cx, box: at(cx) };
                if (!side) {
                    return best;
                }
                for (const c of [barX + half, barX + subW - half]) {
                    if (c - half < left || c + half > right || Math.abs(c - cx) < 0.5) {
                        continue;
                    }
                    const box = at(c);
                    if (shift(box) < shift(best.box) - 0.5) {
                        best = { cx: c, box };
                    }
                }
                return best;
            };
            for (let s = 0; s < slots; s++) {
                const g = a.geo[pos][s];
                if (!g) {
                    continue;
                }
                if (g.posTop < a.y0 - 0.01) {
                    bodies.push({ x0: g.x, x1: g.x + subW, y0: g.posTop, y1: a.y0 });
                }
                if (g.negBottom > a.y0 + 0.01) {
                    bodies.push({ x0: g.x, x1: g.x + subW, y0: a.y0, y1: g.negBottom });
                }
            }

            // ---- coluna
            for (let s = 0; columnsOn && s < slots; s++) {
                const v = view.totals[s][index];
                const g = a.geo[pos][s];
                if (v === null || !g || !colShown[s].has(pos)) {
                    continue;
                }
                const t = colTexts[s][pos];
                const half = textWidth(t, lf, cfg.font, true) / 2 + 2;
                const cx = fitX(a.bars > 1 ? g.x + subW / 2 : a.center(pos), half);
                const x0 = cx - half;
                const x1 = cx + half;
                // Dentro: só com uma parte na coluna (numa pilha, o total fica acima e as partes têm o próprio valor).
                if (inside && g.parts === 1) {
                    const up = v >= 0;
                    const top = up ? g.posTop : a.y0;
                    const bottom = up ? a.y0 : g.negBottom;
                    const spot = insideSpot(x0, x1, top + 3 + a.border, bottom - 3 - a.border, lf, inside, up, a.markBoxes(pos, x0, x1, true));
                    if (spot !== null) {
                        text(parent, cx, spot + lf * BASE, t, {
                            "text-anchor": "middle", "font-size": lf, "font-weight": BOLD,
                            fill: hc.on ? hc.background : a.insideInk(g.fill), opacity
                        });
                        placed.push({ x0, x1, y0: spot, y1: spot + lf });
                        continue;
                    }
                }
                const below = v < 0 && g.posTop >= a.y0 - 0.01;
                const { cx: lx, box } = settle(cx, half, g.x, below ? g.negBottom : g.posTop, lf, below);
                if (box.y0 < 0) {
                    continue;
                }
                text(parent, lx, box.y0 + lf * BASE, t, {
                    "text-anchor": "middle", "font-size": lf, "font-weight": BOLD, fill: ink, ...halo(pos, lx, box), opacity
                });
                placed.push(box);
            }

            // ---- comparação: acima da sua marca (abaixo, se negativa), sem cobrir coluna, marca nem rótulo
            for (let k = 0; a.cmpLabelsOn && k < view.comparisons.length; k++) {
                const p = a.cmpPoints[k][pos];
                if (!p || !cmpShown[k].has(pos)) {
                    continue;
                }
                const t = cmpTexts[k][pos];
                const half = textWidth(t, clf, cfg.font) / 2 + 2;
                const { cx: lx, box } = settle(fitX(p.x, half), half, p.x - subW / 2, p.y, clf, p.v < 0);
                if (box.y0 < 0) {
                    continue;
                }
                text(parent, lx, box.y0 + clf * BASE, t, {
                    "text-anchor": "middle", "font-size": clf, fill: cmpInk, ...halo(pos, lx, box), opacity
                });
                placed.push(box);
            }
        }
        return occupied;
    }

    private comparison(ctx: HcContext, cmp: ViewComparison, color: string, parent: SVGGElement, positionOf: Map<number, number>, m: MarkGeometry): void {
        const { cfg, view } = ctx;
        const hc = cfg.hc;
        const { yOf, surface, fade } = m;
        const width = Math.max(1, cfg.comparison.width);
        if (cfg.comparison.style === "ghost") {
            return;
        }
        if (cfg.comparison.style === "side") {
            // Coluna própria, ao lado da coluna que ela compara, numa versão clara da cor da comparação, com a
            // transparência e a borda das colunas (a borda num tom da comparação ou na cor escolhida).
            const border = hc.on ? 0 : Math.max(0, Math.min(cfg.columns.borderWidth, m.w / 2));
            for (const index of view.order) {
                const v = cmp.values[index];
                if (v === null || v === 0) {
                    continue;
                }
                const pos = positionOf.get(index)!;
                const top = Math.min(yOf(v), m.y0);
                const h = Math.max(0.5, Math.abs(yOf(v) - m.y0));
                const b = Math.min(border, h);
                const x = m.x(pos) - m.w / 2;
                const rTop = v > 0 ? cfg.columns.radius : 0;
                const rBottom = v < 0 ? cfg.columns.radius : 0;
                parent.appendChild(svgEl("path", {
                    d: b > 0 ? borderedPath(x, top, m.w, h, rTop, rBottom, b) : barPath(x, top, m.w, h, rTop, rBottom),
                    fill: hc.on ? "none" : m.muted(pos, sideFill(color, false)),
                    "fill-opacity": hc.on ? 1 : cfg.columns.fillOpacity,
                    stroke: hc.on ? hc.foreground : b > 0 ? m.muted(pos, sideBorder(color, cfg.columns.borderColor)) : "none",
                    "stroke-width": hc.on ? 1.5 : b,
                    opacity: fade(pos, index)
                }));
            }
            return;
        }
        if (cfg.comparison.style === "tick") {
            for (const index of view.order) {
                const v = cmp.values[index];
                if (v === null) {
                    continue;
                }
                const pos = positionOf.get(index)!;
                const x = m.x(pos);
                const half = m.w / 2 + 4;
                const y = yOf(v);
                const g = svgEl("g", { opacity: fade(pos, index) });
                g.appendChild(svgEl("line", { x1: x - half, x2: x + half, y1: y, y2: y, stroke: surface, "stroke-width": width + 3, "stroke-linecap": "round" }));
                g.appendChild(svgEl("line", { x1: x - half, x2: x + half, y1: y, y2: y, stroke: color, "stroke-width": width + 0.5, "stroke-linecap": "round" }));
                parent.appendChild(g);
            }
            return;
        }
        // Linha tracejada: interrompida onde não há valor.
        let d = "";
        let open = false;
        const points: Array<[number, number, number, number]> = [];
        view.order.forEach((index, pos) => {
            const v = cmp.values[index];
            if (v === null) {
                open = false;
                return;
            }
            const x = m.x(pos);
            const y = yOf(v);
            d += (open ? "L" : "M") + x + "," + y;
            open = true;
            points.push([x, y, pos, index]);
        });
        if (!d) {
            return;
        }
        parent.appendChild(svgEl("path", { d, fill: "none", stroke: surface, "stroke-width": width + 3, "stroke-linejoin": "round", opacity: 0.85 }));
        parent.appendChild(svgEl("path", { d, fill: "none", stroke: color, "stroke-width": width, "stroke-dasharray": `${width * 2.5} ${width * 2}`, "stroke-linejoin": "round" }));
        if (cfg.comparison.markers && points.length <= 60) {
            for (const [x, y] of points) {
                parent.appendChild(svgEl("circle", { cx: x, cy: y, r: 3.5, fill: color, stroke: surface, "stroke-width": 2 }));
            }
        }
    }

    private line(
        ctx: HcContext, ln: ViewSeries, color: string, parent: SVGGElement, positionOf: Map<number, number>,
        center: (pos: number) => number, yOf: (v: number) => number, slot: number, surface: string, ink: string
    ): void {
        const { cfg, view } = ctx;
        let d = "";
        let open = false;
        const points: Array<{ x: number; y: number; pos: number; index: number; v: number }> = [];
        view.order.forEach((index, pos) => {
            const v = ln.values[index];
            if (v === null) {
                open = false;
                return;
            }
            const x = center(pos);
            const y = yOf(v);
            d += (open ? "L" : "M") + x + "," + y;
            open = true;
            points.push({ x, y, pos, index, v });
        });
        if (!d) {
            return;
        }
        parent.appendChild(svgEl("path", { d, fill: "none", stroke: color, "stroke-width": Math.max(0.5, cfg.lines.width), "stroke-linejoin": "round", "stroke-linecap": "round" }));
        const markersAll = cfg.lines.markers && slot >= 12;
        points.forEach((p, k) => {
            if (markersAll || k === points.length - 1) {
                parent.appendChild(svgEl("circle", { cx: p.x, cy: p.y, r: 4, fill: color, stroke: surface, "stroke-width": 2 }));
            }
        });
        if (cfg.lines.labels === "none") {
            return;
        }
        const format = ctx.labelText(ln.series);
        const lf = Math.max(8, cfg.labels.fontSize - 1);
        const byPos = view.order.map(index => ln.values[index]);
        const texts = byPos.map(v => (v === null ? "" : format(v)));
        let shown: Set<number>;
        if (cfg.lines.labels === "last") {
            shown = new Set(points.length ? [points[points.length - 1].pos] : []);
        } else {
            const fits = texts.every(t => textWidth(t, lf, cfg.font, true) <= slot - 4);
            shown = selectiveLabels(byPos, fits);
        }
        for (const p of points) {
            if (shown.has(p.pos)) {
                text(parent, p.x, p.y - 8, texts[p.pos], {
                    "text-anchor": "middle", "font-size": lf, "font-weight": BOLD, fill: cfg.hc.on ? cfg.hc.foreground : ink,
                    stroke: surface, "stroke-width": 3, "paint-order": "stroke"
                });
            }
        }
    }

    private fitText(value: string, max: number, size: number, font: string, bold = true): string {
        if (textWidth(value, size, font, bold) <= max) {
            return value;
        }
        let cut = value;
        while (cut.length > 1 && textWidth(cut + "…", size, font, bold) > max) {
            cut = cut.slice(0, -1);
        }
        return cut + "…";
    }

    // ------------------------------------------------------------- dica

    private tooltipItems(ctx: HcContext, index: number, hovered?: Series): VisualTooltipDataItem[] {
        const { data, view, cfg } = ctx;
        const cat = data.categories[index];
        const header = cat.path.join(" · ") + (ctx.cumulative ? ` (${(cfg.mode.cumulativeText || "Acumulado").toLowerCase()})` : "");
        const items: VisualTooltipDataItem[] = [];
        const columns = hovered ? [...view.columns].sort((a, b) => (a.series === hovered ? -1 : b.series === hovered ? 1 : 0)) : view.columns;
        for (const c of columns) {
            const v = c.values[index];
            items.push({ displayName: c.series.name, value: v === null ? "—" : ctx.exactText(c.series)(v), color: ctx.colorOf(c.series, "column", c.colorIndex), header });
        }
        const stacked = view.slots === 1 && view.columns.length > 1;
        if (stacked && view.totals[0][index] !== null) {
            items.push({ displayName: this.strings("Tooltip_Total"), value: ctx.exactText(view.columns[0].series)(view.totals[0][index]), header });
        }
        view.comparisons.forEach(cmp => {
            const v = cmp.values[index];
            const base0 = ctx.colorOf(cmp.series, "comparison", this.comparisonPosition(ctx, cmp.series));
            const color = cfg.comparison.style === "side" ? sideFill(base0, false) : base0;
            items.push({ displayName: cmp.series.name, value: v === null ? "—" : ctx.exactText(cmp.series)(v), color, header });
            const base = view.totals[Math.max(0, cmp.target)]?.[index] ?? null;
            const ref = view.columns.find(c => c.slot === Math.max(0, cmp.target))?.series;
            const delta = ref ? ctx.delta(ref, base, v) : null;
            if (delta) {
                const tone = delta.tone === "good" ? ` (${this.strings("Tone_Good")})` : delta.tone === "bad" ? ` (${this.strings("Tone_Bad")})` : "";
                items.push({ displayName: this.strings("Tooltip_Change", cmp.series.name), value: delta.text + tone, header });
            }
        });
        for (const ln of view.lines) {
            const v = ln.values[index];
            items.push({ displayName: ln.series.name, value: v === null ? "—" : ctx.exactText(ln.series)(v), color: ctx.colorOf(ln.series, "line", ln.colorIndex), header });
        }
        for (const a of view.averages) {
            const v = a.values[index];
            const source = a.series || view.columns[0]?.series || data.columns[0];
            items.push({
                displayName: a.name, value: v === null || !source ? "—" : ctx.exactText(source)(v),
                color: cfg.average.colors[a.key] || cfg.average.color, header
            });
        }
        if (!view.sorted) {
            for (const m of cfg.milestones.items) {
                if (m.index === index) {
                    items.push({ displayName: this.strings("Tooltip_Milestone"), value: m.text || cat.label, color: m.color, header });
                }
            }
        }
        for (const ind of view.indicators) {
            const v = ind.texts[index] ?? (ind.values[index] === null ? "—" : ctx.exactText(ind)(ind.values[index]));
            items.push({ displayName: ind.name, value: v, header });
        }
        for (const t of data.tooltips) {
            const v = t.texts[index] ?? (t.values[index] === null ? "—" : ctx.exactText(t)(t.values[index]));
            items.push({ displayName: t.name, value: v, header });
        }
        return items;
    }
}
