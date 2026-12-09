"use strict";

// Marcos: linha vertical com um texto num período do eixo (ex.: "Nova política" em mar/26). A data digitada no
// painel é comparada com o período de cada categoria do eixo (ano, mês e dia), venha ele de uma data, de níveis
// Ano › Mês ou de um texto como "mar/26". Sem DOM: testado com Jest.

import powerbi from "powerbi-visuals-api";

import PrimitiveValue = powerbi.PrimitiveValue;

/** Período reconhecido: ano, mês (1 a 12) e dia, quando houver. */
export interface Period {
    y?: number;
    m?: number;
    d?: number;
}

const MONTHS: Record<string, number> = {
    jan: 1, janeiro: 1, january: 1,
    fev: 2, fevereiro: 2, feb: 2, february: 2,
    mar: 3, marco: 3, march: 3,
    abr: 4, abril: 4, apr: 4, april: 4,
    mai: 5, maio: 5, may: 5,
    jun: 6, junho: 6, june: 6,
    jul: 7, julho: 7, july: 7,
    ago: 8, agosto: 8, aug: 8, august: 8,
    set: 9, setembro: 9, sep: 9, sept: 9, september: 9,
    out: 10, outubro: 10, oct: 10, october: 10,
    nov: 11, novembro: 11, november: 11,
    dez: 12, dezembro: 12, dec: 12, december: 12
};

/** Sem acentos, minúsculas e sem espaços nas pontas. */
function plain(text: string): string {
    return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

const fullYear = (n: number): number => (n < 100 ? 2000 + n : n);
const validMonth = (m: number): boolean => m >= 1 && m <= 12;
const validDay = (d: number): boolean => d >= 1 && d <= 31;

/** Mês por nome (jan, janeiro, Jan., March…), ou undefined. */
export function monthOf(text: string): number | undefined {
    return MONTHS[plain(text).replace(/\.$/, "")];
}

/**
 * Período num texto: 15/03/2026, 03/2026, 3/26, 2026-03, 2026-03-15, mar/26, mar 2026, março de 2026, 2026 mar,
 * março (sem ano) ou 2026 (só o ano). Texto que não é período: null.
 */
export function parsePeriod(text: string): Period | null {
    const s = plain(text).replace(/\s+de\s+/g, " ").replace(/\s+/g, " ");
    if (!s) {
        return null;
    }
    let r = s.match(/^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?$/);
    if (r) {
        const p: Period = { y: +r[1], m: +r[2] };
        if (r[3]) {
            p.d = +r[3];
        }
        return validMonth(p.m!) && (p.d === undefined || validDay(p.d)) ? p : null;
    }
    r = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/);
    if (r) {
        const p: Period = { d: +r[1], m: +r[2], y: fullYear(+r[3]) };
        return validMonth(p.m!) && validDay(p.d!) ? p : null;
    }
    r = s.match(/^(\d{1,2})[-/.](\d{4}|\d{2})$/);
    if (r) {
        const p: Period = { m: +r[1], y: fullYear(+r[2]) };
        return validMonth(p.m!) ? p : null;
    }
    r = s.match(/^([a-z]+)\.?(?:[ /-]+(\d{4}|\d{2}))?$/);
    if (r) {
        const m = monthOf(r[1]);
        if (m === undefined) {
            return null;
        }
        return r[2] ? { m, y: fullYear(+r[2]) } : { m };
    }
    r = s.match(/^(\d{4})[ /-]+([a-z]+)\.?$/);
    if (r) {
        const m = monthOf(r[2]);
        return m === undefined ? null : { y: +r[1], m };
    }
    r = s.match(/^(\d{4})$/);
    if (r) {
        return { y: +r[1] };
    }
    return null;
}

/**
 * Período de uma categoria do eixo a partir dos valores de cada nível (de cima para baixo): data, ano (número de
 * 1900 a 2200), nome do mês, texto como "mar/26" ou número do mês abaixo do ano. O nome do mês vale mais que o
 * número (ex.: Ano › Trimestre 1 › Mês "fevereiro").
 */
export function categoryPeriod(values: PrimitiveValue[]): Period {
    const p: Period = {};
    let monthByName: number | undefined;
    let monthByNumber: number | undefined;
    for (const v of values) {
        if (v instanceof Date) {
            p.y = v.getFullYear();
            monthByName = v.getMonth() + 1;
            p.d = v.getDate();
        } else if (typeof v === "number") {
            if (v >= 1900 && v <= 2200 && Number.isInteger(v)) {
                p.y = v;
            } else if (p.y !== undefined && monthByNumber === undefined && validMonth(v) && Number.isInteger(v)) {
                monthByNumber = v;
            }
        } else if (typeof v === "string") {
            const q = parsePeriod(v);
            if (q) {
                if (q.y !== undefined) {
                    p.y = q.y;
                }
                if (q.m !== undefined) {
                    monthByName = q.m;
                }
                if (q.d !== undefined) {
                    p.d = q.d;
                }
            }
        }
    }
    const m = monthByName ?? monthByNumber;
    if (m !== undefined) {
        p.m = m;
    }
    return p;
}

/**
 * Categoria do eixo que corresponde ao texto digitado (posição em `periods`), ou -1. Compara ano e mês; com dia,
 * prefere a categoria do mesmo dia (eixo diário) e senão fica com o mês. Num eixo só de meses (sem ano), o mês
 * basta; num eixo de anos, o ano basta. Se o texto não é um período, procura um rótulo igual (ex.: "T1 2026").
 */
export function findCategory(periods: Period[], labels: string[][], text: string): number {
    const typed = text.trim();
    if (!typed) {
        return -1;
    }
    const want = parsePeriod(typed);
    if (want) {
        const axisHasMonth = periods.some(p => p.m !== undefined);
        const axisHasYear = periods.some(p => p.y !== undefined);
        const candidates: number[] = [];
        periods.forEach((p, i) => {
            if (want.y !== undefined && axisHasYear && p.y !== want.y) {
                return;
            }
            if (want.m !== undefined && axisHasMonth && p.m !== want.m) {
                return;
            }
            const matched = (want.y !== undefined && p.y === want.y) || (want.m !== undefined && p.m === want.m);
            if (matched) {
                candidates.push(i);
            }
        });
        if (candidates.length) {
            if (want.d !== undefined) {
                const sameDay = candidates.find(i => periods[i].d === want.d);
                if (sameDay !== undefined) {
                    return sameDay;
                }
            }
            return candidates[0];
        }
    }
    const key = plain(typed);
    return labels.findIndex(path => plain(path.join(" ")) === key || plain(path.join("/")) === key || plain(path[path.length - 1] ?? "") === key);
}
