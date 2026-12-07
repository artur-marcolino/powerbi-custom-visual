"use strict";

// Desenho do Painel de NPS: cabeçalho, medidor (arco ou faixa) com o número e o selo da faixa,
// pílulas de comparação, composição (detratores · neutros · promotores), tendência e distribuição
// das notas, e o rodapé. O layout escolhe o que cabe: em cartões largos, o medidor fica à esquerda
// e o resto à direita; em cartões estreitos, tudo empilhado, saindo primeiro o que é menos importante.

import powerbi from "powerbi-visuals-api";

import { ContrastColors, mix } from "../../common/src/colors";
import { el, prefersReducedMotion, svgEl } from "../../common/src/dom";
import { renderEmptyState } from "../../common/src/emptyState";
import { Strings } from "../../common/src/i18n";
import { KeyboardTarget, bindKeyboard } from "../../common/src/selection";
import { TooltipHelper } from "../../common/src/tooltip";
import { Zones, gaugePosition } from "./viewModel";

import VisualTooltipDataItem = powerbi.extensibility.VisualTooltipDataItem;
import ISelectionId = powerbi.visuals.ISelectionId;

export interface NpsConfig {
    font: string;
    text: string;
    muted: string;
    surface: string;
    grid: string;
    card: { padding: number; radius: number; borderWidth: number; borderColor: string; shadow: boolean; accent: string | null };
    header: { fontSize: number; bold: boolean; uppercase: boolean; color: string };
    score: { fontSize: number; color: string; showBadge: boolean };
    gauge: {
        style: "auto" | "arc" | "band" | "none";
        equal: boolean;
        zones: Zones;
        colors: string[];
        /** progress: trilho neutro e o progresso na cor da faixa (com a régua das faixas); zones: faixas
         *  claras, cheias até o valor; full: faixas inteiras. */
        mode: "progress" | "zones" | "full";
        track: string;
        showScale: boolean;
        thickness: number;
        targetColor: string;
    };
    pills: { fontSize: number };
    trend: { color: string; lineWidth: number; bands: boolean; uncertainty: boolean; target: boolean; last: boolean };
    dist: { labels: boolean };
    footer: { fontSize: number; color: string };
    hc: ContrastColors;
}

export type Tone = "good" | "bad" | "neutral";

export interface Pill {
    text: string;
    color: string;
    background: string;
    aria: string;
    outline?: boolean;
}

export interface Segment {
    key: "detractors" | "passives" | "promoters";
    label: string;
    share: number;
    pctText: string;
    countText: string | null;
    color: string;
}

export interface TrendPoint {
    label: string;
    short: string;
    value: number | null;
    lo: number | null;
    hi: number | null;
}

export interface Bar {
    label: string;
    share: number | null;
    pctText: string;
    color: string;
    group: Segment["key"];
}

export interface Item {
    tooltip: () => VisualTooltipDataItem[];
    ids: () => ISelectionId[];
    select?: (multi: boolean) => void;
    menu: (e: MouseEvent) => void;
    selected?: () => boolean;
    aria: string;
}

export interface NpsView {
    title: string;
    /** Rótulo do período do número principal (ex.: "nov 2026"), ou null. */
    caption: string | null;
    value: number | null;
    numberText: (value: number) => string;
    scaleText: (value: number) => string;
    zone: { index: number; name: string; color: string; background: string; text: string } | null;
    noData: string | null;
    pills: Pill[];
    /** Valor de antes (1ª comparação), para a trilha da variação no medidor. */
    movement: { from: number; color: string } | null;
    target: number | null;
    targetLabel: string;
    hero: Item;
    comp: { segments: Segment[]; formula: string | null; items: Item[] } | null;
    trend: { points: TrendPoint[]; domain: [number, number]; target: number | null; items: Item[]; selected: (i: number) => boolean } | null;
    dist: { bars: Bar[]; items: Item[]; selected: (i: number) => boolean } | null;
    footer: { info: string; warn: string | null; link: string | null; url: boolean; openLink: () => void } | null;
    hasSelection: boolean;
    aria: string;
    strings: Strings;
}

interface Focusable {
    element: Element;
    item: Item;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const GAP = 12;
const MINUS = "−";
let instances = 0;

export class NpsRenderer {
    public readonly element: HTMLElement;
    private readonly uid = "np" + (++instances);
    private focusables: Focusable[] = [];
    private focusIndex = -1;
    private live: HTMLElement;
    private lastValue: number | null = null;
    private animation = 0;

    constructor(host: HTMLElement, private tooltips: TooltipHelper, private strings: Strings) {
        this.element = el("div", "cv-root np-root");
        this.element.tabIndex = 0;
        this.element.setAttribute("role", "group");
        host.appendChild(this.element);
        this.live = el("div", "np-live");
        this.live.setAttribute("aria-live", "polite");
        const target: KeyboardTarget = {
            count: () => this.focusables.length,
            focus: i => this.focusItem(i),
            activate: (i, multi) => this.focusables[i]?.item.select?.(multi),
            leave: () => this.focusItem(-1)
        };
        bindKeyboard(this.element, target);
    }

    public renderEmpty(title: string, text: string, fields: string[]): void {
        this.reset();
        renderEmptyState(this.element, title, text, fields);
    }

    private reset(): void {
        cancelAnimationFrame(this.animation);
        this.tooltips.hide();
        this.focusables = [];
        this.focusIndex = -1;
        this.element.replaceChildren();
        this.element.removeAttribute("aria-label");
    }

    // ------------------------------------------------------------------ layout

    public render(view: NpsView, cfg: NpsConfig, width: number, height: number): void {
        this.reset();
        const root = this.element;
        root.style.fontFamily = cfg.font;
        root.style.color = cfg.text;
        root.setAttribute("aria-label", view.aria);
        root.classList.toggle("np-hc", cfg.hc.on);
        root.classList.toggle("np-has-selection", view.hasSelection);

        const card = el("div", "np-card");
        card.style.background = cfg.surface;
        card.style.padding = `${cfg.card.padding}px`;
        card.style.borderRadius = `${cfg.card.radius}px`;
        card.style.border = cfg.card.borderWidth > 0 ? `${cfg.card.borderWidth}px solid ${cfg.card.borderColor}` : "none";
        card.classList.toggle("np-shadow", cfg.card.shadow && !cfg.hc.on);
        if (cfg.card.accent) {
            const bar = el("div", "np-accent");
            bar.style.background = cfg.card.accent;
            card.appendChild(bar);
            card.style.paddingLeft = `${cfg.card.padding + 6}px`;
        }
        root.appendChild(card);
        root.appendChild(this.live);

        if (view.title) {
            const head = el("div", "np-title", view.title);
            head.style.fontSize = `${cfg.header.fontSize}px`;
            head.style.fontWeight = cfg.header.bold ? "600" : "400";
            head.style.color = cfg.header.color;
            head.style.textTransform = cfg.header.uppercase ? "uppercase" : "none";
            head.title = view.title;
            card.appendChild(head);
        }
        const body = el("div", "np-body");
        card.appendChild(body);
        // Rodapé: em cartões muito baixos sai primeiro o link e depois o rodapé inteiro.
        const minBody = (cfg.gauge.style === "none" ? this.heroRowHeight(view, cfg) : this.bandHeight(view, cfg))
            + (view.pills.length ? Math.round(cfg.pills.fontSize * 1.45) + 16 : 0);
        if (view.footer) {
            const foot = this.footer(view, cfg);
            card.appendChild(foot);
            if (body.clientHeight < minBody) {
                foot.querySelector(".np-link, .np-foot-text")?.remove();
            }
            if (body.clientHeight < minBody) {
                foot.remove();
            }
        }

        const bodyW = Math.max(0, body.clientWidth);
        const bodyH = Math.max(0, body.clientHeight);
        const hasSide = !!(view.comp || view.trend || view.dist);
        const wide = hasSide && bodyW >= 500 && bodyW >= bodyH * 1.55;

        const main = el("div", "np-main");
        body.appendChild(main);
        body.classList.toggle("np-wide", wide);
        const pills = this.pills(view, cfg);
        let mainW = bodyW;
        let sideW = bodyW;
        if (wide) {
            mainW = clamp(Math.round(bodyW * 0.4), 210, 380);
            sideW = bodyW - mainW - GAP * 2;
            main.style.width = `${mainW}px`;
        }
        // Pílulas primeiro (a altura depende da largura); o medidor fica com o resto.
        const gaugeSlot = el("div", "np-gauge");
        main.appendChild(gaugeSlot);
        if (pills) {
            main.appendChild(pills);
        }

        if (!wide) {
            this.stack(view, cfg, body, main, gaugeSlot, pills, bodyW, bodyH);
            return;
        }
        const pillsH = this.fitPills(pills, bodyH, this.bandHeight(view, cfg));
        this.drawGauge(view, cfg, gaugeSlot, mainW, Math.max(40, bodyH - pillsH), null);
        const divider = el("div", "np-divider");
        divider.style.background = cfg.grid;
        body.appendChild(divider);
        const side = el("div", "np-side");
        side.style.width = `${sideW}px`;
        body.appendChild(side);
        this.fillSide(view, cfg, side, sideW, bodyH);
        this.finish(view);
    }

