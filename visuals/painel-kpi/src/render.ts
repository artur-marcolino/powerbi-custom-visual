"use strict";

// Desenho do Painel de KPIs: HTML para o cartão e os blocos, SVG só no minigráfico.
// Cores e tamanhos vêm do painel de formatação (KpiConfig); estilos fixos em style/visual.less.

import powerbi from "powerbi-visuals-api";

import { ContrastColors } from "../../common/src/colors";
import { el, svgEl } from "../../common/src/dom";
import { renderEmptyState } from "../../common/src/emptyState";
import { textWidth } from "../../common/src/format";
import { Strings } from "../../common/src/i18n";
import { ensureContrast, tint } from "../../common/src/presets";
import { TooltipHelper } from "../../common/src/tooltip";
import { arrowOf, directionWord } from "../../common/src/variation";
import { KpiBlock, KpiComparison, KpiModel } from "./viewModel";

import VisualTooltipDataItem = powerbi.extensibility.VisualTooltipDataItem;

export interface KpiConfig {
    font: string;
    panel: {
        columns: number;
        minBlockWidth: number;
        gap: number;
        padding: number;
        background: string;
        radius: number;
        borderWidth: number;
        borderColor: string;
        shadow: boolean;
        accentBar: "none" | "panel" | "blocks";
        accentColor: string;
        accentWidth: number;
    };
    header: {
        show: boolean;
        dot: boolean;
        dotColor: string;
        uppercase: boolean;
        fontSize: number;
        color: string;
        tagText: string;
        tagBackground: string;
        tagColor: string;
    };
    blocks: {
        tiles: boolean;
        background: string;
        radius: number;
        divider: string;
        padding: number;
        center: boolean;
        labelSize: number;
        labelColor: string;
        labelBold: boolean;
    };
    value: { fontSize: number; autoFit: boolean; color: string; bold: boolean; blank: string };
    details: { show: boolean; fontSize: number; color: string; separator: string; showName: boolean };
    comparisons: { show: boolean; pill: boolean; fontSize: number; good: string; bad: string; neutral: string; showBase: boolean };
    spark: { type: "area" | "line" | "columns"; color: string; currentColor: string; height: number; lineWidth: number; minMax: boolean };
    gauge: {
        colors: string[];
        showBadge: boolean;
        badgeSize: number;
        showScale: boolean;
        scaleSize: number;
        scaleFont: string;
        scaleBold: boolean;
        scaleItalic: boolean;
        scaleColor: string;
        markerColor: string;
        height: number;
        minText: string;
        maxText: string;
        scaleText: (value: number) => string;
    };
    footer: { text: string; url: string; fontSize: number; color: string };
    hc: ContrastColors;
}

interface Placement {
    column: number;
    span: number;
}

/** Posição de cada bloco na grade (enche as linhas em ordem; bloco largo que não cabe vai para a linha seguinte). */
export function placeBlocks(spans: number[], columns: number): Placement[] {
    let column = 0;
    return spans.map(raw => {
        const span = Math.max(1, Math.min(columns, raw));
        if (column + span > columns) {
            column = 0;
        }
        const placement = { column, span };
        column = (column + span) % columns;
        return placement;
    });
}

export class KpiRenderer {
    private root: HTMLElement;

    constructor(
        element: HTMLElement,
        private tooltip: TooltipHelper,
        private strings: Strings,
        private openUrl: (url: string) => void
    ) {
        this.root = el("div", "cv-root kp-root");
        element.appendChild(this.root);
    }

    public get element(): HTMLElement {
        return this.root;
    }

    public renderEmpty(title: string, missing: string[]): void {
        this.tooltip.hide();
        this.root.replaceChildren();
        this.root.style.background = "";
        renderEmptyState(this.root, title, this.strings("Empty_Text"), missing);
    }

