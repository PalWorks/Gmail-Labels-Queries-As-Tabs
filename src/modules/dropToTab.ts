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

import { LABELS_BUTTON_SELECTORS, MOVE_TO_BUTTON_SELECTORS, TOOLBAR_SELECTORS } from '../utils/selectors';
import { decodeGmailHashSegment } from '../utils/gmailHash';
import { openGmailMenus } from '../utils/gmailMenus';
import { recordIntegrationHealth } from './health';
import { recordSuccess } from './ratingNudge';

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

/** What the drop is about, read at mousedown, before Gmail's drag touches anything. */
export interface DropSubject {
    row: HTMLElement;
    /** The conversation, by Gmail's own id, so a re-rendered list cannot swap it for another. */
    thread: string;
    /** The view it was dragged from. */
    hash: string;
    /** The selection as the user left it: Gmail ticks the dragged row itself during a drag. */
    rowChecked: boolean;
    others: number;
}

let pressed: DropSubject | null = null;
let pressX = 0;
let pressY = 0;
let dragging = false;
let busy = false;
/** One drop made while another was still being applied, run when that one finishes. */
let queued: { subject: DropSubject; label: string; mode: Mode } | null = null;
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
    pressed = null;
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

/**
 * The one visible match inside Gmail's list toolbar, and whether it came from
 * the fallback selector. Only the toolbar: a conversation open in the reading
 * pane can carry its own "Labels" button, which acts on that conversation and
 * not on the ticked rows. Two visible matches are ambiguous, so neither is used.
 */
function findButton(selectors: string[]): { el: HTMLElement; fallback: boolean } | null {
    const toolbars = TOOLBAR_SELECTORS.flatMap((sel) => Array.from(document.querySelectorAll(sel))).filter(visible);
    for (let i = 0; i < selectors.length; i++) {
        const found = toolbars
            .flatMap((bar) => Array.from(bar.querySelectorAll<HTMLElement>(selectors[i])))
            .filter(visible);
        if (found.length === 1) return { el: found[0], fallback: i > 0 };
        if (found.length > 1) return null;
    }
    return null;
}

/** Gmail's own id for the conversation in a thread row, or the row's id when it has none. */
function threadOf(row: Element): string {
    return row.querySelector('[data-legacy-thread-id]')?.getAttribute('data-legacy-thread-id') ?? row.id;
}

/**
 * The thread row a press landed in. In the split reading pane Gmail spreads
 * one conversation over two or three rows and only the first has an id and
 * the checkbox (see `threadGroup` in senderIcons.ts), so a press on the
 * subject or snippet line is walked back to that first row.
 */
function threadRowFor(target: Element): HTMLElement | null {
    let row = target.closest<HTMLElement>('[role="main"] tr');
    while (
        row &&
        !row.id &&
        row.previousElementSibling instanceof HTMLElement &&
        row.previousElementSibling.tagName === 'TR'
    ) {
        row = row.previousElementSibling;
    }
    return row && row.id && row.matches(ROW_SELECTOR) ? row : null;
}

/** The thread rows on screen, one per conversation. */
function threadRows(): HTMLElement[] {
    return Array.from(document.querySelectorAll<HTMLElement>(ROW_SELECTOR)).filter((r) => !!r.id);
}

