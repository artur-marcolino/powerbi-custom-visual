"use strict";

import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import "./../style/visual.less";

import { contrastColors, mix, themeColor } from "../../common/src/colors";
import { labelOf } from "../../common/src/format";
import { Strings, createStrings } from "../../common/src/i18n";
import { fixedText, numberText, percentText } from "../../common/src/numbers";
import { PADRAO, ensureContrast } from "../../common/src/presets";
import { SelectionHelper } from "../../common/src/selection";
import { TooltipHelper } from "../../common/src/tooltip";
import { arrowOf, directionOf, directionWord } from "../../common/src/variation";
import { Bar, Item, NpsConfig, NpsRenderer, NpsView, Pill, Segment, TrendPoint } from "./render";
import { NpsColors, VisualFormattingSettingsModel, applyPreset, enumValue, npsColors } from "./settings";
import {
    MAX_PERIODS, NpsRead, NpsStats, ScoreMember, ScoreRules, Zones, computeStats, formulaParts, parseZones, readMatrix, roundShares, roundTo, trendDomain, zoneOf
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
const MINUS = "−";
type GroupKey = Segment["key"];
const GROUPS: GroupKey[] = ["detractors", "passives", "promoters"];

export class Visual implements IVisual {
    private host: IVisualHost;
    private events: IVisualEventService;
    private strings: Strings;
    private formattingSettings: VisualFormattingSettingsModel;
    private formattingSettingsService: FormattingSettingsService;
    private renderer: NpsRenderer;
    private selection: SelectionHelper;
    private preset: NpsColors = npsColors("padrao");
    private locale = "pt-BR";
    private dataView: DataView | undefined;
    private data: NpsRead | undefined;
    private viewport = { width: 0, height: 0 };
    private periodIds = new Map<number, ISelectionId>();
    private scoreIds = new Map<number, ISelectionId>();

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.events = options.host.eventService;
        this.strings = createStrings(this.host);
        this.formattingSettingsService = new FormattingSettingsService(this.host.createLocalizationManager());
        this.formattingSettings = new VisualFormattingSettingsModel();
        this.renderer = new NpsRenderer(options.element, new TooltipHelper(this.host.tooltipService), this.strings);
        this.selection = new SelectionHelper(this.host, () => this.draw());
        this.selection.bindBackground(this.renderer.element, target => !!(target as HTMLElement).closest?.(".np-item, .np-hit, .np-link"));
    }

    public update(options: VisualUpdateOptions): void {
        this.events?.renderingStarted(options);
        try {
            this.viewport = { width: options.viewport.width, height: options.viewport.height };
            const dataView = options.dataViews?.[0];
            if ((options.type & powerbi.VisualUpdateType.Data) !== 0 || dataView !== this.dataView || !this.data) {
                this.dataView = dataView;
                this.formattingSettings = this.formattingSettingsService.populateFormattingSettingsModel(VisualFormattingSettingsModel, dataView);
                this.preset = this.resolvePreset();
                applyPreset(this.formattingSettings, dataView?.metadata?.objects, this.preset);
                this.locale = this.host.locale || "pt-BR";
                const blank = this.strings("Blank");
                const result = readMatrix(dataView?.matrix, (value, source) => labelOf(value, this.formatOf(source), this.locale, blank));
                this.data = result.missing ? undefined : result.data;
                this.periodIds.clear();
                this.scoreIds.clear();
                if (!this.data) {
                    this.renderer.renderEmpty(this.strings("Visual_Name"), this.strings("Empty_Text"),
                        [this.strings("Empty_Scores"), this.strings("Empty_Shares"), this.strings("Empty_Nps")]);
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

    private formatOf(source: DataViewMetadataColumn | undefined): string | undefined {
        if (!source) {
            return undefined;
        }
        return source.format || this.dataView?.metadata?.columns?.find(c => c.queryName === source.queryName && !!c.format)?.format;
    }

    private resolvePreset(): NpsColors {
        const name = enumValue(this.formattingSettings.generalCard.preset);
        if (name !== "tema") {
            return npsColors(name);
        }
        const palette = this.host.colorPalette;
        const series = PADRAO.series.map((fallback, i) => themeColor(palette, "np:" + i, fallback));
        return npsColors("padrao", { ...PADRAO, mark: series[0], accent: series[0], spark: series[0], series });
    }

    // ------------------------------------------------------------------ seleção

    private periodId(index: number): ISelectionId {
        let id = this.periodIds.get(index);
        if (!id) {
            const p = this.data!.periods[index];
            const levels = this.dataView?.matrix?.rows?.levels || [];
            const builder = this.host.createSelectionIdBuilder();
            for (const parent of p.parents) {
                builder.withMatrixNode(parent, levels);
            }
            id = builder.withMatrixNode(p.node, levels).createSelectionId() as ISelectionId;
            this.periodIds.set(index, id);
        }
        return id;
    }

    private scoreId(member: ScoreMember): ISelectionId {
        let id = this.scoreIds.get(member.index);
        if (!id) {
            const levels = this.dataView?.matrix?.columns?.levels || [];
            id = this.host.createSelectionIdBuilder().withMatrixNode(member.node, levels).createSelectionId() as ISelectionId;
            this.scoreIds.set(member.index, id);
        }
        return id;
    }

    // ------------------------------------------------------------------ desenho

    private draw(): void {
        const data = this.data;
        if (!data) {
            return;
        }
        const cfg = this.config();
        this.renderer.render(this.view(data, cfg), cfg, this.viewport.width, this.viewport.height);
    }

    private rules(): ScoreRules {
        const c = this.formattingSettings.compositionCard;
        const promoterMin = Math.round(clamp(c.promoterMin.value, 1, 10));
        const detractorMax = Math.round(clamp(c.detractorMax.value, 0, promoterMin - 1));
        return { promoterMin, detractorMax };
    }

    private zones(): Zones {
        const g = this.formattingSettings.gaugeCard;
        return parseZones(g.min.value, g.max.value, g.thresholds.value);
    }

    private view(data: NpsRead, cfg: NpsConfig): NpsView {
        const s = this.formattingSettings;
        const strings = this.strings;
        const locale = this.locale;
        const rules = this.rules();
        const zones = cfg.gauge.zones;
        const surface = cfg.surface;
        const decimals = Math.round(clamp(s.scoreCard.decimals.value, 0, 3));
        const fixed = fixedText(locale, decimals);
        const signed = (v: number, plus: boolean): string => {
            const r = roundTo(v, decimals);
            const body = fixed(Math.abs(r));
            return r < 0 ? MINUS + body : r > 0 && plus ? "+" + body : body;
        };
        const numberOf = (v: number): string => signed(v, s.scoreCard.plusSign.value);
        const scaleFixed = fixedText(locale, 0);
        const scaleText = (v: number): string => (v < 0 ? MINUS : "") + scaleFixed(Math.abs(v));
        const count = numberText("#,0", "none", 0, locale, undefined, "");
        const pctDecimals = Math.round(clamp(s.compositionCard.decimals.value, 0, 3));
        const pct = percentText(locale, pctDecimals);
        const unit = s.comparisonsCard.unit.value || "";
        const cmpDecimals = Math.round(clamp(s.comparisonsCard.decimals.value, 0, 3));
        const cmpFixed = fixedText(locale, cmpDecimals);
        const unitFor = (v: number): string => (unit === "pts" && Math.abs(v) === 1 ? "pt" : unit);
        const pointsText = (v: number): string => {
            const r = Math.abs(roundTo(v, cmpDecimals));
            return `${cmpFixed(r)}${unit ? " " + unitFor(r) : ""}`;
        };
        const labels = (s.gaugeCard.labels.value || "").split(";").map(t => t.trim());
        const groupLabel: Record<GroupKey, string> = {
            detractors: s.compositionCard.detractorLabel.value || "Detratores",
            passives: s.compositionCard.passiveLabel.value || "Neutros",
            promoters: s.compositionCard.promoterLabel.value || "Promotores"
        };
        const groupColor: Record<GroupKey, string> = {
            detractors: s.compositionCard.detractorColor.value.value,
            passives: s.compositionCard.passiveColor.value.value,
            promoters: s.compositionCard.promoterColor.value.value
        };
        const tone = (delta: number | null): { color: string; background: string; text: string } => {
            const d = directionOf(delta === null ? null : roundTo(delta, cmpDecimals));
            const base = d > 0 ? s.comparisonsCard.goodColor.value.value : d < 0 ? s.comparisonsCard.badColor.value.value : s.comparisonsCard.neutralColor.value.value;
            const background = cfg.hc.on ? cfg.hc.background : mix(base, surface, 0.88);
            return { color: base, background, text: cfg.hc.on ? cfg.hc.foreground : ensureContrast(base, background) };
        };

        // ---- número principal: último período com respostas (padrão) ou todo o período
        const periodStats = data.periods.map(p => computeStats(data, p.cells, rules));
        const overallStats = data.overall ? computeStats(data, data.overall, rules) : null;
        let heroIndex = -1;
        if (data.hasPeriod && (enumValue(s.scoreCard.heroPoint) !== "total" || !overallStats)) {
            for (let i = periodStats.length - 1; i >= 0; i--) {
                if (periodStats[i].nps !== null) {
                    heroIndex = i;
                    break;
                }
            }
        }
        const hero: NpsStats | null = heroIndex >= 0 ? periodStats[heroIndex] : overallStats ?? periodStats[periodStats.length - 1] ?? null;
        const value = hero?.nps ?? null;
        const caption = heroIndex >= 0 ? data.periods[heroIndex].label : null;

        let zone: NpsView["zone"] = null;
        if (value !== null) {
            const index = zoneOf(roundTo(value, decimals), zones);
            const color = cfg.gauge.colors[Math.min(index, cfg.gauge.colors.length - 1)];
            const background = cfg.hc.on ? cfg.hc.background : mix(color, surface, 0.86);
            zone = {
                index, name: labels[index] || "", color: cfg.hc.on ? cfg.hc.foreground : color, background,
                text: cfg.hc.on ? cfg.hc.foreground : ensureContrast(color, background)
            };
            if (!zone.name) {
                zone = { ...zone, name: `${strings("Zone")} ${index + 1}` };
            }
        }

        // ---- comparações: pílulas e a trilha no medidor
        const sources = data.sources;
        const pills: Pill[] = [];
        let movement: NpsView["movement"] = null;
        const comparisonLabel = (c: NpsStats["comparisons"][number]): string => c.text ?? (s.comparisonsCard.prefix.value ?? "") + sources[c.source].displayName;
        if (hero && value !== null) {
            for (const c of hero.comparisons) {
                if (c.delta === null || c.value === null) {
                    continue;
                }
                const t = tone(c.delta);
                const d = directionOf(roundTo(c.delta, cmpDecimals));
                const label = comparisonLabel(c);
                if (s.comparisonsCard.show.value) {
                    pills.push({
                        text: `${arrowOf(d)} ${pointsText(c.delta)} ${label}`.trim(),
                        color: t.text, background: t.background, outline: cfg.hc.on,
                        aria: `${directionWord(d)} de ${pointsText(c.delta)} ${label}`
                    });
                }
                if (!movement && s.gaugeCard.showMovement.value) {
                    movement = { from: c.value, color: cfg.hc.on ? cfg.hc.foreground : t.color };
                }
            }
            if (hero.target !== null) {
                const gap = roundTo(hero.target, decimals) - roundTo(value, decimals);
                const targetText = scaleText(roundTo(hero.target, decimals));
                pills.push({
                    text: gap <= 0 ? strings("Target_Hit", targetText) : strings("Target_Gap", targetText, pointsText(gap)),
                    color: cfg.text, background: cfg.hc.on ? cfg.hc.foreground : mix(cfg.muted, surface, 0.6), outline: true,
                    aria: gap <= 0 ? strings("Target_Hit", targetText) : strings("Target_Gap", targetText, pointsText(gap))
                });
            }
        }

        // ---- dicas
        const exact = (source: DataViewMetadataColumn) => numberText(source.format, "none", -1, locale, undefined, "—");
        const statItems = (st: NpsStats, header: string | null, withComparisons: boolean): VisualTooltipDataItem[] => {
            const items: VisualTooltipDataItem[] = [];
            if (st.nps !== null) {
                const z = zoneOf(roundTo(st.nps, decimals), zones);
                items.push({ displayName: "NPS", value: numberOf(st.nps) });
                items.push({ displayName: strings("Zone"), value: labels[z] || `${strings("Zone")} ${z + 1}`, color: cfg.gauge.colors[Math.min(z, cfg.gauge.colors.length - 1)] });
            }
            if (st.shares) {
                const shares = st.shares;
                const rounded = roundShares(GROUPS.map(g => shares[g]), pctDecimals);
                GROUPS.forEach((g, k) => {
                    const n = st.counts ? ` (${count(st.counts[g])})` : "";
                    items.push({ displayName: groupLabel[g], value: pct(rounded[k]) + n, color: groupColor[g] });
                });
            }
            if (st.responses !== null) {
                items.push({ displayName: strings("Responses"), value: count(st.responses) });
            }
            if (st.margin !== null) {
                items.push({ displayName: strings("Margin_Label"), value: "± " + pointsText(st.margin) });
            }
            if (withComparisons) {
                for (const c of st.comparisons) {
                    if (c.value !== null) {
                        const delta = c.delta === null ? "" : ` (${c.delta > 0 ? "+" : c.delta < 0 ? MINUS : ""}${pointsText(c.delta)})`;
                        items.push({ displayName: sources[c.source].displayName, value: numberOf(c.value) + delta });
                    }
                }
                if (st.target !== null) {
                    items.push({ displayName: strings("Target"), value: numberOf(st.target) });
                }
            }
            data.roles.tooltips.forEach((m, k) => items.push({ displayName: sources[m].displayName, value: exact(sources[m])(st.tips[k]) }));
            if (items.length && header) {
                items[0].header = header;
            }
            return items;
        };

        const title = hero?.title ?? overallStats?.title ?? s.headerCard.text.value ?? "";
        const heroItem: Item = {
            tooltip: () => (hero ? statItems(hero, caption ?? title ?? null, true) : []),
            ids: () => (heroIndex >= 0 ? [this.periodId(heroIndex)] : []),
            menu: e => this.selection.contextMenu(heroIndex >= 0 ? this.periodId(heroIndex) : undefined, e),
            aria: value === null ? strings("No_Data") : strings("Aria_Summary", numberOf(value), zone?.name ?? "")
        };

        // ---- composição
        let comp: NpsView["comp"] = null;
        if (hero?.shares && s.compositionCard.show.value) {
            const shares = hero.shares;
            // % da legenda somando 100% (maior resto).
            const rounded = roundShares(GROUPS.map(g => shares[g]), pctDecimals);
            const shown = (g: GroupKey): number => rounded[GROUPS.indexOf(g)];
            const segments: Segment[] = GROUPS.map(g => ({
                key: g,
                label: groupLabel[g],
                share: shares[g],
                pctText: pct(shown(g)),
                countText: s.compositionCard.showCounts.value && hero.counts ? `(${count(hero.counts[g])})` : null,
                color: groupColor[g]
            }));
            const members = (g: GroupKey): ScoreMember[] => (data.hasScore && data.roles.responses !== undefined
                ? data.scores.filter(m => m.score !== null && (m.score >= rules.promoterMin ? "promoters" : m.score <= rules.detractorMax ? "detractors" : "passives") === g)
                : []);
            const items: Item[] = GROUPS.map((g, k) => {
                const ids = (): ISelectionId[] => members(g).map(m => this.scoreId(m));
                const header = groupLabel[g];
                return {
                    tooltip: () => {
                        const list: VisualTooltipDataItem[] = [{ displayName: header, value: pct(shown(g)), color: groupColor[g], header: caption ?? undefined }];
                        if (hero.counts) {
                            list.push({ displayName: strings("Responses"), value: count(hero.counts[g]) });
                        }
                        return list;
                    },
                    ids,
                    select: members(g).length ? multi => this.selection.select(ids(), multi) : undefined,
                    selected: () => members(g).length > 0 && members(g).every(m => this.selection.isSelected(this.scoreId(m))),
                    menu: e => this.selection.contextMenu(ids()[0], e),
                    aria: `${header}: ${segments[k].pctText}`
                };
            });
            let formula: string | null = null;
            const computed = hero.computed;
            if (s.compositionCard.showFormula.value && computed !== null && (data.roles.nps === undefined || value === null || Math.abs(value - computed) < 1)) {
                // A conta fecha com o número mostrado (com mais casas, se as % da legenda não fecharem).
                const parts = formulaParts(shares.promoters, shares.detractors,
                    { promoters: shown("promoters"), detractors: shown("detractors") }, computed, pctDecimals, decimals);
                const fpct = parts.decimals === pctDecimals ? pct : percentText(locale, parts.decimals);
                formula = strings("Formula",
                    `${fpct(parts.promoters)} ${groupLabel.promoters.toLocaleLowerCase(locale)}`,
                    `${fpct(parts.detractors)} ${groupLabel.detractors.toLocaleLowerCase(locale)}`,
                    numberOf(computed));
            }
            comp = { segments, formula, items };
        }

        // ---- tendência (sem os períodos vazios das pontas: ex.: meses do calendário fora da janela)
        let trend: NpsView["trend"] = null;
        const firstWith = periodStats.findIndex(p => p.nps !== null);
        let lastWith = -1;
        periodStats.forEach((p, i) => (lastWith = p.nps !== null ? i : lastWith));
        if (data.hasPeriod && s.trendCard.show.value && firstWith >= 0 && lastWith - firstWith >= 1) {
            const span = data.periods.slice(firstWith, lastWith + 1);
            const at = (j: number): number => firstWith + j;
            const points: TrendPoint[] = span.map((p, j) => {
                const st = periodStats[at(j)];
                const m = st.margin;
                return {
                    label: p.label,
                    short: p.path[p.path.length - 1] ?? p.label,
                    value: st.nps,
                    lo: st.nps !== null && m !== null ? st.nps - m : null,
                    hi: st.nps !== null && m !== null ? st.nps + m : null
                };
            });
            const target = s.trendCard.showTarget.value ? (hero?.target ?? null) : null;
            const domain = trendDomain(points.map(p => p.value), [target], zones, enumValue(s.trendCard.scale) === "full");
            const items: Item[] = span.map((p, j) => {
                const i = at(j);
                return {
                    tooltip: () => statItems(periodStats[i], p.label, true),
                    ids: () => [this.periodId(i)],
                    select: multi => this.selection.select(this.periodId(i), multi),
                    selected: () => this.selection.isSelected(this.periodId(i)),
                    menu: e => this.selection.contextMenu(this.periodId(i), e),
                    aria: periodStats[i].nps === null ? `${p.label}: —` : `${p.label}: NPS ${numberOf(periodStats[i].nps!)}`
                };
            });
            trend = { points, domain, target, items, selected: j => this.selection.isSelected(this.periodId(at(j))) };
        }

        // ---- distribuição das notas
        let dist: NpsView["dist"] = null;
        if (hero?.distribution && hero.distribution.length && s.distributionCard.show.value) {
            const scoreWord = strings("Score");
            const barsData = hero.distribution;
            const bars: Bar[] = barsData.map(b => ({
                label: String(b.member.score),
                share: b.share,
                pctText: b.share === null ? "" : percentText(locale, 0)(b.share),
                color: groupColor[b.group],
                group: b.group
            }));
            const items: Item[] = barsData.map(b => ({
                tooltip: () => {
                    const list: VisualTooltipDataItem[] = [
                        { displayName: strings("Responses"), value: b.count === null ? "—" : count(b.count), header: `${scoreWord} ${b.member.label}${caption ? " · " + caption : ""}` },
                        { displayName: groupLabel[b.group], value: b.share === null ? "—" : pct(b.share), color: groupColor[b.group] }
                    ];
                    return list;
                },
                ids: () => [this.scoreId(b.member)],
                select: multi => this.selection.select(this.scoreId(b.member), multi),
                selected: () => this.selection.isSelected(this.scoreId(b.member)),
                menu: e => this.selection.contextMenu(this.scoreId(b.member), e),
                aria: `${scoreWord} ${b.member.label}: ${b.count === null ? "—" : count(b.count)} (${b.share === null ? "—" : pct(b.share)})`
            }));
            dist = { bars, items, selected: i => this.selection.isSelected(this.scoreId(barsData[i].member)) };
        }

        // ---- rodapé
        const f = s.footerCard;
        const info: string[] = [];
        const n = hero?.responses ?? null;
        if (f.showResponses.value && n !== null) {
            info.push(strings(n === 1 ? "Responses_One" : "Responses_Many", count(n)));
        }
        if (f.showMargin.value && hero?.margin !== null && hero?.margin !== undefined) {
            info.push(strings("Margin", pointsText(hero.margin)));
        }
        if (data.truncated) {
            info.push(strings("Note_Truncated", MAX_PERIODS));
        }
        const minN = Math.max(0, Math.round(f.minResponses.value));
        const warn = n !== null && n > 0 && n < minN ? strings("Low_Sample") : null;
        const linkText = (f.text.value || "").trim();
        const url = (f.url.value || "").trim();
        const footer = info.length || warn || linkText
            ? { info: info.join(" · "), warn, link: linkText || null, openLink: () => (url ? this.host.launchUrl(url) : undefined), url: !!url }
            : null;

        const aria = [title, heroItem.aria, ...pills.map(p => p.aria)].filter(Boolean).join(". ");
        return {
            title,
            caption,
            value,
            numberText: numberOf,
            scaleText,
            zone,
            noData: value === null ? strings("No_Data") : null,
            pills,
            movement,
            target: hero?.target ?? null,
            targetLabel: strings("Target"),
            hero: heroItem,
            comp,
            trend,
            dist,
            footer,
            hasSelection: this.selection.hasSelection,
            aria,
            strings
        };
    }

    private config(): NpsConfig {
        const s = this.formattingSettings;
        const g = s.generalCard;
        const hc = contrastColors(this.host.colorPalette);
        const fg = hc.foreground;
        const gauge = s.gaugeCard;
        const style = enumValue(gauge.style);
        return {
            font: g.fontFamily.value,
            text: hc.on ? fg : g.textColor.value.value,
            muted: hc.on ? fg : g.mutedColor.value.value,
            surface: hc.on ? hc.background : g.background.value.value,
            grid: hc.on ? fg : this.preset.grid,
            card: {
                padding: clamp(g.padding.value, 0, 80),
                radius: clamp(g.radius.value, 0, 60),
                borderWidth: hc.on ? 1 : clamp(g.borderWidth.value, 0, 10),
                borderColor: hc.on ? fg : g.borderColor.value.value,
                shadow: g.shadow.value,
                accent: g.accentBar.value ? (hc.on ? fg : g.accentColor.value.value) : null
            },
            header: {
                fontSize: clamp(s.headerCard.fontSize.value, 6, 40),
                bold: s.headerCard.bold.value,
                uppercase: s.headerCard.uppercase.value,
                color: hc.on ? fg : s.headerCard.color.value.value
            },
            score: {
                fontSize: clamp(s.scoreCard.fontSize.value, 0, 160),
                color: hc.on ? fg : s.scoreCard.color.value.value,
                showBadge: s.scoreCard.showBadge.value
            },
            gauge: {
                style: style === "arc" || style === "band" || style === "none" ? style : "auto",
                equal: enumValue(gauge.scale) === "equal",
                zones: this.zones(),
                colors: [gauge.zone1, gauge.zone2, gauge.zone3, gauge.zone4, gauge.zone5].map(c => c.value.value),
                mode: enumValue(gauge.colorMode) === "zones" ? "zones" : enumValue(gauge.colorMode) === "full" ? "full" : "progress",
                track: hc.on ? hc.background : gauge.trackColor.value.value,
                showScale: gauge.showScale.value,
                thickness: clamp(gauge.thickness.value, 0, 60),
                targetColor: gauge.targetColor.value.value
            },
            pills: { fontSize: clamp(s.comparisonsCard.fontSize.value, 6, 30) },
            trend: {
                color: s.trendCard.color.value.value,
                lineWidth: clamp(s.trendCard.lineWidth.value, 1, 6),
                bands: s.trendCard.showBands.value,
                uncertainty: s.trendCard.showUncertainty.value,
                target: s.trendCard.showTarget.value,
                last: s.trendCard.showLast.value
            },
            dist: { labels: s.distributionCard.showLabels.value },
            footer: {
                fontSize: clamp(s.footerCard.fontSize.value, 6, 30),
                color: hc.on ? fg : s.footerCard.color.value.value
            },
            hc
        };
    }

    // ------------------------------------------------------------------ painel de formatação

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        const s = this.formattingSettings;
        const data = this.data;
        const g = s.gaugeCard;
        const hasGauge = enumValue(g.style) !== "none";
        [g.scale, g.min, g.max, g.thresholds, g.labels, g.zone1, g.zone2, g.zone3, g.zone4, g.zone5, g.colorMode, g.trackColor, g.showScale, g.thickness, g.showMovement, g.targetColor]
            .forEach(slice => (slice.visible = hasGauge));
        const zoneCount = this.zones().bounds.length + 1;
        [g.zone1, g.zone2, g.zone3, g.zone4, g.zone5].forEach((slice, i) => (slice.visible = hasGauge && i < Math.max(zoneCount, 1)));
        g.trackColor.visible = hasGauge && enumValue(g.colorMode) !== "zones" && enumValue(g.colorMode) !== "full";
        s.generalCard.accentColor.visible = s.generalCard.accentBar.value;
        s.scoreCard.heroPoint.visible = !data || data.hasPeriod;
        const c = s.compositionCard;
        const scoreMode = !data || (data.hasScore && data.roles.responses !== undefined);
        c.promoterMin.visible = c.detractorMax.visible = scoreMode;
        [c.detractorLabel, c.passiveLabel, c.promoterLabel, c.detractorColor, c.passiveColor, c.promoterColor, c.decimals, c.showFormula, c.showCounts]
            .forEach(slice => (slice.visible = c.show.value));
        const cmp = s.comparisonsCard;
        [cmp.prefix, cmp.unit, cmp.decimals, cmp.fontSize, cmp.goodColor, cmp.badColor, cmp.neutralColor].forEach(slice => (slice.visible = cmp.show.value));
        s.trendCard.visible = !data || data.hasPeriod;
        const t = s.trendCard;
        [t.scale, t.color, t.lineWidth, t.showBands, t.showUncertainty, t.showTarget, t.showLast].forEach(slice => (slice.visible = t.show.value));
        s.distributionCard.visible = scoreMode;
        s.distributionCard.showLabels.visible = s.distributionCard.show.value;
        return this.formattingSettingsService.buildFormattingModel(s);
    }
}
