"use strict";

// Controles do cabeçalho dos visuais do Cockpit: botões segmentados (ex.: Mensal | Acumulado)
// e lista suspensa (ex.: métrica), de uma ou de várias escolhas. Só DOM, sem innerHTML. Estilos em common/style/controls.less.

import { el, svgEl } from "./dom";

export interface ControlOption {
    value: string;
    label: string;
}

export interface ControlStyle {
    fontFamily: string;
    fontSize: number;
    /** Fundo do grupo e texto dos botões não escolhidos. */
    background: string;
    text: string;
    /** Botão escolhido. */
    activeBackground: string;
    activeText: string;
}

/**
 * Botões segmentados (um só escolhido). Setas do teclado trocam a escolha, como num grupo de rádio.
 */
export function segmented(
    options: ControlOption[], active: string, label: string, style: ControlStyle, onChange: (value: string) => void
): HTMLElement {
    const group = el("div", "cv-seg");
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-label", label);
    group.style.background = style.background;
    group.style.fontFamily = style.fontFamily;
    group.style.fontSize = style.fontSize + "px";
    const buttons: HTMLButtonElement[] = [];
    const choose = (index: number, focus: boolean): void => {
        const option = options[index];
        if (!option) {
            return;
        }
        if (focus) {
            buttons[index].focus();
        }
        if (option.value !== active) {
            onChange(option.value);
        }
    };
    options.forEach((option, index) => {
        const on = option.value === active;
        const button = el("button", "cv-seg-btn" + (on ? " cv-on" : ""), option.label);
        button.type = "button";
        button.setAttribute("role", "radio");
        button.setAttribute("aria-checked", String(on));
        button.tabIndex = on ? 0 : -1;
        button.title = option.label;
        button.style.color = on ? style.activeText : style.text;
        button.style.background = on ? style.activeBackground : "transparent";
        button.addEventListener("click", e => {
            e.stopPropagation();
            choose(index, false);
        });
        button.addEventListener("keydown", (e: KeyboardEvent) => {
            if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                e.preventDefault();
                choose(Math.min(options.length - 1, index + 1), true);
            } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                e.preventDefault();
                choose(Math.max(0, index - 1), true);
            }
        });
        buttons.push(button);
        group.appendChild(button);
    });
    return group;
}

/** Lista suspensa nativa (muitas opções). */
export function dropdown(
    options: ControlOption[], active: string, label: string, style: ControlStyle, onChange: (value: string) => void
): HTMLElement {
    const wrap = el("label", "cv-select");
    wrap.style.fontFamily = style.fontFamily;
    wrap.style.fontSize = style.fontSize + "px";
    wrap.style.color = style.text;
    if (label) {
        wrap.appendChild(el("span", "cv-select-label", label));
    }
    const select = el("select", "cv-select-input");
    select.setAttribute("aria-label", label);
    select.style.background = style.background;
    select.style.color = style.text;
    select.style.fontFamily = style.fontFamily;
    select.style.fontSize = style.fontSize + "px";
    for (const option of options) {
        const node = el("option", undefined, option.label);
        node.value = option.value;
        node.selected = option.value === active;
        select.appendChild(node);
    }
    select.addEventListener("change", () => onChange(select.value));
    select.addEventListener("click", e => e.stopPropagation());
    wrap.appendChild(select);
    return wrap;
}

/** Segmentado com até `maxButtons` opções; acima disso, lista suspensa. */
export function chooser(
    options: ControlOption[], active: string, label: string, style: ControlStyle, onChange: (value: string) => void, maxButtons = 4
): HTMLElement {
    return options.length <= maxButtons
        ? segmented(options, active, label, style, onChange)
        : dropdown(options, active, label, style, onChange);
}

// ------------------------------------------------------------------ várias escolhas

/** Estado que sobrevive ao redesenho do visual (a lista continua aberta depois de marcar um item). */
export interface MultiState {
    open: boolean;
}

