// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * storage.test.ts
 *
 * Unit tests for storage helpers.
 * Tests the current multi-account Tab API (addTab, removeTab, updateTab, etc.)
 * Mocks chrome.storage.sync.
 */

import {
    addTab,
    removeTab,
    updateTab,
    updateTabOrder,
    getSettings,
    getAllAccounts,
    ensureAccountRegistered,
    migrateLegacySettingsIfNeeded,
    getGlobalTheme,
    setGlobalTheme,
    migrateThemeToGlobalIfNeeded,
    saveSettings,
    Settings,
    Rule,
    mutateSettings,
} from '../src/utils/storage';

// The rule ops, through the one write path. The wrappers of the same names
// were only ever called from tests and were removed in the 1.10.0 audit.
const addRule = (a: string, rule: Rule) => mutateSettings(a, { kind: 'addRule', rule });
const updateRule = (a: string, tabId: string, updates: Partial<Rule>) =>
    mutateSettings(a, { kind: 'updateRule', tabId, updates });
const removeRule = (a: string, tabId: string) => mutateSettings(a, { kind: 'removeRule', tabId });

// In-memory mock storage (sync) + separate store for storage.local (theme).
const mockStorage: Record<string, any> = {};
const mockLocalStorage: Record<string, any> = {};

function makeArea(store: Record<string, any>) {
    return {
        get: jest.fn((keys: string | string[] | null, callback: (items: Record<string, any>) => void) => {
            if (keys === null) {
                callback({ ...store });
            } else {
                const keyArr = typeof keys === 'string' ? [keys] : keys;
                const result: Record<string, any> = {};
                keyArr.forEach((k) => {
                    if (store[k] !== undefined) {
                        result[k] = store[k];
                    }
                });
                callback(result);
            }
        }),
        set: jest.fn((items: Record<string, any>, callback: () => void) => {
            Object.assign(store, items);
            callback();
        }),
        remove: jest.fn((key: string | string[], callback?: () => void) => {
            (Array.isArray(key) ? key : [key]).forEach((k) => delete store[k]);
            if (callback) callback();
        }),
    };
}

// Mock chrome.storage.sync + chrome.storage.local + chrome.runtime
beforeAll(() => {
    (global as any).chrome = {
        storage: {
            sync: makeArea(mockStorage),
            local: makeArea(mockLocalStorage),
        },
        runtime: {
            lastError: null,
        },
    };

    // Polyfill crypto.randomUUID for test environment
    if (!globalThis.crypto?.randomUUID) {
        Object.defineProperty(globalThis, 'crypto', {
            value: {
                randomUUID: () => Math.random().toString(36).substring(2) + Date.now().toString(36),
            },
            writable: true,
        });
    }
});

beforeEach(() => {
    // Clear in-place so mock closures always reference the same object
    Object.keys(mockStorage).forEach((k) => delete mockStorage[k]);
    Object.keys(mockLocalStorage).forEach((k) => delete mockLocalStorage[k]);
    jest.clearAllMocks();
    (global as any).chrome.runtime.lastError = null;
});

// ------ getSettings ------

