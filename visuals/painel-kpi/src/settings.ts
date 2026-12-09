"use strict";

import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";

import { UNIT_ITEMS } from "../../common/src/numbers";
import { PADRAO, PRESET_ITEMS, PresetColors } from "../../common/src/presets";

import FormattingSettingsCard = formattingSettings.SimpleCard;
import FormattingSettingsSlice = formattingSettings.Slice;
import FormattingSettingsModel = formattingSettings.Model;

export const FONT = "\"Segoe UI\", wf_segoe-ui_normal, helvetica, arial, sans-serif";

const enumItems = (...pairs: Array<[string, string]>): powerbi.IEnumMember[] =>
    pairs.map(([value, displayName]) => ({ value, displayName }));

/** Cores que acompanham a paleta escolhida (enquanto não forem trocadas no painel). */
const PRESET_KEYS = new WeakMap<FormattingSettingsSlice, keyof PresetColors>();

const pcolor = (name: string, displayName: string, key: keyof PresetColors): formattingSettings.ColorPicker => {
    const slice = new formattingSettings.ColorPicker({ name, displayName, value: { value: PADRAO[key] as string } });
    PRESET_KEYS.set(slice, key);
    return slice;
};
const color = (name: string, displayName: string, value: string): formattingSettings.ColorPicker =>
    new formattingSettings.ColorPicker({ name, displayName, value: { value } });
const num = (name: string, displayName: string, value: number, description?: string): formattingSettings.NumUpDown =>
    new formattingSettings.NumUpDown({ name, displayName, value, description });
const toggle = (name: string, displayName: string, value: boolean): formattingSettings.ToggleSwitch =>
    new formattingSettings.ToggleSwitch({ name, displayName, value });
const dropdown = (name: string, displayName: string, items: powerbi.IEnumMember[], index = 0): formattingSettings.ItemDropdown =>
    new formattingSettings.ItemDropdown({ name, displayName, items, value: items[index] });
const text = (name: string, displayName: string, value = "", placeholder = ""): formattingSettings.TextInput =>
    new formattingSettings.TextInput({ name, displayName, value, placeholder });

export const ACCENT_BAR_ITEMS = enumItems(["none", "Nenhuma"], ["panel", "No painel"], ["blocks", "Em cada bloco"]);
export const BLOCK_STYLE_ITEMS = enumItems(["tiles", "Blocos com fundo"], ["plain", "Sem fundo, com divisória"]);
export const ALIGN_ITEMS = enumItems(["left", "Esquerda"], ["center", "Centro"]);
export const PILL_ITEMS = enumItems(["pill", "Pílula colorida"], ["text", "Texto colorido"]);
export const SPARK_ITEMS = enumItems(["area", "Área"], ["line", "Linha"], ["columns", "Colunas"]);
export const AGGREGATION_ITEMS = enumItems(
    ["last", "Último ponto preenchido"], ["sum", "Soma dos pontos"], ["avg", "Média dos pontos"]
);
export const POLARITY_ITEMS = enumItems(["higher", "Maior é melhor"], ["lower", "Menor é melhor"], ["neutral", "Neutro (sem cor)"]);
export const COMP_POLARITY_ITEMS = enumItems(
    ["inherit", "Igual ao bloco"], ["higher", "Maior é melhor"], ["lower", "Menor é melhor"], ["neutral", "Neutro (sem cor)"]
);
export const DISPLAY_ITEMS = enumItems(
    ["auto", "Automático"], ["number", "Só o número"], ["sparkline", "Número e minigráfico"], ["gauge", "Medidor de faixas"]
);
export const CALC_ITEMS = enumItems(
    ["pct", "Variação %"], ["diff", "Diferença"], ["pts", "Diferença em pontos (pts / p.p.)"],
    ["givenPct", "O campo já é a variação (%)"], ["givenValue", "O campo já é a diferença"]
);
const SECOND_PAIRS: Array<[string, string]> = [
    ["none", "Nada"], ["diff", "Diferença"], ["pct", "Variação %"], ["pts", "Diferença em pontos (pts / p.p.)"]
];
/** Segundo número da pílula, entre parênteses (ex.: ▼ 31,6% (−75)). */
export const SECOND_ITEMS = enumItems(...SECOND_PAIRS);
export const COMP_SECOND_ITEMS = enumItems(["inherit", "Igual ao card Comparações"], ...SECOND_PAIRS);
export const BLOCK_NUMBER_VALUES = ["auto", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];

