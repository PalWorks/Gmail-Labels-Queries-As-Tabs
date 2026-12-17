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
 * conversation, open "Move to" or "Labels", and choose the label. Gmail then
 * shows its own confirmation and its own Undo. Which menu depends on the view
 * and on the user's "When I drop an email on a tab" setting (1.12.0, see
 * `modeForView`): moving from an inbox category tab is "Labels" and then
 * Gmail's own Archive button.
 *
 * While this runs, Gmail's menu is drawn invisible (the `glt-dropping` class
 * on <html>, see toolbar.css): the user dropped on a tab and should see the
 * result, never a menu flash or, worse, one left open. The result itself is a
 * short notice (dropToast.ts): green when the conversation was labelled or
 * moved, plain when nothing changed and why.
 *
 * A user sent a screenshot of Gmail's "Label as" menu left open after a drop
 * (2026-12-04). Two causes were measured that day. Gmail finishes placing a
 * menu it has just opened a frame or so later, and that late write puts back
 * a menu closed before it: an item pressed within about 50 ms of the menu
 * appearing applied the label, closed the menu, and 50 ms later the menu was
 * on screen again, open and unresponsive. So the menu is given time to
 * settle before an item is pressed, and checked again after it closes,
 * before anything else is touched. And the menu puts focus in its own search
 * box and ignores an Escape dispatched by a script, so a menu closed without
 * choosing anything (the label is already there, or missing) never closed.
 * It does close when its own toolbar button is pressed again, or on a
 * mousedown outside it, so those are how it is closed here.
 *
 * It fails closed. If the dragged conversation is not selected while others
 * are, if a button or the label cannot be found, or if two menu items carry
 * the same name, nothing is changed, the selection is put back, and the
 * reason is recorded in the integration health row (constraint 18).
 */

import {
    ARCHIVE_BUTTON_SELECTORS,
    DRAG_PROXY_SELECTORS,
    INBOX_LINK_SELECTOR,
    LABELS_BUTTON_SELECTORS,
    MOVE_TO_BUTTON_SELECTORS,
    ROW_STAR_SELECTOR,
    STAR_OFF_CLASS,
    TOOLBAR_SELECTORS,
} from '../utils/selectors';
import type { DropAction } from '../utils/storage';
import { dropActionOf } from '../utils/dropAction';
import { decodeGmailHashSegment } from '../utils/gmailHash';
import { openGmailMenus } from '../utils/gmailMenus';
import { recordIntegrationHealth, type HealthReason } from './health';
import { recordSuccess } from './ratingNudge';
import { hideDropToast, showDropToast } from './dropToast';
import { clearLabelMissing, markLabelMissing } from './missingLabels';
import { showDropTip, takeDropTip } from './dropTip';
import { MENU_ITEM_ID } from './labelMenu';
import { pointInStripView, scrollStripDuringDrag, stopStripDragScroll } from './tabStrip';

/** How far the pointer must travel with the button down before it is a drag. */
const DRAG_THRESHOLD_PX = 6;
/** How long Gmail takes to finish its own drop before the label is applied. */
const AFTER_GMAIL_DROP_MS = 300;
/** Class on a tab while a Gmail drag is over it and it can take the drop. */
export const DROP_TARGET_CLASS = 'drop-target';
/** Class on a tab while a Gmail drag is over it and it cannot take one (1.12.0). */
export const DROP_REFUSED_CLASS = 'drop-refused';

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

/**
 * How a drop is applied: Gmail's "Move to"; Gmail's "Labels"; or "Labels"
 * followed by Gmail's Archive button.
 */
export type Mode = 'move' | 'label' | 'label-archive' | 'replace' | 'replace-archive';

/** True for the modes that also take off the labels of the other tabs (1.12.1). */
function isReplace(mode: Mode): boolean {
    return mode === 'replace' || mode === 'replace-archive';
}

/** After two animation frames, this long again before Gmail's menu counts as settled. */
const MENU_SETTLE_MS = 150;
/** The most a settle waits for frames that a hidden or throttled tab may not draw. */
const MENU_SETTLE_CAP_MS = 1000;

/** The most a tick in Gmail's "Labels" menu is waited for (it answered at once, 2026-12-08). */
const TICK_ANSWER_MS = 300;

/** Class on <html> while a drop drives Gmail's menu; toolbar.css hides the menu meanwhile. */
export const DROPPING_CLASS = 'glt-dropping';

/**
 * What a drop came to. The first three changed nothing that was not wanted;
 * the rest changed nothing at all.
 */
export type DropOutcome =
    | 'labelled'
    | 'moved'
    | 'already'
    /** Dropped on the Starred tab (1.12.0). */
    | 'starred'
    | 'already-starred'
    /** Dropped on a tab that is neither a label, Inbox nor Starred. */
    | 'not-a-label'
    /** Carried onto a tab without any of Gmail's drag signs. */
    | 'no-drag'
    /** Others were ticked but not the dragged one: which to label is ambiguous. */
    | 'ambiguous-selection'
    /** The list or the view changed between the drop and acting on it. */
    | 'changed'
    | 'missing-label'
    | 'duplicate-label'
    /**
     * The user's own click closed Gmail's menu while the drop was driving it,
     * and the one retry was cut short too (1.12.4). Not Gmail's fault, so not
     * recorded in health.
     */
    | 'interrupted'
    /** Gmail's checkbox, button or menu did not behave as measured. */
    | 'failed';

export function isApplied(outcome: DropOutcome): boolean {
    return (
        outcome === 'labelled' ||
        outcome === 'moved' ||
        outcome === 'already' ||
        outcome === 'starred' ||
        outcome === 'already-starred'
    );
}

