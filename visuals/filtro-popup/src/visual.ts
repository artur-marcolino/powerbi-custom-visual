"use strict";

import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import { IAdvancedFilter, IBasicFilter, IFilterTarget, ITupleFilter } from "powerbi-models";
import "./../style/visual.less";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import IVisualEventService = powerbi.extensibility.IVisualEventService;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import ISelectionId = powerbi.visuals.ISelectionId;
import DataView = powerbi.DataView;
import DataViewCategoryColumn = powerbi.DataViewCategoryColumn;
import FilterAction = powerbi.FilterAction;
import PrimitiveValue = powerbi.PrimitiveValue;

import { VisualFormattingSettingsModel } from "./settings";
import {
    FieldModel,
    FieldState,
    ValueItem,
    allState,
    buildFilter,
    emptyState,
    filtersSignature,
    formatValue,
    getKind,
    getTarget,
    isActive,
    isChecked,
    isMarked,
    rangeTest,
    sameTarget,
    stateFromFilter,
    valueKey
} from "./filters";
import { NestedGroup, TreeNode, buildTree, buildTreeFilters, pathId, treeStateFromFilters } from "./hierarchy";
import { RowStore, columnsSignature } from "./store";
import { buildCatalog, catalogKeys, isCatalogColumn } from "./catalog";

/** Espaços de dados cujas colunas viram uma árvore, e o espaço de filtros independentes. */
const NESTED_ROLES = ["nest1", "nest2", "nest3", "nest4"];
const FLAT_ROLE = "fields";

/** VisualUpdateType.Data e VisualDataChangeOperationKind.Create (enums "const" não exportados pela API). */
const UPDATE_TYPE_DATA = 2;
const OPERATION_CREATE = 0;
/** Espera depois de uma consulta nova antes de pedir as próximas partes (ms). */
const FETCH_DELAY_MS = 900;
/**
 * Depois de uma seleção feita no pop-up, uma consulta nova nesse intervalo cujas linhas respeitam
 * todas o que está marcado é tratada como consequência da própria seleção (soma ao que já foi
 * lido, em vez de recomeçar a lista).
 */
const ECHO_WINDOW_MS = 5000;
/**
 * Depois de uma seleção feita no pop-up, o Power BI ainda pode mandar atualizações com o filtro
 * anterior. Nesse intervalo, só aceita o filtro do relatório quando ele já é o que foi aplicado.
 */
const STALE_FILTERS_MS = 2500;

/** Itens desenhados por vez em cada lista ("Mostrar mais" desenha os próximos). */
const MAX_RENDERED_ITEMS = 300;
const SVG_NS = "http://www.w3.org/2000/svg";

/** Texto para pesquisa: sem acentos e em minúsculas ("formacao" encontra "Formação"). */
function fold(text: string): string {
    return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
}

/** Formatação do visual (sem os filtros), para saber se uma atualização veio só de formatação. */
function objectsSignature(dataView: DataView | undefined): string {
    const objects = dataView?.metadata?.objects;
    if (!objects) {
        return "";
    }
    try {
        return JSON.stringify(objects, (key, value) => key === "general" ? undefined : value);
    } catch {
        return "";
    }
}

/** Identifica uma parte dos dados (quantidade e algumas linhas), para reconhecer a mesma parte reenviada. */
function chunkSignature(categories: DataViewCategoryColumn[]): string {
    const count = categories[0]?.values.length || 0;
    const row = (r: number): string => categories.map(c => valueKey(c.values[r])).join(",");
    return count === 0 ? "0" : count + "|" + row(0) + "|" + row(count >> 1) + "|" + row(count - 1);
}

function sameSet(a: Set<string> | null | undefined, b: Set<string> | null | undefined): boolean {
    if (!a || !b) {
        return !a && !b;
    }
    if (a.size !== b.size) {
        return false;
    }
    for (const key of a) {
        if (!b.has(key)) {
            return false;
        }
    }
    return true;
}

/**
 * Um filtro do pop-up visto nas combinações lidas: o valor (ou caminho da árvore) de cada linha.
 * Usado na cascata entre os filtros do próprio visual.
 */
interface CascadeBlock {
    field: FieldModel;
    /** Colunas do filtro nos dados (uma, ou as da árvore). */
    columns: number[];
    /** Id do valor em cada linha. */
    rowIds: Int32Array;
    /** Chave de cada id (valor do filtro simples ou id da folha da árvore). */
    keys: string[];
    /** Valor de cada id (filtros simples; usado no intervalo De/Até). */
    raws: PrimitiveValue[];
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) {
        node.className = className;
    }
    if (text !== undefined) {
        node.textContent = text;
    }
    return node;
}

/** Ícones desenhados em SVG (traço), no estilo do botão de referência. */
function icon(kind: "funnel" | "chevron" | "close" | "check" | "search" | "eraser" | "dot" | "square", className?: string): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "fp-icon" + (className ? " " + className : ""));
    const paths: Record<string, string[]> = {
        funnel: ["M3.5 4.5h17a.6.6 0 0 1 .45 1L14.5 13v6.2a.6.6 0 0 1-.3.52l-3.6 2a.6.6 0 0 1-.9-.52V13L3.05 5.5a.6.6 0 0 1 .45-1Z"],
        chevron: ["M6 9.5l6 6 6-6"],
        close: ["M6 6l12 12", "M18 6L6 18"],
        check: ["M5 12.5l4.5 4.5L19 7.5"],
        search: ["M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13Z", "M15.5 15.5L20 20"],
        eraser: ["M8 20h12", "M4.6 15.4l9.8-9.8a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L11 19H8.2L4.6 15.4a1.4 1.4 0 0 1 0-2Z"],
        // Símbolos preenchidos da caixa de seleção.
        dot: ["M12 6.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11Z"],
        square: ["M7 6h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Z"]
    };
    if (kind === "dot" || kind === "square") {
        svg.classList.add("fp-icon-fill");
    }
    for (const d of paths[kind]) {
        const path = document.createElementNS(SVG_NS, "path");
        path.setAttribute("d", d);
        svg.appendChild(path);
    }
    return svg;
}

export class Visual implements IVisual {
    private host: IVisualHost;
    private events: IVisualEventService;
    private selectionManager: ISelectionManager;
    private formattingSettings: VisualFormattingSettingsModel;
    private formattingSettingsService: FormattingSettingsService;

    private root: HTMLElement;
    private button: HTMLButtonElement;
    private buttonLabel: HTMLElement;
    private badge: HTMLElement;
    private backdrop: HTMLElement;
    private popup: HTMLElement;
    private popupTitle: HTMLElement;
    private popupBody: HTMLElement;
    private clearAllButton: HTMLButtonElement;

    /** Um item por bloco do pop-up (num bloco aninhado, um campo que representa a árvore toda). */
    private fields: FieldModel[] = [];
    /** Blocos aninhados, indexados pela chave do bloco. */
    private nested = new Map<string, NestedGroup>();
    private expanded = new Set<string>();
    private states = new Map<string, FieldState>();
    private searchText = new Map<string, string>();
    private collapsed = new Map<string, boolean>();
    private isOpen = false;
    /** Filtros em que "Forçar seleção" já mandou o primeiro item e espera o Power BI devolver o filtro. */
    private forcePending = new Set<string>();
    /** Item padrão de cada filtro com forçar seleção (ver defaultItem), recalculado quando os dados mudam. */
    private defaults = new Map<string, ValueItem>();
    private defaultsKey = "";
    private dataSignature = "";
    /** Combinações lidas que o pop-up mostra. */
    private store: RowStore | undefined;
    /** Consulta nova (outro filtro da página mudou) sendo lida; substitui `store` quando termina. */
    private pending: RowStore | undefined;
    /** Leitura que está pedindo as próximas partes. */
    private loadingTarget: RowStore | undefined;
    /** Linhas recebidas na consulta atual (para o limite de leitura). */
    private queryRows = 0;
    private lastFiltersSig: string | undefined;
    private lastObjectsSig: string | undefined;
    /** Última parte recebida (para reconhecer quando o Power BI reenvia a mesma parte). */
    private lastChunkSig: string | undefined;
    /** Quando o visual aplicou um filtro pela última vez. */
    private lastApplyAt = 0;
    /** Filtro aplicado pelo visual que o Power BI ainda pode não ter devolvido. */
    private appliedSig: string | undefined;
    private appliedUntil = 0;
    private fetchTimer: number | undefined;
    private fieldsKey = "";
    private jsonFilters: Array<IBasicFilter | IAdvancedFilter> = [];
    /** Modo catálogo (tabela com Filtro/Coluna/Valor em vez das colunas reais). */
    private catalogMode = false;
    private catalogInvalid: string[] = [];
    /** Cascata no modo catálogo: linhas disponíveis na consulta atual (com a medida "Existe" preenchida). */
    private catalogNow: RowStore | undefined;
    private cascadingCatalog = false;
    private selfFilterApplied = false;
    /** Cascata no modo normal: cada filtro nas combinações lidas. */
    private blocks: CascadeBlock[] = [];
    private blocksRows = 0;
    /**
     * Valores que cada lista mostra conforme os outros filtros (cascata), por chave do bloco.
     * Ausente ou null = todos os valores.
     */
    private shown = new Map<string, Set<string> | null>();
    private shownKey = "";
    /** Quantos itens cada lista desenha ("Mostrar mais"). */
    private renderLimit = new Map<string, number>();
    private keysCache = new WeakMap<FieldModel, Set<string>>();
    private leaveTimer: number | undefined;

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.events = options.host.eventService;
        this.formattingSettingsService = new FormattingSettingsService();

