// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * settingsOps.test.ts
 *
 * The concurrency layer: the pure `applyOp` reducer, the optimistic local
 * write path, and the per-account serialization the service worker uses.
 *
 * These tests exist because the old write path lost data. Every assertion
 * here maps to a way that happened.
 */

import {
    Settings,
    SettingsOp,
    Tab,
    Rule,
    applyOp,
    mutateLocally,
    mutateSettings,
    createMutationQueue,
    getSettings,
    addTab,
    updateTab,
    updateTabOrder,
    removeTab,
    patchRule,
    describeWriteFailure,
    QUOTA_WRITE_FAILURE_MESSAGE,
    GENERIC_WRITE_FAILURE_MESSAGE,
} from '../src/utils/storage';

// The rule ops, through the one write path. The wrappers of the same names
// were only ever called from tests and were removed in the 1.10.0 audit.
import { installAsyncChrome } from './helpers/storageMock';

const ACCOUNT = 'user@gmail.com';
const KEY = `account_${ACCOUNT}`;

function tab(id: string, value = id): Tab {
    return { id, title: id, type: 'label', value };
}

function baseSettings(tabs: Tab[] = [], rules: Rule[] = []): Settings {
    return {
        tabs,
        rules,
        theme: 'light',
        showUnreadCount: true,
        senderIcons: false,
        senderIconsFavicons: false,
        senderIconsDomain: true,
        senderIconsMailbox: 'initial',
        rev: 0,
    };
}

// ---------------------------------------------------------------------------
// applyOp: pure reducer
// ---------------------------------------------------------------------------

