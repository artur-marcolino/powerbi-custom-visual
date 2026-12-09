"use strict";

import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService, formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import "./../style/visual.less";

import { contrastColors, themeColor } from "../../common/src/colors";
import { labelOf } from "../../common/src/format";
import { Strings, createStrings } from "../../common/src/i18n";
import { fixedText, numberText, percentText } from "../../common/src/numbers";
import { PADRAO, PresetColors, presetColors } from "../../common/src/presets";
import { SelectionHelper } from "../../common/src/selection";
import { TooltipHelper } from "../../common/src/tooltip";
import { allByRole } from "../../common/src/values";
import { KpiConfig, KpiRenderer } from "./render";
import {
    BLOCK_NUMBER_VALUES, CALC_ITEMS, COMP_POLARITY_ITEMS, COMP_SECOND_ITEMS, DISPLAY_ITEMS, POLARITY_ITEMS, VisualFormattingSettingsModel,
    applyPreset, enumValue
} from "./settings";
import {
    Aggregation, GaugeSetup, KpiDeps, KpiResult, KpiSettings, MAX_BLOCKS, MAX_POINTS, SecondCalc, blockName, buildKpiModel, defaultComparisonLabel,
    gaugeSetup, monthFormat, scaleDecimals
} from "./viewModel";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import IVisualEventService = powerbi.extensibility.IVisualEventService;
import DataView = powerbi.DataView;
import DataViewMetadataColumn = powerbi.DataViewMetadataColumn;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, isFinite(v) ? v : lo));

