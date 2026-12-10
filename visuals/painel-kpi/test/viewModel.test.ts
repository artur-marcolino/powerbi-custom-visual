import powerbi from "powerbi-visuals-api";

import {
    KpiDeps, KpiSettings, assignBlocks, axisRange, buildKpiModel, comparisonLabel, defaultComparisonLabel, gaugeSetup, gaugeState, monthFormat, scaleDecimals,
    secondDelta
} from "../src/viewModel";

import DataViewCategorical = powerbi.DataViewCategorical;
import PrimitiveValue = powerbi.PrimitiveValue;

interface FakeMeasure {
    role: string;
    name: string;
    values: PrimitiveValue[];
    format?: string;
    objects?: powerbi.DataViewObjects;
    text?: boolean;
}

/** dataView categórico de mentira, como o Power BI entrega ao visual. */
function fake(measures: FakeMeasure[], axis?: PrimitiveValue[]): DataViewCategorical {
    const columns = measures.map((m, i) => ({
        source: {
            displayName: m.name, queryName: `m${i}.${m.name}`, roles: { [m.role]: true }, format: m.format,
            objects: m.objects, type: m.text ? { text: true } : { numeric: true }
        },
        values: m.values
    }));
    const values = Object.assign(columns, { grouped: () => [{ values: columns }] });
    const categories = axis ? [{ source: { displayName: "Mês", queryName: "t.mes", roles: { axis: true } }, values: axis }] : undefined;
    return { categories, values } as unknown as DataViewCategorical;
}

const deps: KpiDeps = {
    valueFormat: () => v => String(v),
    plainFormat: () => v => String(v),
    detailFormat: () => v => String(v),
    deltaText: (calc, magnitude) => (calc === "pct" || calc === "givenPct" ? `${(magnitude * 100).toFixed(1)}%` : String(magnitude)),
    axisLabel: v => String(v),
    referenceText: v => (v instanceof Date ? `${v.getMonth() + 1}/${v.getFullYear()}` : String(v))
};

const settings = (over: Partial<KpiSettings> = {}): KpiSettings => ({
    aggregation: "last",
    comparisonPrefix: "vs ",
    comparisonSecond: "none",
    headerText: "",
    gaugeThresholds: [0, 50, 75],
    gaugeLabels: ["Crítica", "Aperfeiçoamento", "Qualidade", "Excelência"],
    gaugeMin: -100,
    gaugeMax: 100,
    ...over
});

function build(measures: FakeMeasure[], axis?: PrimitiveValue[], over: Partial<KpiSettings> = {}) {
    const result = buildKpiModel(fake(measures, axis), settings(over), deps);
    if (!result.model) {
        throw new Error("modelo vazio: " + result.missing.join(","));
    }
    return result.model;
}

describe("campos obrigatórios", () => {
    it("sem dataView pede Valor", () => {
        expect(buildKpiModel(undefined, settings(), deps)).toEqual({ missing: ["value"] });
    });

    it("só comparação pede Valor", () => {
        const result = buildKpiModel(fake([{ role: "comparison", name: "LY", values: [1] }]), settings(), deps);
        expect(result.missing).toEqual(["value"]);
    });
});

describe("distribuição pelos blocos", () => {
    it("mesma quantidade: um para cada", () => {
        expect(assignBlocks([null, null, null], 3)).toEqual([0, 1, 2]);
    });

    it("enche em ordem (6 comparações em 3 blocos = 2 por bloco)", () => {
        expect(assignBlocks([null, null, null, null, null, null], 3)).toEqual([0, 0, 1, 1, 2, 2]);
    });

    it("3 comparações em 2 blocos: 2 no primeiro, 1 no segundo", () => {
        expect(assignBlocks([null, null, null], 2)).toEqual([0, 0, 1]);
    });

    it("bloco escolhido vale e não conta na distribuição automática", () => {
        expect(assignBlocks([2, null, null], 2)).toEqual([1, 0, 1]);
    });

    it("bloco escolhido acima do total vai para o último", () => {
        expect(assignBlocks([9], 2)).toEqual([1]);
    });

    it("detalhe com bloco escolhido no painel", () => {
        const model = build([
            { role: "value", name: "Admissões no mês", values: [162] },
            { role: "value", name: "Admissões YTD", values: [2742] },
            { role: "detail", name: "YTD LY", values: [2704], objects: { detailItem: { block: "2" } } },
            { role: "detail", name: "Média mensal", values: [249], objects: { detailItem: { block: "2" } } }
        ]);
        expect(model.blocks[0].details).toHaveLength(0);
        expect(model.blocks[1].details.map(d => d.name)).toEqual(["YTD LY", "Média mensal"]);
    });
});

