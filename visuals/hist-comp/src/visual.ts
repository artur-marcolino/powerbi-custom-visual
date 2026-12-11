"use strict";

import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService, formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import "./../style/visual.less";

import { contrastColors, mix, themeColor } from "../../common/src/colors";
import { labelOf } from "../../common/src/format";
import { Strings, createStrings } from "../../common/src/i18n";
import { fixedText, numberText, percentText } from "../../common/src/numbers";
import { PADRAO, PresetColors, presetColors } from "../../common/src/presets";
import { SelectionHelper } from "../../common/src/selection";
import { TooltipHelper } from "../../common/src/tooltip";
import { Polarity, computeDelta, directionOf, isPercentFormat, toneOf } from "../../common/src/variation";
import { categoryPeriod, findCategory } from "./marks";
import { HcConfig, HcContext, HcRenderer, Milestone, NumText } from "./render";
import { VisualFormattingSettingsModel, applyPreset, enumValue } from "./settings";
import {
    AVERAGE_KEY, ColumnMode, HcData, HcView, LegendMember, LegendMode, MAX_CATEGORIES, MAX_MEMBERS, PickCombine, ResetMode, Series, SortMode, buildView,
    readMatrix, unitOf
} from "./viewModel";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import IVisualEventService = powerbi.extensibility.IVisualEventService;
import ISelectionId = powerbi.visuals.ISelectionId;
import DataView = powerbi.DataView;
import DataViewMetadataColumn = powerbi.DataViewMetadataColumn;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, isFinite(v) ? v : lo));

const labelPosition = (value: string): HcConfig["labels"]["position"] =>
    value === "insideEnd" ? "end" : value === "insideCenter" ? "center" : value === "insideBase" ? "base" : "outside";

function fillOf(objects: powerbi.DataViewObjects | undefined): string | undefined {
    const fill = objects?.["seriesColors"]?.["fill"] as powerbi.Fill | undefined;
    return fill?.solid?.color || undefined;
}

function nameIn(objects: powerbi.DataViewObjects | undefined): string | undefined {
    const name = objects?.["seriesColors"]?.["name"];
    return typeof name === "string" && name.trim() ? name : undefined;
}

export class Visual implements IVisual {
    private host: IVisualHost;
    private events: IVisualEventService;
    private strings: Strings;
    private formattingSettings: VisualFormattingSettingsModel;
    private formattingSettingsService: FormattingSettingsService;
    private renderer: HcRenderer;
    private selection: SelectionHelper;
    private preset: PresetColors = PADRAO;
    private locale = "pt-BR";
    private dataView: DataView | undefined;
    private data: HcData | undefined;
    private view: HcView | undefined;
    private viewport = { width: 0, height: 0 };

    // Estado da tela (não salvo no relatório): séries escondidas pela legenda, métrica e modo.
    private hidden = new Set<string>();
    private metric = 0;
    /** Escolhidas no seletor com várias (null = ainda não mexeu: vale "Escolhidas ao abrir"). */
    private picked: number[] | null = null;
    private cumulative = false;
    private startSetting = "";