describe('applyOp', () => {
    test('a sender icon change records that the user chose (ADR-045), other prefs do not', () => {
        const current = baseSettings();
        expect(applyOp(current, { kind: 'setPrefs', prefs: { senderIcons: false } }).senderIconsChoice).toBe(true);
        expect(
            applyOp(current, { kind: 'setPrefs', prefs: { senderIconsMailbox: 'provider' } }).senderIconsChoice
        ).toBe(true);
        expect(
            applyOp(current, { kind: 'setPrefs', prefs: { showUnreadCount: false } }).senderIconsChoice
        ).toBeUndefined();
    });

    test('recording the sender icon choice is idempotent', () => {
        const op = { kind: 'setPrefs' as const, prefs: { senderIcons: false } };
        const once = applyOp(baseSettings(), op);
        expect(applyOp(once, op)).toEqual(once);
    });

    test('never mutates its input', () => {
        const current = baseSettings([tab('a')], [{ tabId: 'a', action: 'trash', daysOld: 30, enabled: true }]);
        const snapshot = JSON.parse(JSON.stringify(current));

        applyOp(current, { kind: 'addTab', tab: tab('b') });
        applyOp(current, { kind: 'removeTab', tabId: 'a' });
        applyOp(current, { kind: 'reorderTabs', order: ['a'] });
        applyOp(current, { kind: 'updateTab', tabId: 'a', updates: { title: 'x' } });
        applyOp(current, { kind: 'upsertRule', rule: { tabId: 'a', action: 'archive', daysOld: 1, enabled: false } });

        expect(current).toEqual(snapshot);
    });

    test('returns the same reference when the op changes nothing', () => {
        const current = baseSettings([tab('a')]);
        expect(applyOp(current, { kind: 'addTab', tab: tab('a') })).toBe(current);
        expect(applyOp(current, { kind: 'removeTab', tabId: 'gone' })).toBe(current);
        expect(applyOp(current, { kind: 'updateTab', tabId: 'gone', updates: {} })).toBe(current);
        expect(applyOp(current, { kind: 'removeRule', tabId: 'gone' })).toBe(current);
        expect(applyOp(current, { kind: 'updateRule', tabId: 'gone', updates: {} })).toBe(current);
    });

    test('addTab dedupes on value, as it always has', () => {
        const current = baseSettings([tab('a', 'Work')]);
        const next = applyOp(current, { kind: 'addTab', tab: tab('b', 'Work') });
        expect(next).toBe(current);
    });

    test('addTab dedupes on id, so a re-applied op is not a duplicate', () => {
        const current = baseSettings([tab('a', 'Work')]);
        const once = applyOp(current, { kind: 'addTab', tab: tab('b', 'Personal') });
        const twice = applyOp(once, { kind: 'addTab', tab: tab('b', 'Personal') });
        expect(twice.tabs).toHaveLength(2);
    });

    test('removeTab also removes the rule that pointed at the tab', () => {
        const current = baseSettings(
            [tab('a'), tab('b')],
            [
                { tabId: 'a', action: 'trash', daysOld: 30, enabled: true },
                { tabId: 'b', action: 'archive', daysOld: 60, enabled: true },
            ]
        );
        const next = applyOp(current, { kind: 'removeTab', tabId: 'a' });
        expect(next.tabs.map((t) => t.id)).toEqual(['b']);
        expect(next.rules.map((r) => r.tabId)).toEqual(['b']);
    });

    test('merge strips rev so a stale whole-object patch cannot rewind it', () => {
        const current = { ...baseSettings([tab('a')]), rev: 7 };
        const next = applyOp(current, {
            kind: 'merge',
            patch: { rev: 2, showUnreadCount: false } as Partial<Settings>,
        });
        expect(next.rev).toBe(7);
        expect(next.showUnreadCount).toBe(false);
    });

    test('updateTab cannot change a tab id', () => {
        const current = baseSettings([tab('a')]);
        const next = applyOp(current, {
            kind: 'updateTab',
            tabId: 'a',
            updates: { id: 'hijacked', title: 'New' } as Partial<Tab>,
        });
        expect(next.tabs[0].id).toBe('a');
        expect(next.tabs[0].title).toBe('New');
    });

    describe('reorderTabs', () => {
        test('reorders by id', () => {
            const current = baseSettings([tab('a'), tab('b'), tab('c')]);
            const next = applyOp(current, { kind: 'reorderTabs', order: ['c', 'a', 'b'] });
            expect(next.tabs.map((t) => t.id)).toEqual(['c', 'a', 'b']);
        });

        test('keeps a tab the caller never saw', () => {
            // This is the data-loss reproduction: the options page rendered
            // three tabs, a Gmail tab added a fourth, and the drag used to
            // write the three-tab array straight over the top.
            const current = baseSettings([tab('a'), tab('b'), tab('c'), tab('added-elsewhere')]);
            const next = applyOp(current, { kind: 'reorderTabs', order: ['c', 'b', 'a'] });
            expect(next.tabs.map((t) => t.id)).toEqual(['c', 'b', 'a', 'added-elsewhere']);
        });

        test('ignores an id that has since been deleted', () => {
            const current = baseSettings([tab('a'), tab('b')]);
            const next = applyOp(current, { kind: 'reorderTabs', order: ['b', 'deleted', 'a'] });
            expect(next.tabs.map((t) => t.id)).toEqual(['b', 'a']);
        });

        test('unseen tabs keep their relative order', () => {
            const current = baseSettings([tab('a'), tab('x'), tab('b'), tab('y')]);
            const next = applyOp(current, { kind: 'reorderTabs', order: ['b', 'a'] });
            expect(next.tabs.map((t) => t.id)).toEqual(['b', 'a', 'x', 'y']);
        });
    });

    test('addRule leaves an existing rule alone, upsertRule replaces it', () => {
        const current = baseSettings([tab('a')], [{ tabId: 'a', action: 'trash', daysOld: 30, enabled: true }]);
        const added = applyOp(current, {
            kind: 'addRule',
            rule: { tabId: 'a', action: 'archive', daysOld: 1, enabled: false },
        });
        expect(added).toBe(current);

        const upserted = applyOp(current, {
            kind: 'upsertRule',
            rule: { tabId: 'a', action: 'archive', daysOld: 1, enabled: false },
        });
        expect(upserted.rules[0].action).toBe('archive');
    });

    test('applyTemplate replaces the rule wholesale so a stale targetLabel cannot linger', () => {
        const current = baseSettings(
            [tab('a', 'Receipts')],
            [{ tabId: 'a', action: 'moveToLabel', daysOld: 30, enabled: true, targetLabel: 'Old/Receipts' }]
        );
        const next = applyOp(current, {
            kind: 'applyTemplate',
            tab: tab('a', 'Receipts'),
            rule: { tabId: 'a', action: 'trash', daysOld: 90, enabled: true },
        });
        expect(next.rules[0]).toEqual({ tabId: 'a', action: 'trash', daysOld: 90, enabled: true });
        expect(next.rules[0].targetLabel).toBeUndefined();
    });

    test('throws on an op kind it does not know', () => {
        // An op crosses a message boundary, so a Gmail tab running an older
        // build can hand a just-updated worker a kind it has never seen.
        // Falling off the switch used to return undefined, and the write path
        // would then spread that over the account and erase it.
        const current = baseSettings([tab('a')]);
        expect(() => applyOp(current, { kind: 'from-the-future' } as never)).toThrow(/Unknown settings op/);
    });

    test('applyTemplate reuses a tab matched by value rather than making a twin', () => {
        const current = baseSettings([tab('existing', 'Receipts')]);
        const next = applyOp(current, {
            kind: 'applyTemplate',
            tab: tab('fresh-uuid', 'Receipts'),
            rule: { tabId: 'fresh-uuid', action: 'trash', daysOld: 90, enabled: true },
        });
        expect(next.tabs).toHaveLength(1);
        expect(next.rules[0].tabId).toBe('existing');
    });
});