/**
 * What a tab does with a drop (1.12.0, owner's decision 2026-12-07, ADR-048):
 * a label tab labels or moves; the Inbox tab moves the conversation back to
 * the inbox; the Starred tab stars it; any other tab (a search, Sent, a
 * category) cannot take a drop, and says so.
 */
export type DropTarget =
    | { kind: 'label'; label: string; remove?: string[] }
    | { kind: 'inbox' }
    | { kind: 'starred' }
    | { kind: 'refused'; name: string };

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
/** True while this module dispatches its own mouse events, so its listeners ignore them. */
let synthetic = false;
/**
 * Counts the user's own presses on the page (1.12.4). A press anywhere closes
 * Gmail's open menu, so a drop that sees its menu vanish after one was cut
 * short by the user, not let down by Gmail (support report, 2026-12-16).
 */
let userPresses = 0;
/** True while the user holds a mouse button down on the page (1.12.4), so a retry never overlaps it. */
let userButtonDown = false;
/** How long a retry waits for a press that cut a drop short to be released. */
const RETRY_WAIT_MS = 3000;
/** Moved on by the teardown: a drop begun under an older value stops at its next step. */
let generation = 0;
/** The waits between Gmail's own drop and acting on it, all cancelled by the teardown. */
const pendingTimers = new Set<ReturnType<typeof setTimeout>>();
/** Most drops that can wait their turn; more than this in a second or two is not a person. */
const MAX_QUEUED = 5;
/** Drops made while another was still being applied, run in order when it finishes. */
let queued: { subject: DropSubject; target: DropTarget; mode: Mode }[] = [];
let litTab: HTMLElement | null = null;
/** The user's setting, read at each drop. */
let dropAction: () => DropAction = () => dropActionOf(undefined);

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

/** The name a tab shows on the bar, for a message about it. */
function tabName(tab: HTMLElement): string {
    return (tab.querySelector('.tab-name')?.textContent ?? '').trim() || (tab.dataset.value ?? '').trim();
}

/** What this tab does with a drop. */
export function dropTargetFor(tab: HTMLElement): DropTarget {
    const label = labelForTab(tab);
    if (label) return { kind: 'label', label };
    const type = tab.dataset.type;
    const value = (tab.dataset.value ?? '').trim().toLowerCase();
    const view = (name: string): boolean =>
        (type === 'hash' && (value === `#${name}` || value.startsWith(`#${name}/`))) ||
        (type === 'label' && value === name);
    if (view('inbox')) return { kind: 'inbox' };
    if (view('starred')) return { kind: 'starred' };
    return { kind: 'refused', name: tabName(tab) };
}

/** How the target is named in a message. */
function targetName(target: DropTarget): string {
    switch (target.kind) {
        case 'label':
            return target.label;
        case 'inbox':
            return inboxName();
        case 'starred':
            return 'Starred';
        case 'refused':
            return target.name;
    }
}

/**
 * Gmail's own name for the inbox, read from its sidebar so a Gmail in another
 * language is matched in its own words. English when the sidebar has none.
 */
function inboxName(): string {
    const link = document.querySelector(INBOX_LINK_SELECTOR);
    // Its text is the bare name (measured 2026-12-07: "Inbox"); its label adds
    // the count ("Inbox 10 unread"), so that is cut at the first digit.
    const text = (link?.textContent ?? '').trim() || (link?.getAttribute('aria-label') ?? '').split(/[,\d]/)[0].trim();
    return text || 'Inbox';
}

/**
 * True for the page cursor Gmail shows while it carries conversations: its own
 * cursor image when measured on 2026-12-03, and the plain `grabbing` keyword,
 * set inline on press, when measured on 2026-12-07. Gmail rolls changes out to
 * accounts gradually, so both stay accepted, whichever a given account has.
 */
export function isGmailDragCursor(cursor: string | null | undefined): boolean {
    return /url\(|\bgrabbing\b/.test(cursor ?? '');
}

/**
 * Gmail is carrying conversations: either its drag cursor or its drag box
 * ("Move 1 conversation") is on the page. Two independent signs, so a change
 * to one of them on some accounts does not switch drops off there. The 6px
 * threshold in onMouseMove keeps a plain press out.
 */
function gmailIsDragging(): boolean {
    if (isGmailDragCursor(getComputedStyle(document.body).cursor)) return true;
    return DRAG_PROXY_SELECTORS.some((sel) => {
        const box = document.querySelector<HTMLElement>(sel);
        return !!box && box.getClientRects().length > 0;
    });
}

/**
 * The tab under the pointer, if any. By geometry, not hit-testing: Gmail's
 * drag proxy sits under the pointer, so `elementFromPoint` answers with the
 * proxy at the moment of the drop (measured 2026-12-03).
 *
 * In the one-line layout (1.12.3) a tab scrolled out of view still has its
 * box, under the arrows, + or the gear; only the part of a tab inside the
 * row's visible width counts.
 */
function tabAt(x: number, y: number): HTMLElement | null {
    for (const tab of Array.from(document.querySelectorAll<HTMLElement>('.gmail-tabs-bar .gmail-tab'))) {
        const r = tab.getBoundingClientRect();
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom && pointInStripView(tab, x)) return tab;
    }
    return null;
}

/** Light the tab under a drag: as a target, or as refused, so the answer shows before the drop. */
function light(tab: HTMLElement | null): void {
    if (litTab === tab) return;
    litTab?.classList.remove(DROP_TARGET_CLASS, DROP_REFUSED_CLASS);
    if (tab) tab.classList.add(dropTargetFor(tab).kind === 'refused' ? DROP_REFUSED_CLASS : DROP_TARGET_CLASS);
    litTab = tab;
}

