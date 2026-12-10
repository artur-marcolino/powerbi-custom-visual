import powerbi from "powerbi-visuals-api";

import { BAR_GAP, Box, PAIR_GAP, barLayout, insideSpot, placeMarkLabels, polylineBand, stackAbove, stackBelow } from "../src/labels";
import { categoryPeriod, findCategory, parsePeriod } from "../src/marks";
import {
    AVERAGE_KEY, HcData, ViewOptions, buildView, labelStep, movingAverage, normalizePicked, readMatrix, resolveCombine, selectiveLabels, unitOf
} from "../src/viewModel";

import DataViewMatrix = powerbi.DataViewMatrix;
import DataViewMatrixNode = powerbi.DataViewMatrixNode;
import PrimitiveValue = powerbi.PrimitiveValue;

interface FakeMeasure {
    role: string;
    name: string;
    format?: string;
}

/**
 * Matriz de mentira como o Power BI entrega: Eixo nas linhas (um ou dois níveis), Legenda nas colunas
 * (com subtotal) e as medidas como último nível das colunas.
 * `cell(linha, item da legenda ou "total", medida)` dá o valor.
 */
function fakeMatrix(
    rows: PrimitiveValue[][], measures: FakeMeasure[], legend: string[] | undefined,
    cell: (row: number, member: number | "total", measure: number) => PrimitiveValue
): DataViewMatrix {
    const valueSources = measures.map((m, i) => ({
        displayName: m.name, queryName: `m.${m.name}`, roles: { [m.role]: true }, format: m.format, isMeasure: true, index: i
    }));
    const leafKeys: Array<[number | "total", number]> = [];
    let columnsRoot: DataViewMatrixNode;
    let columnLevels: powerbi.DataViewHierarchyLevel[];
    const measureLeaves = (level: number, member: number | "total"): DataViewMatrixNode[] => measures.map((_, i) => {
        leafKeys.push([member, i]);
        return { level, levelSourceIndex: i, levelValues: [{ value: undefined as unknown as PrimitiveValue, levelSourceIndex: i }] } as DataViewMatrixNode;
    });
    if (legend) {
        const members: DataViewMatrixNode[] = legend.map((name, k) => ({
            level: 0, value: name, levelValues: [{ value: name, levelSourceIndex: 0 }], children: measureLeaves(1, k)
        } as DataViewMatrixNode));
        members.push({ level: 0, isSubtotal: true, children: measureLeaves(1, "total") } as DataViewMatrixNode);
        columnsRoot = { children: members } as DataViewMatrixNode;
        columnLevels = [{ sources: [{ displayName: "Tipo", queryName: "t.tipo", roles: { legend: true } }] }, { sources: valueSources }] as powerbi.DataViewHierarchyLevel[];
    } else {
        columnsRoot = { children: measureLeaves(0, "total") } as DataViewMatrixNode;
        columnLevels = [{ sources: valueSources }] as powerbi.DataViewHierarchyLevel[];
    }
    const depth = rows[0].length;
    const rowRoot: DataViewMatrixNode = { children: [] } as DataViewMatrixNode;
    rows.forEach((path, r) => {
        let parent = rowRoot;
        path.forEach((value, level) => {
            parent.children = parent.children || [];
            let node = parent.children.find(n => n.value === value);
            if (!node || level === depth - 1) {
                node = { level, value, levelValues: [{ value, levelSourceIndex: 0 }] } as DataViewMatrixNode;
                parent.children.push(node);
            }
            if (level === depth - 1) {
                const values: { [key: number]: powerbi.DataViewMatrixNodeValue } = {};
                leafKeys.forEach(([member, measure], j) => { values[j] = { value: cell(r, member, measure) }; });
                node.values = values;
            }
            parent = node;
        });
    });
    const rowLevels = Array.from({ length: depth }, (_, i) => ({ sources: [{ displayName: i === 0 && depth > 1 ? "Ano" : "Mês", queryName: `c.${i}`, roles: { axis: true } }] }));
    return {
        rows: { root: rowRoot, levels: rowLevels },
        columns: { root: columnsRoot, levels: columnLevels },
        valueSources
    } as unknown as DataViewMatrix;
}

const label = (v: PrimitiveValue | undefined): string => String(v);

const options = (over: Partial<ViewOptions> = {}): ViewOptions => ({
    columnMode: "stack", legendMode: "stack", metric: 0, cumulative: false, reset: "auto",
    accumulateLines: false, hidden: new Set<string>(), sort: "model", ...over
});

function read(matrix: DataViewMatrix): HcData {
    const result = readMatrix(matrix, label);
    if (!result.data) {
        throw new Error("sem dados: " + result.missing.join(","));
    }
    return result.data;
}