// ---------------------------------------------------------------------------
// Write path
// ---------------------------------------------------------------------------

describe('write path', () => {
    let sync: Record<string, unknown>;

    beforeEach(() => {
        ({ sync } = installAsyncChrome({ latencyTurns: 2 }));
    });

    test('bumps rev on every write', async () => {
        const first = await mutateLocally(ACCOUNT, { kind: 'addTab', tab: tab('a') });
        expect(first.rev).toBe(1);
        const second = await mutateLocally(ACCOUNT, { kind: 'addTab', tab: tab('b') });
        expect(second.rev).toBe(2);
    });

    test('does not write at all when the op is a no-op', async () => {
        await mutateLocally(ACCOUNT, { kind: 'addTab', tab: tab('a') });
        const setMock = (global as any).chrome.storage.sync.set as jest.Mock;
        setMock.mockClear();

        const result = await mutateLocally(ACCOUNT, { kind: 'removeTab', tabId: 'not-there' });
        expect(setMock).not.toHaveBeenCalled();
        expect(result.rev).toBe(1);
    });

    test('gives up with a clear error when the value keeps changing underneath', async () => {
        await mutateLocally(ACCOUNT, { kind: 'addTab', tab: tab('a') });

        // Bump rev behind mutateLocally's back on every read, so its
        // pre-write verification can never match.
        const area = (global as any).chrome.storage.sync;
        const realGet = area.get;
        let reads = 0;
        area.get = jest.fn((keys: any, cb: any) => {
            realGet(keys, (items: Record<string, any>) => {
                reads++;
                if (reads % 2 === 0 && items[KEY]) {
                    (sync[KEY] as Settings).rev = ((sync[KEY] as Settings).rev ?? 0) + 1;
                }
                cb(items);
            });
        });

        await expect(mutateLocally(ACCOUNT, { kind: 'addTab', tab: tab('b') })).rejects.toThrow(
            /changed while saving/i
        );
        area.get = realGet;
    });

    test('refuses to write anything that is not a settings object', async () => {
        await mutateLocally(ACCOUNT, { kind: 'addTab', tab: tab('a') });
        await expect(mutateLocally(ACCOUNT, { kind: 'bogus' } as never)).rejects.toThrow();

        // Critically, the account survives intact.
        const settings = await getSettings(ACCOUNT);
        expect(settings.tabs.map((t) => t.id)).toContain('a');
    });

    test('an op applied twice leaves the same result as once', async () => {
        const op = { kind: 'addTab', tab: tab('a') } as const;
        await mutateLocally(ACCOUNT, op);
        await mutateLocally(ACCOUNT, op);
        const settings = await getSettings(ACCOUNT);
        expect(settings.tabs.filter((t) => t.id === 'a')).toHaveLength(1);
    });
});