    private categoryIds: ISelectionId[] = [];
    private segmentIds = new Map<string, ISelectionId>();

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.events = options.host.eventService;
        this.strings = createStrings(this.host);
        this.formattingSettingsService = new FormattingSettingsService(this.host.createLocalizationManager());
        this.formattingSettings = new VisualFormattingSettingsModel();
        this.renderer = new HcRenderer(options.element, new TooltipHelper(this.host.tooltipService), this.strings);
        this.selection = new SelectionHelper(this.host, () => this.draw());
        this.selection.bindBackground(this.renderer.element,
            target => !!(target as HTMLElement).closest?.(".hc-hit, .hc-leg-item, .cv-seg, .cv-select, .cv-pick"));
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
                const start = enumValue(this.formattingSettings.modeCard.start);
                if (start !== this.startSetting) {
                    this.startSetting = start;
                    this.cumulative = start === "cumulative";
                }
                if (!this.formattingSettings.modeCard.show.value) {
                    this.cumulative = this.startSetting === "cumulative";
                }
                const locale = this.locale;
                const blank = this.strings("Blank");
                const result = readMatrix(dataView?.matrix, (value, source) => labelOf(value, this.formatOf(source), locale, blank),
                    (source, member) => this.customName(source, member));
                this.data = result.data;
                this.buildIds();
                if (!this.data) {
                    const names: Record<string, string> = { axis: this.strings("Role_Axis"), columns: this.strings("Role_Columns") };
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

    /** Nome escolhido no cartão Séries: no item da legenda ou na medida. */
    private customName(source: DataViewMetadataColumn, member?: LegendMember): string | undefined {
        if (member) {
            return nameIn(member.node.objects);
        }
        const meta = this.dataView?.metadata?.columns?.find(c => c.queryName === source.queryName);
        return nameIn(source.objects) || nameIn(meta?.objects);
    }

    private resolvePreset(): PresetColors {
        const name = enumValue(this.formattingSettings.generalCard.preset);
        if (name !== "tema") {
            return presetColors(name);
        }
        const palette = this.host.colorPalette;
        const series = PADRAO.series.map((fallback, i) => themeColor(palette, "hc:" + i, fallback));
        return { ...PADRAO, mark: series[0], spark: series[0], accent: series[0], series };
    }

    private buildIds(): void {
        this.categoryIds = [];
        this.segmentIds.clear();
        const matrix = this.dataView?.matrix;
        if (!this.data || !matrix) {
            return;
        }
        const rowLevels = matrix.rows?.levels || [];
        this.categoryIds = this.data.categories.map(c => this.host.createSelectionIdBuilder().withMatrixNode(c.node, rowLevels).createSelectionId() as ISelectionId);
    }

    private segmentId(index: number, series: Series): ISelectionId {
        const member = series.member;
        const matrix = this.dataView?.matrix;
        if (!member || !matrix || !this.data) {
            return this.categoryIds[index];
        }
        const key = index + "|" + member.index;
        let id = this.segmentIds.get(key);
        if (!id) {
            id = this.host.createSelectionIdBuilder()
                .withMatrixNode(this.data.categories[index].node, matrix.rows?.levels || [])
                .withMatrixNode(member.node, matrix.columns?.levels || [])
                .createSelectionId() as ISelectionId;
            this.segmentIds.set(key, id);
        }
        return id;
    }

    private viewOptions(): Parameters<typeof buildView>[1] {
        const s = this.formattingSettings;
        return {
            columnMode: enumValue(s.columnsCard.mode) as ColumnMode,
            legendMode: enumValue(s.columnsCard.legendMode) as LegendMode,
            metric: this.metric,
            picked: this.pickedOrInitial(),
            combine: enumValue(s.metricCard.combine) as PickCombine,
            cumulative: this.cumulative,
            reset: enumValue(s.modeCard.reset) as ResetMode,
            accumulateLines: s.modeCard.accumulateLines.value,
            hidden: this.hidden,
            sort: enumValue(s.columnsCard.sort) as SortMode,
            average: this.averageOptions()
        };
    }

    /** Média móvel ligada: quantos meses, sobre o quê e o nome na legenda. */
    private averageOptions(): Parameters<typeof buildView>[1]["average"] {
        const a = this.formattingSettings.averageCard;
        if (!a.show.value) {
            return undefined;
        }
        const window = Math.round(clamp(a.window.value, 2, 36));
        return {
            window,
            partial: a.partial.value,
            base: enumValue(a.base) === "comparison" ? "comparison" : "columns",
            name: (a.label.value || "").trim() || `Média móvel (${window} meses)`
        };
    }

    /** Período do eixo de cada marco escrito no painel (-1 = não encontrado). */
    private milestoneIndexes(data: HcData): number[] {
        const dates = this.formattingSettings.milestonesCard.items.map(m => (m.date.value || "").trim());
        if (!dates.some(d => d)) {
            return dates.map(() => -1);
        }
        const periods = data.categories.map(c => categoryPeriod(c.raw));
        const labels = data.categories.map(c => c.path);
        return dates.map(d => (d ? findCategory(periods, labels, d) : -1));
    }

    /** Marcos do painel e do campo Marcos; cor própria só quando foi escolhida (senão a da aparência). */
    private milestones(data: HcData): Milestone[] {
        const card = this.formattingSettings.milestonesCard;
        const saved = this.dataView?.metadata?.objects?.["milestones"];
        const general = card.color.value.value;
        const out: Milestone[] = [];
        const indexes = this.milestoneIndexes(data);
        card.items.forEach((m, k) => {
            if (saved?.["color" + (k + 1)] === undefined) {
                m.color.value = { value: general };
            }
            if (indexes[k] >= 0) {
                out.push({ index: indexes[k], text: (m.label.value || "").trim(), color: m.color.value.value });
            }
        });
        for (const series of data.milestones) {
            data.categories.forEach((_, i) => {
                const t = series.texts[i] ?? (series.values[i] === null ? null : String(series.values[i]));
                if (t !== null && t.trim()) {
                    out.push({ index: i, text: t.trim(), color: general });
                }
            });
        }
        return out;
    }

    /**
     * Cores das médias por chave da legenda. Uma média só: a cor do card. Uma por coluna lado a lado: a cor da
     * coluna, mais escura (para a linha aparecer sobre ela e lembrar de qual coluna é).
     */
    private averageColors(data: HcData, view: HcView): Record<string, string> {
        const out: Record<string, string> = {};
        const items = view.legend.filter(l => l.kind === "average");
        for (const item of items) {
            const column = items.length > 1 ? view.columns.find(c => AVERAGE_KEY + ":" + c.series.key === item.key) : undefined;
            out[item.key] = column
                ? mix(this.colorOf(data, view, column.series, "column", column.colorIndex), this.formattingSettings.generalCard.textColor.value.value, 0.4)
                : this.averageColor(data, view);
        }
        return out;
    }

    /** Cor da média: a escolhida ou, sem escolha, a próxima cor livre da paleta (depois das linhas). */
    private averageColor(data: HcData, view: HcView): string {
        const slice = this.formattingSettings.averageCard.color;
        if (this.dataView?.metadata?.objects?.["average"]?.["color"] === undefined) {
            const other = this.otherPalette(data, view);
            const next = view.lines.reduce((m, l) => Math.max(m, l.colorIndex + 1), 0);
            slice.value = { value: other[next % other.length] };
        }
        return slice.value.value;
    }

    /** Desenha de novo com o estado atual (legenda, métrica, modo, seleção). */
    private draw(): void {
        const data = this.data;
        if (!data) {
            return;
        }
        const view = buildView(data, this.viewOptions());
        this.view = view;
        this.metric = view.metric;
        const notes: string[] = [];
        if (data.truncated.categories) {
            notes.push(this.strings("Note_TruncatedCategories", MAX_CATEGORIES));
        }
        if (data.truncated.members) {
            notes.push(this.strings("Note_TruncatedMembers", MAX_MEMBERS));
        }
        this.renderer.render(this.context(data, view), this.viewport.width, this.viewport.height, notes);
    }

    // ------------------------------------------------------------- cores e números

    /** Cores das colunas em uso (para as linhas não repetirem). */
    private columnColors(data: HcData, view: HcView): string[] {
        if (this.singleColumn(data, view)) {
            return [this.formattingSettings.columnsCard.color.value.value];
        }
        return data.columns.filter(s => s.metric === view.metric || !data.hasLegend).map(s => this.savedOrPalette(s, s.member ? s.member.index : s.metric, this.columnPalette(data)));
    }

    /** Cores das colunas: a paleta sem a cor da comparação (ex.: verde no Cockpit), para não confundir as duas. */
    private columnPalette(data: HcData): string[] {
        if (!data.comparisons.length) {
            return this.preset.series;
        }
        const comparison = this.formattingSettings.comparisonCard.color.value.value.toLowerCase();
        const rest = this.preset.series.filter(c => c.toLowerCase() !== comparison);
        return rest.length ? rest : this.preset.series;
    }

    private singleColumn(data: HcData, view: HcView): boolean {
        // Com várias escolhidas, cada medida tem a sua cor (a mesma sozinha ou junto com outras).
        return !data.hasLegend && (data.metrics.length <= 1 || (view.switchable.length > 1 && !view.picked.length));
    }

    /** Escolhidas no seletor com várias: as do usuário ou, antes de ele mexer, as do painel (a primeira ou todas). */
    private pickedOrInitial(): number[] {
        if (this.picked) {
            return this.picked;
        }
        const count = this.data?.metrics.length ?? 0;
        return enumValue(this.formattingSettings.metricCard.initial) === "all" ? Array.from({ length: count }, (_, i) => i) : [0];
    }

    private savedColor(series: Series): string | undefined {
        if (series.member) {
            return fillOf(series.member.node.objects);
        }
        const meta = this.dataView?.metadata?.columns?.find(c => c.queryName === series.source.queryName);
        return fillOf(series.source.objects) || fillOf(meta?.objects);
    }

    private savedOrPalette(series: Series, position: number, palette: string[]): string {
        return this.savedColor(series) || palette[((position % palette.length) + palette.length) % palette.length];
    }

    /** Paleta das linhas e das comparações extras: as cores da série que não estão nas colunas nem na comparação. */
    private otherPalette(data: HcData, view: HcView): string[] {
        const used = new Set(this.columnColors(data, view).concat(this.formattingSettings.comparisonCard.color.value.value).map(c => c.toLowerCase()));
        const rest = this.preset.series.filter(c => !used.has(c.toLowerCase()));
        return rest.length ? rest : this.preset.series;
    }

    private colorOf(data: HcData, view: HcView, series: Series, kind: "column" | "comparison" | "line", position: number): string {
        const s = this.formattingSettings;
        if (kind === "line" && series.kind === "column") {
            // Medida de Colunas escolhida no seletor que virou linha: a cor dela nas colunas.
            return this.colorOf(data, view, series, "column", series.metric);
        }
        if (kind === "column") {
            return this.singleColumn(data, view) ? s.columnsCard.color.value.value : this.savedOrPalette(series, position, this.columnPalette(data));
        }
        if (kind === "comparison") {
            // Lado a lado, cada comparação fica sobre a sua coluna: todas com a cor da Comparação.
            const ownColumns = view.comparisons.length > 0 && view.comparisons.every(c => c.target >= 0);
            if (position === 0 || ownColumns) {
                return s.comparisonCard.color.value.value;
            }
            const other = this.otherPalette(data, view);
            return this.savedOrPalette(series, other.length - position, other);
        }
        return this.savedOrPalette(series, position, this.otherPalette(data, view));
    }

    private context(data: HcData, view: HcView): HcContext {
        const s = this.formattingSettings;
        const locale = this.locale;
        const units = enumValue(s.labelsCard.units);
        const decimals = Math.round(s.labelsCard.decimals.value);
        // Rótulos das colunas e comparações com a mesma unidade (a do maior valor do gráfico).
        let chartMax = 0;
        for (const t of view.totals) {
            for (const v of t) {
                chartMax = Math.max(chartMax, Math.abs(v ?? 0));
            }
        }
        for (const c of view.comparisons) {
            for (const v of c.values) {
                chartMax = Math.max(chartMax, Math.abs(v ?? 0));
            }
        }
        // Medidas de unidades diferentes escolhidas juntas no seletor: cada uma usa a unidade do seu maior valor.
        const metricMax = new Map<number, number>();
        if (view.picked.length > 1 && new Set(view.picked.map(m => unitOf(data.metrics[m]?.format))).size > 1) {
            for (const s of [...view.columns, ...view.comparisons]) {
                const peak = s.values.reduce<number>((m, v) => Math.max(m, Math.abs(v ?? 0)), 0);
                metricMax.set(s.series.metric, Math.max(metricMax.get(s.series.metric) ?? 0, peak));
            }
        }
        const labelCache = new Map<string, NumText>();
        const exactCache = new Map<string, NumText>();
        const pct = percentText(locale, 1);
        const pts = fixedText(locale, 1);
        const polarity = enumValue(s.columnsCard.polarity) as Polarity;
        return {
            data,
            view,
            cfg: this.config(data, view),
            strings: this.strings,
            cumulative: this.cumulative,
            colorOf: (series, kind, position) => this.colorOf(data, view, series, kind, position),
            labelText: series => {
                let f = labelCache.get(series.key);
                if (!f) {
                    const own = view.lines.find(l => l.series === series)?.values ?? series.values;
                    const basis = series.kind === "column" || series.kind === "comparison"
                        ? metricMax.get(series.metric) ?? chartMax : own.reduce<number>((m, v) => Math.max(m, Math.abs(v ?? 0)), 0);
                    const fmt = numberText(series.source.format, units, decimals, locale, basis);
                    f = v => fmt(v);
                    labelCache.set(series.key, f);
                }
                return f;
            },
            exactText: series => {
                let f = exactCache.get(series.key);
                if (!f) {
                    const fmt = numberText(series.source.format, "none", -1, locale, undefined, "—");
                    f = v => fmt(v);
                    exactCache.set(series.key, f);
                }
                return f;
            },
            delta: (series, current, base) => {
                const percentMeasure = isPercentFormat(series.source.format);
                const d = computeDelta(current, base, percentMeasure ? "pts" : "pct", percentMeasure);
                if (d === null) {
                    return null;
                }
                const direction = directionOf(d);
                const sign = direction > 0 ? "+" : direction < 0 ? "−" : "";
                const magnitude = Math.abs(d);
                return { text: sign + (percentMeasure ? pts(magnitude) + " p.p." : pct(magnitude)), tone: toneOf(direction, polarity) };
            },
            categoryId: index => this.categoryIds[index],
            segmentId: (index, series) => this.segmentId(index, series),
            isSelected: id => this.selection.isSelected(id),
            hasSelection: this.selection.hasSelection,
            select: (ids, multi) => this.selection.select(ids, multi),
            contextMenu: (id, e) => this.selection.contextMenu(id, e),
            toggleSeries: key => {
                if (this.hidden.has(key)) {
                    this.hidden.delete(key);
                } else {
                    this.hidden.add(key);
                }
                this.draw();
            },
            setMetric: metric => {
                this.metric = metric;
                this.draw();
            },
            setPicked: metrics => {
                this.picked = metrics.slice();
                this.draw();
            },
            setCumulative: on => {
                this.cumulative = on;
                this.draw();
            }
        };
    }

    private config(data: HcData, view: HcView): HcConfig {
        const s = this.formattingSettings;
        const g = s.generalCard;
        const style = enumValue(s.metricCard.style);
        return {
            font: g.fontFamily.value,
            text: g.textColor.value.value,
            muted: g.mutedColor.value.value,
            panel: this.preset.panel,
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
            mode: {
                show: s.modeCard.show.value,
                monthlyText: s.modeCard.monthlyText.value || "",
                cumulativeText: s.modeCard.cumulativeText.value || "",
                fontSize: clamp(s.modeCard.fontSize.value, 6, 30),
                background: s.modeCard.background.value.value,
                activeBackground: s.modeCard.activeBackground.value.value,
                activeColor: s.modeCard.activeColor.value.value
            },
            metric: { style: (style === "buttons" || style === "dropdown" ? style : "auto"), label: s.metricCard.label.value || "" },
            columns: {
                maxWidth: clamp(s.columnsCard.maxWidth.value, 2, 400),
                ratio: clamp(s.columnsCard.widthRatio.value, 5, 100) / 100,
                radius: clamp(s.columnsCard.radius.value, 0, 40),
                fillOpacity: 1 - clamp(s.columnsCard.transparency.value, 0, 100) / 100,
                borderWidth: clamp(s.columnsCard.borderWidth.value, 0, 10),
                borderColor: enumValue(s.columnsCard.borderMode) === "fixed" ? s.columnsCard.borderColor.value.value : null,
                highlightLast: s.columnsCard.highlightLast.value,
                hoverColor: s.columnsCard.hoverColor.value.value
            },
            comparison: {
                style: enumValue(s.comparisonCard.style) as HcConfig["comparison"]["style"],
                width: clamp(s.comparisonCard.width.value, 0.5, 10),
                markers: s.comparisonCard.markers.value,
                labels: s.comparisonCard.labels.value,
                labelColor: s.comparisonCard.labelColor.value.value
            },
            lines: {
                placement: enumValue(s.linesCard.placement) === "same" ? "same" : "band",
                bandHeight: clamp(s.linesCard.bandHeight.value, 24, 600),
                labels: enumValue(s.linesCard.labels) as HcConfig["lines"]["labels"],
                width: clamp(s.linesCard.width.value, 0.5, 10),
                markers: s.linesCard.markers.value,
                showName: s.linesCard.showName.value
            },
            indicators: {
                show: s.indicatorsCard.show.value,
                fontSize: clamp(s.indicatorsCard.fontSize.value, 6, 30),
                color: s.indicatorsCard.color.value.value,
                background: s.indicatorsCard.background.value.value
            },
            labels: {
                totals: s.labelsCard.totals.value,
                position: labelPosition(enumValue(s.labelsCard.position)),
                segments: s.labelsCard.segments.value,
                fontSize: clamp(s.labelsCard.fontSize.value, 6, 30),
                color: s.labelsCard.color.value.value,
                insideAuto: s.labelsCard.insideAuto.value,
                insideColor: s.labelsCard.insideColor.value.value
            },
            xAxis: { fontSize: clamp(s.xAxisCard.fontSize.value, 6, 30), color: s.xAxisCard.color.value.value, groups: s.xAxisCard.groups.value },
            yAxis: {
                show: s.yAxisCard.show.value,
                grid: s.yAxisCard.grid.value,
                fontSize: clamp(s.yAxisCard.fontSize.value, 6, 30),
                color: s.yAxisCard.color.value.value,
                gridColor: s.yAxisCard.gridColor.value.value
            },
            legend: {
                show: s.legendCard.show.value,
                top: enumValue(s.legendCard.position) !== "bottom",
                fontSize: clamp(s.legendCard.fontSize.value, 6, 30),
                color: s.legendCard.color.value.value,
                seriesColor: s.legendCard.seriesColor.value
            },
            average: {
                color: this.averageColor(data, view),
                colors: this.averageColors(data, view),
                placement: enumValue(s.averageCard.placement) === "same" ? "same" : "band",
                bandShare: clamp(s.averageCard.bandShare.value, 10, 60) / 100,
                markValues: s.averageCard.markValues.value,
                width: clamp(s.averageCard.width.value, 0.5, 10),
                dash: enumValue(s.averageCard.style),
                labels: (["ends", "last", "none"].includes(enumValue(s.averageCard.labels)) ? enumValue(s.averageCard.labels) : "ends") as HcConfig["average"]["labels"]
            },
            milestones: {
                width: clamp(s.milestonesCard.width.value, 0.5, 10),
                dash: enumValue(s.milestonesCard.style),
                fontSize: clamp(s.milestonesCard.fontSize.value, 6, 30),
                bold: s.milestonesCard.bold.value,
                items: this.milestones(data)
            },
            hc: contrastColors(this.host.colorPalette)
        };
    }

    // ------------------------------------------------------------- painel de formatação

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        const s = this.formattingSettings;
        const data = this.data;
        const view = this.view;
        const hasLegend = !!data?.hasLegend;
        const metrics = data?.metrics.length ?? 0;
        s.metricCard.visible = !!view && view.switchable.length > 1;
        const picking = !!view && view.picked.length > 0;
        s.metricCard.combine.visible = s.metricCard.initial.visible = picking;
        s.columnsCard.mode.visible = !hasLegend && metrics > 1;
        s.columnsCard.legendMode.visible = hasLegend;
        s.columnsCard.color.visible = !data || !view || this.singleColumn(data, view);
        const bordered = s.columnsCard.borderWidth.value > 0;
        s.columnsCard.borderMode.visible = bordered;
        s.columnsCard.borderColor.visible = bordered && enumValue(s.columnsCard.borderMode) === "fixed";
        s.comparisonCard.visible = !!data?.comparisons.length;
        const cmpStyle = enumValue(s.comparisonCard.style);
        s.comparisonCard.markers.visible = cmpStyle === "line";
        // Espessura só vale para a linha e o traço (as colunas da comparação seguem a largura das colunas).
        s.comparisonCard.width.visible = cmpStyle === "line" || cmpStyle === "tick";
        s.comparisonCard.labelColor.visible = s.comparisonCard.labels.value;
        const stacks = !!data && (hasLegend ? enumValue(s.columnsCard.legendMode) === "stack"
            : enumValue(s.columnsCard.mode) === "stack" && metrics > 1);
        s.labelsCard.position.visible = s.labelsCard.totals.value;
        s.labelsCard.segments.visible = !data || stacks;
        const inside = s.labelsCard.totals.value && enumValue(s.labelsCard.position) !== "outside" || s.labelsCard.segments.value && stacks;
        s.labelsCard.insideAuto.visible = inside;
        s.labelsCard.insideColor.visible = inside && !s.labelsCard.insideAuto.value;
        s.legendCard.color.visible = !s.legendCard.seriesColor.value;
        s.linesCard.visible = !!data?.lines.length;
        s.linesCard.bandHeight.visible = s.linesCard.showName.visible = enumValue(s.linesCard.placement) !== "same";
        s.indicatorsCard.visible = !!data?.indicators.length;
        s.modeCard.monthlyText.visible = s.modeCard.cumulativeText.visible = s.modeCard.fontSize.visible =
            s.modeCard.background.visible = s.modeCard.activeBackground.visible = s.modeCard.activeColor.visible = s.modeCard.show.value;
        s.yAxisCard.gridColor.visible = s.yAxisCard.grid.value;
        const avg = s.averageCard;
        for (const slice of [avg.window, avg.partial, avg.placement, avg.labels, avg.markValues, avg.label, avg.color, avg.width, avg.style]) {
            slice.visible = avg.show.value;
        }
        avg.base.visible = avg.show.value && !!data?.comparisons.length;
        avg.bandShare.visible = avg.show.value && enumValue(avg.placement) !== "same";
        // Uma média por coluna lado a lado: cada uma na cor da sua coluna (a cor do card não se aplica).
        avg.color.visible = avg.show.value && (!view || view.legend.filter(l => l.kind === "average").length <= 1);
        const marks = s.milestonesCard.items;
        const found = data ? this.milestoneIndexes(data) : marks.map(() => 0);
        marks.forEach((m, k) => {
            const date = (m.date.value || "").trim();
            const label = (m.label.value || "").trim();
            // Mostra os marcos preenchidos e mais um vazio, para ir acrescentando.
            m.group.visible = k === 0 || !!date || !!(marks[k - 1].date.value || "").trim();
            m.group.displayName = `Marco ${k + 1}` + (label ? ` · ${label}` : "") + (date && found[k] < 0 ? " (não está no eixo)" : "");
        });

        const cards = s.cards.slice();
        const colors = data && view ? this.seriesCard(data, view) : undefined;
        if (colors) {
            const at = cards.indexOf(s.columnsCard) + 1;
            s.cards = [...cards.slice(0, at), colors, ...cards.slice(at)];
        }
        const model = this.formattingSettingsService.buildFormattingModel(s);
        s.cards = cards;
        return model;
    }