describe("leitura da matriz", () => {
    it("sem eixo e sem colunas pede os dois", () => {
        expect(readMatrix(undefined, label).missing).toEqual(["axis", "columns"]);
    });

    it("uma medida, um nível", () => {
        const data = read(fakeMatrix([["jan"], ["fev"], ["mar"]], [{ role: "columns", name: "Admissões" }], undefined,
            (r) => [100, 120, 90][r]));
        expect(data.categories.map(c => c.label)).toEqual(["jan", "fev", "mar"]);
        expect(data.columns).toHaveLength(1);
        expect(data.columns[0].values).toEqual([100, 120, 90]);
        expect(data.hasLegend).toBe(false);
        expect(data.levels).toBe(1);
    });

    it("dois níveis (Ano › Mês): grupos e virada do ano", () => {
        const rows = [[2025, "nov"], [2025, "dez"], [2026, "jan"], [2026, "fev"]];
        const data = read(fakeMatrix(rows, [{ role: "columns", name: "A" }], undefined, r => r + 1));
        expect(data.levels).toBe(2);
        expect(data.categories.map(c => c.groupLabel)).toEqual(["2025", "2025", "2026", "2026"]);
        expect(data.categories.map(c => c.reset)).toEqual([true, false, true, false]);
        expect(data.categories[2].path).toEqual(["2026", "jan"]);
    });

    it("datas num nível só: o ano da data separa o acumulado", () => {
        const rows = [[new Date(2025, 11, 1)], [new Date(2026, 0, 1)], [new Date(2026, 1, 1)]];
        const data = read(fakeMatrix(rows, [{ role: "columns", name: "A" }], undefined, () => 1));
        expect(data.categories.map(c => c.reset)).toEqual([true, true, false]);
    });

    it("legenda: uma série por item; comparação e linhas na categoria inteira (subtotal)", () => {
        const measures = [{ role: "columns", name: "Desligamentos" }, { role: "comparison", name: "LY" }, { role: "lines", name: "Turnover" }];
        const values: Record<string, number[]> = { "0": [10, 12], "1": [5, 4] };
        const data = read(fakeMatrix([["jan"], ["fev"]], measures, ["Voluntário", "Involuntário"], (r, member, m) => {
            if (member === "total") {
                return m === 0 ? values["0"][r] + values["1"][r] : m === 1 ? [14, 15][r] : [0.02, 0.021][r];
            }
            return m === 0 ? values[String(member)][r] : 999;
        }));
        expect(data.hasLegend).toBe(true);
        expect(data.columns.map(c => c.name)).toEqual(["Voluntário", "Involuntário"]);
        expect(data.columns[0].values).toEqual([10, 12]);
        expect(data.comparisons[0].values).toEqual([14, 15]);
        expect(data.lines[0].values).toEqual([0.02, 0.021]);
    });

    it("medida de texto nos indicadores fica como texto", () => {
        const data = read(fakeMatrix([["jan"]], [{ role: "columns", name: "A" }, { role: "indicators", name: "Obs" }], undefined,
            (_, __, m) => (m === 0 ? 1 : "pico")));
        expect(data.indicators[0].texts).toEqual(["pico"]);
        expect(data.indicators[0].values).toEqual([null]);
    });
});

