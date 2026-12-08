// SPDX-License-Identifier: AGPL-3.0-only
/**
 * dropTip.ts
 *
 * The first drop on a label tab says what else a drop can do (1.12.1, owner's
 * decision 2026-12-08). The default moved from "move" to "move it there, off
 * your other tabs", which takes labels off; someone who wanted the other
 * labels kept should find out on the first drop, not weeks later. So the
 * green notice for that first drop carries one more line and a Settings
 * button, and stays longer. Every later drop shows the usual short notice.
 *
 * Shown once per device: the flag lives in chrome.storage.local, like the
 * rating ask, and nothing about it leaves the browser.
 */

import type { DropAction } from '../utils/storage';
import { isExtensionContextAlive, catchChromeError } from './extensionContext';
import { OPEN_OPTIONS_PAGE_ACTION } from './messages';
import { showNotice } from './notice';
import { getUserEmail } from './state';

export const DROP_TIP_KEY = 'dropTipShown';
/** Long enough to read two short lines and reach the button. */
export const DROP_TIP_MS = 12000;

/** The words, by what the drop just did. The name is user data and only ever reaches textContent. */
export function dropTipText(action: DropAction, name: string, moved: boolean): string {
    if (action === 'replace') {
        return `Moved to ${name} and off your other tabs. You can also keep its other labels, or only add this one.`;
    }
    if (action === 'move') {
        return `Moved to ${name}. You can also take it off your other tabs, or only add this label.`;
    }
    return `${moved ? 'Moved' : 'Added'} to ${name}. A drop can also move it there instead.`;
}

let shownHere = false;

/**
 * True the first time it is asked on this device, and from then on false. The
 * flag is written before answering, so two drops in quick succession, or two
 * Gmail tabs, show it once. Without storage it answers once per page.
 */
export async function takeDropTip(): Promise<boolean> {
    if (shownHere) return false;
    shownHere = true;
    if (!isExtensionContextAlive()) return false;
    try {
        const items = await chrome.storage.local.get(DROP_TIP_KEY);
        if (items?.[DROP_TIP_KEY]) return false;
        await chrome.storage.local.set({ [DROP_TIP_KEY]: Date.now() });
        return true;
    } catch {
        // Storage went away (the extension was updated under the page): no tip.
        return false;
    }
}

/** Open Settings on this Gmail account, where the drop setting is. */
function openSettings(): void {
    if (!isExtensionContextAlive()) return;
    const account = getUserEmail();
    try {
        catchChromeError(
            chrome.runtime.sendMessage({ action: OPEN_OPTIONS_PAGE_ACTION, ...(account ? { account } : {}) }),
            (e) => console.error('Gmail Tabs: could not open Settings from the drop tip', e)
        );
    } catch (e: unknown) {
        console.error('Gmail Tabs: could not open Settings from the drop tip', e);
    }
}

/** Show the first-drop notice in place of the usual one. */
export function showDropTip(action: DropAction, name: string, moved: boolean): void {
    showNotice(dropTipText(action, name, moved), 'ok', {
        ms: DROP_TIP_MS,
        action: { label: 'Settings', run: openSettings },
    });
}

/** Tests only: forget that the tip was shown on this page. */
export function resetDropTipForTests(): void {
    shownHere = false;
}