    /**
     * Cartão Séries: um grupo por série com o nome (legenda, dica e seletor) e, quando a cor não vem de outro
     * cartão, a cor. Itens da legenda (ou medidas), medidas do seletor (com Legenda), comparações e linhas.
     */
    private seriesCard(data: HcData, view: HcView): formattingSettings.CompositeCard | undefined {
        const matrix = this.dataView?.matrix;
        const groups: formattingSettings.Group[] = [];
        const metadataSelector = (source: DataViewMetadataColumn): powerbi.data.Selector => ({ metadata: source.queryName || source.displayName });
        const ownColors = !this.singleColumn(data, view);
        const add = (field: string, name: string, selector: powerbi.data.Selector, color?: string): void => {
            const slices: formattingSettings.Slice[] = [
                new formattingSettings.TextInput({
                    name: "name", displayName: this.strings("Field_Name"), placeholder: field,
                    value: name === field ? "" : name, selector
                })
            ];
            if (color) {
                slices.push(new formattingSettings.ColorPicker({ name: "fill", displayName: this.strings("Field_Color"), value: { value: color }, selector }));
            }
            groups.push(new formattingSettings.Group({ name: "series" + groups.length, displayName: field, slices }));
        };
        if (data.hasLegend) {
            for (const member of data.members) {
                const series = data.columns.find(c => c.member === member);
                if (!series) {
                    continue;
                }
                const selector = this.host.createSelectionIdBuilder().withMatrixNode(member.node, matrix?.columns?.levels || []).createSelectionId().getSelector();
                add(series.field, series.name, selector, this.colorOf(data, view, series, "column", member.index));
            }
            if (data.metrics.length > 1) {
                data.metrics.forEach((source, i) => add(source.displayName, data.metricNames[i], metadataSelector(source)));
            }
        } else {
            for (const series of data.columns) {
                add(series.field, series.name, metadataSelector(series.source),
                    ownColors ? this.colorOf(data, view, series, "column", series.metric) : undefined);
            }
        }
        // Cor própria só para as comparações extras desenhadas juntas numa pilha (as outras usam a cor do cartão Comparação).
        const extraComparisonColors = view.comparisons.length > 1 && !view.comparisons.every(c => c.target >= 0);
        data.comparisons.forEach((series, k) => {
            add(series.field, series.name, metadataSelector(series.source),
                k > 0 && extraComparisonColors ? this.colorOf(data, view, series, "comparison", k) : undefined);
        });
        for (const series of data.lines) {
            add(series.field, series.name, metadataSelector(series.source), this.colorOf(data, view, series, "line", series.metric));
        }
        if (!groups.length) {
            return undefined;
        }
        const title = this.strings("Card_SeriesColors");
        class SeriesCard extends formattingSettings.CompositeCard {
            name = "seriesColors";
            displayName = title;
            groups = groups;
        }
        return new SeriesCard();
    }
}