describe("comparações", () => {
    const admissoes = (): FakeMeasure[] => [
        { role: "value", name: "Admissões no mês", values: [162] },
        { role: "value", name: "Admissões YTD", values: [2742] },
        { role: "comparison", name: "out/26", values: [237] },
        { role: "comparison", name: "nov/25", values: [209] },
        { role: "comparison", name: "YTD 2025", values: [2704] }
    ];

    it("variação % e tom pelo sentido de melhor", () => {
        const model = build(admissoes());
        const [mes, ytd] = model.blocks;
        expect(mes.comparisons.map(c => c.label)).toEqual(["vs out/26", "vs nov/25"]);
        expect(mes.comparisons[0].delta).toBeCloseTo(-0.3165, 3);
        expect(mes.comparisons[0].direction).toBe(-1);
        expect(mes.comparisons[0].tone).toBe("bad");
        expect(ytd.comparisons[0].delta).toBeCloseTo(0.01405, 4);
        expect(ytd.comparisons[0].tone).toBe("good");
    });

    it("menor é melhor inverte a cor", () => {
        const measures = admissoes();
        measures[0].objects = { blockItem: { polarity: "lower" } };
        const model = build(measures);
        expect(model.blocks[0].comparisons[0].tone).toBe("good");
    });

    it("nome personalizado no bloco (vazio = nome da medida)", () => {
        const measures = admissoes();
        measures[0].objects = { blockItem: { label: "  Contratações  " } };
        measures[1].objects = { blockItem: { label: "   " } };
        const model = build(measures);
        expect(model.blocks[0].name).toBe("Contratações");
        expect(model.blocks[1].name).toBe(measures[1].name);
    });

    it("tamanho do nome por bloco (0 ou vazio = o do card Blocos; limitado a 6–40)", () => {
        const measures = admissoes();
        measures[0].objects = { blockItem: { labelSize: 18 } };
        measures[1].objects = { blockItem: { labelSize: 0 } };
        const model = build(measures);
        expect(model.blocks[0].labelSize).toBe(18);
        expect(model.blocks[1].labelSize).toBeNull();
        measures[0].objects = { blockItem: { labelSize: 99 } };
        measures[1].objects = { blockItem: { labelSize: 2.4 } };
        const big = build(measures);
        expect(big.blocks[0].labelSize).toBe(40);
        expect(big.blocks[1].labelSize).toBe(6);
    });

    it("texto da pílula escolhido no painel vale mais que o Texto da comparação e o nome do campo", () => {
        const measures: FakeMeasure[] = [
            ...admissoes(),
            { role: "comparisonLabel", name: "Texto 1", values: ["vs out/26"] }
        ];
        measures[2].objects = { comparisonItem: { label: " Mês anterior " } };
        measures[3].objects = { comparisonItem: { label: "" } };
        const model = build(measures);
        const labels = model.blocks.flatMap(b => b.comparisons.map(c => c.label));
        expect(labels[0]).toBe("Mês anterior");
        expect(labels[1]).toBe(defaultComparisonLabel("nov/25", "vs "));
    });

    it("segundo número entre parênteses: diferença com a variação %, % com a diferença", () => {
        // 162 vs 237: −31,6% e −75
        const byCard = build(admissoes(), undefined, { comparisonSecond: "diff" }).blocks[0].comparisons[0];
        expect(byCard.deltaText).toBe("31.6%");
        expect(byCard.secondText).toBe("−75");
        const measures = admissoes();
        measures[2].objects = { comparisonItem: { calc: "diff", second: "pct" } };
        measures[3].objects = { comparisonItem: { second: "none" } };
        const model = build(measures, undefined, { comparisonSecond: "diff" });
        expect(model.blocks[0].comparisons[0].deltaText).toBe("75");
        expect(model.blocks[0].comparisons[0].secondText).toBe("−31.6%");
        expect(model.blocks[0].comparisons[1].secondText).toBe("");
        // 2.742 vs 2.704: +38
        expect(model.blocks[1].comparisons[0].secondText).toBe("+38");
    });

    it("segundo número some sem base, no mesmo cálculo e quando o campo já é a variação", () => {
        const text = (calc: string, m: number) => (calc === "pct" ? `${(m * 100).toFixed(1)}%` : String(+m.toFixed(6)));
        expect(secondDelta(162, 237, -0.3165, "pct", "pct", false, text)).toBe("");
        expect(secondDelta(162, null, null, "pct", "diff", false, text)).toBe("");
        expect(secondDelta(162, 0.05, 0.05, "givenPct", "diff", false, text)).toBe("");
        expect(secondDelta(0.12, 0.1, 0.2, "pct", "pts", true, text)).toBe("+2");
        expect(secondDelta(100, 100, 0, "pct", "diff", false, text)).toBe("0");
    });

    it("mês de referência: no lugar do nome do campo ou depois do texto escolhido", () => {
        const measures: FakeMeasure[] = [
            ...admissoes(),
            { role: "comparisonDate", name: "Data Ref Anterior", values: [new Date(2026, 9, 31)] },
            { role: "comparisonDate", name: "Data Ref LY", values: [new Date(2025, 10, 30)] }
        ];
        measures[3].objects = { comparisonItem: { label: "vs mesmo mês LY" } };
        const labels = build(measures).blocks.flatMap(b => b.comparisons.map(c => c.label));
        expect(labels[0]).toBe("vs 10/2026");
        expect(labels[1]).toBe("vs mesmo mês LY · 11/2025");
        // Sem mês de referência para a 3ª comparação: continua o nome do campo.
        expect(labels[2]).toBe(defaultComparisonLabel("YTD 2025", "vs "));
    });

    it("monthFormat: m de mês no estilo do Excel e do DAX", () => {
        expect(monthFormat("mmm/yy")).toBe("MMM/yy");
        expect(monthFormat("mmmm yyyy")).toBe("MMMM yyyy");
        expect(monthFormat("MMM/yy")).toBe("MMM/yy");
        expect(monthFormat("dd/mm/yyyy")).toBe("dd/MM/yyyy");
        expect(monthFormat("hh:mm")).toBe("hh:mm");
        expect(monthFormat("\"mês\" mm")).toBe("\"mês\" MM");
        expect(monthFormat(undefined)).toBeUndefined();
    });

    it("comparisonLabel: ordem de preferência dos textos", () => {
        expect(comparisonLabel("", "", "", "Mês anterior", "vs ")).toBe("vs Mês anterior");
        expect(comparisonLabel("", "", "out/26", "Mês anterior", "vs ")).toBe("vs out/26");
        expect(comparisonLabel("", "vs out/26", "", "Mês anterior", "vs ")).toBe("vs out/26");
        expect(comparisonLabel("", "vs mês", "out/26", "Mês anterior", "vs ")).toBe("vs mês · out/26");
        expect(comparisonLabel("Meta", "vs out/26", "", "Meta 2026", "vs ")).toBe("Meta");
        expect(comparisonLabel("Meta", "", "2026", "Meta 2026", "vs ")).toBe("Meta · 2026");
    });

    it("sentido próprio da comparação vale mais que o do bloco", () => {
        const measures = admissoes();
        measures[2].objects = { comparisonItem: { polarity: "neutral" } };
        expect(build(measures).blocks[0].comparisons[0].tone).toBe("neutral");
    });

    it("texto da comparação vem do campo, na mesma ordem", () => {
        const measures = admissoes().concat([
            { role: "comparisonLabel", name: "t1", values: ["vs outubro"], text: true },
            { role: "comparisonLabel", name: "t2", values: [""], text: true }
        ]);
        const labels = build(measures).blocks[0].comparisons.map(c => c.label);
        expect(labels).toEqual(["vs outubro", "vs nov/25"]);
    });

    it("nome que já começa com vs não ganha prefixo", () => {
        expect(defaultComparisonLabel("vs meta", "vs ")).toBe("vs meta");
        expect(defaultComparisonLabel("meta", "vs ")).toBe("vs meta");
        expect(defaultComparisonLabel("meta", "")).toBe("meta");
    });

    it("base vazia ou zero: sem variação, sem cor", () => {
        const model = build([
            { role: "value", name: "A", values: [10] },
            { role: "comparison", name: "B", values: [0] },
            { role: "comparison", name: "C", values: [null] }
        ]);
        for (const c of model.blocks[0].comparisons) {
            expect(c.delta).toBeNull();
            expect(c.tone).toBe("neutral");
        }
    });

    it("pontos em medida de porcentagem viram p.p. (× 100)", () => {
        const model = build([
            { role: "value", name: "Taxa", values: [0.024], format: "0.0%" },
            { role: "comparison", name: "Taxa LY", values: [0.03], objects: { comparisonItem: { calc: "pts" } } }
        ]);
        expect(model.blocks[0].comparisons[0].delta).toBeCloseTo(-0.6, 6);
    });

    it("campo que já é a variação: usa o próprio valor", () => {
        const model = build([
            { role: "value", name: "NPS", values: [88] },
            { role: "comparison", name: "Δ", values: [1], objects: { comparisonItem: { calc: "givenValue" } } }
        ]);
        expect(model.blocks[0].comparisons[0].delta).toBe(1);
        expect(model.blocks[0].comparisons[0].tone).toBe("good");
    });
});

