"use strict";

import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";

import { COCKPIT, PADRAO, PRESET_ITEMS, PresetColors } from "../../common/src/presets";

import FormattingSettingsCard = formattingSettings.SimpleCard;
import FormattingSettingsSlice = formattingSettings.Slice;
import FormattingSettingsModel = formattingSettings.Model;

export const FONT = "\"Segoe UI\", wf_segoe-ui_normal, helvetica, arial, sans-serif";

/**
 * Cores próprias do NPS em cada paleta. Validadas para daltonismo (faixas vizinhas e promotores × detratores):
 * na Padrão, vermelho e âmbar para as faixas ruins e dois azuis para as boas (o par laranja × azul
 * se distingue em todos os tipos de daltonismo); na Cockpit, os verdes do mockup, com o verde-claro
 * clareado para não se confundir com o âmbar.
 */
export interface NpsColors extends PresetColors {
    zone1: string;
    zone2: string;
    zone3: string;
    zone4: string;
    zone5: string;
    detractor: string;
    passive: string;
    promoter: string;
}

const NPS_PADRAO = {
    zone1: "#C9473D", zone2: "#E9A23B", zone3: "#4DAEE6", zone4: "#1F69A6", zone5: "#16507F",
    detractor: "#C9473D", passive: "#AAB6C2", promoter: "#1F69A6"
};
const NPS_COCKPIT = {
    zone1: "#D64545", zone2: "#E8A33A", zone3: "#86C98F", zone4: "#1A8A57", zone5: "#11663F",
    detractor: "#D64545", passive: "#AAB6C2", promoter: "#1A8A57"
};

export function npsColors(name: string, base?: PresetColors): NpsColors {
    if (name === "cockpit") {
        return { ...(base || COCKPIT), ...NPS_COCKPIT };
    }
    return { ...(base || PADRAO), ...NPS_PADRAO };
}

const DEFAULTS = npsColors("padrao");

const enumItems = (...pairs: Array<[string, string]>): powerbi.IEnumMember[] =>
    pairs.map(([value, displayName]) => ({ value, displayName }));

/** Cores que acompanham a paleta escolhida (enquanto não forem trocadas no painel). */
const PRESET_KEYS = new WeakMap<FormattingSettingsSlice, keyof NpsColors>();

const pcolor = (name: string, displayName: string, key: keyof NpsColors): formattingSettings.ColorPicker => {
    const slice = new formattingSettings.ColorPicker({ name, displayName, value: { value: DEFAULTS[key] as string } });
    PRESET_KEYS.set(slice, key);
    return slice;
};
const num = (name: string, displayName: string, value: number): formattingSettings.NumUpDown =>
    new formattingSettings.NumUpDown({ name, displayName, value });
const toggle = (name: string, displayName: string, value: boolean): formattingSettings.ToggleSwitch =>
    new formattingSettings.ToggleSwitch({ name, displayName, value });
const dropdown = (name: string, displayName: string, items: powerbi.IEnumMember[], index = 0): formattingSettings.ItemDropdown =>
    new formattingSettings.ItemDropdown({ name, displayName, items, value: items[index] });
const text = (name: string, displayName: string, value = "", placeholder = ""): formattingSettings.TextInput =>
    new formattingSettings.TextInput({ name, displayName, value, placeholder });

export const HERO_ITEMS = enumItems(["last", "Último período com respostas"], ["total", "Todo o período (todas as respostas)"]);
export const GAUGE_ITEMS = enumItems(["auto", "Automático"], ["arc", "Arco"], ["band", "Faixa horizontal"], ["none", "Sem medidor"]);
export const COLOR_MODE_ITEMS = enumItems(
    ["progress", "Progresso na cor da faixa atual"], ["zones", "Faixas, coloridas até o valor"], ["full", "Faixas inteiras coloridas"]
);
export const SCALE_ITEMS = enumItems(["linear", "Proporcional ao valor"], ["equal", "Faixas do mesmo tamanho"]);
export const TREND_SCALE_ITEMS = enumItems(["auto", "Ajustada aos dados"], ["full", "Escala inteira do medidor"]);

class GeneralCard extends FormattingSettingsCard {
    preset = dropdown("preset", "Paleta", enumItems(...PRESET_ITEMS), 0);
    fontFamily = new formattingSettings.FontPicker({ name: "fontFamily", displayName: "Fonte", value: FONT });
    textColor = pcolor("textColor", "Cor do texto", "text");
    mutedColor = pcolor("mutedColor", "Cor do texto secundário", "muted");
    background = pcolor("background", "Cor de fundo", "surface");
    padding = num("padding", "Margem interna (px)", 16);
    radius = num("radius", "Arredondamento (px)", 14);
    borderWidth = num("borderWidth", "Espessura da borda (px)", 1);
    borderColor = pcolor("borderColor", "Cor da borda", "border");
    shadow = toggle("shadow", "Sombra", true);
    accentBar = toggle("accentBar", "Barra de destaque à esquerda", false);
    accentColor = pcolor("accentColor", "Cor da barra de destaque", "accent");