    public render(model: KpiModel, cfg: KpiConfig, width: number, height: number, notes: string[] = []): void {
        this.tooltip.hide();
        const hc = cfg.hc;
        this.root.replaceChildren();
        this.root.style.fontFamily = cfg.font;
        this.root.style.width = width + "px";
        this.root.style.height = height + "px";

        const card = el("div", "kp-card");
        const p = cfg.panel;
        card.style.background = hc.on ? hc.background : p.background;
        card.style.borderRadius = p.radius + "px";
        card.style.padding = p.padding + "px";
        card.style.border = p.borderWidth > 0 ? `${p.borderWidth}px solid ${hc.on ? hc.foreground : p.borderColor}` : "none";
        if (p.accentBar === "panel") {
            card.style.borderLeft = `${p.accentWidth}px solid ${hc.on ? hc.foreground : p.accentColor}`;
        }
        card.style.boxShadow = p.shadow && !hc.on ? "0 1px 2px rgba(0,0,0,.06), 0 4px 14px rgba(0,0,0,.06)" : "none";
        card.style.gap = Math.max(6, Math.round(p.gap * 0.85)) + "px";
        this.root.appendChild(card);

        if (cfg.header.show && model.header) {
            card.appendChild(this.header(model.header, cfg));
        }

        const inner = Math.max(40, width - 2 * p.padding - 2 * p.borderWidth - (p.accentBar === "panel" ? p.accentWidth : 0));
        const totalSpan = model.blocks.reduce((sum, b) => sum + b.span, 0);
        const columns = p.columns > 0
            ? Math.max(1, Math.round(p.columns))
            : Math.max(1, Math.min(totalSpan, Math.floor((inner + p.gap) / (Math.max(60, p.minBlockWidth) + p.gap))));
        const colWidth = (inner - p.gap * (columns - 1)) / columns;
        const placements = placeBlocks(model.blocks.map(b => b.span), columns);

        const grid = el("div", "kp-grid");
        grid.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
        grid.style.gap = (cfg.blocks.tiles ? p.gap : 0) + "px " + p.gap + "px";
        model.blocks.forEach((block, i) => {
            const place = placements[i];
            const blockWidth = colWidth * place.span + p.gap * (place.span - 1);
            const node = this.block(block, cfg, blockWidth, place.column === 0, i > 0 && place.column === 0);
            node.style.gridColumn = `${place.column + 1} / span ${place.span}`;
            grid.appendChild(node);
        });
        card.appendChild(grid);

        if (cfg.footer.text) {
            card.appendChild(this.footer(cfg));
        }
        if (notes.length) {
            this.root.appendChild(el("div", "cv-note", notes.join(" · ")));
        }
    }

    // ------------------------------------------------------------- partes

    private header(text: string, cfg: KpiConfig): HTMLElement {
        const h = cfg.header;
        const hc = cfg.hc;
        const row = el("div", "kp-header");
        row.style.fontSize = h.fontSize + "px";
        row.style.color = hc.on ? hc.foreground : h.color;
        if (h.dot) {
            const dot = el("span", "kp-dot");
            dot.style.background = hc.on ? hc.foreground : h.dotColor;
            dot.setAttribute("aria-hidden", "true");
            row.appendChild(dot);
        }
        const title = el("span", "kp-title" + (h.uppercase ? " kp-upper" : ""), text);
        title.setAttribute("role", "heading");
        title.setAttribute("aria-level", "2");
        title.title = text;
        row.appendChild(title);
        if (h.tagText) {
            const tag = el("span", "kp-tag", h.tagText);
            tag.style.background = hc.on ? hc.background : h.tagBackground;
            tag.style.color = hc.on ? hc.foreground : h.tagColor;
            if (hc.on) {
                tag.style.border = `1px solid ${hc.foreground}`;
            }
            row.appendChild(tag);
        }
        return row;
    }

