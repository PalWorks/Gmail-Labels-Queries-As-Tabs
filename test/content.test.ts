// SPDX-License-Identifier: AGPL-3.0-only
export {};
import { flush } from './helpers/async';

/**
 * content.test.ts
 *
 * Unit tests for content.ts initialization logic.
 * Tests extractEmailFromDOM() behavior indirectly, and verifies
 * the storage change listener triggers re-renders for relevant keys.
 *
 * content.ts has heavy side effects on import (MutationObserver, chrome
 * listeners), so we use jest.isolateModules() and careful mocking.
 */

// ---------------------------------------------------------------------------
// Shared mock infrastructure
// ---------------------------------------------------------------------------

// Store references to listeners registered during module import
let storageChangeListeners: Array<(changes: Record<string, any>, area: string) => void> = [];

/** The first-run tour flag. False in every test but the one that covers it. */
const mockTakePendingOnboarding = jest.fn().mockResolvedValue(false);
let messageListeners: Array<(message: any, sender: any, sendResponse: any) => void> = [];

const mockGetSettings = jest.fn();
const mockMigrate = jest.fn().mockResolvedValue(undefined);
const mockSaveSettings = jest.fn().mockResolvedValue(undefined);
const mockGetGlobalTheme = jest.fn().mockResolvedValue('system');
const mockMigrateTheme = jest.fn().mockResolvedValue(undefined);
const mockEnsureAccountRegistered = jest.fn().mockResolvedValue(undefined);
const mockRenderTabs = jest.fn();
const mockUpdateActiveTab = jest.fn();
const mockApplyTheme = jest.fn();
const mockListenForSystemThemeChanges = jest.fn();

// The shared state object that content.ts will mutate
const mockState: any = {
    currentSettings: null,
    currentUserEmail: null,
    initPromise: null,
    observer: null,
};

function setupGlobalMocks(): void {
    storageChangeListeners = [];
    messageListeners = [];

    (global as any).chrome = {
        storage: {
            sync: {
                get: jest.fn((_keys: any, cb: (result: any) => void) => cb({})),
                set: jest.fn((_items: any, cb?: () => void) => cb?.()),
                remove: jest.fn((_key: any, cb?: () => void) => cb?.()),
            },
            onChanged: {
                addListener: jest.fn((cb: any) => storageChangeListeners.push(cb)),
                removeListener: jest.fn((cb: any) => {
                    storageChangeListeners = storageChangeListeners.filter((l) => l !== cb);
                }),
            },
        },
        runtime: {
            lastError: null,
            getURL: jest.fn((path: string) => `chrome-extension://test-id/${path}`),
            onMessage: {
                addListener: jest.fn((cb: any) => messageListeners.push(cb)),
                removeListener: jest.fn((cb: any) => {
                    messageListeners = messageListeners.filter((l) => l !== cb);
                }),
            },
        },
    };

    // Mock MutationObserver
    (global as any).MutationObserver = jest.fn().mockImplementation(() => ({
        observe: jest.fn(),
        disconnect: jest.fn(),
        takeRecords: jest.fn(),
    }));
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '';
    document.title = '';
    mockState.currentSettings = null;
    mockState.currentUserEmail = null;
    mockState.initPromise = null;
    mockState.observer = null;
    mockGetSettings.mockReset();
    mockRenderTabs.mockReset();
    mockUpdateActiveTab.mockReset();
    mockApplyTheme.mockReset();
    mockListenForSystemThemeChanges.mockReset();
    mockMigrate.mockReset().mockResolvedValue(undefined);
    mockSaveSettings.mockReset().mockResolvedValue(undefined);
    mockGetGlobalTheme.mockReset().mockResolvedValue('system');
    mockMigrateTheme.mockReset().mockResolvedValue(undefined);
    setupGlobalMocks();
});

