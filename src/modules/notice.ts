// SPDX-License-Identifier: AGPL-3.0-only
/**
 * notice.ts
 *
 * The one short message every surface of the extension uses to say what just
 * happened (1.12.0, owner's decision 2026-12-07, ADR-049). Nothing the user
 * does may end in silence, and nothing may end in a browser pop-up.
 *
 * Three kinds:
 *  - `ok`: done. Green, with a tick, gone after SUCCESS_MS.
 *  - `info`: nothing changed, for a reason that is not a fault. Grey,
 *    INFO_MS.
 *  - `error`: something failed or cannot be done. Red, ERROR_MS, with a close
 *    cross, announced at once (`role="alert"`).
 * An optional action button ("Copy diagnostics") goes before the cross.
 *
 * One notice at a time: a new one replaces the one showing. Pointing at it,
 * or moving focus into it, holds it on screen; leaving lets it go after
 * HOLD_RELEASE_MS. A notice with no buttons never takes a click
 * (pointer-events: none), so it cannot get in the way of Gmail.
 *
 * The element keeps the id and classes the drop notice has had since 1.11.0
 * (`glt-drop-toast`), so the store video script and older tests still find
 * it. The look lives in toolbar.css (over Gmail) and options.css (the options
 * page); keep the two blocks in step. Colours stay in the stylesheets
 * (AGENTS.md constraint 4). Every string reaches the page through
 * textContent.
 */

export const NOTICE_ID = 'glt-drop-toast';
export type NoticeKind = 'ok' | 'info' | 'error';

/** How long each kind stays, in ms. */
export const SUCCESS_MS = 1800;
export const INFO_MS = 5000;
export const ERROR_MS = 8000;
/** After the pointer or focus leaves a held notice. */
export const HOLD_RELEASE_MS = 2500;
/** The fade at the end, matching the stylesheets. */
const FADE_MS = 400;

export interface NoticeAction {
    label: string;
    run: () => void;
}

export interface NoticeOptions {
    /** Override how long it stays. */
    ms?: number;
    action?: NoticeAction;
}

let hideTimer: ReturnType<typeof setTimeout> | null = null;
let removeTimer: ReturnType<typeof setTimeout> | null = null;
/** Where focus was before it went into a notice, to go back to when that notice goes. */
let returnFocus: HTMLElement | null = null;

function defaultMs(kind: NoticeKind): number {
    return kind === 'ok' ? SUCCESS_MS : kind === 'info' ? INFO_MS : ERROR_MS;
}

function clearTimers(): void {
    if (hideTimer) clearTimeout(hideTimer);
    if (removeTimer) clearTimeout(removeTimer);
    hideTimer = null;
    removeTimer = null;
}

/** True while keyboard focus is inside this notice. */
function holdsFocus(el: Element | null): boolean {
    return !!el && !!document.activeElement && el.contains(document.activeElement);
}

/** Focus leaves a notice that is going: to the next one's first button, or back where it came from. */
function handFocusOn(next: HTMLElement | null): void {
    const target = next?.querySelector<HTMLElement>('button') ?? (returnFocus?.isConnected ? returnFocus : null);
    if (target) target.focus();
    else (document.activeElement as HTMLElement | null)?.blur?.();
}

/** Remove any notice at once, with its timers. */
export function hideNotice(): void {
    clearTimers();
    const old = document.getElementById(NOTICE_ID);
    const hadFocus = holdsFocus(old);
    old?.remove();
    if (hadFocus) handFocusOn(null);
}

/** Fade the notice out, then remove it. */
function dismiss(el: HTMLElement): void {
    clearTimers();
    // A notice fading under the keyboard would leave focus on nothing.
    if (holdsFocus(el)) handFocusOn(null);
    el.classList.remove('glt-drop-toast-in');
    removeTimer = setTimeout(() => el.remove(), FADE_MS);
}