    /** Tira pílulas (a última primeiro) até sobrar `need` para o medidor; devolve a altura delas. */
    private fitPills(pills: HTMLElement | null, h: number, need: number): number {
        if (!pills) {
            return 0;
        }
        while (pills.childElementCount && h - (pills.offsetHeight + 8) < need) {
            pills.lastElementChild!.remove();
        }
        if (!pills.childElementCount) {
            pills.remove();
            return 0;
        }
        return pills.offsetHeight + 8;
    }

    /**
     * Empilhado: medidor, pílulas, composição, tendência e distribuição. O arco tem prioridade (num tamanho
     * mínimo confortável); o que não cabe sai, do menos importante para o mais. A sobra vai primeiro para o
     * arco, até o tamanho ideal, e depois para os gráficos.
     */
    private stack(view: NpsView, cfg: NpsConfig, body: HTMLElement, main: HTMLElement, gaugeSlot: HTMLElement, pills: HTMLElement | null, w: number, h: number): void {
        const style = cfg.gauge.style;
        const badge = !!view.zone;
        const bandH = style === "none" ? this.heroRowHeight(view, cfg) : this.bandHeight(view, cfg);
        const arcIdeal = this.arcHeight(cfg, this.arcRadius(cfg, w, Infinity), badge);
        const arcMin = Math.min(arcIdeal, this.arcHeight(cfg, style === "arc" ? 40 : 66, badge));
        const pillsNow = pills ? pills.offsetHeight + 8 : 0;
        const arc = style === "arc" || (style === "auto" && w >= 200 && h - pillsNow >= arcMin);
        const gaugeMin = arc ? arcMin : bandH;
        const pillsH = this.fitPills(pills, h, gaugeMin);
        let rest = h - pillsH - gaugeMin;
        const compH = view.comp ? this.compHeight(view, cfg) : 0;
        const useComp = !!view.comp && rest >= compH + GAP;
        if (useComp) {
            rest -= compH + GAP;
        }
        const chartMin = 78;
        const useTrend = !!view.trend && rest >= chartMin + GAP;
        if (useTrend) {
            rest -= chartMin + GAP;
        }
        const useDist = !!view.dist && rest >= chartMin + GAP;
        if (useDist) {
            rest -= chartMin + GAP;
        }
        let gaugeH = gaugeMin;
        if (arc) {
            const grow = Math.max(0, Math.min(arcIdeal - gaugeMin, rest));
            gaugeH += grow;
            rest -= grow;
        }
        const charts = (useTrend ? 1 : 0) + (useDist ? 1 : 0);
        const extra = charts ? Math.max(0, rest) / charts : 0;
        this.drawGauge(view, cfg, gaugeSlot, w, gaugeH, arc);
        if (useComp) {
            body.appendChild(this.comp(view, cfg));
        }
        if (useTrend) {
            const box = el("div", "np-chart");
            body.appendChild(box);
            this.trend(view, cfg, box, w, Math.min(chartMin + extra, 220));
        }
        if (useDist) {
            const box = el("div", "np-chart");
            body.appendChild(box);
            this.dist(view, cfg, box, w, Math.min(chartMin + extra, 180));
        }
        main.style.flex = "0 0 auto";
        // Sem gráficos embaixo, o medidor fica no meio da altura que sobrou.
        body.classList.toggle("np-centered", !useComp && !useTrend && !useDist);
        this.finish(view);
    }

    private fillSide(view: NpsView, cfg: NpsConfig, side: HTMLElement, w: number, h: number): void {
        let rest = h;
        if (view.comp) {
            const compH = this.compHeight(view, cfg);
            if (rest >= compH) {
                side.appendChild(this.comp(view, cfg));
                rest -= compH + GAP;
            }
        }
        const useTrend = !!view.trend && rest >= 70;
        const useDist = !!view.dist && rest >= (useTrend ? 70 + GAP + 70 : 70);
        if (useTrend && useDist) {
            const trendH = Math.round((rest - GAP) * 0.55);
            const a = el("div", "np-chart");
            side.appendChild(a);
            this.trend(view, cfg, a, w, trendH);
            const b = el("div", "np-chart");
            side.appendChild(b);
            this.dist(view, cfg, b, w, rest - GAP - trendH);
        } else if (useTrend || useDist) {
            const a = el("div", "np-chart");
            side.appendChild(a);
            if (useTrend) {
                this.trend(view, cfg, a, w, Math.min(rest, 240));
            } else {
                this.dist(view, cfg, a, w, Math.min(rest, 200));
            }
        }
    }

    private finish(view: NpsView): void {
        // Ordem do teclado: medidor, composição, tendência, notas (a ordem em que foram desenhados).
        this.element.setAttribute("aria-description", view.strings("Aria_Hint"));
    }

    // ------------------------------------------------------------------ número, selo e pílulas

    private heroRowHeight(view: NpsView, cfg: NpsConfig): number {
        return Math.max(this.numberSize(cfg, 34), view.zone && cfg.score.showBadge ? 24 : 0) + 6;
    }

    private numberSize(cfg: NpsConfig, auto: number): number {
        return cfg.score.fontSize > 0 ? cfg.score.fontSize : auto;
    }

    private number(view: NpsView, cfg: NpsConfig, size: number): HTMLElement {
        const node = el("div", "np-number", view.value === null ? "–" : view.numberText(view.value));
        node.style.fontSize = `${size}px`;
        node.style.color = view.value === null ? cfg.muted : cfg.score.color;
        return node;
    }

    private badge(view: NpsView, cfg: NpsConfig): HTMLElement | null {
        if (!view.zone || !cfg.score.showBadge) {
            return null;
        }
        const node = el("span", "np-badge");
        node.style.background = view.zone.background;
        node.style.color = view.zone.text;
        const dot = el("span", "np-badge-dot");
        dot.style.background = view.zone.color;
        node.appendChild(dot);
        node.appendChild(el("span", "", view.zone.name));
        return node;
    }

