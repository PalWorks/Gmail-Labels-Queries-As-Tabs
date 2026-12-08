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
 * rating ask, and nothing about it leaves the browser. Two Gmail tabs
 * dropping at the same moment could each show it once; that is harmless.
 */

import type { DropAction } from '../utils/storage';
import { isExtensionContextAlive, catchChromeError, isContextInvalidatedError } from './extensionContext';
import { reportSettingsWriteFailure } from './modals/contextNotice';
import { OPEN_OPTIONS_PAGE_ACTION } from './messages';
import { showNotice } from './notice';
import { getUserEmail } from './state';

export const DROP_TIP_KEY = 'dropTipShown';
/** Long enough to read two short lines and reach the button. */
export const DROP_TIP_MS = 12000;

/**
 * The words, by what the drop just did: what happened, then the one other
 * choice most people would want, and where to make it. The name is user data
 * and only ever reaches textContent.
 */
export function dropTipText(action: DropAction, name: string): string {
    if (action === 'replace') {
        return `Moved to ${name} and removed from your other tabs. To keep it on them too, change this in Settings.`;
    }
    if (action === 'move') {
        return `Moved to ${name}. It keeps its other labels. To remove it from your other tabs, change this in Settings.`;
    }
    return `Added to ${name}. It stays where it was. To move it instead, change this in Settings.`;
}

let shownHere = false;

/**
 * True the first time it is asked on this device, and from then on false. The
 * flag is written before answering, so later drops, here or in another Gmail
 * tab, do not show it again. Without storage it answers once per page.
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

/** What "Open Settings" says when Chrome will not open it: never silence (AGENTS.md 19). */
export const OPEN_SETTINGS_FAILED = "Couldn't open Settings. Use the extension's icon in Chrome's toolbar.";

/** A dead context gets the reload notice (AGENTS.md 14); anything else, the red notice. */
function openSettingsFailed(e: unknown): void {
    if (isContextInvalidatedError(e)) reportSettingsWriteFailure(e);
    else {
        console.error('Gmail Tabs: could not open Settings from the drop tip', e);
        showNotice(OPEN_SETTINGS_FAILED, 'error');
    }
}

/** Open Settings on this Gmail account, where the drop setting is. */
function openSettings(): void {
    if (!isExtensionContextAlive()) {
        openSettingsFailed(new Error('Extension context invalidated.'));
        return;
    }
    const account = getUserEmail();
    try {
        catchChromeError(
            chrome.runtime.sendMessage({ action: OPEN_OPTIONS_PAGE_ACTION, ...(account ? { account } : {}) }),
            openSettingsFailed
        );
    } catch (e: unknown) {
        openSettingsFailed(e);
    }
}

/** Show the first-drop notice in place of the usual one. */
export function showDropTip(action: DropAction, name: string): void {
    showNotice(dropTipText(action, name), 'ok', {
        ms: DROP_TIP_MS,
        action: { label: 'Open Settings', run: openSettings },
    });
}

/** Tests only: forget that the tip was shown on this page. */
export function resetDropTipForTests(): void {
    shownHere = false;
}
