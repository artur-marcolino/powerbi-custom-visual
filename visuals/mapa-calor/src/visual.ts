"use strict";

import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService, formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import "./../style/visual.less";

import { contrastColors, readableText, themeColor } from "../../common/src/colors";
import { labelOf } from "../../common/src/format";
import { Strings, createStrings } from "../../common/src/i18n";
import { NumberText, numberText } from "../../common/src/numbers";
import { PADRAO, PresetColors, ensureContrast, presetColors, tint } from "../../common/src/presets";
import { SelectionHelper } from "../../common/src/selection";
import { TooltipHelper } from "../../common/src/tooltip";
import { Polarity, arrowOf, directionOf, directionWord, toneOf } from "../../common/src/variation";
import {
    DrillStep, FieldMode, FieldName, FieldRole, activeIndexes, levelFields, parseFields, planDrill, roleFields, sameFields, shownField, stepLanded
} from "./fields";
import { HeatColors, heatColor, mixOklab } from "./heat";
import { CellLook, CellStyle, FieldSwitcher, HmConfig, HmContext, HmRenderer } from "./render";
import {
    POLARITY_ITEMS, STYLE_ITEMS, VisualFormattingSettingsModel, applyPreset, enumValue
} from "./settings";
import {
    Domain, HmData, HmTable, LABEL_COLUMN, MAX_MEMBERS, MAX_ROWS, MultiMode, RowNode, Scope, SortDir, TableColumn,
    buildTable, cellValue, domainFor, readMatrix, scalePosition, toNumber
} from "./viewModel";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import IVisualEventService = powerbi.extensibility.IVisualEventService;
import ISelectionId = powerbi.visuals.ISelectionId;
import DataView = powerbi.DataView;
import DataViewMetadataColumn = powerbi.DataViewMetadataColumn;
import VisualTooltipDataItem = powerbi.extensibility.VisualTooltipDataItem;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, isFinite(v) ? v : lo));

/** Nomes que indicam uma variação (Resumo no automático vira seta e cor). */
const VARIATION_NAME = /(^|[^a-z])(var|vs|yoy|mom|delta|dif)([^a-z]|$)|varia|cresc|Δ/i;

export class Visual implements IVisual {
    private host: IVisualHost;
    private events: IVisualEventService;
    private strings: Strings;
    private formattingSettings: VisualFormattingSettingsModel;
    private formattingSettingsService: FormattingSettingsService;
    private renderer: HmRenderer;
    private selection: SelectionHelper;
    private preset: PresetColors = PADRAO;
    private locale = "pt-BR";
    private dataView: DataView | undefined;
    private data: HmData | undefined;
    private viewport = { width: 0, height: 0 };

    // Estado da tela (não salvo no relatório): métrica, ordenação e grupos abertos ou fechados.
    private metric = 0;
    private sort: { column: string; dir: SortDir } | undefined;
    private expanded = new Map<string, boolean>();
    private openLevel = NaN;

    // Vários campos em Linhas/Colunas, um por vez: campos de cada papel (aprendidos com o drill desligado, que
    // traz todos), campo pedido pelos botões e controle dos pedidos ao Power BI (um passo por atualização).
    private fields: Record<FieldRole, FieldName[]> = { rows: [], columns: [] };
    private fieldTarget: Partial<Record<FieldRole, number>> = {};
    private canDrillAsked: boolean | undefined;
    private drillAskedAt: string | undefined;
    private relearn = false;
    private relearnTries = 0;
    private lastStep: { role: FieldRole; step: DrillStep; before: number[] } | undefined;
    private steps = 0;