describe("eixo (minigráfico)", () => {
    const months = ["jan", "fev", "mar", "abr"];

    it("número do bloco = último ponto preenchido; comparação no mesmo ponto", () => {
        const model = build([
            { role: "value", name: "Posições", values: [8000, 8500, 8753, null] },
            { role: "comparison", name: "Mês anterior", values: [7900, 8000, 8500, null] }
        ], months);
        const block = model.blocks[0];
        expect(block.value).toBe(8753);
        expect(block.current).toBe(2);
        expect(block.display).toBe("sparkline");
        expect(block.spark?.map(p => p.value)).toEqual([8000, 8500, 8753]);
        expect(block.comparisons[0].base).toBe(8500);
    });

    it("mês anterior e ano anterior com valor depois do último mês não esticam o minigráfico", () => {
        const model = build([
            { role: "value", name: "Posições", values: [8000, 8500, 8746, null, null, null] },
            { role: "comparison", name: "M-1", values: [7900, 8000, 8500, 8746, null, null] },
            { role: "comparison", name: "Y-1", values: [7700, 7800, 8676, 8600, 8650, 8700] }
        ], ["jan", "fev", "mar", "abr", "mai", "jun"]);
        const block = model.blocks[0];
        expect(block.spark?.map(p => p.label)).toEqual(["jan", "fev", "mar"]);
        expect(block.current).toBe(2);
        expect(block.value).toBe(8746);
        expect(block.comparisons.map(c => c.base)).toEqual([8500, 8676]);
        expect(model.truncated.points).toBe(false);
    });

    it("comparação com valor antes do primeiro mês também fica de fora", () => {
        const model = build([
            { role: "value", name: "Posições", values: [null, null, 5, 6] },
            { role: "comparison", name: "Y-1", values: [1, 2, 3, 4] }
        ], months);
        expect(model.blocks[0].spark?.map(p => p.label)).toEqual(["mar", "abr"]);
        expect(model.blocks[0].comparisons[0].base).toBe(4);
    });

    it("comparação que ignora o eixo (calendário inteiro): só os pontos do Valor, sem aviso", () => {
        const axis = Array.from({ length: 900 }, (_, i) => `d${i}`);
        const value = axis.map((_, i) => (i >= 300 && i < 312 ? i : null));
        const model = build([
            { role: "value", name: "Posições", values: value },
            { role: "comparison", name: "M-1", values: axis.map(() => 100) }
        ], axis);
        const block = model.blocks[0];
        expect(block.spark?.length).toBe(12);
        expect(block.spark?.[0].label).toBe("d300");
        expect(block.value).toBe(311);
        expect(model.truncated.points).toBe(false);
    });

    it("buracos entre os meses com Valor continuam no minigráfico", () => {
        const model = build([
            { role: "value", name: "A", values: [1, null, 3, null] },
            { role: "comparison", name: "B", values: [1, 2, 3, 4] }
        ], months);
        expect(model.blocks[0].spark?.map(p => p.value)).toEqual([1, null, 3]);
    });

    it("o eixo vai do primeiro ao último ponto de qualquer Valor", () => {
        const model = build([
            { role: "value", name: "A", values: [null, 2, 3, null] },
            { role: "value", name: "B", values: [null, null, 3, 4] }
        ], months);
        expect(model.blocks[0].spark?.map(p => p.label)).toEqual(["fev", "mar", "abr"]);
        expect(model.blocks[0].value).toBe(3);
        expect(model.blocks[1].value).toBe(4);
    });

    it("mais de 400 pontos com Valor: ficam os últimos 400 e o aviso", () => {
        const axis = Array.from({ length: 450 }, (_, i) => `d${i}`);
        const model = build([{ role: "value", name: "A", values: axis.map((_, i) => i + 1) }], axis);
        const block = model.blocks[0];
        expect(block.spark?.length).toBe(400);
        expect(block.spark?.[0].label).toBe("d50");
        expect(block.value).toBe(450);
        expect(model.truncated.points).toBe(true);
    });

    it("nenhum Valor preenchido: eixo inteiro, sem número", () => {
        const model = build([
            { role: "value", name: "A", values: [null, null, null, null] },
            { role: "comparison", name: "B", values: [1, 2, 3, 4] }
        ], months);
        expect(model.blocks[0].spark?.length).toBe(4);
        expect(model.blocks[0].value).toBeNull();
    });

    it("axisRange: medida de texto conta como dado", () => {
        expect(axisRange([[null, "171/17", null]], 3)).toEqual({ start: 1, end: 2, truncated: false });
        expect(axisRange([[null, ""], [0, null]], 2)).toEqual({ start: 0, end: 1, truncated: false });
    });

    it("soma dos pontos quando pedido", () => {
        const model = build([{ role: "value", name: "Chamados", values: [5, 3, null, 2] }], months, { aggregation: "sum" });
        expect(model.blocks[0].value).toBe(10);
    });

    it("medida de texto nunca vira minigráfico", () => {
        const model = build([{ role: "value", name: "Mix", values: ["150/15", "171/17", null, null], text: true }], months);
        expect(model.blocks[0].display).toBe("number");
        expect(model.blocks[0].valueText).toBe("171/17");
    });

    it("sem eixo, minigráfico pedido vira número", () => {
        const model = build([{ role: "value", name: "A", values: [1], objects: { blockItem: { display: "sparkline" } } }]);
        expect(model.blocks[0].display).toBe("number");
    });
});

