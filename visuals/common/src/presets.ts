"use strict";

// Paletas prontas dos visuais do Cockpit (Painel de KPIs, Histórico Comparativo, Mapa de Calor).
// "Padrão" segue o DESIGN.md; "Cockpit" é o grafite e verde do mockup do Cockpit de Operações e Estruturas.
// São só valores padrão: toda cor continua editável no painel Formatar visual, e a cor escolhida lá
// vale mais que a da paleta.

import { DARK, MUTED, PANEL, PRIMARY, WHITE, contrastRatio, hexToRgb, mix } from "./colors";

export type PresetName = "padrao" | "cockpit" | "tema";

export const PRESET_ITEMS: Array<[PresetName, string]> = [
    ["padrao", "Padrão (azul)"], ["cockpit", "Cockpit (grafite e verde)"], ["tema", "Cores do tema do relatório"]
];

export interface PresetColors {
    /** Texto principal (valores, rótulos fortes). */
    text: string;
    /** Texto secundário (rótulos, eixos, detalhes). */
    muted: string;
    /** Fundo do cartão. */
    surface: string;
    /** Fundo dos blocos, trilhos e faixas. */
    panel: string;
    /** Bordas sutis. */
    border: string;
    /** Linhas de grade (fio de 1px). */
    grid: string;
    /** Destaque: marcador do título, barra lateral, ponto atual do minigráfico. */
    accent: string;
    /** Cor das colunas quando há uma série só. */
    mark: string;
    /** Linha do ano anterior / comparação. */
    comparison: string;
    /** Minigráfico e linhas de apoio (série única). */
    spark: string;
    good: string;
    bad: string;
    neutral: string;
    /** Mapa de calor: menor e maior valor (uma cor só, do claro ao escuro). */
    heatLow: string;
    heatHigh: string;
    /** Mapa de calor com negativos: a outra ponta da escala divergente (zero = heatLow). */
    heatNegative: string;
    /** Etiqueta ao lado do título (ex.: "mock", "prévia"). */
    tagBackground: string;
    tagText: string;
    /** Séries em ordem fixa (validadas para daltonismo, ver README do common). */
    series: string[];
}

/** Padrão do repositório (DESIGN.md): azul-claro, azul-marinho e painel claro. */
export const PADRAO: PresetColors = {
    text: DARK,
    muted: MUTED,
    surface: WHITE,
    panel: PANEL,
    border: "#E1EAF2",
    grid: "#E4EBF1",
    accent: PRIMARY,
    mark: "#3E9BD1",
    comparison: DARK,
    spark: "#3E9BD1",
    good: "#2E8B57",
    bad: "#D64545",
    neutral: MUTED,
    heatLow: PANEL,
    heatHigh: "#2E7FB8",
    heatNegative: "#C2621A",
    tagBackground: "#FFF1CC",
    tagText: "#7A5200",
    series: ["#3E9BD1", "#C2621A", "#1F9E74", "#7B5CC4", "#D0587E"]
};

/** Cockpit: grafite nas marcas principais e verde no destaque (como no mockup). */
export const COCKPIT: PresetColors = {
    text: "#1E2124",
    muted: "#5F6670",
    surface: WHITE,
    panel: "#F3F5F4",
    border: "#E3E7E5",
    grid: "#E6E9E8",
    accent: "#1F9E74",
    mark: "#2E3033",
    comparison: "#1F9E74",
    spark: "#1F9E74",
    good: "#1E8E5E",
    bad: "#D64545",
    neutral: "#5F6670",
    heatLow: "#F0F7F4",
    heatHigh: "#1F9E74",
    heatNegative: "#B4532A",
    tagBackground: "#FBEFC9",
    tagText: "#7A5200",
    series: ["#2E3033", "#1F9E74", "#C98A1B", "#4A6FD1", "#D0587E"]
};

export function presetColors(name: string): PresetColors {
    return name === "cockpit" ? COCKPIT : PADRAO;
}

/** Fundo claro de uma cor (pílulas, etiquetas). */
export function tint(color: string, amount = 0.88): string {
    return mix(color, WHITE, amount);
}

/**
 * Escurece (ou clareia) `fg` até atingir o contraste pedido sobre `bg`.
 * Usado no texto das pílulas: o tom continua o da cor escolhida, mas legível.
 */
export function ensureContrast(fg: string, bg: string, ratio = 4.5): string {
    if (!hexToRgb(fg) || !hexToRgb(bg)) {
        return fg;
    }
    const towards = contrastRatio(bg, "#000000") >= contrastRatio(bg, WHITE) ? "#000000" : WHITE;
    let color = fg;
    for (let i = 0; i < 12 && contrastRatio(color, bg) < ratio; i++) {
        color = mix(color, towards, 0.12);
    }
    return color;
}