// ---------------------------------------------------------------------------
// Serialization, which is what the service worker gives us
// ---------------------------------------------------------------------------

describe('concurrent writers', () => {
    beforeEach(() => {
        installAsyncChrome({ latencyTurns: 2 });
    });

    test('unserialized concurrent adds lose one of them', async () => {
        // Not a wish, a demonstration: this is what every surface did before
        // v1.5, and why the queue below exists.
        await Promise.all([
            mutateLocally(ACCOUNT, { kind: 'addTab', tab: tab('from-gmail') }),
            mutateLocally(ACCOUNT, { kind: 'addTab', tab: tab('from-options') }),
        ]).catch(() => undefined);

        const settings = await getSettings(ACCOUNT);
        // Defaults are two tabs; a clean run would leave four.
        expect(settings.tabs.length).toBeLessThan(4);
    });

    test('the queue keeps both concurrent adds', async () => {
        const queue = createMutationQueue();
        await Promise.all([
            queue(ACCOUNT, { kind: 'addTab', tab: tab('from-gmail') }),
            queue(ACCOUNT, { kind: 'addTab', tab: tab('from-options') }),
        ]);

        const settings = await getSettings(ACCOUNT);
        expect(settings.tabs.map((t) => t.id)).toEqual(
            expect.arrayContaining(['default-inbox', 'default-sent', 'from-gmail', 'from-options'])
        );
    });

    test('a reorder racing an add keeps the added tab', async () => {
        const queue = createMutationQueue();
        await queue(ACCOUNT, { kind: 'addTab', tab: tab('a') });
        await queue(ACCOUNT, { kind: 'addTab', tab: tab('b') });

        const stale = await getSettings(ACCOUNT);
        const staleOrder = stale.tabs.map((t) => t.id).reverse();

        await Promise.all([
            queue(ACCOUNT, { kind: 'addTab', tab: tab('added-during-drag') }),
            queue(ACCOUNT, { kind: 'reorderTabs', order: staleOrder }),
        ]);

        const settings = await getSettings(ACCOUNT);
        expect(settings.tabs.map((t) => t.id)).toContain('added-during-drag');
    });

    test('ten interleaved writers all land', async () => {
        const queue = createMutationQueue();
        await Promise.all(Array.from({ length: 10 }, (_, i) => queue(ACCOUNT, { kind: 'addTab', tab: tab(`t${i}`) })));

        const settings = await getSettings(ACCOUNT);
        for (let i = 0; i < 10; i++) {
            expect(settings.tabs.map((t) => t.id)).toContain(`t${i}`);
        }
        expect(settings.rev).toBe(10);
    });

    test('one failing mutation does not strand the ones queued behind it', async () => {
        const queue = createMutationQueue();
        const area = (global as any).chrome.storage.sync;
        const realSet = area.set;

        let failNext = true;
        area.set = jest.fn((items: any, cb: any) => {
            if (failNext) {
                failNext = false;
                (global as any).chrome.runtime.lastError = { message: 'quota exceeded' };
                cb();
                (global as any).chrome.runtime.lastError = null;
                return;
            }
            realSet(items, cb);
        });

        const results = await Promise.allSettled([
            queue(ACCOUNT, { kind: 'addTab', tab: tab('doomed') }),
            queue(ACCOUNT, { kind: 'addTab', tab: tab('survivor') }),
        ]);

        area.set = realSet;
        expect(results[0].status).toBe('rejected');
        expect(results[1].status).toBe('fulfilled');

        const settings = await getSettings(ACCOUNT);
        expect(settings.tabs.map((t) => t.id)).toContain('survivor');
    });
});