describe("medidor de faixas", () => {
    it("faixa do NPS", () => {
        const g = gaugeState(88, -100, 100, [0, 50, 75], ["Crítica", "Aperfeiçoamento", "Qualidade", "Excelência"]);
        expect(g.zone).toBe(3);
        expect(g.zoneLabel).toBe("Excelência");
        expect(g.position).toBeCloseTo(0.94, 6);
        expect(g.zones.map(z => [z.from, z.to])).toEqual([[0, 0.5], [0.5, 0.75], [0.75, 0.875], [0.875, 1]]);
    });

    it("no limite conta como a faixa de cima", () => {
        expect(gaugeState(50, -100, 100, [0, 50, 75], ["a", "b", "c", "d"]).zoneLabel).toBe("c");
    });

    it("fora da escala fica na ponta", () => {
        expect(gaugeState(150, -100, 100, [0], ["a", "b"]).position).toBe(1);
        expect(gaugeState(-150, -100, 100, [0], ["a", "b"]).position).toBe(0);
    });

    it("limites fora de ordem e escala invertida", () => {
        const g = gaugeState(10, 100, 0, [75, 50], ["a", "b", "c"]);
        expect(g.min).toBe(0);
        expect(g.max).toBe(100);
        expect(g.zone).toBe(0);
        expect(g.zones).toHaveLength(3);
    });

    it("bloco com medidor", () => {
        const model = build([{ role: "value", name: "NPS", values: [86], objects: { blockItem: { display: "gauge" } } }]);
        expect(model.blocks[0].gauge?.zoneLabel).toBe("Excelência");
    });

    it("cada faixa sabe onde começa (para o número da escala)", () => {
        const g = gaugeState(10, -100, 100, [0, 50, 75], ["a", "b", "c", "d"]);
        expect(g.zones.map(z => z.start)).toEqual([-100, 0, 50, 75]);
    });
});