    private pills(view: NpsView, cfg: NpsConfig): HTMLElement | null {
        if (!view.pills.length && !view.noData) {
            return null;
        }
        const row = el("div", "np-pills");
        row.style.fontSize = `${cfg.pills.fontSize}px`;
        if (view.noData) {
            const note = el("span", "np-nodata", view.noData);
            note.style.color = cfg.muted;
            row.appendChild(note);
        }
        for (const pill of view.pills) {
            const node = el("span", "np-pill" + (pill.outline ? " np-pill-outline" : ""), pill.text);
            node.style.color = pill.color;
            if (pill.outline) {
                node.style.borderColor = pill.background;
            } else {
                node.style.background = pill.background;
            }
            node.setAttribute("aria-label", pill.aria);
            row.appendChild(node);
        }
        return row;
    }

    // ------------------------------------------------------------------ medidor

    private thickness(cfg: NpsConfig, r: number): number {
        return cfg.gauge.thickness > 0 ? clamp(cfg.gauge.thickness, 2, 60) : clamp(Math.round(r * 0.17), 9, 26);
    }

    /** Régua das faixas (modo progresso): fio fino com as faixas em cor cheia, por fora do trilho. */
    private ruler(cfg: NpsConfig, sw: number): { gap: number; width: number } | null {
        return cfg.gauge.mode === "progress" ? { gap: clamp(Math.round(sw * 0.25), 3, 6), width: clamp(Math.round(sw * 0.3), 3, 6) } : null;
    }

    /** Quanto o medidor passa do raio para fora: metade do trilho e, no modo progresso, a régua. */
    private outer(cfg: NpsConfig, sw: number): number {
        const ruler = this.ruler(cfg, sw);
        return sw / 2 + (ruler ? ruler.gap + ruler.width : 0);
    }

    private arcMargins(cfg: NpsConfig): { side: number; top: number } {
        return cfg.gauge.showScale ? { side: 24, top: 18 } : { side: 6, top: 6 };
    }

    /** Altura abaixo do centro do arco: pontas da escala e selo da faixa. */
    private below(cfg: NpsConfig, sw: number, badge: boolean): number {
        const scale = cfg.gauge.showScale ? sw / 2 + 17 : sw / 2 + 4;
        return Math.ceil(Math.max(scale, badge && cfg.score.showBadge ? 34 : 0));
    }

    /** Raio que cabe na largura (e, se dada, na altura). */
    private arcRadius(cfg: NpsConfig, w: number, h: number): number {
        const m = this.arcMargins(cfg);
        let r = Math.min(150, (w - 2 * m.side) / 2);
        for (let i = 0; i < 4; i++) {
            const sw = this.thickness(cfg, r);
            const out = this.outer(cfg, sw);
            let next = Math.min(150, (w - 2 * m.side) / 2 - out);
            if (isFinite(h)) {
                next = Math.min(next, h - m.top - out - this.below(cfg, sw, true));
            }
            r = next;
        }
        return Math.max(0, Math.floor(r));
    }

    private arcHeight(cfg: NpsConfig, r: number, badge: boolean): number {
        const sw = this.thickness(cfg, r);
        return Math.ceil(this.arcMargins(cfg).top + this.outer(cfg, sw) + r + this.below(cfg, sw, badge));
    }

    private bandThickness(cfg: NpsConfig): number {
        return cfg.gauge.thickness > 0 ? clamp(cfg.gauge.thickness, 2, 40) : 12;
    }

    private bandHeight(view: NpsView, cfg: NpsConfig): number {
        const bh = this.bandThickness(cfg);
        const ruler = this.ruler(cfg, bh);
        return this.heroRowHeight(view, cfg) + 10 + bh + (ruler ? ruler.gap + ruler.width : 0) + (cfg.gauge.showScale ? 18 : 6);
    }

    /** `arc`: true/false quando o layout já decidiu; null para decidir pelo tamanho. */
    private drawGauge(view: NpsView, cfg: NpsConfig, slot: HTMLElement, w: number, h: number, arc: boolean | null): void {
        const style = cfg.gauge.style;
        const r = this.arcRadius(cfg, w, h);
        const useArc = arc !== null
            ? arc && r >= 24
            : style === "arc" ? r >= 30 : style === "auto" ? r >= 58 && w >= 200 : false;
        slot.style.height = `${Math.floor(h)}px`;
        if (style === "none" || !useArc) {
            this.drawBand(view, cfg, slot, w, h, style === "none");
        } else {
            this.drawArc(view, cfg, slot, w, h, r);
        }
    }

    /** Posições das faixas no medidor (0 a 1) e as cores de cada uma. */
    private gaugeParts(view: NpsView, cfg: NpsConfig): { edges: number[]; pos: (v: number) => number; colorAt: (i: number) => string; tintAt: (i: number) => string } {
        const z = cfg.gauge.zones;
        const values = [z.min, ...z.bounds, z.max];
        const pos = (v: number): number => gaugePosition(v, z, cfg.gauge.equal);
        const hc = cfg.hc;
        const colorAt = (i: number): string => (hc.on ? hc.foreground : cfg.gauge.colors[Math.min(Math.max(i, 0), cfg.gauge.colors.length - 1)]);
        const tintAt = (i: number): string => (hc.on ? hc.background : mix(colorAt(i), cfg.surface, cfg.gauge.mode === "zones" ? 0.8 : 0));
        return { edges: values.map(pos), pos, colorAt, tintAt };
    }