// ---------------------------------------------------------------------------
// Service-worker routing
// ---------------------------------------------------------------------------

describe('mutateSettings routing', () => {
    beforeEach(() => {
        installAsyncChrome({ latencyTurns: 1 });
    });

    test('uses the service worker when it answers', async () => {
        const settings = { ...baseSettings([tab('from-worker')]), rev: 9 };
        const sendMessage = jest.fn().mockResolvedValue({ ok: true, settings });
        (global as any).chrome.runtime.sendMessage = sendMessage;

        const result = await mutateSettings(ACCOUNT, { kind: 'addTab', tab: tab('a') });

        expect(sendMessage).toHaveBeenCalledWith({
            action: 'MUTATE_SETTINGS',
            accountId: ACCOUNT,
            op: { kind: 'addTab', tab: tab('a') },
        });
        expect(result.rev).toBe(9);
        // The worker did the write; this context must not have written too.
        expect((global as any).chrome.storage.sync.set).not.toHaveBeenCalled();
    });

    test('falls back locally when sendMessage is not promise-shaped', async () => {
        (global as any).chrome.runtime.sendMessage = jest.fn(() => undefined);
        const result = await mutateSettings(ACCOUNT, { kind: 'addTab', tab: tab('a') });
        expect(result.tabs.map((t) => t.id)).toContain('a');
    });

    test('falls back locally when there is no listener', async () => {
        (global as any).chrome.runtime.sendMessage = jest
            .fn()
            .mockRejectedValue(new Error('Could not establish connection'));
        const result = await mutateSettings(ACCOUNT, { kind: 'addTab', tab: tab('a') });
        expect(result.tabs.map((t) => t.id)).toContain('a');
    });

    test('falls back locally when the worker reports failure', async () => {
        (global as any).chrome.runtime.sendMessage = jest.fn().mockResolvedValue({ ok: false, error: 'boom' });
        const result = await mutateSettings(ACCOUNT, { kind: 'addTab', tab: tab('a') });
        expect(result.tabs.map((t) => t.id)).toContain('a');
    });

    test('falls back locally when sendMessage throws synchronously', async () => {
        (global as any).chrome.runtime.sendMessage = jest.fn(() => {
            throw new Error('Extension context invalidated');
        });
        const result = await mutateSettings(ACCOUNT, { kind: 'addTab', tab: tab('a') });
        expect(result.tabs.map((t) => t.id)).toContain('a');
    });

    test('a lost worker response cannot duplicate the tab', async () => {
        // The worker applied the op, then its reply was dropped. The caller
        // falls back and applies the same op again.
        const workerSide = createMutationQueue();
        (global as any).chrome.runtime.sendMessage = jest.fn(async (msg: any) => {
            await workerSide(msg.accountId, msg.op);
            throw new Error('The message port closed before a response was received.');
        });

        const op = { kind: 'addTab', tab: tab('a') } as const;
        await mutateSettings(ACCOUNT, op);

        const settings = await getSettings(ACCOUNT);
        expect(settings.tabs.filter((t) => t.id === 'a')).toHaveLength(1);
    });
});

// ---------------------------------------------------------------------------
// Local writes take turns under a lock (pre-release review, 2026-12-09)
// ---------------------------------------------------------------------------