    name = "general";
    displayName = "Geral";
    slices: FormattingSettingsSlice[] = [
        this.preset, this.fontFamily, this.textColor, this.mutedColor, this.background, this.padding, this.radius,
        this.borderWidth, this.borderColor, this.shadow, this.accentBar, this.accentColor
    ];
}

class HeaderCard extends FormattingSettingsCard {
    text = text("text", "Título", "", "Ex.: NPS · Índice de Satisfação");
    fontSize = num("fontSize", "Tamanho da fonte", 13);
    bold = toggle("bold", "Negrito", true);
    uppercase = toggle("uppercase", "Maiúsculas", false);
    color = pcolor("color", "Cor", "text");

    name = "header";
    displayName = "Cabeçalho";
    slices: FormattingSettingsSlice[] = [this.text, this.fontSize, this.bold, this.uppercase, this.color];
}

class ScoreCard extends FormattingSettingsCard {
    heroPoint = dropdown("heroPoint", "Número principal com Período", HERO_ITEMS, 0);
    fontSize = num("fontSize", "Tamanho da fonte (0 = automático)", 0);
    decimals = num("decimals", "Casas decimais", 0);
    plusSign = toggle("plusSign", "Sinal + nos positivos", false);
    color = pcolor("color", "Cor", "text");
    showBadge = toggle("showBadge", "Nome da faixa (selo)", true);

    name = "score";
    displayName = "Número";
    slices: FormattingSettingsSlice[] = [this.heroPoint, this.fontSize, this.decimals, this.plusSign, this.color, this.showBadge];
}

class GaugeCard extends FormattingSettingsCard {
    style = dropdown("style", "Medidor", GAUGE_ITEMS, 0);
    scale = dropdown("scale", "Escala", SCALE_ITEMS, 0);
    min = num("min", "Mínimo da escala", -100);
    max = num("max", "Máximo da escala", 100);
    thresholds = text("thresholds", "Limites das faixas (separados por ;)", "0;50;75");
    labels = text("labels", "Nomes das faixas (um a mais que os limites)", "Crítica;Aperfeiçoamento;Qualidade;Excelência");
    zone1 = pcolor("zone1", "Cor da faixa 1", "zone1");
    zone2 = pcolor("zone2", "Cor da faixa 2", "zone2");
    zone3 = pcolor("zone3", "Cor da faixa 3", "zone3");
    zone4 = pcolor("zone4", "Cor da faixa 4", "zone4");
    zone5 = pcolor("zone5", "Cor da faixa 5", "zone5");
    colorMode = dropdown("colorMode", "Cores do medidor", COLOR_MODE_ITEMS, 0);
    trackColor = pcolor("trackColor", "Cor do trilho (modo progresso)", "grid");
    showScale = toggle("showScale", "Números da escala", true);
    thickness = num("thickness", "Espessura (px, 0 = automática)", 0);
    showMovement = toggle("showMovement", "Trilha da variação (1ª comparação)", true);
    targetColor = pcolor("targetColor", "Cor da meta", "text");

    name = "gauge";
    displayName = "Medidor de faixas";
    slices: FormattingSettingsSlice[] = [
        this.style, this.scale, this.min, this.max, this.thresholds, this.labels, this.zone1, this.zone2, this.zone3, this.zone4,
        this.zone5, this.colorMode, this.trackColor, this.showScale, this.thickness, this.showMovement, this.targetColor
    ];
}

class CompositionCard extends FormattingSettingsCard {
    show = toggle("show", "Mostrar", true);
    promoterMin = num("promoterMin", "Promotor a partir da nota", 9);
    detractorMax = num("detractorMax", "Detrator até a nota", 6);
    detractorLabel = text("detractorLabel", "Nome dos detratores", "Detratores");
    passiveLabel = text("passiveLabel", "Nome dos neutros", "Neutros");
    promoterLabel = text("promoterLabel", "Nome dos promotores", "Promotores");
    detractorColor = pcolor("detractorColor", "Cor dos detratores", "detractor");
    passiveColor = pcolor("passiveColor", "Cor dos neutros", "passive");
    promoterColor = pcolor("promoterColor", "Cor dos promotores", "promoter");
    decimals = num("decimals", "Casas decimais das %", 0);
    showFormula = toggle("showFormula", "Mostrar a conta (% promotores − % detratores)", true);
    showCounts = toggle("showCounts", "Mostrar as quantidades", false);

