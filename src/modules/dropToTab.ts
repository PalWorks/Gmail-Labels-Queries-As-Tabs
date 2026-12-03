// SPDX-License-Identifier: AGPL-3.0-only
/**
 * dropToTab.ts
 *
 * Drop conversations on a label tab, and they get that label, exactly as if
 * they had been dropped on the label in Gmail's own sidebar (ADR-037).
 *
 * Gmail's row drag is not HTML5 drag and drop: rows are `draggable="false"`
 * and Gmail runs the drag from mouse events, taking the `mouseup` itself
 * (measured 2026-12-03). So this watches the mouse in the capture phase,
 * never cancels anything, and lets Gmail finish its own drop on nothing
 * before acting.
 *
 * The label is applied through Gmail's own menus, the only route there is
 * without an API or a new host (AGENTS.md constraint 1): tick the dragged
 * conversation, open "Move to" (from the inbox itself, which is what a
 * sidebar drop does there) or "Labels" (anywhere else, inbox categories
 * included), and choose the label. Gmail then
 * shows its own confirmation and its own Undo.
 *
 * It fails closed. If the dragged conversation is not selected while others
 * are, if a button or the label cannot be found, or if two menu items carry
 * the same name, nothing is changed, the selection is put back, and the
 * reason is recorded in the integration health row (constraint 18).
 */

import { LABELS_BUTTON_SELECTORS, MOVE_TO_BUTTON_SELECTORS } from '../utils/selectors';
import { decodeGmailHashSegment } from '../utils/gmailHash';
import { recordIntegrationHealth } from './health';

/** How far the pointer must travel with the button down before it is a drag. */
const DRAG_THRESHOLD_PX = 6;
/** How long Gmail takes to finish its own drop before the label is applied. */
const AFTER_GMAIL_DROP_MS = 300;
/** Class on a tab while a Gmail drag is over it and it can take the drop. */
export const DROP_TARGET_CLASS = 'drop-target';

/** Gmail's system views: a label tab with one of these names is not a user label. */
const SYSTEM_LABELS = new Set([
    'inbox',
    'sent',
    'starred',
    'drafts',
    'spam',
    'trash',
    'important',
    'snoozed',
    'chats',
    'scheduled',
    'all',
]);

const ROW_SELECTOR = '[role="main"] tr[role="row"]';

type Mode = 'move' | 'label';

let pressedRow: HTMLElement | null = null;
/** The selection as the user left it, read at mousedown: Gmail ticks the dragged row itself during a drag. */
let pressedSelection: { rowChecked: boolean; others: number } | null = null;
let pressX = 0;
let pressY = 0;
let dragging = false;
let busy = false;
let litTab: HTMLElement | null = null;

/** The user label a tab stands for, or null for a search, a system view or anything else. */
export function labelForTab(tab: HTMLElement): string | null {
    const type = tab.dataset.type;
    const value = tab.dataset.value ?? '';
    let label: string | null = null;
    if (type === 'label') label = value.trim();
    else if (type === 'hash' && value.startsWith('#label/')) {
        // A pinned label view. Gmail escapes the "/" inside a nested label's
        // name, so a literal "/" starts a thread id or page, not the label.
        label = decodeGmailHashSegment(value.slice('#label/'.length).split('/')[0] ?? '');
    }
    if (!label || SYSTEM_LABELS.has(label.toLowerCase()) || label.toUpperCase().startsWith('CATEGORY_')) return null;
    return label;
}