/** True while the row is still on the page, still the same conversation, and the view has not changed. */
function stillSame(subject: DropSubject): boolean {
    return subject.row.isConnected && threadOf(subject.row) === subject.thread && window.location.hash === subject.hash;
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

/** The menu Gmail opened. Quick settings, open beside it, is not one (see gmailMenus.ts). */
function openMenu(): HTMLElement | null {
    const open = openGmailMenus();
    return open.length ? open[open.length - 1] : null;
}

function closeMenu(): void {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
}

/** Apply `label` to the dropped conversation through Gmail's own menu. */
export async function applyLabelThroughGmail(subject: DropSubject, label: string, mode: Mode): Promise<boolean> {
    const { row } = subject;
    // Gmail drags the selection only when the dragged row is part of it. A
    // drag of an unselected row while others are selected is ambiguous here,
    // so nothing is done rather than labelling the wrong conversations. That
    // is a refusal, not a Gmail fault, so nothing is recorded.
    if (!subject.rowChecked && subject.others > 0) return false;
    // New mail can redraw the list between the drop and now: act only on the
    // conversation that was dropped, in the view it was dropped from.
    if (!stillSame(subject)) return false;

    const box = row.querySelector('[role="checkbox"]');
    if (!box) {
        recordIntegrationHealth('dropToTab', 'unavailable', 'no-checkbox');
        return false;
    }
    const restore = (): void => {
        if (!subject.rowChecked && box.isConnected && isChecked(box)) press(box);
    };

    if (!isChecked(box)) {
        press(box);
        if (!(await until(() => isChecked(box), 1500))) {
            recordIntegrationHealth('dropToTab', 'unavailable', 'no-checkbox');
            return false;
        }
    }
    if (!stillSame(subject)) {
        restore();
        return false;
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
    const wanted = label.toLowerCase();
    // Gmail label names are case-insensitive, and a tab typed as "work" must
    // reach the label "Work"; two matches are still never guessed between.
    const items = Array.from(openMenu()!.querySelectorAll<HTMLElement>(`[role="${role}"]`)).filter(
        (item) => (item.getAttribute('title') ?? '').toLowerCase() === wanted
    );
    if (items.length !== 1 || !stillSame(subject)) {
        closeMenu();
        restore();
        // The menu works; the label is missing (renamed or deleted since the
        // tab was made) or named twice. That is the user's data, not Gmail
        // drifting, so the integration is not marked as failing.
        if (items.length === 0) recordIntegrationHealth('dropToTab', 'active');
        return false;
    }
    const item = items[0];
    if (mode === 'label' && isChecked(item)) {
        // Already carries the label: nothing to change.
        closeMenu();
    } else {
        press(item);
    }
    const closed = await until(() => !openMenu(), 1500);
    if (!closed) {
        closeMenu();
        restore();
        recordIntegrationHealth('dropToTab', 'unavailable', 'menu-stuck');
        return false;
    }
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
    if (e.button !== 0) return;
    // Not every mousedown comes from the page: labelMenu.ts dispatches one on
    // the document itself, whose target has no `closest`.
    const target = e.target;
    if (!(target instanceof Element)) return;
    // The checkbox is a click, never a drag. Everything else on a row, label
    // chips included, can start Gmail's drag, and whether it did is read from
    // Gmail itself in onMouseMove.
    if (target.closest('[role="checkbox"], input')) return;
    const row = threadRowFor(target);
    if (!row) return;
    pressed = {
        row,
        thread: threadOf(row),
        hash: window.location.hash,
        rowChecked: isChecked(row.querySelector('[role="checkbox"]')),
        others: threadRows().filter((r) => r !== row && isChecked(r.querySelector('[role="checkbox"]'))).length,
    };
    pressX = e.clientX;
    pressY = e.clientY;
}

function onMouseMove(e: MouseEvent): void {
    if (!pressed) return;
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

function run(subject: DropSubject, label: string, mode: Mode): void {
    busy = true;
    applyLabelThroughGmail(subject, label, mode)
        .then((applied) => {
            // A drop that labelled mail is a successful moment (rating ask, 1.11.0).
            if (applied) void recordSuccess();
        })
        .catch((err: unknown) => console.error('Gmail Tabs: drop on a tab failed', err))
        .finally(() => {
            busy = false;
            const next = queued;
            queued = null;
            if (next) run(next.subject, next.label, next.mode);
        });
}

function onMouseUp(e: MouseEvent): void {
    const subject = pressed;
    const wasDragging = dragging;
    reset();
    if (!subject || !wasDragging) return;
    const tab = droppableTabAt(e.clientX, e.clientY);
    const label = tab ? labelForTab(tab) : null;
    if (!label) return;
    const mode = modeForView(subject.hash);
    // After Gmail has finished its own drop, which lands on nothing here and
    // puts its selection back as it was; acting sooner raced it. A drop made
    // while an earlier one is still being applied waits its turn.
    setTimeout(() => {
        if (busy) queued = { subject, label, mode };
        else run(subject, label, mode);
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