describe("vista", () => {
    const twoYears = (): HcData => read(fakeMatrix(
        [[2025, "nov"], [2025, "dez"], [2026, "jan"], [2026, "fev"]],
        [{ role: "columns", name: "Admissões" }, { role: "comparison", name: "Admissões LY" }, { role: "lines", name: "Taxa" }, { role: "indicators", name: "% abonado" }],
        undefined,
        (r, _, m) => [[10, 20, 30, 40], [8, 18, 35, 30], [0.1, 0.2, 0.3, 0.4], [0.5, 0.5, 0.5, 0.5]][m][r]
    ));

    it("mensal: valores como vêm; comparação contra o total", () => {
        const view = buildView(twoYears(), options());
        expect(view.columns[0].values).toEqual([10, 20, 30, 40]);
        expect(view.comparisons[0].target).toBe(-1);
        expect(view.totals[0]).toEqual([10, 20, 30, 40]);
        expect(view.indicators).toHaveLength(1);
    });

    it("acumulado recomeça no ano; linhas não acumulam; indicadores somem", () => {
        const view = buildView(twoYears(), options({ cumulative: true }));
        expect(view.columns[0].values).toEqual([10, 30, 30, 70]);
        expect(view.comparisons[0].values).toEqual([8, 26, 35, 65]);
        expect(view.lines[0].values).toEqual([0.1, 0.2, 0.3, 0.4]);
        expect(view.indicators).toHaveLength(0);
    });

    it("acumulado sem recomeçar", () => {
        const view = buildView(twoYears(), options({ cumulative: true, reset: "never" }));
        expect(view.columns[0].values).toEqual([10, 30, 60, 100]);
    });

    it("série escondida na legenda some do desenho e do total", () => {
        const data = twoYears();
        const view = buildView(data, options({ hidden: new Set([data.comparisons[0].key]) }));
        expect(view.comparisons).toHaveLength(0);
        expect(view.legend.find(l => l.kind === "comparison")?.hidden).toBe(true);
    });

    const threeMeasures = (): HcData => read(fakeMatrix([["jan"], ["fev"]], [
        { role: "columns", name: "Admissões" }, { role: "columns", name: "Desligamentos" },
        { role: "comparison", name: "Admissões LY" }, { role: "comparison", name: "Desligamentos LY" }
    ], undefined, (r, _, m) => [[10, 20], [5, 6], [9, 18], [4, 7]][m][r]));

    it("alternar: só a medida ativa e a comparação da mesma posição", () => {
        const view = buildView(threeMeasures(), options({ columnMode: "switch", metric: 1 }));
        expect(view.columns.map(c => c.series.name)).toEqual(["Desligamentos"]);
        expect(view.comparisons.map(c => c.series.name)).toEqual(["Desligamentos LY"]);
        expect(view.switchable).toEqual(["Admissões", "Desligamentos"]);
    });

    it("lado a lado: cada comparação com a sua coluna", () => {
        const view = buildView(threeMeasures(), options({ columnMode: "group" }));
        expect(view.slots).toBe(2);
        expect(view.comparisons.map(c => c.target)).toEqual([0, 1]);
        expect(view.totals).toEqual([[10, 20], [5, 6]]);
    });

    it("empilhado: total é a soma; comparações contra o total", () => {
        const view = buildView(threeMeasures(), options({ columnMode: "stack" }));
        expect(view.slots).toBe(1);
        expect(view.totals[0]).toEqual([15, 26]);
        expect(view.comparisons.every(c => c.target === -1)).toBe(true);
    });

    it("medida ativa fora do intervalo fica na última", () => {
        expect(buildView(threeMeasures(), options({ columnMode: "switch", metric: 9 })).metric).toBe(1);
    });

    it("ordenação por valor (decrescente)", () => {
        const view = buildView(twoYears(), options({ sort: "desc" }));
        expect(view.order).toEqual([3, 2, 1, 0]);
        expect(view.sorted).toBe(true);
    });

    it("legenda com várias medidas: seletor alterna a medida", () => {
        const data = read(fakeMatrix([["jan"]], [{ role: "columns", name: "Qtd" }, { role: "columns", name: "Valor" }], ["A", "B"],
            (_, member, m) => (member === "total" ? 0 : (m + 1) * 10 + (member as number))));
        const view = buildView(data, options({ metric: 1 }));
        expect(view.switchable).toHaveLength(2);
        expect(view.columns.map(c => c.values[0])).toEqual([20, 21]);
        expect(view.columns.map(c => c.colorIndex)).toEqual([0, 1]);
    });
});