/** True while Gmail is carrying conversations: it shows its own cursor image on the page. */
function gmailIsDragging(): boolean {
    return /url\(/.test(getComputedStyle(document.body).cursor ?? '');
}

/**
 * The droppable tab under the pointer, if any. By geometry, not hit-testing:
 * Gmail's drag proxy sits under the pointer, so `elementFromPoint` answers
 * with the proxy at the moment of the drop (measured 2026-12-03).
 */
function droppableTabAt(x: number, y: number): HTMLElement | null {
    for (const tab of Array.from(document.querySelectorAll<HTMLElement>('.gmail-tabs-bar .gmail-tab'))) {
        const r = tab.getBoundingClientRect();
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return labelForTab(tab) ? tab : null;
    }
    return null;
}

function light(tab: HTMLElement | null): void {
    if (litTab === tab) return;
    litTab?.classList.remove(DROP_TARGET_CLASS);
    tab?.classList.add(DROP_TARGET_CLASS);
    litTab = tab;
}

function reset(): void {
    pressedRow = null;
    pressedSelection = null;
    dragging = false;
    light(null);
}

/** The press Gmail answers: its handlers react to mousedown and mouseup, not click alone. */
function press(el: Element): void {
    const r = el.getBoundingClientRect();
    const init: MouseEventInit = {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: r.left + r.width / 2,
        clientY: r.top + r.height / 2,
    };
    for (const type of ['mouseover', 'mousedown', 'mouseup', 'click']) el.dispatchEvent(new MouseEvent(type, init));
}

function visible(el: Element | null | undefined): el is HTMLElement {
    return !!el && el.getBoundingClientRect().height > 0;
}

/** First visible match, and whether it came from the fallback selector. */
function findButton(selectors: string[]): { el: HTMLElement; fallback: boolean } | null {
    for (let i = 0; i < selectors.length; i++) {
        const el = Array.from(document.querySelectorAll(selectors[i])).find(visible);
        if (el) return { el, fallback: i > 0 };
    }
    return null;
}

/** Resolves once `test` holds, or with false after `ms`. */
function until(test: () => boolean, ms: number): Promise<boolean> {
    return new Promise((resolve) => {
        const started = Date.now();
        const tick = (): void => {
            if (test()) resolve(true);
            else if (Date.now() - started >= ms) resolve(false);
            else setTimeout(tick, 50);
        };
        tick();
    });
}

function isChecked(box: Element | null): boolean {
    return box?.getAttribute('aria-checked') === 'true';
}

function openMenu(): HTMLElement | null {
    return Array.from(document.querySelectorAll<HTMLElement>('[role="menu"]')).find(visible) ?? null;
}

function closeMenu(): void {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
}

/** Apply `label` to the conversation in `row` through Gmail's own menu. */
export async function applyLabelThroughGmail(
    row: HTMLElement,
    label: string,
    mode: Mode,
    selection: { rowChecked: boolean; others: number }
): Promise<boolean> {
    const box = row.querySelector('[role="checkbox"]');
    if (!box) {
        recordIntegrationHealth('dropToTab', 'unavailable', 'no-anchor');
        return false;
    }
    const wasChecked = selection.rowChecked;
    // Gmail drags the selection only when the dragged row is part of it. A
    // drag of an unselected row while others are selected is ambiguous here,
    // so nothing is done rather than labelling the wrong conversations.
    if (!wasChecked && selection.others > 0) return false;

    const restore = (): void => {
        if (!wasChecked && isChecked(box)) press(box);
    };

    if (!isChecked(box)) {
        press(box);
        if (!(await until(() => isChecked(box), 1500))) {
            recordIntegrationHealth('dropToTab', 'unavailable', 'no-anchor');
            return false;
        }
    }

    const button = findButton(mode === 'move' ? MOVE_TO_BUTTON_SELECTORS : LABELS_BUTTON_SELECTORS);
    if (!button) {
        restore();
        recordIntegrationHealth('dropToTab', 'unavailable', 'no-menu');
        return false;
    }
    press(button.el);
    if (!(await until(() => !!openMenu(), 2000))) {
        restore();
        recordIntegrationHealth('dropToTab', 'unavailable', 'no-menu');
        return false;
    }

    const role = mode === 'move' ? 'menuitem' : 'menuitemcheckbox';
    const items = Array.from(openMenu()!.querySelectorAll<HTMLElement>(`[role="${role}"]`)).filter(
        (item) => item.getAttribute('title') === label
    );
    if (items.length !== 1) {
        // Missing, or two labels Gmail shows under the same name: never guess.
        closeMenu();
        restore();
        recordIntegrationHealth('dropToTab', 'unavailable', 'no-model');
        return false;
    }
    const item = items[0];
    if (mode === 'label' && isChecked(item)) {
        // Already carries the label: nothing to change.
        closeMenu();
    } else {
        press(item);
    }
    await until(() => !openMenu(), 1500);
    if (mode === 'label') restore();
    recordIntegrationHealth(
        'dropToTab',
        button.fallback ? 'degraded' : 'active',
        button.fallback ? 'fallback-button' : undefined
    );
    return true;
}

/**
 * "Move to" from the inbox itself, which is what a drop on Gmail's own sidebar
 * does there; "Labels" everywhere else. Including the inbox's category tabs
 * (Updates, Promotions and the rest): there Gmail's "Move to" takes the
 * conversation out of the category rather than out of the inbox, so it turned
 * up in Primary (measured 2026-12-03), which nobody dropping it on a tab
 * means. Adding the label is the predictable result. Decided by the owner on
 * 2026-12-03.
 */
export function modeForView(hash: string): Mode {
    return /^#inbox(\/|$)/.test(hash) ? 'move' : 'label';
}

function onMouseDown(e: MouseEvent): void {
    reset();
    if (e.button !== 0 || busy) return;
    const target = e.target as Element | null;
    // The checkbox is a click, never a drag. Everything else on a row, label
    // chips included, can start Gmail's drag, and whether it did is read from
    // Gmail itself in onMouseMove.
    if (!target || target.closest('[role="checkbox"], input')) return;
    const row = target.closest<HTMLElement>(ROW_SELECTOR);
    if (!row) return;
    pressedRow = row;
    pressedSelection = {
        rowChecked: isChecked(row.querySelector('[role="checkbox"]')),
        others: Array.from(document.querySelectorAll(ROW_SELECTOR)).filter(
            (r) => r !== row && isChecked(r.querySelector('[role="checkbox"]'))
        ).length,
    };
    pressX = e.clientX;
    pressY = e.clientY;
}

function onMouseMove(e: MouseEvent): void {
    if (!pressedRow) return;
    if ((e.buttons & 1) === 0) {
        reset();
        return;
    }
    // A drag is Gmail's drag: Gmail swaps the page cursor for its own grabbing
    // hand while it carries conversations (measured 2026-12-03), whatever the
    // language. Movement alone, from a press Gmail did not turn into a drag,
    // must never label anything.
    if (!dragging && Math.hypot(e.clientX - pressX, e.clientY - pressY) >= DRAG_THRESHOLD_PX && gmailIsDragging()) {
        dragging = true;
    }
    if (dragging) light(droppableTabAt(e.clientX, e.clientY));
}

function onMouseUp(e: MouseEvent): void {
    const row = pressedRow;
    const selection = pressedSelection;
    const wasDragging = dragging;
    reset();
    if (!row || !selection || !wasDragging) return;
    const tab = droppableTabAt(e.clientX, e.clientY);
    const label = tab ? labelForTab(tab) : null;
    if (!label) return;
    const mode = modeForView(window.location.hash);
    busy = true;
    // After Gmail has finished its own drop, which lands on nothing here and
    // puts its selection back as it was; acting sooner raced it.
    setTimeout(() => {
        applyLabelThroughGmail(row, label, mode, selection)
            .catch((err: unknown) => console.error('Gmail Tabs: drop on a tab failed', err))
            .finally(() => {
                busy = false;
            });
    }, AFTER_GMAIL_DROP_MS);
}

/** Start listening; returns the teardown. */
export function installDropToTab(): () => void {
    document.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('mousemove', onMouseMove, true);
    window.addEventListener('mouseup', onMouseUp, true);
    return () => {
        document.removeEventListener('mousedown', onMouseDown, true);
        window.removeEventListener('mousemove', onMouseMove, true);
        window.removeEventListener('mouseup', onMouseUp, true);
        reset();
    };
}
