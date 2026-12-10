// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * background.test.ts
 *
 * Unit tests for the background service worker.
 * Tests message handling for DOWNLOAD_FILE and UNINSTALL_SELF,
 * the install hook, and action click handler.
 */

import * as fs from 'fs';
import * as path from 'path';
import { flush } from './helpers/async';

// Polyfill TextEncoder for jsdom
if (typeof global.TextEncoder === 'undefined') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { TextEncoder } = require('util');
    global.TextEncoder = TextEncoder;
}

// ---------------------------------------------------------------------------
// Mock chrome APIs
// ---------------------------------------------------------------------------

const syncStore: Record<string, any> = {};
const localStore: Record<string, any> = {};
const sessionStore: Record<string, any> = {};

/** chrome.storage.session, in the promise form the worker uses it in. */
function makeSessionArea(store: Record<string, any>) {
    return {
        get: jest.fn(async (key: string) => (store[key] !== undefined ? { [key]: store[key] } : {})),
        set: jest.fn(async (items: Record<string, any>) => {
            Object.assign(store, items);
        }),
    };
}

/** Minimal async chrome.storage area, so the mutation queue has somewhere to write. */
function makeArea(store: Record<string, any>) {
    return {
        get: jest.fn((keys: any, cb: any) => {
            void Promise.resolve().then(() => {
                if (keys === null) return cb({ ...store });
                const arr = typeof keys === 'string' ? [keys] : keys;
                const out: Record<string, any> = {};
                arr.forEach((k: string) => {
                    if (store[k] !== undefined) out[k] = store[k];
                });
                cb(out);
            });
        }),
        set: jest.fn((items: Record<string, any>, cb?: any) => {
            void Promise.resolve().then(() => {
                Object.assign(store, items);
                if (cb) cb();
            });
        }),
        remove: jest.fn((k: string | string[], cb?: any) =>
            Promise.resolve().then(() => {
                for (const key of Array.isArray(k) ? k : [k]) delete store[key];
                if (cb) cb();
            })
        ),
    };
}

let messageListeners: Array<(message: any, sender: any, sendResponse: any) => boolean> = [];
let installedListeners: Array<(details: any) => void> = [];
let startupListeners: Array<() => void> = [];

const mockDownload = jest.fn();
const mockUninstallSelf = jest.fn();
const mockTabsCreate = jest.fn().mockResolvedValue({ id: 99 });
/**
 * The worker awaits chrome.tabs.query rather than passing a callback, so the
 * double has to answer in the promise form. Tests set `gmailTabs` to say what
 * is open.
 */
let gmailTabs: any[] = [];
const mockTabsQuery = jest.fn((_query: any, cb?: any) => {
    if (typeof cb === 'function') {
        cb(gmailTabs);
        return undefined;
    }
    return Promise.resolve(gmailTabs);
});
const mockTabsReload = jest.fn().mockResolvedValue(undefined);
const mockTabsUpdate = jest.fn().mockResolvedValue(undefined);
const mockWindowsUpdate = jest.fn().mockResolvedValue(undefined);
const mockTabsSendMessage = jest.fn().mockResolvedValue(undefined);
const mockInsertCSS = jest.fn().mockResolvedValue(undefined);
const mockExecuteScript = jest.fn().mockResolvedValue([{ result: null }]);
const mockSetUninstallURL = jest.fn();

function setupChromeMocks(): void {
    Object.keys(syncStore).forEach((k) => delete syncStore[k]);
    Object.keys(localStore).forEach((k) => delete localStore[k]);
    messageListeners = [];
    installedListeners = [];
    startupListeners = [];
    Object.keys(sessionStore).forEach((k) => delete sessionStore[k]);
    gmailTabs = [];

    (global as any).chrome = {
        runtime: {
            lastError: null,
            onMessage: { addListener: jest.fn((cb: any) => messageListeners.push(cb)) },
            onInstalled: { addListener: jest.fn((cb: any) => installedListeners.push(cb)) },
            onStartup: { addListener: jest.fn((cb: any) => startupListeners.push(cb)) },
            setUninstallURL: mockSetUninstallURL,
            getManifest: () => ({ version: '1.9.0' }),
            id: 'our-extension-id',
        },
        downloads: { download: mockDownload },
        management: { uninstallSelf: mockUninstallSelf },
        // The toolbar icon opens a popup now, so chrome.action.onClicked never
        // fires. The stub stays so registering a listener would still be seen.
        action: { onClicked: { addListener: jest.fn() } },
        storage: { sync: makeArea(syncStore), local: makeArea(localStore), session: makeSessionArea(sessionStore) },
        tabs: {
            create: mockTabsCreate,
            query: mockTabsQuery,
            reload: mockTabsReload,
            update: mockTabsUpdate,
            sendMessage: mockTabsSendMessage,
        },
        windows: { update: mockWindowsUpdate },
        scripting: { insertCSS: mockInsertCSS, executeScript: mockExecuteScript },
    };
}