describe("seletor com várias medidas (escolhidas)", () => {
    // Vendas (quantidade), Lucro (R$) e Receita (R$), cada uma com a comparação do ano anterior.
    const sales = (): HcData => read(fakeMatrix([["jan"], ["fev"], ["mar"]], [
        { role: "columns", name: "Vendas", format: "#,0" }, { role: "columns", name: "Lucro", format: "\\R$ #,0.00" },
        { role: "columns", name: "Receita", format: "\\R$ #,0.00" },
        { role: "comparison", name: "Vendas LY", format: "#,0" }, { role: "comparison", name: "Lucro LY", format: "\\R$ #,0.00" },
        { role: "comparison", name: "Receita LY", format: "\\R$ #,0.00" },
        { role: "lines", name: "Margem", format: "0.0%" }
    ], undefined, (r, _, m) => [
        [120, 130, 125], [35000, 41000, 39000], [90000, 98000, 95000],
        [110, 128, 119], [30000, 40000, 37000], [85000, 97000, 99000], [0.38, 0.42, 0.41]
    ][m][r]));
    const pick = (over: Partial<ViewOptions> = {}): ViewOptions => options({ columnMode: "pick", ...over });

    it("sem escolha: só a primeira, com a sua comparação", () => {
        const view = buildView(sales(), pick());
        expect(view.picked).toEqual([0]);
        expect(view.combine).toBeNull();
        expect(view.switchable).toEqual(["Vendas", "Lucro", "Receita"]);
        expect(view.columns.map(c => c.series.name)).toEqual(["Vendas"]);
        expect(view.comparisons.map(c => c.series.name)).toEqual(["Vendas LY"]);
        expect(view.lines.map(l => l.series.name)).toEqual(["Margem"]);
    });

    it("uma escolhida: igual ao seletor de uma por vez", () => {
        const view = buildView(sales(), pick({ picked: [1] }));
        expect(view.columns.map(c => c.series.name)).toEqual(["Lucro"]);
        expect(view.comparisons.map(c => c.series.name)).toEqual(["Lucro LY"]);
        expect(view.metric).toBe(1);
    });

    it("automático, mesma unidade e tamanhos parecidos: lado a lado, cada comparação na sua coluna", () => {
        const view = buildView(sales(), pick({ picked: [2, 1] }));
        expect(view.picked).toEqual([1, 2]);
        expect(view.combine).toBe("group");
        expect(view.slots).toBe(2);
        expect(view.columns.map(c => [c.series.name, c.slot])).toEqual([["Lucro", 0], ["Receita", 1]]);
        expect(view.comparisons.map(c => [c.series.name, c.target])).toEqual([["Lucro LY", 0], ["Receita LY", 1]]);
    });

    it("automático, unidades diferentes (quantidade e R$): a 1ª em colunas, a outra em linha com escala própria", () => {
        const view = buildView(sales(), pick({ picked: [0, 1] }));
        expect(view.combine).toBe("lines");
        expect(view.slots).toBe(1);
        expect(view.columns.map(c => c.series.name)).toEqual(["Vendas"]);
        expect(view.comparisons.map(c => [c.series.name, c.target])).toEqual([["Vendas LY", -1]]);
        expect(view.lines.map(l => [l.series.name, l.ownScale])).toEqual([["Margem", false], ["Lucro", true]]);
        expect(view.legend.map(l => [l.name, l.kind])).toEqual([["Vendas", "column"], ["Vendas LY", "comparison"], ["Margem", "line"], ["Lucro", "line"]]);
    });

    it("automático, mesmo formato mas uma mais de 10 vezes maior: escala própria", () => {
        const data = read(fakeMatrix([["jan"], ["fev"]], [{ role: "columns", name: "A" }, { role: "columns", name: "B" }], undefined,
            (r, _, m) => [[5, 6], [500, 650]][m][r]));
        expect(buildView(data, pick({ picked: [0, 1] })).combine).toBe("lines");
        const close = read(fakeMatrix([["jan"], ["fev"]], [{ role: "columns", name: "A" }, { role: "columns", name: "B" }], undefined,
            (r, _, m) => [[50, 60], [300, 350]][m][r]));
        expect(buildView(close, pick({ picked: [0, 1] })).combine).toBe("group");
    });

    it("escolha do painel vale mais que o automático", () => {
        expect(buildView(sales(), pick({ picked: [0, 1], combine: "group" })).slots).toBe(2);
        const stacked = buildView(sales(), pick({ picked: [1, 2], combine: "stack" }));
        expect(stacked.slots).toBe(1);
        expect(stacked.totals[0]).toEqual([125000, 139000, 134000]);
        expect(stacked.comparisons.map(c => [c.series.name, c.target])).toEqual([["Lucro LY", -1], ["Receita LY", -1]]);
        expect(buildView(sales(), pick({ picked: [1, 2], combine: "lines" })).lines.map(l => l.series.name)).toEqual(["Margem", "Receita"]);
    });

    it("todas lado a lado: comparação de cada uma na sua coluna", () => {
        const view = buildView(sales(), pick({ picked: [0, 1, 2], combine: "group" }));
        expect(view.slots).toBe(3);
        expect(view.comparisons.map(c => c.target)).toEqual([0, 1, 2]);
    });

    it("medida que virou linha soma no acumulado como as colunas e some quando escondida na legenda", () => {
        const data = sales();
        const view = buildView(data, pick({ picked: [0, 1], cumulative: true }));
        expect(view.lines.find(l => l.ownScale)?.values).toEqual([35000, 76000, 115000]);
        expect(view.lines.find(l => !l.ownScale)?.values).toEqual([0.38, 0.42, 0.41]);
        const hidden = buildView(data, pick({ picked: [0, 1], hidden: new Set([data.columns[1].key]) }));
        expect(hidden.lines.map(l => l.series.name)).toEqual(["Margem"]);
        expect(hidden.legend.find(l => l.name === "Lucro")?.hidden).toBe(true);
    });

    it("com Legenda, o modo escolher alterna uma medida por vez", () => {
        const data = read(fakeMatrix([["jan"]], [{ role: "columns", name: "Qtd" }, { role: "columns", name: "Valor" }], ["A", "B"],
            (_, member, m) => (member === "total" ? 0 : (m + 1) * 10 + (member as number))));
        const view = buildView(data, pick({ picked: [0, 1], metric: 1 }));
        expect(view.picked).toEqual([]);
        expect(view.columns.map(c => c.values[0])).toEqual([20, 21]);
    });

    it("uma medida só: sem seletor", () => {
        const data = read(fakeMatrix([["jan"]], [{ role: "columns", name: "Qtd" }], undefined, () => 1));
        const view = buildView(data, pick({ picked: [0] }));
        expect(view.switchable).toEqual([]);
        expect(view.picked).toEqual([]);
    });

    it("escolhidas: em ordem, sem repetir e só as que existem; nenhuma = a primeira", () => {
        expect(normalizePicked([2, 0, 2, 9, -1], 3)).toEqual([0, 2]);
        expect(normalizePicked([], 3)).toEqual([0]);
        expect(normalizePicked(undefined, 2)).toEqual([0]);
    });

    it("unidade pelo formato", () => {
        expect(unitOf("0.0%")).toBe("pct");
        expect(unitOf("\\R$ #,0.00")).toBe("cur");
        expect(unitOf("\"R$\" #,0")).toBe("cur");
        expect(unitOf("$#,0")).toBe("cur");
        expect(unitOf("#,0")).toBe("num");
        expect(unitOf(undefined)).toBe("num");
        expect(resolveCombine("stack", sales(), [0, 1])).toBe("stack");
    });
});