        this.root = el("div", "fp-root");
        options.element.appendChild(this.root);
        this.buildButton();
        this.buildPopup();

        this.root.addEventListener("keydown", (e: KeyboardEvent) => {
            if (e.key === "Escape" && this.isOpen) {
                this.setOpen(false);
                this.button.focus();
            }
        });

        // Fechar ao clicar fora: o visual roda num iframe e não recebe os cliques do resto do relatório;
        // mas, com o foco dentro dele (ver captureFocus), clicar fora tira o foco da janela e dispara "blur".
        // Sem isso, o pop-up continuaria aberto e, numa camada abaixo, ficaria atrás dos outros visuais.
        this.root.tabIndex = -1;
        window.addEventListener("blur", () => {
            if (this.isOpen && this.formattingSettings?.popupCard.closeOnBlur.value) {
                this.setOpen(false, false, false);
            }
        });

        // Fecha o pop-up quando o mouse sai de cima do visual (o usuário costuma esquecer de fechar).
        // O visual roda num iframe: "mouseleave" no documento dispara quando o mouse sai do visual.
        document.documentElement.addEventListener("mouseleave", (e: MouseEvent) => {
            const popup = this.formattingSettings?.popupCard;
            // Botão apertado = arrastando (ex.: a barra de rolagem); não fecha no meio do gesto.
            if (!this.isOpen || !popup?.closeOnMouseLeave.value || e.buttons !== 0) {
                return;
            }
            this.cancelLeaveClose();
            this.leaveTimer = window.setTimeout(() => {
                this.leaveTimer = undefined;
                // Não fecha enquanto um campo (pesquisa, datas) está em uso: o seletor de datas do
                // navegador fica fora do visual e levar o mouse até ele dispararia o "mouseleave".
                if (this.isOpen && !(document.activeElement instanceof HTMLInputElement)) {
                    this.setOpen(false);
                }
            }, Math.max(0, popup.closeDelay.value ?? 0));
        });
        document.documentElement.addEventListener("mouseenter", () => this.cancelLeaveClose());

        // Menu do botão direito do Power BI (copiar, colar, etc.), como nos visuais nativos.
        this.selectionManager = this.host.createSelectionManager();
        this.root.addEventListener("contextmenu", (e: MouseEvent) => {
            e.preventDefault();
            this.selectionManager.showContextMenu({} as ISelectionId, { x: e.clientX, y: e.clientY });
        });