/** Show a notice. Returns its element, for tests and for callers that want to know. */
export function showNotice(message: string, kind: NoticeKind, opts: NoticeOptions = {}): HTMLElement {
    // The same green or grey words again while they are still showing (three
    // settings changed in a row, each "Settings saved") keep the notice where
    // it is and start its time again, rather than sliding a new one in each
    // time. The words stay as they are: blanking them for a frame to have a
    // screen reader say them again left an empty green notice in a tab the
    // browser was not drawing (live test, 2026-12-11). Red always comes in
    // fresh, as an alert.
    const showing = document.getElementById(NOTICE_ID);
    const showingText = showing?.querySelector<HTMLElement>('.glt-drop-toast-text');
    if (
        showing &&
        showingText &&
        kind !== 'error' &&
        !opts.action &&
        showing.classList.contains(`glt-drop-toast-${kind}`) &&
        showing.classList.contains('glt-drop-toast-in') &&
        showingText.textContent === message
    ) {
        clearTimers();
        if (!showing.matches(':hover')) {
            hideTimer = setTimeout(() => dismiss(showing), opts.ms ?? defaultMs(kind));
        }
        return showing;
    }
    // Replacing a notice the keyboard is in (Copy diagnostics answering with
    // "Diagnostics copied") hands focus on rather than dropping it on <body>.
    const tookFocus = holdsFocus(document.getElementById(NOTICE_ID));
    clearTimers();
    document.getElementById(NOTICE_ID)?.remove();
    const toast = document.createElement('div');
    toast.id = NOTICE_ID;
    toast.className = `glt-drop-toast glt-drop-toast-${kind}`;
    if (kind === 'error') {
        toast.setAttribute('role', 'alert');
    } else {
        toast.setAttribute('role', 'status');
        toast.setAttribute('aria-live', 'polite');
    }
    if (kind === 'ok') {
        const mark = document.createElement('span');
        mark.className = 'glt-drop-toast-mark';
        mark.setAttribute('aria-hidden', 'true');
        mark.textContent = '✓';
        toast.appendChild(mark);
    }
    const text = document.createElement('span');
    text.className = 'glt-drop-toast-text';
    toast.appendChild(text);

    const buttons: HTMLButtonElement[] = [];
    if (opts.action) {
        const action = opts.action;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'glt-drop-toast-action';
        btn.textContent = action.label;
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            action.run();
        });
        buttons.push(btn);
    }
    if (kind === 'error') {
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'glt-drop-toast-close';
        close.setAttribute('aria-label', 'Close');
        close.title = 'Close';
        close.textContent = '×';
        close.addEventListener('click', (e) => {
            e.stopPropagation();
            dismiss(toast);
        });
        buttons.push(close);
    }
    if (opts.action) toast.classList.add('glt-drop-toast-has-action');
    if (buttons.length) {
        toast.classList.add('glt-drop-toast-interactive');
        toast.append(...buttons);
    }
    document.body.appendChild(toast);

    const ms = opts.ms ?? defaultMs(kind);
    const schedule = (wait: number): void => {
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = setTimeout(() => dismiss(toast), wait);
    };
    // Held while pointed at or focused, so a red message can be read and its
    // button reached.
    const hold = (): void => {
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = null;
    };
    const release = (): void => {
        if (toast.isConnected && !toast.matches(':hover') && !toast.contains(document.activeElement)) {
            schedule(HOLD_RELEASE_MS);
        }
    };
    toast.addEventListener('mouseenter', hold);
    toast.addEventListener('focusin', (e) => {
        const from = e.relatedTarget;
        if (from instanceof HTMLElement && !toast.contains(from)) returnFocus = from;
        hold();
    });
    toast.addEventListener('mouseleave', release);
    toast.addEventListener('focusout', () => setTimeout(release, 0));

    // Next frame: the slide-in runs from its starting position, and the words
    // arrive in a live region that already exists, which is what makes screen
    // readers announce them (a region inserted already filled is often skipped).
    // An alert is announced when it is inserted, so a red one carries its
    // words from the start.
    if (kind === 'error') text.textContent = message;
    requestAnimationFrame(() => {
        text.textContent = message;
        toast.classList.add('glt-drop-toast-in');
    });
    schedule(ms);
    if (tookFocus) handFocusOn(buttons.length ? toast : null);
    return toast;
}
