// SPDX-License-Identifier: AGPL-3.0-only
/**
 * tabManager.ts
 *
 * Surface-agnostic behavior for managing the user's tab list, shared by both the
 * in-Gmail settings modal and the standalone options page. Centralizing the
 * add-tab input parsing, list rendering, reorder/remove wiring, and drag-and-drop
 * attachment here keeps the two surfaces from drifting apart.
 *
 * Markup, copy, and feedback remain the responsibility of each surface; only the
 * behavior lives here.
 */

import { Tab, removeTab, updateTab, updateTabOrder } from '../utils/storage';
import { renderTabListItems, TabListCallbacks, TabListOptions } from '../utils/tabListRenderer';
import { openColorPopover } from './colorPicker';
import { createModalDragHandlers, ModalDragHandlers } from './dragdrop';
import { decodeGmailHashSegment, hashTabTarget } from '../utils/gmailHash';

// ---------------------------------------------------------------------------
// Add-tab input parsing (pure)
// ---------------------------------------------------------------------------

/**
 * True when the raw input is an address or a hash route rather than a label.
 * Only by its shape: a label may contain "http" (`http-errors`, `GitHub/http`),
 * and the earlier substring test turned such a label into a broken hash tab
 * (found by the 1.10.0 audit).
 */
export function isUrlLikeInput(raw: string): boolean {
    const value = raw.trim();
    return value.startsWith('#') || /^https?:\/\//i.test(value) || /^(www\.)?mail\.google\.com\//i.test(value);
}

/**
 * Why an add-tab input cannot become a tab, or null when it can. An address
 * from outside Gmail, or one with no view after the `#`, names nothing a tab
 * could open.
 */
export function tabInputError(raw: string): string | null {
    const value = raw.trim();
    if (!isUrlLikeInput(value) || value.startsWith('#')) return null;
    if (!/mail\.google\.com\//i.test(value)) {
        return 'That address is not a Gmail page. Paste the address of a Gmail view, or type a label name.';
    }
    return null;
}

/** Derive a human title from a Gmail search/label hash, or '' when none applies. */
export function deriveTitleFromUrl(raw: string): string {
    // An advanced search link names its search only once converted (ADR-035).
    const hash = raw.includes('#') ? hashTabTarget('#' + raw.split('#')[1]) : raw;
    if (hash !== raw) return deriveTitleFromUrl(hash);
    if (raw.includes('#search/')) {
        return decodeGmailHashSegment(raw.split('#search/')[1] || '');
    }
    if (raw.includes('#label/')) {
        return decodeGmailHashSegment(raw.split('#label/')[1] || '');
    }
    return '';
}

export interface ParsedTabInput {
    type: 'label' | 'hash';
    value: string;
}

/**
 * Parse a raw add-tab input into a normalized { type, value }.
 * URL/hash inputs become 'hash' tabs (keeping only the hash portion); anything
 * else becomes a 'label' tab, tolerating a leading "label:" operator.
 */
export function parseTabInput(raw: string): ParsedTabInput {
    const value = raw.trim();
    if (isUrlLikeInput(value)) {
        // A Gmail address with no view after it opens the inbox.
        const finalValue = value.includes('#') ? '#' + value.split('#')[1] : '#inbox';
        return { type: 'hash', value: hashTabTarget(finalValue) };
    }
    const finalValue = value.toLowerCase().startsWith('label:') ? value.substring(6).trim() : value;
    return { type: 'label', value: finalValue };
}

// ---------------------------------------------------------------------------
// Tab list rendering + reorder/remove + drag wiring
// ---------------------------------------------------------------------------

export interface ManagedTabListDeps {
    listEl: HTMLElement;
    tabs: Tab[];
    getAccountId: () => string | null;
    /** Refresh all affected UI after a mutation (remove/reorder). */
    reRender: () => void | Promise<void>;
    /** Re-render the Gmail tab bar (no-op on the options page). */
    renderTabBar: () => void;
    /**
     * Render a per-row color picker trigger. Only the options page opts in; the
     * in-Gmail overlay exposes color editing through the Edit Tab modal instead,
     * so it leaves this off to avoid a redundant surface (and the popover's
     * window-scroll positioning, which is only correct outside Gmail's overlay).
     */
    enableColorPicker?: boolean;
    listOptions?: TabListOptions;
    /**
     * Report a failed remove or reorder.
     *
     * The row actions are async but the renderer's callback contract is not,
     * so nothing in the DOM was ever going to await them. Before v1.5.0 a
     * rejected storage write left the row on screen with no explanation,
     * which reads as "the button is broken". Callers pass whatever surface
     * they have: in Gmail, the orphaned-context notice; on the options page,
     * a console error.
     */
    onError?: (error: unknown) => void;
    /**
     * Say a remove, move or color change reached storage, with the words to
     * say. Only the options page passes it (ADR-056): there the change shows
     * only in Gmail. In Gmail the bar redraws in view, which says it already.
     */
    onSaved?: (message: string) => void;
}