// ---------------------------------------------------------------------------
// Setup: fresh chrome mocks + fresh module import per test
// ---------------------------------------------------------------------------

/**
 * Timers a loaded worker set at top level. The worker defers its re-enable
 * check by a second, and every test loads a fresh copy, so on a slow run an
 * earlier test's check fired inside a later test and injected into that
 * test's Gmail tab (a flake seen 2026-12-04). Each copy's timers are cleared
 * when its test ends.
 */
let loadTimers: ReturnType<typeof setTimeout>[] = [];

function loadWorker(): void {
    const original = global.setTimeout;
    const spy = jest.spyOn(global, 'setTimeout').mockImplementation(((fn: any, ms?: number, ...args: any[]) => {
        const id = original(fn, ms, ...args);
        loadTimers.push(id);
        return id;
    }) as any);
    try {
        jest.isolateModules(() => {
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            require('../src/background');
        });
    } finally {
        spy.mockRestore();
    }
}

function clearLoadTimers(): void {
    loadTimers.forEach((t) => clearTimeout(t));
    loadTimers = [];
}

beforeEach(() => {
    jest.clearAllMocks();
    jest.resetModules();
    setupChromeMocks();
    loadWorker();
});

afterEach(() => clearLoadTimers());

// ---------------------------------------------------------------------------
// DOWNLOAD_FILE handler
// ---------------------------------------------------------------------------

describe('DOWNLOAD_FILE handler', () => {
    test.each([
        ['a non-string body', { data: { tabs: [] }, filename: 'export.json' }],
        ['a name with a path', { data: '{}', filename: '../../evil.json' }],
        ['a name that is not .json', { data: '{}', filename: 'export.exe' }],
    ])('refuses %s, and says so (1.12.2)', (_what, fields) => {
        const sendResponse = jest.fn();
        mockDownload.mockClear();
        messageListeners[0]({ action: 'DOWNLOAD_FILE', ...fields }, {}, sendResponse);
        expect(mockDownload).not.toHaveBeenCalled();
        expect(sendResponse).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
    });

    test('triggers chrome.downloads.download with base64 data URL', () => {
        const sendResponse = jest.fn();

        mockDownload.mockImplementation((_opts: any, cb: any) => cb(123));

        messageListeners[0](
            { action: 'DOWNLOAD_FILE', data: '{"tabs":[]}', filename: 'export.json' },
            {},
            sendResponse
        );

        expect(mockDownload).toHaveBeenCalledWith(
            expect.objectContaining({
                filename: 'export.json',
                saveAs: false,
                conflictAction: 'uniquify',
            }),
            expect.any(Function)
        );
        expect(sendResponse).toHaveBeenCalledWith({ success: true, downloadId: 123 });
    });

    test('returns error response when download API reports failure', () => {
        const sendResponse = jest.fn();

        mockDownload.mockImplementation((_opts: any, cb: any) => {
            (global as any).chrome.runtime.lastError = { message: 'Download blocked' };
            cb(undefined);
        });

        messageListeners[0]({ action: 'DOWNLOAD_FILE', data: '{}', filename: 'test.json' }, {}, sendResponse);

        expect(sendResponse).toHaveBeenCalledWith({ success: false, error: 'Download blocked' });
    });

    test('returns error when chrome.downloads API is unavailable', () => {
        const sendResponse = jest.fn();
        const origDownloads = (global as any).chrome.downloads;
        delete (global as any).chrome.downloads;

        messageListeners[0]({ action: 'DOWNLOAD_FILE', data: '{}', filename: 'test.json' }, {}, sendResponse);

        expect(sendResponse).toHaveBeenCalledWith(expect.objectContaining({ success: false }));

        (global as any).chrome.downloads = origDownloads;
    });

    test('returns true to keep channel open for async response', () => {
        mockDownload.mockImplementation((_opts: any, cb: any) => cb(1));

        const result = messageListeners[0]({ action: 'DOWNLOAD_FILE', data: '{}', filename: 'f.json' }, {}, jest.fn());

        expect(result).toBe(true);
    });
});