describe('local writes take turns under one lock per account', () => {
    beforeEach(() => {
        installAsyncChrome({ latencyTurns: 1 });
    });
    afterEach(() => {
        delete (globalThis.navigator as any).locks;
    });

    test('two tabs writing at once both keep their change', async () => {
        // A minimal Web Locks stand-in: one holder per name, the rest wait in order.
        const tails = new Map<string, Promise<unknown>>();
        const request = jest.fn((name: string, _opts: unknown, run: () => Promise<unknown>) => {
            const prev = tails.get(name) ?? Promise.resolve();
            const next = prev.then(run, run);
            tails.set(
                name,
                next.catch(() => {})
            );
            return next;
        });
        Object.defineProperty(globalThis.navigator, 'locks', { value: { request }, configurable: true });

        await Promise.all([
            mutateLocally(ACCOUNT, { kind: 'addTab', tab: tab('a') }),
            mutateLocally(ACCOUNT, { kind: 'addTab', tab: tab('b') }),
        ]);

        const ids = (await getSettings(ACCOUNT)).tabs.map((t) => t.id);
        expect(ids).toEqual(expect.arrayContaining(['a', 'b']));
        expect(request).toHaveBeenCalledWith(`glt-settings:${ACCOUNT}`, expect.any(Object), expect.any(Function));
    });

    test('a lock held for ever by someone else does not stop the write', async () => {
        jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
        try {
            const request = jest.fn((_name: string, opts: { signal?: AbortSignal }) => {
                return new Promise((_resolve, reject) => {
                    opts.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
                });
            });
            Object.defineProperty(globalThis.navigator, 'locks', { value: { request }, configurable: true });
            const timeoutSpy = jest.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
                const c = new AbortController();
                setTimeout(() => c.abort(), 3000);
                return c.signal;
            });
            const write = mutateLocally(ACCOUNT, { kind: 'addTab', tab: tab('d') });
            await jest.advanceTimersByTimeAsync(3100);
            await write;
            timeoutSpy.mockRestore();
            expect((await getSettings(ACCOUNT)).tabs.map((t) => t.id)).toContain('d');
        } finally {
            jest.useRealTimers();
        }
    });

    test('without the Web Locks API it still writes', async () => {
        await mutateLocally(ACCOUNT, { kind: 'addTab', tab: tab('c') });
        expect((await getSettings(ACCOUNT)).tabs.map((t) => t.id)).toContain('c');
    });
});

// ---------------------------------------------------------------------------
// Taking a colour off a tab (reported 2026-12-08)
// ---------------------------------------------------------------------------

describe('updateTab clears a colour across the message boundary', () => {
    beforeEach(() => {
        installAsyncChrome({ latencyTurns: 1 });
    });

    test('"no color" reaches the worker and takes the colour off', async () => {
        await addTab(ACCOUNT, 'Work', 'Work', 'label');
        const id = (await getSettings(ACCOUNT)).tabs.find((t) => t.value === 'Work')!.id;
        // The worker side, reached the way Chrome delivers a message: as JSON,
        // which drops a field set to undefined.
        const workerSide = createMutationQueue();
        (global as any).chrome.runtime.sendMessage = jest.fn(async (msg: any) => {
            const delivered = JSON.parse(JSON.stringify(msg));
            return { ok: true, settings: await workerSide(delivered.accountId, delivered.op) };
        });

        await updateTab(ACCOUNT, id, { color: 'red' });
        expect((await getSettings(ACCOUNT)).tabs.find((t) => t.id === id)!.color).toBe('red');
        await updateTab(ACCOUNT, id, { color: undefined });
        const after = (await getSettings(ACCOUNT)).tabs.find((t) => t.id === id)!;
        expect(after.color).toBeUndefined();
        expect('color' in after).toBe(false);
        expect(after.title).toBe('Work');
    });

    test('clearing is idempotent and never touches the id', () => {
        const current = baseSettings([{ ...tab('a'), color: 'blue' }]);
        const op: SettingsOp = { kind: 'updateTab', tabId: 'a', updates: {}, clear: ['color'] };
        const once = applyOp(current, op);
        const twice = applyOp(once, op);
        expect(once.tabs[0]).toEqual({ id: 'a', title: 'a', type: 'label', value: 'a' });
        expect(twice.tabs[0]).toEqual(once.tabs[0]);
    });

    test('choosing a drop setting marks it as a choice', () => {
        const next = applyOp(baseSettings(), { kind: 'setPrefs', prefs: { dropAction: 'move' } });
        expect(next.dropActionChoice).toBe(true);
        const other = applyOp(baseSettings(), { kind: 'setPrefs', prefs: { tabColorStyle: 'outline' } });
        expect(other.dropActionChoice).toBeUndefined();
    });

    test('the tab bar layout is a plain, repeatable preference (1.12.3)', () => {
        const op: SettingsOp = { kind: 'setPrefs', prefs: { tabBarLayout: 'scroll' } };
        const once = applyOp(baseSettings(), op);
        expect(once.tabBarLayout).toBe('scroll');
        expect(applyOp(once, op)).toEqual(once);
        expect(once.tabs).toEqual(baseSettings().tabs);
        expect(once.dropActionChoice).toBeUndefined();
        expect(once.senderIconsChoice).toBeUndefined();
    });
});

