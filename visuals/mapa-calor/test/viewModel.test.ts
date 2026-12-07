import powerbi from "powerbi-visuals-api";

import {
    HmData, LABEL_COLUMN, MAX_MEMBERS, TableOptions, buildTable, cellValue, domainFor, readMatrix, scalePosition
} from "../src/viewModel";
import { heatColor, mixOklab } from "../src/heat";

import DataViewMatrix = powerbi.DataViewMatrix;
import DataViewMatrixNode = powerbi.DataViewMatrixNode;
import PrimitiveValue = powerbi.PrimitiveValue;

interface FakeMeasure {
    role: "values" | "summary" | "tooltips";
    name: string;
    format?: string;
}

type Member = number | "total" | "ignore";

interface FakeOptions {
    /** Caminhos das linhas folha (um ou mais níveis). */
    rows: string[][];
    /** Caminhos dos períodos (um ou dois níveis); sem isso, não há Colunas. */
    members?: string[][];
    measures: FakeMeasure[];
    /** Valor de uma linha (caminho; [] = total geral), período (ou "total") e medida. */
    cell: (path: string[], member: Member, measure: number) => PrimitiveValue;
    /** Valores dos pais no próprio nó, e não num filho de subtotal. */
    parentValuesOnNode?: boolean;
    /** Subtotais intermediários nas colunas (ex.: do ano), que o visual ignora. */
    groupSubtotals?: boolean;
    /** Sem total geral das linhas. */
    noGrandTotal?: boolean;
}

/**
 * Matriz de mentira como o Power BI entrega: Linhas em hierarquia (com subtotais), Colunas = períodos
 * (com o subtotal geral), medidas como último nível das colunas.
 */
function fakeMatrix(o: FakeOptions): DataViewMatrix {
    const valueSources = o.measures.map((m, i) => ({
        displayName: m.name, queryName: `m.${m.name}`, roles: { [m.role]: true }, format: m.format, isMeasure: true, index: i
    }));
    // Folhas marcadas com o período; a ordem das células é a da árvore (em profundidade), como no Power BI.
    const tags = new Map<DataViewMatrixNode, [Member, number]>();
    const measureLeaves = (level: number, member: Member): DataViewMatrixNode[] => o.measures.map((_, i) => {
        const leaf = { level, levelSourceIndex: i, levelValues: [{ value: undefined as unknown as PrimitiveValue, levelSourceIndex: i }] } as DataViewMatrixNode;
        tags.set(leaf, [member, i]);
        return leaf;
    });
    let columnsRoot: DataViewMatrixNode;
    let columnLevels: powerbi.DataViewHierarchyLevel[];
    if (o.members) {
        const depth = o.members[0].length;
        columnsRoot = { children: [] } as DataViewMatrixNode;
        o.members.forEach((path, k) => {
            let parent = columnsRoot;
            path.forEach((value, level) => {
                parent.children = parent.children || [];
                let node = parent.children.find(n => n.value === value && !n.isSubtotal);
                if (!node) {
                    node = { level, value, levelValues: [{ value, levelSourceIndex: 0 }] } as DataViewMatrixNode;
                    if (level === depth - 1) {
                        node.children = measureLeaves(depth, k);
                    }
                    parent.children.push(node);
                }
                parent = node;
            });
        });
        if (o.groupSubtotals && depth > 1) {
            for (const group of columnsRoot.children || []) {
                group.children!.push({ level: 1, isSubtotal: true, children: measureLeaves(depth, "ignore") } as DataViewMatrixNode);
            }
        }
        columnsRoot.children!.push({ level: 0, isSubtotal: true, children: measureLeaves(depth, "total") } as DataViewMatrixNode);
        const names = depth > 1 ? ["Ano", "Mês"] : ["Mês"];
        const periodLevels: unknown[] = names.map((n, i) => ({ sources: [{ displayName: n, queryName: `p.${i}`, roles: { columns: true } }] }));
        columnLevels = periodLevels.concat([{ sources: valueSources }]) as powerbi.DataViewHierarchyLevel[];
    } else {
        columnsRoot = { children: measureLeaves(0, "total") } as DataViewMatrixNode;
        columnLevels = [{ sources: valueSources }] as unknown as powerbi.DataViewHierarchyLevel[];
    }
    const leafKeys: Array<[Member, number]> = [];
    const collect = (node: DataViewMatrixNode): void => {
        const tag = tags.get(node);
        if (tag) {
            leafKeys.push(tag);
        }
        (node.children || []).forEach(collect);
    };
    collect(columnsRoot);
    const valuesOf = (path: string[]): { [key: number]: powerbi.DataViewMatrixNodeValue } => {
        const values: { [key: number]: powerbi.DataViewMatrixNodeValue } = {};
        leafKeys.forEach(([member, measure], j) => { values[j] = { value: o.cell(path, member, measure) }; });
        return values;
    };
    const depth = o.rows[0].length;
    const rowRoot = { children: [] } as DataViewMatrixNode;
    for (const path of o.rows) {
        let parent = rowRoot;
        path.forEach((value, level) => {
            parent.children = parent.children || [];
            let node = parent.children.find(n => n.value === value && !n.isSubtotal);
            if (!node) {
                node = { level, value, levelValues: [{ value, levelSourceIndex: 0 }] } as DataViewMatrixNode;
                parent.children.push(node);
            }
            parent = node;
        });
    }
    const finish = (node: DataViewMatrixNode, path: string[], level: number): void => {
        const kids = (node.children || []).filter(c => !c.isSubtotal);
        for (const child of kids) {
            const childPath = path.concat(String(child.value));
            if (level === depth - 1) {
                child.values = valuesOf(childPath);
            } else {
                finish(child, childPath, level + 1);
                if (o.parentValuesOnNode) {
                    child.values = valuesOf(childPath);
                } else {
                    child.children!.push({ level: level + 1, isSubtotal: true, values: valuesOf(childPath) } as DataViewMatrixNode);
                }
            }
        }
    };
    finish(rowRoot, [], 0);
    if (!o.noGrandTotal) {
        rowRoot.children!.push({ level: 0, isSubtotal: true, values: valuesOf([]) } as DataViewMatrixNode);
    }
    const rowNames = depth > 1 ? ["Diretoria", "Área"] : ["Área"];
    const rowLevels = rowNames.map((n, i) => ({ sources: [{ displayName: n, queryName: `r.${i}`, roles: { rows: true } }] }));
    return { rows: { root: rowRoot, levels: rowLevels }, columns: { root: columnsRoot, levels: columnLevels }, valueSources } as unknown as DataViewMatrix;
}

