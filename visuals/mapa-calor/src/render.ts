"use strict";

// Desenho do Mapa de Calor: cartão, cabeçalho (título, seletor de métrica, legenda da escala) e a tabela
// com cabeçalho e primeira coluna fixos, grupos que abrem e fecham, ordenação no título da coluna e
// navegação por teclado (grade). Só DOM, sem innerHTML. Cores e números vêm do Visual (HmContext).

import powerbi from "powerbi-visuals-api";

import { ContrastColors } from "../../common/src/colors";
import { ControlStyle, chooser, dropdown, segmented } from "../../common/src/controls";
import { el } from "../../common/src/dom";
import { renderEmptyState } from "../../common/src/emptyState";
import { textWidth } from "../../common/src/format";
import { Strings } from "../../common/src/i18n";
import { TooltipHelper } from "../../common/src/tooltip";
import { HmData, HmTable, LABEL_COLUMN, RowNode, SortDir, TableColumn, VisibleRow } from "./viewModel";

import ISelectionId = powerbi.visuals.ISelectionId;
import VisualTooltipDataItem = powerbi.extensibility.VisualTooltipDataItem;

export type CellStyle = "heat" | "bar" | "delta" | "text";

/** Como uma célula aparece (calculado no Visual: formato, escala, cores). */
export interface CellLook {
    text: string;
    color: string;
    /** Fundo (calor). */
    background?: string;
    /** Barra: início e fim (0..1 da largura da célula) e cor. */
    bar?: { from: number; to: number; color: string };
    /** Seta da variação (▲ ▼). */
    arrow?: string;
    bold?: boolean;
    /** Texto para o leitor de tela, quando o visível não basta (ex.: "aumento de 12%"). */
    aria?: string;
}

export interface HmConfig {
    font: string;
    text: string;
    muted: string;
    grid: string;
    card: { background: string; padding: number; radius: number; borderWidth: number; borderColor: string; shadow: boolean };
    header: { text: string; fontSize: number; bold: boolean; uppercase: boolean; color: string };
    metric: { style: "auto" | "buttons" | "dropdown"; label: string; fontSize: number; background: string; activeBackground: string; activeColor: string };
    cells: { showValues: boolean; fontSize: number; gap: number; radius: number };
    totals: { columnLabel: string; showRow: boolean; rowLabel: string; rowTop: boolean; background: string };
    rows: { fontSize: number; color: string; width: number; height: number; indent: number; boldParents: boolean; hover: string };
    columns: { fontSize: number; color: string; uppercase: boolean; groups: boolean; minWidth: number; fit: boolean; sortable: boolean };
    legend: { show: boolean; top: boolean; lowText: string; highText: string; fontSize: number; color: string };
    hc: ContrastColors;
}

/** Botões para alternar os campos de Linhas ou Colunas ("Um por vez"). */
export interface FieldSwitcher {
    label: string;
    options: string[];
    active: number;
    onChange(index: number): void;
}

export interface HmContext {
    data: HmData;
    table: HmTable;
    cfg: HmConfig;
    sort?: { column: string; dir: SortDir };
    switchers: FieldSwitcher[];
    styleOf(column: TableColumn): CellStyle;
    look(row: RowNode, column: TableColumn): CellLook;
    /** Escala para a legenda (quando todas as colunas de calor usam as mesmas cores). */
    legend?: { low: string; high: string; negative?: string };
    hasSelection: boolean;
    rowOn(row: RowNode): boolean;
    cellOn(row: RowNode, column: TableColumn): boolean;
    tooltip(row: RowNode, column: TableColumn | undefined): VisualTooltipDataItem[];
    ids(row: RowNode, column: TableColumn | undefined): ISelectionId[];
    select(row: RowNode, column: TableColumn | undefined, multi: boolean): void;
    contextMenu(row: RowNode | undefined, column: TableColumn | undefined, e: MouseEvent): void;
    toggleRow(row: VisibleRow): void;
    setSort(column: string): void;
    setMetric(metric: number): void;
}

/** Margem interna das células (e do texto dos títulos) e da primeira coluna. */
const PAD = 6;
const ROW_PAD = 8;
const TOGGLE = 16;
const MAX_COLUMN = 260;
const MAX_HEADER_TEXT = 120;
const BOLD = 600;
const HEAD = -1;

let scrollbarSize: number | undefined;

/** Largura da barra de rolagem vertical (0 nas barras que flutuam sobre o conteúdo). */
function scrollbarWidth(): number {
    if (scrollbarSize === undefined) {
        const probe = el("div");
        probe.style.cssText = "position:absolute;top:-999px;width:100px;height:100px;overflow:scroll;scrollbar-width:thin";
        document.body.appendChild(probe);
        scrollbarSize = probe.offsetWidth - probe.clientWidth;
        probe.remove();
    }
    return scrollbarSize;
}

interface Active {
    /** Chave da linha, ou HEAD_KEY para a linha de títulos. */
    row: string;
    /** Chave da coluna, ou LABEL_COLUMN para a primeira coluna. */
    column: string;
}

const HEAD_KEY = "#head";