describe("rótulos", () => {
    it("cabem: todos", () => {
        expect([...selectiveLabels([1, null, 3], true)].sort()).toEqual([0, 2]);
    });

    it("não cabem: último, maior e menor", () => {
        expect([...selectiveLabels([5, 9, 1, 4], false)].sort()).toEqual([1, 2, 3]);
    });

    it("passo dos rótulos do eixo", () => {
        expect(labelStep(40, 30)).toBe(1);
        expect(labelStep(20, 30)).toBe(2);
        expect(labelStep(10, 30)).toBe(4);
    });
});

describe("nomes personalizados", () => {
    const matrix = (): DataViewMatrix => fakeMatrix([["jan"]], [
        { role: "columns", name: "Admissões" }, { role: "columns", name: "Valor" },
        { role: "comparison", name: "Admissões LY" }, { role: "lines", name: "Turnover" }
    ], undefined, (_, __, m) => m + 1);

    it("trocam o nome na legenda e no seletor; o original fica em field", () => {
        const names: Record<string, string> = { "m.Admissões": "Entradas", "m.Admissões LY": "Ano passado", "m.Turnover": "  " };
        const result = readMatrix(matrix(), label, source => names[source.queryName!]);
        const data = result.data!;
        expect(data.columns.map(c => c.name)).toEqual(["Entradas", "Valor"]);
        expect(data.columns.map(c => c.field)).toEqual(["Admissões", "Valor"]);
        expect(data.comparisons[0].name).toBe("Ano passado");
        expect(data.lines[0].name).toBe("Turnover");
        expect(data.metricNames).toEqual(["Entradas", "Valor"]);
        const view = buildView(data, options({ columnMode: "switch" }));
        expect(view.switchable).toEqual(["Entradas", "Valor"]);
        expect(view.legend.map(l => l.name)).toEqual(["Entradas", "Ano passado", "Turnover"]);
    });

    it("item da legenda: nome pelo item", () => {
        const m = fakeMatrix([["jan"]], [{ role: "columns", name: "Qtd" }], ["A", "B"], () => 1);
        const data = readMatrix(m, label, (_, member) => (member?.label === "B" ? "Bê" : undefined)).data!;
        expect(data.columns.map(c => c.name)).toEqual(["A", "Bê"]);
        expect(data.columns.map(c => c.field)).toEqual(["A", "B"]);
    });
});