// ---------------------------------------------------------------------------
// UNINSTALL_SELF handler
// ---------------------------------------------------------------------------

describe('UNINSTALL_SELF handler', () => {
    test('calls chrome.management.uninstallSelf with confirmation dialog', () => {
        messageListeners[0]({ action: 'UNINSTALL_SELF' }, {}, jest.fn());

        expect(mockUninstallSelf).toHaveBeenCalledWith({ showConfirmDialog: true }, expect.any(Function));
    });
});

// ---------------------------------------------------------------------------
// Install hook
// ---------------------------------------------------------------------------

describe('onInstalled handler', () => {
    test('opens the standalone page when there is no Gmail tab to run the tour over', async () => {
        gmailTabs = [];

        installedListeners[0]({ reason: 'install' });
        await flush();

        expect(mockTabsCreate).toHaveBeenCalledWith({ url: 'welcome.html' });
    });

    test('injects into open Gmail tabs, which is what makes the tab bar appear', async () => {
        gmailTabs = [{ id: 1 }, { id: 2 }];

        installedListeners[0]({ reason: 'install' });
        await flush();

        expect(mockExecuteScript).toHaveBeenCalledWith({ target: { tabId: 1 }, files: ['js/content.js'] });
        expect(mockExecuteScript).toHaveBeenCalledWith({ target: { tabId: 2 }, files: ['js/content.js'] });
        // Injection alone would leave the bar unstyled: the manifest's
        // stylesheets reach a tab only when Chrome injects the script itself.
        expect(mockInsertCSS).toHaveBeenCalledWith({
            target: { tabId: 1 },
            files: ['css/toolbar.css', 'css/onboarding.css'],
        });
        expect(mockTabsReload).not.toHaveBeenCalled();
    });

    test('reloads a tab it cannot inject into, rather than leaving it without a tab bar', async () => {
        gmailTabs = [{ id: 1 }];
        mockExecuteScript.mockRejectedValueOnce(new Error('Cannot access contents of the page'));

        installedListeners[0]({ reason: 'install' });
        await flush();

        expect(mockTabsReload).toHaveBeenCalledWith(1);
    });

    test('leaves a discarded tab alone: it loads the script itself when woken', async () => {
        gmailTabs = [{ id: 1, discarded: true }];

        installedListeners[0]({ reason: 'install' });
        await flush();

        expect(mockExecuteScript).not.toHaveBeenCalled();
        expect(mockTabsReload).not.toHaveBeenCalled();
    });

    test('injects into a tab Chrome still calls loading, because Gmail always is', async () => {
        // Measured on 2026-09-24: a Gmail tab that has been open and usable
        // for minutes still reports status 'loading', because Gmail holds a
        // request open for live updates. An earlier version of this sweep
        // skipped loading tabs and so skipped every Gmail tab there was.
        gmailTabs = [{ id: 1, status: 'loading' }];

        installedListeners[0]({ reason: 'install' });
        await flush();

        expect(mockExecuteScript).toHaveBeenCalledWith({ target: { tabId: 1 }, files: ['js/content.js'] });
    });

    test('leaves the tour flag for the injected script to pick up', async () => {
        // The worker cannot show the tour itself here: until the script is in
        // the page there is nothing to receive SHOW_ONBOARDING. The flag is
        // what the script reads as it boots.
        gmailTabs = [{ id: 1, active: true }];

        installedListeners[0]({ reason: 'install' });
        await flush();

        expect(localStore.pendingOnboarding).toBe(true);
        expect(mockTabsSendMessage).not.toHaveBeenCalledWith(1, { action: 'SHOW_ONBOARDING' });
    });

    test('sets the tour flag before the script that reads it arrives', async () => {
        gmailTabs = [{ id: 1 }];
        let flagWhenInjected: unknown;
        mockExecuteScript.mockImplementationOnce(() => {
            flagWhenInjected = localStore.pendingOnboarding;
            return Promise.resolve([{ result: null }]);
        });

        installedListeners[0]({ reason: 'install' });
        await flush();

        expect(flagWhenInjected).toBe(true);
    });

    test('does not also open the standalone page when Gmail is open', async () => {
        gmailTabs = [{ id: 1 }];

        installedListeners[0]({ reason: 'install' });
        await flush();

        expect(mockTabsCreate).not.toHaveBeenCalled();
    });

    test('repairs the open Gmail tabs on update, without a tour and without a page', async () => {
        // An update orphans every content script already running. Measured on
        // 2026-09-24: the chrome://extensions Reload button fires this same
        // event, so the development loop is repaired by the same path.
        gmailTabs = [{ id: 1 }, { id: 2 }];

        installedListeners[0]({ reason: 'update' });
        await flush();

        expect(mockExecuteScript).toHaveBeenCalledWith({ target: { tabId: 1 }, files: ['js/content.js'] });
        expect(mockExecuteScript).toHaveBeenCalledWith({ target: { tabId: 2 }, files: ['js/content.js'] });
        expect(mockTabsCreate).not.toHaveBeenCalled();
        expect(localStore.pendingOnboarding).toBeUndefined();
    });

    test('a new version forgets what the old one saw, before the tabs are reached (1.12.3)', async () => {
        localStore['integrationHealth.labelMenu'] = { status: 'unavailable', reason: 'no-menu', at: 1 };
        localStore['integrationHealth.dropToTab'] = { status: 'active', at: 1 };
        localStore.integrationHealth = { tabBar: { status: 'active', at: 1 } };
        localStore.healthNotified = { labelMenu: 'no-menu' };
        localStore.ratingNudge = { tabClicks: 3 };
        gmailTabs = [{ id: 1 }];
        let healthWhenInjected: unknown = 'not injected';
        mockExecuteScript.mockImplementationOnce(async () => {
            healthWhenInjected = localStore['integrationHealth.labelMenu'];
        });

        installedListeners[0]({ reason: 'update', previousVersion: '1.8.0' });
        await flush();

        expect(localStore['integrationHealth.labelMenu']).toBeUndefined();
        expect(localStore['integrationHealth.dropToTab']).toBeUndefined();
        expect(localStore.integrationHealth).toBeUndefined();
        expect(localStore.healthNotified).toBeUndefined();
        expect(localStore.ratingNudge).toEqual({ tabClicks: 3 });
        expect(healthWhenInjected).toBeUndefined();
    });

    test('reloading the same version keeps what it saw', async () => {
        localStore['integrationHealth.labelMenu'] = { status: 'unavailable', reason: 'no-menu', at: 1 };
        installedListeners[0]({ reason: 'update', previousVersion: '1.9.0' });
        await flush();
        expect(localStore['integrationHealth.labelMenu']).toEqual({ status: 'unavailable', reason: 'no-menu', at: 1 });
    });

    test('does not inject a second copy into a tab whose script answers', async () => {
        gmailTabs = [{ id: 1 }];
        mockTabsSendMessage.mockResolvedValueOnce({ ok: true });

        installedListeners[0]({ reason: 'update' });
        await flush();

        expect(mockTabsSendMessage).toHaveBeenCalledWith(1, { action: 'PING' });
        expect(mockExecuteScript).not.toHaveBeenCalled();
        expect(mockTabsReload).not.toHaveBeenCalled();
    });

    test('one unreachable tab does not stop the others', async () => {
        gmailTabs = [{ id: 1 }, { id: 2 }];
        mockExecuteScript.mockRejectedValueOnce(new Error('No tab with id: 1'));
        mockTabsReload.mockRejectedValueOnce(new Error('No tab with id: 1'));

        installedListeners[0]({ reason: 'update' });
        await flush();

        expect(mockExecuteScript).toHaveBeenCalledWith({ target: { tabId: 2 }, files: ['js/content.js'] });
    });

    test('ignores reasons that are neither an install nor an update', async () => {
        gmailTabs = [{ id: 1 }];

        installedListeners[0]({ reason: 'chrome_update' });
        await flush();

        expect(mockExecuteScript).not.toHaveBeenCalled();
        expect(mockTabsReload).not.toHaveBeenCalled();
    });
});

