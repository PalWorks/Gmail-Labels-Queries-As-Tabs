// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * healthNotice.test.ts
 *
 * A definite break says so in Gmail, once (1.12.0, ADR-049): which verdicts
 * count, that each is told once per problem, and told again only after the
 * component has worked in between.
 */

import { recordIntegrationHealth, resetHealthCache, healthKeyFor } from '../src/modules/health';
import {
    copyDiagnostics,
    HEALTH_NOTIFIED_KEY,
    healthNoticeText,
    installHealthNotices,
    resetHealthNoticesForTests,
} from '../src/modules/healthNotice';
import { hideNotice } from '../src/modules/notice';

let store: Record<string, unknown>;
let writeText: jest.Mock;

beforeEach(() => {
    store = {};
    resetHealthCache();
    resetHealthNoticesForTests();
    document.body.innerHTML = '';
    writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    (global as any).chrome = {
        runtime: { id: 'test', getManifest: () => ({ version: '1.12.0' }) },
        storage: {
            local: {
                get: jest.fn((keys: string | string[], cb?: (v: Record<string, unknown>) => void) => {
                    const list = Array.isArray(keys) ? keys : [keys];
                    const out: Record<string, unknown> = {};
                    for (const k of list) if (k in store) out[k] = store[k];
                    if (cb) cb(out);
                    return Promise.resolve(out);
                }),
                set: jest.fn((items: Record<string, unknown>, cb?: () => void) => {
                    Object.assign(store, items);
                    cb?.();
                    return Promise.resolve();
                }),
            },
        },
    };
});

afterEach(() => {
    hideNotice();
    resetHealthNoticesForTests();
});

async function settle(): Promise<void> {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
}

const shown = (): string | null =>
    document.getElementById('glt-drop-toast')?.querySelector('.glt-drop-toast-text')?.textContent ?? null;

describe('which verdicts are told', () => {
    test.each([
        ['tabBar', 'no-settings'],
        ['labelMenu', 'no-model'],
        ['labelMenu', 'clone-mismatch'],
        ['labelMenu', 'no-label-name'],
        ['senderIcons', 'no-sender'],
        ['senderIcons', 'no-anchor'],
    ] as const)('%s %s is told in the inbox', (component, reason) => {
        expect(healthNoticeText(component, 'unavailable', reason, '#inbox')).toBeTruthy();
    });

    test.each([
        ['tabBar', 'no-toolbar'],
        ['labelMenu', 'no-menu'],
        ['labelMenu', 'no-account'],
        ['labelMenu', 'write-failed'],
        ['dropToTab', 'no-drag-signal'],
        ['dropToTab', 'no-checkbox'],
    ] as const)('%s %s is not: a healthy account sees it, or something else says it', (component, reason) => {
        expect(healthNoticeText(component, 'unavailable', reason, '#inbox')).toBeNull();
    });

    test('sender icons outside the inbox are not told: a view of drafts has no senders', () => {
        expect(healthNoticeText('senderIcons', 'unavailable', 'no-sender', '#drafts')).toBeNull();
    });

    test('working, or working on a fallback, is never told', () => {
        expect(healthNoticeText('tabBar', 'active', undefined, '#inbox')).toBeNull();
        expect(healthNoticeText('senderIcons', 'degraded', 'fallback-rows', '#inbox')).toBeNull();
    });
});

describe('told once per problem', () => {
    test('a break shows a red notice with Copy diagnostics, and records it', async () => {
        installHealthNotices(() => '#inbox');
        recordIntegrationHealth('labelMenu', 'unavailable', 'no-model');
        await settle();
        const notice = document.getElementById('glt-drop-toast')!;
        expect(notice.classList.contains('glt-drop-toast-error')).toBe(true);
        expect(shown()).toBe('Show as Tabs could not be added to Gmail’s label menu.');
        expect(notice.querySelector('.glt-drop-toast-action')!.textContent).toBe('Copy diagnostics');
        expect(store[HEALTH_NOTIFIED_KEY]).toEqual({ labelMenu: 'no-model' });
    });

    test('the same problem after a reload is not told again', async () => {
        store[HEALTH_NOTIFIED_KEY] = { labelMenu: 'no-model' };
        installHealthNotices(() => '#inbox');
        recordIntegrationHealth('labelMenu', 'unavailable', 'no-model');
        await settle();
        expect(shown()).toBeNull();
    });

    test('working again clears it, so a later break is told again', async () => {
        store[HEALTH_NOTIFIED_KEY] = { labelMenu: 'no-model' };
        installHealthNotices(() => '#inbox');
        recordIntegrationHealth('labelMenu', 'active');
        await settle();
        expect(store[HEALTH_NOTIFIED_KEY]).toEqual({});
        recordIntegrationHealth('labelMenu', 'unavailable', 'no-model');
        await settle();
        expect(shown()).toBe('Show as Tabs could not be added to Gmail’s label menu.');
    });

    test('two components breaking together are both recorded, neither undoing the other', async () => {
        installHealthNotices(() => '#inbox');
        recordIntegrationHealth('labelMenu', 'unavailable', 'no-model');
        recordIntegrationHealth('senderIcons', 'unavailable', 'no-sender');
        await settle();
        expect(store[HEALTH_NOTIFIED_KEY]).toEqual({ labelMenu: 'no-model', senderIcons: 'no-sender' });
    });

    test('the health record is still written when the notice cannot be shown', async () => {
        installHealthNotices(() => '#inbox');
        const append = jest.spyOn(document.body, 'appendChild').mockImplementation(() => {
            throw new Error('no page to draw on');
        });
        recordIntegrationHealth('tabBar', 'unavailable', 'no-settings');
        await settle();
        append.mockRestore();
        expect(store[healthKeyFor('tabBar')]).toEqual(expect.objectContaining({ status: 'unavailable' }));
        // Not recorded as told, so the next verdict can still say it.
        expect(store[HEALTH_NOTIFIED_KEY]).toBeUndefined();
    });

    test('a break first seen outside the inbox is told once the inbox shows it again', async () => {
        let hash = '#label/Work';
        installHealthNotices(() => hash);
        recordIntegrationHealth('senderIcons', 'unavailable', 'no-sender');
        await settle();
        expect(shown()).toBeNull();
        hash = '#inbox';
        recordIntegrationHealth('senderIcons', 'unavailable', 'no-sender');
        await settle();
        expect(shown()).toBe('Sender icons can’t find who your emails are from.');
    });

    test('after the teardown nothing is told', async () => {
        const stop = installHealthNotices(() => '#inbox');
        stop();
        recordIntegrationHealth('labelMenu', 'unavailable', 'no-model');
        await settle();
        expect(shown()).toBeNull();
    });
});

describe('Copy diagnostics', () => {
    test('copies the diagnostic text and says so', async () => {
        await copyDiagnostics();
        expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Gmail Labels as Tabs 1.12.0'));
        await new Promise((r) => setTimeout(r, 40));
        expect(shown()).toBe('Diagnostics copied');
    });

    test('a refused clipboard says where else to find it', async () => {
        writeText.mockRejectedValue(new Error('denied'));
        await copyDiagnostics();
        expect(shown()).toMatch(/Open Settings/);
    });
});