/** Prefixo dos ids das células (aria-activedescendant), único por instância. */
let instances = 0;

export class HmRenderer {
    public readonly element: HTMLElement;
    private readonly uid = "mc" + ++instances;
    private scrollTop = 0;
    private scrollLeft = 0;
    private grid: HTMLTableElement | undefined;
    private scroller: HTMLElement | undefined;
    private active: Active | undefined;

    constructor(container: HTMLElement, private tooltip: TooltipHelper, private strings: Strings) {
        this.element = el("div", "cv-root mc-root");
        container.appendChild(this.element);
    }

    public renderEmpty(title: string, missing: string[]): void {
        this.tooltip.hide();
        this.grid = this.scroller = undefined;
        this.element.replaceChildren();
        renderEmptyState(this.element, title, this.strings("Empty_Text"), missing);
    }

    public render(ctx: HmContext, width: number, height: number, notes: string[]): void {
        this.tooltip.hide();
        const hadFocus = !!this.grid && document.activeElement === this.grid;
        if (this.scroller) {
            this.scrollTop = this.scroller.scrollTop;
            this.scrollLeft = this.scroller.scrollLeft;
        }
        const { cfg } = ctx;
        const hc = cfg.hc;
        const root = this.element;
        root.replaceChildren();
        root.style.width = width + "px";
        root.style.height = height + "px";
        root.style.fontFamily = cfg.font;
        root.style.color = hc.on ? hc.foreground : cfg.text;

        const card = el("div", "mc-card");
        const c = cfg.card;
        card.style.background = hc.on ? hc.background : c.background;
        card.style.padding = c.padding + "px";
        card.style.borderRadius = c.radius + "px";
        card.style.border = c.borderWidth > 0 ? `${c.borderWidth}px solid ${hc.on ? hc.foreground : c.borderColor}` : "none";
        card.style.boxShadow = c.shadow && !hc.on ? "0 1px 2px rgba(0,0,0,.06), 0 4px 14px rgba(0,0,0,.06)" : "none";
        root.appendChild(card);

        const legend = cfg.legend.show && ctx.legend && !hc.on ? this.legend(ctx) : undefined;
        const head = this.header(ctx, legend && cfg.legend.top ? legend : undefined);
        if (head) {
            card.appendChild(head);
        }
        const body = el("div", "mc-body");
        card.appendChild(body);
        if (legend && !cfg.legend.top) {
            const foot = el("div", "mc-foot");
            foot.appendChild(legend);
            card.appendChild(foot);
        }
        if (notes.length) {
            root.appendChild(el("div", "cv-note", notes.join(" · ")));
        }
        const bw = body.clientWidth;
        const bh = body.clientHeight;
        if (bw > 40 && bh > 30) {
            this.table(ctx, body, bw, bh, hadFocus);
        }
    }

    // ------------------------------------------------------------- cabeçalho e legenda