describe('getSettings', () => {
    test('returns default settings for new account', async () => {
        const settings = await getSettings('user@gmail.com');
        expect(settings.tabs).toHaveLength(2); // Inbox + Sent defaults
        expect(settings.theme).toBe('system');
        expect(settings.showUnreadCount).toBe(true);
        expect(settings.keyboardShortcuts).toBe(true);
        expect(settings.dropAction).toBe('replace');
        expect(settings.tabColorStyle).toBe('outline');
    });

    test('drop action: "replace" for everyone, unless "label" is stored or a choice was made (1.12.1)', async () => {
        const read = async (stored: Record<string, unknown>) => {
            mockStorage['account_user@gmail.com'] = { tabs: [], rules: [], ...stored };
            return (await getSettings('user@gmail.com')).dropAction;
        };
        expect(await read({})).toBe('replace');
        expect(await read({ dropAction: 'archive' })).toBe('replace');
        // 1.12.0 stored "move" for everyone on their first write: not a choice.
        expect(await read({ dropAction: 'move' })).toBe('replace');
        // "label" was never a default, so it was chosen.
        expect(await read({ dropAction: 'label' })).toBe('label');
        // Picked in Settings from 1.12.1: kept, whatever it is.
        expect(await read({ dropAction: 'move', dropActionChoice: true })).toBe('move');
        expect(await read({ dropAction: 'replace', dropActionChoice: true })).toBe('replace');
    });

    test('tab color style: "outline" unless stored as "dot" (owner, 2026-12-08)', async () => {
        mockStorage['account_user@gmail.com'] = { tabs: [], rules: [], tabColorStyle: 'stripes' };
        expect((await getSettings('user@gmail.com')).tabColorStyle).toBe('outline');
        mockStorage['account_user@gmail.com'] = { tabs: [], rules: [] };
        expect((await getSettings('user@gmail.com')).tabColorStyle).toBe('outline');
        mockStorage['account_user@gmail.com'] = { tabs: [], rules: [], tabColorStyle: 'dot' };
        expect((await getSettings('user@gmail.com')).tabColorStyle).toBe('dot');
    });

    test('tab bar layout: "wrap" unless one of the three is stored (1.12.3)', async () => {
        for (const bad of [undefined, 'sideways', 3, null, { a: 1 }]) {
            mockStorage['account_user@gmail.com'] = { tabs: [], rules: [], tabBarLayout: bad };
            expect((await getSettings('user@gmail.com')).tabBarLayout).toBe('wrap');
        }
        for (const good of ['wrap', 'pinned', 'scroll']) {
            mockStorage['account_user@gmail.com'] = { tabs: [], rules: [], tabBarLayout: good };
            expect((await getSettings('user@gmail.com')).tabBarLayout).toBe(good);
        }
    });

    test('keyboard shortcuts: on when missing or malformed, off only when stored false', async () => {
        mockStorage['account_user@gmail.com'] = { tabs: [], rules: [], keyboardShortcuts: 'no' };
        expect((await getSettings('user@gmail.com')).keyboardShortcuts).toBe(true);
        mockStorage['account_user@gmail.com'] = { tabs: [], rules: [], keyboardShortcuts: false };
        expect((await getSettings('user@gmail.com')).keyboardShortcuts).toBe(false);
    });

    test('returns stored settings when present', async () => {
        // Written by a version before sender icons existed, so it lacks their fields.
        const stored: Partial<Settings> = {
            tabs: [{ id: 'tab1', title: 'Work', type: 'label', value: 'Work' }],
            rules: [],
            theme: 'dark',
            showUnreadCount: false,
        };
        mockStorage['account_user@gmail.com'] = stored;

        const settings = await getSettings('user@gmail.com');
        expect(settings.tabs).toHaveLength(1);
        expect(settings.tabs[0].title).toBe('Work');
        expect(settings.theme).toBe('dark');
        expect(settings.showUnreadCount).toBe(false);
        // Written before 1.12.0: the shortcuts read as on.
        expect(settings.keyboardShortcuts).toBe(true);
    });

    test('keeps a valid color token', async () => {
        mockStorage['account_user@gmail.com'] = {
            tabs: [{ id: 'tab1', title: 'Work', type: 'label', value: 'Work', color: 'teal' }],
            rules: [],
            theme: 'light',
            showUnreadCount: true,
        };

        const settings = await getSettings('user@gmail.com');
        expect(settings.tabs[0].color).toBe('teal');
    });

    test('strips an unknown color token on read', async () => {
        mockStorage['account_user@gmail.com'] = {
            tabs: [
                { id: 'tab1', title: 'Work', type: 'label', value: 'Work', color: 'not-a-color' },
                { id: 'tab2', title: 'Hack', type: 'label', value: 'Hack', color: 'x" onload="evil()' },
            ],
            rules: [],
            theme: 'light',
            showUnreadCount: true,
        };

        const settings = await getSettings('user@gmail.com');
        expect(settings.tabs[0]).not.toHaveProperty('color');
        expect(settings.tabs[1]).not.toHaveProperty('color');
        // The rest of the tab survives untouched.
        expect(settings.tabs[0].title).toBe('Work');
    });

    test('keeps a plain token a newer version may have added, so this one does not erase it', async () => {
        mockStorage['account_user@gmail.com'] = {
            tabs: [{ id: 'tab1', title: 'Work', type: 'label', value: 'Work', color: 'mauve' }],
            rules: [],
            theme: 'light',
            showUnreadCount: true,
        };
        const settings = await getSettings('user@gmail.com');
        expect(settings.tabs[0].color).toBe('mauve');
    });

    test('sender icons and website icons are on for a new account (1.12.0, ADR-045)', async () => {
        const settings = await getSettings('user@gmail.com');
        expect(settings.senderIcons).toBe(true);
        expect(settings.senderIconsFavicons).toBe(true);
        expect(settings.senderIconsDomain).toBe(true);
        expect(settings.senderIconsMailbox).toBe('initial');
    });

    test('settings written before sender icons existed read them as on', async () => {
        mockStorage['account_user@gmail.com'] = { tabs: [], rules: [], theme: 'light', showUnreadCount: true };
        const settings = await getSettings('user@gmail.com');
        expect(settings.senderIcons).toBe(true);
        expect(settings.senderIconsFavicons).toBe(true);
    });

    test('an untouched "off" from before 1.12.0 reads as on', async () => {
        // The old default looked exactly like this; nobody chose it.
        mockStorage['account_user@gmail.com'] = {
            tabs: [],
            rules: [],
            senderIcons: false,
            senderIconsFavicons: false,
            senderIconsDomain: true,
            senderIconsMailbox: 'initial',
        };
        const settings = await getSettings('user@gmail.com');
        expect(settings.senderIcons).toBe(true);
        expect(settings.senderIconsFavicons).toBe(true);
    });

    test.each([
        ['the domain hidden', { senderIconsDomain: false }],
        ["the provider's icon chosen", { senderIconsMailbox: 'provider' }],
        ['website icons turned on', { senderIconsFavicons: true }],
    ])('an "off" kept by someone who explored the card stays off: %s', async (_name, explored) => {
        mockStorage['account_user@gmail.com'] = {
            tabs: [],
            rules: [],
            senderIcons: false,
            senderIconsFavicons: false,
            senderIconsDomain: true,
            senderIconsMailbox: 'initial',
            ...explored,
        };
        const settings = await getSettings('user@gmail.com');
        expect(settings.senderIcons).toBe(false);
    });

    test('an "off" chosen in 1.12.0 or later stays off, whatever else is set', async () => {
        mockStorage['account_user@gmail.com'] = {
            tabs: [],
            rules: [],
            senderIcons: false,
            senderIconsFavicons: false,
            senderIconsChoice: true,
        };
        const settings = await getSettings('user@gmail.com');
        expect(settings.senderIcons).toBe(false);
        expect(settings.senderIconsFavicons).toBe(false);
    });

    test('someone who turned icons on but kept website icons off keeps that', async () => {
        mockStorage['account_user@gmail.com'] = {
            tabs: [],
            rules: [],
            senderIcons: true,
            senderIconsFavicons: false,
        };
        const settings = await getSettings('user@gmail.com');
        expect(settings.senderIcons).toBe(true);
        expect(settings.senderIconsFavicons).toBe(false);
    });

    test('a malformed value reads as the default', async () => {
        mockStorage['account_user@gmail.com'] = {
            tabs: [],
            rules: [],
            theme: 'light',
            showUnreadCount: true,
            senderIcons: 'yes',
            senderIconsFavicons: 1,
            senderIconsDomain: null,
            senderIconsMailbox: 'everything',
            senderIconsChoice: 'maybe',
        };
        const settings = await getSettings('user@gmail.com');
        expect(settings.senderIcons).toBe(true);
        expect(settings.senderIconsFavicons).toBe(true);
        expect(settings.senderIconsDomain).toBe(true);
        expect(settings.senderIconsMailbox).toBe('initial');
        expect(settings.senderIconsChoice).toBeUndefined();
    });

    test('valid sender icon choices survive the read', async () => {
        mockStorage['account_user@gmail.com'] = {
            tabs: [],
            rules: [],
            theme: 'light',
            showUnreadCount: true,
            senderIcons: true,
            senderIconsFavicons: true,
            senderIconsDomain: false,
            senderIconsMailbox: 'provider',
        };
        const settings = await getSettings('user@gmail.com');
        expect(settings).toMatchObject({
            senderIcons: true,
            senderIconsFavicons: true,
            senderIconsDomain: false,
            senderIconsMailbox: 'provider',
        });
    });
});