// ---------------------------------------------------------------------------
// The end-to-end reproduction from the plan
// ---------------------------------------------------------------------------

describe('the stale-reorder reproduction', () => {
    beforeEach(() => {
        installAsyncChrome({ latencyTurns: 1 });
    });

    test('a drag in the options page no longer deletes a tab added in Gmail', async () => {
        // 1. The options page loads and renders what exists.
        await addTab(ACCOUNT, 'Work', 'Work');
        await addTab(ACCOUNT, 'Personal', 'Personal');
        const asRenderedByOptions = (await getSettings(ACCOUNT)).tabs;

        // 2. A Gmail tab adds one the options page will never see.
        await addTab(ACCOUNT, 'Receipts', 'Receipts');

        // 3. The user drags in the options page, which still holds the old list.
        const dragged = [...asRenderedByOptions].reverse();
        await updateTabOrder(ACCOUNT, dragged);

        const after = await getSettings(ACCOUNT);
        expect(after.tabs.map((t) => t.value)).toContain('Receipts');
        expect(after.tabs).toHaveLength(asRenderedByOptions.length + 1);
    });

    test('removing a tab takes its rule with it', async () => {
        await addTab(ACCOUNT, 'Work', 'Work');
        const { tabs } = await getSettings(ACCOUNT);
        const work = tabs.find((t) => t.value === 'Work')!;

        const { mutateSettings: mutate } = await import('../src/utils/storage');
        await mutate(ACCOUNT, {
            kind: 'upsertRule',
            rule: { tabId: work.id, action: 'trash', daysOld: 30, enabled: true },
        });

        await removeTab(ACCOUNT, work.id);

        const after = await getSettings(ACCOUNT);
        expect(after.rules.find((r) => r.tabId === work.id)).toBeUndefined();
    });
});

// ---------------------------------------------------------------------------
// Input guards
// ---------------------------------------------------------------------------

describe('mutateSettings input guards', () => {
    beforeEach(() => {
        installAsyncChrome({ latencyTurns: 1 });
    });

    test('refuses an empty account id rather than writing to `account_`', async () => {
        await expect(mutateSettings('', { kind: 'addTab', tab: tab('a') })).rejects.toThrow(/account id/i);
        const { getAllAccounts } = await import('../src/utils/storage');
        expect(await getAllAccounts()).toEqual([]);
    });
});

// ---------------------------------------------------------------------------
// patchRule: only the changed fields cross the queue
// ---------------------------------------------------------------------------

