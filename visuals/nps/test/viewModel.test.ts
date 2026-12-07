import {
    DEFAULT_RULES, NpsRead, computeStats, formulaParts, gaugePosition, marginOfError, parseZones, readMatrix, roundShares, roundTo, trendDomain, zoneOf
} from "../src/viewModel";

/* eslint-disable @typescript-eslint/no-explicit-any */

interface Measure { role: string; name: string; format?: string }

/**
 * Matriz como a do Power BI: linhas = períodos (opcional, com subtotal), colunas = notas (opcional, com subtotal).
 * cell(period | null, score | null, measure) dá o valor; null em period = total geral, null em score = todas as notas.
 */
function matrix(o: {
    periods?: string[];
    scores?: Array<number | string>;
    measures: Measure[];
    cell: (period: string | null, score: number | string | null, m: number) => unknown;
    noRowSubtotal?: boolean;
}): any {
    const valueSources = o.measures.map((m, i) => ({
        displayName: m.name, queryName: "M." + m.name, roles: { [m.role]: true }, format: m.format, isMeasure: true, index: i
    }));
    const leafKeys: Array<[number | string | null, number]> = [];
    const leaves = (level: number, score: number | string | null): any[] =>
        o.measures.map((_, i) => {
            leafKeys.push([score, i]);
            return { level, levelSourceIndex: i, levelValues: [{ value: undefined, levelSourceIndex: i }] };
        });
    let colRoot: any;
    let colLevels: any[];
    if (o.scores) {
        const kids: any[] = o.scores.map(s => ({ level: 0, value: s, levelValues: [{ value: s, levelSourceIndex: 0 }], children: leaves(1, s) }));
        kids.push({ level: 0, isSubtotal: true, children: leaves(1, null) });
        colRoot = { children: kids };
        colLevels = [{ sources: [{ displayName: "Nota", queryName: "R.Nota", roles: { score: true } }] }, { sources: valueSources }];
    } else {
        colRoot = { children: leaves(0, null) };
        colLevels = [{ sources: valueSources }];
    }
    const valuesOf = (period: string | null): any => {
        const v: any = {};
        leafKeys.forEach(([score, m], j) => {
            v[j] = { value: o.cell(period, score, m) };
        });
        return v;
    };
    let rowRoot: any;
    let rowLevels: any[] = [];
    if (o.periods) {
        rowRoot = { children: o.periods.map(p => ({ level: 0, value: p, levelValues: [{ value: p, levelSourceIndex: 0 }], values: valuesOf(p) })) };
        if (!o.noRowSubtotal) {
            rowRoot.children.push({ level: 0, isSubtotal: true, values: valuesOf(null) });
        }
        rowLevels = [{ sources: [{ displayName: "Mês", queryName: "C.Mês", roles: { period: true } }] }];
    } else {
        rowRoot = { values: valuesOf(null) };
    }
    return { rows: { root: rowRoot, levels: rowLevels }, columns: { root: colRoot, levels: colLevels }, valueSources };
}

const label = (v: unknown): string => (v === null || v === undefined ? "(Em branco)" : String(v));

function read(m: any): NpsRead {
    const r = readMatrix(m, label);
    expect(r.missing).toBe(false);
    return r.data!;
}

// Distribuição de exemplo: 100 respostas → 60 promotores, 25 neutros, 15 detratores → NPS 45.
const DIST: Record<number, number> = { 0: 2, 3: 3, 5: 4, 6: 6, 7: 10, 8: 15, 9: 25, 10: 35 };
const SCORES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