describe('extractEmailFromDOM (tested via initializeFromDOM)', () => {
    function importContent(): Promise<void> {
        return new Promise<void>((resolve) => {
            jest.isolateModules(() => {
                // Set up all required mocks before the import
                jest.doMock('../src/utils/storage', () => ({
                    getSettings: mockGetSettings,
                    migrateLegacySettingsIfNeeded: mockMigrate,
                    saveSettings: mockSaveSettings,
                    getGlobalTheme: mockGetGlobalTheme,
                    migrateThemeToGlobalIfNeeded: mockMigrateTheme,
                    ensureAccountRegistered: mockEnsureAccountRegistered,
                    GLOBAL_THEME_STORAGE_KEY: 'globalTheme',
                    takePendingOnboarding: mockTakePendingOnboarding,
                }));

                jest.doMock('../src/modules/state', () => ({
                    state: mockState,
                    TABS_BAR_ID: 'gmail-labels-as-tabs-bar',
                    TOOLBAR_SELECTORS: ['.G-atb'],
                    getAppSettings: () => mockState.currentSettings,
                    setAppSettings: (s: any) => {
                        mockState.currentSettings = s;
                    },
                    getUserEmail: () => mockState.currentUserEmail,
                    setUserEmail: (e: any) => {
                        mockState.currentUserEmail = e;
                    },
                }));

                jest.doMock('../src/modules/theme', () => ({
                    applyTheme: mockApplyTheme,
                    listenForSystemThemeChanges: mockListenForSystemThemeChanges,
                    matchBarToGmailSurface: jest.fn(),
                }));

                jest.doMock('../src/modules/unread', () => ({
                    handleUnreadUpdates: jest.fn(),
                    refreshCountsFromSidebar: jest.fn(),
                    watchSidebarCounts: jest.fn(() => () => {}),
                    computeKnownLabelTokens: jest.fn(() => []),
                }));

                jest.doMock('../src/modules/tabs', () => ({
                    renderTabs: mockRenderTabs,
                    createTabsBar: jest.fn(() => {
                        const el = document.createElement('div');
                        el.id = 'gmail-labels-as-tabs-bar';
                        return el;
                    }),
                    updateActiveTab: mockUpdateActiveTab,
                    setModalCallbacks: jest.fn(),
                    disposeTabs: jest.fn(),
                }));

                jest.doMock('../src/modules/modals', () => ({
                    showPinModal: jest.fn(),
                    showEditModal: jest.fn(),
                    showDeleteModal: jest.fn(),
                    toggleSettingsModal: jest.fn(),
                    setRenderCallback: jest.fn(),
                }));

                // eslint-disable-next-line @typescript-eslint/no-require-imports
                require('../src/content');
                resolve();
            });
        });
    }

    test('extracts email from document title', async () => {
        document.title = 'Inbox (3) - user@gmail.com - Gmail';
        mockGetSettings.mockResolvedValue({
            tabs: [],
            showUnreadCount: false,
            theme: 'system',
            rules: [],
        });

        await importContent();

        // Let initialisation settle. Turns, not milliseconds: see helpers/async.
        await flush();

        expect(mockState.currentUserEmail).toBe('user@gmail.com');
    });

    test('tells the worker which account is on screen, for the uninstall page (ADR-039)', async () => {
        document.title = 'Inbox (3) - user@gmail.com - Gmail';
        mockGetSettings.mockResolvedValue({ tabs: [], showUnreadCount: false, theme: 'system', rules: [] });
        const sendMessage = jest.fn().mockResolvedValue(undefined);
        (global as any).chrome.runtime.sendMessage = sendMessage;

        await importContent();
        await flush();
        expect(sendMessage).toHaveBeenCalledWith({ action: 'SET_UNINSTALL_ADDRESS', account: 'user@gmail.com' });

        // And again when the tab comes back into view, so the last account
        // looked at is the one the page offers.
        sendMessage.mockClear();
        document.dispatchEvent(new Event('visibilitychange'));
        expect(sendMessage).toHaveBeenCalledWith({ action: 'SET_UNINSTALL_ADDRESS', account: 'user@gmail.com' });
    });

    test('takes the account from the end of a thread title, not an address in the subject', async () => {
        document.title = 'Invoice from billing@vendor.com - user@gmail.com - Gmail';
        mockGetSettings.mockResolvedValue({ tabs: [], showUnreadCount: false, theme: 'system', rules: [] });

        await importContent();
        await flush();

        expect(mockState.currentUserEmail).toBe('user@gmail.com');
    });

    test('keeps looking for the account after a minute, at a slower rate', async () => {
        // A slow link or a login interstitial can keep the address out of the
        // page for over a minute. Giving up then left an empty bar for good.
        jest.useFakeTimers();
        document.title = 'Gmail';
        mockGetSettings.mockResolvedValue({ tabs: [], showUnreadCount: false, theme: 'system', rules: [] });
        await importContent();

        jest.advanceTimersByTime(61000);
        expect(mockState.currentUserEmail).toBeNull();

        document.title = 'Inbox - slow@gmail.com - Gmail';
        jest.advanceTimersByTime(5000);
        jest.useRealTimers();
        await flush();

        expect(mockState.currentUserEmail).toBe('slow@gmail.com');
    });

    test('extracts email from aria-label on account element', async () => {
        document.title = 'Gmail';

        const accountEl = document.createElement('a');
        accountEl.setAttribute('aria-label', 'Google Account: test@example.com');
        document.body.appendChild(accountEl);

        mockGetSettings.mockResolvedValue({
            tabs: [],
            showUnreadCount: false,
            theme: 'system',
            rules: [],
        });

        await importContent();
        await flush();

        expect(mockState.currentUserEmail).toBe('test@example.com');
    });

    test('no email in the DOM leaves the account undetected and arms the poller', async () => {
        // This used to assert that InboxSDK supplied the address. It
        // never did in a shipped build: the SDK's page world needs a
        // permission this extension does not declare, so `load()` never
        // settled. The mock made the fiction pass. The poller below is what
        // actually recovers this case, so that is what is tested now.
        document.title = 'Gmail';
        const setIntervalSpy = jest.spyOn(global, 'setInterval');
        mockGetSettings.mockResolvedValue({
            tabs: [],
            showUnreadCount: false,
            theme: 'system',
            rules: [],
        });

        await importContent();
        await flush(40);

        expect(mockState.currentUserEmail).toBeNull();

        const pollCall = setIntervalSpy.mock.calls.find(([, ms]) => ms === 1000);
        expect(pollCall).toBeDefined();

        // Gmail finishes painting and the address appears.
        document.title = 'Inbox - late@gmail.com - Gmail';
        (pollCall![0] as () => void)();
        await flush();

        expect(mockState.currentUserEmail).toBe('late@gmail.com');
        setIntervalSpy.mockRestore();
    });
});

