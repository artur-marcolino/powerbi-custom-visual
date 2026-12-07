"use strict";

// Comparações (variação %, diferença, pontos) e o sentido de "melhor".
// Funções puras, usadas pelo Painel de KPIs e pelo Mapa de Calor (e cobertas pelos testes).

/**
 * Como a comparação vira o número exibido:
 * - pct: (valor − base) / |base|
 * - diff: valor − base, na unidade da medida
 * - pts: valor − base em pontos (× 100 quando a medida é porcentagem: p.p.)
 * - givenPct / givenValue: o próprio campo já é a variação (em % ou na unidade da medida)
 */
export type DeltaCalc = "pct" | "diff" | "pts" | "givenPct" | "givenValue";

/** Sentido de "melhor": subir é bom, descer é bom, ou nenhum (cor neutra). */
export type Polarity = "higher" | "lower" | "neutral";

export type Tone = "good" | "bad" | "neutral";

export type Direction = -1 | 0 | 1;

/** Formato de porcentagem (P0, 0.0%, #,0%...). Texto entre aspas não conta. */
export function isPercentFormat(format: string | undefined): boolean {
    if (!format) {
        return false;
    }
    if (/^[Pp]\d*$/.test(format.trim())) {
        return true;
    }
    return /%/.test(format.replace(/\\%|"[^"]*"|'[^']*'/g, ""));
}

/**
 * Número da comparação, ou null quando não dá para comparar (valor ou base vazios, base zero na variação %).
 * `percentMeasure` diz se a medida está em porcentagem (pontos viram pontos percentuais).
 */
export function computeDelta(current: number | null, base: number | null, calc: DeltaCalc, percentMeasure = false): number | null {
    if (calc === "givenPct" || calc === "givenValue") {
        return base;
    }
    if (current === null || base === null) {
        return null;
    }
    switch (calc) {
        case "pct":
            return base === 0 ? null : (current - base) / Math.abs(base);
        case "pts":
            return (current - base) * (percentMeasure ? 100 : 1);
        default:
            return current - base;
    }
}

/** Sentido da mudança. Diferenças menores que `epsilon` (em módulo) contam como estável. */
export function directionOf(value: number | null, epsilon = 1e-9): Direction {
    if (value === null || !isFinite(value) || Math.abs(value) <= epsilon) {
        return 0;
    }
    return value > 0 ? 1 : -1;
}

/** Bom, ruim ou neutro, pelo sentido da mudança e pelo sentido de "melhor". */
export function toneOf(direction: Direction, polarity: Polarity): Tone {
    if (direction === 0 || polarity === "neutral") {
        return "neutral";
    }
    const good = polarity === "higher" ? direction > 0 : direction < 0;
    return good ? "good" : "bad";
}

/** O cálculo devolve uma fração (para formatar como %). */
export function isPercentCalc(calc: DeltaCalc): boolean {
    return calc === "pct" || calc === "givenPct";
}

/** Seta do sentido da mudança (o sinal fica na seta; o número sai em módulo). */
export function arrowOf(direction: Direction): string {
    return direction > 0 ? "▲" : direction < 0 ? "▼" : "■";
}

/** Texto acessível do sentido: "aumento", "queda", "estável". */
export function directionWord(direction: Direction): string {
    return direction > 0 ? "aumento" : direction < 0 ? "queda" : "estável";
}

/**
 * Soma acumulada (para o modo "Acumulado"): vazio não interrompe a soma, mas continua vazio
 * no ponto. `resetAt[i]` = true recomeça a soma no ponto i (ex.: virada do ano).
 */
export function runningTotal(values: Array<number | null>, resetAt?: boolean[]): Array<number | null> {
    let sum: number | null = null;
    return values.map((v, i) => {
        if (resetAt?.[i]) {
            sum = null;
        }
        if (v === null) {
            return null;
        }
        sum = (sum ?? 0) + v;
        return sum;
    });
}