class PanelCard extends FormattingSettingsCard {
    preset = dropdown("preset", "Paleta", enumItems(...PRESET_ITEMS), 0);
    columns = num("columns", "Colunas (0 = automático)", 0, "Automático: cabem quantos blocos a largura mínima permitir.");
    minBlockWidth = num("minBlockWidth", "Largura mínima do bloco (px)", 150);
    gap = num("gap", "Espaço entre blocos (px)", 12);
    padding = num("padding", "Margem interna (px)", 16);
    background = pcolor("background", "Cor de fundo", "surface");
    radius = num("radius", "Arredondamento (px)", 14);
    borderWidth = num("borderWidth", "Espessura da borda (px)", 1);
    borderColor = pcolor("borderColor", "Cor da borda", "border");
    shadow = toggle("shadow", "Sombra", true);
    accentBar = dropdown("accentBar", "Barra de destaque à esquerda", ACCENT_BAR_ITEMS, 0);
    accentColor = pcolor("accentColor", "Cor da barra de destaque", "accent");
    accentWidth = num("accentWidth", "Espessura da barra de destaque (px)", 4);
    fontFamily = new formattingSettings.FontPicker({ name: "fontFamily", displayName: "Fonte", value: FONT });

    name = "panel";
    displayName = "Painel";
    slices: FormattingSettingsSlice[] = [
        this.preset, this.columns, this.minBlockWidth, this.gap, this.padding, this.background, this.radius,
        this.borderWidth, this.borderColor, this.shadow, this.accentBar, this.accentColor, this.accentWidth, this.fontFamily
    ];
}

class HeaderCard extends FormattingSettingsCard {
    show = toggle("show", "Mostrar", true);
    text = text("text", "Título", "", "Texto fixo (o campo Título dinâmico vale mais)");
    dot = toggle("dot", "Marcador antes do título", true);
    dotColor = pcolor("dotColor", "Cor do marcador", "accent");
    uppercase = toggle("uppercase", "Maiúsculas", true);
    fontSize = num("fontSize", "Tamanho da fonte", 12);
    color = pcolor("color", "Cor do texto", "text");
    tagText = text("tagText", "Etiqueta", "", "Ex.: prévia, mock, beta");
    tagBackground = pcolor("tagBackground", "Fundo da etiqueta", "tagBackground");
    tagColor = pcolor("tagColor", "Texto da etiqueta", "tagText");

    name = "header";
    displayName = "Cabeçalho";
    slices: FormattingSettingsSlice[] = [
        this.show, this.text, this.dot, this.dotColor, this.uppercase, this.fontSize, this.color,
        this.tagText, this.tagBackground, this.tagColor
    ];
}

class BlocksCard extends FormattingSettingsCard {
    style = dropdown("style", "Estilo", BLOCK_STYLE_ITEMS, 0);
    background = pcolor("background", "Fundo dos blocos", "panel");
    radius = num("radius", "Arredondamento dos blocos (px)", 10);
    dividerColor = pcolor("dividerColor", "Cor da divisória", "border");
    padding = num("padding", "Margem interna do bloco (px)", 12);
    align = dropdown("align", "Alinhamento", ALIGN_ITEMS, 0);
    labelSize = num("labelSize", "Tamanho do nome dos blocos", 12);
    labelColor = pcolor("labelColor", "Cor do nome do bloco", "muted");
    labelBold = toggle("labelBold", "Nome em negrito", false);

    name = "blocks";
    displayName = "Blocos";
    slices: FormattingSettingsSlice[] = [
        this.style, this.background, this.radius, this.dividerColor, this.padding, this.align,
        this.labelSize, this.labelColor, this.labelBold
    ];
}

class ValueCard extends FormattingSettingsCard {
    fontSize = num("fontSize", "Tamanho da fonte", 28);
    autoFit = toggle("autoFit", "Diminuir para caber", true);
    color = pcolor("color", "Cor", "text");
    bold = toggle("bold", "Negrito", true);
    units = dropdown("units", "Unidades de exibição", enumItems(...UNIT_ITEMS), 0);
    decimals = num("decimals", "Casas decimais (−1 = do formato)", -1);
    blank = text("blank", "Texto quando vazio", "—");