describe('storage change listener', () => {
    function importContentAndGetListeners(): Promise<void> {
        return new Promise<void>((resolve) => {
            jest.isolateModules(() => {
                jest.doMock('../src/utils/storage', () => ({
                    getSettings: mockGetSettings,
                    migrateLegacySettingsIfNeeded: mockMigrate,
                    saveSettings: mockSaveSettings,
                    getGlobalTheme: mockGetGlobalTheme,
                    migrateThemeToGlobalIfNeeded: mockMigrateTheme,
                    ensureAccountRegistered: mockEnsureAccountRegistered,
                    GLOBAL_THEME_STORAGE_KEY: 'globalTheme',
                    takePendingOnboarding: mockTakePendingOnboarding,
                }));

                jest.doMock('../src/modules/state', () => ({
                    state: mockState,
                    TABS_BAR_ID: 'gmail-labels-as-tabs-bar',
                    TOOLBAR_SELECTORS: ['.G-atb'],
                    getAppSettings: () => mockState.currentSettings,
                    setAppSettings: (s: any) => {
                        mockState.currentSettings = s;
                    },
                    getUserEmail: () => mockState.currentUserEmail,
                    setUserEmail: (e: any) => {
                        mockState.currentUserEmail = e;
                    },
                }));

                jest.doMock('../src/modules/theme', () => ({
                    applyTheme: mockApplyTheme,
                    listenForSystemThemeChanges: mockListenForSystemThemeChanges,
                    matchBarToGmailSurface: jest.fn(),
                }));

                jest.doMock('../src/modules/unread', () => ({
                    handleUnreadUpdates: jest.fn(),
                    refreshCountsFromSidebar: jest.fn(),
                    watchSidebarCounts: jest.fn(() => () => {}),
                }));

                jest.doMock('../src/modules/tabs', () => ({
                    renderTabs: mockRenderTabs,
                    createTabsBar: jest.fn(() => {
                        const el = document.createElement('div');
                        el.id = 'gmail-labels-as-tabs-bar';
                        return el;
                    }),
                    updateActiveTab: mockUpdateActiveTab,
                    setModalCallbacks: jest.fn(),
                    disposeTabs: jest.fn(),
                }));

                jest.doMock('../src/modules/modals', () => ({
                    showPinModal: jest.fn(),
                    showEditModal: jest.fn(),
                    showDeleteModal: jest.fn(),
                    toggleSettingsModal: jest.fn(),
                    setRenderCallback: jest.fn(),
                }));

                // eslint-disable-next-line @typescript-eslint/no-require-imports
                require('../src/content');
                resolve();
            });
        });
    }

    test('triggers renderTabs when account key changes', async () => {
        document.title = 'Inbox - user@test.com - Gmail';
        const settings = { tabs: [], showUnreadCount: false, theme: 'system' as const, rules: [] };
        mockGetSettings.mockResolvedValue(settings);

        await importContentAndGetListeners();
        await flush();

        // Reset call count after init
        mockRenderTabs.mockClear();

        // Simulate storage change for the account key
        mockState.currentUserEmail = 'user@test.com';
        const listener = storageChangeListeners[0];
        if (listener) {
            listener({ 'account_user@test.com': { newValue: settings } }, 'sync');
            await flush();
            expect(mockRenderTabs).toHaveBeenCalled();
        }
    });

    test('ignores changes to irrelevant keys', async () => {
        document.title = 'Inbox - user@test.com - Gmail';
        const settings = { tabs: [], showUnreadCount: false, theme: 'system' as const, rules: [] };
        mockGetSettings.mockResolvedValue(settings);

        await importContentAndGetListeners();
        await flush();

        mockRenderTabs.mockClear();

        mockState.currentUserEmail = 'user@test.com';
        const listener = storageChangeListeners[0];
        if (listener) {
            listener({ unrelated_key: { newValue: 'something' } }, 'sync');
            await flush();
            expect(mockRenderTabs).not.toHaveBeenCalled();
        }
    });
});