    private drawArc(view: NpsView, cfg: NpsConfig, slot: HTMLElement, w: number, h: number, r: number): void {
        const m = this.arcMargins(cfg);
        const sw = this.thickness(cfg, r);
        const ruler = this.ruler(cfg, sw);
        const out = this.outer(cfg, sw);
        const cx = w / 2;
        const cy = m.top + out + r;
        const hc = cfg.hc;
        const svg = svgEl("svg", { class: "np-svg", width: w, height: Math.floor(h), role: "img" });
        svg.setAttribute("aria-hidden", "true");
        slot.appendChild(svg);
        const parts = this.gaugeParts(view, cfg);
        const angle = (p: number): number => Math.PI * (1 - clamp(p, 0, 1));
        const at = (p: number, radius: number): [number, number] => [cx + radius * Math.cos(angle(p)), cy - radius * Math.sin(angle(p))];
        const arcPath = (p0: number, p1: number, radius: number): string => {
            const [x0, y0] = at(p0, radius);
            const [x1, y1] = at(p1, radius);
            return `M${x0.toFixed(2)},${y0.toFixed(2)}A${radius},${radius} 0 0 1 ${x1.toFixed(2)},${y1.toFixed(2)}`;
        };
        const zonesCount = parts.edges.length - 1;
        const finalPos = view.value === null ? null : parts.pos(view.value);
        const track = svgEl("g", { class: "np-zones" });
        svg.appendChild(track);

        // Modo progresso: régua fina com as faixas, trilho neutro e o progresso na cor da faixa do valor.
        // Modos de faixas: o arco é das faixas (claras, cheias até o valor; ou inteiras).
        let progress: SVGPathElement | null = null;
        const fills: Array<{ path: SVGPathElement; from: number; to: number }> = [];
        let capR: SVGCircleElement | null = null;
        if (ruler) {
            const rr = r + sw / 2 + ruler.gap + ruler.width / 2;
            const gap = 2.5 / (Math.PI * rr);
            for (let i = 0; i < zonesCount; i++) {
                const from = parts.edges[i] + (i > 0 ? gap / 2 : 0);
                const to = parts.edges[i + 1] - (i < zonesCount - 1 ? gap / 2 : 0);
                if (to > from) {
                    track.appendChild(svgEl("path", { d: arcPath(from, to, rr), fill: "none", stroke: parts.colorAt(i), "stroke-width": ruler.width, class: "np-ruler" }));
                }
            }
            if (hc.on) {
                track.appendChild(svgEl("path", { d: arcPath(0, 1, r), fill: "none", stroke: hc.foreground, "stroke-width": sw, "stroke-linecap": "round" }));
                track.appendChild(svgEl("path", { d: arcPath(0, 1, r), fill: "none", stroke: hc.background, "stroke-width": Math.max(1, sw - 3), "stroke-linecap": "round" }));
            } else {
                track.appendChild(svgEl("path", { d: arcPath(0, 1, r), fill: "none", stroke: cfg.gauge.track, "stroke-width": sw, "stroke-linecap": "round", class: "np-track" }));
            }
            progress = svgEl("path", { d: "", fill: "none", "stroke-width": sw, "stroke-linecap": "round", class: "np-progress" });
            track.appendChild(progress);
        } else {
            const gap = Math.min(0.012, 2.5 / (Math.PI * r));
            const capL = svgEl("circle", { r: sw / 2 });
            capR = svgEl("circle", { r: sw / 2 });
            const [lx, ly] = at(0, r);
            const [rx, ry] = at(1, r);
            capL.setAttribute("cx", lx.toFixed(2));
            capL.setAttribute("cy", ly.toFixed(2));
            capL.setAttribute("fill", parts.colorAt(0));
            capR.setAttribute("cx", rx.toFixed(2));
            capR.setAttribute("cy", ry.toFixed(2));
            track.appendChild(capL);
            track.appendChild(capR);
            for (let i = 0; i < zonesCount; i++) {
                const from = parts.edges[i] + (i > 0 ? gap / 2 : 0);
                const to = parts.edges[i + 1] - (i < zonesCount - 1 ? gap / 2 : 0);
                if (to <= from) {
                    continue;
                }
                track.appendChild(svgEl("path", {
                    d: arcPath(from, to, r), fill: "none", stroke: parts.tintAt(i), "stroke-width": sw,
                    class: hc.on ? "np-zone-hc" : "np-zone"
                }));
                const path = svgEl("path", { d: "", fill: "none", stroke: parts.colorAt(i), "stroke-width": sw });
                track.appendChild(path);
                fills.push({ path, from, to });
            }
        }

        // Números da escala: nos limites (por fora) e nas pontas (embaixo). A meta tem rótulo próprio,
        // que encurta para só o número (ou sai) se não couber ou encostar no marcador.
        const labelR = r + out + 9;
        const labels = svgEl("g", { class: "np-scale" });
        svg.appendChild(labels);
        const target = view.target;
        const targetPos = target !== null ? parts.pos(target) : null;
        const anchorOf = (p: number): string => (p < 0.42 ? "end" : p > 0.58 ? "start" : "middle");
        let targetText: string | null = null;
        if (cfg.gauge.showScale && targetPos !== null && target !== null) {
            const near = !ruler && finalPos !== null && Math.abs(targetPos - finalPos) < 0.05;
            const [tx] = at(targetPos, labelR);
            const anchor = anchorOf(targetPos);
            const fits = (text: string): boolean => {
                const tw = text.length * 6 + 2;
                return anchor === "end" ? tx - tw >= 0 : anchor === "start" ? tx + tw <= w : tx - tw / 2 >= 0 && tx + tw / 2 <= w;
            };
            const full = `${view.targetLabel} ${view.scaleText(target)}`;
            const short = view.scaleText(target);
            targetText = near ? null : fits(full) ? full : fits(short) ? short : null;
        }
        if (cfg.gauge.showScale) {
            const z = cfg.gauge.zones;
            for (const [p, v] of [[0, z.min], [1, z.max]]) {
                const [x] = at(p, r);
                labels.appendChild(this.svgText(view.scaleText(v), x, cy + sw / 2 + 13, "middle", cfg.muted, 10));
            }
            z.bounds.forEach((b, i) => {
                const p = parts.edges[i + 1];
                if (targetText !== null && targetPos !== null && Math.abs(targetPos - p) < 0.035) {
                    return;
                }
                const [x, y] = at(p, labelR);
                labels.appendChild(this.svgText(view.scaleText(b), x, y + 3, anchorOf(p), cfg.muted, 10));
            });
        }

        // Meta: traço atravessando o trilho (e a régua).
        if (targetPos !== null && target !== null) {
            const color = hc.on ? hc.foreground : cfg.gauge.targetColor;
            const [x0, y0] = at(targetPos, r - sw / 2 - 3);
            const [x1, y1] = at(targetPos, r + out + 2);
            svg.appendChild(svgEl("line", { x1: x0, y1: y0, x2: x1, y2: y1, stroke: cfg.surface, "stroke-width": 5, "stroke-linecap": "round" }));
            svg.appendChild(svgEl("line", { x1: x0, y1: y0, x2: x1, y2: y1, stroke: color, "stroke-width": 2, "stroke-linecap": "round", class: "np-target" }));
            if (targetText !== null) {
                const [tx, ty] = at(targetPos, labelR);
                const label = this.svgText(targetText, tx, ty + 3, anchorOf(targetPos), color, 10);
                label.setAttribute("font-weight", "600");
                labels.appendChild(label);
            }
        }

        // Trilha da variação: de onde veio (1ª comparação) até o valor, por dentro do arco.
        const trailR = r - sw / 2 - 7;
        const trail = svgEl("path", { fill: "none", "stroke-width": 3, "stroke-linecap": "round", class: "np-trail" });
        const trailStart = svgEl("circle", { r: 3.5, "stroke-width": 2, class: "np-trail-dot" });
        if (view.movement && view.value !== null && trailR > 12) {
            trail.setAttribute("stroke", view.movement.color);
            trailStart.setAttribute("stroke", view.movement.color);
            trailStart.setAttribute("fill", cfg.surface);
            svg.appendChild(trail);
            svg.appendChild(trailStart);
        }

        // Marcador: anel na cor da faixa.
        const knob = svgEl("g", { class: "np-knob" });
        const ring = svgEl("circle", { r: sw / 2 + 3.5, fill: cfg.surface, "stroke-width": 3.5 });
        const core = svgEl("circle", { r: Math.max(2, sw / 2 - 3.5) });
        knob.appendChild(ring);
        knob.appendChild(core);
        if (view.value !== null) {
            svg.appendChild(knob);
        }

        // Centro: período, número e selo (HTML por cima do arco).
        const center = el("div", "np-center");
        center.style.left = `${cx}px`;
        center.style.bottom = `${Math.floor(h) - cy - 2}px`;
        const inner = r - sw / 2;
        if (view.caption && inner > 64) {
            const cap = el("div", "np-caption", view.caption);
            cap.style.color = cfg.muted;
            center.appendChild(cap);
        }
        const number = this.number(view, cfg, this.numberSize(cfg, clamp(Math.round(inner * 0.62), 22, 68)));
        center.appendChild(number);
        slot.appendChild(center);
        const badge = this.badge(view, cfg);
        if (badge) {
            const holder = el("div", "np-badge-holder");
            holder.style.left = `${cx}px`;
            holder.style.top = `${cy + 6}px`;
            holder.appendChild(badge);
            slot.appendChild(holder);
        }

        // Desenho no valor `v` (usado também na animação).
        const draw = (v: number | null): void => {
            const p = v === null ? -1 : parts.pos(v);
            const zone = v === null ? 0 : this.zoneIndex(parts.edges, p);
            if (progress) {
                progress.setAttribute("d", v !== null && p > 0.002 ? arcPath(0, p, r) : "");
                progress.setAttribute("stroke", parts.colorAt(zone));
            }
            for (const f of fills) {
                const end = cfg.gauge.mode === "zones" ? Math.min(f.to, p) : f.to;
                f.path.setAttribute("d", end > f.from ? arcPath(f.from, end, r) : "");
            }
            capR?.setAttribute("fill", p >= 1 || cfg.gauge.mode !== "zones" ? parts.colorAt(zonesCount - 1) : parts.tintAt(zonesCount - 1));
            if (v === null) {
                return;
            }
            const [kx, ky] = at(p, r);
            knob.setAttribute("transform", `translate(${kx.toFixed(2)},${ky.toFixed(2)})`);
            ring.setAttribute("stroke", parts.colorAt(zone));
            core.setAttribute("fill", parts.colorAt(zone));
            if (view.movement && trailR > 12) {
                // Só aparece se tiver comprimento para ser lida (≥ 16 px).
                const from = parts.pos(view.movement.from);
                const [a, b] = from <= p ? [from, p] : [p, from];
                const long = (b - a) * Math.PI * trailR >= 16;
                trail.setAttribute("d", long ? arcPath(a, b, trailR) : "");
                trailStart.style.display = long ? "" : "none";
                const [sx, sy] = at(from, trailR);
                trailStart.setAttribute("cx", sx.toFixed(2));
                trailStart.setAttribute("cy", sy.toFixed(2));
            }
            number.textContent = view.numberText(v);
        };
        this.animate(view, draw);

        const hit = svgEl("path", {
            d: arcPath(0, 1, r), fill: "none", stroke: "transparent", "stroke-width": sw + 14, class: "np-hit"
        });
        svg.appendChild(hit);
        this.bind([hit, center], view.hero);
    }