// ------ ensureAccountRegistered ------

describe('ensureAccountRegistered', () => {
    test('writes defaults so a never-customised account is discoverable', async () => {
        expect(await getAllAccounts()).toEqual([]);

        await ensureAccountRegistered('fresh@gmail.com');

        expect(await getAllAccounts()).toEqual(['fresh@gmail.com']);
        const settings = await getSettings('fresh@gmail.com');
        expect(settings.tabs).toHaveLength(2); // Inbox + Sent defaults
    });

    test('two concurrent registrations write once, not twice', async () => {
        const setSpy = jest.spyOn(chrome.storage.sync, 'set');
        const before = setSpy.mock.calls.length;

        await Promise.all([
            ensureAccountRegistered('same@gmail.com'),
            ensureAccountRegistered('same@gmail.com'),
            ensureAccountRegistered('same@gmail.com'),
        ]);

        expect(setSpy.mock.calls.length - before).toBe(1);
        expect(await getAllAccounts()).toContain('same@gmail.com');
    });

    test('a failed write is logged, not thrown: Gmail init must not abort', async () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        const area = chrome.storage.sync as unknown as { set: unknown };
        const originalSet = area.set;
        area.set = jest.fn(() => {
            throw new Error('QUOTA_BYTES quota exceeded');
        });

        try {
            await expect(ensureAccountRegistered('doomed@gmail.com')).resolves.toBeUndefined();
            expect(warn).toHaveBeenCalled();
        } finally {
            // Restore by hand: spyOn().mockRestore() leaves the harness mock
            // without its callback, which silently hangs every later test.
            area.set = originalSet;
            warn.mockRestore();
        }
    });

    test('leaves an existing account untouched', async () => {
        mockStorage['account_user@gmail.com'] = {
            tabs: [{ id: 'tab1', title: 'Work', type: 'label', value: 'Work' }],
            rules: [],
            theme: 'dark',
            showUnreadCount: false,
        };

        await ensureAccountRegistered('user@gmail.com');

        const settings = await getSettings('user@gmail.com');
        expect(settings.tabs).toHaveLength(1);
        expect(settings.theme).toBe('dark');
    });
});

