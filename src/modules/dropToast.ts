// SPDX-License-Identifier: AGPL-3.0-only
/**
 * dropToast.ts
 *
 * The short notice after a drop on a tab (dropToTab.ts). Asked for by the
 * owner on 2026-12-04, after a user saw Gmail's "Label as" menu instead of a
 * result: the drop should land without further interaction and say so.
 *
 * Green, sliding in at the bottom right, gone after about two seconds, when
 * the conversation was labelled or moved. Plain grey, and held longer, when
 * nothing changed, saying why in words a user can act on. Gmail's own
 * confirmation, with its Undo, still appears at the bottom left; this does
 * not replace it, so it never offers an Undo of its own.
 *
 * One notice at a time: a new drop replaces the one showing. It never takes
 * focus or a click (pointer-events: none) and is announced politely to
 * screen readers. Colours live in toolbar.css (AGENTS.md constraint 4).
 */

import type { DropOutcome } from './dropToTab';

export const DROP_TOAST_ID = 'glt-drop-toast';
/** How long a success stays, then how long a "nothing changed" notice stays, in ms. */
export const SUCCESS_MS = 1800;
export const NOTICE_MS = 5000;
/** The fade at the end, matching toolbar.css. */
const FADE_MS = 400;

let hideTimer: ReturnType<typeof setTimeout> | null = null;
let removeTimer: ReturnType<typeof setTimeout> | null = null;

/** The words for an outcome. The label is user data: it only ever reaches textContent. */
export function toastText(outcome: DropOutcome, label: string): string {
    switch (outcome) {
        case 'labelled':
            return `Added to ${label}`;
        case 'moved':
            return `Moved to ${label}`;
        case 'already':
            return `Already in ${label}`;
        case 'ambiguous-selection':
            return 'Nothing changed: other conversations are ticked. Tick this one too, or untick the others, then drop again.';
        case 'changed':
            return 'Nothing changed: the list updated as you dropped. Please drop again.';
        case 'missing-label':
            return `Nothing changed: Gmail has no label called ${label}. It may have been renamed.`;
        case 'duplicate-label':
            return `Nothing changed: two labels are called ${label}. Use Gmail's Labels button for this one.`;
        case 'failed':
            return "Nothing changed: Gmail didn't respond. Try again, or use Gmail's Labels button.";
    }
}

function isSuccess(outcome: DropOutcome): boolean {
    return outcome === 'labelled' || outcome === 'moved' || outcome === 'already';
}

/** Show the notice for a finished drop. */
export function showDropToast(outcome: DropOutcome, label: string): void {
    const ok = isSuccess(outcome);
    showNotice(toastText(outcome, label), ok, ok ? SUCCESS_MS : NOTICE_MS);
}

/**
 * Show a short notice in the same place and style (1.12.0: also the answer to
 * the sender icons chip). `ok` adds the tick and the green.
 */
export function showNotice(message: string, ok: boolean, ms: number = ok ? SUCCESS_MS : NOTICE_MS): void {
    hideDropToast();
    const toast = document.createElement('div');
    toast.id = DROP_TOAST_ID;
    toast.className = ok ? 'glt-drop-toast glt-drop-toast-ok' : 'glt-drop-toast glt-drop-toast-info';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    if (ok) {
        const mark = document.createElement('span');
        mark.className = 'glt-drop-toast-mark';
        mark.setAttribute('aria-hidden', 'true');
        mark.textContent = '✓';
        toast.appendChild(mark);
    }
    const text = document.createElement('span');
    text.className = 'glt-drop-toast-text';
    toast.appendChild(text);
    document.body.appendChild(toast);
    // Next frame: the slide-in runs from its starting position, and the words
    // arrive in a live region that already exists, which is what makes screen
    // readers announce them (a region inserted already filled is often skipped).
    requestAnimationFrame(() => {
        text.textContent = message;
        toast.classList.add('glt-drop-toast-in');
    });
    hideTimer = setTimeout(() => {
        toast.classList.remove('glt-drop-toast-in');
        removeTimer = setTimeout(() => toast.remove(), FADE_MS);
    }, ms);
}

/** Remove any notice at once, with its timers (a new drop, or the content script standing down). */
export function hideDropToast(): void {
    if (hideTimer) clearTimeout(hideTimer);
    if (removeTimer) clearTimeout(removeTimer);
    hideTimer = null;
    removeTimer = null;
    document.getElementById(DROP_TOAST_ID)?.remove();
}