/** Caixa de marcar desenhada na cor do texto: cheia, com o visto na cor do fundo, quando marcada. */
function checkBox(on: boolean, tick: string): SVGSVGElement {
    const svg = svgEl("svg", { class: "cv-check", width: 14, height: 14, viewBox: "0 0 14 14", "aria-hidden": "true" });
    svg.appendChild(svgEl("rect", {
        x: 1, y: 1, width: 12, height: 12, rx: 3.5,
        fill: on ? "currentColor" : "none", stroke: "currentColor", "stroke-width": on ? 0 : 1.4, opacity: on ? 1 : 0.55
    }));
    if (on) {
        svg.appendChild(svgEl("path", {
            d: "M3.8 7.2l2.2 2.2 4.3-4.7", fill: "none", stroke: tick, "stroke-width": 1.8,
            "stroke-linecap": "round", "stroke-linejoin": "round"
        }));
    }
    return svg;
}

/**
 * Marca ou desmarca `value`. Sempre fica pelo menos uma escolhida (desmarcar a última não faz nada: devolve null).
 * A ordem segue a das opções.
 */
export function toggleChoice(options: ControlOption[], active: string[], value: string): string[] | null {
    const on = active.indexOf(value) >= 0;
    if (on && active.length <= 1) {
        return null;
    }
    const next = on ? active.filter(v => v !== value) : active.concat(value);
    return options.map(o => o.value).filter(v => next.indexOf(v) >= 0);
}

/** Resumo das escolhidas para o botão da lista: "Todas", um nome, dois nomes ou "Nome +2". */
export function choiceSummary(options: ControlOption[], active: string[], allLabel: string): string {
    const chosen = options.filter(o => active.indexOf(o.value) >= 0);
    if (chosen.length === options.length && options.length > 1) {
        return allLabel;
    }
    if (chosen.length <= 2) {
        return chosen.map(o => o.label).join(", ");
    }
    return `${chosen[0].label} +${chosen.length - 1}`;
}

/**
 * Botões que ligam e desligam (várias escolhidas). Cada um mostra uma caixa de marcar, para não parecer escolha única.
 * Setas movem o foco; Espaço ou Enter marca e desmarca.
 */
export function toggleButtons(
    options: ControlOption[], active: string[], label: string, style: ControlStyle, onChange: (values: string[]) => void
): HTMLElement {
    const group = el("div", "cv-seg cv-multi");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", label);
    group.style.background = style.background;
    group.style.fontFamily = style.fontFamily;
    group.style.fontSize = style.fontSize + "px";
    const buttons: HTMLButtonElement[] = [];
    options.forEach((option, index) => {
        const on = active.indexOf(option.value) >= 0;
        const button = el("button", "cv-seg-btn" + (on ? " cv-on" : ""));
        button.type = "button";
        button.setAttribute("aria-pressed", String(on));
        button.dataset.focusKey = "multi:" + option.value;
        button.title = option.label;
        button.style.color = on ? style.activeText : style.text;
        button.style.background = on ? style.activeBackground : "transparent";
        button.appendChild(checkBox(on, style.activeBackground));
        button.appendChild(el("span", "cv-seg-text", option.label));
        button.addEventListener("click", e => {
            e.stopPropagation();
            const next = toggleChoice(options, active, option.value);
            if (next) {
                onChange(next);
            }
        });
        button.addEventListener("keydown", (e: KeyboardEvent) => {
            const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
            if (step) {
                e.preventDefault();
                buttons[Math.max(0, Math.min(buttons.length - 1, index + step))].focus();
            }
        });
        buttons.push(button);
        group.appendChild(button);
    });
    return group;
}

/**
 * Lista suspensa com caixas de marcar (várias escolhidas), com "Todas" no alto. Marcar um item redesenha o visual;
 * `state` mantém a lista aberta. Fecha com Esc, Tab, clicando no botão ou fora dela.
 */
