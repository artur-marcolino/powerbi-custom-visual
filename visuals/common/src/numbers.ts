"use strict";

import powerbi from "powerbi-visuals-api";
import { valueFormatter } from "powerbi-visuals-utils-formattingutils";

import { isPercentFormat } from "./variation";

import PrimitiveValue = powerbi.PrimitiveValue;

/** Unidades de exibição: automático (a partir de 100 mil), nenhuma, mil, milhões, bilhões. */
export const UNIT_ITEMS: Array<[string, string]> = [
    ["auto", "Automático (abrevia a partir de 100 mil)"], ["none", "Nenhuma"], ["1000", "Mil"], ["1000000", "Milhões"], ["1000000000", "Bilhões"]
];

/** Casas decimais do painel: -1 = as do formato da medida. */
export const DECIMALS_AUTO = -1;

/** No automático, números abaixo disto saem inteiros (2.742, 43.637 h); a partir dele, abreviados (250 mil). */
export const AUTO_UNITS_FROM = 100000;

export type NumberText = (value: PrimitiveValue | undefined) => string;

/** Sufixos das unidades no idioma do relatório (a biblioteca de formatação só traz K, M e bn). */
export function unitSuffixes(locale: string): [string, string, string] {
    const lang = (locale || "").toLowerCase().slice(0, 2);
    if (lang === "pt") {
        return [" mil", " Mi", " Bi"];
    }
    if (lang === "es") {
        return [" mil", " M", " mil M"];
    }
    return ["K", "M", "bn"];
}

/** Unidade para um número: 1 (nenhuma), 1e3, 1e6 ou 1e9. */
export function unitFor(units: string, basis: number | undefined): number {
    if (units === "none") {
        return 1;
    }
    if (units !== "auto") {
        const fixed = Number(units);
        return fixed === 1e3 || fixed === 1e6 || fixed === 1e9 ? fixed : 1;
    }
    const b = basis !== undefined && isFinite(basis) ? Math.abs(basis) : 0;
    if (b < AUTO_UNITS_FROM) {
        return 1;
    }
    return b >= 1e9 ? 1e9 : b >= 1e6 ? 1e6 : 1e3;
}

/** Põe o sufixo logo depois do último algarismo: "R$ 2,97" → "R$ 2,97 Mi"; "3,67 h" → "3,67 mil h". */
export function withSuffix(text: string, suffix: string): string {
    const m = /\d(?=\D*$)/.exec(text);
    if (!m) {
        return text + suffix;
    }
    const at = m.index + 1;
    return text.slice(0, at) + suffix + text.slice(at);
}

/**
 * Formatador de números com o formato da medida, unidades de exibição (mil, Mi, Bi) e casas decimais,
 * no idioma do relatório. Texto (medida de texto) sai como está; vazio sai como `blank`.
 * `basis` decide a unidade automática; sem `basis`, cada número decide a sua. Porcentagem nunca leva unidade.
 * Com unidade e casas automáticas, saem 3 algarismos sem zeros sobrando: "250 mil", "2,97 Mi", "1 Mi".
 */
export function numberText(
    format: string | undefined, units: string, decimals: number, locale: string, basis: number | undefined, blank = ""
): NumberText {
    const percent = isPercentFormat(format);
    const precision = decimals >= 0 ? Math.min(10, Math.round(decimals)) : undefined;
    // A biblioteca só respeita `precision` quando recebe um valor de referência (value: 0 = sem unidade).
    const plain = valueFormatter.create(precision === undefined
        ? { format, cultureSelector: locale }
        : { format, precision, value: 0, cultureSelector: locale });
    const suffixes = unitSuffixes(locale);
    const byPrecision: Record<number, ReturnType<typeof valueFormatter.create>> = {};
    const fixed = (p: number) => (byPrecision[p] = byPrecision[p] || valueFormatter.create({ format, precision: p, value: 0, cultureSelector: locale }));
    return v => {
        if (v === null || v === undefined || v === "") {
            return blank;
        }
        if (typeof v !== "number") {
            return typeof v === "string" ? v : plain.format(v);
        }
        const unit = percent ? 1 : unitFor(units, basis === undefined ? v : basis);
        if (unit === 1) {
            return plain.format(v);
        }
        const scaled = v / unit;
        let p = precision;
        if (p === undefined) {
            const a = Math.abs(scaled);
            p = a >= 100 ? 0 : a >= 10 ? 1 : 2;
            while (p > 0 && Math.round(a * Math.pow(10, p)) % 10 === 0) {
                p--;
            }
        }
        const suffix = suffixes[unit === 1e3 ? 0 : unit === 1e6 ? 1 : 2];
        return withSuffix(fixed(p).format(scaled), suffix);
    };
}

/** Porcentagem com casas fixas no idioma do relatório (ex.: 31,6%). Recebe a fração (0,316). */
export function percentText(locale: string, decimals: number): (fraction: number) => string {
    const d = Math.max(0, Math.min(6, Math.round(decimals)));
    const pattern = d > 0 ? `0.${"0".repeat(d)}%` : "0%";
    const formatter = valueFormatter.create({ format: pattern, cultureSelector: locale });
    return fraction => formatter.format(fraction);
}

/** Número com casas fixas no idioma do relatório (ex.: pontos: 1,5). */
export function fixedText(locale: string, decimals: number): (value: number) => string {
    const d = Math.max(0, Math.min(6, Math.round(decimals)));
    const pattern = d > 0 ? `#,0.${"0".repeat(d)}` : "#,0";
    const formatter = valueFormatter.create({ format: pattern, cultureSelector: locale });
    return value => formatter.format(value);
}
