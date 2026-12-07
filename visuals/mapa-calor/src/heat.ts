"use strict";

// Cores do mapa de calor. A mistura é feita em OKLab (espaço perceptual): os degraus de cor parecem
// iguais ao olho, sem o "meio acinzentado" da mistura em RGB. Sem DOM: testado com Jest.

import { hexToRgb } from "../../common/src/colors";

type Lab = [number, number, number];

const toLinear = (c: number): number => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};
const fromLinear = (v: number): number => {
    const c = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, c)) * 255);
};

function toLab(rgb: [number, number, number]): Lab {
    const [r, g, b] = rgb.map(toLinear);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
        0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
    ];
}

function toHex(lab: Lab): string {
    const l = Math.pow(lab[0] + 0.3963377774 * lab[1] + 0.2158037573 * lab[2], 3);
    const m = Math.pow(lab[0] - 0.1055613458 * lab[1] - 0.0638541728 * lab[2], 3);
    const s = Math.pow(lab[0] - 0.0894841775 * lab[1] - 1.2914855480 * lab[2], 3);
    const rgb = [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    ].map(fromLinear);
    return "#" + rgb.map(v => v.toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** Mistura `a` com `b` em OKLab (t = 0 → a, t = 1 → b). Cores que não são hexadecimais voltam como `a`. */
export function mixOklab(a: string, b: string, t: number): string {
    const x = hexToRgb(a);
    const y = hexToRgb(b);
    if (!x || !y) {
        return a;
    }
    const p = toLab(x);
    const q = toLab(y);
    const k = Math.min(1, Math.max(0, t));
    return toHex([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k]);
}

/** Menor degrau da escala: o menor valor ainda se distingue de uma célula vazia. */
export const HEAT_FLOOR = 0.06;

export interface HeatColors {
    low: string;
    high: string;
    /** Escala divergente: a cor dos negativos (zero = `low`). */
    negative?: string;
}

/**
 * Cor de uma posição da escala: 0..1 (sequencial, do `low` ao `high`) ou −1..1 (divergente:
 * negativos para `negative`, positivos para `high`, zero em `low`).
 */
export function heatColor(colors: HeatColors, position: number, diverging: boolean): string {
    if (diverging) {
        const t = Math.abs(position);
        if (t < 1e-9) {
            return colors.low;
        }
        const target = position < 0 ? colors.negative || colors.high : colors.high;
        return mixOklab(colors.low, target, HEAT_FLOOR + (1 - HEAT_FLOOR) * t);
    }
    return mixOklab(colors.low, colors.high, HEAT_FLOOR + (1 - HEAT_FLOOR) * Math.min(1, Math.max(0, position)));
}