    name = "value";
    displayName = "Valor";
    slices: FormattingSettingsSlice[] = [this.fontSize, this.autoFit, this.color, this.bold, this.units, this.decimals, this.blank];
}

class DetailsCard extends FormattingSettingsCard {
    show = toggle("show", "Mostrar", true);
    fontSize = num("fontSize", "Tamanho da fonte", 11);
    color = pcolor("color", "Cor", "muted");
    separator = text("separator", "Separador", " · ");
    showName = toggle("showName", "Nome antes do número (Nome: valor)", true);

    name = "details";
    displayName = "Detalhes";
    slices: FormattingSettingsSlice[] = [this.show, this.fontSize, this.color, this.separator, this.showName];
}

class ComparisonsCard extends FormattingSettingsCard {
    show = toggle("show", "Mostrar", true);
    style = dropdown("style", "Estilo", PILL_ITEMS, 0);
    second = dropdown("second", "Entre parênteses (ex.: ▼ 31,6% (−75))", SECOND_ITEMS, 0);
    prefix = text("prefix", "Prefixo do texto", "vs ", "Usado quando não há Texto da comparação");
    refFormat = text("refFormat", "Formato do mês de referência", "MMM/yy", "Ex.: MMM/yy, MMMM yyyy (vazio = formato da medida)");
    pctDecimals = num("pctDecimals", "Casas decimais da variação %", 1);
    ptsDecimals = num("ptsDecimals", "Casas decimais dos pontos", 0);
    fontSize = num("fontSize", "Tamanho da fonte", 11);
    goodColor = pcolor("goodColor", "Cor quando é bom", "good");
    badColor = pcolor("badColor", "Cor quando é ruim", "bad");
    neutralColor = pcolor("neutralColor", "Cor neutra", "neutral");
    showBase = toggle("showBase", "Mostrar o valor comparado (ex.: 237)", false);

    name = "comparisons";
    displayName = "Comparações";
    slices: FormattingSettingsSlice[] = [
        this.show, this.style, this.second, this.prefix, this.refFormat, this.pctDecimals, this.ptsDecimals, this.fontSize,
        this.goodColor, this.badColor, this.neutralColor, this.showBase
    ];
}

class SparklineCard extends FormattingSettingsCard {
    type = dropdown("type", "Tipo", SPARK_ITEMS, 0);
    color = pcolor("color", "Cor", "spark");
    currentColor = pcolor("currentColor", "Cor do ponto atual", "text");
    height = num("height", "Altura mínima (px)", 36);
    lineWidth = num("lineWidth", "Espessura da linha (px)", 2);
    showMinMax = toggle("showMinMax", "Marcar mínimo e máximo", false);
    aggregation = dropdown("aggregation", "Número do bloco com Eixo", AGGREGATION_ITEMS, 0);

    name = "sparkline";
    displayName = "Minigráfico";
    slices: FormattingSettingsSlice[] = [
        this.type, this.color, this.currentColor, this.height, this.lineWidth, this.showMinMax, this.aggregation
    ];
}

/** Cores padrão das faixas do medidor (da pior para a melhor). */
const ZONE_COLORS = ["#D64545", "#E39B2D", "#5DB88E", "#1E8E5E", "#14663F", "#0E4D30"];
const ZONES = [1, 2, 3, 4, 5, 6];

