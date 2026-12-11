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
const num = (name: string, displayName: string, value: number, description?: string): formattingSettings.NumUpDown =>
    new formattingSettings.NumUpDown({ name, displayName, value, description });
const toggle = (name: string, displayName: string, value: boolean): formattingSettings.ToggleSwitch =>
    new formattingSettings.ToggleSwitch({ name, displayName, value });
const dropdown = (name: string, displayName: string, items: powerbi.IEnumMember[], index = 0): formattingSettings.ItemDropdown =>
    new formattingSettings.ItemDropdown({ name, displayName, items, value: items[index] });
const text = (name: string, displayName: string, value = "", placeholder = ""): formattingSettings.TextInput =>
    new formattingSettings.TextInput({ name, displayName, value, placeholder });

export const COLUMN_MODE_ITEMS = enumItems(
    ["stack", "Empilhadas"], ["group", "Lado a lado"], ["switch", "Uma por vez (seletor de métrica)"],
    ["pick", "Escolhidas no seletor (uma ou várias)"]
);
export const BORDER_MODE_ITEMS = enumItems(["series", "A da coluna (cor cheia)"], ["fixed", "Uma cor só"]);
export const PICK_COMBINE_ITEMS = enumItems(
    ["auto", "Automático"], ["group", "Lado a lado (mesma escala)"], ["stack", "Empilhadas (mesma escala)"],
    ["lines", "1ª em colunas, as outras em linha (escala própria)"]
);
export const PICK_START_ITEMS = enumItems(["first", "Só a primeira"], ["all", "Todas"]);
export const LEGEND_MODE_ITEMS = enumItems(["stack", "Empilhadas"], ["group", "Lado a lado"]);
export const SORT_ITEMS = enumItems(["model", "Ordem do eixo"], ["desc", "Maior valor primeiro"], ["asc", "Menor valor primeiro"]);
export const POLARITY_ITEMS = enumItems(["higher", "Maior é melhor"], ["lower", "Menor é melhor"], ["neutral", "Neutro (sem cor)"]);
export const START_ITEMS = enumItems(["monthly", "Mensal"], ["cumulative", "Acumulado"]);
export const RESET_ITEMS = enumItems(["auto", "A cada ano (nível de cima do eixo)"], ["never", "Nunca"]);
export const CHOOSER_ITEMS = enumItems(["auto", "Automático (botões até 4)"], ["buttons", "Botões"], ["dropdown", "Lista suspensa"]);
export const COMPARISON_STYLE_ITEMS = enumItems(
    ["line", "Linha tracejada"], ["tick", "Traço sobre a coluna"], ["ghost", "Coluna clara atrás"], ["side", "Coluna ao lado"]
);
export const LINE_PLACE_ITEMS = enumItems(["band", "Faixa própria acima das colunas"], ["same", "Mesma escala das colunas"]);
export const LINE_LABEL_ITEMS = enumItems(
    ["auto", "Todos quando cabem (senão último, maior e menor)"], ["last", "Só o último"], ["none", "Nenhum"]
);
export const LEGEND_POSITION_ITEMS = enumItems(["top", "Em cima"], ["bottom", "Embaixo"]);
export const LINE_STYLE_ITEMS = enumItems(["solid", "Contínua"], ["dashed", "Tracejada"], ["dotted", "Pontilhada"]);
export const AVERAGE_PLACE_ITEMS = enumItems(["band", "Faixa própria acima das colunas"], ["same", "Sobre as colunas (mesma escala)"]);
export const AVERAGE_LABEL_ITEMS = enumItems(["ends", "Primeiro e último"], ["last", "Só o último"], ["none", "Nenhum"]);
export const AVERAGE_BASE_ITEMS = enumItems(["columns", "Valores das colunas"], ["comparison", "Comparação"]);
/** Quantos marcos dá para escrever no painel (além dos que vêm do campo Marcos). */
export const MAX_MILESTONES = 6;
export const LABEL_POSITION_ITEMS = enumItems(
    ["outside", "Acima da coluna"], ["insideEnd", "Dentro, no topo"], ["insideCenter", "Dentro, no meio"], ["insideBase", "Dentro, na base"]
);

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

    name = "general";
    displayName = "Geral";
    slices: FormattingSettingsSlice[] = [
        this.preset, this.fontFamily, this.textColor, this.mutedColor, this.background, this.padding, this.radius,
        this.borderWidth, this.borderColor, this.shadow
    ];
}