// ------ addTab ------

describe('addTab', () => {
    test('adds a new tab to the account', async () => {
        await addTab('user@gmail.com', 'Work', 'Work', 'label');
        const settings = await getSettings('user@gmail.com');
        // 2 defaults + 1 new
        expect(settings.tabs).toHaveLength(3);
        expect(settings.tabs[2].title).toBe('Work');
        expect(settings.tabs[2].type).toBe('label');
        expect(settings.tabs[2].value).toBe('Work');
    });

    test('does not add duplicate by value', async () => {
        await addTab('user@gmail.com', 'Work', '#label/Work', 'hash');
        await addTab('user@gmail.com', 'Work Again', '#label/Work', 'hash');
        const settings = await getSettings('user@gmail.com');
        const workTabs = settings.tabs.filter((t) => t.value === '#label/Work');
        expect(workTabs).toHaveLength(1);
    });

    test('trims title and value', async () => {
        await addTab('user@gmail.com', '  Padded  ', '  #starred  ', 'hash');
        const settings = await getSettings('user@gmail.com');
        const added = settings.tabs.find((t) => t.title === 'Padded');
        expect(added).toBeDefined();
        expect(added!.value).toBe('#starred');
    });
});

// ------ removeTab ------

describe('removeTab', () => {
    test('removes a tab by ID', async () => {
        await addTab('user@gmail.com', 'ToRemove', 'remove-me', 'label');
        let settings = await getSettings('user@gmail.com');
        const tabId = settings.tabs.find((t) => t.value === 'remove-me')!.id;

        await removeTab('user@gmail.com', tabId);
        settings = await getSettings('user@gmail.com');
        expect(settings.tabs.find((t) => t.value === 'remove-me')).toBeUndefined();
    });

    test('does not crash when removing non-existent tab', async () => {
        const before = await getSettings('user@gmail.com');
        const after = await removeTab('user@gmail.com', 'nonexistent-id');
        expect(after.tabs).toEqual(before.tabs);
        expect(after.rev).toBe(before.rev);
    });
});