    private block(block: KpiBlock, cfg: KpiConfig, width: number, firstColumn: boolean, newRow: boolean): HTMLElement {
        const b = cfg.blocks;
        const hc = cfg.hc;
        const node = el("div", "kp-block" + (b.center ? " kp-center" : ""));
        node.setAttribute("role", "group");
        node.setAttribute("aria-label", this.ariaBlock(block));
        // Tab percorre os blocos; o leitor de tela lê nome, número, faixa e variações.
        node.tabIndex = 0;
        node.style.padding = (b.tiles ? b.padding : Math.round(b.padding * 0.5)) + "px " + b.padding + "px";
        if (b.tiles) {
            node.style.background = hc.on ? hc.background : b.background;
            node.style.borderRadius = b.radius + "px";
            if (hc.on) {
                node.style.border = `1px solid ${hc.foreground}`;
            }
        } else {
            if (!firstColumn) {
                node.style.borderLeft = `1px solid ${hc.on ? hc.foreground : b.divider}`;
            }
            if (newRow) {
                node.style.borderTop = `1px solid ${hc.on ? hc.foreground : b.divider}`;
            }
            if (firstColumn) {
                node.style.paddingLeft = "0px";
            }
        }
        if (cfg.panel.accentBar === "blocks") {
            node.style.borderLeft = `${cfg.panel.accentWidth}px solid ${hc.on ? hc.foreground : cfg.panel.accentColor}`;
            if (b.tiles) {
                node.style.borderTopLeftRadius = node.style.borderBottomLeftRadius = Math.min(b.radius, 6) + "px";
            }
        }

        const label = el("div", "kp-label", block.name);
        label.style.fontSize = (block.labelSize ?? b.labelSize) + "px";
        label.style.color = hc.on ? hc.foreground : b.labelColor;
        label.style.fontWeight = b.labelBold ? "600" : "400";
        label.title = block.name;
        node.appendChild(label);

        const contentWidth = Math.max(20, width - 2 * b.padding - (cfg.panel.accentBar === "blocks" ? cfg.panel.accentWidth : 0));
        node.appendChild(this.valueRow(block, cfg, contentWidth));

        if (cfg.details.show && block.details.length) {
            node.appendChild(this.details(block, cfg));
        }
        if (cfg.comparisons.show && block.comparisons.length) {
            node.appendChild(this.pills(block, cfg));
        }
        if (block.display === "gauge" && block.gauge) {
            node.appendChild(this.gauge(block, cfg, contentWidth));
        }
        if (block.display === "sparkline" && block.spark && block.spark.length) {
            node.appendChild(this.sparkline(block, cfg));
        }
        this.tooltip.bindElement(node, () => this.blockTooltip(block));
        return node;
    }

    private valueRow(block: KpiBlock, cfg: KpiConfig, available: number): HTMLElement {
        const v = cfg.value;
        const hc = cfg.hc;
        const row = el("div", "kp-value-row");
        const text = block.valueText || v.blank;
        let badge: HTMLElement | undefined;
        let badgeWidth = 0;
        if (block.display === "gauge" && block.gauge && block.gauge.zone >= 0 && cfg.gauge.showBadge && block.gauge.zoneLabel) {
            const zoneColor = cfg.gauge.colors[block.gauge.zone % cfg.gauge.colors.length];
            const bg = tint(zoneColor, 0.85);
            badge = el("span", "kp-badge", block.gauge.zoneLabel);
            badge.style.fontSize = cfg.gauge.badgeSize + "px";
            badge.style.background = hc.on ? hc.background : bg;
            badge.style.color = hc.on ? hc.foreground : ensureContrast(zoneColor, bg);
            if (hc.on) {
                badge.style.border = `1px solid ${hc.foreground}`;
            }
            badgeWidth = textWidth(block.gauge.zoneLabel, cfg.gauge.badgeSize, cfg.font, true) + 26;
        }
        let size = Math.max(8, v.fontSize);
        if (v.autoFit) {
            const room = Math.max(20, available - badgeWidth);
            const w = textWidth(text, size, cfg.font, v.bold);
            if (w > room) {
                size = Math.max(10, Math.floor(size * room / w));
            }
        }
        const value = el("div", "kp-value", text);
        value.style.fontSize = size + "px";
        value.style.fontWeight = v.bold ? "700" : "400";
        value.style.color = hc.on ? hc.foreground : (block.valueText ? v.color : cfg.details.color);
        value.title = text;
        row.appendChild(value);
        if (badge) {
            row.appendChild(badge);
        }
        return row;
    }