describe("posição dos rótulos de dados", () => {
    const tick = (y: number): Box => ({ x0: 0, x1: 40, y0: y - 2.5, y1: y + 2.5 });

    it("acima: encosta na coluna e sobe acima do traço que estaria por baixo do rótulo", () => {
        const column: Box = { x0: 10, x1: 30, y0: 100, y1: 200 };
        expect(stackAbove(12, 28, 100, 11, [column])).toEqual({ x0: 12, x1: 28, y0: 86, y1: 97 });
        const box = stackAbove(12, 28, 100, 11, [column, tick(92)]);
        expect(box.y1).toBeLessThanOrEqual(92 - 2.5 - 3);
    });

    it("abaixo: coluna negativa", () => {
        const column: Box = { x0: 10, x1: 30, y0: 200, y1: 260 };
        expect(stackBelow(12, 28, 260, 11, [column]).y0).toBe(263);
    });

    it("obstáculo fora do alcance horizontal não empurra", () => {
        const far: Box = { x0: 100, x1: 140, y0: 80, y1: 100 };
        expect(stackAbove(0, 20, 100, 11, [far]).y1).toBe(100);
    });

    it("dentro, no topo: sem traço fica no topo; com o traço no topo, logo abaixo dele", () => {
        expect(insideSpot(12, 28, 103, 197, 11, "end", true, [])).toBe(103);
        const spot = insideSpot(12, 28, 103, 197, 11, "end", true, [tick(108)])!;
        expect(spot).toBeCloseTo(108 + 2.5 + 3);
    });

    it("dentro, no meio e na base desviam do traço", () => {
        const mid = insideSpot(12, 28, 100, 200, 11, "center", true, [tick(150)])!;
        expect(mid + 11 <= 150 - 2.5 - 3 || mid >= 150 + 2.5 + 3).toBe(true);
        const base = insideSpot(12, 28, 100, 200, 11, "base", true, [tick(195)])!;
        expect(base + 11).toBeLessThanOrEqual(195 - 2.5 - 3);
    });

    it("coluna negativa: a ponta é embaixo", () => {
        expect(insideSpot(12, 28, 100, 200, 11, "end", false, [])).toBe(189);
        expect(insideSpot(12, 28, 100, 200, 11, "base", false, [])).toBe(100);
    });

    it("não cabe dentro: null", () => {
        expect(insideSpot(12, 28, 100, 108, 11, "end", true, [])).toBeNull();
        expect(insideSpot(12, 28, 100, 115, 11, "end", true, [tick(107)])).toBeNull();
    });

    it("faixa da linha tracejada: ponto e trechos até os vizinhos", () => {
        const points = [{ x: 0, y: 100 }, { x: 50, y: 80 }, { x: 100, y: 120 }];
        expect(polylineBand(points, 1, 40, 60, 0)).toEqual({ y0: 80, y1: 88 });
        expect(polylineBand(points, 1, 40, 60, 4)).toEqual({ y0: 76, y1: 92 });
        expect(polylineBand([null, { x: 50, y: 80 }, null], 1, 40, 60, 0)).toEqual({ y0: 80, y1: 80 });
        expect(polylineBand(points, 1, 40, 60, 0)!.y1).toBeCloseTo(88);
        expect(polylineBand([null, null], 0, 0, 10, 0)).toBeNull();
    });
});

describe("coluna ao lado (ordem das colunas de cada período)", () => {
    it("sem o estilo: só as colunas das medidas, 2px entre elas", () => {
        expect(barLayout(1, [0], false)).toEqual({ side: false, bars: 1, slotBar: [0], cmpBar: [-1], offset: [0], gaps: 0 });
        expect(barLayout(2, [0, 1], false)).toMatchObject({ bars: 2, slotBar: [0, 1], offset: [0, BAR_GAP] });
    });

    it("sem comparação: igual a sem o estilo", () => {
        expect(barLayout(2, [], true)).toMatchObject({ side: false, bars: 2, slotBar: [0, 1] });
    });

    it("uma medida: a comparação à esquerda, colada na coluna (também quando compara o total)", () => {
        expect(barLayout(1, [0], true)).toEqual({ side: true, bars: 2, slotBar: [1], cmpBar: [0], offset: [0, BAR_GAP], gaps: BAR_GAP });
        expect(barLayout(1, [-1], true)).toMatchObject({ bars: 2, slotBar: [1], cmpBar: [0], gaps: BAR_GAP });
    });

    it("duas medidas lado a lado: cada comparação ao lado da sua, pares afastados", () => {
        expect(barLayout(2, [0, 1], true)).toEqual({
            side: true, bars: 4, slotBar: [1, 3], cmpBar: [0, 2],
            offset: [0, BAR_GAP, BAR_GAP + PAIR_GAP, 2 * BAR_GAP + PAIR_GAP], gaps: 2 * BAR_GAP + PAIR_GAP
        });
    });

    it("legenda agrupada: a comparação do total antes do grupo, que fica junto", () => {
        expect(barLayout(2, [-1], true)).toEqual({
            side: true, bars: 3, slotBar: [1, 2], cmpBar: [0], offset: [0, PAIR_GAP, PAIR_GAP + BAR_GAP], gaps: PAIR_GAP + BAR_GAP
        });
    });

    it("duas comparações da mesma medida: as duas antes dela", () => {
        expect(barLayout(1, [0, 0], true)).toMatchObject({ bars: 3, slotBar: [2], cmpBar: [0, 1], offset: [0, BAR_GAP, 2 * BAR_GAP] });
    });
});