// ---------------------------------------------------------------------------
// START_TOUR
//
// The toolbar menu and the options page both send this. Unlike install, the
// content script is already running by now, so the tour can be shown directly.
// ---------------------------------------------------------------------------

describe('START_TOUR handler', () => {
    test('shows the tour in the Gmail tab the user is looking at', async () => {
        gmailTabs = [
            { id: 7, windowId: 3 },
            { id: 8, windowId: 4, active: true },
        ];
        const sendResponse = jest.fn();

        const held = messageListeners[0]({ action: 'START_TOUR' }, {}, sendResponse);
        await flush();

        expect(held).toBe(true);
        expect(mockTabsSendMessage).toHaveBeenCalledWith(8, { action: 'SHOW_ONBOARDING' });
        expect(mockTabsUpdate).toHaveBeenCalledWith(8, { active: true });
        expect(mockWindowsUpdate).toHaveBeenCalledWith(4, { focused: true });
        expect(mockTabsCreate).not.toHaveBeenCalled();
    });

    test('falls back to any Gmail tab when none is active', async () => {
        gmailTabs = [{ id: 7, windowId: 3 }];

        messageListeners[0]({ action: 'START_TOUR' }, {}, jest.fn());
        await flush();

        expect(mockTabsSendMessage).toHaveBeenCalledWith(7, { action: 'SHOW_ONBOARDING' });
    });

    test('falls back to the standalone page when there is no Gmail tab', async () => {
        gmailTabs = [];

        messageListeners[0]({ action: 'START_TOUR' }, {}, jest.fn());
        await flush();

        expect(mockTabsCreate).toHaveBeenCalledWith({ url: 'welcome.html' });
    });

    test('falls back to the page when the Gmail tab has no content script yet', async () => {
        // A tab open since before the install answers nothing. Doing nothing
        // at all here is the failure mode this whole release is about.
        gmailTabs = [{ id: 7, windowId: 3, active: true }];
        mockTabsSendMessage.mockRejectedValueOnce(new Error('Receiving end does not exist.'));

        messageListeners[0]({ action: 'START_TOUR' }, {}, jest.fn());
        await flush();

        expect(mockTabsCreate).toHaveBeenCalledWith({ url: 'welcome.html' });
    });

    test('answers, so the popup is not left waiting on a dead channel', async () => {
        gmailTabs = [];
        const sendResponse = jest.fn();

        messageListeners[0]({ action: 'START_TOUR' }, {}, sendResponse);
        await flush();

        expect(sendResponse).toHaveBeenCalledWith({ ok: true });
    });
});

