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

export const MULTI_ITEMS = enumItems(
    ["auto", "Automático (uma por vez quando há Colunas)"], ["side", "Lado a lado"], ["switch", "Uma por vez (seletor de métrica)"]
);
export const SCOPE_ITEMS = enumItems(
    ["table", "Tabela inteira (por medida e nível)"], ["row", "Cada linha"], ["column", "Cada coluna"]
);
export const CHOOSER_ITEMS = enumItems(["auto", "Automático (botões até 4)"], ["buttons", "Botões"], ["dropdown", "Lista suspensa"]);
/** Estilo de uma medida (Valores ou Resumo). */
export const STYLE_ITEMS = enumItems(
    ["auto", "Automático"], ["heat", "Cor de fundo (calor)"], ["bar", "Barra"], ["delta", "Variação (seta e cor)"], ["text", "Só o número"]
);
export const TOTAL_STYLE_ITEMS = enumItems(["bar", "Barra"], ["heat", "Cor de fundo (calor)"], ["text", "Só o número"]);
export const POLARITY_ITEMS = enumItems(["higher", "Maior é melhor"], ["lower", "Menor é melhor"], ["neutral", "Neutro (sem cor)"]);
export const ROW_POSITION_ITEMS = enumItems(["bottom", "Embaixo"], ["top", "Em cima"]);
/** Vários campos em Linhas ou Colunas: hierarquia (como sempre) ou um por vez, com botões no visual. */
export const ROW_FIELDS_ITEMS = enumItems(
    ["nested", "Aninhados (grupos que abrem e fecham)"], ["switch", "Um por vez (botões para alternar)"]
);
export const COLUMN_FIELDS_ITEMS = enumItems(
    ["nested", "Aninhados (ex.: ano sobre os meses)"], ["switch", "Um por vez (botões para alternar)"]
);
export const LEGEND_POSITION_ITEMS = enumItems(["top", "No cabeçalho"], ["bottom", "Embaixo da tabela"]);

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
    text = text("text", "Título", "", "Ex.: Horas extras por área");
    fontSize = num("fontSize", "Tamanho da fonte", 13);
    bold = toggle("bold", "Negrito", true);
    uppercase = toggle("uppercase", "Maiúsculas", false);
    color = pcolor("color", "Cor", "text");

    name = "header";
    displayName = "Cabeçalho";
    slices: FormattingSettingsSlice[] = [this.text, this.fontSize, this.bold, this.uppercase, this.color];
}

class MetricCard extends FormattingSettingsCard {
    multi = dropdown("multi", "Várias medidas em Valores", MULTI_ITEMS, 0);
    style = dropdown("style", "Estilo do seletor", CHOOSER_ITEMS, 0);
    label = text("label", "Rótulo (lista suspensa)", "Métrica");
    fontSize = num("fontSize", "Tamanho da fonte", 11);
    background = pcolor("background", "Fundo dos botões", "panel");
    activeBackground = pcolor("activeBackground", "Fundo do botão escolhido", "surface");
    activeColor = pcolor("activeColor", "Texto do botão escolhido", "text");

    name = "metric";
    displayName = "Medidas e seletor";
    slices: FormattingSettingsSlice[] = [
        this.multi, this.style, this.label, this.fontSize, this.background, this.activeBackground, this.activeColor
    ];
}

class CellsCard extends FormattingSettingsCard {
    scope = dropdown("scope", "Escala de cor", SCOPE_ITEMS, 0);
    lowColor = pcolor("lowColor", "Cor do menor valor", "heatLow");
    highColor = pcolor("highColor", "Cor do maior valor", "heatHigh");
    diverging = toggle("diverging", "Negativos com outra cor (zero no meio)", true);
    negativeColor = pcolor("negativeColor", "Cor dos negativos", "heatNegative");
    showValues = toggle("showValues", "Mostrar os números", true);
    fontSize = num("fontSize", "Tamanho da fonte", 11);
    units = dropdown("units", "Unidades de exibição", enumItems(...UNIT_ITEMS), 0);
    decimals = num("decimals", "Casas decimais (−1 = do formato)", -1);
    emptyText = text("emptyText", "Célula vazia", "–");
    gap = num("gap", "Espaço entre as células (px)", 2);
    radius = num("radius", "Arredondamento das células (px)", 4);
    goodColor = pcolor("goodColor", "Variação favorável", "good");
    badColor = pcolor("badColor", "Variação desfavorável", "bad");

