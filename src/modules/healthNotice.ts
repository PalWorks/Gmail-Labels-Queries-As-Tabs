// SPDX-License-Identifier: AGPL-3.0-only
/**
 * healthNotice.ts
 *
 * Says so in Gmail when a part of the extension stops working there (1.12.0,
 * owner's decision 2026-12-07, ADR-049). Until now a break showed only in the
 * Gmail integration card on the options page, which nobody opens while
 * wondering why their tab bar is empty.
 *
 * Only definite breaks, each once: a red notice with "Copy diagnostics" the
 * first time a component records one of the reasons below, and again only
 * after that component has worked in between. Left out on purpose:
 *  - a menu that was slow to open (`no-menu`), the address not read yet and
 *    the toolbar missing on a page that has none (Gmail's own settings):
 *    those happen on healthy accounts;
 *  - drops: a drop says what happened to it already (dropToast.ts);
 *  - a failed write: it has its own notice (contextNotice.ts);
 *  - sender icons outside the inbox, where a view of drafts has no senders.
 *
 * Which problems were told is kept in chrome.storage.local, per device, so a
 * reload does not repeat them. Nothing leaves the browser: the diagnostics
 * are copied for the user to paste wherever they choose (health.ts).
 */

import {
    formatDiagnostics,
    HealthReason,
    HealthStatus,
    IntegrationComponent,
    readIntegrationHealth,
    setHealthNotifier,
    HEALTH_NOTIFIED_KEY,
} from './health';
import { showNotice } from './notice';

export { HEALTH_NOTIFIED_KEY };

const MESSAGES: Partial<Record<IntegrationComponent, Partial<Record<HealthReason, string>>>> = {
    tabBar: {
        'no-settings': 'Your tabs could not be loaded. Reload Gmail to try again.',
    },
    labelMenu: {
        'no-label-name': 'Show as Tabs could not be added to Gmail’s label menu.',
        'no-model': 'Show as Tabs could not be added to Gmail’s label menu.',
        'clone-mismatch': 'Show as Tabs could not be added to Gmail’s label menu.',
    },
    senderIcons: {
        'no-sender': 'Sender icons can’t find who your emails are from.',
        'no-anchor': 'Sender icons can’t find where to go in your inbox rows.',
    },
};

/** The words for a break worth telling in Gmail, or null when it is not one. */
export function healthNoticeText(
    component: IntegrationComponent,
    status: HealthStatus,
    reason: HealthReason | undefined,
    hash: string
): string | null {
    if (status !== 'unavailable' || !reason) return null;
    if (component === 'senderIcons' && !/^#inbox(\/|$)/.test(hash || '#inbox')) return null;
    return MESSAGES[component]?.[reason] ?? null;
}

type Told = Partial<Record<IntegrationComponent, HealthReason>>;

function storageAvailable(): boolean {
    try {
        return typeof chrome !== 'undefined' && !!chrome.storage?.local && !!chrome.runtime?.id;
    } catch {
        return false;
    }
}

async function readTold(): Promise<Told> {
    if (!storageAvailable()) return {};
    try {
        const items = await chrome.storage.local.get(HEALTH_NOTIFIED_KEY);
        const raw = items?.[HEALTH_NOTIFIED_KEY];
        return raw && typeof raw === 'object' ? (raw as Told) : {};
    } catch {
        return {};
    }
}

async function writeTold(told: Told): Promise<void> {
    if (!storageAvailable()) return;
    try {
        await chrome.storage.local.set({ [HEALTH_NOTIFIED_KEY]: told });
    } catch {
        /* at worst the notice comes once more */
    }
}

/** Every read-change-write runs in turn, so two verdicts together cannot undo each other. */
let queue: Promise<void> = Promise.resolve();
function update(change: (told: Told) => Told | null): Promise<void> {
    const run = queue.then(async () => {
        const next = change(await readTold());
        if (next) await writeTold(next);
    });
    queue = run.catch(() => undefined);
    return run;
}

/** Copy the diagnostics for the user to paste, and say whether it worked. */
export async function copyDiagnostics(): Promise<void> {
    try {
        const version = chrome.runtime.getManifest().version;
        await navigator.clipboard.writeText(formatDiagnostics(await readIntegrationHealth(), version));
        showNotice('Diagnostics copied', 'ok');
    } catch {
        showNotice('Could not copy. Open Settings and use Copy diagnostics there.', 'error');
    }
}

/** Start telling; returns the teardown. */
export function installHealthNotices(getHash: () => string = () => window.location.hash): () => void {
    /** Told on this page already, so a burst of verdicts before storage answers shows one notice. */
    const shown = new Set<string>();
    setHealthNotifier((component, status, reason) => {
        if (status === 'active' || status === 'degraded') {
            shown.delete(component);
            update((told) => {
                if (!(component in told)) return null;
                const next = { ...told };
                delete next[component];
                return next;
            }).catch(() => undefined);
            return;
        }
        const text = healthNoticeText(component, status, reason, getHash());
        if (!text || !reason || shown.has(component)) return;
        shown.add(component);
        update((told) => {
            if (told[component] === reason) return null;
            showNotice(text, 'error', { action: { label: 'Copy diagnostics', run: () => void copyDiagnostics() } });
            return { ...told, [component]: reason };
        }).catch(() => {
            // Not shown after all: let a later verdict try again.
            shown.delete(component);
        });
    });
    return () => setHealthNotifier(null);
}

/** Test-only reset. */
export function resetHealthNoticesForTests(): void {
    queue = Promise.resolve();
    setHealthNotifier(null);
}