    private details(block: KpiBlock, cfg: KpiConfig): HTMLElement {
        const d = cfg.details;
        const parts = block.details.map(item => (item.isText || !d.showName ? item.text : `${item.name}: ${item.text}`));
        const line = el("div", "kp-detail", parts.join(d.separator));
        line.style.fontSize = d.fontSize + "px";
        line.style.color = cfg.hc.on ? cfg.hc.foreground : d.color;
        line.title = parts.join(d.separator);
        return line;
    }

    private toneColor(c: KpiComparison, cfg: KpiConfig): string {
        const k = cfg.comparisons;
        return c.tone === "good" ? k.good : c.tone === "bad" ? k.bad : k.neutral;
    }

    private pills(block: KpiBlock, cfg: KpiConfig): HTMLElement {
        const k = cfg.comparisons;
        const hc = cfg.hc;
        const row = el("div", "kp-pills");
        row.style.fontSize = k.fontSize + "px";
        for (const c of block.comparisons) {
            const color = this.toneColor(c, cfg);
            const pill = el("span", "kp-pill" + (k.pill ? " kp-pill-bg" : ""));
            const bg = k.pill ? tint(color, 0.88) : cfg.blocks.tiles ? cfg.blocks.background : cfg.panel.background;
            const ink = hc.on ? hc.foreground : ensureContrast(color, bg);
            if (k.pill) {
                pill.style.background = hc.on ? hc.background : bg;
                if (hc.on) {
                    pill.style.border = `1px solid ${hc.foreground}`;
                }
            }
            pill.style.color = ink;
            if (c.delta === null) {
                pill.appendChild(el("span", "kp-pill-num", "—"));
            } else {
                const arrow = el("span", "kp-arrow", arrowOf(c.direction));
                arrow.setAttribute("aria-hidden", "true");
                pill.appendChild(arrow);
                pill.appendChild(el("span", "kp-pill-num", c.deltaText));
                if (c.secondText) {
                    pill.appendChild(el("span", "kp-pill-second", `(${c.secondText})`));
                }
            }
            const vs = el("span", "kp-pill-vs", c.label + (k.showBase && c.baseText ? ` (${c.baseText})` : ""));
            pill.appendChild(vs);
            pill.setAttribute("aria-label", this.ariaComparison(c));
            row.appendChild(pill);
            this.tooltip.bindElement(pill, () => this.comparisonTooltip(block, c));
        }
        return row;
    }