// ---------------------------------------------------------------------------
// Uninstall URL
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// OPEN_OPTIONS_PAGE: the content script cannot do this itself
// ---------------------------------------------------------------------------

describe('OPEN_OPTIONS_PAGE handler', () => {
    test('opens the options page and holds the channel open for the reply', async () => {
        const openOptionsPage = jest.fn();
        (global as any).chrome.runtime.openOptionsPage = openOptionsPage;
        const sendResponse = jest.fn();

        const held = messageListeners[0]({ action: 'OPEN_OPTIONS_PAGE' }, {}, sendResponse);

        expect(openOptionsPage).toHaveBeenCalledTimes(1);
        // The openers can reject rather than throw, so the reply has to wait
        // for them. Returning false here would close the channel before the
        // answer existed.
        expect(held).toBe(true);
        await flush();
        expect(sendResponse).toHaveBeenCalledWith({ ok: true });
    });

    test('falls back to a new tab where openOptionsPage is unavailable', async () => {
        (global as any).chrome.runtime.openOptionsPage = undefined;
        (global as any).chrome.runtime.getURL = (p: string) => `chrome-extension://id/${p}`;
        const sendResponse = jest.fn();

        messageListeners[0]({ action: 'OPEN_OPTIONS_PAGE' }, {}, sendResponse);
        await flush();

        expect(mockTabsCreate).toHaveBeenCalledWith({ url: 'chrome-extension://id/options.html' });
        expect(sendResponse).toHaveBeenCalledWith({ ok: true });
    });

    test('reports a thrown failure rather than throwing at the sender', async () => {
        (global as any).chrome.runtime.openOptionsPage = () => {
            throw new Error('nope');
        };
        const sendResponse = jest.fn();

        expect(() => messageListeners[0]({ action: 'OPEN_OPTIONS_PAGE' }, {}, sendResponse)).not.toThrow();
        await flush();
        expect(sendResponse).toHaveBeenCalledWith({ ok: false, error: 'nope' });
    });

    test('reports a rejected open, which the old synchronous try/catch called success', async () => {
        // This is the regression the async rewrite exists for. chrome.tabs
        // and chrome.runtime reject their promises; they do not throw. The
        // handler used to sendResponse({ ok: true }) alongside a rejection
        // nobody was holding, so a failed open reported success and left an
        // unhandled rejection in the worker.
        (global as any).chrome.runtime.openOptionsPage = jest.fn().mockRejectedValue(new Error('no window'));
        const sendResponse = jest.fn();

        messageListeners[0]({ action: 'OPEN_OPTIONS_PAGE' }, {}, sendResponse);
        await flush();

        expect(sendResponse).toHaveBeenCalledWith({ ok: false, error: 'no window' });
    });
});