describe("média móvel", () => {
    it("média dos últimos N períodos; a linha começa com a janela inteira", () => {
        expect(movingAverage([10, 20, 30, 40, 50], 3, false)).toEqual([null, null, 20, 30, 40]);
    });

    it("parcial: nos primeiros períodos, com o que houver", () => {
        expect(movingAverage([10, 20, 30], 3, true)).toEqual([10, 15, 20]);
    });

    it("mês vazio no meio não entra na conta; mês sem valor (futuro) fica sem ponto", () => {
        expect(movingAverage([10, null, 30, 40, null], 3, false)).toEqual([null, null, 20, 35, null]);
    });

    const data = (): HcData => read(fakeMatrix(
        [[2025, "nov"], [2025, "dez"], [2026, "jan"], [2026, "fev"]],
        [{ role: "columns", name: "Admissões" }, { role: "comparison", name: "LY" }], ["A", "B"],
        (r, member, m) => (member === "total" ? (m === 0 ? [10, 20, 30, 40][r] : [4, 8, 12, 16][r]) : m === 0 ? [[6, 12, 18, 24], [4, 8, 12, 16]][member][r] : 0)
    ));
    const avg = { window: 2, partial: false, base: "columns" as const, name: "Média móvel (2 meses)" };

    const values = (view: ReturnType<typeof buildView>): Array<Array<number | null>> => view.averages.map(a => a.values);

    it("sobre a altura da coluna (pilha = total visível); esconder um item da legenda tira ele da média", () => {
        expect(values(buildView(data(), options({ average: avg })))).toEqual([[null, 15, 25, 35]]);
        expect(values(buildView(data(), options({ average: avg, hidden: new Set(["column:0:A"]) })))).toEqual([[null, 6, 10, 14]]);
    });

    it("colunas lado a lado: uma média para cada coluna", () => {
        const view = buildView(data(), options({ average: avg, legendMode: "group" }));
        expect(values(view)).toEqual([[null, 9, 15, 21], [null, 6, 10, 14]]);
        expect(view.averages.map(a => [a.key, a.name, a.slot])).toEqual([
            ["average:column:0:A", "Média móvel (2 meses) · A", 0],
            ["average:column:0:B", "Média móvel (2 meses) · B", 1]
        ]);
    });

    it("duas medidas lado a lado: uma média para cada medida, sem somar as duas", () => {
        const two = read(fakeMatrix(
            [[2026, "jan"], [2026, "fev"], [2026, "mar"]],
            [{ role: "columns", name: "Admissões" }, { role: "columns", name: "Desligamentos" }], undefined,
            (r, _, m) => [[10, 20, 30], [1, 3, 5]][m][r]
        ));
        const view = buildView(two, options({ average: avg, columnMode: "group" }));
        expect(values(view)).toEqual([[null, 15, 25], [null, 2, 4]]);
        // Empilhadas, a coluna do período é a soma das duas.
        expect(values(buildView(two, options({ average: avg, columnMode: "stack" })))).toEqual([[null, 17, 29]]);
    });

    it("sobre a comparação", () => {
        expect(values(buildView(data(), options({ average: { ...avg, base: "comparison" } })))).toEqual([[null, 6, 10, 14]]);
    });

    it("na legenda; escondida pela legenda, sem linha", () => {
        const view = buildView(data(), options({ average: avg, hidden: new Set([AVERAGE_KEY]) }));
        expect(view.legend.find(l => l.key === AVERAGE_KEY)).toMatchObject({ name: "Média móvel (2 meses)", kind: "average", hidden: true });
        expect(view.averages).toEqual([]);
    });

    it("some no acumulado e com o eixo ordenado por valor", () => {
        expect(buildView(data(), options({ average: avg, cumulative: true })).averages).toEqual([]);
        expect(buildView(data(), options({ average: avg, sort: "desc" })).averages).toEqual([]);
        expect(buildView(data(), options({ average: avg, sort: "desc" })).legend.some(l => l.key === AVERAGE_KEY)).toBe(false);
    });
});