    private header(ctx: HmContext, legend: HTMLElement | undefined): HTMLElement | undefined {
        const { cfg, table } = ctx;
        const hc = cfg.hc;
        const head = el("div", "mc-head");
        if (cfg.header.text) {
            const title = el("div", "mc-title", cfg.header.uppercase ? cfg.header.text.toUpperCase() : cfg.header.text);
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
        const controls = el("div", "mc-controls");
        if (legend) {
            controls.appendChild(legend);
        }
        const style: ControlStyle = {
            fontFamily: cfg.font,
            fontSize: cfg.metric.fontSize,
            background: hc.on ? hc.background : cfg.metric.background,
            text: hc.on ? hc.foreground : cfg.muted,
            activeBackground: hc.on ? hc.foreground : cfg.metric.activeBackground,
            activeText: hc.on ? hc.background : cfg.metric.activeColor
        };
        const pick = (options: Array<{ value: string; label: string }>, active: string, label: string, onChange: (v: string) => void): HTMLElement =>
            cfg.metric.style === "buttons" ? segmented(options, active, label, style, onChange)
                : cfg.metric.style === "dropdown" ? dropdown(options, active, label, style, onChange)
                    : chooser(options, active, label, style, onChange);
        // Campos de Linhas/Colunas (um por vez) e depois a métrica.
        for (const sw of ctx.switchers) {
            const options = sw.options.map((name, i) => ({ value: String(i), label: name }));
            const control = pick(options, String(sw.active), sw.label, v => sw.onChange(Number(v)));
            control.classList.add("mc-fields");
            controls.appendChild(control);
        }
        if (table.switchable.length > 1) {
            const options = table.switchable.map((s, i) => ({ value: String(i), label: s.displayName }));
            controls.appendChild(pick(options, String(table.metric), cfg.metric.label, v => ctx.setMetric(Number(v))));
        }
        if (controls.childElementCount) {
            head.appendChild(controls);
        }
        return head.childElementCount ? head : undefined;
    }

    /** Legenda da escala: "Menor ▭▭▭ Maior" (com negativos: a outra cor à esquerda do zero). */
    private legend(ctx: HmContext): HTMLElement {
        const { cfg } = ctx;
        const scale = ctx.legend!;
        const wrap = el("div", "mc-legend");
        wrap.style.fontSize = cfg.legend.fontSize + "px";
        wrap.style.color = cfg.legend.color;
        const low = cfg.legend.lowText;
        const high = cfg.legend.highText;
        wrap.setAttribute("role", "img");
        wrap.setAttribute("aria-label", this.strings("Legend_Label", low, high));
        if (low) {
            wrap.appendChild(el("span", "mc-legend-text", low));
        }
        const ramp = el("span", "mc-ramp");
        ramp.style.background = scale.negative
            ? `linear-gradient(to right, ${scale.negative}, ${scale.low} 50%, ${scale.high})`
            : `linear-gradient(to right, ${scale.low}, ${scale.high})`;
        ramp.style.boxShadow = `inset 0 0 0 1px ${cfg.grid}`;
        wrap.appendChild(ramp);
        if (high) {
            wrap.appendChild(el("span", "mc-legend-text", high));
        }
        return wrap;
    }

    // ------------------------------------------------------------- tabela

    private columnTitle(ctx: HmContext, column: TableColumn, twoRows: boolean): string {
        const { cfg } = ctx;
        let label = column.label || (column.kind === "total" ? cfg.totals.columnLabel : "");
        if (!twoRows && column.group) {
            const group = column.group === "#total" ? cfg.totals.columnLabel : column.group;
            label = [group, label].filter(Boolean).join(" ");
        }
        return cfg.columns.uppercase ? label.toUpperCase() : label;
    }

    private table(ctx: HmContext, body: HTMLElement, bw: number, bh: number, hadFocus: boolean): void {
        const { cfg, table, data } = ctx;
        const hc = cfg.hc;
        const ink = hc.on ? hc.foreground : cfg.text;
        const surface = hc.on ? hc.background : cfg.card.background;
        const grid = hc.on ? hc.foreground : cfg.grid;
        const columns = table.columns;
        const rows = table.rows;
        const grand = cfg.totals.showRow ? data.grandTotal : undefined;
        const twoRows = table.grouped && cfg.columns.groups;
        const rowH = cfg.rows.height;
        const gap = Math.min(cfg.cells.gap, rowH / 3);
        const headH = Math.round(cfg.columns.fontSize * 1.35 + 14);
        const headTotal = headH * (twoRows ? 2 : 1);
        const hierarchy = data.rowLevels > 1;
        const styles = columns.map(col => ctx.styleOf(col));
        const align = styles.map(s => (s === "heat" ? "center" : "right"));

        // ---- aparência de cada célula (uma vez só) e larguras
        const looks = rows.map(vr => columns.map(col => ctx.look(vr.row, col)));
        const grandLooks = grand ? columns.map(col => ctx.look(grand, col)) : [];
        const titles = columns.map(col => this.columnTitle(ctx, col, twoRows));
        const cellFont = cfg.cells.fontSize;
        // Algarismos medidos como "0": a tabela usa algarismos de largura fixa (tabular-nums) e o canvas não.
        const widthOf = (lk: CellLook, parent: boolean): number =>
            textWidth(((lk.arrow ? lk.arrow + " " : "") + lk.text).replace(/\d/g, "0"), cellFont, cfg.font, lk.bold || parent);
        // Largura mínima (o número cabe) e preferida (mínimo do painel e título); o título quebra em 2 linhas.
        // Folga para fontes que medem diferente da tela (o número nunca deve virar "1.1…").
        const safe = (w: number): number => w * 1.04 + 2;
        const headFont = cfg.columns.fontSize;
        const longestWord = (text: string): number =>
            text.split(/\s+/).reduce((m, word) => Math.max(m, textWidth(word, headFont, cfg.font, true)), 0);
        // Grupo de uma coluna só (ex.: o único mês de 2025): o rótulo do grupo também precisa caber.
        const soloGroup = (j: number): string => {
            const col = columns[j];
            const alone = twoRows && col.group && (j === 0 || columns[j - 1].groupKey !== col.groupKey) &&
                (j === columns.length - 1 || columns[j + 1].groupKey !== col.groupKey);
            return alone ? (col.group === "#total" ? cfg.totals.columnLabel : col.group) : "";
        };
        const floors: number[] = [];
        const textMax: number[] = [];
        const widths = columns.map((_, j) => {
            let w = 0;
            if (cfg.cells.showValues || styles[j] !== "heat") {
                rows.forEach((vr, r) => { w = Math.max(w, widthOf(looks[r][j], vr.expandable && cfg.rows.boldParents)); });
            }
            if (grand) {
                w = Math.max(w, widthOf(grandLooks[j], true));
            }
            textMax.push(safe(w));
            const words = Math.min(90, Math.max(longestWord(titles[j]), textWidth(soloGroup(j), headFont, cfg.font, true) - 4));
            const floor = Math.ceil(Math.max(safe(w) + 2 * PAD, safe(words) + 2 * PAD, 24) + gap);
            const head = Math.min(MAX_HEADER_TEXT, textWidth(titles[j], headFont, cfg.font, true) + (cfg.columns.sortable ? 12 : 0)) + 2 * PAD;
            floors.push(Math.min(MAX_COLUMN, floor));
            return Math.min(MAX_COLUMN, Math.max(cfg.columns.minWidth, floor, Math.ceil(head)));
        });
        const rowFont = cfg.rows.fontSize;
        let labelWidth = textWidth(data.rowName, cfg.columns.fontSize, cfg.font, true) + (cfg.columns.sortable ? 12 : 0);
        for (const vr of rows) {
            labelWidth = Math.max(labelWidth, textWidth(vr.row.label, rowFont, cfg.font, vr.expandable && cfg.rows.boldParents) + vr.depth * cfg.rows.indent);
        }
        if (grand) {
            labelWidth = Math.max(labelWidth, textWidth(cfg.totals.rowLabel, rowFont, cfg.font, true));
        }
        const rowHeadWidth = cfg.rows.width > 0
            ? cfg.rows.width
            : Math.ceil(Math.max(72, Math.min(Math.max(72, bw * 0.42), safe(labelWidth) + 2 * ROW_PAD + (hierarchy ? TOGGLE + 4 : 0))));
        const contentH = headTotal + rows.length * rowH + (grand ? rowH : 0);
        const avail = bw - (contentH > bh ? scrollbarWidth() : 0);
        let total = rowHeadWidth + widths.reduce((s, w) => s + w, 0);
        if (cfg.columns.fit && total > avail && widths.length) {
            // Falta largura: encolhe cada coluna em direção ao mínimo antes de rolar (o título quebra a linha).
            const slack = widths.reduce((sum, w, j) => sum + (w - floors[j]), 0);
            const k = slack > 0 ? Math.min(1, (total - avail) / slack) : 0;
            for (let j = 0; j < widths.length; j++) {
                widths[j] -= (widths[j] - floors[j]) * k;
            }
            total = rowHeadWidth + widths.reduce((s, w) => s + w, 0);
        } else if (cfg.columns.fit && total < avail && widths.length) {
            // Sobra de largura dividida entre as colunas (até o máximo de cada uma); as de barra levam o dobro.
            const weight = styles.map(st => (st === "bar" ? 2 : 1));
            const extra = (avail - total) / weight.reduce((a, b) => a + b, 0);
            for (let j = 0; j < widths.length; j++) {
                widths[j] = Math.min(widths[j] + extra * weight[j], Math.max(MAX_COLUMN, widths[j]));
            }
            total = rowHeadWidth + widths.reduce((s, w) => s + w, 0);
        }

        // ---- estrutura
        const scroller = el("div", "mc-scroll");
        scroller.style.setProperty("--mc-hover", hc.on ? hc.background : cfg.rows.hover);
        scroller.style.setProperty("--mc-surface", surface);
        scroller.style.setProperty("--mc-grid", grid);
        scroller.style.setProperty("--mc-ink", ink);
        body.appendChild(scroller);
        const tableEl = el("table", "mc-table");
        tableEl.style.width = Math.floor(total) + "px";
        tableEl.tabIndex = 0;
        tableEl.setAttribute("role", "grid");
        tableEl.setAttribute("aria-label", this.strings("Table_Aria", data.rowName || this.strings("Visual_Name"), rows.length));
        tableEl.setAttribute("aria-rowcount", String(rows.length + (twoRows ? 2 : 1) + (grand ? 1 : 0)));
        tableEl.setAttribute("aria-colcount", String(columns.length + 1));
        scroller.appendChild(tableEl);
        const colgroup = el("colgroup");
        const firstCol = el("col");
        firstCol.style.width = rowHeadWidth + "px";
        colgroup.appendChild(firstCol);
        for (const w of widths) {
            const col = el("col");
            col.style.width = w + "px";
            colgroup.appendChild(col);
        }
        tableEl.appendChild(colgroup);

        // ---- títulos
        const thead = el("thead");
        const headCells: HTMLElement[] = [];
        const sortState = (key: string): SortDir | undefined => (ctx.sort && ctx.sort.column === key ? ctx.sort.dir : undefined);
        const headCell = (key: string, label: string, alignTo: string, extraClass: string): HTMLTableCellElement => {
            const th = el("th", extraClass);
            th.setAttribute("role", "columnheader");
            th.dataset.key = key;
            th.style.height = headH + "px";
            th.style.fontSize = cfg.columns.fontSize + "px";
            th.style.color = hc.on ? hc.foreground : cfg.columns.color;
            th.style.textAlign = alignTo;
            th.style.justifyContent = alignTo === "left" ? "flex-start" : alignTo === "center" ? "center" : "flex-end";
            const dir = sortState(key);
            th.setAttribute("aria-sort", dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none");
            const inner = el("div", "mc-head-inner");
            inner.style.justifyContent = th.style.justifyContent;
            const text = el("span", "mc-head-text", label);
            inner.appendChild(text);
            if (cfg.columns.sortable) {
                th.classList.add("mc-sortable");
                const ind = el("span", "mc-sort" + (dir ? " mc-sort-on" : ""), dir === "asc" ? "▲" : "▼");
                ind.setAttribute("aria-hidden", "true");
                inner.appendChild(ind);
            }
            th.title = label + (cfg.columns.sortable ? " · " + this.strings("Sort_Hint") : "");
            th.appendChild(inner);
            return th;
        };
        const row1 = el("tr", "mc-head-row");
        const corner = headCell(LABEL_COLUMN, cfg.columns.uppercase ? data.rowName.toUpperCase() : data.rowName, "left", "mc-corner");
        corner.style.paddingLeft = ROW_PAD + (hierarchy ? TOGGLE + 4 : 0) + "px";
        if (twoRows) {
            corner.rowSpan = 2;
        }
        row1.appendChild(corner);
        headCells.push(corner);
        const row2 = el("tr", "mc-head-row");
        const leafHeads: HTMLElement[] = [];
        for (let j = 0; j < columns.length; j++) {
            const col = columns[j];
            const sep = col.kind !== "value" && (j === 0 || columns[j - 1].kind === "value") ? " mc-sep" : "";
            if (twoRows && col.group) {
                if (j === 0 || columns[j - 1].groupKey !== col.groupKey || !columns[j - 1].group) {
                    let span = 1;
                    while (j + span < columns.length && columns[j + span].groupKey === col.groupKey && columns[j + span].group) {
                        span++;
                    }
                    const label = col.group === "#total" ? cfg.totals.columnLabel : col.group;
                    const th = el("th", "mc-group" + sep);
                    th.colSpan = span;
                    th.setAttribute("role", "columnheader");
                    th.style.height = headH + "px";
                    th.style.fontSize = cfg.columns.fontSize + "px";
                    th.style.color = hc.on ? hc.foreground : cfg.columns.color;
                    const text = el("span", "mc-group-text", cfg.columns.uppercase ? label.toUpperCase() : label);
                    th.appendChild(text);
                    th.title = label;
                    row1.appendChild(th);
                }
                const th = headCell(col.key, titles[j], align[j], "mc-colhead" + sep);
                th.style.top = headH + "px";
                row2.appendChild(th);
                leafHeads[j] = th;
            } else {
                const th = headCell(col.key, titles[j], align[j], "mc-colhead" + sep);
                if (twoRows) {
                    th.rowSpan = 2;
                }
                row1.appendChild(th);
                leafHeads[j] = th;
            }
        }
        leafHeads.forEach(th => headCells.push(th));
        thead.appendChild(row1);
        if (twoRows) {
            thead.appendChild(row2);
        }
        tableEl.appendChild(thead);

        // ---- linhas
        const tbody = el("tbody");
        const cellEls: HTMLElement[][] = [];
        const fade = ctx.hasSelection;
        const makeFill = (lk: CellLook, j: number, parent: boolean, isGrand: boolean): HTMLElement => {
            const style = styles[j];
            const fill = el("div", "mc-fill mc-s-" + (isGrand ? "text" : style));
            fill.style.height = Math.max(8, rowH - gap) + "px";
            fill.style.borderRadius = cfg.cells.radius + "px";
            fill.style.justifyContent = align[j] === "center" ? "center" : "flex-end";
            fill.style.fontSize = cellFont + "px";
            fill.style.color = hc.on ? hc.foreground : lk.color;
            if (lk.background && !isGrand) {
                fill.style.background = hc.on ? "transparent" : lk.background;
                if (hc.on) {
                    fill.style.boxShadow = `inset 0 0 0 1px ${hc.foreground}`;
                }
            }
            if (lk.bold || parent || isGrand) {
                fill.style.fontWeight = String(BOLD);
            }
            if (lk.bar && !isGrand) {
                // A barra fica à esquerda do número (não passa por baixo dele); sem espaço, fica atrás.
                const bar = el("span", "mc-barfill");
                const track = widths[j] - gap - 2 * PAD - textMax[j] - 8;
                const fillH = Math.max(8, rowH - gap);
                const minimum = lk.bar.to > lk.bar.from ? 2 : 0;
                if (track >= 24 || !cfg.cells.showValues) {
                    const room = cfg.cells.showValues ? track : widths[j] - gap - 2 * PAD;
                    bar.style.left = PAD + lk.bar.from * room + "px";
                    bar.style.width = Math.max(minimum, (lk.bar.to - lk.bar.from) * room) + "px";
                    const h = Math.max(6, Math.min(14, fillH - 12));
                    bar.style.top = bar.style.bottom = (fillH - h) / 2 + "px";
                } else {
                    // Coluna estreita: a barra vira um traço fino embaixo do número.
                    const room = widths[j] - gap - 2 * PAD;
                    bar.style.left = PAD + lk.bar.from * room + "px";
                    bar.style.width = Math.max(minimum, (lk.bar.to - lk.bar.from) * room) + "px";
                    bar.style.top = "auto";
                    bar.style.bottom = "3px";
                    bar.style.height = "3px";
                }
                bar.style.borderRadius = Math.min(cfg.cells.radius, 3) + "px";
                if (hc.on) {
                    bar.style.boxShadow = `inset 0 0 0 1px ${hc.foreground}`;
                } else {
                    bar.style.background = lk.bar.color;
                }
                fill.appendChild(bar);
            }
            if (cfg.cells.showValues || style !== "heat" || isGrand) {
                const value = el("span", "mc-val", (lk.arrow ? lk.arrow + " " : "") + lk.text);
                if (lk.aria) {
                    value.setAttribute("aria-label", lk.aria);
                }
                fill.appendChild(value);
            } else {
                fill.setAttribute("aria-label", lk.aria || lk.text);
            }
            return fill;
        };
        const sepClass = (j: number): string => (columns[j].kind !== "value" && (j === 0 || columns[j - 1].kind === "value") ? " mc-sep" : "");
        const rowHeader = (label: string, depth: number, vr: VisibleRow | undefined, bold: boolean, id: string): HTMLElement => {
            const th = el("th", "mc-rh");
            th.id = id;
            th.scope = "row";
            th.setAttribute("role", "rowheader");
            th.dataset.c = String(HEAD);
            th.style.height = rowH + "px";
            th.style.paddingLeft = ROW_PAD + depth * cfg.rows.indent + "px";
            th.style.fontSize = rowFont + "px";
            th.style.color = hc.on ? hc.foreground : cfg.rows.color;
            th.style.fontWeight = bold ? String(BOLD) : "400";
            const inner = el("div", "mc-rh-inner");
            if (hierarchy) {
                const toggle = el("span", "mc-toggle" + (vr?.expandable ? "" : " mc-toggle-none"));
                toggle.setAttribute("aria-hidden", "true");
                if (vr?.expandable) {
                    toggle.classList.add(vr.expanded ? "mc-open" : "mc-closed");
                    toggle.title = this.strings(vr.expanded ? "Collapse" : "Expand", label);
                }
                inner.appendChild(toggle);
            }
            inner.appendChild(el("span", "mc-rh-text", label));
            th.title = vr ? vr.row.path.join(" › ") : label;
            th.appendChild(inner);
            return th;
        };
        const grandRow = (): HTMLElement => {
            const tr = el("tr", "mc-tr mc-gt" + (cfg.totals.rowTop ? " mc-gt-top" : " mc-gt-bottom"));
            tr.dataset.r = "g";
            tr.setAttribute("role", "row");
            const bg = hc.on ? hc.background : cfg.totals.background;
            const th = rowHeader(cfg.totals.rowLabel, 0, undefined, true, `${this.uid}-g`);
            th.style.background = bg;
            tr.appendChild(th);
            columns.forEach((_, j) => {
                const td = el("td", "mc-gtd" + sepClass(j));
                td.setAttribute("role", "gridcell");
                td.style.padding = gap / 2 + "px";
                td.style.height = rowH + "px";
                td.style.background = bg;
                td.appendChild(makeFill(grandLooks[j], j, true, true));
                tr.appendChild(td);
            });
            for (const cell of Array.from(tr.children) as HTMLElement[]) {
                if (cfg.totals.rowTop) {
                    cell.style.top = headTotal + "px";
                } else {
                    cell.style.bottom = "0";
                }
                cell.style.borderTop = cfg.totals.rowTop ? "none" : `1px solid ${grid}`;
                cell.style.borderBottom = cfg.totals.rowTop ? `1px solid ${grid}` : "none";
            }
            return tr;
        };
        if (grand && cfg.totals.rowTop) {
            tbody.appendChild(grandRow());
        }
        rows.forEach((vr, r) => {
            const tr = el("tr", "mc-tr" + (vr.expandable ? " mc-parent" : ""));
            tr.dataset.r = String(r);
            tr.setAttribute("role", "row");
            tr.setAttribute("aria-level", String(vr.depth + 1));
            if (vr.expandable) {
                tr.setAttribute("aria-expanded", String(vr.expanded));
            }
            const parent = vr.expandable && cfg.rows.boldParents;
            const rowOn = !fade || ctx.rowOn(vr.row);
            const th = rowHeader(vr.row.label, vr.depth, vr, parent, `${this.uid}-${r}-h`);
            const els: HTMLElement[] = [th];
            tr.appendChild(th);
            let anyOn = rowOn;
            columns.forEach((col, j) => {
                const td = el("td", "mc-td" + sepClass(j));
                td.id = `${this.uid}-${r}-${j}`;
                td.setAttribute("role", "gridcell");
                td.dataset.c = String(j);
                td.style.padding = gap / 2 + "px";
                td.style.height = rowH + "px";
                const fill = makeFill(looks[r][j], j, parent, false);
                const on = rowOn || ctx.cellOn(vr.row, col);
                anyOn = anyOn || on;
                if (fade && !on) {
                    fill.style.opacity = ".32";
                }
                td.appendChild(fill);
                tr.appendChild(td);
                els.push(td);
            });
            if (fade && !anyOn) {
                th.style.opacity = ".5";
            }
            cellEls.push(els);
            tbody.appendChild(tr);
        });
        if (grand && !cfg.totals.rowTop) {
            tbody.appendChild(grandRow());
        }
        tableEl.appendChild(tbody);
        if (rows.length === 0) {
            const empty = el("div", "mc-none", this.strings("No_Rows"));
            empty.style.color = hc.on ? hc.foreground : cfg.muted;
            scroller.appendChild(empty);
        }

        // ---- rolagem preservada
        scroller.scrollTop = this.scrollTop;
        scroller.scrollLeft = this.scrollLeft;
        this.scroller = scroller;
        this.grid = tableEl;

        this.bindPointer(ctx, tableEl, headCells);
        this.bindKeys(ctx, tableEl, scroller, headCells, cellEls, looks, titles, headTotal, grand && !cfg.totals.rowTop ? rowH : 0, rowHeadWidth);
        if (hadFocus) {
            tableEl.focus({ preventScroll: true });
        }
    }

    // ------------------------------------------------------------- mouse

    private bindPointer(ctx: HmContext, tableEl: HTMLElement, headCells: HTMLElement[]): void {
        const { table } = ctx;
        let hoverRow: HTMLElement | undefined;
        let hoverHead: HTMLElement | undefined;
        const locate = (target: EventTarget | null): { r: number; c: number; cell: HTMLElement } | undefined => {
            const cell = (target as HTMLElement | null)?.closest?.("td, th") as HTMLElement | null;
            const tr = cell?.parentElement as HTMLElement | null;
            if (!cell || !tr || tr.dataset.r === undefined || tr.dataset.r === "g") {
                return undefined;
            }
            return { r: Number(tr.dataset.r), c: Number(cell.dataset.c ?? HEAD), cell };
        };
        const clearHover = (): void => {
            hoverRow?.classList.remove("mc-hover");
            hoverHead?.classList.remove("mc-col-hover");
            hoverRow = hoverHead = undefined;
        };
        tableEl.addEventListener("mousemove", (e: MouseEvent) => {
            const at = locate(e.target);
            if (!at) {
                clearHover();
                this.tooltip.hide();
                return;
            }
            const tr = at.cell.parentElement as HTMLElement;
            const head = at.c >= 0 ? headCells[at.c + 1] : undefined;
            if (tr !== hoverRow || head !== hoverHead) {
                clearHover();
                hoverRow = tr;
                hoverHead = head;
                tr.classList.add("mc-hover");
                head?.classList.add("mc-col-hover");
            }
            const vr = table.rows[at.r];
            const column = at.c >= 0 ? table.columns[at.c] : undefined;
            this.tooltip.show(e, { items: ctx.tooltip(vr.row, column), ids: ctx.ids(vr.row, column) });
        });
        tableEl.addEventListener("mouseleave", () => {
            clearHover();
            this.tooltip.hide();
        });
        tableEl.addEventListener("click", (e: MouseEvent) => {
            const target = e.target as HTMLElement;
            const th = target.closest("thead th") as HTMLElement | null;
            if (th) {
                if (ctx.cfg.columns.sortable && th.dataset.key) {
                    ctx.setSort(th.dataset.key);
                }
                return;
            }
            const at = locate(target);
            if (!at) {
                return;
            }
            const vr = table.rows[at.r];
            if (at.c === HEAD && vr.expandable && target.closest(".mc-toggle")) {
                ctx.toggleRow(vr);
                return;
            }
            ctx.select(vr.row, at.c >= 0 ? table.columns[at.c] : undefined, e.ctrlKey || e.metaKey || e.shiftKey);
        });
        tableEl.addEventListener("dblclick", (e: MouseEvent) => {
            const at = locate(e.target);
            if (at && at.c === HEAD && table.rows[at.r].expandable && !(e.target as HTMLElement).closest(".mc-toggle")) {
                ctx.toggleRow(table.rows[at.r]);
            }
        });
        tableEl.addEventListener("contextmenu", (e: MouseEvent) => {
            const at = locate(e.target);
            if (at) {
                ctx.contextMenu(table.rows[at.r].row, at.c >= 0 ? table.columns[at.c] : undefined, e);
            }
        });
    }

    // ------------------------------------------------------------- teclado (grade)

    private bindKeys(
        ctx: HmContext, tableEl: HTMLElement, scroller: HTMLElement, headCells: HTMLElement[], cellEls: HTMLElement[][],
        looks: CellLook[][], titles: string[], headTotal: number, footH: number, rowHeadWidth: number
    ): void {
        const { table } = ctx;
        const live = el("div", "cv-sr-only");
        live.setAttribute("aria-live", "polite");
        this.element.appendChild(live);
        const n = table.rows.length;
        const m = table.columns.length;
        let pos: { r: number; c: number } | undefined;
        let shown: HTMLElement | undefined;
        const elementAt = (r: number, c: number): HTMLElement | undefined => (r === HEAD ? headCells[c + 1] : cellEls[r]?.[c + 1]);
        const toKeys = (r: number, c: number): Active => ({
            row: r === HEAD ? HEAD_KEY : table.rows[r].row.key,
            column: c === HEAD ? LABEL_COLUMN : table.columns[c].key
        });
        const fromKeys = (a: Active | undefined): { r: number; c: number } | undefined => {
            if (!a) {
                return undefined;
            }
            const r = a.row === HEAD_KEY ? HEAD : table.rows.findIndex(vr => vr.row.key === a.row);
            const c = a.column === LABEL_COLUMN ? HEAD : table.columns.findIndex(col => col.key === a.column);
            return r === -1 && a.row !== HEAD_KEY ? undefined : { r, c: c === -1 && a.column !== LABEL_COLUMN ? HEAD : c };
        };
        const ensureVisible = (target: HTMLElement, r: number, c: number): void => {
            const sr = scroller.getBoundingClientRect();
            const cr = target.getBoundingClientRect();
            if (r !== HEAD) {
                const top = sr.top + headTotal;
                const bottom = sr.bottom - footH - (scroller.offsetHeight - scroller.clientHeight);
                if (cr.top < top) {
                    scroller.scrollTop -= top - cr.top;
                } else if (cr.bottom > bottom) {
                    scroller.scrollTop += cr.bottom - bottom;
                }
            }
            if (c !== HEAD) {
                const left = sr.left + rowHeadWidth;
                const right = sr.right - (scroller.offsetWidth - scroller.clientWidth);
                if (cr.left < left) {
                    scroller.scrollLeft -= left - cr.left;
                } else if (cr.right > right) {
                    scroller.scrollLeft += cr.right - right;
                }
            }
        };
        const paint = (next: { r: number; c: number } | undefined, announce: boolean): void => {
            shown?.classList.remove("mc-kbd");
            shown = undefined;
            pos = next;
            if (!next) {
                tableEl.removeAttribute("aria-activedescendant");
                this.tooltip.hide();
                return;
            }
            this.active = toKeys(next.r, next.c);
            const target = elementAt(next.r, next.c);
            if (!target) {
                return;
            }
            if (!target.id) {
                target.id = `${this.uid}-h-${next.c}`;
            }
            target.classList.add("mc-kbd");
            shown = target;
            tableEl.setAttribute("aria-activedescendant", target.id);
            ensureVisible(target, next.r, next.c);
            if (!announce) {
                return;
            }
            if (next.r === HEAD) {
                this.tooltip.hide();
                live.textContent = next.c === HEAD ? ctx.data.rowName : titles[next.c];
                return;
            }
            const vr = table.rows[next.r];
            const column = next.c >= 0 ? table.columns[next.c] : undefined;
            const rect = target.getBoundingClientRect();
            const at = { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 } as MouseEvent;
            this.tooltip.show(at, { items: ctx.tooltip(vr.row, column), ids: ctx.ids(vr.row, column) });
            const lk = column ? looks[next.r][next.c] : undefined;
            live.textContent = column
                ? `${vr.row.label}, ${titles[next.c] || ctx.cfg.totals.columnLabel}: ${lk?.aria || lk?.text || ""}`
                : vr.row.label + (vr.expandable ? " · " + this.strings(vr.expanded ? "State_Open" : "State_Closed") : "");
        };
        tableEl.addEventListener("focus", () => {
            const restored = fromKeys(this.active);
            paint(restored || { r: n > 0 ? 0 : HEAD, c: HEAD }, true);
        });
        tableEl.addEventListener("blur", () => {
            shown?.classList.remove("mc-kbd");
            shown = undefined;
            this.tooltip.hide();
        });
        tableEl.addEventListener("keydown", (e: KeyboardEvent) => {
            if (!pos) {
                return;
            }
            let { r, c } = pos;
            const ctrl = e.ctrlKey || e.metaKey;
            switch (e.key) {
                case "ArrowRight":
                    c = Math.min(m - 1, c + 1);
                    break;
                case "ArrowLeft":
                    c = Math.max(HEAD, c - 1);
                    break;
                case "ArrowDown":
                    r = Math.min(n - 1, r + 1);
                    break;
                case "ArrowUp":
                    r = Math.max(HEAD, r - 1);
                    break;
                case "PageDown":
                    r = Math.min(n - 1, r + 10);
                    break;
                case "PageUp":
                    r = Math.max(HEAD, r - 10);
                    break;
                case "Home":
                    c = HEAD;
                    if (ctrl) {
                        r = n > 0 ? 0 : HEAD;
                    }
                    break;
                case "End":
                    c = m - 1;
                    if (ctrl) {
                        r = n - 1;
                    }
                    break;
                case "Enter":
                case " ": {
                    e.preventDefault();
                    if (r === HEAD) {
                        if (ctx.cfg.columns.sortable) {
                            ctx.setSort(c === HEAD ? LABEL_COLUMN : table.columns[c].key);
                        }
                        return;
                    }
                    const vr = table.rows[r];
                    if (e.key === " " && c === HEAD && vr.expandable) {
                        ctx.toggleRow(vr);
                        return;
                    }
                    ctx.select(vr.row, c >= 0 ? table.columns[c] : undefined, ctrl || e.shiftKey);
                    return;
                }
                case "Escape":
                    e.preventDefault();
                    paint(undefined, false);
                    this.active = undefined;
                    tableEl.blur();
                    return;
                default:
                    return;
            }
            e.preventDefault();
            paint({ r, c }, true);
        });
    }
}