    private gauge(block: KpiBlock, cfg: KpiConfig, width: number): HTMLElement {
        const g = block.gauge!;
        const gc = cfg.gauge;
        const hc = cfg.hc;
        const wrap = el("div", "kp-gauge");
        const track = el("div", "kp-gauge-track");
        track.style.height = Math.max(4, gc.height) + "px";
        track.style.borderRadius = Math.max(2, gc.height / 2) + "px";
        const colorOf = (zone: number): string => gc.colors[Math.max(0, zone) % gc.colors.length];
        // As faixas ficam num recorte arredondado; o marcador fica fora dele para poder passar da régua.
        const clip = el("div", "kp-gauge-clip");
        track.appendChild(clip);
        // Cada faixa na sua cor: cheia até o valor, clara depois dele (a régua mostra as faixas e o progresso).
        for (const zone of g.zones) {
            const part = el("div", "kp-gauge-zone");
            part.style.left = zone.from * 100 + "%";
            part.style.width = (zone.to - zone.from) * 100 + "%";
            part.style.background = hc.on ? hc.background : tint(colorOf(zone.index), 0.72);
            part.title = zone.label;
            const span = zone.to - zone.from;
            const filled = g.zone >= 0 && span > 0 ? Math.max(0, Math.min(1, (g.position - zone.from) / span)) : 0;
            if (filled > 0) {
                const fill = el("div", "kp-gauge-fill");
                fill.style.width = filled * 100 + "%";
                fill.style.background = hc.on ? hc.foreground : colorOf(zone.index);
                part.appendChild(fill);
            }
            clip.appendChild(part);
        }
        // Divisões entre as faixas (o fio na cor do fundo separa as faixas, mesmo sob o preenchimento).
        for (const zone of g.zones.slice(1)) {
            const gap = el("div", "kp-gauge-gap");
            gap.style.left = zone.from * 100 + "%";
            gap.style.background = hc.on ? hc.background : (cfg.blocks.tiles ? cfg.blocks.background : cfg.panel.background);
            clip.appendChild(gap);
        }
        if (g.zone >= 0) {
            const marker = el("div", "kp-gauge-marker");
            marker.style.left = g.position * 100 + "%";
            marker.style.background = hc.on ? hc.foreground : gc.markerColor;
            marker.style.boxShadow = `0 0 0 2px ${hc.on ? hc.background : (cfg.blocks.tiles ? cfg.blocks.background : cfg.panel.background)}`;
            track.appendChild(marker);
        }
        wrap.appendChild(track);
        if (gc.showScale) {
            const scale = el("div", "kp-gauge-scale");
            scale.style.color = hc.on ? hc.foreground : gc.scaleColor;
            scale.style.fontSize = gc.scaleSize + "px";
            scale.style.fontFamily = gc.scaleFont;
            scale.style.fontWeight = gc.scaleBold ? "600" : "400";
            scale.style.fontStyle = gc.scaleItalic ? "italic" : "normal";
            const tick = (pos: number, label: string, align: "start" | "mid" | "end"): void => {
                const t = el("span", "kp-gauge-tick kp-" + align, label);
                t.style.left = pos * 100 + "%";
                scale.appendChild(t);
            };
            // Números grandes não se atropelam: o do meio que encostaria no vizinho (ou no máximo) fica de fora.
            const measure = (text: string): number => textWidth(text, gc.scaleSize, gc.scaleFont, gc.scaleBold) + 6;
            const maxLeft = width - measure(gc.maxText);
            let right = measure(gc.minText);
            tick(0, gc.minText, "start");
            for (const zone of g.zones.slice(1)) {
                const label = gc.scaleText(zone.start);
                const half = measure(label) / 2;
                const x = zone.from * width;
                if (x - half >= right && x + half <= maxLeft) {
                    tick(zone.from, label, "mid");
                    right = x + half;
                }
            }
            tick(1, gc.maxText, "end");
            wrap.appendChild(scale);
        }
        return wrap;
    }

