// SPDX-License-Identifier: AGPL-3.0-only
/**
 * tabSetForm.ts
 *
 * "Add a tab set": paste the text, see the tabs it will add, press Add
 * (1.12.1, ADR-050). Drawn the same way in Settings and over Gmail
 * (modals/tabSetModal.ts). Nothing is added until Add is pressed, and only
 * the tabs listed under it.
 *
 * Every node is made with createElement and every string set with
 * textContent: the pasted text is user data, and so is every name in it.
 */

import { Tab } from '../utils/storage';
import { tabColorClass } from '../utils/colors';
import { EXAMPLE_TAB_SET, parseTabSet, tabsToAdd } from './tabSet';

export interface TabSetFormOptions {
    /** The bar as it is now, read whenever the preview is worked out. */
    currentTabs: () => readonly Tab[];
    /** Save the tabs. A rejection is shown in the form, and the text is kept. */
    onAdd: (tabs: Tab[]) => Promise<void>;
    onCancel: () => void;
}

export interface TabSetFormHandle {
    element: HTMLElement;
    /** The textarea, to focus once the form is on screen. */
    input: HTMLTextAreaElement;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

/** What kind of tab, in a word, for the preview. */
function kindOf(tab: Tab): string {
    if (tab.type === 'label') return 'label';
    return tab.value.startsWith('#search/') ? 'search' : 'view';
}

export function createTabSetForm(opts: TabSetFormOptions): TabSetFormHandle {
    const root = el('div', 'glt-tabset');

    const input = el('textarea', 'glt-tabset-input');
    input.rows = 6;
    input.spellcheck = false;
    input.setAttribute('aria-label', 'Tab set');
    input.placeholder = EXAMPLE_TAB_SET;
    root.appendChild(input);

    const preview = el('ul', 'glt-tabset-preview');
    preview.setAttribute('aria-label', 'Tabs this adds');
    const note = el('p', 'glt-tabset-note');
    note.setAttribute('role', 'status');
    const problems = el('ul', 'glt-tabset-problems');
    root.append(preview, note, problems);

    const error = el('p', 'glt-tabset-error');
    error.setAttribute('role', 'alert');
    error.hidden = true;

    const foot = el('div', 'glt-tabset-foot');
    const cancel = el('button', 'glt-tabset-cancel', 'Cancel');
    cancel.type = 'button';
    cancel.addEventListener('click', () => opts.onCancel());
    const add = el('button', 'glt-tabset-add primary-btn btn-primary', 'Add tabs');
    add.type = 'button';
    add.disabled = true;
    foot.append(cancel, add);
    root.append(error, foot);

    let pending: Tab[] = [];
    let busy = false;

    const update = (): void => {
        const parsed = parseTabSet(input.value);
        pending = tabsToAdd(parsed.tabs, opts.currentTabs());
        const already = parsed.tabs.length - pending.length;

        preview.replaceChildren(
            ...pending.map((tab) => {
                const li = el('li', 'glt-tabset-tab');
                const dot = el('span', 'glt-tabset-dot');
                dot.setAttribute('aria-hidden', 'true');
                if (tab.color) dot.classList.add(tabColorClass(tab.color));
                li.append(dot, el('span', 'glt-tabset-title', tab.title), el('span', 'glt-tabset-kind', kindOf(tab)));
                return li;
            })
        );
        note.textContent =
            already > 0 ? (already === 1 ? '1 is already on your bar.' : `${already} are already on your bar.`) : '';
        problems.replaceChildren(...parsed.problems.map((p) => el('li', '', p)));
        if (busy) return;
        add.disabled = pending.length === 0;
        add.textContent =
            pending.length === 0 ? 'Add tabs' : pending.length === 1 ? 'Add 1 tab' : `Add ${pending.length} tabs`;
    };
    input.addEventListener('input', () => {
        error.hidden = true;
        update();
    });

    add.addEventListener('click', () => {
        if (busy || add.disabled) return;
        busy = true;
        add.disabled = true;
        error.hidden = true;
        const tabs = pending;
        opts.onAdd(tabs)
            .catch((e: unknown) => {
                error.textContent =
                    e instanceof Error && e.message
                        ? `Nothing was added: ${e.message}`
                        : 'Nothing was added. Please try again.';
                error.hidden = false;
            })
            .finally(() => {
                busy = false;
                update();
            });
    });

    update();
    return { element: root, input };
}