describe("readMatrix + computeStats", () => {
    test("Nota e Respostas: promotores, neutros, detratores e distribuição", () => {
        const data = read(matrix({
            scores: SCORES,
            measures: [{ role: "responses", name: "Respostas" }],
            cell: (_p, s) => (s === null ? 100 : DIST[s as number] ?? null)
        }));
        expect(data.hasScore).toBe(true);
        expect(data.hasPeriod).toBe(false);
        const st = computeStats(data, data.overall!);
        expect(st.counts).toEqual({ promoters: 60, passives: 25, detractors: 15 });
        expect(st.responses).toBe(100);
        expect(st.nps).toBeCloseTo(45);
        expect(st.distribution!.map(b => b.member.score)).toEqual(SCORES);
        expect(st.distribution![10].share).toBeCloseTo(0.35);
        expect(st.distribution![1].count).toBeNull();
        expect(st.distribution![7].group).toBe("passives");
    });

    test("regras de nota configuráveis", () => {
        const data = read(matrix({
            scores: SCORES,
            measures: [{ role: "responses", name: "Respostas" }],
            cell: (_p, s) => (s === null ? 100 : DIST[s as number] ?? null)
        }));
        const st = computeStats(data, data.overall!, { promoterMin: 8, detractorMax: 6 });
        expect(st.counts).toEqual({ promoters: 75, passives: 10, detractors: 15 });
        expect(st.nps).toBeCloseTo(60);
    });

    test("contagens de promotores e detratores com Respostas (neutros pela diferença)", () => {
        const data = read(matrix({
            measures: [{ role: "promoters", name: "Promotores" }, { role: "detractors", name: "Detratores" }, { role: "responses", name: "Respostas" }],
            cell: (_p, _s, m) => [180, 20, 250][m]
        }));
        const st = computeStats(data, data.overall!);
        expect(st.counts).toEqual({ promoters: 180, passives: 50, detractors: 20 });
        expect(st.nps).toBeCloseTo(64);
        expect(st.margin).not.toBeNull();
    });

    test("contagens sem Neutros nem Respostas: não dá para calcular as proporções", () => {
        const data = read(matrix({
            measures: [{ role: "promoters", name: "Promotores" }, { role: "detractors", name: "Detratores" }],
            cell: (_p, _s, m) => [180, 20][m]
        }));
        const st = computeStats(data, data.overall!);
        expect(st.shares).toBeNull();
        expect(st.nps).toBeNull();
    });

    test("porcentagens de promotores e detratores (neutros = o resto)", () => {
        const data = read(matrix({
            measures: [
                { role: "promoters", name: "% Promotores", format: "0.0%" },
                { role: "detractors", name: "% Detratores", format: "0.0%" },
                { role: "responses", name: "Respostas" }
            ],
            cell: (_p, _s, m) => [0.78, 0.06, 248][m]
        }));
        const st = computeStats(data, data.overall!);
        expect(st.shares!.passives).toBeCloseTo(0.16);
        expect(st.nps).toBeCloseTo(72);
        expect(st.responses).toBe(248);
        expect(st.counts).toBeNull();
    });

    test("medida NPS pronta vale mais que a conta; em % vira pontos; comparações e meta na mesma escala", () => {
        const data = read(matrix({
            measures: [
                { role: "nps", name: "NPS", format: "0%" },
                { role: "promoters", name: "% Promotores", format: "0%" },
                { role: "detractors", name: "% Detratores", format: "0%" },
                { role: "comparison", name: "NPS mês anterior", format: "0%" },
                { role: "comparison", name: "NPS ano anterior" },
                { role: "comparisonText", name: "Texto mês" },
                { role: "target", name: "Meta" }
            ],
            cell: (_p, _s, m) => [0.88, 0.9, 0.03, 0.87, 0.82, "vs out/26", 0.8][m]
        }));
        const st = computeStats(data, data.overall!);
        expect(st.nps).toBeCloseTo(88);
        expect(st.computed).toBeCloseTo(87);
        expect(st.comparisons[0].value).toBeCloseTo(87);
        expect(st.comparisons[0].delta).toBeCloseTo(1);
        expect(st.comparisons[0].text).toBe("vs out/26");
        // Sem formato próprio, segue o formato do NPS (0,82 → 82).
        expect(st.comparisons[1].value).toBeCloseTo(82);
        expect(st.comparisons[1].text).toBeNull();
        expect(st.target).toBeCloseTo(80);
    });

    test("Período: um ponto por mês e o total geral do subtotal das linhas", () => {
        const months = ["jan", "fev", "mar"];
        const byMonth: Record<string, number[]> = { jan: [50, 30, 20], fev: [60, 25, 15], mar: [70, 20, 10] };
        const data = read(matrix({
            periods: months,
            measures: [{ role: "promoters", name: "P" }, { role: "passives", name: "N" }, { role: "detractors", name: "D" }],
            cell: (p, _s, m) => (p === null ? [180, 75, 45][m] : byMonth[p][m])
        }));
        expect(data.hasPeriod).toBe(true);
        expect(data.periods.map(p => p.label)).toEqual(months);
        expect(computeStats(data, data.periods[2].cells).nps).toBeCloseTo(60);
        expect(computeStats(data, data.overall!).nps).toBeCloseTo(45);
    });

    test("Período sem subtotal: não há total geral", () => {
        const data = read(matrix({
            periods: ["jan"],
            measures: [{ role: "nps", name: "NPS" }],
            cell: () => 50,
            noRowSubtotal: true
        }));
        expect(data.overall).toBeUndefined();
        expect(data.periods).toHaveLength(1);
    });

    test("nota em branco não entra na conta", () => {
        const data = read(matrix({
            scores: [9, 10, "(Em branco)"],
            measures: [{ role: "responses", name: "Respostas" }],
            cell: (_p, s) => (s === null ? 12 : s === 9 ? 4 : s === 10 ? 6 : 2)
        }));
        const st = computeStats(data, data.overall!);
        expect(st.responses).toBe(10);
        expect(st.nps).toBeCloseTo(100);
        expect(st.distribution!.map(b => b.member.score)).toEqual([9, 10]);
    });

    test("sem campos suficientes: missing", () => {
        const r = readMatrix(matrix({ measures: [{ role: "responses", name: "Respostas" }], cell: () => 10 }), label);
        expect(r.missing).toBe(true);
        expect(readMatrix(undefined, label).missing).toBe(true);
    });

    test("título dinâmico e dicas", () => {
        const data = read(matrix({
            measures: [{ role: "nps", name: "NPS" }, { role: "title", name: "Título" }, { role: "tooltips", name: "Extra" }],
            cell: (_p, _s, m) => [40, "NPS · nov/26", 7][m]
        }));
        const st = computeStats(data, data.overall!);
        expect(st.title).toBe("NPS · nov/26");
        expect(st.tips).toEqual([7]);
    });
});