    name = "composition";
    displayName = "Composição";
    slices: FormattingSettingsSlice[] = [
        this.show, this.promoterMin, this.detractorMax, this.detractorLabel, this.passiveLabel, this.promoterLabel,
        this.detractorColor, this.passiveColor, this.promoterColor, this.decimals, this.showFormula, this.showCounts
    ];
}

class ComparisonsCard extends FormattingSettingsCard {
    show = toggle("show", "Mostrar", true);
    prefix = text("prefix", "Prefixo do texto", "vs ", "Usado quando não há Texto da comparação");
    unit = text("unit", "Unidade", "pts");
    decimals = num("decimals", "Casas decimais", 0);
    fontSize = num("fontSize", "Tamanho da fonte", 11);
    goodColor = pcolor("goodColor", "Cor quando sobe", "good");
    badColor = pcolor("badColor", "Cor quando cai", "bad");
    neutralColor = pcolor("neutralColor", "Cor quando fica igual", "neutral");

    name = "comparisons";
    displayName = "Comparações";
    slices: FormattingSettingsSlice[] = [
        this.show, this.prefix, this.unit, this.decimals, this.fontSize, this.goodColor, this.badColor, this.neutralColor
    ];
}

class TrendCard extends FormattingSettingsCard {
    show = toggle("show", "Mostrar", true);
    scale = dropdown("scale", "Escala", TREND_SCALE_ITEMS, 0);
    color = pcolor("color", "Cor da linha", "mark");
    lineWidth = num("lineWidth", "Espessura da linha (px)", 2);
    showBands = toggle("showBands", "Régua das faixas no eixo", true);
    showUncertainty = toggle("showUncertainty", "Margem de erro (sombra)", true);
    showTarget = toggle("showTarget", "Linha da meta", true);
    showLast = toggle("showLast", "Valor do último ponto", true);

    name = "trend";
    displayName = "Tendência";
    slices: FormattingSettingsSlice[] = [
        this.show, this.scale, this.color, this.lineWidth, this.showBands, this.showUncertainty, this.showTarget, this.showLast
    ];
}

class DistributionCard extends FormattingSettingsCard {
    show = toggle("show", "Mostrar", true);
    showLabels = toggle("showLabels", "% sobre as colunas", true);

    name = "distribution";
    displayName = "Distribuição das notas";
    slices: FormattingSettingsSlice[] = [this.show, this.showLabels];
}

class FooterCard extends FormattingSettingsCard {
    showResponses = toggle("showResponses", "Número de respostas", true);
    showMargin = toggle("showMargin", "Margem de erro (95%)", true);
    minResponses = num("minResponses", "Avisar com menos respostas que", 30);
    text = text("text", "Texto do link", "", "Ex.: ↗ Detalhes: NPS – acompanhamento");
    url = text("url", "Link (abre numa nova aba)", "", "https://…");
    fontSize = num("fontSize", "Tamanho da fonte", 11);
    color = pcolor("color", "Cor", "muted");

    name = "footer";
    displayName = "Rodapé";
    slices: FormattingSettingsSlice[] = [
        this.showResponses, this.showMargin, this.minResponses, this.text, this.url, this.fontSize, this.color
    ];
}

export class VisualFormattingSettingsModel extends FormattingSettingsModel {
    generalCard = new GeneralCard();
    headerCard = new HeaderCard();
    scoreCard = new ScoreCard();
    gaugeCard = new GaugeCard();
    compositionCard = new CompositionCard();
    comparisonsCard = new ComparisonsCard();
    trendCard = new TrendCard();
    distributionCard = new DistributionCard();
    footerCard = new FooterCard();

    cards: Array<formattingSettings.Cards> = [
        this.generalCard, this.headerCard, this.scoreCard, this.gaugeCard, this.compositionCard, this.comparisonsCard,
        this.trendCard, this.distributionCard, this.footerCard
    ];
}

export const enumValue = (slice: formattingSettings.ItemDropdown): string => String(slice.value?.value ?? "");

/**
 * Cores da paleta escolhida: cada cor que acompanha a paleta e não foi trocada no painel
 * (sem valor salvo no relatório) assume a cor da paleta.
 */
export function applyPreset(model: VisualFormattingSettingsModel, objects: powerbi.DataViewObjects | undefined, preset: NpsColors): void {
    for (const card of model.cards) {
        for (const slice of (card as FormattingSettingsCard).slices || []) {
            const key = PRESET_KEYS.get(slice);
            if (key && objects?.[card.name]?.[slice.name] === undefined) {
                (slice as formattingSettings.ColorPicker).value = { value: preset[key] as string };
            }
        }
    }
}