// ------ updateTab ------

describe('updateTab', () => {
    test('updates tab title', async () => {
        await addTab('user@gmail.com', 'OldName', 'val1', 'label');
        let settings = await getSettings('user@gmail.com');
        const tabId = settings.tabs.find((t) => t.value === 'val1')!.id;

        await updateTab('user@gmail.com', tabId, { title: 'NewName' });
        settings = await getSettings('user@gmail.com');
        expect(settings.tabs.find((t) => t.id === tabId)!.title).toBe('NewName');
    });
});

// ------ updateTabOrder ------

describe('updateTabOrder', () => {
    test('reorders tabs', async () => {
        await addTab('user@gmail.com', 'A', 'a', 'label');
        await addTab('user@gmail.com', 'B', 'b', 'label');
        let settings = await getSettings('user@gmail.com');

        // Reverse order
        const reversed = [...settings.tabs].reverse();
        await updateTabOrder('user@gmail.com', reversed);
        settings = await getSettings('user@gmail.com');
        expect(settings.tabs[0].value).toBe('b');
        expect(settings.tabs[settings.tabs.length - 1].value).toBe('#inbox');
    });
});

// ------ getAllAccounts ------

describe('getAllAccounts', () => {
    test('returns empty array when no accounts', async () => {
        const accounts = await getAllAccounts();
        expect(accounts).toEqual([]);
    });

    test('returns account emails', async () => {
        mockStorage['account_a@gmail.com'] = { tabs: [], rules: [], theme: 'system', showUnreadCount: true };
        mockStorage['account_b@gmail.com'] = { tabs: [], rules: [], theme: 'dark', showUnreadCount: false };
        mockStorage['unrelated_key'] = 'ignored';

        const accounts = await getAllAccounts();
        expect(accounts).toHaveLength(2);
        expect(accounts).toContain('a@gmail.com');
        expect(accounts).toContain('b@gmail.com');
    });
});

// ------ migrateLegacySettingsIfNeeded ------