describe("faixas, escala e margem de erro", () => {
    const zones = parseZones(-100, 100, "0; 50;75");

    test("parseZones ordena, descarta repetidos e limites fora da escala", () => {
        expect(zones.bounds).toEqual([0, 50, 75]);
        expect(parseZones(-100, 100, "75;0;0;150;abc;50").bounds).toEqual([0, 50, 75]);
        expect(parseZones(100, -100, "0").min).toBe(-100);
    });

    test("zoneOf: limites pertencem à faixa de baixo", () => {
        expect(zoneOf(-12, zones)).toBe(0);
        expect(zoneOf(0, zones)).toBe(0);
        expect(zoneOf(1, zones)).toBe(1);
        expect(zoneOf(50, zones)).toBe(1);
        expect(zoneOf(75, zones)).toBe(2);
        expect(zoneOf(76, zones)).toBe(3);
        expect(zoneOf(roundTo(75.4, 0), zones)).toBe(2);
    });

    test("gaugePosition proporcional e com faixas iguais", () => {
        expect(gaugePosition(0, zones, false)).toBeCloseTo(0.5);
        expect(gaugePosition(0, zones, true)).toBeCloseTo(0.25);
        expect(gaugePosition(62.5, zones, true)).toBeCloseTo(0.625);
        expect(gaugePosition(200, zones, true)).toBe(1);
        expect(gaugePosition(-200, zones, false)).toBe(0);
    });

    test("margem de erro do NPS", () => {
        // p = 0,6, d = 0,15, n = 100: var = (0,75 − 0,2025) / 100 → ± 14,5 pts
        expect(marginOfError({ promoters: 0.6, passives: 0.25, detractors: 0.15 }, 100)).toBeCloseTo(14.5, 1);
        expect(marginOfError({ promoters: 1, passives: 0, detractors: 0 }, 50)).toBe(0);
        expect(marginOfError(null, 100)).toBeNull();
        expect(marginOfError({ promoters: 0.5, passives: 0.5, detractors: 0 }, 1)).toBeNull();
    });

    test("trendDomain ajustado, com mínimo de 20 pontos e pontas redondas", () => {
        expect(trendDomain([82, 85, 88], [], zones, false)).toEqual([70, 100]);
        expect(trendDomain([82, 85, 88], [], zones, true)).toEqual([-100, 100]);
        expect(trendDomain([null], [], zones, false)).toEqual([-100, 100]);
        const [lo, hi] = trendDomain([90, 100], [70], zones, false);
        expect(lo).toBeLessThanOrEqual(70);
        expect(hi).toBe(100);
    });

    test("roundShares mantém a soma em 100%", () => {
        // 55, 3 e 4 de 62: 88,7% · 4,8% · 6,5% → 89 · 5 · 6 (soma 100)
        const r = roundShares([55 / 62, 3 / 62, 4 / 62], 0);
        expect(r.map(v => Math.round(v * 100))).toEqual([89, 5, 6]);
        const t = roundShares([1 / 3, 1 / 3, 1 / 3], 0);
        expect(Math.round(t.reduce((a, b) => a + b, 0) * 100)).toBe(100);
        expect(t.map(v => Math.round(v * 100))).toEqual([34, 33, 33]);
        expect(roundShares([0.5, 0.2], 0)).toEqual([0.5, 0.2]);
    });

    test("formulaParts fecha a conta com o NPS mostrado", () => {
        // 88,7% − 6,5% = 82,2 → NPS 82; com as % inteiras da legenda daria 89 − 6 = 83
        const f = formulaParts(55 / 62, 4 / 62, { promoters: 0.89, detractors: 0.06 }, 100 * 51 / 62, 0, 0);
        expect(f.decimals).toBe(1);
        expect(f.promoters).toBeCloseTo(0.887, 6);
        expect(f.detractors).toBeCloseTo(0.065, 6);
        const g = formulaParts(0.78, 0.06, { promoters: 0.78, detractors: 0.06 }, 72, 0, 0);
        expect(g).toEqual({ promoters: 0.78, detractors: 0.06, decimals: 0 });
    });

    test("DEFAULT_RULES", () => {
        expect(DEFAULT_RULES).toEqual({ promoterMin: 9, detractorMax: 6 });
    });
});