class HeaderCard extends FormattingSettingsCard {
    text = text("text", "Título", "", "Ex.: Histórico mensal");
    fontSize = num("fontSize", "Tamanho da fonte", 13);
    bold = toggle("bold", "Negrito", true);
    uppercase = toggle("uppercase", "Maiúsculas", false);
    color = pcolor("color", "Cor", "text");

    name = "header";
    displayName = "Cabeçalho";
    slices: FormattingSettingsSlice[] = [this.text, this.fontSize, this.bold, this.uppercase, this.color];
}

class ModeCard extends FormattingSettingsCard {
    show = toggle("show", "Botões Mensal / Acumulado", true);
    start = dropdown("start", "Ao abrir", START_ITEMS, 0);
    monthlyText = text("monthlyText", "Texto do mensal", "Mensal");
    cumulativeText = text("cumulativeText", "Texto do acumulado", "Acumulado");
    reset = dropdown("reset", "Recomeçar o acumulado", RESET_ITEMS, 0);
    accumulateLines = toggle("accumulateLines", "Acumular também as linhas", false);
    fontSize = num("fontSize", "Tamanho da fonte", 11);
    background = pcolor("background", "Fundo dos botões", "panel");
    activeBackground = pcolor("activeBackground", "Fundo do botão escolhido", "surface");
    activeColor = pcolor("activeColor", "Texto do botão escolhido", "text");

    name = "mode";
    displayName = "Mensal / Acumulado";
    slices: FormattingSettingsSlice[] = [
        this.show, this.start, this.monthlyText, this.cumulativeText, this.reset, this.accumulateLines, this.fontSize,
        this.background, this.activeBackground, this.activeColor
    ];
}

class MetricCard extends FormattingSettingsCard {
    style = dropdown("style", "Estilo do seletor", CHOOSER_ITEMS, 0);
    label = text("label", "Rótulo (lista suspensa)", "Métrica");
    combine = new formattingSettings.ItemDropdown({
        name: "combine", displayName: "Várias escolhidas", items: PICK_COMBINE_ITEMS, value: PICK_COMBINE_ITEMS[0],
        description: "Automático: lado a lado quando as medidas têm a mesma unidade e tamanhos parecidos; senão a 1ª fica em colunas "
            + "e as outras viram linha numa faixa própria, cada uma com a sua escala (ex.: vendas em quantidade e lucro em R$)."
    });
    initial = dropdown("initial", "Escolhidas ao abrir", PICK_START_ITEMS, 0);

    name = "metric";
    displayName = "Seletor de métrica";
    slices: FormattingSettingsSlice[] = [this.style, this.label, this.combine, this.initial];
}

class ColumnsCard extends FormattingSettingsCard {
    mode = dropdown("mode", "Várias medidas", COLUMN_MODE_ITEMS, 0);
    legendMode = dropdown("legendMode", "Itens da legenda", LEGEND_MODE_ITEMS, 0);
    color = pcolor("color", "Cor (uma série)", "mark");
    transparency = num("transparency", "Transparência do preenchimento (%)", 0, "0 = cor cheia. Com borda, 100 deixa só o contorno.");
    borderWidth = num("borderWidth", "Espessura da borda (px)", 0, "0 = sem borda");
    borderMode = dropdown("borderMode", "Cor da borda", BORDER_MODE_ITEMS, 0);
    borderColor = pcolor("borderColor", "Cor da borda (uma cor só)", "text");
    maxWidth = num("maxWidth", "Largura máxima da coluna (px)", 32);
    widthRatio = num("widthRatio", "Largura da coluna (% do espaço)", 60);
    radius = num("radius", "Arredondamento do topo (px)", 4);
    highlightLast = toggle("highlightLast", "Destacar o último período", false);
    hoverColor = pcolor("hoverColor", "Fundo ao passar o mouse", "panel");
    polarity = dropdown("polarity", "Melhor quando (variação na dica)", POLARITY_ITEMS, 0);
    sort = dropdown("sort", "Ordenar", SORT_ITEMS, 0);

    name = "columns";
    displayName = "Colunas";
    slices: FormattingSettingsSlice[] = [
        this.mode, this.legendMode, this.color, this.transparency, this.borderWidth, this.borderMode, this.borderColor, this.maxWidth, this.widthRatio, this.radius, this.highlightLast,
        this.hoverColor, this.polarity, this.sort
    ];
}