describe('migrateLegacySettingsIfNeeded', () => {
    test('skips migration when account already exists', async () => {
        mockStorage['account_user@gmail.com'] = {
            tabs: [{ id: '1', title: 'Test', type: 'label', value: 'Test' }],
            theme: 'dark',
            showUnreadCount: true,
        };
        await migrateLegacySettingsIfNeeded('user@gmail.com');
        // Should NOT overwrite existing settings
        const settings = await getSettings('user@gmail.com');
        expect(settings.theme).toBe('dark');
    });

    test('migrates legacy tabs format', async () => {
        mockStorage['tabs'] = [{ id: 'old1', title: 'OldTab', type: 'label', value: 'OldTab' }];
        mockStorage['theme'] = 'light';
        mockStorage['showUnreadCount'] = false;

        await migrateLegacySettingsIfNeeded('user@gmail.com');
        const settings = await getSettings('user@gmail.com');
        expect(settings.tabs).toHaveLength(1);
        expect(settings.tabs[0].title).toBe('OldTab');
        expect(settings.theme).toBe('light');
        expect(settings.showUnreadCount).toBe(false);
    });

    test('migrates very old labels format', async () => {
        mockStorage['labels'] = [{ name: 'Work', id: 'lbl1', displayName: 'Work Label' }];

        await migrateLegacySettingsIfNeeded('user@gmail.com');
        const settings = await getSettings('user@gmail.com');
        expect(settings.tabs).toHaveLength(1);
        expect(settings.tabs[0].title).toBe('Work Label');
        expect(settings.tabs[0].type).toBe('label');
        expect(settings.tabs[0].value).toBe('Work');
    });

    test('removes the legacy keys once migrated, so a later account does not inherit them', async () => {
        mockStorage['tabs'] = [{ id: 'old1', title: 'OldTab', type: 'label', value: 'OldTab' }];
        mockStorage['showUnreadCount'] = false;
        mockStorage['theme'] = 'dark';

        await migrateLegacySettingsIfNeeded('first@gmail.com');
        expect(mockStorage['tabs']).toBeUndefined();
        expect(mockStorage['showUnreadCount']).toBeUndefined();
        // The theme migration consumes this one, so it is left for it.
        expect(mockStorage['theme']).toBe('dark');

        await migrateLegacySettingsIfNeeded('second@gmail.com');
        expect(mockStorage['account_second@gmail.com']).toBeUndefined();
        expect((await getSettings('first@gmail.com')).tabs[0].title).toBe('OldTab');
    });

    test('resolves rather than hanging when storage reports an error', async () => {
        const area = (global as any).chrome.storage.sync;
        const realGet = area.get;
        area.get = jest.fn((_keys: any, cb: any) => {
            (global as any).chrome.runtime.lastError = { message: 'boom' };
            cb(undefined);
            (global as any).chrome.runtime.lastError = null;
        });
        try {
            await expect(migrateLegacySettingsIfNeeded('user@gmail.com')).resolves.toBeUndefined();
            await expect(migrateThemeToGlobalIfNeeded('user@gmail.com')).resolves.toBeUndefined();
        } finally {
            area.get = realGet;
        }
    });

    test('resolves when the legacy read errors after the account check passed', async () => {
        const area = (global as any).chrome.storage.sync;
        const realGet = area.get;
        let calls = 0;
        area.get = jest.fn((keys: any, cb: any) => {
            calls++;
            if (calls === 1) return realGet(keys, cb);
            (global as any).chrome.runtime.lastError = { message: 'boom' };
            cb(undefined);
            (global as any).chrome.runtime.lastError = null;
        });
        try {
            await expect(migrateLegacySettingsIfNeeded('user@gmail.com')).resolves.toBeUndefined();
        } finally {
            area.get = realGet;
        }
    });

    test('does nothing when no legacy data exists', async () => {
        // Call migration on a completely new account with no global legacy keys
        await migrateLegacySettingsIfNeeded('isolated@gmail.com');
        // No account key should have been created since there's no legacy data
        expect(mockStorage['account_isolated@gmail.com']).toBeUndefined();
    });
});

// ------ Import Schema Validation (tested via pure function logic) ------