function reset(): void {
    pressed = null;
    dragging = false;
    light(null);
    stopStripDragScroll();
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
    synthetic = true;
    try {
        for (const type of ['mouseover', 'mousedown', 'mouseup', 'click']) el.dispatchEvent(new MouseEvent(type, init));
    } finally {
        synthetic = false;
    }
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

/** The row on the page now for the dropped conversation, in the view it was dropped from. */
function rowOfThread(subject: DropSubject): HTMLElement | null {
    if (window.location.hash !== subject.hash) return null;
    const rows = threadRows().filter((r) => threadOf(r) === subject.thread);
    return rows.length === 1 ? rows[0] : null;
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

/**
 * The row a drop under way ticked for itself. A drag started meanwhile must
 * not count that tick as the user's own selection, or the second drop would
 * be refused as ambiguous.
 */
let drivenRow: HTMLElement | null = null;

/** The row a drop under way ticked, even after Gmail redrew it as a new element (1.12.4). */
function isDriven(r: HTMLElement): boolean {
    return !!drivenRow && (r === drivenRow || threadOf(r) === threadOf(drivenRow));
}

/** Menus already open when the drop pressed Gmail's button; none of them is the one it opened. */
let openBefore: HTMLElement[] = [];

/**
 * The menu Gmail opened for this drop. Quick settings, open beside it, is not
 * one (see gmailMenus.ts); nor is our own tab menu, nor a menu that was
 * already open (another extension's, left laid out) before the press.
 */
function openMenu(): HTMLElement | null {
    const open = openGmailMenus().filter(
        (m) => !openBefore.includes(m) && !m.closest('#gmail-labels-as-tabs-bar, .gmail-tab-dropdown')
    );
    return open.length ? open[open.length - 1] : null;
}

/** Resolves once Gmail has had two frames and MENU_SETTLE_MS to finish what it scheduled. */
function settle(): Promise<void> {
    return new Promise((resolve) => {
        let done = false;
        const finish = (): void => {
            if (done) return;
            done = true;
            setTimeout(resolve, MENU_SETTLE_MS);
        };
        requestAnimationFrame(() => requestAnimationFrame(finish));
        setTimeout(finish, MENU_SETTLE_CAP_MS);
    });
}

/**
 * Close Gmail's menu without choosing anything: press its toolbar button again,
 * then, if it is still open, a mousedown outside it. True once it is closed.
 */
async function closeMenu(button: HTMLElement): Promise<boolean> {
    if (!openMenu()) return true;
    if (button.isConnected) press(button);
    if (await until(() => !openMenu(), 800)) return true;
    synthetic = true;
    try {
        for (const type of ['mousedown', 'mouseup']) {
            document.body.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
        }
    } finally {
        synthetic = false;
    }
    return until(() => !openMenu(), 800);
}

/** A drop on a label tab, with Gmail's menu kept out of sight while it is driven. */
export function applyDrop(
    subject: DropSubject,
    label: string,
    mode: Mode,
    remove: string[] = []
): Promise<DropOutcome> {
    return applyDropTo(subject, { kind: 'label', label, remove }, mode);
}

/**
 * The labels a "replace" drop takes off (1.12.1): those of every other label
 * tab on the bar, and the label of the view it was dragged from. Only labels
 * that have a tab: a label the user keeps for something else (receipts, a
 * client) is never touched. Case-insensitive, as Gmail's label names are.
 */
export function labelsToTakeOff(target: string, hash: string, tabs: HTMLElement[]): string[] {
    const wanted = target.toLowerCase();
    const seen = new Set<string>([wanted]);
    const out: string[] = [];
    const add = (name: string | null): void => {
        if (!name || seen.has(name.toLowerCase()) || SYSTEM_LABELS.has(name.toLowerCase())) return;
        seen.add(name.toLowerCase());
        out.push(name);
    };
    add(labelOfView(hash));
    for (const tab of tabs) add(labelForTab(tab));
    return out;
}

/**
 * The tick box inside an item of Gmail's "Labels" menu. Pressing the item
 * itself applies that one label and closes the menu; pressing its box only
 * ticks or unticks it and brings up Gmail's own "Apply" (measured
 * 2026-12-08). The box is the item's one element with nothing inside it,
 * found by shape, not by Gmail's class names (AGENTS.md constraint 17).
 */
function boxOf(item: HTMLElement): HTMLElement | null {
    const empty = Array.from(item.querySelectorAll<HTMLElement>('*')).filter((el) => el.childNodes.length === 0);
    return empty.length === 1 ? empty[0] : null;
}

/**
 * Press an item's box and give Gmail a moment to answer. False only when the
 * item has no box. "Some" to "all" reads "true" before and after, so a press
 * that changed nothing cannot be told from here; Gmail then shows no "Apply",
 * and the drop stops there (see `replaceInMenu`).
 */
async function toggleBox(item: HTMLElement): Promise<boolean> {
    const box = boxOf(item);
    if (!box) return false;
    const was = item.getAttribute('aria-checked');
    press(box);
    await until(() => item.getAttribute('aria-checked') !== was, TICK_ANSWER_MS);
    return true;
}

/**
 * Tick the target and untick the labels to take off, in Gmail's "Labels"
 * menu, without applying anything yet. With several conversations ticked a
 * label some of them carry shows as ticked too (measured 2026-12-08: Gmail's
 * "some" state reads aria-checked="true"), and a press goes some, all, none,
 * some. So a label is pressed until it reads unticked, and the target, when
 * it reads ticked, is pressed once and again if that unticked it: all either
 * way. Returns whether anything changed, or null when a box did not answer.
 */
async function tickForReplace(
    menu: HTMLElement,
    item: HTMLElement,
    remove: string[],
    several: boolean
): Promise<{ changed: boolean; unticked: HTMLElement[] } | null> {
    let changed = false;
    const unticked: HTMLElement[] = [];
    if (!isChecked(item)) {
        if (!(await toggleBox(item))) return null;
        changed = true;
    } else if (several) {
        if (!(await toggleBox(item))) return null;
        // Unticked: it was on all of them, and the second press puts it back.
        if (!isChecked(item)) {
            if (!(await toggleBox(item))) return null;
        } else {
            changed = true;
        }
    }
    const all = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]'));
    for (const name of remove) {
        const found = all.filter((i) => (i.getAttribute('title') ?? '').toLowerCase() === name.toLowerCase());
        // Missing (no such label) or named twice: left alone, never guessed at.
        if (found.length !== 1 || !isChecked(found[0])) continue;
        unticked.push(found[0]);
        for (let n = 0; n < 2 && isChecked(found[0]); n++) {
            if (!(await toggleBox(found[0]))) return null;
            changed = true;
        }
    }
    return { changed, unticked };
}

/** A drop on any tab. The Starred tab needs no menu; the others drive Gmail's. */
export async function applyDropTo(subject: DropSubject, target: DropTarget, mode: Mode): Promise<DropOutcome> {
    if (target.kind === 'refused') return 'not-a-label';
    if (target.kind === 'starred') return starRows(subject);
    const started = generation;
    // Never while the user holds the mouse button: in the middle of their next
    // drag, Gmail's menu acted on the conversation being dragged instead (live,
    // 2026-12-17, 1.12.4 review). The drop waits for the release, as a retry does.
    if (userButtonDown) {
        if (!(await until(() => !userButtonDown, RETRY_WAIT_MS))) return 'interrupted';
        await new Promise((resolve) => setTimeout(resolve, AFTER_GMAIL_DROP_MS));
        if (generation !== started) return 'interrupted';
    }
    const outcome = await driveOnce(subject, target, mode);
    if (outcome !== 'interrupted' || generation !== started) return outcome;
    // A click cut it short (1.12.4). Nothing was applied, so it is tried once
    // more, after the press is released and Gmail has finished with whatever
    // it was: a click, or the next drag, whose drop then waits its turn.
    if (!(await until(() => !userButtonDown, RETRY_WAIT_MS))) return 'interrupted';
    await new Promise((resolve) => setTimeout(resolve, AFTER_GMAIL_DROP_MS));
    if (generation !== started) return 'interrupted';
    return driveOnce(subject, target, mode);
}

/** One go at Gmail's menus, with the menu kept out of sight only while it is driven. */
async function driveOnce(
    subject: DropSubject,
    target: { kind: 'label'; label: string; remove?: string[] } | { kind: 'inbox' },
    mode: Mode
): Promise<DropOutcome> {
    const root = document.documentElement;
    root.classList.add(DROPPING_CLASS);
    drivenRow = subject.rowChecked ? null : subject.row;
    try {
        return await driveGmail(subject, target, mode);
    } finally {
        drivenRow = null;
        root.classList.remove(DROPPING_CLASS);
    }
}

function isStarred(star: Element): boolean {
    return !star.classList.contains(STAR_OFF_CLASS);
}

/**
 * A drop on the Starred tab: press the row's own star, as a click on it would
 * (measured 2026-12-07: a not-starred star carries `aXw` and loses it when
 * starred). When the dragged row is part of a selection, Gmail was carrying
 * the whole selection, so every ticked row is starred.
 */
async function starRows(subject: DropSubject): Promise<DropOutcome> {
    if (!subject.rowChecked && subject.others > 0) return 'ambiguous-selection';
    if (!stillSame(subject)) return 'changed';
    const rows = subject.rowChecked
        ? threadRows().filter((r) => isChecked(r.querySelector('[role="checkbox"]')))
        : [subject.row];
    const stars = rows.map((r) => r.querySelector(ROW_STAR_SELECTOR));
    if (stars.some((star) => !star)) {
        recordIntegrationHealth('dropToTab', 'unavailable', 'no-star');
        return 'failed';
    }
    const toStar = (stars as Element[]).filter((star) => !isStarred(star));
    if (toStar.length === 0) return 'already-starred';
    for (const star of toStar) press(star);
    if (!(await until(() => toStar.every((star) => !star.isConnected || isStarred(star)), 1500))) {
        recordIntegrationHealth('dropToTab', 'unavailable', 'no-star');
        return 'failed';
    }
    recordIntegrationHealth('dropToTab', 'active');
    return 'starred';
}

/**
 * Gmail's "Move to Inbox" toolbar button, shown in a search or Sent where
 * there is no "Move to" (measured 2026-12-07). It has no `jslog`, so it is
 * known by the inbox's own name in its label, in whatever language Gmail is.
 */
function findInboxButton(): HTMLElement | null {
    const name = inboxName().toLowerCase();
    const toolbars = TOOLBAR_SELECTORS.flatMap((sel) => Array.from(document.querySelectorAll(sel))).filter(visible);
    const found = toolbars
        .flatMap((bar) => Array.from(bar.querySelectorAll<HTMLElement>('[role="button"]')))
        .filter(
            (b) =>
                visible(b) &&
                !b.matches(MOVE_TO_BUTTON_SELECTORS.join(',')) &&
                (b.getAttribute('aria-label') ?? '').toLowerCase().includes(name) &&
                (b.getAttribute('aria-label') ?? '').toLowerCase() !== name
        );
    return found.length === 1 ? found[0] : null;
}

async function driveGmail(
    subject: DropSubject,
    target: { kind: 'label'; label: string } | { kind: 'inbox' },
    mode: Mode
): Promise<DropOutcome> {
    const toInbox = target.kind === 'inbox';
    const label = target.kind === 'label' ? target.label : inboxName();
    const { row } = subject;
    const started = generation;
    const disposed = (): boolean => generation !== started;
    const pressesAtStart = userPresses;
    /** The user pressed somewhere since this drop began driving Gmail. */
    const interrupted = (): boolean => userPresses !== pressesAtStart;
    // Gmail drags the selection only when the dragged row is part of it. A
    // drag of an unselected row while others are selected is ambiguous here,
    // so nothing is done rather than labelling the wrong conversations. That
    // is a refusal, not a Gmail fault, so nothing is recorded.
    if (!subject.rowChecked && subject.others > 0) return 'ambiguous-selection';
    // New mail can redraw the list between the drop and now: act only on the
    // conversation that was dropped, in the view it was dropped from.
    if (!stillSame(subject)) return 'changed';

    const box = row.querySelector('[role="checkbox"]');
    if (!box) {
        recordIntegrationHealth('dropToTab', 'unavailable', 'no-checkbox');
        return 'failed';
    }
    // Gmail can redraw the row while its tick is on (1.12.4: a tick left on a
    // redrawn row was carried into the next drop), so the tick is taken off
    // the conversation's row as it is now, not only the element first seen.
    // The element first seen is used only while it still shows this conversation:
    // a row Gmail reused for another one is never unticked by mistake.
    const restore = (): void => {
        if (subject.rowChecked) return;
        const same = box.isConnected && threadOf(row) === subject.thread;
        const now = same ? box : rowOfThread(subject)?.querySelector('[role="checkbox"]');
        if (now && isChecked(now)) press(now);
    };

    if (!isChecked(box)) {
        press(box);
        if (!(await until(() => isChecked(box), 1500))) {
            restore();
            if (interrupted()) return 'interrupted';
            recordIntegrationHealth('dropToTab', 'unavailable', 'no-checkbox');
            return 'failed';
        }
    }
    if (!stillSame(subject)) {
        restore();
        return 'changed';
    }
    // Gmail's menu acts on every ticked conversation. Unless the user ticked
    // this one, it must be the only one ticked now: a tick from anywhere else
    // (a click meanwhile, or an earlier drop's left on a redrawn row) would
    // be labelled along with it (1.12.4).
    if (
        !subject.rowChecked &&
        threadRows().some((r) => threadOf(r) !== subject.thread && isChecked(r.querySelector('[role="checkbox"]')))
    ) {
        restore();
        return 'ambiguous-selection';
    }

    const viaMoveTo = toInbox || mode === 'move';
    const button = findButton(viaMoveTo ? MOVE_TO_BUTTON_SELECTORS : LABELS_BUTTON_SELECTORS);
    if (!button && toInbox) {
        // A search or Sent has no "Move to", but its own "Move to Inbox".
        const inboxButton = findInboxButton();
        if (inboxButton) {
            // A press since the drop began may have changed Gmail's selection: nothing is pressed.
            if (interrupted()) {
                restore();
                return 'interrupted';
            }
            press(inboxButton);
            restore();
            recordIntegrationHealth('dropToTab', 'active');
            return 'moved';
        }
    }
    if (!button) {
        restore();
        // For the inbox, neither "Move to" nor "Move to Inbox": Gmail moved its inbox control.
        recordIntegrationHealth('dropToTab', 'unavailable', toInbox ? 'no-inbox' : 'no-menu');
        return 'failed';
    }
    openBefore = openGmailMenus();
    press(button.el);
    if (!(await until(() => !!openMenu(), 2000))) {
        restore();
        // A press can close the menu before it was ever seen open.
        if (interrupted()) return 'interrupted';
        recordIntegrationHealth('dropToTab', 'unavailable', 'no-menu');
        return 'failed';
    }
    await settle();
    // Closed while it settled: by the user's own click, Gmail redrawing, or the page standing down.
    const menu = openMenu();
    if (!menu || disposed()) {
        if (menu) await closeMenu(button.el);
        restore();
        // Closed by the user's own press: theirs, not Gmail's, and worth one more try.
        if (!disposed() && interrupted()) return 'interrupted';
        if (!disposed()) recordIntegrationHealth('dropToTab', 'unavailable', 'menu-closed');
        return 'failed';
    }

    const role = viaMoveTo ? 'menuitem' : 'menuitemcheckbox';
    const wanted = label.toLowerCase();
    const all = Array.from(menu.querySelectorAll<HTMLElement>(`[role="${role}"]`));
    // The inbox item in "Move to" carries no title, unlike the labels, and has
    // a hidden twin (measured 2026-12-07): the one shown, by its words.
    const matches = (item: HTMLElement): boolean =>
        toInbox
            ? !item.getAttribute('title') && visible(item) && (item.textContent ?? '').trim().toLowerCase() === wanted
            : (item.getAttribute('title') ?? '').toLowerCase() === wanted;
    // Gmail names each label item in `title`. A menu whose items carry none is
    // Gmail changing, not a missing label, and is recorded as such (constraint 18).
    // Not for the inbox: its item has no title, and someone with no labels of
    // their own has no titled item at all.
    if (!toInbox && !all.some((item) => (item.getAttribute('title') ?? '').trim())) {
        await closeMenu(button.el);
        restore();
        recordIntegrationHealth('dropToTab', 'unavailable', 'no-items');
        return 'failed';
    }
    // Gmail label names are case-insensitive, and a tab typed as "work" must
    // reach the label "Work"; two matches are still never guessed between.
    const items = all.filter(matches);
    if (items.length !== 1 || !stillSame(subject)) {
        const closed = await closeMenu(button.el);
        restore();
        if (!closed) {
            recordIntegrationHealth('dropToTab', 'unavailable', 'menu-stuck');
            return 'failed';
        }
        if (!stillSame(subject)) return 'changed';
        // The menu works; the label is missing (renamed or deleted since the
        // tab was made) or named twice. That is the user's data, not Gmail
        // drifting, so the integration is not marked as failing.
        if (toInbox) {
            // The inbox is always there: not finding it is Gmail changing.
            recordIntegrationHealth('dropToTab', 'unavailable', 'no-inbox');
            return 'failed';
        }
        if (items.length === 0) {
            recordIntegrationHealth('dropToTab', 'active');
            markLabelMissing(label);
            return 'missing-label';
        }
        return 'duplicate-label';
    }
    const item = items[0];
    if (target.kind === 'label' && isReplace(mode)) {
        return replaceInMenu(subject, menu, item, target, button, box, mode, restore, disposed, interrupted);
    }
    const already = !viaMoveTo && isChecked(item);
    let closed: boolean;
    if (already) {
        // Already carries the label: nothing to change, so the menu is only closed.
        closed = await closeMenu(button.el);
    } else {
        // The last moment before anything changes: a press since the drop began
        // may have changed what Gmail's menu acts on, so it is closed unchosen.
        if (interrupted()) {
            await closeMenu(button.el);
            restore();
            return 'interrupted';
        }
        press(item);
        closed = await until(() => !openMenu(), 1500);
    }
    // A menu that comes back after closing is closed again, while its button is still there.
    if (closed) {
        await settle();
        if (openMenu()) closed = await closeMenu(button.el);
    }
    if (!closed) {
        await closeMenu(button.el);
        restore();
        recordIntegrationHealth('dropToTab', 'unavailable', 'menu-stuck');
        return 'failed';
    }
    // The label answered, so a tab marked missing earlier is not any more.
    if (!toInbox) clearLabelMissing(label);
    if (!toInbox && mode === 'label-archive')
        return archiveAfterLabel(subject, box, button.fallback, already, restore, interrupted);
    // A move from a search keeps the row in view, so its tick is put back too.
    if (toInbox || mode === 'label') restore();
    recordIntegrationHealth(
        'dropToTab',
        button.fallback ? 'degraded' : 'active',
        button.fallback ? 'fallback-button' : undefined
    );
    return already ? 'already' : viaMoveTo ? 'moved' : 'labelled';
}

/**
 * A "replace" drop (1.12.1), once Gmail's "Labels" menu is open on the target:
 * tick the target, untick the other tabs' labels, press Gmail's "Apply", then,
 * from the inbox, Gmail's Archive, as a move does. "Apply" is the one menu
 * item that was not there before anything was ticked; it has no title and no
 * jslog, and its words are in the user's language.
 */
async function replaceInMenu(
    subject: DropSubject,
    menu: HTMLElement,
    item: HTMLElement,
    target: { label: string; remove?: string[] },
    button: { el: HTMLElement; fallback: boolean },
    box: Element,
    mode: Mode,
    restore: () => void,
    disposed: () => boolean,
    interrupted: () => boolean = () => false
): Promise<DropOutcome> {
    // Gmail's own items only: never an item another script, or ours, added.
    const shownItems = (): HTMLElement[] =>
        Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]')).filter(
            (i) => visible(i) && !i.closest(`#${MENU_ITEM_ID}`)
        );
    const before = new Set(shownItems());
    const several = threadRows().filter((r) => isChecked(r.querySelector('[role="checkbox"]'))).length > 1;
    const ticked = await tickForReplace(menu, item, target.remove ?? [], several);
    // Closing without "Apply" leaves every label as it was (measured 2026-12-08),
    // so any doubt from here to "Apply" ends with the menu closed and nothing changed.
    const abandon = async (reason?: HealthReason): Promise<DropOutcome> => {
        await closeMenu(button.el);
        restore();
        if (!reason) return 'changed';
        // A press closes Gmail's menu before "Apply", which leaves every label as it was.
        if (!disposed() && interrupted()) return 'interrupted';
        if (!disposed()) recordIntegrationHealth('dropToTab', 'unavailable', reason);
        return 'failed';
    };
    if (ticked === null) return abandon('no-tick-box');
    if (disposed()) return abandon('menu-closed');
    if (!stillSame(subject)) return abandon();
    // Every press is read back before "Apply": the target ticked, the labels to
    // take off unticked. A tick Gmail did not take must never let "Apply" take
    // labels off without putting the new one on.
    const right = (): boolean => isChecked(item) && ticked.unticked.every((i) => !isChecked(i));
    if (!(await until(right, 1000))) return abandon('tick-mismatch');
    let closed: boolean;
    let applied = false;
    if (ticked.changed) {
        // Gmail may draw "Apply" a frame or two after the last tick.
        const applyItem = (): HTMLElement[] => shownItems().filter((i) => !before.has(i));
        await until(() => applyItem().length === 1, 1000);
        const apply = applyItem();
        if (apply.length !== 1) return abandon('no-apply');
        if (disposed() || interrupted()) return abandon('menu-closed');
        press(apply[0]);
        applied = true;
        // Pressed, the change is Gmail's to make: wait longer on a slow page
        // before treating the menu as stuck.
        closed = await until(() => !openMenu(), 4000);
    } else {
        closed = await closeMenu(button.el);
    }
    if (closed) {
        await settle();
        if (openMenu()) closed = await closeMenu(button.el);
    }
    if (!closed) {
        await closeMenu(button.el);
        restore();
        recordIntegrationHealth('dropToTab', 'unavailable', 'menu-stuck');
        // After "Apply" the labels have most likely changed: never say "Nothing changed".
        return applied ? 'labelled' : 'failed';
    }
    clearLabelMissing(target.label);
    const already = !ticked.changed;
    // "Apply" redraws the conversation's row (measured 2026-12-08: the old
    // row left the page at once, a new one for the same conversation took
    // its place, still ticked), so what comes next acts on the new one. In a
    // label view whose label came off, the row leaves the list for good.
    const leaves = mode === 'replace' && labelOfView(subject.hash) !== null;
    if (applied && !leaves) await until(() => subject.row.isConnected || !!rowOfThread(subject), 1500);
    const fresh = applied ? rowOfThread(subject) : null;
    const now: DropSubject = fresh ? { ...subject, row: fresh } : subject;
    const nowBox = fresh?.querySelector('[role="checkbox"]') ?? box;
    if (fresh && !subject.rowChecked) drivenRow = fresh;
    const restoreNow = (): void => {
        if (!subject.rowChecked && nowBox.isConnected && isChecked(nowBox)) press(nowBox);
    };
    if (disposed()) {
        restoreNow();
        return already ? 'already' : 'labelled';
    }
    if (mode === 'replace-archive')
        return archiveAfterLabel(now, nowBox, button.fallback, already, restoreNow, interrupted);
    // From a label view the row has gone with its label; from a search it stays, ticked by us.
    restoreNow();
    recordIntegrationHealth(
        'dropToTab',
        button.fallback ? 'degraded' : 'active',
        button.fallback ? 'fallback-button' : undefined
    );
    return already ? 'already' : 'moved';
}