const label = (v: PrimitiveValue | undefined): string => String(v);

function read(matrix: DataViewMatrix): HmData {
    const result = readMatrix(matrix, label);
    expect(result.missing).toEqual([]);
    return result.data!;
}

const options = (over: Partial<TableOptions> = {}): TableOptions => ({
    multi: "auto", metric: 0, showTotal: true, expanded: new Map<string, boolean>(), openLevel: 0, ...over
});

const MONTHS = [["2025", "nov"], ["2025", "dez"], ["2026", "jan"]];
/** Valor previsível: linha (soma dos códigos), período e medida. */
const code = (path: string[]): number => path.reduce((sum, p) => sum + p.charCodeAt(0) % 10, 0);
const valueOf = (path: string[], member: Member, measure: number): number => {
    if (path.length === 0) {
        return 1000 + measure;
    }
    const base = code(path) * 10 + measure * 100;
    return member === "total" ? base * 3 : member === "ignore" ? -1 : base + Number(member);
};

describe("readMatrix", () => {
    it("lê linhas, períodos, total por linha, resumo e total geral", () => {
        const data = read(fakeMatrix({
            rows: [["RH"], ["TI"]], members: MONTHS,
            measures: [{ role: "values", name: "Admissões" }, { role: "summary", name: "% YoY", format: "0.0%" }],
            cell: (path, member, measure) => (measure === 1 ? (member === "total" ? 0.12 : 99) : valueOf(path, member, 0))
        }));
        expect(data.rows.map(r => r.label)).toEqual(["RH", "TI"]);
        expect(data.hasColumns).toBe(true);
        expect(data.members.map(m => m.label)).toEqual(["nov", "dez", "jan"]);
        expect(data.members.map(m => m.groupLabel)).toEqual(["2025", "2025", "2026"]);
        expect(data.members[2].parents.map(p => p.value)).toEqual(["2026"]);
        expect(data.columnLevels).toBe(2);
        expect(data.measures.map(m => m.displayName)).toEqual(["Admissões"]);
        expect(data.summaries.map(m => m.displayName)).toEqual(["% YoY"]);
        const rh = data.rows[0];
        expect(rh.values[0]).toEqual([valueOf(["RH"], 0, 0), valueOf(["RH"], 1, 0), valueOf(["RH"], 2, 0)]);
        expect(rh.totals).toEqual([valueOf(["RH"], "total", 0)]);
        expect(rh.summary).toEqual([0.12]);
        expect(data.grandTotal?.isGrandTotal).toBe(true);
        expect(data.grandTotal?.totals).toEqual([1000]);
        expect(data.rowName).toBe("Área");
        expect(data.columnName).toBe("Ano › Mês");
    });

    it("ignora os subtotais intermediários das colunas (ex.: total do ano)", () => {
        const data = read(fakeMatrix({
            rows: [["RH"]], members: MONTHS, groupSubtotals: true,
            measures: [{ role: "values", name: "Admissões" }], cell: valueOf
        }));
        expect(data.members).toHaveLength(3);
        expect(data.rows[0].values[0]).not.toContain(-1);
        expect(data.rows[0].totals).toEqual([valueOf(["RH"], "total", 0)]);
    });

    it("hierarquia: pais com os valores do subtotal ou do próprio nó", () => {
        for (const parentValuesOnNode of [false, true]) {
            const data = read(fakeMatrix({
                rows: [["Ops", "Fábrica"], ["Ops", "Logística"], ["Adm", "RH"]], members: MONTHS, parentValuesOnNode,
                measures: [{ role: "values", name: "Horas" }], cell: valueOf
            }));
            expect(data.rowLevels).toBe(2);
            expect(data.rows.map(r => r.label)).toEqual(["Ops", "Adm"]);
            const ops = data.rows[0];
            expect(ops.children.map(c => c.label)).toEqual(["Fábrica", "Logística"]);
            expect(ops.children[1].path).toEqual(["Ops", "Logística"]);
            expect(ops.children[1].level).toBe(1);
            expect(ops.children[1].parents.map(p => p.value)).toEqual(["Ops"]);
            expect(ops.values[0]).toEqual([0, 1, 2].map(k => valueOf(["Ops"], k, 0)));
            expect(ops.totals).toEqual([valueOf(["Ops"], "total", 0)]);
        }
    });

    it("sem Colunas: uma célula por medida, e o total é a própria célula", () => {
        const data = read(fakeMatrix({
            rows: [["RH"], ["TI"]],
            measures: [{ role: "values", name: "Ativos" }, { role: "values", name: "Admissões" }, { role: "tooltips", name: "Meta" }],
            cell: (path, _m, measure) => valueOf(path, "total", measure)
        }));
        expect(data.hasColumns).toBe(false);
        expect(data.members).toEqual([]);
        expect(data.rows[1].values).toEqual([[valueOf(["TI"], "total", 0)], [valueOf(["TI"], "total", 1)]]);
        expect(data.rows[1].totals).toEqual([valueOf(["TI"], "total", 0), valueOf(["TI"], "total", 1)]);
        expect(data.rows[1].tipTotals).toEqual([valueOf(["TI"], "total", 2)]);
    });

    it("sem total geral quando o Power BI não manda", () => {
        const data = read(fakeMatrix({
            rows: [["RH"]], members: MONTHS, noGrandTotal: true, measures: [{ role: "values", name: "X" }], cell: valueOf
        }));
        expect(data.grandTotal).toBeUndefined();
    });

    it("pede os campos que faltam", () => {
        expect(readMatrix(undefined, label).missing).toEqual(["rows", "values"]);
        const onlySummary = fakeMatrix({ rows: [["RH"]], measures: [{ role: "summary", name: "% YoY" }], cell: () => 1 });
        expect(readMatrix(onlySummary, label).missing).toEqual(["values"]);
    });

    it("limita os períodos", () => {
        const members = Array.from({ length: MAX_MEMBERS + 5 }, (_, i) => [`p${String(i).padStart(3, "0")}`]);
        const data = read(fakeMatrix({ rows: [["RH"]], members, measures: [{ role: "values", name: "X" }], cell: () => 1 }));
        expect(data.members).toHaveLength(MAX_MEMBERS);
        expect(data.truncated.members).toBe(true);
    });
});

