"use strict";

// Desenho do Histórico Comparativo: cabeçalho (título, seletor de métrica, Mensal / Acumulado), legenda
// interativa, faixas das linhas, colunas com a comparação, eixo (com o ano agrupado) e indicadores.
// Só DOM e SVG, sem innerHTML. Cores e tamanhos vêm do painel de formatação (HcConfig).

import powerbi from "powerbi-visuals-api";

import { ContrastColors, readableText } from "../../common/src/colors";
import { chooser, dropdown, segmented, ControlStyle } from "../../common/src/controls";
import { el, svgEl } from "../../common/src/dom";
import { renderEmptyState } from "../../common/src/emptyState";
import { textWidth } from "../../common/src/format";
import { Strings } from "../../common/src/i18n";
import { tint } from "../../common/src/presets";
import { KeyboardTarget, bindKeyboard } from "../../common/src/selection";
import { TooltipHelper } from "../../common/src/tooltip";
import { Tone } from "../../common/src/variation";
import { HcData, HcView, Series, ViewComparison, ViewSeries, labelStep, selectiveLabels } from "./viewModel";

import ISelectionId = powerbi.visuals.ISelectionId;
import VisualTooltipDataItem = powerbi.extensibility.VisualTooltipDataItem;

export interface HcConfig {
    font: string;
    text: string;
    muted: string;
    panel: string;
    card: { background: string; padding: number; radius: number; borderWidth: number; borderColor: string; shadow: boolean };
    header: { text: string; fontSize: number; bold: boolean; uppercase: boolean; color: string };
    mode: { show: boolean; monthlyText: string; cumulativeText: string; fontSize: number; background: string; activeBackground: string; activeColor: string };
    metric: { style: "auto" | "buttons" | "dropdown"; label: string };
    columns: { maxWidth: number; ratio: number; radius: number; highlightLast: boolean };
    comparison: { style: "line" | "tick" | "ghost"; width: number; markers: boolean };
    lines: { placement: "band" | "same"; bandHeight: number; labels: "auto" | "last" | "none"; width: number; markers: boolean; showName: boolean };
    indicators: { show: boolean; fontSize: number; color: string; background: string };
    labels: { totals: boolean; segments: boolean; fontSize: number; color: string };
    xAxis: { fontSize: number; color: string; groups: boolean };
    yAxis: { show: boolean; grid: boolean; fontSize: number; color: string; gridColor: string };
    legend: { show: boolean; top: boolean; fontSize: number; color: string };
    hc: ContrastColors;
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
        if (view.switchable.length > 1) {
            const options = view.switchable.map((s, i) => ({ value: String(i), label: s.displayName }));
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
            const series = this.seriesByKey(ctx, item.key);
            if (!series) {
                return;
            }
            const kind = item.kind === "column" ? "column" : item.kind === "comparison" ? "comparison" : "line";
            const position = kind === "comparison" ? this.comparisonPosition(ctx, series) : item.colorIndex;
            const color = hc.on ? hc.foreground : ctx.colorOf(series, kind, position);
            const button = el("button", "hc-leg-item" + (item.hidden ? " hc-off" : ""));
            button.type = "button";
            button.setAttribute("aria-pressed", String(!item.hidden));
            button.title = item.hidden ? this.strings("Legend_Show", item.name) : this.strings("Legend_Hide", item.name);
            const sw = svgEl("svg", { width: 18, height: 10, viewBox: "0 0 18 10", "aria-hidden": "true" });
            if (kind === "column") {
                sw.appendChild(svgEl("rect", { x: 4, y: 0, width: 10, height: 10, rx: 2, fill: item.hidden ? "none" : color, stroke: color, "stroke-width": item.hidden ? 1.5 : 0 }));
            } else if (kind === "comparison" && cfg.comparison.style === "ghost") {
                sw.appendChild(svgEl("rect", { x: 3, y: 0, width: 12, height: 10, rx: 2, fill: item.hidden ? "none" : tint(color, 0.72), stroke: color, "stroke-width": item.hidden ? 1.5 : 0 }));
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
            button.appendChild(sw);
            button.appendChild(el("span", "hc-leg-text", item.name));
            button.style.fontFamily = cfg.font;
            button.addEventListener("click", e => {
                e.stopPropagation();
                ctx.toggleSeries(item.key);
            });
            wrap.appendChild(button);
        });
        return wrap;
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
        const lineBand = cfg.lines.placement === "band" && view.lines.length > 0;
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
            if (!lineBand) {
                for (const ln of view.lines) {
                    const v = ln.values[index];
                    if (v !== null) {
                        hi = Math.max(hi, v);
                        lo = Math.min(lo, v);
                    }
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
        const minSlot = Math.max(18, Math.min(cfg.columns.maxWidth, 32) * Math.max(1, view.slots) * 0.7 + 6);
        const contentWidth = Math.max(available, n * minSlot);
        const scrolls = contentWidth > available + 0.5;
        const slot = n > 0 ? contentWidth / n : contentWidth;
        const H = Math.max(40, bh - (scrolls ? 12 : 0));

        // ---- alturas
        const bandCount = lineBand ? view.lines.length : 0;
        // Nome da linha na faixa só quando a legenda não aparece (senão repetiria a legenda).
        const legendShown = cfg.legend.show && view.legend.length >= 2;
        const showBandName = lineBand && cfg.lines.showName && !legendShown;
        const nameRow = showBandName ? xf + 6 : 0;
        const bandHeight = bandCount ? Math.max(30, Math.min(cfg.lines.bandHeight, (H * 0.42) / bandCount)) : 0;
        const bandsBottom = bandCount * bandHeight;
        const totalsRoom = cfg.labels.totals ? lf + 8 : 6;
        const sameLineRoom = !lineBand && view.lines.length && cfg.lines.labels !== "none" ? lf + 8 : 0;
        const axisRoom = xf + 8 + (showGroups ? xf + 10 : 0);
        const indRow = cfg.indicators.fontSize + 10;
        const indRoom = indicators.length ? indicators.length * indRow + 6 : 0;
        const colTop = bandsBottom + (bandCount ? 6 : 0) + Math.max(totalsRoom, sameLineRoom);
        const colBottom = Math.max(colTop + 20, H - axisRoom - indRoom);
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
        const labelLayer = layer("hc-labels");
        const lineLayer = layer("hc-lines");
        const axisLayer = layer("hc-axis");
        const indicatorLayer = layer("hc-indicators");
        const hitLayer = layer("hc-hits");

        const center = (pos: number): number => (pos + 0.5) * slot;
        const slots = Math.max(1, view.slots);
        const groupMax = Math.min(slot * Math.max(0.1, Math.min(1, cfg.columns.ratio)), cfg.columns.maxWidth * slots + 2 * (slots - 1));
        const subW = Math.max(1, Math.min(cfg.columns.maxWidth, (groupMax - 2 * (slots - 1)) / slots));
        const groupW = subW * slots + 2 * (slots - 1);
        const subX = (pos: number, s: number): number => center(pos) - groupW / 2 + s * (subW + 2);
        const targetX = (pos: number, target: number): number => (target < 0 ? center(pos) : subX(pos, target) + subW / 2);
        const targetW = (target: number): number => (target < 0 ? groupW : subW);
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
        if (cfg.comparison.style === "ghost") {
            view.comparisons.forEach((cmp, k) => {
                for (const index of view.order) {
                    const v = cmp.values[index];
                    if (v === null || v === 0) {
                        continue;
                    }
                    const pos = positionOf.get(index)!;
                    const w = targetW(cmp.target) + 8;
                    const x = targetX(pos, cmp.target) - w / 2;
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
                        g.appendChild(svgEl("path", {
                            d: barPath(x, top, subW, h, up && outer ? cfg.columns.radius : 0, !up && outer ? cfg.columns.radius : 0),
                            fill: hc.on ? (k % 2 ? hc.background : hc.foreground) : muted(pos, columnColor(c)),
                            stroke: hc.on ? hc.foreground : "none"
                        }));
                        segments[index].push({ series: c.series, x0: x, x1: x + subW, y0: top, y1: top + h });
                        // Fio de 2px na cor do fundo entre as partes da pilha.
                        if (!outer) {
                            g.appendChild(svgEl("line", { x1: x, x2: x + subW, y1: to, y2: to, stroke: surface, "stroke-width": 2 }));
                        }
                        if (cfg.labels.segments && list.length > 1) {
                            const t = ctx.labelText(c.series)(v);
                            if (h >= lf + 4 && textWidth(t, lf, cfg.font) + 4 <= subW) {
                                text(g, x + subW / 2, top + h / 2 + lf * 0.35, t, {
                                    "text-anchor": "middle", "font-size": lf, fill: hc.on ? hc.background : readableText(columnColor(c), cfg.text)
                                });
                            }
                        }
                    });
                };
                stack(positives, true);
                stack(negatives, false);
            }
        }

        // ---- comparações: linha tracejada ou traço sobre a coluna
        view.comparisons.forEach((cmp, k) => this.comparison(ctx, cmp, comparisonColors[k], comparisonLayer, positionOf, targetX, targetW, yOf, surface, fade));

        // ---- rótulos de total (seletivos quando não cabem)
        if (cfg.labels.totals && view.columns.length) {
            for (let s = 0; s < slots; s++) {
                const values = view.order.map(index => view.totals[s][index]);
                const ranges = view.order.map(index => stackRange(index, s));
                const texts = values.map(v => (v === null ? "" : yLabel(v)));
                const room = slots > 1 ? subW + 4 : slot - 4;
                const fits = texts.every(t => textWidth(t, lf, cfg.font, true) <= room);
                const shown = selectiveLabels(values, fits);
                values.forEach((v, pos) => {
                    if (v === null || !shown.has(pos)) {
                        return;
                    }
                    const index = view.order[pos];
                    const [neg, posSum] = ranges[pos];
                    const below = v < 0 && posSum === 0;
                    let y = below ? yOf(neg) + lf + 3 : yOf(posSum) - 5;
                    if (!below) {
                        // A comparação logo acima da coluna empurra o rótulo para cima dela (não se sobrepõem).
                        const top = yOf(posSum);
                        for (const cmp of view.comparisons) {
                            const cv = cmp.target === s || (cmp.target < 0 && slots === 1) ? cmp.values[index] : null;
                            if (cv === null) {
                                continue;
                            }
                            const cy = yOf(cv);
                            if (cy >= y - lf - 2 && cy <= top + 3) {
                                y = Math.min(y, cy - 8);
                            }
                        }
                    }
                    text(labelLayer, slots > 1 ? subX(pos, s) + subW / 2 : center(pos), y, texts[pos], {
                        "text-anchor": "middle", "font-size": lf, "font-weight": BOLD, fill: hc.on ? hc.foreground : cfg.labels.color,
                        stroke: surface, "stroke-width": 3, "stroke-linejoin": "round", "paint-order": "stroke",
                        opacity: fade(pos, index)
                    });
                });
            }
        }

        // ---- linha de base
        axisLayer.appendChild(svgEl("line", { x1: 0, x2: contentWidth, y1: y0, y2: y0, stroke: hc.on ? hc.foreground : cfg.yAxis.gridColor, "stroke-width": 1 }));

        // ---- linhas: faixa própria (uma por linha) ou na escala das colunas
        view.lines.forEach((ln, k) => {
            const color = hc.on ? hc.foreground : ctx.colorOf(ln.series, "line", ln.colorIndex);
            if (lineBand) {
                const top = k * bandHeight;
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
        const axisY = colBottom + xf + 4;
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
                    axisLayer.appendChild(svgEl("line", { x1: x0, x2: x0, y1: colBottom + 4, y2: gy + 3, stroke: hc.on ? hc.foreground : cfg.yAxis.gridColor, "stroke-width": 1 }));
                }
                start = pos;
            }
        }

        // ---- indicadores (faixas sob o eixo)
        indicators.forEach((ind, r) => {
            const top = colBottom + axisRoom + 4 + r * indRow;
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
        const hover = svgEl("rect", { class: "hc-hover-band", x: 0, y: colTop - totalsRoom + 2, width: Math.max(0, slot - 2), height: Math.max(0, colBottom - colTop + totalsRoom + xf + 6), rx: 6, fill: hc.on ? "none" : cfg.panel, stroke: hc.on ? hc.foreground : "none" });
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

    private comparison(
        ctx: HcContext, cmp: ViewComparison, color: string, parent: SVGGElement, positionOf: Map<number, number>,
        targetX: (pos: number, target: number) => number, targetW: (target: number) => number, yOf: (v: number) => number,
        surface: string, fade: (pos: number, index: number) => number
    ): void {
        const { cfg, view } = ctx;
        const width = Math.max(1, cfg.comparison.width);
        if (cfg.comparison.style === "ghost") {
            return;
        }
        if (cfg.comparison.style === "tick") {
            for (const index of view.order) {
                const v = cmp.values[index];
                if (v === null) {
                    continue;
                }
                const pos = positionOf.get(index)!;
                const x = targetX(pos, cmp.target);
                const half = targetW(cmp.target) / 2 + 4;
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
            const x = targetX(pos, cmp.target);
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

    private fitText(value: string, max: number, size: number, font: string): string {
        if (textWidth(value, size, font, true) <= max) {
            return value;
        }
        let cut = value;
        while (cut.length > 1 && textWidth(cut + "…", size, font, true) > max) {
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
            const color = ctx.colorOf(cmp.series, "comparison", this.comparisonPosition(ctx, cmp.series));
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