    private drawBand(view: NpsView, cfg: NpsConfig, slot: HTMLElement, w: number, h: number, numberOnly: boolean): void {
        const row = el("div", "np-hero-row");
        const number = this.number(view, cfg, this.numberSize(cfg, clamp(Math.round(h * 0.42), 26, 40)));
        row.appendChild(number);
        const badge = this.badge(view, cfg);
        if (badge) {
            row.appendChild(badge);
        }
        if (view.caption) {
            const cap = el("span", "np-caption np-caption-inline", view.caption);
            cap.style.color = cfg.muted;
            row.appendChild(cap);
        }
        slot.appendChild(row);
        this.bind([row], view.hero);
        if (numberOnly) {
            slot.style.height = "auto";
            if (view.value !== null) {
                number.textContent = view.numberText(view.value);
            }
            return;
        }
        const hc = cfg.hc;
        const bh = this.bandThickness(cfg);
        const ruler = this.ruler(cfg, bh);
        const top = 10;
        const pad = Math.max(bh / 2 + 4, 6);
        const x0 = pad;
        const x1 = w - pad;
        const rulerH = ruler ? ruler.gap + ruler.width : 0;
        const svgH = top + bh + rulerH + (cfg.gauge.showScale ? 18 : 6);
        const svg = svgEl("svg", { class: "np-svg", width: w, height: svgH });
        svg.setAttribute("aria-hidden", "true");
        slot.appendChild(svg);
        const parts = this.gaugeParts(view, cfg);
        const xAt = (p: number): number => x0 + clamp(p, 0, 1) * (x1 - x0);
        const zonesCount = parts.edges.length - 1;
        const fills: Array<{ rect: SVGRectElement; from: number; to: number }> = [];
        let progress: SVGLineElement | null = null;
        const mid = top + bh / 2;
        if (ruler) {
            // Trilho neutro com o progresso por cima; a régua das faixas embaixo.
            const lineAttrs = { x1: x0, x2: x1, y1: mid, y2: mid, "stroke-linecap": "round" };
            if (hc.on) {
                svg.appendChild(svgEl("line", { ...lineAttrs, stroke: hc.foreground, "stroke-width": bh }));
                svg.appendChild(svgEl("line", { ...lineAttrs, stroke: hc.background, "stroke-width": Math.max(1, bh - 3) }));
            } else {
                svg.appendChild(svgEl("line", { ...lineAttrs, stroke: cfg.gauge.track, "stroke-width": bh, class: "np-track" }));
            }
            progress = svgEl("line", { x1: x0, x2: x0, y1: mid, y2: mid, "stroke-width": bh, "stroke-linecap": "round", class: "np-progress" });
            svg.appendChild(progress);
            const ry = top + bh + ruler.gap;
            for (let i = 0; i < zonesCount; i++) {
                const a = (i === 0 ? x0 - bh / 2 : xAt(parts.edges[i])) + (i > 0 ? 1.25 : 0);
                const b = (i === zonesCount - 1 ? x1 + bh / 2 : xAt(parts.edges[i + 1])) - (i < zonesCount - 1 ? 1.25 : 0);
                if (b > a) {
                    svg.appendChild(svgEl("rect", { x: a, y: ry, width: b - a, height: ruler.width, rx: ruler.width / 2, fill: parts.colorAt(i), class: "np-ruler" }));
                }
            }
        } else {
            const clipId = `${this.uid}-band`;
            const defs = svgEl("defs");
            const clip = svgEl("clipPath", { id: clipId });
            clip.appendChild(svgEl("rect", { x: x0 - bh / 2, y: top, width: x1 - x0 + bh, height: bh, rx: bh / 2 }));
            defs.appendChild(clip);
            svg.appendChild(defs);
            const g = svgEl("g", { "clip-path": `url(#${clipId})` });
            svg.appendChild(g);
            for (let i = 0; i < zonesCount; i++) {
                const a = (i === 0 ? x0 - bh / 2 : xAt(parts.edges[i]) + 1.25);
                const b = (i === zonesCount - 1 ? x1 + bh / 2 : xAt(parts.edges[i + 1]) - 1.25);
                if (b <= a) {
                    continue;
                }
                g.appendChild(svgEl("rect", {
                    x: a, y: top, width: b - a, height: bh, fill: parts.tintAt(i), class: hc.on ? "np-zone-hc" : "np-zone"
                }));
                const rect = svgEl("rect", { x: a, y: top, width: 0, height: bh, fill: parts.colorAt(i) });
                g.appendChild(rect);
                fills.push({ rect, from: a, to: b });
            }
        }
        if (cfg.gauge.showScale) {
            const z = cfg.gauge.zones;
            const values = [z.min, ...z.bounds, z.max];
            const ly = top + bh + rulerH + 14;
            values.forEach((v, i) => {
                const anchor = i === 0 ? "start" : i === values.length - 1 ? "end" : "middle";
                const x = i === 0 ? x0 - bh / 2 : i === values.length - 1 ? x1 + bh / 2 : xAt(parts.edges[i]);
                svg.appendChild(this.svgText(view.scaleText(v), x, ly, anchor, cfg.muted, 10));
            });
        }
        if (view.target !== null) {
            const tx = xAt(parts.pos(view.target));
            const attrs = { x1: tx, y1: top - 4, x2: tx, y2: top + bh + rulerH + 2, "stroke-linecap": "round" };
            svg.appendChild(svgEl("line", { ...attrs, stroke: cfg.surface, "stroke-width": 5 }));
            svg.appendChild(svgEl("line", { ...attrs, stroke: hc.on ? hc.foreground : cfg.gauge.targetColor, "stroke-width": 2, class: "np-target" }));
        }
        const trail = svgEl("line", { "stroke-width": 2.5, "stroke-linecap": "round", class: "np-trail" });
        const trailStart = svgEl("circle", { r: 3, "stroke-width": 2, class: "np-trail-dot" });
        if (view.movement && view.value !== null) {
            trail.setAttribute("stroke", view.movement.color);
            trailStart.setAttribute("stroke", view.movement.color);
            trailStart.setAttribute("fill", cfg.surface);
            svg.appendChild(trail);
            svg.appendChild(trailStart);
        }
        const knob = svgEl("g", { class: "np-knob" });
        const ring = svgEl("circle", { r: bh / 2 + 3, fill: cfg.surface, "stroke-width": 3 });
        const core = svgEl("circle", { r: Math.max(1.5, bh / 2 - 3) });
        knob.appendChild(ring);
        knob.appendChild(core);
        if (view.value !== null) {
            svg.appendChild(knob);
        }
        const draw = (v: number | null): void => {
            const p = v === null ? -1 : parts.pos(v);
            const x = v === null ? -1 : xAt(p);
            const zone = v === null ? 0 : this.zoneIndex(parts.edges, p);
            if (progress) {
                progress.setAttribute("x2", String(Math.max(x0, x)));
                progress.setAttribute("stroke", v === null ? "transparent" : parts.colorAt(zone));
            }
            for (const f of fills) {
                const end = cfg.gauge.mode === "zones" ? Math.min(f.to, x) : f.to;
                f.rect.setAttribute("width", String(Math.max(0, end - f.from)));
            }
            if (v === null) {
                return;
            }
            knob.setAttribute("transform", `translate(${x.toFixed(2)},${mid})`);
            ring.setAttribute("stroke", parts.colorAt(zone));
            core.setAttribute("fill", parts.colorAt(zone));
            if (view.movement) {
                const fx = xAt(parts.pos(view.movement.from));
                const long = Math.abs(x - fx) >= 16;
                const y = top - 5;
                trail.setAttribute("x1", String(fx));
                trail.setAttribute("x2", String(long ? x : fx));
                trail.setAttribute("y1", String(y));
                trail.setAttribute("y2", String(y));
                trail.style.display = long ? "" : "none";
                trailStart.style.display = long ? "" : "none";
                trailStart.setAttribute("cx", String(fx));
                trailStart.setAttribute("cy", String(y));
            }
            number.textContent = view.numberText(v);
        };
        this.animate(view, draw);
        const hit = svgEl("rect", { x: 0, y: 0, width: w, height: svgH, fill: "transparent", class: "np-hit" });
        svg.appendChild(hit);
        this.bind([hit], view.hero);
    }