    name = "cells";
    displayName = "Células";
    slices: FormattingSettingsSlice[] = [
        this.scope, this.lowColor, this.highColor, this.diverging, this.negativeColor, this.showValues, this.fontSize,
        this.units, this.decimals, this.emptyText, this.gap, this.radius, this.goodColor, this.badColor
    ];
}

class GrandTotalsCard extends FormattingSettingsCard {
    showColumn = toggle("showColumn", "Coluna de total", true);
    columnLabel = text("columnLabel", "Título da coluna", "Total", "Ex.: Total YTD");
    columnStyle = dropdown("columnStyle", "Estilo da coluna", TOTAL_STYLE_ITEMS, 0);
    barColor = pcolor("barColor", "Cor das barras", "heatHigh");
    showRow = toggle("showRow", "Linha de total", true);
    rowLabel = text("rowLabel", "Título da linha", "Total");
    rowPosition = dropdown("rowPosition", "Posição da linha", ROW_POSITION_ITEMS, 0);
    background = pcolor("background", "Fundo da linha de total", "panel");

    name = "grandTotals";
    displayName = "Totais";
    slices: FormattingSettingsSlice[] = [
        this.showColumn, this.columnLabel, this.columnStyle, this.barColor, this.showRow, this.rowLabel, this.rowPosition, this.background
    ];
}

class RowsCard extends FormattingSettingsCard {
    fields = dropdown("fields", "Vários campos em Linhas", ROW_FIELDS_ITEMS, 0);
    openLevel = num("openLevel", "Níveis abertos ao abrir (0 = todos)", 1);
    fontSize = num("fontSize", "Tamanho da fonte", 11);
    color = pcolor("color", "Cor", "text");
    width = num("width", "Largura da coluna (px, 0 = automática)", 0);
    height = num("height", "Altura da linha (px)", 30);
    indent = num("indent", "Recuo por nível (px)", 14);
    boldParents = toggle("boldParents", "Grupos em negrito", true);
    hoverColor = pcolor("hoverColor", "Linha sob o mouse", "panel");

    name = "rows";
    displayName = "Linhas";
    slices: FormattingSettingsSlice[] = [
        this.fields, this.openLevel, this.fontSize, this.color, this.width, this.height, this.indent, this.boldParents, this.hoverColor
    ];
}

class ColumnsCard extends FormattingSettingsCard {
    fields = dropdown("fields", "Vários campos em Colunas", COLUMN_FIELDS_ITEMS, 0);
    fontSize = num("fontSize", "Tamanho da fonte", 10);
    color = pcolor("color", "Cor", "muted");
    uppercase = toggle("uppercase", "Maiúsculas", false);
    groups = toggle("groups", "Nível de cima agrupado (ex.: ano)", true);
    minWidth = num("minWidth", "Largura mínima (px)", 52);
    fit = toggle("fit", "Esticar até a largura do visual", true);
    sortable = toggle("sortable", "Ordenar ao clicar no título", true);

    name = "columns";
    displayName = "Colunas";
    slices: FormattingSettingsSlice[] = [
        this.fields, this.fontSize, this.color, this.uppercase, this.groups, this.minWidth, this.fit, this.sortable
    ];
}

class LegendCard extends FormattingSettingsCard {
    show = toggle("show", "Mostrar", true);
    position = dropdown("position", "Posição", LEGEND_POSITION_ITEMS, 0);
    lowText = text("lowText", "Texto do menor", "Menor");
    highText = text("highText", "Texto do maior", "Maior");
    fontSize = num("fontSize", "Tamanho da fonte", 10);
    color = pcolor("color", "Cor", "muted");

    name = "legend";
    displayName = "Legenda de cores";
    slices: FormattingSettingsSlice[] = [this.show, this.position, this.lowText, this.highText, this.fontSize, this.color];
}

export class VisualFormattingSettingsModel extends FormattingSettingsModel {
    generalCard = new GeneralCard();
    headerCard = new HeaderCard();
    metricCard = new MetricCard();
    cellsCard = new CellsCard();
    grandTotalsCard = new GrandTotalsCard();
    rowsCard = new RowsCard();
    columnsCard = new ColumnsCard();
    legendCard = new LegendCard();

    cards: Array<formattingSettings.Cards> = [
        this.generalCard, this.headerCard, this.metricCard, this.cellsCard, this.grandTotalsCard, this.rowsCard,
        this.columnsCard, this.legendCard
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