/**
 * The second half of a move from an inbox category tab: the label is on, now
 * Gmail's own Archive button takes the conversation out of the inbox
 * (measured 2026-12-07: the label stays, INBOX goes). If the conversation is
 * no longer the ticked one in the same view, or there is no Archive button,
 * the label stays, nothing is archived, and the notice says it was added.
 */
function archiveAfterLabel(
    subject: DropSubject,
    box: Element,
    labelsFallback: boolean,
    already: boolean,
    restore: () => void,
    interrupted: () => boolean = () => false
): DropOutcome {
    // The label is on. A press since the drop began may have changed Gmail's
    // selection, so Archive is not pressed: the notice says it was added.
    if (interrupted()) {
        restore();
        return already ? 'already' : 'labelled';
    }
    const archive = stillSame(subject) && isChecked(box) ? findButton(ARCHIVE_BUTTON_SELECTORS) : null;
    if (!archive) {
        restore();
        recordIntegrationHealth('dropToTab', 'degraded', 'no-archive');
        return already ? 'already' : 'labelled';
    }
    press(archive.el);
    const fallback = labelsFallback || archive.fallback;
    recordIntegrationHealth('dropToTab', fallback ? 'degraded' : 'active', fallback ? 'fallback-button' : undefined);
    return 'moved';
}