describe("marcos: data digitada e períodos do eixo", () => {
    it("formatos de data aceitos", () => {
        expect(parsePeriod("15/03/2026")).toEqual({ d: 15, m: 3, y: 2026 });
        expect(parsePeriod("03/2026")).toEqual({ m: 3, y: 2026 });
        expect(parsePeriod("3/26")).toEqual({ m: 3, y: 2026 });
        expect(parsePeriod("2026-03")).toEqual({ y: 2026, m: 3 });
        expect(parsePeriod("2026-03-15")).toEqual({ y: 2026, m: 3, d: 15 });
        expect(parsePeriod("mar/26")).toEqual({ m: 3, y: 2026 });
        expect(parsePeriod("Março de 2026")).toEqual({ m: 3, y: 2026 });
        expect(parsePeriod("2026 mar")).toEqual({ y: 2026, m: 3 });
        expect(parsePeriod("março")).toEqual({ m: 3 });
        expect(parsePeriod("2026")).toEqual({ y: 2026 });
        expect(parsePeriod("Qtr 1")).toBeNull();
        expect(parsePeriod("13/2026")).toBeNull();
    });

    it("período de cada categoria: data, Ano › Mês, texto mês/ano, número do mês", () => {
        expect(categoryPeriod([new Date(2026, 2, 1)])).toEqual({ y: 2026, m: 3, d: 1 });
        expect(categoryPeriod([2026, "mar"])).toEqual({ y: 2026, m: 3 });
        expect(categoryPeriod([2026, "Qtr 1", "fevereiro"])).toEqual({ y: 2026, m: 2 });
        expect(categoryPeriod(["mar/26"])).toEqual({ y: 2026, m: 3 });
        expect(categoryPeriod([2026, 3])).toEqual({ y: 2026, m: 3 });
    });

    const axis = (values: PrimitiveValue[][]): [ReturnType<typeof categoryPeriod>[], string[][]] =>
        [values.map(categoryPeriod), values.map(v => v.map(String))];

    it("acha o mês no eixo Ano › Mês, em qualquer formato", () => {
        const [periods, labels] = axis([[2025, "dez"], [2026, "jan"], [2026, "fev"], [2026, "mar"]]);
        expect(findCategory(periods, labels, "mar/26")).toBe(3);
        expect(findCategory(periods, labels, "01/2026")).toBe(1);
        expect(findCategory(periods, labels, "15/02/2026")).toBe(2);
        expect(findCategory(periods, labels, "2026")).toBe(1);
        expect(findCategory(periods, labels, "abr/26")).toBe(-1);
        expect(findCategory(periods, labels, "")).toBe(-1);
    });

    it("eixo diário: o mesmo dia; sem dia, o primeiro do mês", () => {
        const [periods, labels] = axis([[new Date(2026, 2, 1)], [new Date(2026, 2, 2)], [new Date(2026, 2, 3)]]);
        expect(findCategory(periods, labels, "02/03/2026")).toBe(1);
        expect(findCategory(periods, labels, "03/2026")).toBe(0);
    });

    it("eixo só com meses (sem ano): o mês basta", () => {
        const [periods, labels] = axis([["jan"], ["fev"], ["mar"]]);
        expect(findCategory(periods, labels, "fev/2026")).toBe(1);
    });

    it("eixo de anos: o ano basta", () => {
        const [periods, labels] = axis([[2024], [2025], [2026]]);
        expect(findCategory(periods, labels, "03/2025")).toBe(1);
    });

    it("texto que não é data: rótulo igual no eixo", () => {
        const [periods, labels] = axis([["T1 2026"], ["T2 2026"]]);
        expect(findCategory(periods, labels, "t2 2026")).toBe(1);
    });

    it("medida de marcos (texto) lida por período", () => {
        const data = read(fakeMatrix([["jan"], ["fev"]], [{ role: "columns", name: "A" }, { role: "milestones", name: "Marco" }], undefined,
            (r, _, m) => (m === 0 ? 1 : r === 1 ? "Nova política" : null)));
        expect(data.milestones[0].texts).toEqual([null, "Nova política"]);
        expect(data.categories[1].raw).toEqual(["fev"]);
    });
});

describe("marcos: linhas dos textos no alto do gráfico", () => {
    it("textos afastados ficam todos na primeira linha, à direita do marco", () => {
        const p = placeMarkLabels([{ x: 10, width: 40 }, { x: 200, width: 40 }], 400, 3);
        expect(p.map(m => m.row)).toEqual([0, 0]);
        expect(p[0]).toEqual({ row: 0, anchor: "start", x0: 14, x1: 54 });
    });
    it("texto que encostaria no anterior desce uma linha", () => {
        const p = placeMarkLabels([{ x: 10, width: 80 }, { x: 60, width: 40 }], 400, 3);
        expect(p.map(m => m.row)).toEqual([0, 1]);
    });
    it("perto da borda direita o texto fica à esquerda da linha", () => {
        const p = placeMarkLabels([{ x: 390, width: 60 }], 400, 3);
        expect(p[0]).toEqual({ row: 0, anchor: "end", x0: 326, x1: 386 });
    });
    it("texto não passa por cima da linha de outro marco", () => {
        // O terceiro marco (x = 90) cairia no texto do primeiro (14..124): desce para a linha 1, ao lado do segundo.
        const p = placeMarkLabels([{ x: 10, width: 110 }, { x: 60, width: 20 }, { x: 90, width: 20 }], 400, 4);
        expect(p.map(m => m.row)).toEqual([0, 1, 1]);
    });
    it("marco sem texto não ocupa linha", () => {
        const p = placeMarkLabels([{ x: 10, width: 0 }, { x: 12, width: 30 }], 400, 3);
        expect(p[0].row).toBe(-1);
        expect(p[1].row).toBe(0);
    });
    it("sem linha livre, fica na de menos choques e o texto anterior encolhe", () => {
        const p = placeMarkLabels([{ x: 10, width: 100 }, { x: 20, width: 100 }, { x: 60, width: 100 }], 400, 2);
        expect(p.map(m => m.row)).toEqual([0, 1, 1]);
        // O segundo (24..124) passa a terminar 8 px antes da linha do terceiro (x = 60).
        expect(p[1]).toEqual({ row: 1, anchor: "start", x0: 24, x1: 52 });
        expect(p[2]).toEqual({ row: 1, anchor: "start", x0: 64, x1: 164 });
    });
});