class GaugeCard extends formattingSettings.CompositeCard {
    min = num("min", "Mínimo da escala", -100);
    max = num("max", "Máximo da escala", 100);
    count = num("count", "Quantidade de faixas (1 a 6)", 4);
    height = num("height", "Espessura da barra (px)", 10);
    markerColor = pcolor("markerColor", "Cor do marcador", "text");
    showScale = toggle("showScale", "Mostrar (mínimo, início de cada faixa, máximo)", true);
    scaleSize = num("scaleSize", "Tamanho", 10);
    scaleFamily = new formattingSettings.FontPicker({ name: "scaleFont", value: FONT });
    scaleBold = toggle("scaleBold", "Negrito", false);
    scaleItalic = toggle("scaleItalic", "Itálico", false);
    /** Fonte, tamanho, negrito e itálico dos números da escala numa linha só, como nos visuais nativos. */
    scaleFont = new formattingSettings.FontControl({
        name: "scaleFontControl", displayName: "Fonte",
        fontFamily: this.scaleFamily, fontSize: this.scaleSize, bold: this.scaleBold, italic: this.scaleItalic
    });
    scaleColor = pcolor("scaleColor", "Cor", "muted");
    showBadge = toggle("showBadge", "Mostrar ao lado do número", true);
    badgeSize = num("badgeSize", "Tamanho", 11);
    /** Nome, cor e início de cada faixa (a 1ª começa no mínimo). Os valores salvos são lidos em gaugeSetup. */
    names = ZONES.map(k => text("name" + k, "Nome"));
    colors = ZONES.map(k => color("zone" + k, "Cor", ZONE_COLORS[k - 1]));
    starts = ZONES.map(k => num("start" + k, "Começa em", 0, "A faixa vai deste valor até o começo da próxima (a última, até o máximo)."));

    zoneGroups = ZONES.map(k => new formattingSettings.Group({
        name: "gaugeZone" + k,
        displayName: "Faixa " + k,
        slices: k === 1 ? [this.names[0], this.colors[0]] : [this.names[k - 1], this.colors[k - 1], this.starts[k - 1]]
    }));

    name = "gauge";
    displayName = "Medidor de faixas";
    groups: formattingSettings.Group[] = [
        new formattingSettings.Group({
            name: "gaugeScale", displayName: "Escala e barra",
            slices: [this.min, this.max, this.count, this.height, this.markerColor]
        }),
        new formattingSettings.Group({
            name: "gaugeNumbers", displayName: "Números da escala",
            slices: [this.showScale, this.scaleFont, this.scaleColor]
        }),
        new formattingSettings.Group({
            name: "gaugeBadge", displayName: "Nome da faixa",
            slices: [this.showBadge, this.badgeSize]
        }),
        ...this.zoneGroups
    ];
}

class FooterCard extends FormattingSettingsCard {
    text = text("text", "Texto", "", "Ex.: ↗ Detalhes: NPS – acompanhamento");
    url = text("url", "Link (abre numa nova aba)", "", "https://…");
    fontSize = num("fontSize", "Tamanho da fonte", 11);
    color = pcolor("color", "Cor", "muted");

    name = "footer";
    displayName = "Rodapé";
    slices: FormattingSettingsSlice[] = [this.text, this.url, this.fontSize, this.color];
}

export class VisualFormattingSettingsModel extends FormattingSettingsModel {
    panelCard = new PanelCard();
    headerCard = new HeaderCard();
    blocksCard = new BlocksCard();
    valueCard = new ValueCard();
    detailsCard = new DetailsCard();
    comparisonsCard = new ComparisonsCard();
    sparklineCard = new SparklineCard();
    gaugeCard = new GaugeCard();
    footerCard = new FooterCard();

    cards: Array<formattingSettings.Cards> = [
        this.panelCard, this.headerCard, this.blocksCard, this.valueCard, this.detailsCard, this.comparisonsCard,
        this.sparklineCard, this.gaugeCard, this.footerCard
    ];
}

export const enumValue = (slice: formattingSettings.ItemDropdown): string => String(slice.value?.value ?? "");

/**
 * Cores da paleta escolhida: cada cor que acompanha a paleta e não foi trocada no painel
 * (sem valor salvo no relatório) assume a cor da paleta.
 */
export function applyPreset(model: VisualFormattingSettingsModel, objects: powerbi.DataViewObjects | undefined, preset: PresetColors): void {
    for (const card of model.cards) {
        const slices = card instanceof formattingSettings.CompositeCard
            ? card.groups.reduce<FormattingSettingsSlice[]>((all, g) => all.concat(g.slices || []), [])
            : (card as FormattingSettingsCard).slices || [];
        for (const slice of slices) {
            const key = PRESET_KEYS.get(slice);
            if (key && objects?.[card.name]?.[slice.name] === undefined) {
                (slice as formattingSettings.ColorPicker).value = { value: preset[key] as string };
            }
        }
    }
}