export function checkDropdown(
    options: ControlOption[], active: string[], label: string, style: ControlStyle, onChange: (values: string[]) => void,
    state: MultiState, allLabel: string
): HTMLElement {
    const wrap = el("div", "cv-pick");
    wrap.style.fontFamily = style.fontFamily;
    wrap.style.fontSize = style.fontSize + "px";
    wrap.style.color = style.text;
    if (label) {
        wrap.appendChild(el("span", "cv-select-label", label));
    }
    const box = el("div", "cv-pick-box");
    wrap.appendChild(box);
    const button = el("button", "cv-pick-btn");
    button.type = "button";
    button.dataset.focusKey = "pick:button";
    button.setAttribute("aria-haspopup", "listbox");
    button.setAttribute("aria-expanded", String(state.open));
    if (label) {
        button.setAttribute("aria-label", label + ": " + choiceSummary(options, active, allLabel));
    }
    button.style.background = style.background;
    button.style.color = style.text;
    button.appendChild(el("span", "cv-pick-value", choiceSummary(options, active, allLabel)));
    const caret = svgEl("svg", { class: "cv-pick-caret", width: 10, height: 10, viewBox: "0 0 10 10", "aria-hidden": "true" });
    caret.appendChild(svgEl("path", { d: "M2 3.5l3 3 3-3", fill: "none", stroke: "currentColor", "stroke-width": 1.5, "stroke-linecap": "round" }));
    button.appendChild(caret);
    box.appendChild(button);

    const menu = el("div", "cv-pick-menu");
    menu.setAttribute("role", "listbox");
    menu.setAttribute("aria-multiselectable", "true");
    menu.setAttribute("aria-label", label);
    menu.style.background = style.activeBackground;
    menu.style.color = style.activeText;
    menu.hidden = !state.open;
    box.appendChild(menu);

    const all = options.length > 1 && active.length === options.length;
    const items: HTMLElement[] = [];
    const addItem = (key: string, text: string, on: boolean, choose: () => void): void => {
        const item = el("div", "cv-pick-item" + (on ? " cv-on" : ""));
        item.setAttribute("role", "option");
        item.setAttribute("aria-selected", String(on));
        item.tabIndex = -1;
        item.dataset.focusKey = "pick:" + key;
        item.appendChild(checkBox(on, style.activeBackground));
        item.appendChild(el("span", "cv-pick-text", text));
        item.title = text;
        item.addEventListener("click", e => {
            e.stopPropagation();
            choose();
        });
        items.push(item);
        menu.appendChild(item);
    };
    if (options.length > 2) {
        // Todas: marca todas; com todas marcadas, volta só para a primeira.
        addItem("*", allLabel, all, () => onChange(all ? [options[0].value] : options.map(o => o.value)));
    }
    for (const option of options) {
        addItem(option.value, option.label, active.indexOf(option.value) >= 0, () => {
            const next = toggleChoice(options, active, option.value);
            if (next) {
                onChange(next);
            }
        });
    }

    // Fora da lista: fecha. O ouvinte sai sozinho quando a lista fecha ou o visual é redesenhado.
    function outside(e: Event): void {
        if (!wrap.isConnected || !state.open) {
            document.removeEventListener("pointerdown", outside, true);
            return;
        }
        if (!wrap.contains(e.target as Node)) {
            document.removeEventListener("pointerdown", outside, true);
            setOpen(false, false);
        }
    }
    function setOpen(open: boolean, focusButton: boolean): void {
        state.open = open;
        menu.hidden = !open;
        button.setAttribute("aria-expanded", String(open));
        document.removeEventListener("pointerdown", outside, true);
        if (open) {
            document.addEventListener("pointerdown", outside, true);
        } else if (focusButton) {
            button.focus();
        }
    }
    if (state.open) {
        document.addEventListener("pointerdown", outside, true);
    }

    button.addEventListener("click", e => {
        e.stopPropagation();
        setOpen(!state.open, false);
    });
    button.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true, false);
            items[0]?.focus();
        } else if (e.key === "Escape" && state.open) {
            e.preventDefault();
            setOpen(false, true);
        }
    });
    menu.addEventListener("keydown", (e: KeyboardEvent) => {
        const at = items.indexOf(document.activeElement as HTMLElement);
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const next = at < 0 ? 0 : Math.max(0, Math.min(items.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)));
            items[next].focus();
        } else if (e.key === "Home" || e.key === "End") {
            e.preventDefault();
            items[e.key === "Home" ? 0 : items.length - 1].focus();
        } else if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            if (at >= 0) {
                items[at].click();
            }
        } else if (e.key === "Escape") {
            e.preventDefault();
            setOpen(false, true);
        } else if (e.key === "Tab") {
            setOpen(false, false);
        }
    });
    return wrap;
}

/** Várias escolhidas: botões até `maxButtons` opções; acima disso, lista com caixas de marcar. */
export function multiChooser(
    options: ControlOption[], active: string[], label: string, style: ControlStyle, onChange: (values: string[]) => void,
    state: MultiState, allLabel: string, maxButtons = 4
): HTMLElement {
    return options.length <= maxButtons
        ? toggleButtons(options, active, label, style, onChange)
        : checkDropdown(options, active, label, style, onChange, state, allLabel);
}