    private zoneIndex(edges: number[], p: number): number {
        let i = 0;
        while (i < edges.length - 2 && p > edges[i + 1] + 1e-9) {
            i++;
        }
        return i;
    }

    /** Anima do valor anterior até o novo (sem animação na primeira vez e quando o sistema pede menos movimento). */
    private animate(view: NpsView, draw: (v: number | null) => void): void {
        const to = view.value;
        const from = this.lastValue;
        this.lastValue = to;
        if (to === null || from === null || from === to || prefersReducedMotion()) {
            draw(to);
            return;
        }
        const t0 = performance.now();
        const duration = 650;
        const step = (now: number): void => {
            const t = Math.min(1, (now - t0) / duration);
            const ease = 1 - Math.pow(1 - t, 3);
            draw(from + (to - from) * ease);
            if (t < 1) {
                this.animation = requestAnimationFrame(step);
            }
        };
        draw(from);
        this.animation = requestAnimationFrame(step);
    }

    // ------------------------------------------------------------------ composição

    private compHeight(view: NpsView, cfg: NpsConfig): number {
        const line = Math.round(cfg.pills.fontSize * 1.45);
        return 12 + 8 + line + (view.comp?.formula ? line + 2 : 0);
    }

    private comp(view: NpsView, cfg: NpsConfig): HTMLElement {
        const comp = view.comp!;
        const box = el("div", "np-comp");
        box.style.fontSize = `${cfg.pills.fontSize}px`;
        box.setAttribute("aria-label", view.strings("Comp_Label"));
        const bar = el("div", "np-comp-bar");
        const legend = el("div", "np-comp-legend");
        comp.segments.forEach((s, i) => {
            const seg = el("div", "np-seg");
            seg.style.flexGrow = String(Math.max(s.share, 0));
            seg.style.flexBasis = "0";
            seg.style.minWidth = s.share > 0 ? "4px" : "0";
            seg.style.background = cfg.hc.on ? (s.key === "promoters" ? cfg.hc.foreground : cfg.hc.background) : s.color;
            if (s.share <= 0) {
                seg.style.display = "none";
            }
            bar.appendChild(seg);
            const item = el("div", "np-leg np-leg-" + s.key);
            const sw = el("span", "np-leg-sw");
            sw.style.background = cfg.hc.on ? cfg.hc.foreground : s.color;
            item.appendChild(sw);
            item.appendChild(el("span", "np-leg-name", s.label));
            const pct = el("strong", "np-leg-pct", s.pctText);
            pct.style.color = cfg.text;
            item.appendChild(pct);
            if (s.countText) {
                const c = el("span", "np-leg-count", s.countText);
                c.style.color = cfg.muted;
                item.appendChild(c);
            }
            item.style.color = cfg.muted;
            legend.appendChild(item);
            const it = comp.items[i];
            this.bind([seg, item], it);
            if (it.selected?.()) {
                seg.classList.add("np-on");
                item.classList.add("np-on");
            }
        });
        box.appendChild(bar);
        box.appendChild(legend);
        if (comp.formula) {
            const f = el("div", "np-formula", comp.formula);
            f.style.color = cfg.muted;
            box.appendChild(f);
        }
        return box;
    }

    // ------------------------------------------------------------------ tendência