class ComparisonCard extends FormattingSettingsCard {
    style = dropdown("style", "Estilo", COMPARISON_STYLE_ITEMS, 0);
    color = pcolor("color", "Cor", "comparison");
    width = num("width", "Espessura (px)", 2);
    markers = toggle("markers", "Marcadores na linha", true);
    labels = toggle("labels", "Rótulos de dados", false);
    labelColor = pcolor("labelColor", "Cor do rótulo", "muted");

    name = "comparison";
    displayName = "Comparação";
    slices: FormattingSettingsSlice[] = [this.style, this.color, this.width, this.markers, this.labels, this.labelColor];
}

class LinesCard extends FormattingSettingsCard {
    placement = dropdown("placement", "Posição", LINE_PLACE_ITEMS, 0);
    bandHeight = num("bandHeight", "Altura da faixa (px)", 64);
    labels = dropdown("labels", "Rótulos", LINE_LABEL_ITEMS, 0);
    width = num("width", "Espessura (px)", 2);
    markers = toggle("markers", "Marcadores", true);
    showName = toggle("showName", "Nome da linha na faixa", true);

    name = "lines";
    displayName = "Linhas";
    slices: FormattingSettingsSlice[] = [this.placement, this.bandHeight, this.labels, this.width, this.markers, this.showName];
}

class IndicatorsCard extends FormattingSettingsCard {
    show = toggle("show", "Mostrar", true);
    fontSize = num("fontSize", "Tamanho da fonte", 10);
    color = pcolor("color", "Cor do texto", "muted");
    background = pcolor("background", "Fundo da faixa", "panel");

    name = "indicators";
    displayName = "Indicadores";
    slices: FormattingSettingsSlice[] = [this.show, this.fontSize, this.color, this.background];
}

class LabelsCard extends FormattingSettingsCard {
    totals = toggle("totals", "Valor da coluna (total da pilha)", true);
    position = dropdown("position", "Posição", LABEL_POSITION_ITEMS, 0);
    segments = toggle("segments", "Valor dentro das partes da pilha (quando couber)", false);
    fontSize = num("fontSize", "Tamanho da fonte", 11);
    color = pcolor("color", "Cor", "text");
    insideAuto = toggle("insideAuto", "Cor automática dentro da coluna", true);
    insideColor = pcolor("insideColor", "Cor dentro da coluna", "surface");
    units = dropdown("units", "Unidades de exibição", enumItems(...UNIT_ITEMS), 0);
    decimals = num("decimals", "Casas decimais (−1 = do formato)", -1);

    name = "labels";
    displayName = "Rótulos de dados";
    slices: FormattingSettingsSlice[] = [
        this.totals, this.position, this.segments, this.fontSize, this.color, this.insideAuto, this.insideColor, this.units, this.decimals
    ];
}

class XAxisCard extends FormattingSettingsCard {
    fontSize = num("fontSize", "Tamanho da fonte", 10);
    color = pcolor("color", "Cor", "muted");
    groups = toggle("groups", "Nível de cima agrupado (ex.: ano)", true);

    name = "xAxis";
    displayName = "Eixo X";
    slices: FormattingSettingsSlice[] = [this.fontSize, this.color, this.groups];
}

class YAxisCard extends FormattingSettingsCard {
    show = toggle("show", "Mostrar", false);
    grid = toggle("grid", "Linhas de grade", false);
    fontSize = num("fontSize", "Tamanho da fonte", 10);
    color = pcolor("color", "Cor", "muted");
    gridColor = pcolor("gridColor", "Cor da grade", "grid");

    name = "yAxis";
    displayName = "Eixo Y";
    slices: FormattingSettingsSlice[] = [this.show, this.grid, this.fontSize, this.color, this.gridColor];
}