    private sparkline(block: KpiBlock, cfg: KpiConfig): HTMLElement {
        const s = cfg.spark;
        const hc = cfg.hc;
        const points = block.spark!;
        const n = points.length;
        const wrap = el("div", "kp-spark");
        wrap.style.minHeight = Math.max(16, s.height) + "px";
        const plot = el("div", "kp-spark-plot");
        wrap.appendChild(plot);
        const surface = hc.on ? hc.background : (cfg.blocks.tiles ? cfg.blocks.background : cfg.panel.background);
        const lineColor = hc.on ? hc.foreground : s.color;

        const nums = points.map(p => p.value).filter((v): v is number => v !== null);
        if (nums.length === 0) {
            return wrap;
        }
        let lo = Math.min(...nums);
        let hi = Math.max(...nums);
        if (s.type === "columns") {
            lo = Math.min(0, lo);
            hi = Math.max(0, hi);
        }
        if (hi === lo) {
            // Série constante: a linha fica no meio (colunas: altura cheia).
            const pad = Math.abs(hi) || 1;
            if (s.type === "columns") {
                hi = hi === 0 ? 1 : hi;
            } else {
                lo -= pad;
                hi += pad;
            }
        }
        const xOf = (i: number): number => (s.type === "columns" ? (i + 0.5) / n : n === 1 ? 0.5 : i / (n - 1)) * 100;
        const yOf = (v: number): number => (1 - (v - lo) / (hi - lo)) * 100;

        const svg = svgEl("svg", { class: "kp-spark-svg", viewBox: "0 0 100 100", preserveAspectRatio: "none", "aria-hidden": "true" });
        if (s.type === "columns") {
            const band = 100 / n;
            const w = band * 0.62;
            const zero = yOf(0);
            points.forEach((p, i) => {
                if (p.value === null) {
                    return;
                }
                const y = yOf(p.value);
                svg.appendChild(svgEl("rect", {
                    x: xOf(i) - w / 2, y: Math.min(y, zero), width: w, height: Math.max(0.5, Math.abs(zero - y)),
                    fill: i === block.current ? (hc.on ? hc.foreground : s.currentColor) : lineColor,
                    opacity: i === block.current ? 1 : 0.55
                }));
            });
        } else {
            const segments: string[] = [];
            const areas: string[] = [];
            let current: Array<[number, number]> = [];
            const flush = (): void => {
                if (current.length) {
                    segments.push("M" + current.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join("L"));
                    if (current.length > 1) {
                        areas.push(`M${current[0][0].toFixed(3)},100L` + current.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join("L")
                            + `L${current[current.length - 1][0].toFixed(3)},100Z`);
                    }
                }
                current = [];
            };
            points.forEach((p, i) => {
                if (p.value === null) {
                    flush();
                } else {
                    current.push([xOf(i), yOf(p.value)]);
                }
            });
            flush();
            if (s.type === "area" && !hc.on) {
                for (const d of areas) {
                    svg.appendChild(svgEl("path", { d, fill: lineColor, opacity: 0.12, stroke: "none" }));
                }
            }
            for (const d of segments) {
                svg.appendChild(svgEl("path", {
                    d, fill: "none", stroke: lineColor, "stroke-width": Math.max(0.5, s.lineWidth),
                    "stroke-linejoin": "round", "stroke-linecap": "round", "vector-effect": "non-scaling-stroke"
                }));
            }
        }
        plot.appendChild(svg);

        const dot = (i: number, cls: string, color: string, size: number): HTMLElement => {
            const d = el("span", "kp-spark-dot " + cls);
            d.style.left = xOf(i) + "%";
            d.style.top = yOf(points[i].value as number) + "%";
            d.style.width = d.style.height = size + "px";
            d.style.background = color;
            d.style.boxShadow = `0 0 0 2px ${surface}`;
            plot.appendChild(d);
            return d;
        };
        if (s.type !== "columns") {
            if (s.minMax && nums.length > 2) {
                const iMin = points.findIndex(p => p.value === Math.min(...nums));
                const iMax = points.findIndex(p => p.value === Math.max(...nums));
                for (const i of new Set([iMin, iMax])) {
                    if (i !== block.current) {
                        dot(i, "kp-spark-minmax", lineColor, 6);
                    }
                }
            }
            if (block.current >= 0 && points[block.current]?.value !== null) {
                dot(block.current, "kp-spark-current", hc.on ? hc.foreground : s.currentColor, 8);
            }
        }

        // Linha-guia e dica de ferramenta: o ponto mais próximo do mouse.
        const guide = el("span", "kp-spark-guide");
        guide.style.background = hc.on ? hc.foreground : cfg.details.color;
        plot.appendChild(guide);
        const hover = el("span", "kp-spark-dot kp-spark-hover");
        hover.style.width = hover.style.height = "8px";
        hover.style.background = lineColor;
        hover.style.boxShadow = `0 0 0 2px ${surface}`;
        plot.appendChild(hover);
        const hit = el("div", "kp-spark-hit");
        plot.appendChild(hit);
        const indexAt = (e: MouseEvent): number => {
            const rect = hit.getBoundingClientRect();
            const f = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0;
            return s.type === "columns"
                ? Math.max(0, Math.min(n - 1, Math.floor(f * n)))
                : Math.max(0, Math.min(n - 1, Math.round(f * (n - 1))));
        };
        hit.addEventListener("mousemove", (e: MouseEvent) => {
            e.stopPropagation();
            const i = indexAt(e);
            const point = points[i];
            guide.style.left = xOf(i) + "%";
            guide.style.display = "block";
            if (point.value !== null && s.type !== "columns") {
                hover.style.left = xOf(i) + "%";
                hover.style.top = yOf(point.value) + "%";
                hover.style.display = "block";
            } else {
                hover.style.display = "none";
            }
            this.tooltip.show(e, {
                items: [{ displayName: point.label, value: point.value === null ? cfg.value.blank : point.text, header: block.name }],
                ids: []
            });
        });
        hit.addEventListener("mouseleave", () => {
            guide.style.display = "none";
            hover.style.display = "none";
            this.tooltip.hide();
        });
        return wrap;
    }