export class Visual implements IVisual {
    private host: IVisualHost;
    private events: IVisualEventService;
    private strings: Strings;
    private formattingSettings: VisualFormattingSettingsModel;
    private formattingSettingsService: FormattingSettingsService;
    private renderer: KpiRenderer;
    private result: KpiResult | undefined;
    private lastDataView: DataView | undefined;
    private preset: PresetColors = PADRAO;
    private gauge: GaugeSetup = gaugeSetup(undefined, -100, 100);
    private locale = "pt-BR";

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.events = options.host.eventService;
        this.strings = createStrings(this.host);
        this.formattingSettingsService = new FormattingSettingsService(this.host.createLocalizationManager());
        this.formattingSettings = new VisualFormattingSettingsModel();
        this.renderer = new KpiRenderer(options.element, new TooltipHelper(this.host.tooltipService), this.strings,
            url => this.host.launchUrl(url));
        // Sem seleção de dados: o clique no fundo e o botão direito seguem o padrão (menu de contexto, Ctrl+C / Ctrl+V).
        const selection = new SelectionHelper(this.host, () => undefined);
        selection.bindBackground(this.renderer.element, target => !!(target as HTMLElement).closest?.(".kp-link, .kp-spark-hit"));
    }

    public update(options: VisualUpdateOptions): void {
        this.events?.renderingStarted(options);
        try {
            const dataView = options.dataViews?.[0];
            const dataChanged = (options.type & powerbi.VisualUpdateType.Data) !== 0 || dataView !== this.lastDataView || !this.result;
            if (dataChanged) {
                this.formattingSettings = this.formattingSettingsService.populateFormattingSettingsModel(VisualFormattingSettingsModel, dataView);
                this.preset = this.resolvePreset();
                applyPreset(this.formattingSettings, dataView?.metadata?.objects, this.preset);
                this.gauge = this.syncGauge(dataView);
                this.locale = this.host.locale || "pt-BR";
                this.result = buildKpiModel(dataView?.categorical, this.modelSettings(), this.deps());
                this.lastDataView = dataView;
            }
            const result = this.result;
            if (!result?.model) {
                this.renderer.renderEmpty(this.strings("Visual_Name"), [this.strings("Role_Value")]);
            } else {
                const notes: string[] = [];
                if (result.model.truncated.blocks) {
                    notes.push(this.strings("Note_TruncatedBlocks", MAX_BLOCKS));
                }
                if (result.model.truncated.points) {
                    notes.push(this.strings("Note_TruncatedPoints", MAX_POINTS));
                }
                this.renderer.render(result.model, this.config(), options.viewport.width, options.viewport.height, notes);
            }
            this.events?.renderingFinished(options);
        } catch (e) {
            this.events?.renderingFailed(options, e instanceof Error ? e.message : String(e));
        }
    }

    /** Faixas do medidor (com as de relatórios antigos) e os valores que o painel mostra em cada faixa. */
    private syncGauge(dataView: DataView | undefined): GaugeSetup {
        const s = this.formattingSettings;
        const g = s.gaugeCard;
        const saved = dataView?.metadata?.objects?.["gauge"];
        const setup = gaugeSetup(saved, g.min.value, g.max.value);
        // Enquanto não forem mexidas, seguem o que o medidor usava antes: a escala como os Detalhes, o nome da faixa
        // como as Comparações e o marcador na cor do Valor.
        if (saved?.["scaleSize"] === undefined) {
            g.scaleSize.value = Math.max(9, s.detailsCard.fontSize.value - 1);
        }
        if (saved?.["scaleFont"] === undefined) {
            g.scaleFamily.value = s.panelCard.fontFamily.value;
        }
        if (saved?.["scaleColor"] === undefined) {
            g.scaleColor.value = { value: s.detailsCard.color.value.value };
        }
        if (saved?.["badgeSize"] === undefined) {
            g.badgeSize.value = Math.max(10, s.comparisonsCard.fontSize.value);
        }
        if (saved?.["markerColor"] === undefined) {
            g.markerColor.value = { value: s.valueCard.color.value.value };
        }
        g.count.value = setup.count;
        setup.names.forEach((name, i) => { g.names[i].value = name; });
        setup.starts.forEach((start, i) => { g.starts[i + 1].value = start; });
        return setup;
    }

    /** Números da escala do medidor, com as casas que os valores pedem. */
    private scaleText(): (value: number) => string {
        const g = this.formattingSettings.gaugeCard;
        return fixedText(this.locale, scaleDecimals([g.min.value, g.max.value, ...this.gauge.starts]));
    }

    /** Paleta escolhida; "tema" usa as cores do tema do relatório nas marcas e o padrão no resto. */
    private resolvePreset(): PresetColors {
        const name = enumValue(this.formattingSettings.panelCard.preset);
        if (name !== "tema") {
            return presetColors(name);
        }
        const palette = this.host.colorPalette;
        const first = themeColor(palette, "kpi:1", PADRAO.spark);
        return { ...PADRAO, spark: first, accent: first, mark: first };
    }

    // ------------------------------------------------------------- painel -> modelo

    private modelSettings(): KpiSettings {
        const s = this.formattingSettings;
        return {
            aggregation: enumValue(s.sparklineCard.aggregation) as Aggregation,
            comparisonPrefix: s.comparisonsCard.prefix.value ?? "",
            comparisonSecond: enumValue(s.comparisonsCard.second) as SecondCalc,
            headerText: s.headerCard.text.value || "",
            gaugeThresholds: this.gauge.starts,
            gaugeLabels: this.gauge.names,
            gaugeMin: s.gaugeCard.min.value,
            gaugeMax: s.gaugeCard.max.value
        };
    }

    private deps(): KpiDeps {
        const s = this.formattingSettings;
        const locale = this.locale;
        const units = enumValue(s.valueCard.units);
        const decimals = Math.round(s.valueCard.decimals.value);
        const pct = percentText(locale, clamp(s.comparisonsCard.pctDecimals.value, 0, 6));
        const ptsDecimals = clamp(Math.round(s.comparisonsCard.ptsDecimals.value), 0, 6);
        const pts = fixedText(locale, ptsDecimals);
        return {
            valueFormat: (source, basis) => numberText(source.format, units, decimals, locale, basis),
            plainFormat: source => numberText(source.format, "none", -1, locale, undefined),
            detailFormat: source => numberText(source.format, units, -1, locale, undefined),
            deltaText: (calc, magnitude, source, percentMeasure) => {
                if (calc === "pct" || calc === "givenPct") {
                    return pct(magnitude);
                }
                if (calc === "pts") {
                    const text = pts(magnitude);
                    const one = Math.abs(Number(magnitude.toFixed(ptsDecimals))) === 1;
                    return text + (percentMeasure ? " p.p." : one ? " pt" : " pts");
                }
                return numberText(source.format, units, decimals, locale, magnitude)(magnitude);
            },
            axisLabel: (value, format) => labelOf(value, format, locale, this.strings("Blank")),
            referenceText: (value, source) => {
                // Data: no formato do card Comparações (ou no da medida); texto e números como vêm.
                const format = monthFormat((s.comparisonsCard.refFormat.value || "").trim() || source.format);
                if (value instanceof Date || (source.type?.dateTime && (typeof value === "string" || typeof value === "number"))) {
                    const date = value instanceof Date ? value : new Date(value as string | number);
                    return isNaN(date.getTime()) ? String(value) : labelOf(date, format, locale, "");
                }
                if (typeof value === "number") {
                    return numberText(source.format, "none", -1, locale, undefined)(value);
                }
                return value === null || value === undefined ? "" : String(value);
            }
        };
    }

    private config(): KpiConfig {
        const s = this.formattingSettings;
        const p = s.panelCard;
        const h = s.headerCard;
        const b = s.blocksCard;
        const v = s.valueCard;
        const d = s.detailsCard;
        const c = s.comparisonsCard;
        const sp = s.sparklineCard;
        const g = s.gaugeCard;
        const f = s.footerCard;
        const locale = this.locale;
        const scaleText = this.scaleText();
        const lo = Math.min(g.min.value, g.max.value);
        const hi = Math.max(g.min.value, g.max.value);
        return {
            font: p.fontFamily.value,
            panel: {
                columns: clamp(p.columns.value, 0, 12),
                minBlockWidth: clamp(p.minBlockWidth.value, 60, 2000),
                gap: clamp(p.gap.value, 0, 80),
                padding: clamp(p.padding.value, 0, 80),
                background: p.background.value.value,
                radius: clamp(p.radius.value, 0, 60),
                borderWidth: clamp(p.borderWidth.value, 0, 10),
                borderColor: p.borderColor.value.value,
                shadow: p.shadow.value,
                accentBar: enumValue(p.accentBar) as KpiConfig["panel"]["accentBar"],
                accentColor: p.accentColor.value.value,
                accentWidth: clamp(p.accentWidth.value, 1, 20)
            },
            header: {
                show: h.show.value,
                dot: h.dot.value,
                dotColor: h.dotColor.value.value,
                uppercase: h.uppercase.value,
                fontSize: clamp(h.fontSize.value, 6, 40),
                color: h.color.value.value,
                tagText: h.tagText.value || "",
                tagBackground: h.tagBackground.value.value,
                tagColor: h.tagColor.value.value
            },
            blocks: {
                tiles: enumValue(b.style) !== "plain",
                background: b.background.value.value,
                radius: clamp(b.radius.value, 0, 40),
                divider: b.dividerColor.value.value,
                padding: clamp(b.padding.value, 0, 60),
                center: enumValue(b.align) === "center",
                labelSize: clamp(b.labelSize.value, 6, 40),
                labelColor: b.labelColor.value.value,
                labelBold: b.labelBold.value
            },
            value: {
                fontSize: clamp(v.fontSize.value, 8, 120),
                autoFit: v.autoFit.value,
                color: v.color.value.value,
                bold: v.bold.value,
                blank: v.blank.value ?? "—"
            },
            details: {
                show: d.show.value,
                fontSize: clamp(d.fontSize.value, 6, 40),
                color: d.color.value.value,
                separator: d.separator.value ?? " · ",
                showName: d.showName.value
            },
            comparisons: {
                show: c.show.value,
                pill: enumValue(c.style) !== "text",
                fontSize: clamp(c.fontSize.value, 6, 40),
                good: c.goodColor.value.value,
                bad: c.badColor.value.value,
                neutral: c.neutralColor.value.value,
                showBase: c.showBase.value
            },
            spark: {
                type: enumValue(sp.type) as KpiConfig["spark"]["type"],
                color: sp.color.value.value,
                currentColor: sp.currentColor.value.value,
                height: clamp(sp.height.value, 12, 400),
                lineWidth: clamp(sp.lineWidth.value, 0.5, 8),
                minMax: sp.showMinMax.value
            },
            gauge: {
                colors: g.colors.slice(0, this.gauge.count).map(z => z.value.value),
                showBadge: g.showBadge.value,
                badgeSize: clamp(g.badgeSize.value, 6, 40),
                showScale: g.showScale.value,
                scaleSize: clamp(g.scaleSize.value, 6, 40),
                scaleFont: g.scaleFamily.value || p.fontFamily.value,
                scaleBold: g.scaleBold.value,
                scaleItalic: g.scaleItalic.value,
                scaleColor: g.scaleColor.value.value,
                markerColor: g.markerColor.value.value,
                height: clamp(g.height.value, 4, 40),
                minText: scaleText(lo),
                maxText: scaleText(hi),
                scaleText
            },
            footer: {
                text: f.text.value || "",
                url: (f.url.value || "").trim(),
                fontSize: clamp(f.fontSize.value, 6, 40),
                color: f.color.value.value
            },
            hc: contrastColors(this.host.colorPalette)
        };
    }

    // ------------------------------------------------------------- painel de formatação

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        const s = this.formattingSettings;
        const model = this.result?.model;
        const tiles = enumValue(s.blocksCard.style) !== "plain";
        s.blocksCard.background.visible = s.blocksCard.radius.visible = tiles;
        s.blocksCard.dividerColor.visible = !tiles;
        s.panelCard.accentColor.visible = s.panelCard.accentWidth.visible = enumValue(s.panelCard.accentBar) !== "none";
        s.panelCard.minBlockWidth.visible = s.panelCard.columns.value <= 0;
        s.headerCard.tagBackground.visible = s.headerCard.tagColor.visible = !!s.headerCard.tagText.value;
        s.headerCard.dotColor.visible = s.headerCard.dot.value;
        const hasGauge = !!model?.blocks.some(b => b.display === "gauge");
        s.gaugeCard.visible = hasGauge;
        this.gaugePane();
        s.sparklineCard.visible = !!model?.hasAxis;
        s.detailsCard.visible = !!model?.blocks.some(b => b.details.length);
        s.comparisonsCard.visible = !!model?.blocks.some(b => b.comparisons.length);
        const columns = this.lastDataView?.categorical?.values;
        s.comparisonsCard.refFormat.visible = !!columns && Array.from(columns).some(c => !!c.source.roles?.["comparisonDate"]);

        const cards = s.cards.slice();
        const extra = this.fieldCards();
        // Opções por campo logo depois de "Blocos".
        s.cards = [cards[0], cards[1], cards[2], ...extra, ...cards.slice(3)];
        const formattingModel = this.formattingSettingsService.buildFormattingModel(s);
        s.cards = cards;
        return formattingModel;
    }

    /** Medidor: só as faixas em uso, cada uma com o nome e o intervalo no título (ex.: "Faixa 2 · Aperfeiçoamento (0 a 50)"). */
    private gaugePane(): void {
        const g = this.formattingSettings.gaugeCard;
        const { count, starts, names } = this.gauge;
        const text = this.scaleText();
        const lo = Math.min(g.min.value, g.max.value);
        const hi = Math.max(g.min.value, g.max.value);
        g.zoneGroups.forEach((group, i) => {
            group.visible = i < count;
            const from = i === 0 ? lo : starts[i - 1];
            const to = i === count - 1 ? hi : starts[i];
            group.displayName = `Faixa ${i + 1}${names[i] ? " · " + names[i] : ""} (${text(from ?? lo)} a ${text(to ?? hi)})`;
        });
        g.scaleFont.visible = g.scaleColor.visible = g.showScale.value;
        g.badgeSize.visible = g.showBadge.value;
    }

    /** Cartões com um grupo por campo: sentido de "melhor" e tipo de cada bloco; bloco e cálculo de cada comparação. */
    private fieldCards(): formattingSettings.CompositeCard[] {
        const values = this.lastDataView?.categorical?.values;
        const all = values ? Array.from(values) : [];
        const blocks = allByRole(all, "value").slice(0, MAX_BLOCKS).map(c => c.source);
        const comparisons = allByRole(all, "comparison").map(c => c.source);
        const details = allByRole(all, "detail").map(c => c.source);
        if (blocks.length === 0) {
            return [];
        }
        const str = (source: DataViewMetadataColumn, object: string, property: string, fallback: string): string => {
            const v = source.objects?.[object]?.[property];
            return typeof v === "string" && v !== "" ? v : fallback;
        };
        const selectorOf = (source: DataViewMetadataColumn): powerbi.data.Selector => ({ metadata: source.queryName || source.displayName });
        const pick = (items: powerbi.IEnumMember[], value: string): powerbi.IEnumMember => items.find(i => i.value === value) || items[0];
        const blockItems: powerbi.IEnumMember[] = BLOCK_NUMBER_VALUES.slice(0, blocks.length + 1).map(value => ({
            value,
            displayName: value === "auto" ? this.strings("Block_Auto") : `${value} · ${blockName(blocks[Number(value) - 1])}`
        }));

        const cards: formattingSettings.CompositeCard[] = [];
        const blockGroups = blocks.map((source, i) => {
            const span = source.objects?.["blockItem"]?.["span"];
            const labelSize = source.objects?.["blockItem"]?.["labelSize"];
            return new formattingSettings.Group({
                name: `blockItem${i}`,
                displayName: source.displayName,
                slices: [
                    new formattingSettings.TextInput({
                        name: "label", displayName: this.strings("Field_Label"), placeholder: source.displayName,
                        value: str(source, "blockItem", "label", ""), selector: selectorOf(source)
                    }),
                    new formattingSettings.NumUpDown({
                        name: "labelSize", displayName: this.strings("Field_LabelSize"),
                        value: typeof labelSize === "number" ? labelSize : 0, selector: selectorOf(source)
                    }),
                    new formattingSettings.ItemDropdown({
                        name: "polarity", displayName: this.strings("Field_Polarity"), items: POLARITY_ITEMS,
                        value: pick(POLARITY_ITEMS, str(source, "blockItem", "polarity", "higher")), selector: selectorOf(source)
                    }),
                    new formattingSettings.ItemDropdown({
                        name: "display", displayName: this.strings("Field_Display"), items: DISPLAY_ITEMS,
                        value: pick(DISPLAY_ITEMS, str(source, "blockItem", "display", "auto")), selector: selectorOf(source)
                    }),
                    new formattingSettings.NumUpDown({
                        name: "span", displayName: this.strings("Field_Span"),
                        value: typeof span === "number" ? span : 1, selector: selectorOf(source)
                    })
                ]
            });
        });
        cards.push(this.compositeCard("blockItem", this.strings("Card_BlockItems"), blockGroups));

        if (comparisons.length) {
            const groups = comparisons.map((source, i) => new formattingSettings.Group({
                name: `comparisonItem${i}`,
                displayName: source.displayName,
                slices: [
                    new formattingSettings.TextInput({
                        name: "label", displayName: this.strings("Field_CompLabel"),
                        placeholder: defaultComparisonLabel(source.displayName, this.formattingSettings.comparisonsCard.prefix.value ?? ""),
                        value: str(source, "comparisonItem", "label", ""), selector: selectorOf(source)
                    }),
                    new formattingSettings.ItemDropdown({
                        name: "block", displayName: this.strings("Field_Block"), items: blockItems,
                        value: pick(blockItems, str(source, "comparisonItem", "block", "auto")), selector: selectorOf(source)
                    }),
                    new formattingSettings.ItemDropdown({
                        name: "calc", displayName: this.strings("Field_Calc"), items: CALC_ITEMS,
                        value: pick(CALC_ITEMS, str(source, "comparisonItem", "calc", "pct")), selector: selectorOf(source)
                    }),
                    new formattingSettings.ItemDropdown({
                        name: "second", displayName: this.strings("Field_Second"), items: COMP_SECOND_ITEMS,
                        value: pick(COMP_SECOND_ITEMS, str(source, "comparisonItem", "second", "inherit")), selector: selectorOf(source)
                    }),
                    new formattingSettings.ItemDropdown({
                        name: "polarity", displayName: this.strings("Field_Polarity"), items: COMP_POLARITY_ITEMS,
                        value: pick(COMP_POLARITY_ITEMS, str(source, "comparisonItem", "polarity", "inherit")), selector: selectorOf(source)
                    })
                ]
            }));
            cards.push(this.compositeCard("comparisonItem", this.strings("Card_ComparisonItems"), groups));
        }
        if (details.length) {
            const groups = details.map((source, i) => new formattingSettings.Group({
                name: `detailItem${i}`,
                displayName: source.displayName,
                slices: [
                    new formattingSettings.ItemDropdown({
                        name: "block", displayName: this.strings("Field_Block"), items: blockItems,
                        value: pick(blockItems, str(source, "detailItem", "block", "auto")), selector: selectorOf(source)
                    })
                ]
            }));
            cards.push(this.compositeCard("detailItem", this.strings("Card_DetailItems"), groups));
        }
        return cards;
    }

    private compositeCard(cardName: string, cardDisplayName: string, cardGroups: formattingSettings.Group[]): formattingSettings.CompositeCard {
        class FieldCard extends formattingSettings.CompositeCard {
            name = cardName;
            displayName = cardDisplayName;
            groups = cardGroups;
        }
        return new FieldCard();
    }
}