// ---------------------------------------------------------------------------
// Injection + global theme application
// ---------------------------------------------------------------------------

describe('injection and theme', () => {
    function importContent(): Promise<void> {
        return new Promise<void>((resolve) => {
            jest.isolateModules(() => {
                jest.doMock('../src/utils/storage', () => ({
                    getSettings: mockGetSettings,
                    migrateLegacySettingsIfNeeded: mockMigrate,
                    saveSettings: mockSaveSettings,
                    getGlobalTheme: mockGetGlobalTheme,
                    migrateThemeToGlobalIfNeeded: mockMigrateTheme,
                    ensureAccountRegistered: mockEnsureAccountRegistered,
                    GLOBAL_THEME_STORAGE_KEY: 'globalTheme',
                    takePendingOnboarding: mockTakePendingOnboarding,
                }));
                jest.doMock('../src/modules/state', () => ({
                    state: mockState,
                    TABS_BAR_ID: 'gmail-labels-as-tabs-bar',
                    // The real list: a placement bug lives in what it matches.
                    TOOLBAR_SELECTORS: (jest.requireActual('../src/utils/selectors') as { TOOLBAR_SELECTORS: string[] })
                        .TOOLBAR_SELECTORS,
                    getAppSettings: () => mockState.currentSettings,
                    setAppSettings: (s: any) => {
                        mockState.currentSettings = s;
                    },
                    getUserEmail: () => mockState.currentUserEmail,
                    setUserEmail: (e: any) => {
                        mockState.currentUserEmail = e;
                    },
                }));
                jest.doMock('../src/modules/theme', () => ({
                    applyTheme: mockApplyTheme,
                    listenForSystemThemeChanges: mockListenForSystemThemeChanges,
                    matchBarToGmailSurface: jest.fn(),
                }));
                jest.doMock('../src/modules/unread', () => ({
                    handleUnreadUpdates: jest.fn(),
                    refreshCountsFromSidebar: jest.fn(),
                    watchSidebarCounts: jest.fn(() => () => {}),
                    computeKnownLabelTokens: jest.fn(() => []),
                }));
                jest.doMock('../src/modules/tabs', () => ({
                    renderTabs: mockRenderTabs,
                    createTabsBar: jest.fn(() => {
                        const el = document.createElement('div');
                        el.id = 'gmail-labels-as-tabs-bar';
                        return el;
                    }),
                    updateActiveTab: mockUpdateActiveTab,
                    setModalCallbacks: jest.fn(),
                    disposeTabs: jest.fn(),
                }));
                jest.doMock('../src/modules/modals', () => ({
                    showPinModal: jest.fn(),
                    showEditModal: jest.fn(),
                    showDeleteModal: jest.fn(),
                    toggleSettingsModal: jest.fn(),
                    setRenderCallback: jest.fn(),
                }));
                // eslint-disable-next-line @typescript-eslint/no-require-imports
                require('../src/content');
                resolve();
            });
        });
    }

    /** jsdom returns 0-height rects; force a visible toolbar so injection proceeds. */
    function addVisibleToolbar(): HTMLElement {
        const toolbar = document.createElement('div');
        toolbar.className = 'G-atb';
        toolbar.getBoundingClientRect = () =>
            ({
                height: 44,
                width: 200,
                top: 0,
                left: 0,
                right: 200,
                bottom: 44,
                x: 0,
                y: 0,
                toJSON: () => ({}),
            }) as DOMRect;
        document.body.appendChild(toolbar);
        return toolbar;
    }

    test('injects the tab bar immediately after the Gmail toolbar', async () => {
        const toolbar = addVisibleToolbar();
        document.title = 'Inbox - user@test.com - Gmail';
        mockGetSettings.mockResolvedValue({ tabs: [], showUnreadCount: false, theme: 'system', rules: [] });

        await importContent();
        await flush();

        const bar = document.getElementById('gmail-labels-as-tabs-bar');
        expect(bar).not.toBeNull();
        expect(toolbar.nextElementSibling).toBe(bar);
    });

    /** A visible toolbar inside a `[role="main"]` view, as Gmail draws the view on screen. */
    function addVisibleToolbarInMain(): HTMLElement {
        const main = document.createElement('div');
        main.setAttribute('role', 'main');
        const toolbar = addVisibleToolbar();
        main.appendChild(toolbar);
        document.body.appendChild(main);
        return toolbar;
    }

    test('prefers the toolbar of the view on screen over another visible toolbar', async () => {
        const outside = addVisibleToolbar();
        const inMain = addVisibleToolbarInMain();
        document.title = 'Inbox - user@test.com - Gmail';
        mockGetSettings.mockResolvedValue({ tabs: [], showUnreadCount: false, theme: 'system', rules: [] });

        await importContent();
        await flush();

        const bar = document.getElementById('gmail-labels-as-tabs-bar');
        expect(inMain.nextElementSibling).toBe(bar);
        expect(outside.nextElementSibling).not.toBe(bar);
    });

    // Reported 2026-12-02: the bar sat below the message list, or vanished, until
    // the page was reloaded. It had been placed after an element that was not a
    // toolbar, and the shortcut that skips the search accepted that spot forever.
    test('moves a bar that is not under a toolbar back under the visible one', async () => {
        let onMutation: (() => void) | null = null;
        (global as any).MutationObserver = jest.fn().mockImplementation((cb: () => void) => {
            onMutation = cb;
            return { observe: jest.fn(), disconnect: jest.fn(), takeRecords: jest.fn() };
        });
        const toolbar = addVisibleToolbarInMain();
        document.title = 'Inbox - user@test.com - Gmail';
        mockGetSettings.mockResolvedValue({ tabs: [], showUnreadCount: false, theme: 'system', rules: [] });

        await importContent();
        await flush();

        const bar = document.getElementById('gmail-labels-as-tabs-bar')!;
        // Gmail's container whose first child is the whole mail view.
        const container = document.createElement('div');
        container.className = 'aeF';
        const wholeView = document.createElement('div');
        wholeView.getBoundingClientRect = () =>
            ({
                height: 839,
                width: 900,
                top: 64,
                left: 0,
                right: 900,
                bottom: 903,
                x: 0,
                y: 64,
                toJSON: () => ({}),
            }) as DOMRect;
        container.appendChild(wholeView);
        document.body.appendChild(container);
        wholeView.insertAdjacentElement('afterend', bar);

        // Any Gmail mutation re-runs injection after the observer's debounce.
        expect(onMutation).not.toBeNull();
        onMutation!();
        await new Promise((r) => setTimeout(r, 150));

        expect(toolbar.nextElementSibling).toBe(bar);
    });

    test('no toolbar selector matches the element that holds the whole mail view', () => {
        // Measured 2026-12-03: `.aeF > div:first-child` is the view itself,
        // with `[role="main"]` inside it. A bar placed after it is below the list.
        const { TOOLBAR_SELECTORS: real } = jest.requireActual('../src/utils/selectors') as {
            TOOLBAR_SELECTORS: string[];
        };
        document.body.innerHTML = '<div class="aeF"><div class="nH"><div role="main"></div></div></div>';
        const view = document.querySelector('.aeF > div')!;
        expect(real.some((sel) => view.matches(sel))).toBe(false);
    });

    test('defers injection when no toolbar exists (no crash, bar not injected)', async () => {
        jest.useFakeTimers();
        try {
            document.title = 'Inbox - user@test.com - Gmail';
            mockGetSettings.mockResolvedValue({ tabs: [], showUnreadCount: false, theme: 'system', rules: [] });

            await importContent();

            // No toolbar in the DOM -> bar must not be injected yet.
            expect(document.getElementById('gmail-labels-as-tabs-bar')).toBeNull();

            // Advancing time must not crash and must not inject (still no toolbar).
            expect(() => jest.advanceTimersByTime(5000)).not.toThrow();
            expect(document.getElementById('gmail-labels-as-tabs-bar')).toBeNull();
        } finally {
            jest.clearAllTimers();
            jest.useRealTimers();
        }
    });

    test('applies the global theme on init', async () => {
        addVisibleToolbar();
        document.title = 'Inbox - user@test.com - Gmail';
        mockGetGlobalTheme.mockResolvedValue('dark');
        mockGetSettings.mockResolvedValue({ tabs: [], showUnreadCount: false, theme: 'system', rules: [] });

        await importContent();
        await flush();

        expect(mockApplyTheme).toHaveBeenCalledWith('dark');
    });

    test('reapplies theme when globalTheme changes in storage.local', async () => {
        document.title = 'Inbox - user@test.com - Gmail';
        mockGetSettings.mockResolvedValue({ tabs: [], showUnreadCount: false, theme: 'system', rules: [] });

        await importContent();
        await flush();
        mockApplyTheme.mockClear();

        const listener = storageChangeListeners[0];
        listener({ globalTheme: { newValue: 'light' } }, 'local');

        expect(mockApplyTheme).toHaveBeenCalledWith('light');
    });

    test('ignores local storage changes to unrelated keys', async () => {
        document.title = 'Inbox - user@test.com - Gmail';
        mockGetSettings.mockResolvedValue({ tabs: [], showUnreadCount: false, theme: 'system', rules: [] });

        await importContent();
        await flush();
        mockApplyTheme.mockClear();

        const listener = storageChangeListeners[0];
        listener({ somethingElse: { newValue: 1 } }, 'local');

        expect(mockApplyTheme).not.toHaveBeenCalled();
    });
});