    private trend(view: NpsView, cfg: NpsConfig, box: HTMLElement, w: number, h: number): void {
        const trend = view.trend!;
        const height = Math.floor(h);
        const svg = svgEl("svg", { class: "np-svg np-trend", width: w, height });
        svg.setAttribute("aria-label", view.strings("Trend_Label"));
        box.appendChild(svg);
        const font = 10;
        const left = cfg.trend.bands ? 30 : 26;
        const right = cfg.trend.last ? 30 : 8;
        const top = 8;
        const bottom = 16;
        const pw = Math.max(10, w - left - right);
        const ph = Math.max(10, height - top - bottom);
        const [d0, d1] = trend.domain;
        const y = (v: number): number => top + ph - ((clamp(v, d0, d1) - d0) / (d1 - d0 || 1)) * ph;
        const n = trend.points.length;
        const x = (i: number): number => left + (n <= 1 ? pw / 2 : (i / (n - 1)) * pw);
        const ink = cfg.hc.on ? cfg.hc.foreground : cfg.trend.color;

        const clipId = `${this.uid}-trend`;
        const defs = svgEl("defs");
        const clip = svgEl("clipPath", { id: clipId });
        clip.appendChild(svgEl("rect", { x: left, y: top, width: pw, height: ph }));
        defs.appendChild(clip);
        svg.appendChild(defs);

        // Faixas ao fundo e números nos limites.
        const z = cfg.gauge.zones;
        const edges = [z.min, ...z.bounds, z.max];
        const ticks = new Set<number>([d0, d1]);
        for (let i = 0; i < edges.length - 1; i++) {
            const a = Math.max(edges[i], d0);
            const b = Math.min(edges[i + 1], d1);
            if (b <= a) {
                continue;
            }
            // Régua das faixas no eixo (como a do medidor): fio colorido na borda esquerda do gráfico.
            if (cfg.trend.bands) {
                const y0 = y(b) + (b < d1 ? 1 : 0);
                const y1 = y(a) - (a > d0 ? 1 : 0);
                if (y1 > y0) {
                    svg.appendChild(svgEl("rect", {
                        x: left - 1.5, y: y0, width: 3, height: y1 - y0, rx: 1.5, class: "np-ruler",
                        fill: cfg.hc.on ? cfg.hc.foreground : cfg.gauge.colors[Math.min(i, cfg.gauge.colors.length - 1)]
                    }));
                }
            }
            if (edges[i] > d0 && edges[i] < d1) {
                ticks.add(edges[i]);
            }
        }
        for (const t of ticks) {
            if (t !== d0 && t !== d1) {
                svg.appendChild(svgEl("line", { x1: left, x2: left + pw, y1: y(t), y2: y(t), stroke: cfg.hc.on ? cfg.hc.foreground : cfg.grid, "stroke-dasharray": "2 3" }));
            }
        }
        const tickList = Array.from(ticks).sort((a, b) => a - b);
        let lastY = Infinity;
        for (const t of tickList) {
            const ty = y(t);
            if (Math.abs(ty - lastY) < font + 1) {
                continue;
            }
            lastY = ty;
            svg.appendChild(this.svgText(view.scaleText(t), left - (cfg.trend.bands ? 7 : 5), ty + 3.5, "end", cfg.muted, font));
        }

        const plot = svgEl("g", { "clip-path": `url(#${clipId})` });
        svg.appendChild(plot);
        // Margem de erro: sombra em volta da linha.
        if (cfg.trend.uncertainty && !cfg.hc.on) {
            let d = "";
            let run: number[] = [];
            const flush = (): void => {
                if (run.length > 1) {
                    const top = run.map(i => `${x(i).toFixed(1)},${y(trend.points[i].hi!).toFixed(1)}`);
                    const bot = run.slice().reverse().map(i => `${x(i).toFixed(1)},${y(trend.points[i].lo!).toFixed(1)}`);
                    d += `M${top.join("L")}L${bot.join("L")}Z`;
                }
                run = [];
            };
            trend.points.forEach((p, i) => (p.lo !== null && p.hi !== null && p.value !== null ? run.push(i) : flush()));
            flush();
            if (d) {
                plot.appendChild(svgEl("path", { d, fill: cfg.text, "fill-opacity": 0.07, class: "np-band-ci" }));
            }
        }
        if (cfg.trend.target && trend.target !== null && trend.target >= d0 && trend.target <= d1) {
            const ty = y(trend.target);
            const color = cfg.hc.on ? cfg.hc.foreground : cfg.gauge.targetColor;
            svg.appendChild(svgEl("line", { x1: left, x2: left + pw, y1: ty, y2: ty, stroke: color, "stroke-width": 1.5, "stroke-dasharray": "5 3" }));
            const label = this.svgText(`${view.targetLabel} ${view.scaleText(trend.target)}`, left + 3, ty - 4, "start", color, font);
            label.setAttribute("font-weight", "600");
            svg.appendChild(label);
        }
        // Linha (o vazio interrompe).
        let line = "";
        let pen = false;
        trend.points.forEach((p, i) => {
            if (p.value === null) {
                pen = false;
                return;
            }
            line += `${pen ? "L" : "M"}${x(i).toFixed(2)},${y(p.value).toFixed(2)}`;
            pen = true;
        });
        svg.appendChild(svgEl("path", {
            d: line, fill: "none", stroke: ink, "stroke-width": clamp(cfg.trend.lineWidth, 1, 6),
            "stroke-linejoin": "round", "stroke-linecap": "round"
        }));
        const dots: SVGCircleElement[] = [];
        let lastIndex = -1;
        trend.points.forEach((p, i) => {
            if (p.value !== null) {
                lastIndex = i;
            }
        });
        trend.points.forEach((p, i) => {
            const dot = svgEl("circle", {
                cx: x(i), cy: p.value === null ? -99 : y(p.value), r: i === lastIndex ? 4.5 : n > 24 ? 0 : 2.6,
                fill: i === lastIndex ? ink : cfg.surface, stroke: ink, "stroke-width": i === lastIndex ? 2 : 1.6, class: "np-dot"
            });
            if (p.value === null) {
                dot.style.display = "none";
            }
            if (view.hasSelection && !trend.selected(i)) {
                dot.classList.add("np-dim");
            }
            svg.appendChild(dot);
            dots.push(dot);
        });
        if (cfg.trend.last && lastIndex >= 0) {
            const p = trend.points[lastIndex];
            const label = this.svgText(view.numberText(p.value!), x(lastIndex) + 8, y(p.value!) + 4, "start", cfg.text, 11);
            label.setAttribute("font-weight", "700");
            svg.appendChild(label);
        }
        // Rótulos do eixo: os curtos (ex.: "nov") em intervalos que caibam, sempre com o último.
        const step = n > 1 ? pw / (n - 1) : pw;
        const widest = Math.max(...trend.points.map(p => p.short.length)) * font * 0.58 + 8;
        const stride = Math.max(1, Math.ceil(widest / Math.max(1, step)));
        trend.points.forEach((p, i) => {
            if ((n - 1 - i) % stride !== 0) {
                return;
            }
            const xi = x(i);
            const anchor = xi - widest / 2 < 0 ? "start" : xi + widest / 2 > w ? "end" : "middle";
            svg.appendChild(this.svgText(p.short, xi, height - 3, anchor, cfg.muted, font));
        });

        // Mira e dica: a área do gráfico procura o ponto mais perto.
        const guide = svgEl("line", { y1: top, y2: top + ph, stroke: cfg.hc.on ? cfg.hc.foreground : cfg.text, "stroke-opacity": 0.25, class: "np-guide" });
        guide.style.display = "none";
        svg.appendChild(guide);
        const hit = svgEl("rect", { x: left - 6, y: 0, width: pw + 12, height, fill: "transparent", class: "np-hit" });
        svg.appendChild(hit);
        const nearest = (e: MouseEvent): number => {
            const rect = svg.getBoundingClientRect();
            const px = e.clientX - rect.left;
            let best = -1;
            let dist = Infinity;
            trend.points.forEach((p, i) => {
                if (p.value !== null && Math.abs(x(i) - px) < dist) {
                    dist = Math.abs(x(i) - px);
                    best = i;
                }
            });
            return best;
        };
        const show = (i: number, e: MouseEvent): void => {
            dots.forEach((d, k) => d.classList.toggle("np-dot-hover", k === i));
            if (i < 0) {
                guide.style.display = "none";
                this.tooltips.hide();
                return;
            }
            guide.style.display = "";
            guide.setAttribute("x1", String(x(i)));
            guide.setAttribute("x2", String(x(i)));
            this.tooltips.show(e, { items: trend.items[i].tooltip(), ids: trend.items[i].ids() });
        };
        hit.addEventListener("mousemove", e => show(nearest(e), e));
        hit.addEventListener("mouseleave", () => show(-1, new MouseEvent("mouseleave")));
        hit.addEventListener("click", e => {
            const i = nearest(e);
            if (i >= 0) {
                e.stopPropagation();
                trend.items[i].select?.(e.ctrlKey || e.metaKey || e.shiftKey);
            }
        });
        hit.addEventListener("contextmenu", e => {
            const i = nearest(e);
            if (i >= 0) {
                trend.items[i].menu(e);
            }
        });
        trend.points.forEach((p, i) => {
            if (p.value !== null) {
                this.focusables.push({ element: dots[i], item: trend.items[i] });
            }
        });
    }