    private footer(cfg: KpiConfig): HTMLElement {
        const f = cfg.footer;
        const node = el(f.url ? "button" : "div", "kp-footer" + (f.url ? " kp-link" : ""), f.text);
        node.style.fontSize = f.fontSize + "px";
        node.style.color = cfg.hc.on ? cfg.hc.link : f.color;
        node.style.fontFamily = cfg.font;
        if (f.url) {
            (node as HTMLButtonElement).type = "button";
            node.title = f.url;
            node.addEventListener("click", e => {
                e.stopPropagation();
                this.openUrl(f.url);
            });
        }
        return node;
    }

    // ------------------------------------------------------------- dicas e acessibilidade

    private blockTooltip(block: KpiBlock): VisualTooltipDataItem[] {
        const items: VisualTooltipDataItem[] = [{ displayName: block.name, value: block.valueText || "—" }];
        if (block.gauge && block.gauge.zoneLabel) {
            items.push({ displayName: this.strings("Tooltip_Zone"), value: block.gauge.zoneLabel });
        }
        for (const d of block.details) {
            items.push({ displayName: d.isText ? this.strings("Tooltip_Detail") : d.name, value: d.text });
        }
        for (const c of block.comparisons) {
            items.push({ displayName: c.label, value: this.comparisonText(c) });
        }
        for (const t of block.tooltips) {
            items.push({ displayName: t.name, value: t.value });
        }
        return items;
    }

    private comparisonTooltip(block: KpiBlock, c: KpiComparison): VisualTooltipDataItem[] {
        const items: VisualTooltipDataItem[] = [{ displayName: block.name, value: block.valueText || "—", header: c.label }];
        if (c.calc !== "givenPct" && c.calc !== "givenValue") {
            items.push({ displayName: c.fieldName, value: c.baseText || "—" });
        }
        items.push({ displayName: this.strings("Tooltip_Change"), value: this.comparisonText(c) });
        return items;
    }

    private comparisonText(c: KpiComparison): string {
        if (c.delta === null) {
            return this.strings("Tooltip_NoBase");
        }
        const sign = c.direction > 0 ? "+" : c.direction < 0 ? "−" : "";
        const tone = c.tone === "good" ? this.strings("Tone_Good") : c.tone === "bad" ? this.strings("Tone_Bad") : "";
        if (c.secondText) {
            return `${sign}${c.deltaText} (${c.secondText})${tone ? ` · ${tone}` : ""}`;
        }
        return `${sign}${c.deltaText}${tone ? ` (${tone})` : ""}`;
    }

    private ariaComparison(c: KpiComparison): string {
        if (c.delta === null) {
            return `${c.label}: ${this.strings("Tooltip_NoBase")}`;
        }
        const tone = c.tone === "good" ? this.strings("Tone_Good") : c.tone === "bad" ? this.strings("Tone_Bad") : "";
        const second = c.secondText ? ` (${c.secondText})` : "";
        return `${directionWord(c.direction)} de ${c.deltaText}${second} ${c.label}${tone ? ", " + tone : ""}`;
    }

    private ariaBlock(block: KpiBlock): string {
        const parts = [`${block.name}: ${block.valueText || "—"}`];
        if (block.gauge?.zoneLabel) {
            parts.push(block.gauge.zoneLabel);
        }
        for (const d of block.details) {
            parts.push(d.isText ? d.text : `${d.name}: ${d.text}`);
        }
        for (const c of block.comparisons) {
            parts.push(this.ariaComparison(c));
        }
        return parts.join("; ");
    }
}