describe('OPEN_OPTIONS_PAGE with an account', () => {
    beforeEach(() => {
        (global as any).chrome.runtime.getURL = (p: string) => `chrome-extension://id/${p}`;
    });

    test('opens on that account, with the address encoded', async () => {
        messageListeners[0]({ action: 'OPEN_OPTIONS_PAGE', account: 'a+b@x.com' }, {}, jest.fn());
        await flush();
        expect(mockTabsCreate).toHaveBeenCalledWith({
            url: 'chrome-extension://id/options.html?account=a%2Bb%40x.com',
        });
    });

    test('keeps the section hash after the account', async () => {
        messageListeners[0]({ action: 'OPEN_OPTIONS_PAGE', account: 'me@x.com', hash: '#contact' }, {}, jest.fn());
        await flush();
        expect(mockTabsCreate).toHaveBeenCalledWith({
            url: 'chrome-extension://id/options.html?account=me%40x.com#contact',
        });
    });

    test('the same page already open is brought forward instead of opened again', async () => {
        const update = jest.fn().mockResolvedValue({ windowId: 3 });
        const focusWindow = jest.fn().mockResolvedValue({});
        (global as any).chrome.runtime.ContextType = { TAB: 'TAB' };
        (global as any).chrome.runtime.getContexts = jest.fn().mockResolvedValue([
            {
                contextType: 'TAB',
                tabId: 9,
                documentUrl: 'chrome-extension://id/options.html?account=me%40x.com#contact',
            },
        ]);
        (global as any).chrome.tabs.update = update;
        (global as any).chrome.windows = { update: focusWindow };
        messageListeners[0]({ action: 'OPEN_OPTIONS_PAGE', account: 'me@x.com', hash: '#contact' }, {}, jest.fn());
        await flush();
        expect(update).toHaveBeenCalledWith(9, { active: true });
        expect(focusWindow).toHaveBeenCalledWith(3, { focused: true });
        expect(mockTabsCreate).not.toHaveBeenCalled();
        delete (global as any).chrome.runtime.getContexts;
    });

    test('a Settings tab open at another address is left alone, and a new one opened', async () => {
        const update = jest.fn();
        (global as any).chrome.runtime.ContextType = { TAB: 'TAB' };
        (global as any).chrome.runtime.getContexts = jest.fn().mockResolvedValue([
            {
                contextType: 'TAB',
                tabId: 9,
                documentUrl: 'chrome-extension://id/options.html?account=me%40x.com#rules',
            },
        ]);
        (global as any).chrome.tabs.update = update;
        messageListeners[0]({ action: 'OPEN_OPTIONS_PAGE', account: 'me@x.com', hash: '#contact' }, {}, jest.fn());
        await flush();
        expect(update).not.toHaveBeenCalled();
        expect(mockTabsCreate).toHaveBeenCalled();
        delete (global as any).chrome.runtime.getContexts;
    });

    test.each([['not an address'], ['a b@x.com'], [42], ['x'.repeat(70) + '@x.com']])(
        'ignores an account that is not an address: %p',
        async (bad) => {
            (global as any).chrome.runtime.openOptionsPage = jest.fn();
            messageListeners[0]({ action: 'OPEN_OPTIONS_PAGE', account: bad }, {}, jest.fn());
            await flush();
            expect(JSON.stringify(mockTabsCreate.mock.calls)).not.toMatch(/account=/);
        }
    );
});