/**
 * How a drop is applied, from the view it was dragged from and the user's
 * setting (1.12.0; "move" is the default for everyone, owner 2026-12-07).
 *
 * Set to "label", a drop only adds the label, everywhere.
 *
 * Set to "replace" (1.12.1, the default): "Labels", with the target ticked and
 * the other tabs' labels unticked (see `labelsToTakeOff`), then Archive when it
 * came from the inbox or an inbox category, as a move takes it out of there.
 *
 * Set to "move", it does what a drop on Gmail's own sidebar does:
 * - the inbox itself: "Move to" (the label goes on, the inbox comes off);
 * - an inbox category tab (Updates, Promotions and the rest): "Labels", then
 *   Archive. Gmail's "Move to" there takes the conversation out of the
 *   category rather than out of the inbox, so it turned up in Primary
 *   (measured 2026-12-03);
 * - a label view: "Move to", which takes off the label being viewed and puts
 *   on the new one, and nothing else (measured 2026-12-07);
 * - anywhere else (a search, Starred, Sent): "Labels". There is no place the
 *   conversation is "in" to take it out of.
 */
export function modeForView(hash: string, action: DropAction = 'move'): Mode {
    if (action === 'label') return 'label';
    if (action === 'replace') return /^#(inbox(\/|$)|category\/)/.test(hash) ? 'replace-archive' : 'replace';
    if (/^#inbox(\/|$)/.test(hash)) return 'move';
    if (/^#category\//.test(hash)) return 'label-archive';
    if (/^#label\//.test(hash)) return 'move';
    return 'label';
}

/** The label a `#label/` view shows, or null for any other view. */
export function labelOfView(hash: string): string | null {
    if (!hash.startsWith('#label/')) return null;
    return decodeGmailHashSegment(hash.slice('#label/'.length).split('/')[0] ?? '') || null;
}

function onMouseDown(e: MouseEvent): void {
    // Our own presses on Gmail's checkbox, button and menu must not end the
    // drag the user may already have started on the next conversation.
    if (synthetic) return;
    // Not every mousedown comes from the page: labelMenu.ts dispatches one on
    // the document itself, whose target has no `closest`.
    const target = e.target;
    // Any button: a right click closes Gmail's menu as well.
    if (target instanceof Element) {
        userPresses++;
        userButtonDown = true;
    }
    reset();
    if (e.button !== 0) return;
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
        others: threadRows().filter((r) => r !== row && !isDriven(r) && isChecked(r.querySelector('[role="checkbox"]')))
            .length,
    };
    pressX = e.clientX;
    pressY = e.clientY;
}

function onMouseMove(e: MouseEvent): void {
    // A release outside the window sends no mouseup here; the next move says so.
    if (e.buttons === 0) userButtonDown = false;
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
    if (dragging) {
        light(tabAt(e.clientX, e.clientY));
        // Held over an arrow of the one-line layout, the row scrolls (1.12.3).
        scrollStripDuringDrag(e.clientX, e.clientY);
    }
}

function run(subject: DropSubject, target: DropTarget, mode: Mode): void {
    busy = true;
    const started = generation;
    applyDropTo(subject, target, mode)
        .then((outcome) => {
            if (generation !== started) return;
            showDropToast(outcome, targetName(target));
            // The first drop that did what its setting says tells how to change it
            // (1.12.1): a move that could only label, or a queue still running,
            // keeps it for a later drop rather than say something untrue or be
            // replaced at once.
            const action = dropAction();
            const asSet = action === 'label' ? outcome === 'labelled' : outcome === 'moved';
            if (target.kind === 'label' && asSet && queued.length === 0) {
                // takeDropTip never rejects: a storage failure answers false.
                void takeDropTip().then((first) => {
                    if (first && generation === started) showDropTip(action, targetName(target));
                });
            }
            // A drop that labelled mail is a successful moment (rating ask, 1.11.0).
            if (outcome === 'labelled' || outcome === 'moved' || outcome === 'starred') void recordSuccess();
        })
        .catch((err: unknown) => {
            // Never silence: an unexpected throw still says nothing changed.
            console.error('Gmail Tabs: drop on a tab failed', err);
            if (generation === started) showDropToast('failed', targetName(target));
        })
        .finally(() => {
            busy = false;
            const next = generation !== started ? undefined : queued.shift();
            if (next) run(next.subject, next.target, next.mode);
        });
}

function onMouseUp(e: MouseEvent): void {
    if (synthetic) return;
    userButtonDown = false;
    const subject = pressed;
    // A quick flick can be released before a mousemove has seen Gmail's drag
    // sign; Gmail sets it on press, so it is still there to read now.
    const wasDragging =
        dragging ||
        (!!subject && Math.hypot(e.clientX - pressX, e.clientY - pressY) >= DRAG_THRESHOLD_PX && gmailIsDragging());
    const travelled = Math.hypot(e.clientX - pressX, e.clientY - pressY);
    reset();
    if (!subject) return;
    const tab = tabAt(e.clientX, e.clientY);
    if (!wasDragging) {
        // A conversation pressed and carried onto a tab with neither of
        // Gmail's drag signs ever showing: Gmail has changed how it drags,
        // at least for this account. Nothing is done with the drop; the
        // health panel records why, and the user is told now (1.12.0).
        if (tab && travelled >= DRAG_THRESHOLD_PX) {
            recordIntegrationHealth('dropToTab', 'unavailable', 'no-drag-signal');
            showDropToast('no-drag', '');
        }
        return;
    }
    if (!tab) return;
    const target = dropTargetFor(tab);
    const name = targetName(target);
    if (target.kind === 'refused') {
        showDropToast('not-a-label', name);
        return;
    }
    // Dropped on the tab of the view it is already in: nothing to change.
    if (target.kind === 'label' && labelOfView(subject.hash)?.toLowerCase() === target.label.toLowerCase()) {
        showDropToast('already', name);
        return;
    }
    if (target.kind === 'inbox' && /^#(inbox|category\/)/.test(subject.hash)) {
        showDropToast('already', name);
        return;
    }
    // Inbox ignores the drop setting: Gmail's "Move to Inbox" adds the inbox
    // and keeps every label, from a label view too (measured 2026-12-07), which
    // is already what "only add labels" asks for.
    const mode = modeForView(subject.hash, dropAction());
    const dropped: DropTarget =
        target.kind === 'label' && isReplace(mode)
            ? {
                  ...target,
                  remove: labelsToTakeOff(
                      target.label,
                      subject.hash,
                      Array.from(document.querySelectorAll<HTMLElement>('.gmail-tabs-bar .gmail-tab'))
                  ),
              }
            : target;
    // After Gmail has finished its own drop, which lands on nothing here and
    // puts its selection back as it was; acting sooner raced it. A drop made
    // while an earlier one is still being applied waits its turn.
    const timer = setTimeout(() => {
        pendingTimers.delete(timer);
        if (!busy) run(subject, dropped, mode);
        else if (queued.length < MAX_QUEUED) queued.push({ subject, target: dropped, mode });
        else showDropToast('changed', name);
    }, AFTER_GMAIL_DROP_MS);
    pendingTimers.add(timer);
}

/** Start listening; returns the teardown. */
export function installDropToTab(getDropAction: () => DropAction = () => dropActionOf(undefined)): () => void {
    queued = [];
    dropAction = getDropAction;
    document.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('mousemove', onMouseMove, true);
    window.addEventListener('mouseup', onMouseUp, true);
    return () => {
        document.removeEventListener('mousedown', onMouseDown, true);
        window.removeEventListener('mousemove', onMouseMove, true);
        window.removeEventListener('mouseup', onMouseUp, true);
        // A drop under way stops at its next step; one waiting never starts.
        generation++;
        busy = false;
        userButtonDown = false;
        pendingTimers.forEach((t) => clearTimeout(t));
        pendingTimers.clear();
        queued = [];
        reset();
        hideDropToast();
    };
}