    // ------------------------------------------------------------------ distribuição das notas

    private dist(view: NpsView, cfg: NpsConfig, box: HTMLElement, w: number, h: number): void {
        const dist = view.dist!;
        const height = Math.floor(h);
        const svg = svgEl("svg", { class: "np-svg np-dist", width: w, height });
        svg.setAttribute("aria-label", view.strings("Dist_Label"));
        box.appendChild(svg);
        const font = 10;
        const n = dist.bars.length;
        const bracket = 16;
        const labelsH = 14;
        const top = cfg.dist.labels ? 14 : 4;
        const ph = Math.max(8, height - top - labelsH - bracket);
        const slot = w / Math.max(1, n);
        const bw = Math.max(3, Math.min(34, slot * 0.72));
        const max = Math.max(...dist.bars.map(b => b.share ?? 0), 0.0001);
        const xs = dist.bars.map((_, i) => slot * i + slot / 2);
        const showPct = cfg.dist.labels && bw >= 16;
        dist.bars.forEach((b, i) => {
            const bh = b.share ? Math.max(1.5, (b.share / max) * ph) : 0;
            const x0 = xs[i] - bw / 2;
            const y0 = top + ph - bh;
            const r = Math.min(3, bw / 2, bh);
            const d = bh > 0
                ? `M${x0},${top + ph}V${y0 + r}Q${x0},${y0} ${x0 + r},${y0}H${x0 + bw - r}Q${x0 + bw},${y0} ${x0 + bw},${y0 + r}V${top + ph}Z`
                : "";
            const col = svgEl("path", {
                d, fill: cfg.hc.on ? cfg.hc.background : b.color, stroke: cfg.hc.on ? cfg.hc.foreground : "none", class: "np-col"
            });
            if (view.hasSelection && !dist.selected(i)) {
                col.classList.add("np-dim");
            }
            svg.appendChild(col);
            if (showPct && b.share !== null && b.share > 0) {
                svg.appendChild(this.svgText(b.pctText, xs[i], y0 - 4, "middle", cfg.muted, font));
            }
            svg.appendChild(this.svgText(b.label, xs[i], top + ph + 12, "middle", cfg.text, font));
            const hit = svgEl("rect", { x: slot * i, y: 0, width: slot, height: top + ph + labelsH, fill: "transparent", class: "np-hit" });
            svg.appendChild(hit);
            this.bind([hit], dist.items[i]);
            this.focusables.push({ element: col, item: dist.items[i] });
        });
        svg.appendChild(svgEl("line", {
            x1: 0, x2: w, y1: top + ph + 0.5, y2: top + ph + 0.5, stroke: cfg.hc.on ? cfg.hc.foreground : cfg.grid
        }));
        // Colchetes dos grupos (detratores, neutros, promotores) embaixo das notas.
        const groups: Array<{ key: Segment["key"]; from: number; to: number }> = [];
        dist.bars.forEach((b, i) => {
            const g = groups[groups.length - 1];
            if (g && g.key === b.group) {
                g.to = i;
            } else {
                groups.push({ key: b.group, from: i, to: i });
            }
        });
        const yb = top + ph + labelsH + 4;
        for (const g of groups) {
            const a = xs[g.from] - bw / 2;
            const b = xs[g.to] + bw / 2;
            const color = cfg.hc.on ? cfg.hc.foreground : dist.bars[g.from].color;
            svg.appendChild(svgEl("line", { x1: a, x2: b, y1: yb, y2: yb, stroke: color, "stroke-width": 2, "stroke-linecap": "round" }));
            // O nome pode passar do colchete até o espaço das colunas do grupo; se não couber, letra menor ou sai.
            const name = view.comp?.segments.find(s => s.key === g.key)?.label ?? g.key;
            const room = (g.to - g.from + 1) * slot - 4;
            const size = name.length * 5.4 <= room ? font : name.length * 4.9 <= room ? font - 1 : 0;
            if (size) {
                const cx = clamp((a + b) / 2, name.length * size * 0.27, w - name.length * size * 0.27);
                svg.appendChild(this.svgText(name, cx, yb + 11, "middle", cfg.muted, size));
            }
        }
    }

    // ------------------------------------------------------------------ rodapé

    private footer(view: NpsView, cfg: NpsConfig): HTMLElement {
        const f = view.footer!;
        const row = el("div", "np-foot");
        row.style.fontSize = `${cfg.footer.fontSize}px`;
        row.style.color = cfg.footer.color;
        const info = el("div", "np-foot-info");
        if (f.warn) {
            const warn = el("span", "np-warn", "⚠ " + f.warn);
            warn.style.color = cfg.text;
            info.appendChild(warn);
        }
        if (f.info) {
            info.appendChild(el("span", "", f.info));
        }
        row.appendChild(info);
        if (f.link && f.url) {
            const link = el("button", "np-link", f.link);
            link.type = "button";
            link.style.color = cfg.footer.color;
            link.addEventListener("click", e => {
                e.stopPropagation();
                f.openLink();
            });
            row.appendChild(link);
        } else if (f.link) {
            row.appendChild(el("span", "np-foot-text", f.link));
        }
        return row;
    }

    // ------------------------------------------------------------------ apoio

    private svgText(text: string, x: number, y: number, anchor: string, color: string, size: number): SVGTextElement {
        const t = svgEl("text", { x: x.toFixed(1), y: y.toFixed(1), "text-anchor": anchor, fill: color, "font-size": size });
        t.textContent = text;
        return t;
    }

    /** Dica, clique, menu e teclado de um item. */
    private bind(elements: Element[], item: Item): void {
        for (const element of elements) {
            element.addEventListener("mousemove", e => {
                e.stopPropagation();
                this.tooltips.show(e as MouseEvent, { items: item.tooltip(), ids: item.ids() });
            });
            element.addEventListener("mouseleave", () => this.tooltips.hide());
            element.addEventListener("click", e => {
                if (item.select) {
                    e.stopPropagation();
                    item.select((e as MouseEvent).ctrlKey || (e as MouseEvent).metaKey || (e as MouseEvent).shiftKey);
                }
            });
            element.addEventListener("contextmenu", e => item.menu(e as MouseEvent));
            element.classList.add("np-item");
        }
        if (!this.focusables.some(f => f.item === item)) {
            this.focusables.push({ element: elements[0], item });
        }
    }

    private focusItem(index: number): void {
        this.focusables.forEach(f => f.element.classList.remove("np-focus"));
        this.focusIndex = index;
        const f = this.focusables[index];
        if (!f) {
            this.tooltips.hide();
            return;
        }
        f.element.classList.add("np-focus");
        const rect = f.element.getBoundingClientRect();
        const fake = { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 } as MouseEvent;
        this.tooltips.show(fake, { items: f.item.tooltip(), ids: f.item.ids() });
        this.live.textContent = f.item.aria;
    }
}