describe('Import Schema Validation', () => {
    // These test the validation logic that exists in content.ts import handler
    // We test the same schema rules here as a unit test

    function validateImportTabs(data: any): string | null {
        if (!data.tabs || !Array.isArray(data.tabs)) {
            return 'Invalid format: Missing "tabs" array.';
        }
        for (let i = 0; i < data.tabs.length; i++) {
            const t = data.tabs[i];
            if (!t || typeof t !== 'object') return `Invalid tab at index ${i}: not an object.`;
            if (typeof t.id !== 'string' || !t.id.trim()) return `Invalid tab at index ${i}: missing or empty "id".`;
            if (typeof t.title !== 'string' || !t.title.trim())
                return `Invalid tab at index ${i}: missing or empty "title".`;
            if (t.type !== 'label' && t.type !== 'hash')
                return `Invalid tab at index ${i}: "type" must be "label" or "hash".`;
            if (typeof t.value !== 'string' || !t.value.trim())
                return `Invalid tab at index ${i}: missing or empty "value".`;
        }
        return null;
    }

    test('accepts valid import data', () => {
        const data = {
            version: 1,
            tabs: [
                { id: 'tab1', title: 'Inbox', type: 'hash', value: '#inbox' },
                { id: 'tab2', title: 'Work', type: 'label', value: 'Work' },
            ],
        };
        expect(validateImportTabs(data)).toBeNull();
    });

    test('rejects missing tabs array', () => {
        expect(validateImportTabs({})).toContain('Missing "tabs" array');
    });

    test('rejects tab without id', () => {
        const data = { tabs: [{ title: 'X', type: 'hash', value: '#x' }] };
        expect(validateImportTabs(data)).toContain('missing or empty "id"');
    });

    test('rejects tab without title', () => {
        const data = { tabs: [{ id: '1', type: 'hash', value: '#x' }] };
        expect(validateImportTabs(data)).toContain('missing or empty "title"');
    });

    test('rejects tab with invalid type', () => {
        const data = { tabs: [{ id: '1', title: 'X', type: 'invalid', value: '#x' }] };
        expect(validateImportTabs(data)).toContain('"type" must be "label" or "hash"');
    });

    test('rejects tab without value', () => {
        const data = { tabs: [{ id: '1', title: 'X', type: 'hash' }] };
        expect(validateImportTabs(data)).toContain('missing or empty "value"');
    });

    test('rejects non-object tab entries', () => {
        const data = { tabs: ['not-an-object'] };
        expect(validateImportTabs(data)).toContain('not an object');
    });
});

// ------ Rule CRUD ------

describe('Rule CRUD operations', () => {
    // Each test in this block uses a unique account to avoid cross-test leakage
    const acct = (suffix: string) => `rule-test-${suffix}@gmail.com`;

    test('addRule adds a rule linked to a tab', async () => {
        const a = acct('add1');
        await addTab(a, 'Newsletters', 'newsletters', 'label');
        const settings = await getSettings(a);
        const tabId = settings.tabs.find((t) => t.value === 'newsletters')!.id;

        const rule: Rule = { tabId, action: 'trash', daysOld: 30, enabled: true };
        await addRule(a, rule);

        const updated = await getSettings(a);
        expect(updated.rules).toHaveLength(1);
        expect(updated.rules[0].tabId).toBe(tabId);
        expect(updated.rules[0].action).toBe('trash');
        expect(updated.rules[0].daysOld).toBe(30);
    });

    test('addRule prevents duplicate rule for same tabId', async () => {
        const a = acct('add2');
        await addTab(a, 'Work', 'work', 'label');
        const settings = await getSettings(a);
        const tabId = settings.tabs.find((t) => t.value === 'work')!.id;

        await addRule(a, { tabId, action: 'trash', daysOld: 30, enabled: true });
        await addRule(a, { tabId, action: 'archive', daysOld: 60, enabled: true });

        const updated = await getSettings(a);
        const tabRules = updated.rules.filter((r) => r.tabId === tabId);
        expect(tabRules).toHaveLength(1);
        expect(tabRules[0].action).toBe('trash');
    });

    test('updateRule updates action and daysOld', async () => {
        const a = acct('update1');
        await addTab(a, 'Test', 'test-label', 'label');
        const settings = await getSettings(a);
        const tabId = settings.tabs.find((t) => t.value === 'test-label')!.id;

        await addRule(a, { tabId, action: 'trash', daysOld: 30, enabled: true });
        await updateRule(a, tabId, { action: 'archive', daysOld: 60 });

        const updated = await getSettings(a);
        const rule = updated.rules.find((r) => r.tabId === tabId);
        expect(rule!.action).toBe('archive');
        expect(rule!.daysOld).toBe(60);
    });

    test('updateRule no-op for non-existent tabId', async () => {
        const a = acct('update2');
        const before = await getSettings(a);
        const after = await updateRule(a, 'nonexistent', { daysOld: 99 });
        expect(after.rules).toEqual(before.rules);
        expect(after.rev).toBe(before.rev);
    });

    test('removeRule removes by tabId', async () => {
        const a = acct('remove1');
        await addTab(a, 'ToRemove', 'remove-rule', 'label');
        const settings = await getSettings(a);
        const tabId = settings.tabs.find((t) => t.value === 'remove-rule')!.id;

        await addRule(a, { tabId, action: 'trash', daysOld: 7, enabled: true });
        await removeRule(a, tabId);

        const updated = await getSettings(a);
        expect(updated.rules.find((r) => r.tabId === tabId)).toBeUndefined();
    });

    test('removeRule no-op for non-existent tabId', async () => {
        const a = acct('remove2');
        const before = await getSettings(a);
        const after = await removeRule(a, 'nonexistent');
        expect(after.rules).toEqual(before.rules);
        expect(after.rev).toBe(before.rev);
    });
});