    private parentOf = new Map<RowNode, RowNode>();
    private rowIds = new Map<RowNode, ISelectionId>();
    private cellIds = new Map<string, ISelectionId>();

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.events = options.host.eventService;
        this.strings = createStrings(this.host);
        this.formattingSettingsService = new FormattingSettingsService(this.host.createLocalizationManager());
        this.formattingSettings = new VisualFormattingSettingsModel();
        this.renderer = new HmRenderer(options.element, new TooltipHelper(this.host.tooltipService), this.strings);
        this.selection = new SelectionHelper(this.host, () => this.draw());
        this.selection.bindBackground(this.renderer.element,
            target => !!(target as HTMLElement).closest?.(".mc-td, .mc-tr:not(.mc-gt) > .mc-rh, thead th, .cv-seg, .cv-select"));
    }

    public update(options: VisualUpdateOptions): void {
        this.events?.renderingStarted(options);
        try {
            this.viewport = { width: options.viewport.width, height: options.viewport.height };
            const dataView = options.dataViews?.[0];
            const dataChanged = (options.type & powerbi.VisualUpdateType.Data) !== 0 || dataView !== this.dataView || !this.data;
            if (dataChanged) {
                this.dataView = dataView;
                this.formattingSettings = this.formattingSettingsService.populateFormattingSettingsModel(VisualFormattingSettingsModel, dataView);
                this.preset = this.resolvePreset();
                applyPreset(this.formattingSettings, dataView?.metadata?.objects, this.preset);
                this.locale = this.host.locale || "pt-BR";
                const openLevel = Math.round(clamp(this.formattingSettings.rowsCard.openLevel.value, 0, 10));
                if (openLevel !== this.openLevel) {
                    this.openLevel = openLevel;
                    this.expanded.clear();
                }
                this.syncFields(dataView);
                const locale = this.locale;
                const blank = this.strings("Blank");
                const result = readMatrix(dataView?.matrix, (value, source) => labelOf(value, this.formatOf(source), locale, blank));
                this.data = result.data;
                this.indexRows();
                if (!this.data) {
                    const names: Record<string, string> = { rows: this.strings("Role_Rows"), values: this.strings("Role_Values") };
                    this.renderer.renderEmpty(this.strings("Visual_Name"), result.missing.map(m => names[m] || m));
                    this.events?.renderingFinished(options);
                    return;
                }
            }
            this.draw();
            this.events?.renderingFinished(options);
        } catch (e) {
            this.events?.renderingFailed(options, e instanceof Error ? e.message : String(e));
        }
    }

    // ------------------------------------------------------------- vários campos (um por vez)

    private fieldMode(role: FieldRole): FieldMode {
        const card = role === "rows" ? this.formattingSettings.rowsCard : this.formattingSettings.columnsCard;
        return enumValue(card.fields) === "switch" ? "switch" : "nested";
    }

    /** O papel alterna campos: "Um por vez" e mais de um campo. */
    private switching(role: FieldRole): boolean {
        return this.fieldMode(role) === "switch" && this.fields[role].length > 1;
    }

    /** Drill ligado agora (o Power BI manda só os campos pedidos). */
    private drillOn(): boolean {
        return this.dataView?.metadata?.dataRoles?.isDrillDisabled === false;
    }

    /**
     * Acerta o drill com o que o painel pede. Aninhados (padrão): drill desligado, a consulta traz todos os
     * campos, como sempre (é também a migração dos relatórios feitos antes do drill). Um por vez: drill ligado,
     * e cada botão anda até o campo escolhido com "subir" e "ir para o próximo nível", um passo por atualização.
     */
    private syncFields(dataView: DataView | undefined): void {
        const host = this.host;
        const meta = dataView?.metadata;
        const disabled = meta?.dataRoles?.isDrillDisabled;
        const active: Record<FieldRole, FieldName[]> = {
            rows: levelFields(dataView?.matrix?.rows?.levels),
            columns: levelFields(dataView?.matrix?.columns?.levels)
        };
        const saved = meta?.objects?.["fieldOptions"];
        const roles: FieldRole[] = ["rows", "columns"];
        if (disabled !== false) {
            // Drill desligado: a consulta traz todos os campos de cada papel.
            roles.forEach(role => {
                if (!sameFields(this.fields[role], active[role])) {
                    this.fields[role] = active[role];
                }
            });
            this.relearn = false;
            // Guarda os campos no relatório para abrir já com os botões (com o drill ligado só vem o campo atual).
            if (roles.some(role => this.switching(role))) {
                const rows = JSON.stringify(this.fields.rows);
                const columns = JSON.stringify(this.fields.columns);
                if (saved?.["rows"] !== rows || saved?.["columns"] !== columns) {
                    host.persistProperties({ merge: [{ objectName: "fieldOptions", selector: null, properties: { rows, columns } }] });
                }
            }
        } else {
            roles.forEach(role => {
                // Metadados com mais campos que a consulta: é a lista completa (vale mais que a salva).
                const meta = roleFields(dataView?.metadata?.columns, role);
                if (meta.length > active[role].length && !sameFields(meta, this.fields[role])) {
                    this.fields[role] = meta;
                } else if (!this.fields[role].length) {
                    const list = parseFields(saved?.[role]);
                    this.fields[role] = list.length ? list : active[role];
                }
            });
        }

        const want = !this.relearn && roles.some(role => this.switching(role));
        if (disabled === undefined || typeof host.setCanDrill !== "function") {
            return;
        }
        if (!disabled !== want) {
            if (this.canDrillAsked !== want) {
                this.canDrillAsked = want;
                host.setCanDrill(want);
            }
            return;
        }
        this.canDrillAsked = undefined;
        if (disabled) {
            return;
        }

        // Drill ligado: um passo por vez. Se o último pedido não mudou nada, desiste (sem laço).
        const signature = JSON.stringify(roles.map(role => active[role].map(f => f.q)));
        if (this.drillAskedAt === signature) {
            this.drillAskedAt = undefined;
            this.lastStep = undefined;
            this.fieldTarget = {};
            return;
        }
        this.drillAskedAt = undefined;
        // O passo anterior não levou ao campo esperado, ou passos demais: a lista de campos está velha.
        const last = this.lastStep;
        this.lastStep = undefined;
        const lost = !!last && !stepLanded(last.step, last.before, activeIndexes(this.fields[last.role], active[last.role]));
        const tooMany = this.steps > 3 * (this.fields.rows.length + this.fields.columns.length) + 4;
        const ops = meta?.dataRoles?.drillableRoles || {};
        for (const role of roles) {
            const plan = planDrill({
                mode: this.switching(role) ? "switch" : "nested",
                all: this.fields[role],
                active: active[role],
                ops: (ops[role] || []).map(Number),
                target: this.fieldTarget[role]
            });
            if (plan.stale || ((lost || tooMany) && plan.step)) {
                // Campo novo ou trocado: desliga o drill um instante para reaprender a lista (no máximo 2 vezes seguidas).
                if (this.relearnTries < 2) {
                    this.relearnTries++;
                    this.relearn = true;
                    this.canDrillAsked = false;
                    host.setCanDrill(false);
                    return;
                }
                continue;
            }
            if (plan.step) {
                this.drillAskedAt = signature;
                this.lastStep = { role, step: plan.step, before: activeIndexes(this.fields[role], active[role]) || [] };
                this.steps++;
                host.drill({ roleName: role, drillType: plan.step } as powerbi.DrillArgs);
                return;
            }
            if (plan.done) {
                delete this.fieldTarget[role];
            }
        }
        this.relearnTries = 0;
        this.steps = 0;
    }

    /** Botões para alternar os campos de cada papel em "Um por vez". */
    private fieldSwitchers(): FieldSwitcher[] {
        if (!this.drillOn()) {
            return [];
        }
        const active: Record<FieldRole, FieldName[]> = {
            rows: levelFields(this.dataView?.matrix?.rows?.levels),
            columns: levelFields(this.dataView?.matrix?.columns?.levels)
        };
        const roles: FieldRole[] = ["rows", "columns"];
        return roles.filter(role => this.switching(role)).map(role => ({
            label: this.strings(role === "rows" ? "Switch_Rows" : "Switch_Columns"),
            options: this.fields[role].map(f => f.n),
            active: shownField({ mode: "switch", all: this.fields[role], active: active[role], ops: [], target: this.fieldTarget[role] }),
            onChange: (k: number) => {
                this.fieldTarget[role] = k;
                this.drillAskedAt = undefined;
                this.relearnTries = 0;
                this.steps = 0;
                // A ordenação era de uma coluna que pode não existir no outro campo.
                if (role === "columns") {
                    this.sort = undefined;
                }
                this.syncFields(this.dataView);
                this.draw();
            }
        }));
    }

    /** Formato do campo: o do nível da matriz ou, se faltar, o da coluna nos metadados (ex.: data abreviada). */
    private formatOf(source: DataViewMetadataColumn | undefined): string | undefined {
        if (!source) {
            return undefined;
        }
        if (source.format) {
            return source.format;
        }
        return this.dataView?.metadata?.columns?.find(c => c.queryName === source.queryName && !!c.format)?.format;
    }

    private resolvePreset(): PresetColors {
        const name = enumValue(this.formattingSettings.generalCard.preset);
        if (name !== "tema") {
            return presetColors(name);
        }
        const palette = this.host.colorPalette;
        const series = PADRAO.series.map((fallback, i) => themeColor(palette, "mc:" + i, fallback));
        return { ...PADRAO, mark: series[0], accent: series[0], heatHigh: series[0], heatLow: tint(series[0], 0.93), heatNegative: series[1], series };
    }

    private indexRows(): void {
        this.parentOf.clear();
        this.rowIds.clear();
        this.cellIds.clear();
        const visit = (list: RowNode[], parent: RowNode | undefined): void => {
            for (const row of list) {
                if (parent) {
                    this.parentOf.set(row, parent);
                }
                visit(row.children, row);
            }
        };
        visit(this.data?.rows || [], undefined);
    }

    // ------------------------------------------------------------- seleção

    private rowId(row: RowNode): ISelectionId {
        let id = this.rowIds.get(row);
        if (!id) {
            const levels = this.dataView?.matrix?.rows?.levels || [];
            const builder = this.host.createSelectionIdBuilder();
            for (const parent of row.parents) {
                builder.withMatrixNode(parent, levels);
            }
            id = builder.withMatrixNode(row.node, levels).createSelectionId() as ISelectionId;
            this.rowIds.set(row, id);
        }
        return id;
    }

    private cellId(row: RowNode, column: TableColumn): ISelectionId {
        const member = this.data?.members[column.member];
        if (!member) {
            return this.rowId(row);
        }
        const key = row.key + "\u001e" + member.key;
        let id = this.cellIds.get(key);
        if (!id) {
            const matrix = this.dataView?.matrix;
            const rowLevels = matrix?.rows?.levels || [];
            const columnLevels = matrix?.columns?.levels || [];
            const builder = this.host.createSelectionIdBuilder();
            for (const parent of row.parents) {
                builder.withMatrixNode(parent, rowLevels);
            }
            builder.withMatrixNode(row.node, rowLevels);
            for (const parent of member.parents) {
                builder.withMatrixNode(parent, columnLevels);
            }
            id = builder.withMatrixNode(member.node, columnLevels).createSelectionId() as ISelectionId;
            this.cellIds.set(key, id);
        }
        return id;
    }

    private idOf(row: RowNode, column: TableColumn | undefined): ISelectionId {
        return column && column.kind === "value" && column.member >= 0 ? this.cellId(row, column) : this.rowId(row);
    }

    /** A linha (ou um grupo acima dela) está selecionada. */
    private rowOn(row: RowNode): boolean {
        for (let r: RowNode | undefined = row; r; r = this.parentOf.get(r)) {
            if (this.selection.isSelected(this.rowId(r))) {
                return true;
            }
        }
        return false;
    }

    // ------------------------------------------------------------- desenho

    private draw(): void {
        const data = this.data;
        if (!data) {
            return;
        }
        const s = this.formattingSettings;
        const table = buildTable(data, {
            multi: enumValue(s.metricCard.multi) as MultiMode,
            metric: this.metric,
            showTotal: s.grandTotalsCard.showColumn.value,
            expanded: this.expanded,
            openLevel: this.openLevel,
            sort: this.sort
        });
        this.metric = table.metric;
        const notes: string[] = [];
        if (data.truncated.rows) {
            notes.push(this.strings("Note_TruncatedRows", MAX_ROWS));
        }
        if (data.truncated.members) {
            notes.push(this.strings("Note_TruncatedMembers", MAX_MEMBERS));
        }
        this.renderer.render(this.context(data, table), this.viewport.width, this.viewport.height, notes);
    }

    /** Opção por medida (card "Por medida"): no campo da matriz ou na coluna dos metadados. */
    private fieldOption(source: DataViewMetadataColumn, property: string): powerbi.DataViewPropertyValue | undefined {
        const own = source.objects?.["measureItem"]?.[property];
        if (own !== undefined) {
            return own;
        }
        const meta = this.dataView?.metadata?.columns?.find(c => c.queryName === source.queryName);
        return meta?.objects?.["measureItem"]?.[property];
    }

    private fieldText(source: DataViewMetadataColumn, property: string, fallback: string): string {
        const v = this.fieldOption(source, property);
        return typeof v === "string" && v !== "" ? v : fallback;
    }

    private fieldColor(source: DataViewMetadataColumn): string | undefined {
        const fill = this.fieldOption(source, "color") as powerbi.Fill | undefined;
        return fill?.solid?.color || undefined;
    }

    private sourceOf(data: HmData, column: TableColumn): DataViewMetadataColumn {
        return column.kind === "summary" ? data.summaries[column.measure] : data.measures[column.measure];
    }

    /** Estilo automático do Resumo: variação quando o nome diz (var, vs, YoY, Δ…) ou há negativos. */
    private summaryLooksLikeVariation(data: HmData, index: number): boolean {
        const source = data.summaries[index];
        if (VARIATION_NAME.test(source.displayName || "")) {
            return true;
        }
        let negative = false;
        const visit = (list: RowNode[]): void => {
            for (const row of list) {
                const v = toNumber(row.summary[index]);
                negative = negative || (v !== null && v < 0);
                visit(row.children);
            }
        };
        visit(data.rows);
        return negative;
    }

    private context(data: HmData, table: HmTable): HmContext {
        const s = this.formattingSettings;
        const cfg = this.config();
        const locale = this.locale;
        const units = enumValue(s.cellsCard.units);
        const decimals = Math.round(s.cellsCard.decimals.value);
        const emptyText = s.cellsCard.emptyText.value ?? "";
        const ink = cfg.text;
        const surface = cfg.card.background;
        const domain = domainFor(data, table, enumValue(s.cellsCard.scope) as Scope);
        const diverging = s.cellsCard.diverging.value;
        const low = s.cellsCard.lowColor.value.value;
        const negative = s.cellsCard.negativeColor.value.value;
        const totalStyle = enumValue(s.grandTotalsCard.columnStyle) as CellStyle;
        const good = ensureContrast(s.cellsCard.goodColor.value.value, surface);
        const bad = ensureContrast(s.cellsCard.badColor.value.value, surface);

        // ---- estilo e cores de cada coluna
        const styleCache = new Map<string, CellStyle>();
        const styleOf = (column: TableColumn): CellStyle => {
            let style = styleCache.get(column.key);
            if (!style) {
                if (column.kind === "total") {
                    style = totalStyle;
                } else {
                    const chosen = this.fieldText(this.sourceOf(data, column), "style", "auto");
                    style = chosen !== "auto" ? chosen as CellStyle
                        : column.kind === "value" ? "heat"
                            : this.summaryLooksLikeVariation(data, column.measure) ? "delta" : "text";
                }
                styleCache.set(column.key, style);
            }
            return style;
        };
        const colorOf = (column: TableColumn): string =>
            this.fieldColor(this.sourceOf(data, column)) || s.cellsCard.highColor.value.value;
        // Cor própria da medida: a ponta clara é um tom dela (misturar com o azul-claro padrão daria cinza).
        // Escala divergente: o zero é um cinza claro neutro, sem matiz.
        const neutral = mixOklab(surface, cfg.muted, 0.07);
        const heatColors = (column: TableColumn, div: boolean): HeatColors => {
            const own = this.fieldColor(this.sourceOf(data, column));
            return { low: div ? neutral : own ? mixOklab(surface, own, 0.1) : low, high: colorOf(column), negative };
        };
        const barColor = (column: TableColumn): string =>
            mixOklab(surface, column.kind === "total" ? s.grandTotalsCard.barColor.value.value : colorOf(column), 0.38);

        // ---- números: a mesma unidade na coluna inteira (nos períodos, a mesma da medida em todos eles)
        const formatCache = new Map<string, NumberText>();
        const formatOf = (column: TableColumn, grand: boolean): NumberText => {
            const key = (grand ? "g|" : "") + (column.kind === "value" ? "v" + column.measure : column.key);
            let f = formatCache.get(key);
            if (!f) {
                let basis: number | undefined;
                if (!grand) {
                    basis = 0;
                    const peers = column.kind === "value" ? table.columns.filter(c => c.kind === "value" && c.measure === column.measure) : [column];
                    for (const vr of table.rows) {
                        for (const c of peers) {
                            basis = Math.max(basis, Math.abs(toNumber(cellValue(vr.row, c)) ?? 0));
                        }
                    }
                }
                f = numberText(this.sourceOf(data, column).format, units, decimals, locale, basis, emptyText);
                formatCache.set(key, f);
            }
            return f;
        };
        const exactCache = new Map<DataViewMetadataColumn, NumberText>();
        const exact = (source: DataViewMetadataColumn): NumberText => {
            let f = exactCache.get(source);
            if (!f) {
                f = numberText(source.format, "none", -1, locale, undefined, "—");
                exactCache.set(source, f);
            }
            return f;
        };
        const polarityOf = (column: TableColumn): Polarity => {
            const v = this.fieldText(this.sourceOf(data, column), "polarity", "higher");
            return v === "lower" || v === "neutral" ? v : "higher";
        };

        const look = (row: RowNode, column: TableColumn): CellLook => {
            const style = styleOf(column);
            const raw = cellValue(row, column);
            const n = toNumber(raw);
            const fmt = formatOf(column, row.isGrandTotal);
            if (n === null) {
                const isText = typeof raw === "string" && raw !== "";
                return { text: isText ? String(raw) : emptyText, color: isText ? ink : cfg.muted, bold: row.isGrandTotal };
            }
            if (style === "delta") {
                const direction = directionOf(n);
                const tone = toneOf(direction, polarityOf(column));
                const magnitude = fmt(Math.abs(n));
                const text = (direction > 0 ? "+" : direction < 0 ? "−" : "") + magnitude;
                return {
                    text,
                    arrow: direction !== 0 ? arrowOf(direction) : undefined,
                    color: tone === "good" ? good : tone === "bad" ? bad : cfg.muted,
                    bold: row.isGrandTotal,
                    aria: `${directionWord(direction)} ${magnitude}`
                };
            }
            if (row.isGrandTotal || style === "text") {
                return { text: fmt(n), color: ink, bold: row.isGrandTotal };
            }
            const d: Domain | undefined = domain(row, column);
            if (!d) {
                return { text: fmt(n), color: ink };
            }
            if (style === "bar") {
                const lo = Math.min(0, d.min);
                const hi = Math.max(0, d.max);
                const span = hi - lo || 1;
                const zero = -lo / span;
                const at = (n - lo) / span;
                return { text: fmt(n), color: ink, bar: { from: Math.min(zero, at), to: Math.max(zero, at), color: barColor(column) } };
            }
            const div = diverging && d.min < 0 && d.max > 0;
            const background = heatColor(heatColors(column, div), scalePosition(n, d, div), div);
            return { text: fmt(n), color: readableText(background, ink), background };
        };

        // ---- legenda: só quando todas as colunas de calor usam as mesmas cores
        let legend: HmContext["legend"];
        if (cfg.legend.show) {
            const heat = table.columns.filter(c => styleOf(c) === "heat");
            const highs = new Set(heat.map(colorOf));
            if (heat.length && highs.size === 1) {
                let hasNegative = false;
                if (diverging) {
                    for (const vr of table.rows) {
                        for (const c of heat) {
                            const v = toNumber(cellValue(vr.row, c));
                            hasNegative = hasNegative || (v !== null && v < 0);
                        }
                    }
                }
                const colors = heatColors(heat[0], hasNegative);
                legend = { low: colors.low, high: colors.high, negative: hasNegative ? negative : undefined };
            }
        }

        const totalLabel = cfg.totals.columnLabel || this.strings("Total");
        return {
            data,
            table,
            cfg,
            sort: this.sort,
            switchers: this.fieldSwitchers(),
            styleOf,
            look,
            legend,
            hasSelection: this.selection.hasSelection,
            rowOn: row => this.rowOn(row),
            cellOn: (row, column) => column.kind === "value" && column.member >= 0 && this.selection.isSelected(this.cellId(row, column)),
            tooltip: (row, column) => this.tooltip(data, row, column, exact, totalLabel),
            ids: (row, column) => [this.idOf(row, column)],
            select: (row, column, multi) => this.selection.select(this.idOf(row, column), multi),
            contextMenu: (row, column, e) => this.selection.contextMenu(row ? this.idOf(row, column) : undefined, e),
            toggleRow: vr => {
                this.expanded.set(vr.row.key, !vr.expanded);
                this.draw();
            },
            setSort: column => {
                // Clique: maior primeiro → menor primeiro → ordem do modelo (nos rótulos: A–Z → Z–A → modelo).
                const first: SortDir = column === LABEL_COLUMN ? "asc" : "desc";
                const second: SortDir = first === "asc" ? "desc" : "asc";
                const current = this.sort?.column === column ? this.sort.dir : undefined;
                this.sort = current === undefined ? { column, dir: first } : current === first ? { column, dir: second } : undefined;
                this.draw();
            },
            setMetric: metric => {
                // A ordenação acompanha a troca de métrica (mesmo período, outra medida).
                if (this.sort) {
                    this.sort = { ...this.sort, column: this.sort.column.replace(/^([vt]):\d+/, `$1:${metric}`) };
                }
                this.metric = metric;
                this.draw();
            }
        };
    }

    private tooltip(
        data: HmData, row: RowNode, column: TableColumn | undefined,
        exact: (source: DataViewMetadataColumn) => NumberText, totalLabel: string
    ): VisualTooltipDataItem[] {
        const items: VisualTooltipDataItem[] = [];
        const member = column && column.kind === "value" && column.member >= 0 ? data.members[column.member] : undefined;
        if (member) {
            data.measures.forEach((source, m) => items.push({ displayName: source.displayName, value: exact(source)(row.values[m]?.[member.index]) }));
            data.tooltips.forEach((source, k) => items.push({ displayName: source.displayName, value: exact(source)(row.tips[k]?.[member.index]) }));
        } else {
            const suffix = data.hasColumns ? ` (${totalLabel})` : "";
            data.measures.forEach((source, m) => items.push({ displayName: source.displayName + suffix, value: exact(source)(row.totals[m]) }));
            data.summaries.forEach((source, k) => items.push({ displayName: source.displayName, value: exact(source)(row.summary[k]) }));
            data.tooltips.forEach((source, k) => items.push({ displayName: source.displayName + suffix, value: exact(source)(row.tipTotals[k]) }));
        }
        if (items.length) {
            items[0].header = row.path.join(" › ") + (member ? " · " + member.path.join(" ") : "");
        }
        return items;
    }

    private config(): HmConfig {
        const s = this.formattingSettings;
        const g = s.generalCard;
        const style = enumValue(s.metricCard.style);
        return {
            font: g.fontFamily.value,
            text: g.textColor.value.value,
            muted: g.mutedColor.value.value,
            grid: this.preset.grid,
            card: {
                background: g.background.value.value,
                padding: clamp(g.padding.value, 0, 80),
                radius: clamp(g.radius.value, 0, 60),
                borderWidth: clamp(g.borderWidth.value, 0, 10),
                borderColor: g.borderColor.value.value,
                shadow: g.shadow.value
            },
            header: {
                text: s.headerCard.text.value || "",
                fontSize: clamp(s.headerCard.fontSize.value, 6, 40),
                bold: s.headerCard.bold.value,
                uppercase: s.headerCard.uppercase.value,
                color: s.headerCard.color.value.value
            },
            metric: {
                style: style === "buttons" || style === "dropdown" ? style : "auto",
                label: s.metricCard.label.value || "",
                fontSize: clamp(s.metricCard.fontSize.value, 6, 30),
                background: s.metricCard.background.value.value,
                activeBackground: s.metricCard.activeBackground.value.value,
                activeColor: s.metricCard.activeColor.value.value
            },
            cells: {
                showValues: s.cellsCard.showValues.value,
                fontSize: clamp(s.cellsCard.fontSize.value, 6, 30),
                gap: clamp(s.cellsCard.gap.value, 0, 12),
                radius: clamp(s.cellsCard.radius.value, 0, 20)
            },
            totals: {
                columnLabel: s.grandTotalsCard.columnLabel.value || this.strings("Total"),
                showRow: s.grandTotalsCard.showRow.value,
                rowLabel: s.grandTotalsCard.rowLabel.value || this.strings("Total"),
                rowTop: enumValue(s.grandTotalsCard.rowPosition) === "top",
                background: s.grandTotalsCard.background.value.value
            },
            rows: {
                fontSize: clamp(s.rowsCard.fontSize.value, 6, 30),
                color: s.rowsCard.color.value.value,
                width: clamp(s.rowsCard.width.value, 0, 1000),
                height: clamp(s.rowsCard.height.value, 16, 120),
                indent: clamp(s.rowsCard.indent.value, 0, 60),
                boldParents: s.rowsCard.boldParents.value,
                hover: s.rowsCard.hoverColor.value.value
            },
            columns: {
                fontSize: clamp(s.columnsCard.fontSize.value, 6, 30),
                color: s.columnsCard.color.value.value,
                uppercase: s.columnsCard.uppercase.value,
                groups: s.columnsCard.groups.value,
                minWidth: clamp(s.columnsCard.minWidth.value, 16, 400),
                fit: s.columnsCard.fit.value,
                sortable: s.columnsCard.sortable.value
            },
            legend: {
                show: s.legendCard.show.value,
                top: enumValue(s.legendCard.position) !== "bottom",
                lowText: s.legendCard.lowText.value || "",
                highText: s.legendCard.highText.value || "",
                fontSize: clamp(s.legendCard.fontSize.value, 6, 30),
                color: s.legendCard.color.value.value
            },
            hc: contrastColors(this.host.colorPalette)
        };
    }

    // ------------------------------------------------------------- painel de formatação

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        const s = this.formattingSettings;
        const data = this.data;
        const measures = data?.measures.length ?? 0;
        const hasColumns = !!data?.hasColumns;
        s.metricCard.multi.visible = measures > 1 && hasColumns;
        const switching = measures > 1 && hasColumns && enumValue(s.metricCard.multi) !== "side";
        // O estilo e as cores do seletor valem também para os botões de Linhas/Colunas (um por vez).
        const fieldSwitch = this.switching("rows") || this.switching("columns");
        s.metricCard.style.visible = s.metricCard.label.visible = s.metricCard.fontSize.visible =
            s.metricCard.background.visible = s.metricCard.activeBackground.visible = s.metricCard.activeColor.visible = switching || fieldSwitch;
        s.metricCard.visible = !data || (measures > 1 && hasColumns) || fieldSwitch;
        s.rowsCard.fields.visible = !data || this.fields.rows.length > 1;
        s.columnsCard.fields.visible = !data || this.fields.columns.length > 1;
        s.cellsCard.negativeColor.visible = s.cellsCard.diverging.value;
        // Sem Colunas não há coluna de total (o total de cada medida é a própria célula).
        const totalColumn = (!data || hasColumns) && s.grandTotalsCard.showColumn.value;
        s.grandTotalsCard.showColumn.visible = !data || hasColumns;
        s.grandTotalsCard.columnLabel.visible = s.grandTotalsCard.columnStyle.visible = totalColumn;
        s.grandTotalsCard.barColor.visible = totalColumn && enumValue(s.grandTotalsCard.columnStyle) === "bar";
        s.grandTotalsCard.rowLabel.visible = s.grandTotalsCard.rowPosition.visible = s.grandTotalsCard.background.visible = s.grandTotalsCard.showRow.value;
        s.rowsCard.openLevel.visible = s.rowsCard.indent.visible = s.rowsCard.boldParents.visible = !data || data.rowLevels > 1;
        s.columnsCard.groups.visible = !data || data.columnLevels > 1 || (measures > 1 && enumValue(s.metricCard.multi) === "side");
        s.legendCard.position.visible = s.legendCard.lowText.visible = s.legendCard.highText.visible =
            s.legendCard.fontSize.visible = s.legendCard.color.visible = s.legendCard.show.value;

        const cards = s.cards.slice();
        const fields = data ? this.measureCard(data) : undefined;
        if (fields) {
            const at = cards.indexOf(s.cellsCard) + 1;
            s.cards = [...cards.slice(0, at), fields, ...cards.slice(at)];
        }
        const model = this.formattingSettingsService.buildFormattingModel(s);
        s.cards = cards;
        return model;
    }

    /** Um grupo por medida (Valores e Resumo): estilo, melhor quando e cor. */
    private measureCard(data: HmData): formattingSettings.CompositeCard | undefined {
        const pick = (items: powerbi.IEnumMember[], value: string): powerbi.IEnumMember => items.find(i => i.value === value) || items[0];
        const selectorOf = (source: DataViewMetadataColumn): powerbi.data.Selector => ({ metadata: source.queryName || source.displayName });
        const high = this.formattingSettings.cellsCard.highColor.value.value;
        const sources = data.measures.map(source => ({ source, summary: false })).concat(data.summaries.map(source => ({ source, summary: true })));
        if (!sources.length) {
            return undefined;
        }
        const groups = sources.map(({ source, summary }, i) => {
            const style = this.fieldText(source, "style", "auto");
            const slices: formattingSettings.Slice[] = [
                new formattingSettings.ItemDropdown({
                    name: "style", displayName: this.strings("Field_Style"), items: STYLE_ITEMS,
                    value: pick(STYLE_ITEMS, style), selector: selectorOf(source)
                }),
                new formattingSettings.ItemDropdown({
                    name: "polarity", displayName: this.strings("Field_Polarity"), items: POLARITY_ITEMS,
                    value: pick(POLARITY_ITEMS, this.fieldText(source, "polarity", "higher")), selector: selectorOf(source)
                }),
                new formattingSettings.ColorPicker({
                    name: "color", displayName: this.strings("Field_Color"),
                    value: { value: this.fieldColor(source) || high }, selector: selectorOf(source)
                })
            ];
            // "Melhor quando" só importa na variação; a cor, no calor e na barra.
            const effective = style !== "auto" ? style : summary ? "" : "heat";
            slices[1].visible = effective === "delta" || (summary && style === "auto");
            slices[2].visible = effective === "heat" || effective === "bar" || (summary && style === "auto");
            return new formattingSettings.Group({
                name: `measureItem${i}`,
                displayName: source.displayName + (summary ? ` (${this.strings("Role_Summary")})` : ""),
                slices
            });
        });
        const title = this.strings("Card_MeasureItems");
        class MeasureCard extends formattingSettings.CompositeCard {
            name = "measureItem";
            displayName = title;
            groups = groups;
        }
        return new MeasureCard();
    }
}