describe("buildTable", () => {
    const twoMeasures = (): HmData => read(fakeMatrix({
        rows: [["RH"], ["TI"], ["Ops"]], members: MONTHS,
        measures: [
            { role: "values", name: "Horas" }, { role: "values", name: "Valor" }, { role: "summary", name: "% YoY", format: "0%" }
        ],
        cell: (path, member, measure) => (measure === 2 ? 0.1 : valueOf(path, member, measure))
    }));

    it("várias medidas com Colunas: uma por vez com o seletor (automático)", () => {
        const table = buildTable(twoMeasures(), options({ metric: 1 }));
        expect(table.switchable.map(m => m.displayName)).toEqual(["Horas", "Valor"]);
        expect(table.metric).toBe(1);
        expect(table.columns.map(c => c.key)).toEqual(["v:1:2025\u001fnov", "v:1:2025\u001fdez", "v:1:2026\u001fjan", "t:1", "s:0"]);
        expect(table.columns.map(c => c.group)).toEqual(["2025", "2025", "2026", "", ""]);
        expect(table.grouped).toBe(true);
        const ti = table.rows[1].row;
        expect(cellValue(ti, table.columns[0])).toBe(valueOf(["TI"], 0, 1));
        expect(cellValue(ti, table.columns[3])).toBe(valueOf(["TI"], "total", 1));
        expect(cellValue(ti, table.columns[4])).toBe(0.1);
    });

    it("a métrica escolhida fica dentro do intervalo", () => {
        expect(buildTable(twoMeasures(), options({ metric: 9 })).metric).toBe(1);
        expect(buildTable(twoMeasures(), options({ metric: -3 })).metric).toBe(0);
    });

    it("lado a lado: período × medida, com o período no grupo do cabeçalho", () => {
        const table = buildTable(twoMeasures(), options({ multi: "side", showTotal: false }));
        expect(table.switchable).toEqual([]);
        expect(table.columns.filter(c => c.kind === "value").map(c => `${c.group}|${c.label}`)).toEqual([
            "2025 nov|Horas", "2025 nov|Valor", "2025 dez|Horas", "2025 dez|Valor", "2026 jan|Horas", "2026 jan|Valor"
        ]);
        expect(table.columns.some(c => c.kind === "total")).toBe(false);
    });

    it("sem Colunas: as medidas viram as colunas", () => {
        const data = read(fakeMatrix({
            rows: [["RH"], ["TI"]],
            measures: [{ role: "values", name: "Ativos" }, { role: "values", name: "Admissões" }],
            cell: (path, _m, measure) => valueOf(path, "total", measure)
        }));
        const table = buildTable(data, options());
        expect(table.columns.map(c => c.label)).toEqual(["Ativos", "Admissões"]);
        expect(table.grouped).toBe(false);
        expect(cellValue(data.rows[0], table.columns[1])).toBe(valueOf(["RH"], "total", 1));
    });

    const hierarchy = (): HmData => read(fakeMatrix({
        rows: [["Ops", "Fábrica"], ["Ops", "Logística"], ["Adm", "RH"], ["Adm", "Jurídico"]], members: MONTHS,
        measures: [{ role: "values", name: "Horas" }], cell: valueOf
    }));

    it("abre e fecha a hierarquia", () => {
        const data = hierarchy();
        expect(buildTable(data, options({ openLevel: 1 })).rows.map(r => r.row.label)).toEqual(["Ops", "Adm"]);
        const all = buildTable(data, options({ openLevel: 0 })).rows;
        expect(all.map(r => r.row.label)).toEqual(["Ops", "Fábrica", "Logística", "Adm", "RH", "Jurídico"]);
        expect(all.map(r => r.depth)).toEqual([0, 1, 1, 0, 1, 1]);
        expect(all[0].expandable && all[0].expanded).toBe(true);
        expect(all[1].expandable).toBe(false);
        const one = buildTable(data, options({ openLevel: 1, expanded: new Map([["Adm", true]]) })).rows;
        expect(one.map(r => r.row.label)).toEqual(["Ops", "Adm", "RH", "Jurídico"]);
        const closed = buildTable(data, options({ openLevel: 0, expanded: new Map([["Ops", false]]) })).rows;
        expect(closed.map(r => r.row.label)).toEqual(["Ops", "Adm", "RH", "Jurídico"]);
    });

    it("ordena dentro de cada nível, com vazios no fim", () => {
        const data = read(fakeMatrix({
            rows: [["A"], ["B"], ["C"], ["D"]], members: [["jan"]],
            measures: [{ role: "values", name: "X" }],
            cell: (path, member) => (member === "total" ? null : ({ A: 5, B: null, C: 9, D: 1 } as Record<string, number | null>)[path[0]])
        }));
        const key = "v:0:jan";
        expect(buildTable(data, options({ sort: { column: key, dir: "desc" } })).rows.map(r => r.row.label)).toEqual(["C", "A", "D", "B"]);
        expect(buildTable(data, options({ sort: { column: key, dir: "asc" } })).rows.map(r => r.row.label)).toEqual(["D", "A", "C", "B"]);
        const nested = buildTable(hierarchy(), options({ sort: { column: LABEL_COLUMN, dir: "asc" } })).rows;
        expect(nested.map(r => r.row.label)).toEqual(["Adm", "Jurídico", "RH", "Ops", "Fábrica", "Logística"]);
    });
});

