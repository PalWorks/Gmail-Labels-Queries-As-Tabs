// SPDX-License-Identifier: AGPL-3.0-only
/**
 * dropToast.ts
 *
 * What a drop on a tab says when it is done (dropToTab.ts). Asked for by the
 * owner on 2026-12-04, after a user saw Gmail's "Label as" menu instead of a
 * result: the drop should land without further interaction and say so. From
 * 1.12.0 no drop ends in silence (ADR-049): a drop on a tab that cannot take
 * one, or a drag Gmail did not signal, says so too.
 *
 * Green when the conversation was labelled, moved or starred. Grey when
 * nothing changed for a reason that is not a fault (other conversations
 * ticked, the list redrawn, a click that cut the drop short). Red when something failed or
 * cannot be done, saying why in words a user can act on. Gmail's own
 * confirmation, with its Undo, still appears at the bottom left; this never
 * offers an Undo of its own.
 *
 * The element and its timing are notice.ts's.
 */

import type { DropOutcome } from './dropToTab';
import { copyDiagnostics } from './healthNotice';
import { hideNotice, NOTICE_ID, NoticeKind, showNotice, SUCCESS_MS as OK_MS, INFO_MS, ERROR_MS } from './notice';

export const DROP_TOAST_ID = NOTICE_ID;
/** How long a success, a "nothing changed" and a failure stay, in ms. */
export const SUCCESS_MS = OK_MS;
export const NOTICE_MS = INFO_MS;
export const FAILURE_MS = ERROR_MS;

/** The words for an outcome. The name is user data: it only ever reaches textContent. */
export function toastText(outcome: DropOutcome, name: string): string {
    switch (outcome) {
        case 'labelled':
            return `Added to ${name}`;
        case 'moved':
            return `Moved to ${name}`;
        case 'already':
            return `Already in ${name}`;
        case 'starred':
            return 'Starred';
        case 'already-starred':
            return 'Already starred';
        case 'ambiguous-selection':
            return 'Nothing changed: other conversations are ticked. Tick this one too, or untick the others, then drop again.';
        case 'changed':
            return 'Nothing changed: the list updated as you dropped. Please drop again.';
        case 'not-a-label':
            return `Nothing changed: emails can't be dropped on ${name}. Drop on a label tab.`;
        case 'no-drag':
            return "Nothing changed: Gmail didn't start a drag. Use Gmail's Move to, or try again.";
        case 'missing-label':
            return `Nothing changed: Gmail has no label called ${name}. It may have been renamed.`;
        case 'duplicate-label':
            return `Nothing changed: two labels are called ${name}. Use Gmail's Labels button for this one.`;
        case 'interrupted':
            return `Nothing changed: a click interrupted the move to ${name}. Drop it again.`;
        case 'failed':
            return "Nothing changed: Gmail didn't respond. Try again, or use Gmail's Labels button.";
    }
}

/** Which kind of notice an outcome is. */
export function toastKind(outcome: DropOutcome): NoticeKind {
    switch (outcome) {
        case 'labelled':
        case 'moved':
        case 'already':
        case 'starred':
        case 'already-starred':
            return 'ok';
        case 'ambiguous-selection':
        case 'changed':
        case 'interrupted':
            return 'info';
        default:
            return 'error';
    }
}

/** Show the notice for a finished drop. */
export function showDropToast(outcome: DropOutcome, name: string): void {
    // A failure carries what was recorded about it (1.12.4): the copied text
    // says which step Gmail did not answer, which the words alone cannot.
    const opts =
        outcome === 'failed' ? { action: { label: 'Copy diagnostics', run: () => void copyDiagnostics() } } : {};
    showNotice(toastText(outcome, name), toastKind(outcome), opts);
}

/** Remove any notice at once, with its timers (a new drop, or the content script standing down). */
export function hideDropToast(): void {
    hideNotice();
}