describe('settings backward compatibility', () => {
    test('default settings include empty rules array', async () => {
        const settings = await getSettings('compat-default@gmail.com');
        expect(settings.rules).toEqual([]);
    });

    test('existing settings without rules field default to empty array', async () => {
        mockStorage['account_compat-old@gmail.com'] = {
            tabs: [{ id: 'old1', title: 'Inbox', type: 'hash', value: '#inbox' }],
            theme: 'light',
            showUnreadCount: true,
        };

        const settings = await getSettings('compat-old@gmail.com');
        expect(settings.rules).toEqual([]);
    });
});

// ------ Global Theme (per-window, chrome.storage.local) ------

describe('global theme', () => {
    test('defaults to Auto (match Gmail) when unset, ADR-046', async () => {
        expect(await getGlobalTheme()).toBe('system');
    });

    test('round-trips a set value', async () => {
        await setGlobalTheme('dark');
        expect(mockLocalStorage.globalTheme).toBe('dark');
        expect(await getGlobalTheme()).toBe('dark');
    });

    test('ignores an invalid stored value and falls back to Auto', async () => {
        mockLocalStorage.globalTheme = 'neon';
        expect(await getGlobalTheme()).toBe('system');
    });
});

describe('migrateThemeToGlobalIfNeeded', () => {
    test('is a no-op when the global theme already exists', async () => {
        mockLocalStorage.globalTheme = 'light';
        await migrateThemeToGlobalIfNeeded('user@gmail.com');
        expect(mockLocalStorage.globalTheme).toBe('light');
    });

    test('adopts the legacy sync "theme" key and cleans it up', async () => {
        mockStorage.theme = 'dark';
        await migrateThemeToGlobalIfNeeded('user@gmail.com');
        expect(mockLocalStorage.globalTheme).toBe('dark');
        expect(mockStorage.theme).toBeUndefined();
    });

    test('seeds from the account per-account theme when no legacy key', async () => {
        await saveSettings('user@gmail.com', { theme: 'light' });
        await migrateThemeToGlobalIfNeeded('user@gmail.com');
        expect(mockLocalStorage.globalTheme).toBe('light');
    });
});

describe('getSettings on malformed stored data (1.10.0 audit)', () => {
    test('drops entries that are not tabs or rules instead of hanging', async () => {
        const key = 'account_bad@test.com';
        (chrome.storage.sync.get as jest.Mock).mockImplementationOnce((_keys: unknown, cb: (items: object) => void) =>
            cb({
                [key]: {
                    tabs: [null, 'x', { id: 'a', value: 'Work' }, { id: 'b' }],
                    rules: [null, { tabId: 'a', action: 'trash', daysOld: 30, enabled: true }],
                },
            })
        );
        const s = await getSettings('bad@test.com');
        expect(s.tabs).toEqual([{ id: 'a', value: 'Work', title: 'Work' }]);
        expect(s.rules).toHaveLength(1);
    });
});