class AverageCard extends FormattingSettingsCard {
    show = toggle("show", "Mostrar", false);
    window = num("window", "Meses na média", 3, "Quantos períodos entram em cada ponto: 3 = o mês e os 2 anteriores.");
    base = dropdown("base", "Calcular sobre", AVERAGE_BASE_ITEMS, 0);
    partial = toggle("partial", "Média parcial nos primeiros meses", false);
    placement = dropdown("placement", "Posição", AVERAGE_PLACE_ITEMS, 0);
    bandShare = num("bandShare", "Altura da faixa (% do gráfico)", 30, "Quanto da altura do gráfico a faixa da média ocupa (10 a 60). Mais alta, mais visíveis as subidas e descidas.");
    label = text("label", "Nome na legenda", "", "Média móvel (3 meses)");
    color = new formattingSettings.ColorPicker({ name: "color", displayName: "Cor", value: { value: PADRAO.series[1] } });
    width = num("width", "Espessura (px)", 2);
    style = dropdown("style", "Estilo da linha", LINE_STYLE_ITEMS, 0);
    labels = dropdown("labels", "Rótulos", AVERAGE_LABEL_ITEMS, 0);
    markValues = toggle("markValues", "Valor nos marcos", true);

    name = "average";
    displayName = "Média móvel";
    slices: FormattingSettingsSlice[] = [
        this.show, this.window, this.base, this.partial, this.placement, this.bandShare, this.labels, this.markValues, this.label, this.color,
        this.width, this.style
    ];
}

/** Um marco do painel: período do eixo, texto e cor própria (vazia = a da aparência). */
export class MilestoneSlices {
    date: formattingSettings.TextInput;
    label: formattingSettings.TextInput;
    color: formattingSettings.ColorPicker;
    group: formattingSettings.Group;

    constructor(k: number) {
        this.date = new formattingSettings.TextInput({
            name: "date" + k, displayName: "Data (período do eixo)", value: "", placeholder: "Ex.: 03/2026, mar/26 ou 15/03/2026",
            description: "O período do eixo em que o marco aparece: 03/2026, mar/26, março de 2026, 2026-03 ou 15/03/2026 (eixo por dia)."
        });
        this.label = text("text" + k, "Texto", "", "Ex.: Nova política de benefícios");
        this.color = new formattingSettings.ColorPicker({ name: "color" + k, displayName: "Cor", value: { value: PADRAO.muted } });
        this.group = new formattingSettings.Group({ name: "milestone" + k, displayName: "Marco " + k, slices: [this.date, this.label, this.color] });
    }
}

class MilestonesCard extends formattingSettings.CompositeCard {
    color = pcolor("color", "Cor", "muted");
    width = num("width", "Espessura da linha (px)", 1.5);
    style = dropdown("style", "Estilo da linha", LINE_STYLE_ITEMS, 1);
    fontSize = num("fontSize", "Tamanho do texto", 10);
    bold = toggle("bold", "Texto em negrito", true);
    items = Array.from({ length: MAX_MILESTONES }, (_, i) => new MilestoneSlices(i + 1));

    name = "milestones";
    displayName = "Marcos";
    groups: formattingSettings.Group[] = [
        new formattingSettings.Group({
            name: "milestonesStyle", displayName: "Aparência",
            slices: [this.color, this.width, this.style, this.fontSize, this.bold]
        }),
        ...this.items.map(m => m.group)
    ];
}

class LegendCard extends FormattingSettingsCard {
    show = toggle("show", "Mostrar (com 2 ou mais séries)", true);
    position = dropdown("position", "Posição", LEGEND_POSITION_ITEMS, 0);
    fontSize = num("fontSize", "Tamanho da fonte", 10);
    seriesColor = toggle("seriesColor", "Texto na cor da série", false);
    color = pcolor("color", "Cor", "muted");

    name = "legend";
    displayName = "Legenda";
    slices: FormattingSettingsSlice[] = [this.show, this.position, this.fontSize, this.seriesColor, this.color];
}

export class VisualFormattingSettingsModel extends FormattingSettingsModel {
    generalCard = new GeneralCard();
    headerCard = new HeaderCard();
    modeCard = new ModeCard();
    metricCard = new MetricCard();
    columnsCard = new ColumnsCard();
    comparisonCard = new ComparisonCard();
    linesCard = new LinesCard();
    indicatorsCard = new IndicatorsCard();
    labelsCard = new LabelsCard();
    xAxisCard = new XAxisCard();
    yAxisCard = new YAxisCard();
    legendCard = new LegendCard();
    averageCard = new AverageCard();
    milestonesCard = new MilestonesCard();

    cards: Array<formattingSettings.Cards> = [
        this.generalCard, this.headerCard, this.modeCard, this.metricCard, this.columnsCard, this.comparisonCard,
        this.linesCard, this.averageCard, this.milestonesCard, this.indicatorsCard, this.labelsCard, this.xAxisCard, this.yAxisCard,
        this.legendCard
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