describe("escala de cor", () => {
    it("tabela inteira: por medida e por nível; abrir um grupo não muda a escala", () => {
        const data = read(fakeMatrix({
            rows: [["Ops", "Fábrica"], ["Ops", "Logística"], ["Adm", "RH"]], members: [["jan"], ["fev"]],
            measures: [{ role: "values", name: "Horas" }],
            cell: (path, member) => (member === "total" || path.length === 0 ? 0 : path.length === 1 ? 1000 + Number(member) : path[1].length + Number(member))
        }));
        const closed = buildTable(data, options({ openLevel: 1 }));
        const open = buildTable(data, options({ openLevel: 0 }));
        const leaf = data.rows[0].children[0];
        const column = open.columns[0];
        const fromOpen = domainFor(data, open, "table")(leaf, column);
        expect(fromOpen).toEqual({ min: 2, max: 10 });
        expect(domainFor(data, closed, "table")(leaf, column)).toEqual(fromOpen);
        expect(domainFor(data, open, "table")(data.rows[0], column)).toEqual({ min: 1000, max: 1001 });
        expect(domainFor(data, open, "row")(leaf, column)).toEqual({ min: 7, max: 8 });
        expect(domainFor(data, open, "column")(leaf, open.columns[1])).toEqual({ min: 3, max: 10 });
    });

    it("total e resumo com escala própria", () => {
        const data = read(fakeMatrix({
            rows: [["RH"], ["TI"]], members: [["jan"], ["fev"]],
            measures: [{ role: "values", name: "X" }, { role: "summary", name: "Y" }],
            cell: (path, member, measure) => (measure === 1 ? (path[0] === "RH" ? -0.2 : 0.3) : member === "total" ? (path[0] === "RH" ? 50 : 80) : 1)
        }));
        const table = buildTable(data, options());
        const domain = domainFor(data, table, "table");
        const total = table.columns.find(c => c.kind === "total")!;
        const summary = table.columns.find(c => c.kind === "summary")!;
        expect(domain(data.rows[0], total)).toEqual({ min: 50, max: 80 });
        expect(domain(data.rows[0], summary)).toEqual({ min: -0.2, max: 0.3 });
    });

    it("posição na escala: sequencial e divergente", () => {
        expect(scalePosition(5, { min: 0, max: 10 }, false)).toBe(0.5);
        expect(scalePosition(5, { min: 5, max: 5 }, false)).toBe(0.5);
        expect(scalePosition(-5, { min: -10, max: 5 }, true)).toBe(-0.5);
        expect(scalePosition(5, { min: -10, max: 5 }, true)).toBe(0.5);
        expect(scalePosition(0, { min: 0, max: 0 }, true)).toBe(0);
    });
});

describe("cores do calor", () => {
    it("mistura em OKLab: pontas exatas e meio sem acinzentar", () => {
        expect(mixOklab("#F1F8FD", "#2E7FB8", 0)).toBe("#F1F8FD");
        expect(mixOklab("#F1F8FD", "#2E7FB8", 1)).toBe("#2E7FB8");
        expect(mixOklab("#zzz", "#2E7FB8", 0.5)).toBe("#zzz");
        const [r, g, b] = [1, 3, 5].map(i => parseInt(mixOklab("#FFFFFF", "#2E7FB8", 0.5).slice(i, i + 2), 16));
        expect(b).toBeGreaterThan(r);
        expect(b).toBeGreaterThan(g);
    });

    it("sequencial e divergente", () => {
        const colors = { low: "#FFFFFF", high: "#2E7FB8", negative: "#C2621A" };
        expect(heatColor(colors, 1, false)).toBe("#2E7FB8");
        expect(heatColor(colors, 0, false)).not.toBe("#FFFFFF");
        expect(heatColor(colors, 0, true)).toBe("#FFFFFF");
        expect(heatColor(colors, -1, true)).toBe("#C2621A");
        expect(heatColor(colors, 1, true)).toBe("#2E7FB8");
    });
});
