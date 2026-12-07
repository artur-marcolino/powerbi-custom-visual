"use strict";

// Controles do cabeçalho dos visuais do Cockpit: botões segmentados (ex.: Mensal | Acumulado)
// e lista suspensa (ex.: métrica). Só DOM, sem innerHTML. Estilos em common/style/controls.less.

import { el } from "./dom";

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
