import powerbi from "powerbi-visuals-api";

import {
    DRILL_DOWN, DRILL_NEXT, DRILL_UP, FieldName, RoleDrill, activeIndexes, levelFields, parseFields, planDrill, roleFields, sameFields,
    shownField, stepLanded
} from "../src/fields";

import DataViewHierarchyLevel = powerbi.DataViewHierarchyLevel;
import DataViewMetadataColumn = powerbi.DataViewMetadataColumn;

const f = (n: string): FieldName => ({ q: "T." + n, n });
const AREA = f("Área");
const CARGO = f("Cargo");
const UNIDADE = f("Unidade");
const ALL = [AREA, CARGO, UNIDADE];

const role = (o: Partial<RoleDrill>): RoleDrill => ({ mode: "switch", all: ALL, active: [AREA], ops: [], ...o });

describe("campos do papel", () => {
    it("lê os níveis da matriz sem o nível das medidas", () => {
        const levels = [
            { sources: [{ displayName: "Ano", queryName: "C.Ano" }] },
            { sources: [{ displayName: "Mês", queryName: "C.Mês" }] },
            { sources: [{ displayName: "Horas", queryName: "M.Horas", isMeasure: true }, { displayName: "Valor", isMeasure: true }] }
        ] as unknown as DataViewHierarchyLevel[];
        expect(levelFields(levels)).toEqual([{ q: "C.Ano", n: "Ano" }, { q: "C.Mês", n: "Mês" }]);
        expect(levelFields(undefined)).toEqual([]);
    });

    it("lista salva: JSON válido vira lista; o resto, lista vazia", () => {
        expect(parseFields(JSON.stringify(ALL))).toEqual(ALL);
        expect(parseFields("nada")).toEqual([]);
        expect(parseFields(undefined)).toEqual([]);
        expect(parseFields(JSON.stringify([{ q: 1 }, AREA]))).toEqual([AREA]);
        expect(sameFields(ALL, ALL.slice())).toBe(true);
        expect(sameFields(ALL, [AREA, CARGO])).toBe(false);
    });

    it("posição dos campos ativos; campo fora da lista = lista velha", () => {
        expect(activeIndexes(ALL, [CARGO])).toEqual([1]);
        expect(activeIndexes(ALL, [CARGO, UNIDADE])).toEqual([1, 2]);
        expect(activeIndexes(ALL, [f("Gênero")])).toBeUndefined();
    });
});

describe("um por vez: caminho até o campo escolhido", () => {
    it("sem pedido: aceita o campo atual", () => {
        expect(planDrill(role({ ops: [DRILL_DOWN, DRILL_NEXT] }))).toEqual({ done: true });
        expect(shownField(role({ active: [CARGO] }))).toBe(1);
    });

    it("para a frente: próximo nível, um passo por vez", () => {
        expect(planDrill(role({ target: 2, ops: [DRILL_DOWN, DRILL_NEXT] }))).toEqual({ step: DRILL_NEXT });
        expect(planDrill(role({ target: 2, active: [CARGO], ops: [DRILL_UP, DRILL_DOWN, DRILL_NEXT] }))).toEqual({ step: DRILL_NEXT });
        expect(planDrill(role({ target: 2, active: [UNIDADE], ops: [DRILL_UP] }))).toEqual({ done: true });
    });

    it("para trás: sobe", () => {
        expect(planDrill(role({ target: 0, active: [UNIDADE], ops: [DRILL_UP] }))).toEqual({ step: DRILL_UP });
        expect(planDrill(role({ target: 0, active: [CARGO], ops: [DRILL_UP, DRILL_DOWN, DRILL_NEXT] }))).toEqual({ step: DRILL_UP });
    });

    it("expandido pelos botões do Power BI: fica se o de cima é o pedido; senão recolhe antes", () => {
        expect(planDrill(role({ target: 0, active: [AREA, CARGO], ops: [DRILL_UP, DRILL_DOWN] }))).toEqual({ done: true });
        expect(planDrill(role({ target: 2, active: [AREA, CARGO], ops: [DRILL_UP, DRILL_DOWN] }))).toEqual({ step: DRILL_UP });
    });

    it("sem a operação disponível: desiste (sem laço)", () => {
        expect(planDrill(role({ target: 2, ops: [] }))).toEqual({ done: true });
        expect(planDrill(role({ target: 0, active: [UNIDADE], ops: [] }))).toEqual({ done: true });
    });

    it("enquanto anda, os botões mostram o pedido", () => {
        expect(shownField(role({ target: 2 }))).toBe(2);
    });
});

