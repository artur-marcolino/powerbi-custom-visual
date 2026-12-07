import powerbi from "powerbi-visuals-api";

import { HcData, ViewOptions, buildView, labelStep, readMatrix, selectiveLabels } from "../src/viewModel";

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
        expect(view.switchable.map(s => s.displayName)).toEqual(["Admissões", "Desligamentos"]);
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
