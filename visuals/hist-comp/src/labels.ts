"use strict";

// Posição dos rótulos de dados sem sobreposição: o rótulo da coluna (acima ou dentro) e o da comparação
// fogem do traço, da linha tracejada, do topo da coluna clara atrás e dos outros rótulos.
// Coordenadas do SVG: y cresce para baixo. Sem DOM: testado com Jest.

/** Retângulo ocupado (rótulo, coluna, marca da comparação). */
export interface Box {
    x0: number;
    x1: number;
    y0: number;
    y1: number;
}

/** Onde fica o rótulo dentro da coluna: na ponta (topo, ou embaixo nas negativas), no meio ou na base. */
export type InsidePlace = "end" | "center" | "base";

export const LABEL_GAP = 3;

const overlapX = (a: Box, b: Box): boolean => a.x0 < b.x1 && a.x1 > b.x0;
const touches = (a: Box, b: Box, gap: number): boolean => overlapX(a, b) && a.y0 < b.y1 + gap && a.y1 > b.y0 - gap;

/** Caixa de altura `h` com a base em `bottom`, subindo até não encostar em nenhum obstáculo. */
export function stackAbove(x0: number, x1: number, bottom: number, h: number, blockers: Box[], gap = LABEL_GAP): Box {
    let b = bottom;
    for (let i = 0; i <= blockers.length; i++) {
        const box = { x0, x1, y0: b - h, y1: b };
        const hit = blockers.find(o => touches(box, o, gap));
        if (!hit) {
            return box;
        }
        b = hit.y0 - gap;
    }
    return { x0, x1, y0: b - h, y1: b };
}

/** Caixa de altura `h` com o topo em `top`, descendo até não encostar em nenhum obstáculo. */
export function stackBelow(x0: number, x1: number, top: number, h: number, blockers: Box[], gap = LABEL_GAP): Box {
    let t = top;
    for (let i = 0; i <= blockers.length; i++) {
        const box = { x0, x1, y0: t, y1: t + h };
        const hit = blockers.find(o => touches(box, o, gap));
        if (!hit) {
            return box;
        }
        t = hit.y1 + gap;
    }
    return { x0, x1, y0: t, y1: t + h };
}

/**
 * Topo do rótulo dentro da coluna (`top`..`bottom`, já sem a folga das bordas) na posição pedida.
 * Se uma marca da comparação passa por ali, o rótulo encosta nela (logo abaixo ou logo acima),
 * no lugar livre mais perto do pedido. `up` = coluna positiva. `null` quando não cabe.
 */
export function insideSpot(
    x0: number, x1: number, top: number, bottom: number, h: number, place: InsidePlace, up: boolean, blockers: Box[], gap = LABEL_GAP
): number | null {
    if (bottom - top < h) {
        return null;
    }
    const endTop = up ? top : bottom - h;
    const baseTop = up ? bottom - h : top;
    const want = place === "end" ? endTop : place === "base" ? baseTop : (top + bottom - h) / 2;
    const free = (t: number): boolean => t >= top - 0.01 && t + h <= bottom + 0.01 &&
        !blockers.some(o => touches({ x0, x1, y0: t, y1: t + h }, o, gap));
    if (free(want)) {
        return want;
    }
    let best: number | null = null;
    for (const o of blockers) {
        for (const t of [o.y1 + gap, o.y0 - gap - h]) {
            if (free(t) && (best === null || Math.abs(t - want) < Math.abs(best - want))) {
                best = t;
            }
        }
    }
    return best;
}

/**
 * Faixa vertical de uma linha (pontos por posição, `null` = sem valor) entre x0 e x1, ao redor do ponto
 * `pos`: o ponto e os trechos até os vizinhos, mais `pad` (espessura, marcador). `null` sem ponto.
 */
export function polylineBand(
    points: Array<{ x: number; y: number } | null>, pos: number, x0: number, x1: number, pad: number
): { y0: number; y1: number } | null {
    const p = points[pos];
    if (!p) {
        return null;
    }
    const ys: number[] = [];
    if (p.x >= x0 && p.x <= x1) {
        ys.push(p.y);
    }
    for (const q of [points[pos - 1], points[pos + 1]]) {
        if (!q || q.x === p.x) {
            continue;
        }
        const lo = Math.max(Math.min(p.x, q.x), x0);
        const hi = Math.min(Math.max(p.x, q.x), x1);
        if (lo > hi) {
            continue;
        }
        for (const x of [lo, hi]) {
            ys.push(p.y + ((q.y - p.y) * (x - p.x)) / (q.x - p.x));
        }
    }
    if (!ys.length) {
        return null;
    }
    return { y0: Math.min(...ys) - pad, y1: Math.max(...ys) + pad };
}

/** Ordem e espaçamento das colunas de um período. */
export interface BarLayout {
    /** Estilo "Coluna ao lado" com comparações: cada comparação ganha a própria coluna. */
    side: boolean;
    /** Quantas colunas o período tem, lado a lado. */
    bars: number;
    /** Coluna de cada grupo de medidas (`slot`). */
    slotBar: number[];
    /** Coluna de cada comparação (-1 = sem coluna própria). */
    cmpBar: number[];
    /** Soma dos vãos de cada coluna até ela (a coluna `b` começa em `b * largura + offset[b]`). */
    offset: number[];
    /** Soma de todos os vãos do período. */
    gaps: number;
}