describe("aninhados com o drill ligado (o outro papel alterna)", () => {
    const nested = (o: Partial<RoleDrill>): RoleDrill => role({ mode: "nested", all: [f("Ano"), f("Mês")], ...o });

    it("expande até o último campo", () => {
        expect(planDrill(nested({ active: [f("Ano")], ops: [DRILL_DOWN, DRILL_NEXT] }))).toEqual({ step: DRILL_DOWN });
        expect(planDrill(nested({ active: [f("Ano"), f("Mês")], ops: [DRILL_UP] }))).toEqual({ done: true });
    });

    it("começa do primeiro campo (sobe se alguém foi para o próximo nível)", () => {
        expect(planDrill(nested({ active: [f("Mês")], ops: [DRILL_UP] }))).toEqual({ step: DRILL_UP });
    });

    it("um campo só: nada a fazer", () => {
        expect(planDrill(nested({ all: [f("Mês")], active: [f("Mês")] }))).toEqual({ done: true });
    });
});

describe("lista de campos velha", () => {
    it("campo ativo que a lista não tem", () => {
        expect(planDrill(role({ active: [f("Gênero")] }))).toEqual({ stale: true });
    });

    it("no último campo conhecido e ainda dá para descer: há campo novo no fim", () => {
        expect(planDrill(role({ active: [UNIDADE], ops: [DRILL_UP, DRILL_NEXT] }))).toEqual({ stale: true });
    });

    it("papel sem campo: nada a fazer", () => {
        expect(planDrill(role({ all: [], active: [] }))).toEqual({ done: true });
    });
});

describe("conferência da lista", () => {
    it("metadados: campos do papel na ordem do campo, sem medidas nem repetidos", () => {
        const cols = [
            { displayName: "Unidade", queryName: "T.Unidade", roles: { rows: true }, rolesIndex: { rows: [2] } },
            { displayName: "Horas", queryName: "M.Horas", roles: { values: true }, isMeasure: true },
            { displayName: "Área", queryName: "T.Área", roles: { rows: true }, rolesIndex: { rows: [0] } },
            { displayName: "Cargo", queryName: "T.Cargo", roles: { rows: true }, rolesIndex: { rows: [1] } },
            { displayName: "Área", queryName: "T.Área", roles: { rows: true }, rolesIndex: { rows: [0] } },
            { displayName: "Mês", queryName: "C.Mês", roles: { columns: true } }
        ] as unknown as DataViewMetadataColumn[];
        expect(roleFields(cols, "rows")).toEqual(ALL);
        expect(roleFields(cols, "columns")).toEqual([{ q: "C.Mês", n: "Mês" }]);
        expect(roleFields(undefined, "rows")).toEqual([]);
    });

    it("próximo nível leva ao campo seguinte; subir, ao anterior", () => {
        expect(stepLanded(DRILL_NEXT, [0], [1])).toBe(true);
        expect(stepLanded(DRILL_NEXT, [0, 1], [2])).toBe(true);
        expect(stepLanded(DRILL_UP, [2], [1])).toBe(true);
        expect(stepLanded(DRILL_UP, [0, 1], [0])).toBe(true);
        expect(stepLanded(DRILL_DOWN, [0], [0, 1])).toBe(true);
    });

    it("campo removido ou trocado: o passo cai em outro lugar", () => {
        // Lista salva Área, Cargo, Unidade; no campo agora só Área e Unidade: o próximo de Área é Unidade.
        expect(stepLanded(DRILL_NEXT, [0], [2])).toBe(false);
        expect(stepLanded(DRILL_UP, [2], [0])).toBe(false);
        expect(stepLanded(DRILL_NEXT, [0], undefined)).toBe(false);
    });
});