describe('uninstall URL', () => {
    test('is set, so uninstalling can ask why', () => {
        expect(mockSetUninstallURL).toHaveBeenCalledTimes(1);
        expect(mockSetUninstallURL.mock.calls[0][0]).toMatch(/^https:\/\//);
    });

    test('is our own page, and names the version and nothing else', () => {
        const url = new URL(mockSetUninstallURL.mock.calls[0][0]);
        expect(url.origin + url.pathname).toBe('https://palworks.github.io/Gmail-Labels-As-Tabs/uninstalled/');
        expect([...url.searchParams.keys()]).toEqual(['v']);
        expect(url.searchParams.get('v')).toBe('1.9.0');
    });

    test('carries no account address, settings or identifier in the query', () => {
        // Chrome appends nothing of its own, so whatever is in this string is
        // the entire payload. It must stay a bare form link: the host is
        // entitled to learn that someone uninstalled, not who.
        const url = new URL(mockSetUninstallURL.mock.calls[0][0]);
        for (const [key, value] of url.searchParams) {
            expect(value).not.toMatch(/@/); // no email
            expect(key).not.toMatch(/mail|user|account|id$|token/i);
        }
        expect(url.pathname + url.search).not.toMatch(/@/);
    });

    test('is the only third-party host the service worker names', () => {
        // `mail.google.com` is the extension's own operating origin, declared
        // in the manifest. Anything else is a third party and must be here on
        // purpose, not by accident.
        const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'background.ts'), 'utf8');
        const urls = source.match(/https?:\/\/[^\s'"`)]+/g) ?? [];
        const hosts = new Set(urls.map((u) => new URL(u).host));
        hosts.delete('mail.google.com');
        expect([...hosts]).toEqual([new URL(mockSetUninstallURL.mock.calls[0][0]).host]);
    });
});

describe('uninstall page reply address (ADR-039)', () => {
    const fromGmail = { id: 'our-extension-id', tab: { url: 'https://mail.google.com/mail/u/0/#inbox' } };
    const lastUrl = (): string => mockSetUninstallURL.mock.calls[mockSetUninstallURL.mock.calls.length - 1][0];

    test('the account on screen goes after #, never in the query', async () => {
        messageListeners[0]({ action: 'SET_UNINSTALL_ADDRESS', account: 'a+b@x.com' }, fromGmail, jest.fn());
        await flush();
        await flush();
        const url = new URL(lastUrl());
        expect(url.hash).toBe('#e=a%2Bb%40x.com');
        expect(url.search).toBe('?v=1.9.0');
        expect(localStore.uninstallReplyAddress).toBe('a+b@x.com');
    });

    test('a restarted worker sets the stored address again', async () => {
        localStore.uninstallReplyAddress = 'me@x.com';
        loadWorker();
        await flush();
        await flush();
        expect(new URL(lastUrl()).hash).toBe('#e=me%40x.com');
    });

    test.each([
        ['another extension', { id: 'someone-else', tab: { url: 'https://mail.google.com/mail/u/0/' } }],
        ['a page that is not Gmail', { id: 'our-extension-id', tab: { url: 'https://example.com/' } }],
        ['no tab at all', { id: 'our-extension-id' }],
    ])('is ignored from %s', async (_name, sender) => {
        const before = mockSetUninstallURL.mock.calls.length;
        messageListeners[0]({ action: 'SET_UNINSTALL_ADDRESS', account: 'me@x.com' }, sender, jest.fn());
        await flush();
        await flush();
        expect(mockSetUninstallURL.mock.calls.length).toBe(before);
    });

    test.each([['not an address'], ['a b@x.com'], ['me@x.com#x'], [42], ['x'.repeat(260) + '@x.com']])(
        'something that is not an address is not sent: %p',
        async (bad) => {
            const before = mockSetUninstallURL.mock.calls.length;
            messageListeners[0]({ action: 'SET_UNINSTALL_ADDRESS', account: bad }, fromGmail, jest.fn());
            await flush();
            await flush();
            expect(mockSetUninstallURL.mock.calls.length).toBe(before);
        }
    );

    test('does not hold the channel open', () => {
        expect(
            messageListeners[0]({ action: 'SET_UNINSTALL_ADDRESS', account: 'me@x.com' }, fromGmail, jest.fn())
        ).toBe(false);
    });
});

// ---------------------------------------------------------------------------
// MUTATE_SETTINGS handler: the single writer for account settings
// ---------------------------------------------------------------------------

describe('MUTATE_SETTINGS handler', () => {
    function send(message: any): Promise<any> {
        return new Promise((resolve) => {
            const held = messageListeners[0](message, {}, resolve);
            expect(held).toBe(true); // must hold the channel open for the async reply
        });
    }

    const tab = (id: string) => ({ id, title: id, type: 'label' as const, value: id });

    test('applies an op and answers with the written settings', async () => {
        const response = await send({
            action: 'MUTATE_SETTINGS',
            accountId: 'user@gmail.com',
            op: { kind: 'addTab', tab: tab('work') },
        });

        expect(response.ok).toBe(true);
        expect(response.settings.tabs.map((t: any) => t.id)).toContain('work');
        expect(response.settings.rev).toBe(1);
        expect(syncStore['account_user@gmail.com']).toBeDefined();
    });

    test('serializes concurrent mutations for the same account', async () => {
        const responses = await Promise.all([
            send({ action: 'MUTATE_SETTINGS', accountId: 'a@b.com', op: { kind: 'addTab', tab: tab('one') } }),
            send({ action: 'MUTATE_SETTINGS', accountId: 'a@b.com', op: { kind: 'addTab', tab: tab('two') } }),
            send({ action: 'MUTATE_SETTINGS', accountId: 'a@b.com', op: { kind: 'addTab', tab: tab('three') } }),
        ]);

        expect(responses.every((r) => r.ok)).toBe(true);
        const ids = syncStore['account_a@b.com'].tabs.map((t: any) => t.id);
        expect(ids).toEqual(expect.arrayContaining(['one', 'two', 'three']));
        expect(syncStore['account_a@b.com'].rev).toBe(3);
    });

    test('reports failure rather than throwing', async () => {
        const response = await send({
            action: 'MUTATE_SETTINGS',
            accountId: 'user@gmail.com',
            op: { kind: 'nonsense' } as any,
        });
        // An unknown op reduces to undefined, which cannot be written.
        expect(response.ok).toBe(false);
        expect(typeof response.error).toBe('string');
    });
});

// ---------------------------------------------------------------------------
// Message channel discipline
// ---------------------------------------------------------------------------

describe('message channel', () => {
    test('does not hold the channel open for messages it does not handle', () => {
        const held = messageListeners[0]({ action: 'SOMETHING_ELSE' }, {}, jest.fn());
        expect(held).toBe(false);
    });

    test('does not hold the channel open for UNINSTALL_SELF', () => {
        const held = messageListeners[0]({ action: 'UNINSTALL_SELF' }, {}, jest.fn());
        expect(held).toBe(false);
    });
});

// ---------------------------------------------------------------------------
// Re-enable, and the welcome page's hand-over
// ---------------------------------------------------------------------------

describe('a worker started by no install, update or browser start', () => {
    /** The worker defers this check a second so the lifecycle events can land first. */
    async function afterStartupCheck(): Promise<void> {
        jest.advanceTimersByTime(1000);
        jest.useRealTimers();
        await flush();
    }

    beforeEach(() => {
        // The copy the outer beforeEach loaded must not fire its own check
        // in the middle of these tests.
        clearLoadTimers();
        jest.useFakeTimers();
        jest.resetModules();
        setupChromeMocks();
        jest.isolateModules(() => {
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            require('../src/background');
        });
    });

    afterEach(() => jest.useRealTimers());

    test('was re-enabled, so it reaches the Gmail tabs disabling left dead', async () => {
        gmailTabs = [{ id: 7 }];
        mockTabsSendMessage.mockRejectedValueOnce(new Error('Could not establish connection'));

        await afterStartupCheck();

        expect(mockExecuteScript).toHaveBeenCalledWith({ target: { tabId: 7 }, files: ['js/content.js'] });
        expect(sessionStore.adoptedThisSession).toBe(true);
    });

    test('does it once a session, not on every wake-up', async () => {
        gmailTabs = [{ id: 7 }];
        sessionStore.adoptedThisSession = true;

        await afterStartupCheck();

        expect(mockExecuteScript).not.toHaveBeenCalled();
    });

    test('leaves a browser start to the manifest, which loads every tab fresh', async () => {
        gmailTabs = [{ id: 7 }];
        startupListeners.forEach((l) => l());

        await afterStartupCheck();

        expect(mockExecuteScript).not.toHaveBeenCalled();
    });
});

describe('ADOPT_GMAIL_TABS handler', () => {
    test('adopts the open Gmail tabs and answers', async () => {
        gmailTabs = [{ id: 3 }];
        mockTabsSendMessage.mockRejectedValueOnce(new Error('Could not establish connection'));
        const sendResponse = jest.fn();

        const held = messageListeners[0]({ action: 'ADOPT_GMAIL_TABS' }, {}, sendResponse);
        await flush();

        expect(held).toBe(true);
        expect(mockExecuteScript).toHaveBeenCalledWith({ target: { tabId: 3 }, files: ['js/content.js'] });
        expect(sendResponse).toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
    });
});

test('UNINSTALL_SELF answers, so the page that asked does not report a failure', () => {
    const sendResponse = jest.fn();
    messageListeners[0]({ action: 'UNINSTALL_SELF' }, {}, sendResponse);
    expect(sendResponse).toHaveBeenCalledWith({ ok: true });
});

test('a failed tour flag still gives the open Gmail tabs their tab bar', async () => {
    gmailTabs = [{ id: 5 }];
    (chrome.storage.local.set as jest.Mock).mockImplementation(() => {
        throw new Error('QUOTA_BYTES quota exceeded');
    });
    mockTabsSendMessage.mockRejectedValueOnce(new Error('Could not establish connection'));

    installedListeners[0]({ reason: 'install' });
    await flush();

    expect(mockExecuteScript).toHaveBeenCalledWith({ target: { tabId: 5 }, files: ['js/content.js'] });
});