        // Cliques fora de campos de texto não puxam o foco do teclado para dentro do visual,
        // assim Ctrl+C / Ctrl+V continuam indo para o Power BI (copiar e colar o visual).
        this.root.addEventListener("mousedown", (e: MouseEvent) => {
            if (!(e.target instanceof HTMLInputElement)) {
                e.preventDefault();
            }
        });
    }

    // ---------------------------------------------------------------- update

    public update(options: VisualUpdateOptions): void {
        this.events?.renderingStarted(options);
        try {
            const dataView: DataView | undefined = options.dataViews?.[0];
            this.formattingSettings = this.formattingSettingsService
                .populateFormattingSettingsModel(VisualFormattingSettingsModel, dataView);
            this.jsonFilters = (options.jsonFilters || []) as Array<IBasicFilter | IAdvancedFilter>;

            // Os dados chegam em partes (janela de linhas definida no capabilities.json). Cada parte é
            // lida e descartada: só as combinações distintas ficam guardadas (ver store.ts).
            const isData = ((options.type as number) & UPDATE_TYPE_DATA) !== 0;
            if ((isData || !this.store) && this.receive(dataView, options)) {
                // Pediu a próxima parte: redesenha quando ela chegar.
                this.events?.renderingFinished(options);
                return;
            }

            this.present();
            this.events?.renderingFinished(options);
        } catch (e) {
            this.events?.renderingFailed(options, String(e));
        }
    }

    public destroy(): void {
        this.cancelPendingFetch();
        this.cancelLeaveClose();
    }

    private cancelLeaveClose(): void {
        if (this.leaveTimer !== undefined) {
            window.clearTimeout(this.leaveTimer);
            this.leaveTimer = undefined;
        }
    }

    // ------------------------------------------------------------ leitura em partes

    /**
     * Junta os dados que chegaram.
     *
     * O filtro do visual vale para os outros visuais, não para ele mesmo, e a formatação não muda os
     * dados. Mesmo assim o Power BI pode refazer a consulta (ou reenviar só uma parte dela) depois de
     * uma seleção feita aqui. Antes, o visual recomeçava as listas com o que voltava e valores sumiam
     * do pop-up depois de marcar e desmarcar um item. Agora:
     * - consulta repetida (seleção feita aqui, indicador/sincronização, formatação, a mesma parte
     *   reenviada, ou a consulta refeita já filtrada pela própria seleção): soma ao que já foi lido
     *   (nada some da lista);
     * - consulta nova porque outro filtro da página mudou: é lida numa área separada e substitui a
     *   anterior só quando termina (as listas não ficam pela metade enquanto carregam);
     * - campos adicionados ou removidos: recomeça.
     * @returns true quando pediu a próxima parte (o pop-up é redesenhado quando ela chegar).
     */
    private receive(dataView: DataView | undefined, options: VisualUpdateOptions): boolean {
        const categories = dataView?.categorical?.categories || [];
        this.catalogMode = categories.some(isCatalogColumn);
        const create = (options.operationKind ?? OPERATION_CREATE) === OPERATION_CREATE;

        const filtersSig = filtersSignature(this.jsonFilters);
        const objectsSig = objectsSignature(dataView);
        const chunkSig = chunkSignature(categories);
        // Consulta repetida: o filtro do próprio visual ou a formatação mudou, ou o Power BI reenviou
        // a mesma parte que já tinha mandado (ele costuma reenviar a última parte lida).
        const repeated = filtersSig !== this.lastFiltersSig || objectsSig !== this.lastObjectsSig || chunkSig === this.lastChunkSig;
        this.lastFiltersSig = filtersSig;
        this.lastObjectsSig = objectsSig;
        this.lastChunkSig = chunkSig;

        // Uma parte nova chegou: qualquer pedido agendado ficou para trás.
        this.cancelPendingFetch();
        if (create) {
            this.queryRows = 0;
        }
        this.queryRows += categories[0]?.values.length || 0;

        let target: RowStore;
        if (!this.store || this.store.signature !== columnsSignature(categories)) {
            // Primeira leitura ou campos diferentes: começa do zero e mostra o que for chegando.
            this.store = new RowStore(categories);
            this.pending = undefined;
            target = this.store;
        } else if (!create || this.catalogMode || repeated || this.isSelfFiltered(categories)) {
            // Próxima parte da leitura em andamento, ou consulta repetida: soma ao que já foi lido.
            // (No modo catálogo a lista é fixa — tabela do modelo — e sempre soma.)
            target = this.pending || this.store;
        } else {
            this.pending = new RowStore(categories);
            target = this.pending;
        }
        target.add(categories);

        // Cascata no modo catálogo: a medida "Existe" diz quais linhas do catálogo valem com os filtros atuais.
        const exists = dataView?.categorical?.values?.find(v => v.source.roles?.["catExists"]);
        this.cascadingCatalog = this.catalogMode && !!exists;
        if (this.cascadingCatalog && exists) {
            const keep = exists.values.map(v => v !== null && v !== undefined && v !== "" && v !== 0 && v !== false);
            const available = categories.map(c => ({ source: c.source, values: c.values.filter((_, i) => keep[i]) } as DataViewCategoryColumn));
            if (create || !this.catalogNow || this.catalogNow.signature !== columnsSignature(available)) {
                this.catalogNow = new RowStore(available);
            }
            this.catalogNow.add(available);
        } else {
            this.catalogNow = undefined;
        }

        if (!dataView?.metadata?.segment) {
            this.finish(target, false);
            return false;
        }
        // O catálogo é pequeno por natureza (soma dos valores): lê sempre até o fim.
        if (!this.catalogMode && this.queryRows >= this.rowLimit()) {
            this.finish(target, true);
            return false;
        }
        if (target.complete && !this.cascadingCatalog) {
            // Repetição de uma consulta já lida inteira: não precisa pedir o resto de novo.
            return false;
        }
        this.loadingTarget = target;
        if (create) {
            // Consulta nova (ex.: uma coluna acabou de ser adicionada): espera um instante antes de pedir o
            // resto. Se outra coluna chegar logo em seguida, esta leitura é abandonada em vez de se acumular.
            this.scheduleFetch();
            return false;
        }
        if (this.requestMore()) {
            return true;
        }
        this.finish(target, true);
        return false;
    }

    /**
     * Logo depois de uma seleção feita aqui, uma consulta nova em que todas as linhas respeitam o que
     * está marcado no pop-up é o Power BI refazendo a consulta já filtrada pela própria seleção (não
     * um filtro de outro visual): os valores que ficaram de fora continuam valendo.
     */
    private isSelfFiltered(categories: DataViewCategoryColumn[]): boolean {
        if (Date.now() - this.lastApplyAt >= ECHO_WINDOW_MS) {
            return false;
        }
        const count = categories[0]?.values.length || 0;
        const active = this.blocks.filter(b => this.cascadeActive(b.field, this.states.get(b.field.key)));
        if (count === 0 || active.length === 0) {
            return false;
        }
        const tests = active.map(block => {
            const state = this.states.get(block.field.key);
            const inRange = this.useRange(block.field) ? rangeTest(block.field, state) : undefined;
            const columns = block.columns.map(c => categories[c]?.values || []);
            return (r: number): boolean => {
                if (inRange) {
                    return inRange(columns[0][r]);
                }
                const key = columns.length === 1 ? valueKey(columns[0][r]) : pathId(columns.map(c => valueKey(c[r])));
                return isChecked(state, key);
            };
        });
        for (let r = 0; r < count; r++) {
            if (!tests.every(test => test(r))) {
                return false;
            }
        }
        return true;
    }

    /** Fim da leitura: a consulta nova (se houver) passa a ser a mostrada. */
    private finish(target: RowStore, truncated: boolean): void {
        target.complete = true;
        target.truncated = target.truncated || truncated;
        if (target === this.pending) {
            this.store = target;
            this.pending = undefined;
        }
        if (this.loadingTarget === target) {
            this.loadingTarget = undefined;
        }
    }

    private rowLimit(): number {
        return Math.max(10, this.formattingSettings.slicerCard.maxRows.value || 200) * 1000;
    }

    /** Pede a próxima parte. Devolve false quando o Power BI não tem (ou não manda) mais dados. */
    private requestMore(): boolean {
        if (this.host.fetchMoreData(false)) {
            this.root.classList.add("fp-loading");
            return true;
        }
        return false;
    }

    private scheduleFetch(): void {
        this.cancelPendingFetch();
        this.root.classList.add("fp-loading");
        this.fetchTimer = window.setTimeout(() => {
            this.fetchTimer = undefined;
            if (!this.requestMore()) {
                if (this.loadingTarget) {
                    this.finish(this.loadingTarget, true);
                }
                this.present();
            }
        }, FETCH_DELAY_MS);
    }

    private cancelPendingFetch(): void {
        if (this.fetchTimer !== undefined) {
            window.clearTimeout(this.fetchTimer);
            this.fetchTimer = undefined;
        }
        this.root.classList.remove("fp-loading");
    }

    /** Monta (ou só atualiza) o pop-up com o que já foi lido. */
    private present(): void {
        if (this.fetchTimer === undefined) {
            this.root.classList.remove("fp-loading");
        }
        // Só refaz os filtros quando os dados ou os títulos mudaram (redimensionar ou formatar não refaz).
        const store = this.store;
        const fieldsKey = (store ? store.id + "#" + store.version : "") + "|" + this.titlesSignature()
            + "|" + this.catalogMode + "|" + this.formattingSettings.slicerCard.catalogFilters.value;
        if (fieldsKey !== this.fieldsKey) {
            this.fieldsKey = fieldsKey;
            if (this.catalogMode) {
                const only = (this.formattingSettings.slicerCard.catalogFilters.value || "").split(/[,;]/);
                const catalog = buildCatalog(store ? store.categories() : [], only);
                this.fields = catalog.fields;
                this.nested = catalog.nested;
                this.catalogInvalid = catalog.invalid;
                this.blocks = [];
            } else {
                this.catalogInvalid = [];
                this.readFields(store);
            }
        }
        this.syncFromHost();
        // Forçar seleção: só depois de ler tudo (o "primeiro da lista" precisa da lista completa).
        if (this.fetchTimer === undefined && !this.loadingTarget && this.enforceSelection()) {
            this.applyFilters();
        }
        this.applyStyles();
        const changed = this.updateShown();

        const signature = this.fields
            .map(f => f.key + "#" + f.displayName + "#" + f.values.length + "#" + (this.nested.get(f.key)?.nodes.size ?? 0)).join("|")
            + "|" + this.useRangeSignature() + "|" + !!store?.truncated + "|" + this.catalogInvalid.join(",");
        if (signature !== this.dataSignature) {
            this.dataSignature = signature;
            this.renderBody();
        } else {
            this.refreshSelection();
            this.rerenderLists(changed);
        }
        this.refreshButton();
    }

    private titlesSignature(): string {
        return this.formattingSettings.nestedTitlesCard.nests
            .map(g => String(g.mode.value?.value) + ":" + g.text.value).join("|");
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        const slicer = this.formattingSettings.slicerCard;
        slicer.forceSelection.visible = slicer.singleSelect.value;
        const popup = this.formattingSettings.popupCard;
        popup.closeDelay.visible = popup.closeOnMouseLeave.value;
        // Só aparecem os filtros aninhados em uso (com mais de uma coluna); o nome só no modo personalizado.
        this.formattingSettings.nestedTitlesCard.nests.forEach((group, k) => {
            group.visible = this.nested.has(NESTED_ROLES[k]);
            group.text.visible = group.mode.value?.value === "custom";
        });
        return this.formattingSettingsService.buildFormattingModel(this.formattingSettings);
    }

    private useRangeSignature(): string {
        const s = this.formattingSettings.slicerCard;
        return [s.rangeForNumbers.value, s.singleSelect.value, s.showSearch.value].join(",");
    }

    /**
     * Lê as colunas de cada espaço de dados. As colunas de um mesmo espaço
     * "Filtro aninhado N" viram uma árvore (na ordem em que foram adicionadas);
     * as de "Filtros sem aninhamento" viram um filtro cada. Também prepara a
     * cascata: o valor (ou caminho da árvore) de cada filtro em cada combinação lida.
     */
    private readFields(store: RowStore | undefined): void {
        this.fields = [];
        this.nested = new Map();
        this.blocks = [];
        this.blocksRows = store?.rowCount || 0;
        if (!store) {
            return;
        }
        const sources = store.sources;
        const all = sources.map((column, index) => {
            const kind = getKind(column);
            const dict = store.dicts[index];
            return {
                key: (column.queryName || column.displayName) + "@" + index,
                displayName: column.displayName,
                kind,
                target: getTarget(column),
                // Mantém a ordem enviada pelo Power BI (respeita "Classificar por coluna").
                values: dict.keys.map((key, id) => ({ key, raw: dict.raws[id], label: formatValue(dict.raws[id], kind) }))
            } as FieldModel;
        });

        const inRole = (role: string): number[] => {
            const indexes = sources.map((c, i) => i).filter(i => sources[i].roles?.[role]);
            const order = (i: number): number =>
                (sources[i] as unknown as { rolesIndex?: Record<string, number[]> }).rolesIndex?.[role]?.[0] ?? i;
            return indexes.sort((a, b) => order(a) - order(b));
        };

        const addFlat = (index: number): void => {
            this.fields.push(all[index]);
            this.blocks.push({
                field: all[index],
                columns: [index],
                rowIds: store.column(index),
                keys: store.dicts[index].keys,
                raws: store.dicts[index].raws
            });
        };

        for (const role of NESTED_ROLES) {
            const indexes = inRole(role);
            if (indexes.length === 1) {
                addFlat(indexes[0]);
            } else if (indexes.length > 1) {
                this.addTree(role, indexes, all, store);
            }
        }
        for (const i of inRole(FLAT_ROLE)) {
            addFlat(i);
        }
    }

    /** Filtro aninhado: caminhos distintos entre as colunas do espaço, montados como árvore. */
    private addTree(role: string, indexes: number[], all: FieldModel[], store: RowStore): void {
        const columns = indexes.map(i => store.column(i));
        const dicts = indexes.map(i => store.dicts[i]);
        const rows = store.rowCount;
        const pathOf = new Map<string, number>();
        const paths: number[][] = [];
        const rowPath = new Int32Array(rows);
        for (let r = 0; r < rows; r++) {
            let key = "";
            for (let l = 0; l < columns.length; l++) {
                key += (l ? "," : "") + columns[l][r];
            }
            let path = pathOf.get(key);
            if (path === undefined) {
                path = paths.length;
                pathOf.set(key, path);
                paths.push(columns.map(c => c[r]));
            }
            rowPath[r] = path;
        }

        const levels = indexes.map(i => all[i]);
        const group = buildTree(levels, levels.map((_, l) => paths.map(p => dicts[l].raws[p[l]])));
        const leaves = Array.from(group.leafPath.keys()).map(id => {
            const node = group.nodes.get(id);
            return { key: id, raw: node.item.raw, label: node.item.label };
        });
        const field: FieldModel = {
            key: role,
            displayName: this.nestedTitle(role, levels.map(l => l.displayName)),
            kind: "text",
            target: levels[0].target,
            values: leaves
        };
        this.nested.set(field.key, group);
        this.fields.push(field);
        this.blocks.push({
            field,
            columns: indexes,
            rowIds: rowPath,
            keys: paths.map(p => pathId(p.map((id, l) => dicts[l].keys[id]))),
            raws: []
        });
    }

    /** Título de um filtro aninhado conforme "Títulos dos filtros aninhados". */
    private nestedTitle(role: string, names: string[]): string {
        const group = this.formattingSettings.nestedTitlesCard.nests[NESTED_ROLES.indexOf(role)];
        const mode = String(group?.mode.value?.value || "all");
        const custom = (group?.text.value || "").trim();
        if (mode === "custom" && custom) {
            return custom;
        }
        if (mode === "first") {
            return names[0];
        }
        if (mode === "last") {
            return names[names.length - 1];
        }
        if (mode === "firstLast" && names.length > 2) {
            return names[0] + " › " + names[names.length - 1];
        }
        return names.join(" › ");
    }

    /**
     * Sincroniza com os filtros do relatório, exceto logo depois de uma seleção feita aqui enquanto o
     * Power BI ainda devolve o filtro anterior (senão um item recém-marcado piscaria desmarcado).
     */
    private syncFromHost(): void {
        if (this.appliedSig !== undefined) {
            if (filtersSignature(this.jsonFilters) !== this.appliedSig && Date.now() < this.appliedUntil) {
                return;
            }
            this.appliedSig = undefined;
        }
        this.syncStateFromHost(this.jsonFilters);
    }

    /** Mantém o estado em sincronia com os filtros salvos no relatório (persistência/bookmarks). */
    private syncStateFromHost(jsonFilters: Array<IBasicFilter | IAdvancedFilter>): void {
        const next = new Map<string, FieldState>();
        for (const field of this.fields) {
            const group = this.nested.get(field.key);
            let state: FieldState;
            if (group) {
                state = treeStateFromFilters(group, jsonFilters);
            } else {
                const filter = jsonFilters.find(f => f && f.target && !Array.isArray(f.target)
                    && sameTarget(f.target as IFilterTarget, field.target));
                state = filter ? stateFromFilter(field, filter) : emptyState();
            }
            // "Selecionar tudo" sem exceções não envia filtro (equivale a não filtrar), então o Power BI
            // não devolve nada: mantém a marcação local de "tudo selecionado".
            const previous = this.states.get(field.key);
            if (!isActive(state) && previous?.invert && previous.excluded.size === 0) {
                state = allState();
            }
            next.set(field.key, state);
        }
        this.states = next;
    }

    private useRange(field: FieldModel): boolean {
        return !this.nested.has(field.key)
            && this.formattingSettings.slicerCard.rangeForNumbers.value
            && (field.kind === "number" || field.kind === "date");
    }

    // --------------------------------------------------------------- cascata

    /** O filtro restringe alguma coisa (para a cascata). */
    private cascadeActive(field: FieldModel, state: FieldState | undefined): boolean {
        if (!state) {
            return false;
        }
        if (this.useRange(field)) {
            return state.rangeFrom !== "" || state.rangeTo !== "";
        }
        return state.invert ? state.excluded.size > 0 : state.selected.size > 0;
    }

    private statesSignature(): string {
        return this.fields.map(field => {
            const state = this.states.get(field.key);
            if (!this.cascadeActive(field, state)) {
                return "";
            }
            if (this.useRange(field)) {
                return state.rangeFrom + "~" + state.rangeTo;
            }
            const keys = Array.from(state.invert ? state.excluded.keys() : state.selected.keys()).sort();
            return (state.invert ? "!" : "") + keys.join(",");
        }).join("|");
    }

    /**
     * Recalcula o que cada lista mostra (filtros em cascata, como as segmentações nativas: cada lista
     * respeita o que está marcado nas outras, mas não a si mesma).
     * @returns chaves dos filtros cuja lista mudou.
     */
    private updateShown(): Set<string> {
        const key = this.fieldsKey + "|" + (this.catalogMode
            ? (this.catalogNow ? this.catalogNow.id + "#" + this.catalogNow.version : "-")
            : this.statesSignature());
        const changed = new Set<string>();
        if (key === this.shownKey) {
            return changed;
        }
        this.shownKey = key;
        const next = this.catalogMode ? this.catalogShown() : this.cascadeShown();
        for (const field of this.fields) {
            if (!sameSet(this.shown.get(field.key), next.get(field.key))) {
                changed.add(field.key);
            }
        }
        this.shown = next;
        return changed;
    }

    /**
     * Modo normal: usa as combinações entre as colunas que o Power BI enviou. Um valor aparece na lista
     * de um filtro quando existe alguma combinação dele com o que está marcado em todos os outros filtros.
     */
    private cascadeShown(): Map<string, Set<string> | null> {
        const result = new Map<string, Set<string> | null>();
        const blocks = this.blocks;
        const active = blocks.filter(b => this.cascadeActive(b.field, this.states.get(b.field.key)));
        if (active.length === 0 || blocks.length < 2) {
            return result;
        }

        // Para cada filtro ativo: quais ids passam no filtro.
        const pass = active.map(block => {
            const state = this.states.get(block.field.key);
            const inRange = this.useRange(block.field) ? rangeTest(block.field, state) : undefined;
            const flags = new Uint8Array(block.keys.length);
            for (let id = 0; id < flags.length; id++) {
                flags[id] = (inRange ? inRange(block.raws[id]) : isChecked(state, block.keys[id])) ? 1 : 0;
            }
            return flags;
        });
        const activeRows = active.map(b => b.rowIds);
        const activeAt = active.map(b => blocks.indexOf(b));
        const hits = blocks.map(b => new Uint8Array(b.keys.length));

        // Uma combinação que passa em todos os filtros vale para todas as listas; se falha em só um
        // filtro, vale para a lista desse filtro (cada lista ignora a própria seleção).
        for (let r = 0; r < this.blocksRows; r++) {
            let fails = 0;
            let failAt = -1;
            for (let a = 0; a < active.length; a++) {
                if (!pass[a][activeRows[a][r]]) {
                    fails++;
                    failAt = a;
                    if (fails > 1) {
                        break;
                    }
                }
            }
            if (fails === 0) {
                for (let b = 0; b < blocks.length; b++) {
                    hits[b][blocks[b].rowIds[r]] = 1;
                }
            } else if (fails === 1) {
                hits[activeAt[failAt]][activeRows[failAt][r]] = 1;
            }
        }

        blocks.forEach((block, b) => {
            const flags = hits[b];
            if (flags.every(f => f === 1)) {
                result.set(block.field.key, null);
                return;
            }
            const keys = new Set<string>();
            for (let id = 0; id < flags.length; id++) {
                if (flags[id]) {
                    keys.add(block.keys[id]);
                }
            }
            result.set(block.field.key, keys);
        });
        return result;
    }

    /** Modo catálogo: o que a medida "Existe" devolveu com os filtros atuais (quando ela está no visual). */
    private catalogShown(): Map<string, Set<string> | null> {
        const result = new Map<string, Set<string> | null>();
        if (!this.cascadingCatalog || !this.catalogNow) {
            return result;
        }
        const available = catalogKeys(buildCatalog(this.catalogNow.categories(), []));
        for (const field of this.fields) {
            result.set(field.key, available.get(field.key) || new Set());
        }
        return result;
    }

    /**
     * Valores da lista: os que existem com os outros filtros, mais os que têm marcação própria
     * (para poder desmarcar), na ordem original. Valores marcados que não vieram nos dados (ex.: outro
     * filtro da página os tirou) entram no fim da lista, para também poderem ser desmarcados.
     */
    private listValues(field: FieldModel): ValueItem[] {
        // Forçar seleção: a lista mostra tudo (o que não combina com os outros filtros fica apagado), senão
        // a seleção única de um filtro esconderia as opções do outro e nenhum dos dois poderia mudar.
        const shown = this.forced(field) ? undefined : this.shown.get(field.key);
        const state = this.states.get(field.key);
        const values = shown ? field.values.filter(v => shown.has(v.key) || isMarked(state, v.key)) : field.values;
        if (!state || state.invert || state.selected.size === 0 || this.nested.has(field.key) || this.useRange(field)) {
            return values;
        }
        const known = this.valueKeys(field);
        const missing: ValueItem[] = [];
        state.selected.forEach((raw, key) => {
            if (!known.has(key)) {
                missing.push({ key, raw, label: formatValue(raw, field.kind) });
            }
        });
        return missing.length ? values.concat(missing) : values;
    }

    private valueKeys(field: FieldModel): Set<string> {
        let keys = this.keysCache.get(field);
        if (!keys) {
            keys = new Set(field.values.map(v => v.key));
            this.keysCache.set(field, keys);
        }
        return keys;
    }

    /** O valor existe com os filtros atuais (os outros do pop-up e os da página). */
    private isAvailable(field: FieldModel, key: string): boolean {
        const shown = this.shown.get(field.key);
        return shown ? shown.has(key) : this.valueKeys(field).has(key);
    }

    /** Valores escondidos pela cascata. */
    private hiddenCount(field: FieldModel): number {
        const shown = this.shown.get(field.key);
        if (!shown || this.forced(field)) {
            return 0;
        }
        const state = this.states.get(field.key);
        return field.values.filter(v => !shown.has(v.key) && !isMarked(state, v.key)).length;
    }

    /** Na árvore: o nó tem alguma folha na lista (cascata). */
    private treeShown(field: FieldModel): ((node: TreeNode) => boolean) | undefined {
        const shown = this.shown.get(field.key);
        if (!shown || this.forced(field)) {
            return undefined;
        }
        const state = this.states.get(field.key);
        const memo = new Map<string, boolean>();
        const visit = (node: TreeNode): boolean => {
            let result = memo.get(node.id);
            if (result === undefined) {
                result = node.children.length
                    ? node.children.some(visit)
                    : shown.has(node.id) || isMarked(state, node.id);
                memo.set(node.id, result);
            }
            return result;
        };
        return visit;
    }

    // --------------------------------------------------------------- filters

    /** Envia ao Power BI os filtros de todos os campos (mesma mecânica do slicer nativo). */
    private applyFilters(): void {
        const single = this.formattingSettings.slicerCard.singleSelect.value;
        const filters = this.fields
            .flatMap<IBasicFilter | IAdvancedFilter | ITupleFilter | undefined>(f => {
                const state = this.states.get(f.key) || emptyState();
                const group = this.nested.get(f.key);
                return group ? buildTreeFilters(group, state, single) : [buildFilter(f, state, this.useRange(f), single)];
            })
            .filter(f => !!f);

        // As próximas atualizações podem ser só consequência desta seleção (ver receive e syncFromHost).
        this.lastApplyAt = Date.now();
        this.appliedSig = filtersSignature(filters);
        this.appliedUntil = this.lastApplyAt + STALE_FILTERS_MS;

        if (filters.length) {
            this.host.applyJsonFilter(filters, "general", "filter", FilterAction.merge);
        } else {
            this.host.applyJsonFilter(null, "general", "filter", FilterAction.remove);
        }
        // Cascata no modo catálogo: o mesmo filtro também vale para o próprio visual, para a medida
        // "Existe" enxergar as seleções feitas aqui (o filtro normal só atinge os outros visuais).
        if (this.cascadingCatalog && filters.length) {
            this.host.applyJsonFilter(filters, "general", "selfFilter", FilterAction.merge);
            this.selfFilterApplied = true;
        } else if (this.cascadingCatalog || this.selfFilterApplied) {
            this.host.applyJsonFilter(null, "general", "selfFilter", FilterAction.remove);
            this.selfFilterApplied = false;
        }
        const changed = this.updateShown();
        this.refreshSelection();
        this.rerenderLists(changed);
        this.refreshButton();
    }

    // --------------------------------------------------------- forçar seleção

    /** "Forçar seleção" vale para este filtro (seleção única, lista de valores, não intervalo)? */
    private forced(field: FieldModel): boolean {
        const s = this.formattingSettings.slicerCard;
        return s.singleSelect.value && s.forceSelection.value && !this.useRange(field) && field.values.length > 0;
    }

    /**
     * Item padrão de cada filtro com forçar seleção: o que o pop-up marca no relatório sem filtros (o
     * primeiro item e, com a cascata, o primeiro que existe com os padrões dos filtros anteriores).
     */
    private defaultItem(field: FieldModel): ValueItem | undefined {
        const key = this.fieldsKey + "|" + this.fields.map(f => this.forced(f) ? 1 : 0).join("");
        if (key !== this.defaultsKey) {
            const saved = this.states;
            this.states = new Map();
            const forced = this.fields.filter(f => this.forced(f));
            this.setDefaults(forced, true);
            this.defaults = new Map(forced.map(f => {
                const selected = this.states.get(f.key)?.selected;
                return [f.key, f.values.find(v => selected?.has(v.key)) || f.values[0]];
            }));
            this.states = saved;
            this.defaultsKey = key;
        }
        return this.defaults.get(field.key);
    }

    private atDefault(field: FieldModel, state: FieldState | undefined): boolean {
        const item = this.forced(field) ? this.defaultItem(field) : undefined;
        return !!item && !!state && !state.invert && state.selected.size === 1 && state.selected.has(item.key);
    }

    private selectOnly(field: FieldModel, item: ValueItem): void {
        const state = emptyState();
        state.selected.set(item.key, this.nested.has(field.key) ? null : item.raw);
        this.states.set(field.key, state);
    }

    /**
     * Com seleção única e "Forçar seleção", marca o primeiro item dos filtros vazios (ao abrir, depois de
     * "Redefinir" ou de um indicador). Se o Power BI não devolver o filtro, não tenta de novo até haver
     * uma seleção naquele filtro (evita repetir sem fim). Devolve true se mudou algum filtro.
     */
    private enforceSelection(): boolean {
        const empty: FieldModel[] = [];
        for (const field of this.fields) {
            if (isActive(this.states.get(field.key))) {
                this.forcePending.delete(field.key);
                continue;
            }
            if (!this.forced(field) || this.forcePending.has(field.key)) {
                continue;
            }
            this.forcePending.add(field.key);
            empty.push(field);
        }
        this.setDefaults(empty);
        return empty.length > 0;
    }

    /**
     * Marca o item padrão de cada filtro, um de cada vez e na ordem do pop-up: com a cascata, o primeiro
     * item que existe com o que já está marcado nos outros filtros (ex.: a tribo A e a primeira squad dela).
     */
    private setDefaults(fields: FieldModel[], fromScratch = false): void {
        for (const field of fields) {
            this.states.set(field.key, emptyState());
        }
        for (const field of fields) {
            // No modo catálogo a cascata vem da medida "Existe" (consulta do Power BI), não das combinações.
            const allowed = this.catalogMode
                ? (fromScratch ? undefined : this.shown.get(field.key))
                : this.cascadeShown().get(field.key);
            const first = field.values.find(v => !allowed || allowed.has(v.key)) || field.values[0];
            this.selectOnly(field, first);
        }
    }

    /**
     * Forçar seleção com cascata: depois de uma escolha, os outros filtros com forçar seleção cujo item não
     * existe mais com ela passam para o primeiro item que existe (ex.: escolher a tribo B leva a squad para
     * a primeira squad da tribo B), para o relatório nunca ficar numa combinação vazia.
     */
    private reconcileForced(changed: FieldModel): void {
        if (this.catalogMode) {
            return;
        }
        for (let pass = 0; pass < this.fields.length; pass++) {
            const shown = this.cascadeShown();
            const stale = this.fields.find(f => {
                const state = this.states.get(f.key);
                const allowed = shown.get(f.key);
                return f !== changed && this.forced(f) && !!allowed && !!state && !state.invert
                    && [...state.selected.keys()].some(k => !allowed.has(k));
            });
            if (!stale) {
                return;
            }
            this.setDefaults([stale]);
        }
    }

    private clearAll(): void {
        for (const field of this.fields) {
            const item = this.forced(field) ? this.defaultItem(field) : undefined;
            if (item) {
                this.selectOnly(field, item);
            } else {
                this.states.set(field.key, emptyState());
            }
        }
        this.searchText.clear();
        this.applyFilters();
        this.renderBody();
    }

    private clearField(field: FieldModel): void {
        const item = this.forced(field) ? this.defaultItem(field) : undefined;
        if (item) {
            // Volta ao item padrão; os outros filtros que não combinam com ele acompanham.
            this.selectOnly(field, item);
            this.reconcileForced(field);
        } else {
            this.states.set(field.key, emptyState());
        }
        this.applyFilters();
        this.renderBody();
    }

    private toggleValue(field: FieldModel, item: ValueItem): void {
        const single = this.formattingSettings.slicerCard.singleSelect.value;
        let state = this.states.get(field.key) || emptyState();
        if (single && state.invert) {
            state = emptyState();
        }
        if (!state.invert && state.selected.has(item.key) && this.forced(field)) {
            // Forçar seleção: clicar no item marcado não deixa o filtro vazio.
            return;
        }
        if (state.invert) {
            // "Tudo exceto": desmarcar acrescenta à lista de exceções.
            if (state.excluded.has(item.key)) {
                state.excluded.delete(item.key);
            } else {
                state.excluded.set(item.key, item.raw);
            }
        } else if (state.selected.has(item.key)) {
            state.selected.delete(item.key);
        } else {
            if (single) {
                state.selected.clear();
            }
            state.selected.set(item.key, item.raw);
        }
        this.states.set(field.key, single ? state : this.normalize(field, state));
        if (this.forced(field)) {
            this.reconcileForced(field);
        }
        this.applyFilters();
    }

    /**
     * "Selecionar tudo". Sem pesquisa, funciona como no slicer nativo: marca tudo e passa para o modo
     * "tudo exceto" (desmarcar depois gera "NotIn X, Y" em vez de uma lista dos valores visíveis);
     * se tudo já estava marcado, desmarca tudo. Com pesquisa, vale só para os valores encontrados.
     */
    private toggleAllVisible(field: FieldModel): void {
        let state = this.states.get(field.key) || emptyState();
        const visible = this.visibleValues(field);
        const allChecked = visible.length > 0 && visible.every(v => isChecked(state, v.key));

        if (!this.searchTerm(field)) {
            state = allChecked ? emptyState() : allState();
        } else if (state.invert) {
            visible.forEach(v => allChecked ? state.excluded.set(v.key, v.raw) : state.excluded.delete(v.key));
        } else {
            visible.forEach(v => allChecked ? state.selected.delete(v.key) : state.selected.set(v.key, v.raw));
        }
        this.states.set(field.key, this.normalize(field, state));
        this.applyFilters();
    }

    /** Marca/desmarca um nó da árvore: vale para todas as folhas abaixo dele. */
    private toggleNode(field: FieldModel, group: NestedGroup, node: TreeNode): void {
        const single = this.formattingSettings.slicerCard.singleSelect.value;
        let state = this.ensureState(field);
        if (single && state.invert) {
            state = emptyState();
        }
        const allChecked = node.leafKeys.every(k => isChecked(state, k));
        if (allChecked && !state.invert && this.forced(field)) {
            // Forçar seleção: clicar no nó marcado não deixa o filtro vazio.
            return;
        }
        if (state.invert) {
            node.leafKeys.forEach(k => allChecked ? state.excluded.set(k, null) : state.excluded.delete(k));
        } else if (allChecked) {
            node.leafKeys.forEach(k => state.selected.delete(k));
        } else {
            if (single) {
                state.selected.clear();
            }
            node.leafKeys.forEach(k => state.selected.set(k, null));
        }
        this.states.set(field.key, single ? state : this.normalize(field, state));
        if (this.forced(field)) {
            this.reconcileForced(field);
        }
        this.applyFilters();
    }

    /**
     * Casos que equivalem a outro estado: todos desmarcados → sem filtro; todos marcados um a um →
     * "Selecionar tudo" (modo "tudo exceto" sem exceções, para os próximos cliques gerarem "NotIn").
     */
    private normalize(field: FieldModel, state: FieldState): FieldState {
        if (state.rangeFrom !== "" || state.rangeTo !== "" || field.values.length === 0) {
            return state;
        }
        if (state.invert) {
            return field.values.every(v => state.excluded.has(v.key)) ? emptyState() : state;
        }
        if (state.selected.size === 0) {
            return emptyState();
        }
        return field.values.every(v => state.selected.has(v.key)) ? allState() : state;
    }

    private searchTerm(field: FieldModel): string {
        return fold((this.searchText.get(field.key) || "").trim());
    }

    private matches(label: string, term: string): boolean {
        return fold(label).includes(term);
    }

    /** Valores da lista (cascata) que batem com a pesquisa. */
    private visibleValues(field: FieldModel): ValueItem[] {
        const values = this.listValues(field);
        const term = this.searchTerm(field);
        if (!term) {
            return values;
        }
        const group = this.nested.get(field.key);
        if (!group) {
            return values.filter(v => this.matches(v.label, term));
        }
        // Na árvore, uma folha aparece se ela ou algum nível acima dela bater com a pesquisa.
        const keys = new Set<string>();
        const walk = (nodes: TreeNode[], ancestorMatch: boolean): void => {
            for (const node of nodes) {
                const hit = ancestorMatch || this.matches(node.item.label, term);
                if (node.children.length) {
                    walk(node.children, hit);
                } else if (hit) {
                    keys.add(node.id);
                }
            }
        };
        walk(group.roots, false);
        return values.filter(v => keys.has(v.key));
    }

    private activeCount(): number {
        let count = 0;
        for (const field of this.fields) {
            const state = this.states.get(field.key);
            // Com "Forçar seleção", o item padrão não conta como filtro ativo.
            if (isActive(state) && !this.atDefault(field, state)) {
                count++;
            }
        }
        return count;
    }

    // --------------------------------------------------------------- button

    private buildButton(): void {
        this.button = el("button", "fp-button");
        this.button.type = "button";
        this.button.setAttribute("aria-haspopup", "dialog");
        this.button.setAttribute("aria-expanded", "false");

        const main = el("span", "fp-button-main");
        main.appendChild(icon("funnel", "fp-button-icon"));
        this.buttonLabel = el("span", "fp-button-label");
        main.appendChild(this.buttonLabel);
        this.badge = el("span", "fp-badge");
        main.appendChild(this.badge);

        const divider = el("span", "fp-divider");
        const chevronWrap = el("span", "fp-button-chevron");
        chevronWrap.appendChild(icon("chevron"));

        this.button.append(main, divider, chevronWrap);
        this.button.addEventListener("click", (e: MouseEvent) => this.setOpen(!this.isOpen, e.detail === 0));
        this.root.appendChild(this.button);
    }

    private refreshButton(): void {
        const s = this.formattingSettings.buttonCard;
        this.buttonLabel.textContent = s.text.value || "Abrir Filtros";
        const count = this.activeCount();
        this.badge.textContent = String(count);
        this.badge.style.display = s.showBadge.value && count > 0 ? "" : "none";
        this.badge.title = count === 1 ? "1 filtro ativo" : count + " filtros ativos";
        this.clearAllButton.disabled = count === 0;
    }

    /** Abre/fecha o pop-up. toHost=false quando o foco já saiu do visual (clique fora). */
    private setOpen(open: boolean, viaKeyboard = false, toHost = true): void {
        if (open && !this.isOpen && this.formattingSettings?.slicerCard.startCollapsed.value) {
            this.collapseAll();
        }
        this.cancelLeaveClose();
        this.isOpen = open;
        this.root.classList.toggle("fp-open", open);
        this.button.setAttribute("aria-expanded", String(open));
        if (open) {
            if (this.formattingSettings?.popupCard.closeOnBlur.value) {
                this.captureFocus();
            }
            if (viaKeyboard) {
                const first = this.popup.querySelector<HTMLElement>("input, button.fp-close");
                first?.focus();
            }
        } else {
            this.releaseFocus(toHost);
        }
    }

    /** Põe o foco dentro do visual, para saber (pelo "blur" da janela) quando clicarem fora. */
    private captureFocus(): void {
        try {
            window.focus();
        } catch {
            // ignora: alguns hosts não deixam focar a janela
        }
        this.root.focus({ preventScroll: true });
    }

    /** Tira o foco do visual; com toHost, devolve ao relatório para Ctrl+C / Ctrl+V continuarem. */
    private releaseFocus(toHost: boolean): void {
        if (this.root.contains(document.activeElement)) {
            (document.activeElement as HTMLElement).blur();
        }
        if (toHost) {
            try {
                window.parent?.focus();
            } catch {
                // ignora: sem acesso à janela do relatório
            }
        }
    }

    /** Recolhe todos os blocos de filtro (usado ao abrir o pop-up). */
    private collapseAll(): void {
        for (const field of this.fields) {
            this.collapsed.set(field.key, true);
        }
        this.popupBody.querySelectorAll<HTMLElement>("section.fp-field")
            .forEach(section => section.classList.add("fp-collapsed"));
    }

    // ---------------------------------------------------------------- popup

    private buildPopup(): void {
        this.backdrop = el("div", "fp-backdrop");
        this.backdrop.addEventListener("click", () => this.setOpen(false));

        this.popup = el("div", "fp-popup");
        this.popup.setAttribute("role", "dialog");

        const header = el("div", "fp-popup-header");
        header.appendChild(icon("funnel", "fp-header-icon"));
        this.popupTitle = el("span", "fp-popup-title");
        header.appendChild(this.popupTitle);
        const close = el("button", "fp-close");
        close.type = "button";
        close.title = "Fechar";
        close.setAttribute("aria-label", "Fechar filtros");
        close.appendChild(icon("close"));
        close.addEventListener("click", () => this.setOpen(false));
        header.appendChild(close);

        this.popupBody = el("div", "fp-popup-body");

        const footer = el("div", "fp-popup-footer");
        const actions = el("div", "fp-actions");
        this.clearAllButton = el("button", "fp-action fp-action-secondary");
        this.clearAllButton.type = "button";
        this.clearAllButton.append(icon("eraser"), el("span", undefined, "Limpar todos os filtros"));
        this.clearAllButton.addEventListener("click", () => this.clearAll());

        const closeButton = el("button", "fp-action fp-action-primary");
        closeButton.type = "button";
        closeButton.append(icon("check"), el("span", undefined, "Fechar"));
        closeButton.addEventListener("click", () => this.setOpen(false));
        actions.append(this.clearAllButton, closeButton);
        footer.appendChild(actions);

        this.popup.append(header, this.popupBody, footer);
        this.root.append(this.backdrop, this.popup);
    }

    private renderBody(): void {
        const scrollTop = this.popupBody.scrollTop;
        this.popupBody.replaceChildren();

        if (this.fields.length === 0) {
            const empty = el("div", "fp-empty");
            empty.append(
                el("strong", undefined, "Nenhum campo adicionado"),
                el("span", undefined, "Arraste colunas para \"Filtro aninhado 1–4\" (as colunas de um mesmo espaço viram uma árvore) ou para \"Filtros sem aninhamento\". "
                    + "Com muitos filtros, use o modo catálogo (veja o README do visual).")
            );
            this.popupBody.appendChild(empty);
            return;
        }

        if (this.catalogInvalid.length) {
            const warning = el("div", "fp-warning");
            warning.append(
                el("strong", undefined, "Catálogo: coluna em formato inválido"),
                el("span", undefined, "Use Tabela[Coluna] (ou Tabela[Ano] | Tabela[Mês] para filtro aninhado). Verifique: "
                    + this.catalogInvalid.slice(0, 3).join("; "))
            );
            this.popupBody.appendChild(warning);
        }
        if (this.store?.truncated) {
            const warning = el("div", "fp-warning");
            warning.append(
                el("strong", undefined, "Muitas combinações entre as colunas deste visual"),
                el("span", undefined, "Foram lidas " + this.store.rowCount.toLocaleString("pt-BR")
                    + " combinações e alguma lista pode estar incompleta. Divida os filtros em mais de um visual "
                    + "(principalmente campos com muitos valores, como nomes ou datas) ou aumente o limite em Formatar → Filtros.")
            );
            this.popupBody.appendChild(warning);
        }
        for (const field of this.fields) {
            this.popupBody.appendChild(this.renderField(field));
        }
        this.popupBody.scrollTop = scrollTop;
    }

    private renderField(field: FieldModel): HTMLElement {
        const section = el("section", "fp-field");
        section.dataset.field = field.key;
        if (this.collapsed.get(field.key)) {
            section.classList.add("fp-collapsed");
        }

        const header = el("div", "fp-field-header");
        const toggle = el("button", "fp-field-toggle");
        toggle.type = "button";
        const group = this.nested.get(field.key);
        const title = field.displayName;
        toggle.append(el("span", "fp-field-name", title), el("span", "fp-field-count"));
        toggle.appendChild(icon("chevron", "fp-field-chevron"));
        toggle.addEventListener("click", () => {
            const value = !this.collapsed.get(field.key);
            this.collapsed.set(field.key, value);
            section.classList.toggle("fp-collapsed", value);
        });

        const clear = el("button", "fp-field-clear");
        clear.type = "button";
        clear.title = "Limpar este filtro";
        clear.setAttribute("aria-label", "Limpar filtro de " + title);
        clear.appendChild(icon("eraser"));
        clear.addEventListener("click", () => this.clearField(field));

        header.append(toggle, clear);
        section.appendChild(header);

        const content = el("div", "fp-field-content");
        if (this.useRange(field)) {
            content.appendChild(this.renderRange(field));
        } else {
            const size = group ? group.nodes.size : field.values.length;
            if (this.formattingSettings.slicerCard.showSearch.value && size > 6) {
                content.appendChild(this.renderSearch(field, section));
            }
            const list = el("div", "fp-list" + (group ? " fp-tree" : ""));
            list.setAttribute("role", group ? "tree" : "listbox");
            content.appendChild(list);
            this.renderValues(field, list);
        }
        section.appendChild(content);
        this.refreshFieldHeader(field, section);
        return section;
    }

    private renderSearch(field: FieldModel, section: HTMLElement): HTMLElement {
        const wrap = el("label", "fp-search");
        wrap.appendChild(icon("search"));
        const input = el("input");
        input.type = "search";
        input.placeholder = "Pesquisar";
        input.value = this.searchText.get(field.key) || "";
        input.addEventListener("input", () => {
            this.searchText.set(field.key, input.value);
            const list = section.querySelector<HTMLElement>(".fp-list");
            if (list) {
                this.renderValues(field, list);
            }
        });
        wrap.appendChild(input);
        return wrap;
    }

    private renderValues(field: FieldModel, list: HTMLElement): void {
        const group = this.nested.get(field.key);
        if (group) {
            this.renderTree(field, group, list);
        } else {
            this.renderList(field, list);
        }
    }

    /** Lista em árvore (campos aninhados), com expandir/recolher e marcação parcial. */
    private renderTree(field: FieldModel, group: NestedGroup, list: HTMLElement): void {
        const scrollTop = list.scrollTop;
        list.replaceChildren();
        const single = this.formattingSettings.slicerCard.singleSelect.value;
        const term = this.searchTerm(field);
        const isShown = this.treeShown(field);
        const limit = this.limitOf(field);

        if (!single && this.visibleValues(field).length > 1) {
            const all = this.renderItem("Selecionar tudo", false, true);
            all.classList.add("fp-item-all");
            all.addEventListener("click", () => this.toggleAllVisible(field));
            list.appendChild(all);
        }

        const subtreeHit = new Map<string, boolean>();
        const hasHit = (node: TreeNode): boolean => {
            let hit = subtreeHit.get(node.id);
            if (hit === undefined) {
                hit = this.matches(node.item.label, term) || node.children.some(c => (!isShown || isShown(c)) && hasHit(c));
                subtreeHit.set(node.id, hit);
            }
            return hit;
        };

        let rendered = 0;
        let more = false;
        const walk = (nodes: TreeNode[], ancestorMatch: boolean): void => {
            for (const node of nodes) {
                if (isShown && !isShown(node)) {
                    continue;
                }
                const selfMatch = ancestorMatch || !term || this.matches(node.item.label, term);
                if (!selfMatch && !hasHit(node)) {
                    continue;
                }
                if (rendered >= limit) {
                    more = true;
                    return;
                }
                const expandKey = field.key + "#" + node.id;
                // Na pesquisa, abre automaticamente os níveis que têm resultados por dentro.
                const open = node.children.length > 0 && (this.expanded.has(expandKey) || !selfMatch);
                list.appendChild(this.renderTreeRow(field, group, node, open, expandKey, list));
                rendered++;
                if (open) {
                    walk(node.children, selfMatch && !!term);
                    if (more) {
                        return;
                    }
                }
            }
        };
        walk(group.roots, false);

        if (rendered === 0 && (term || this.hiddenCount(field) === 0)) {
            list.appendChild(el("div", "fp-list-note", "Nenhum valor encontrado"));
        } else if (more) {
            list.appendChild(this.renderMore(field, list));
        }
        this.updateHiddenNote(field, list);
        this.refreshTree(field, group, list);
        this.refreshSelectAll(field, list);
        list.scrollTop = scrollTop;
    }

    private renderTreeRow(field: FieldModel, group: NestedGroup, node: TreeNode, open: boolean, expandKey: string, list: HTMLElement): HTMLElement {
        const row = el("div", "fp-tree-row");
        row.style.setProperty("--fp-depth", String(node.level));
        row.setAttribute("role", "treeitem");

        if (node.children.length) {
            row.setAttribute("aria-expanded", String(open));
            const caret = el("button", "fp-caret" + (open ? " fp-caret-open" : ""));
            caret.type = "button";
            caret.title = open ? "Recolher" : "Expandir";
            caret.setAttribute("aria-label", (open ? "Recolher " : "Expandir ") + node.item.label);
            caret.appendChild(icon("chevron"));
            caret.addEventListener("click", () => {
                if (open) {
                    this.expanded.delete(expandKey);
                } else {
                    this.expanded.add(expandKey);
                }
                this.renderTree(field, group, list);
            });
            row.appendChild(caret);
        } else {
            row.appendChild(el("span", "fp-caret-spacer"));
        }

        const single = this.formattingSettings.slicerCard.singleSelect.value;
        const item = this.renderItem(node.item.label, false, !single || node.children.length > 0);
        item.dataset.node = node.id;
        const shown = this.forced(field) ? undefined : this.shown.get(field.key);
        if (node.children.length) {
            // Com a cascata, conta só as folhas que estão na lista.
            const state = this.states.get(field.key);
            const count = shown ? node.leafKeys.filter(k => shown.has(k) || isMarked(state, k)).length : node.leafKeys.length;
            item.appendChild(el("span", "fp-item-count", String(count)));
        } else if (!this.isAvailable(field, node.id)) {
            this.markUnavailable(item, node.item.label);
        }
        item.addEventListener("click", () => this.toggleNode(field, group, node));
        row.appendChild(item);
        return row;
    }

    /** Atualiza marcado/parcial dos nós da árvore conforme as folhas selecionadas. */
    private refreshTree(field: FieldModel, group: NestedGroup, root: HTMLElement): void {
        const state = this.states.get(field.key) || emptyState();
        root.querySelectorAll<HTMLElement>(".fp-item[data-node]").forEach(item => {
            const node = group.nodes.get(item.dataset.node || "");
            if (!node) {
                return;
            }
            const count = node.leafKeys.filter(k => isChecked(state, k)).length;
            const full = count > 0 && count === node.leafKeys.length;
            item.classList.toggle("fp-selected", full);
            item.classList.toggle("fp-partial", count > 0 && !full);
            item.setAttribute("aria-selected", String(full));
        });
    }

    private renderList(field: FieldModel, list: HTMLElement): void {
        const scrollTop = list.scrollTop;
        list.replaceChildren();
        const state = this.states.get(field.key) || emptyState();
        const single = this.formattingSettings.slicerCard.singleSelect.value;
        const visible = this.visibleValues(field);
        const limit = this.limitOf(field);

        if (!single && visible.length > 1) {
            const all = this.renderItem("Selecionar tudo", false, true);
            all.classList.add("fp-item-all");
            all.addEventListener("click", () => this.toggleAllVisible(field));
            list.appendChild(all);
        }

        for (const item of visible.slice(0, limit)) {
            const row = this.renderItem(item.label, isChecked(state, item.key), !single);
            row.dataset.key = item.key;
            if (!this.isAvailable(field, item.key)) {
                this.markUnavailable(row, item.label);
            }
            row.addEventListener("click", () => this.toggleValue(field, item));
            list.appendChild(row);
        }

        if (visible.length === 0 && (this.searchTerm(field) || this.hiddenCount(field) === 0)) {
            list.appendChild(el("div", "fp-list-note", "Nenhum valor encontrado"));
        } else if (visible.length > limit) {
            list.appendChild(this.renderMore(field, list, visible.length - limit));
        }
        this.updateHiddenNote(field, list);
        this.refreshSelectAll(field, list);
        list.scrollTop = scrollTop;
    }

    private limitOf(field: FieldModel): number {
        return this.renderLimit.get(field.key) || MAX_RENDERED_ITEMS;
    }

    /** Botão no fim de uma lista longa: desenha os próximos itens. */
    private renderMore(field: FieldModel, list: HTMLElement, remaining?: number): HTMLElement {
        const more = el("button", "fp-more", remaining
            ? "Mostrar mais (" + remaining.toLocaleString("pt-BR") + (remaining === 1 ? " restante)" : " restantes)")
            : "Mostrar mais");
        more.type = "button";
        more.addEventListener("click", () => {
            this.renderLimit.set(field.key, this.limitOf(field) + MAX_RENDERED_ITEMS);
            this.renderValues(field, list);
        });
        return more;
    }

    /** Aviso logo abaixo da lista (fora da rolagem) quando a cascata esconde valores. */
    private updateHiddenNote(field: FieldModel, list: HTMLElement): void {
        const hidden = this.hiddenCount(field);
        let note = list.nextElementSibling as HTMLElement | null;
        if (!note?.classList.contains("fp-hidden-note")) {
            note = null;
        }
        if (hidden === 0) {
            note?.remove();
            return;
        }
        if (!note) {
            note = el("div", "fp-list-note fp-hidden-note");
            list.after(note);
        }
        note.textContent = hidden.toLocaleString("pt-BR")
            + (hidden === 1 ? " valor oculto pelos outros filtros" : " valores ocultos pelos outros filtros");
    }

    /** Item marcado que não existe com os outros filtros: continua na lista, apagado, para poder desmarcar. */
    private markUnavailable(row: HTMLElement, label: string): void {
        row.classList.add("fp-item-unavailable");
        row.title = label + " — sem dados com os outros filtros";
    }

    /** Redesenha só as listas indicadas (preserva rolagem e pesquisa). */
    private rerenderLists(keys: Set<string>): void {
        if (keys.size === 0) {
            return;
        }
        for (const field of this.fields) {
            if (!keys.has(field.key)) {
                continue;
            }
            const list = this.popupBody.querySelector<HTMLElement>(`section[data-field="${CSS.escape(field.key)}"] .fp-list`);
            if (list) {
                this.renderValues(field, list);
            }
        }
    }

    private renderItem(label: string, selected: boolean, checkbox: boolean): HTMLButtonElement {
        const row = el("button", "fp-item" + (checkbox ? "" : " fp-item-radio"));
        row.type = "button";
        row.setAttribute("role", "option");
        row.setAttribute("aria-selected", String(selected));
        row.classList.toggle("fp-selected", selected);
        const box = el("span", "fp-check");
        const symbol = String(this.formattingSettings.checkboxCard.symbol.value?.value || "check");
        if (symbol !== "none") {
            box.appendChild(icon(symbol === "x" ? "close" : symbol as "check" | "dot" | "square"));
        }
        row.append(box, el("span", "fp-item-label", label));
        row.title = label;
        return row;
    }

    private renderRange(field: FieldModel): HTMLElement {
        const state = this.states.get(field.key) || emptyState();
        const wrap = el("div", "fp-range");
        const type = field.kind === "date" ? "date" : "number";

        const values = field.values.filter(v => v.key !== "blank");
        const first = values[0]?.raw;
        const last = values[values.length - 1]?.raw;
        const hint = (raw: PrimitiveValue): string => raw === undefined ? "" : formatValue(raw, field.kind);

        const make = (labelText: string, value: string, placeholder: string, onChange: (v: string) => void): HTMLElement => {
            const label = el("label", "fp-range-input");
            label.appendChild(el("span", undefined, labelText));
            const input = el("input");
            input.type = type;
            input.value = value;
            input.placeholder = placeholder;
            input.addEventListener("change", () => {
                onChange(input.value);
                this.applyFilters();
            });
            label.appendChild(input);
            return label;
        };

        wrap.append(
            make("De", state.rangeFrom, hint(first), v => { this.ensureState(field).rangeFrom = v; }),
            make("Até", state.rangeTo, hint(last), v => { this.ensureState(field).rangeTo = v; })
        );
        return wrap;
    }

    private ensureState(field: FieldModel): FieldState {
        let state = this.states.get(field.key);
        if (!state) {
            state = emptyState();
            this.states.set(field.key, state);
        }
        return state;
    }

    /** Atualiza marcações sem redesenhar tudo (preserva rolagem e pesquisa). */
    private refreshSelection(): void {
        for (const field of this.fields) {
            const section = this.popupBody.querySelector<HTMLElement>(`section[data-field="${CSS.escape(field.key)}"]`);
            if (!section) {
                continue;
            }
            const state = this.states.get(field.key) || emptyState();
            section.querySelectorAll<HTMLElement>(".fp-item[data-key]").forEach(row => {
                const selected = isChecked(state, row.dataset.key || "");
                row.classList.toggle("fp-selected", selected);
                row.setAttribute("aria-selected", String(selected));
            });
            section.querySelectorAll<HTMLInputElement>(".fp-range-input input").forEach((input, i) => {
                const value = i === 0 ? state.rangeFrom : state.rangeTo;
                if (document.activeElement !== input && input.value !== value) {
                    input.value = value;
                }
            });
            const group = this.nested.get(field.key);
            if (group) {
                this.refreshTree(field, group, section);
            }
            const list = section.querySelector<HTMLElement>(".fp-list");
            if (list) {
                this.refreshSelectAll(field, list);
            }
            this.refreshFieldHeader(field, section);
        }
    }

    private refreshSelectAll(field: FieldModel, list: HTMLElement): void {
        const all = list.querySelector<HTMLElement>(".fp-item-all");
        if (!all) {
            return;
        }
        const state = this.states.get(field.key) || emptyState();
        const visible = this.visibleValues(field);
        const allSelected = visible.length > 0 && visible.every(v => isChecked(state, v.key));
        const some = !allSelected && visible.some(v => isChecked(state, v.key));
        all.classList.toggle("fp-selected", allSelected);
        all.classList.toggle("fp-partial", some);
    }

    private refreshFieldHeader(field: FieldModel, section: HTMLElement): void {
        const state = this.states.get(field.key);
        const active = isActive(state);
        // No item padrão de "Forçar seleção" não há o que limpar (o botão de borracha some).
        section.classList.toggle("fp-active", active && !this.atDefault(field, state));
        const count = section.querySelector<HTMLElement>(".fp-field-count");
        if (count) {
            if (!active || !state) {
                count.textContent = "Todos";
            } else if (this.useRange(field)) {
                count.textContent = "Intervalo";
            } else if (state.invert) {
                count.textContent = this.exceptSummary(field, state);
            } else if (this.nested.has(field.key)) {
                const labels = this.treeSummary(this.nested.get(field.key).roots, state);
                count.textContent = labels.length === 1 ? labels[0] : labels.length + " selecionados";
            } else {
                const n = state.selected.size;
                count.textContent = n === 1
                    ? this.labelOf(field, state.selected.keys().next().value, state.selected.values().next().value)
                    : n + " selecionados";
            }
        }
    }

    /** Resumo do modo "tudo exceto": "Todos exceto X" ou "Todos exceto N". */
    private exceptSummary(field: FieldModel, state: FieldState): string {
        const group = this.nested.get(field.key);
        let labels: string[];
        if (group) {
            const excluded = { has: (k: string): boolean => state.excluded.has(k) };
            labels = this.treeSummary(group.roots, state, excluded);
        } else {
            labels = Array.from(state.excluded.entries()).map(([key, raw]) => this.labelOf(field, key, raw));
        }
        return labels.length === 1 ? "Todos exceto " + labels[0] : "Todos exceto " + labels.length;
    }

    /** Resume a seleção pelos nós mais altos que estão totalmente marcados. */
    private treeSummary(nodes: TreeNode[], state: FieldState, marked: { has(key: string): boolean } = state.selected): string[] {
        const labels: string[] = [];
        for (const node of nodes) {
            const count = node.leafKeys.filter(k => marked.has(k)).length;
            if (count === 0) {
                continue;
            }
            if (count === node.leafKeys.length) {
                labels.push(node.item.label);
            } else {
                labels.push(...this.treeSummary(node.children, state, marked));
            }
        }
        return labels;
    }

    private labelOf(field: FieldModel, key: string, raw: PrimitiveValue): string {
        return field.values.find(v => v.key === key)?.label ?? formatValue(raw, field.kind);
    }

    // --------------------------------------------------------------- styles

    private px(size: number): string {
        return Math.max(6, size || 0) + "px";
    }

    private applyStyles(): void {
        const b = this.formattingSettings.buttonCard;
        const p = this.formattingSettings.popupCard;
        const style = this.root.style;
        style.setProperty("--fp-button-bg", b.fill.value.value);
        style.setProperty("--fp-button-fg", b.fontColor.value.value);
        style.setProperty("--fp-font-size", Math.max(8, b.fontSize.value) + "px");
        style.setProperty("--fp-font-family", b.fontFamily.value);
        style.setProperty("--fp-radius", Math.max(0, b.radius.value) + "px");
        style.setProperty("--fp-button-height", Math.max(24, b.height.value) + "px");
        style.setProperty("--fp-popup-bg", p.fill.value.value);
        style.setProperty("--fp-panel-bg", p.panelFill.value.value);
        style.setProperty("--fp-popup-fg", p.fontColor.value.value);
        style.setProperty("--fp-title-size", this.px(p.titleFontSize.value));
        style.setProperty("--fp-field-size", this.px(p.fieldFontSize.value));
        style.setProperty("--fp-value-size", this.px(p.valueFontSize.value));

        const f = this.formattingSettings.slicerCard;
        const border = (width: number): string => Math.max(0, width || 0) + "px";
        style.setProperty("--fp-button-bw", border(b.borderWidth.value));
        style.setProperty("--fp-button-bc", b.borderColor.value.value);
        style.setProperty("--fp-popup-bw", border(p.borderWidth.value));
        style.setProperty("--fp-popup-bc", p.borderColor.value.value);
        style.setProperty("--fp-field-bw", border(f.borderWidth.value));
        style.setProperty("--fp-field-bc", f.borderColor.value.value);

        const a = this.formattingSettings.actionsCard;
        const align = String(a.align.value?.value || "right");
        style.setProperty("--fp-action-align", align === "left" ? "flex-start" : align === "center" ? "center" : "flex-end");
        style.setProperty("--fp-action-size", this.px(a.fontSize.value));
        style.setProperty("--fp-action-font", a.fontFamily.value);
        style.setProperty("--fp-action-width", a.width.value > 0 ? a.width.value + "px" : "auto");
        style.setProperty("--fp-clear-bg", a.clearFill.value.value);
        style.setProperty("--fp-clear-fg", a.clearFontColor.value.value);
        style.setProperty("--fp-close-bg", a.closeFill.value.value);
        style.setProperty("--fp-close-fg", a.closeFontColor.value.value);

        const cb = this.formattingSettings.checkboxCard;
        const shape = String(cb.shape.value?.value || "rounded");
        style.setProperty("--fp-cb-size", Math.min(40, Math.max(8, cb.size.value || 18)) + "px");
        style.setProperty("--fp-cb-bw", border(cb.borderWidth.value));
        style.setProperty("--fp-cb-radius", shape === "circle" ? "50%" : shape === "square" ? "0px" : "4px");
        style.setProperty("--fp-cb-bg", cb.fill.value.value);
        style.setProperty("--fp-cb-bc", cb.borderColor.value.value);
        style.setProperty("--fp-cb-sel-bg", cb.selectedFill.value.value);
        style.setProperty("--fp-cb-sel-bc", cb.selectedBorderColor.value.value);
        style.setProperty("--fp-cb-symbol", cb.symbolColor.value.value);

        this.root.classList.toggle("fp-no-icon", !b.showIcon.value);
        this.root.classList.toggle("fp-overlay", p.overlay.value);
        this.popupTitle.textContent = p.title.value || "Filtros";
        this.popup.setAttribute("aria-label", this.popupTitle.textContent);
    }
}