// ---------------------------------------------------------------------------
// Handover
//
// Chrome does not reload a tab when the extension is updated, so the worker
// injects a fresh content script into the tab instead. That leaves two copies
// in one page for an instant. These cover this copy's side of the exchange:
// it answers the worker's ping, and it gets out of the way when a newer copy
// arrives.
// ---------------------------------------------------------------------------

describe('handover between two copies in one page', () => {
    let observerCallback: (() => void) | null = null;

    function importContent(): Promise<void> {
        return new Promise<void>((resolve) => {
            jest.isolateModules(() => {
                jest.doMock('../src/utils/storage', () => ({
                    getSettings: mockGetSettings,
                    migrateLegacySettingsIfNeeded: mockMigrate,
                    saveSettings: mockSaveSettings,
                    getGlobalTheme: mockGetGlobalTheme,
                    migrateThemeToGlobalIfNeeded: mockMigrateTheme,
                    ensureAccountRegistered: mockEnsureAccountRegistered,
                    GLOBAL_THEME_STORAGE_KEY: 'globalTheme',
                    takePendingOnboarding: mockTakePendingOnboarding,
                }));
                jest.doMock('../src/modules/state', () => ({
                    state: mockState,
                    TABS_BAR_ID: 'gmail-labels-as-tabs-bar',
                    TOOLBAR_SELECTORS: ['.G-atb'],
                    getAppSettings: () => mockState.currentSettings,
                    setAppSettings: (s: any) => {
                        mockState.currentSettings = s;
                    },
                    getUserEmail: () => mockState.currentUserEmail,
                    setUserEmail: (e: any) => {
                        mockState.currentUserEmail = e;
                    },
                }));
                jest.doMock('../src/modules/theme', () => ({
                    applyTheme: mockApplyTheme,
                    listenForSystemThemeChanges: mockListenForSystemThemeChanges,
                    matchBarToGmailSurface: jest.fn(),
                }));
                jest.doMock('../src/modules/unread', () => ({
                    handleUnreadUpdates: mockHandleUnreadUpdates,
                    refreshCountsFromSidebar: mockRefreshCounts,
                    markFeedCountsStale: mockMarkStale,
                    watchSidebarCounts: jest.fn(() => () => {}),
                    computeKnownLabelTokens: jest.fn(() => []),
                }));
                jest.doMock('../src/modules/tabs', () => ({
                    renderTabs: mockRenderTabs,
                    createTabsBar: jest.fn(() => {
                        const el = document.createElement('div');
                        el.id = 'gmail-labels-as-tabs-bar';
                        return el;
                    }),
                    updateActiveTab: mockUpdateActiveTab,
                    setModalCallbacks: jest.fn(),
                    disposeTabs: jest.fn(),
                }));
                jest.doMock('../src/modules/modals', () => ({
                    showPinModal: jest.fn(),
                    showEditModal: jest.fn(),
                    showDeleteModal: jest.fn(),
                    toggleSettingsModal: mockToggleSettings,
                    setRenderCallback: jest.fn(),
                }));
                jest.doMock('../src/modules/onboarding/onboardingModal', () => ({
                    showOnboarding: mockShowOnboarding,
                    SHOW_ONBOARDING_ACTION: 'SHOW_ONBOARDING',
                }));
                // eslint-disable-next-line @typescript-eslint/no-require-imports
                require('../src/content');
                resolve();
            });
        });
    }

    const mockToggleSettings = jest.fn();
    const mockHandleUnreadUpdates = jest.fn();
    const mockRefreshCounts = jest.fn();
    const mockMarkStale = jest.fn();
    /** Opens a stand-in for the tour, so a later stand-down has one to hand on. */
    const mockShowOnboarding = jest.fn(() => {
        if (document.querySelector('.glt-ob-scrim')) return;
        const scrim = document.createElement('div');
        scrim.className = 'glt-ob-scrim';
        document.body.appendChild(scrim);
    });

    function addVisibleToolbar(): void {
        const toolbar = document.createElement('div');
        toolbar.className = 'G-atb';
        toolbar.getBoundingClientRect = () =>
            ({
                height: 44,
                width: 200,
                top: 0,
                left: 0,
                right: 200,
                bottom: 44,
                x: 0,
                y: 0,
                toJSON: () => ({}),
            }) as DOMRect;
        document.body.appendChild(toolbar);
    }

    beforeEach(() => {
        mockToggleSettings.mockReset();
        mockShowOnboarding.mockClear();
        mockTakePendingOnboarding.mockReset().mockResolvedValue(false);
        observerCallback = null;
        (global as any).MutationObserver = jest.fn().mockImplementation((cb: () => void) => {
            observerCallback = cb;
            return { observe: jest.fn(), disconnect: jest.fn(), takeRecords: jest.fn() };
        });
    });

    test('answers the worker ping, which is how it is counted as alive', async () => {
        await importContent();
        await flush();
        const sendResponse = jest.fn();

        const held = messageListeners[0]({ action: 'PING' }, {}, sendResponse);

        expect(sendResponse).toHaveBeenCalledWith({ ok: true });
        // Answered on the spot: holding the channel open would leave the
        // worker's promise pending and every tab looking unreachable.
        expect(held).toBe(false);
    });

    test('a forged unread event from the page passes on only well-formed counts', async () => {
        await importContent();
        await flush();
        mockHandleUnreadUpdates.mockClear();

        document.dispatchEvent(
            new CustomEvent('gmailTabs:unreadUpdate', {
                detail: [
                    { label: 'Work', count: 'pwned' },
                    { label: 'Work', count: -1 },
                    { label: 'x'.repeat(81), count: 1 },
                    { label: 'Work', count: 3 },
                ],
            })
        );
        expect(mockHandleUnreadUpdates).toHaveBeenCalledWith([{ label: 'Work', count: 3 }]);

        mockHandleUnreadUpdates.mockClear();
        document.dispatchEvent(new CustomEvent('gmailTabs:unreadUpdate', { detail: [{ label: 'Work', count: 1.5 }] }));
        expect(mockHandleUnreadUpdates).not.toHaveBeenCalled();
    });

    test('Gmail committing a change to mail re-reads feed counts once it settles (1.12.2)', async () => {
        await importContent();
        await flush();
        mockMarkStale.mockClear();
        mockRefreshCounts.mockClear();
        for (let i = 0; i < 3; i++) document.dispatchEvent(new CustomEvent('gmailTabs:mailActivity'));
        expect(mockMarkStale).not.toHaveBeenCalled();
        await new Promise((r) => setTimeout(r, 1700));
        expect(mockMarkStale).toHaveBeenCalledTimes(1);
        expect(mockRefreshCounts).toHaveBeenCalledTimes(1);
    });

    test('constant Gmail traffic still re-reads within the max wait, then once more when it goes quiet (1.12.2)', async () => {
        await importContent();
        await flush();
        jest.useFakeTimers();
        try {
            mockMarkStale.mockClear();
            for (let t = 0; t <= 11_000; t += 1000) {
                document.dispatchEvent(new CustomEvent('gmailTabs:mailActivity'));
                jest.advanceTimersByTime(1000);
            }
            expect(mockMarkStale).toHaveBeenCalledTimes(1);
            // The quiet follow-up comes, but not sooner than the minimum gap
            // after the forced re-read (at 10 s): at 15 s.
            jest.advanceTimersByTime(2500);
            expect(mockMarkStale).toHaveBeenCalledTimes(1);
            jest.advanceTimersByTime(1000);
            expect(mockMarkStale).toHaveBeenCalledTimes(2);
            // A forged or busy signal right after still waits its turn.
            document.dispatchEvent(new CustomEvent('gmailTabs:mailActivity'));
            jest.advanceTimersByTime(2000);
            expect(mockMarkStale).toHaveBeenCalledTimes(2);
            jest.advanceTimersByTime(4000);
            expect(mockMarkStale).toHaveBeenCalledTimes(3);
        } finally {
            jest.useRealTimers();
        }
    });

    test("the ping names this Gmail's account, so the popup opens Settings on it", async () => {
        await importContent();
        await flush();
        mockState.currentUserEmail = 'work@company.example';
        const sendResponse = jest.fn();

        messageListeners[0]({ action: 'PING' }, {}, sendResponse);

        // The popup reads the account from this reply (popup.ts openOptions).
        // In 1.9.0 as first submitted it rode on TOGGLE_SETTINGS instead, so
        // the popup never saw it.
        expect(sendResponse).toHaveBeenCalledWith({ ok: true, account: 'work@company.example' });
    });

    test('clears a previous copy tab bar off the page as it starts', async () => {
        const stale = document.createElement('div');
        stale.id = 'gmail-labels-as-tabs-bar';
        stale.dataset.fromTheOldCopy = 'yes';
        document.body.appendChild(stale);
        addVisibleToolbar();

        await importContent();
        await flush();

        const bar = document.getElementById('gmail-labels-as-tabs-bar');
        expect(bar).not.toBeNull();
        expect(bar!.dataset.fromTheOldCopy).toBeUndefined();
    });

    test('removes its own tab bar when a newer copy takes the page over', async () => {
        addVisibleToolbar();
        await importContent();
        await flush();
        expect(document.getElementById('gmail-labels-as-tabs-bar')).not.toBeNull();

        document.dispatchEvent(new CustomEvent('gmailTabs:standDown'));

        expect(document.getElementById('gmail-labels-as-tabs-bar')).toBeNull();
    });

    test('does not put the bar back after standing down', async () => {
        // The observer is disconnected on stand-down, but a mutation already
        // queued still arrives. Without the guard, the copy that just handed
        // over re-injects a bar whose buttons can no longer reach storage.
        addVisibleToolbar();
        await importContent();
        await flush();

        document.dispatchEvent(new CustomEvent('gmailTabs:standDown'));
        observerCallback?.();
        await new Promise((r) => setTimeout(r, 150));

        expect(document.getElementById('gmail-labels-as-tabs-bar')).toBeNull();
    });

    test('takes its chrome listeners with it, so only the live copy answers', async () => {
        // Two live copies of one version share chrome.runtime: a tab still
        // loading at install gets the manifest's copy and the worker's. Left
        // registered, both toggled the settings modal, so Configure did nothing.
        await importContent();
        await flush();
        expect(messageListeners).toHaveLength(1);
        expect(storageChangeListeners).toHaveLength(1);

        await importContent();
        await flush();

        expect(messageListeners).toHaveLength(1);
        expect(storageChangeListeners).toHaveLength(1);
        const sendResponse = jest.fn();
        messageListeners[0]({ action: 'TOGGLE_SETTINGS' }, {}, sendResponse);
        expect(mockToggleSettings).toHaveBeenCalledTimes(1);
        expect(sendResponse).toHaveBeenCalledWith({ ok: true });
    });

    test('hands an open first-run tour to the copy that takes over', async () => {
        mockTakePendingOnboarding.mockResolvedValueOnce(true);
        await importContent();
        await flush();
        expect(mockShowOnboarding).toHaveBeenCalledTimes(1);

        // The flag is spent. The newcomer clears the page, tour included, so
        // without the handover the user never sees the tour at all.
        await importContent();
        await new Promise((r) => setTimeout(r, 10));

        expect(mockShowOnboarding).toHaveBeenCalledTimes(2);
        expect(document.querySelector('.glt-ob-scrim')).not.toBeNull();
    });

    test('passes the tour on when it was taken over while reading the flag', async () => {
        let answer!: (pending: boolean) => void;
        mockTakePendingOnboarding.mockImplementationOnce(() => new Promise((r) => (answer = r)));
        await importContent();
        await flush();

        await importContent();
        await flush();
        const handedOn = jest.fn();
        document.addEventListener('gmailTabs:tourHandover', handedOn);
        answer(true);
        await new Promise((r) => setTimeout(r, 10));

        // Shown once, by the copy that owns the page: the one that stood down
        // hands it on instead of opening a tour whose buttons are dead.
        expect(handedOn).toHaveBeenCalledTimes(1);
        expect(mockShowOnboarding).toHaveBeenCalledTimes(1);
        expect(document.querySelector('.glt-ob-scrim')).not.toBeNull();
    });
});