describe('patchRule', () => {
    const defaults: Rule = { tabId: 'a', action: 'trash', daysOld: 30, enabled: false };

    test('creates the rule from its defaults when the tab has none', () => {
        const current = baseSettings([tab('a')]);
        const next = applyOp(current, { kind: 'patchRule', tabId: 'a', updates: { daysOld: 7 }, defaults });
        expect(next.rules).toEqual([{ tabId: 'a', action: 'trash', daysOld: 7, enabled: false }]);
    });

    test('merges into the rule storage holds, keeping every field it was not given', () => {
        const current = baseSettings(
            [tab('a')],
            [{ tabId: 'a', action: 'moveToLabel', daysOld: 30, enabled: true, targetLabel: 'Old' }]
        );
        const next = applyOp(current, { kind: 'patchRule', tabId: 'a', updates: { daysOld: 5 }, defaults });
        expect(next.rules[0]).toEqual({
            tabId: 'a',
            action: 'moveToLabel',
            daysOld: 5,
            enabled: true,
            targetLabel: 'Old',
        });
    });

    test('returns the same reference when nothing changes, and is idempotent', () => {
        const current = baseSettings([tab('a')], [{ tabId: 'a', action: 'trash', daysOld: 30, enabled: true }]);
        const op = { kind: 'patchRule', tabId: 'a', updates: { daysOld: 30 }, defaults } as const;
        expect(applyOp(current, op)).toBe(current);

        const once = applyOp(current, { ...op, updates: { daysOld: 9 } });
        const twice = applyOp(once, { ...op, updates: { daysOld: 9 } });
        expect(twice).toBe(once);
    });

    test('cannot move a rule to another tab', () => {
        const current = baseSettings([tab('a')], [{ tabId: 'a', action: 'trash', daysOld: 30, enabled: true }]);
        const next = applyOp(current, {
            kind: 'patchRule',
            tabId: 'a',
            updates: { tabId: 'b' } as Partial<Rule>,
            defaults,
        });
        expect(next.rules[0].tabId).toBe('a');
    });

    test('two queued edits to different fields of one rule both land', async () => {
        // The lost update this op replaces: each debounced write read the
        // rule, then sent the whole rule back, so flushing two of them
        // together wrote one field back as it was.
        installAsyncChrome({ latencyTurns: 2 });
        await mutateLocally(ACCOUNT, { kind: 'addTab', tab: tab('a') });
        await mutateLocally(ACCOUNT, {
            kind: 'upsertRule',
            rule: { tabId: 'a', action: 'moveToLabel', daysOld: 30, enabled: true, targetLabel: '' },
        });

        // The service worker's queue, which is what serializes the options
        // page's writes in the extension. Serialization alone did not save
        // the old code: both writes carried a whole rule read before either
        // landed.
        const queue = createMutationQueue();
        await Promise.all([
            queue(ACCOUNT, { kind: 'patchRule', tabId: 'a', updates: { daysOld: 14 }, defaults }),
            queue(ACCOUNT, { kind: 'patchRule', tabId: 'a', updates: { targetLabel: 'Archive/Old' }, defaults }),
        ]);

        const rule = (await getSettings(ACCOUNT)).rules.find((r) => r.tabId === 'a');
        expect(rule).toMatchObject({ daysOld: 14, targetLabel: 'Archive/Old', action: 'moveToLabel' });
    });
});

test('patchRule sends only the delta through mutateSettings', async () => {
    installAsyncChrome();
    await mutateLocally(ACCOUNT, { kind: 'addTab', tab: tab('a') });
    const next = await patchRule(
        ACCOUNT,
        'a',
        { enabled: true },
        { tabId: 'x', action: 'trash', daysOld: 30, enabled: false }
    );
    // The defaults are pinned to the tab being edited, whatever the caller passed.
    expect(next.rules).toEqual([{ tabId: 'a', action: 'trash', daysOld: 30, enabled: true }]);
});

describe('describeWriteFailure', () => {
    test('a quota error says the settings are full and what to do about it', () => {
        expect(describeWriteFailure(new Error('QUOTA_BYTES_PER_ITEM quota exceeded'))).toBe(
            QUOTA_WRITE_FAILURE_MESSAGE
        );
        // The whole store, shared by every account, has its own sentence.
        expect(describeWriteFailure('QUOTA_BYTES quota exceeded')).toMatch(/across all your Gmail accounts/);
        expect(QUOTA_WRITE_FAILURE_MESSAGE).toBe(
            'Settings are full: Chrome sync allows about 8 KB per account. Remove some tabs or rules.'
        );
    });

    test('anything else gets the generic sentence', () => {
        expect(describeWriteFailure(new Error('Extension context invalidated'))).toBe(GENERIC_WRITE_FAILURE_MESSAGE);
        expect(describeWriteFailure(undefined)).toBe(GENERIC_WRITE_FAILURE_MESSAGE);
    });
});