/** Attach drag-and-drop listeners to each draggable <li> in the list. */
function wireTabListDragListeners(listEl: HTMLElement, handlers: ModalDragHandlers): void {
    listEl.querySelectorAll<HTMLElement>('li[draggable]').forEach((li) => {
        li.addEventListener('dragstart', handlers.handleModalDragStart as EventListener);
        li.addEventListener('dragover', handlers.handleModalDragOver as unknown as EventListener);
        li.addEventListener('dragenter', handlers.handleModalDragEnter as EventListener);
        li.addEventListener('dragleave', handlers.handleModalDragLeave as EventListener);
        li.addEventListener('drop', handlers.handleModalDrop as unknown as EventListener);
        li.addEventListener('dragend', handlers.handleModalDragEnd as EventListener);
    });
}

/**
 * Render the managed tab list into `listEl`: draw items, wire remove/move
 * actions (persisting via storage), and attach drag-and-drop. After any mutation
 * it invokes `reRender` so the caller can refresh dependent UI (and re-run this
 * function with fresh tabs).
 */
export function renderManagedTabList(deps: ManagedTabListDeps): void {
    const { listEl, tabs, getAccountId, reRender, renderTabBar, enableColorPicker, listOptions } = deps;

    const onError = deps.onError ?? ((error: unknown) => console.error('Tab list action failed', error));
    const onSaved = deps.onSaved ?? (() => {});

    /**
     * Run an async row action from a callback the renderer types as `void`.
     *
     * The rejection has nowhere to go once the click handler has returned, so
     * it is caught here rather than escaping as an unhandled rejection that
     * the user never sees.
     */
    const run = (work: () => Promise<void>): void => {
        work().catch(onError);
    };

    /**
     * Rebuilding the list destroys the button that had focus, and focus fell
     * to the page (1.10.0 audit). Put it back on the same control for the
     * moved tab, or on the row now at that place after a removal.
     */
    const refocus = (tabId: string | null, index: number, selector: string): void => {
        const rows = Array.from(listEl.querySelectorAll<HTMLElement>('li'));
        const row = (tabId && rows.find((li) => li.dataset.tabId === tabId)) || rows[Math.min(index, rows.length - 1)];
        const target = row?.querySelector<HTMLElement>(selector) ?? row?.querySelector<HTMLElement>('button');
        target?.focus();
    };

    const callbacks: TabListCallbacks = {
        onRemove: (tabId) =>
            run(async () => {
                const account = getAccountId();
                if (!account) return;
                const index = tabs.findIndex((t) => t.id === tabId);
                await removeTab(account, tabId);
                onSaved('Tab removed');
                await reRender();
                refocus(null, index, '.remove-btn');
            }),
        onMoveUp: (index) =>
            run(async () => {
                const account = getAccountId();
                if (!account || index <= 0) return;
                const reordered = [...tabs];
                [reordered[index - 1], reordered[index]] = [reordered[index], reordered[index - 1]];
                await updateTabOrder(account, reordered);
                onSaved('Order saved');
                await reRender();
                refocus(tabs[index].id, index - 1, '.up-btn');
            }),
        onMoveDown: (index) =>
            run(async () => {
                const account = getAccountId();
                if (!account || index >= tabs.length - 1) return;
                const reordered = [...tabs];
                [reordered[index + 1], reordered[index]] = [reordered[index], reordered[index + 1]];
                await updateTabOrder(account, reordered);
                onSaved('Order saved');
                await reRender();
                refocus(tabs[index].id, index + 1, '.down-btn');
            }),
    };

    if (enableColorPicker) {
        callbacks.onColorTrigger = (tab, anchor) => {
            openColorPopover(anchor, tab.color, (color) =>
                // Through run(), so a failed write is said rather than lost
                // as an unhandled rejection.
                run(async () => {
                    const account = getAccountId();
                    // The colour it already has: nothing to store, nothing to say.
                    if (!account || color === tab.color) return;
                    await updateTab(account, tab.id, { color });
                    onSaved('Color saved');
                    await reRender();
                })
            );
        };
    }

    renderTabListItems(listEl, tabs, callbacks, listOptions);

    const dragHandlers = createModalDragHandlers(
        listEl as HTMLUListElement,
        () => run(async () => reRender()),
        renderTabBar,
        onError,
        () => onSaved('Order saved')
    );
    wireTabListDragListeners(listEl, dragHandlers);
}