/** Vão entre colunas que se comparam (2px) e entre um par e o seguinte. */
export const BAR_GAP = 2;
export const PAIR_GAP = 6;

/**
 * Colunas de um período. Sem "Coluna ao lado", só as das medidas (`slots`), com 2px entre elas.
 * Com ela, cada comparação fica à esquerda da coluna que compara (`target`); as que comparam o total
 * (`target` < 0, numa pilha ou com Legenda) ficam à esquerda de todas. Cada comparação fica a 2px da sua
 * coluna; entre um par e o seguinte (ou entre a comparação do total e o grupo) o vão é maior.
 */
export function barLayout(slots: number, targets: number[], side: boolean): BarLayout {
    const n = Math.max(1, slots);
    const on = side && targets.length > 0;
    // Com uma coluna só, comparar o total é comparar essa coluna.
    const norm = targets.map(t => (t >= 0 && t < n ? t : n === 1 ? 0 : -1));
    const slotBar: number[] = [];
    const cmpBar = targets.map(() => -1);
    // Grupo de cada coluna: o par (comparação + coluna) ou, para as colunas sem comparação própria, um grupo só.
    const group: number[] = [];
    const push = (g: number): number => {
        group.push(g);
        return group.length - 1;
    };
    if (on) {
        norm.forEach((t, k) => {
            if (t < 0) {
                cmpBar[k] = push(-1);
            }
        });
    }
    for (let s = 0; s < n; s++) {
        const paired = on && norm.includes(s);
        if (paired) {
            norm.forEach((t, k) => {
                if (t === s) {
                    cmpBar[k] = push(s);
                }
            });
        }
        slotBar[s] = push(paired ? s : -2);
    }
    const offset: number[] = [];
    let acc = 0;
    group.forEach((g, b) => {
        if (b > 0) {
            acc += g === group[b - 1] ? BAR_GAP : PAIR_GAP;
        }
        offset.push(acc);
    });
    return { side: on, bars: group.length, slotBar, cmpBar, offset, gaps: acc };
}

/** Texto de um marco: a linha vertical fica em `x` e o texto tem `width` px (0 = marco sem texto). */
export interface MarkLabel {
    x: number;
    width: number;
}

export interface MarkPlace {
    /** Linha do texto, de cima para baixo (-1 = sem texto). */
    row: number;
    /** start: texto à direita da linha do marco; end: à esquerda (perto da borda direita). */
    anchor: "start" | "end";
    x0: number;
    x1: number;
}

/**
 * Onde vai o texto de cada marco no alto do gráfico. O texto fica ao lado da linha vertical, que desce do alto
 * da sua linha de texto até o eixo; desce uma linha quando encostaria num texto da mesma linha, quando uma linha
 * de marco de cima passaria por ele ou quando a própria linha cortaria um texto de baixo. Sem linha livre, fica
 * na que tem menos choques e o texto anterior dessa linha é encurtado para terminar antes da linha deste marco
 * (largura 0 = sem espaço para o texto).
 */
export function placeMarkLabels(items: MarkLabel[], width: number, maxRows: number, gap = 4): MarkPlace[] {
    const out: MarkPlace[] = items.map(m => ({ row: -1, anchor: "start", x0: m.x, x1: m.x }));
    const placed: Array<{ x: number; place: MarkPlace }> = [];
    const order = items.map((_, i) => i).sort((a, b) => items[a].x - items[b].x);
    for (const i of order) {
        const { x, width: w } = items[i];
        if (!(w > 0)) {
            continue;
        }
        const anchor: "start" | "end" = x + gap + w <= width || x - gap - w < 0 ? "start" : "end";
        const x0 = anchor === "start" ? x + gap : x - gap - w;
        const x1 = x0 + w;
        const sameRow = (p: MarkPlace, r: number): boolean => p.row === r && p.x0 < x1 + 8 && x0 < p.x1 + 8;
        const clashes = (r: number): number => placed.filter(({ x: px, place: p }) =>
            sameRow(p, r)
            || (p.row <= r && px >= x0 - 2 && px <= x1 + 2)
            || (p.row >= r && x >= p.x0 - 2 && x <= p.x1 + 2)
        ).length;
        let row = 0;
        let best = Infinity;
        for (let r = 0; r < Math.max(1, maxRows); r++) {
            const c = clashes(r);
            if (c < best) {
                best = c;
                row = r;
            }
            if (c === 0) {
                break;
            }
        }
        if (best > 0) {
            // Sem linha livre: o texto da esquerda nessa linha termina antes da linha deste marco.
            const limit = (anchor === "start" ? x : x0) - 8;
            for (const { place: p } of placed) {
                if (p.anchor === "start" && sameRow(p, row) && p.x0 < limit + 8) {
                    p.x1 = Math.max(p.x0, Math.min(p.x1, limit));
                }
            }
        }
        out[i] = { row, anchor, x0, x1 };
        placed.push({ x, place: out[i] });
    }
    return out;
}