describe("faixas do medidor no painel", () => {
    it("sem nada salvo: o padrão do NPS", () => {
        expect(gaugeSetup(undefined, -100, 100)).toEqual({
            count: 4, starts: [0, 50, 75], names: ["Crítica", "Aperfeiçoamento", "Qualidade", "Excelência"]
        });
    });

    it("relatório antigo (lista com ;) continua valendo", () => {
        expect(gaugeSetup({ thresholds: "60; 80", labels: "Ruim;Bom;Ótimo" }, 0, 100)).toEqual({
            count: 3, starts: [60, 80], names: ["Ruim", "Bom", "Ótimo"]
        });
    });

    it("opção por faixa vale mais que a lista antiga; o resto vem da lista", () => {
        const g = gaugeSetup({ thresholds: "0;50;75", start3: 40, name1: "Muito ruim" }, -100, 100);
        expect(g.starts).toEqual([0, 40, 75]);
        expect(g.names[0]).toBe("Muito ruim");
        expect(g.names[1]).toBe("Aperfeiçoamento");
    });

    it("mais faixas: as novas dividem o espaço até o máximo e ganham nome", () => {
        const g = gaugeSetup({ count: 6 }, -100, 100);
        expect(g.starts).toEqual([0, 50, 75, 83, 92]);
        expect(g.names.slice(4)).toEqual(["Faixa 5", "Faixa 6"]);
    });

    it("menos faixas: só as primeiras", () => {
        expect(gaugeSetup({ count: 2 }, -100, 100)).toEqual({ count: 2, starts: [0], names: ["Crítica", "Aperfeiçoamento"] });
        expect(gaugeSetup({ count: 0 }, -100, 100).count).toBe(1);
        expect(gaugeSetup({ count: 9 }, -100, 100).count).toBe(6);
    });

    it("valores fora de ordem ou da escala ficam em ordem e dentro da escala", () => {
        expect(gaugeSetup({ count: 4, start2: 50, start3: 20, start4: 500 }, 0, 100).starts).toEqual([50, 50, 100]);
        expect(gaugeSetup({ count: 3, start2: -5, start3: 4.5 }, 0, 10).starts).toEqual([0, 4.5]);
    });

    it("nome apagado fica vazio (sem o nome ao lado do número)", () => {
        expect(gaugeSetup({ name2: "" }, -100, 100).names[1]).toBe("");
    });

    it("casas decimais da escala: as que os valores pedem", () => {
        expect(scaleDecimals([-100, 100, 0, 50, 75])).toBe(0);
        expect(scaleDecimals([0, 10, 7.5])).toBe(1);
        expect(scaleDecimals([0, 1, 0.333333])).toBe(2);
    });
});

describe("título e limites", () => {
    it("título dinâmico vale mais que o texto do painel", () => {
        const model = build([
            { role: "value", name: "A", values: [1] },
            { role: "header", name: "T", values: ["Admissões · Novembro/26"], text: true }
        ], undefined, { headerText: "Fixo" });
        expect(model.header).toBe("Admissões · Novembro/26");
    });

    it("sem título dinâmico usa o texto do painel", () => {
        expect(build([{ role: "value", name: "A", values: [1] }], undefined, { headerText: "Fixo" }).header).toBe("Fixo");
    });

    it("mais de 12 valores: mostra 12 e avisa", () => {
        const measures = Array.from({ length: 14 }, (_, i) => ({ role: "value", name: `v${i}`, values: [i] }));
        const model = build(measures);
        expect(model.blocks).toHaveLength(12);
        expect(model.truncated.blocks).toBe(true);
    });

    it("valor vazio: texto vazio (o painel mostra o texto de vazio)", () => {
        const model = build([{ role: "value", name: "A", values: [null] }]);
        expect(model.blocks[0].value).toBeNull();
        expect(model.blocks[0].valueText).toBe("");
    });
});
