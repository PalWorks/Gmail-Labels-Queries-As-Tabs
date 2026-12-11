// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * tabs.test.ts
 *
 * Unit tests for the tabs module.
 * Covers createTabsBar(), renderTabs(), updateActiveTab(), and tab click behavior.
 */

import { Tab } from '../src/utils/storage';

// ---------------------------------------------------------------------------
// Mock Dependencies
// ---------------------------------------------------------------------------

const mockState = {
    currentSettings: null as any,
    currentUserEmail: null as string | null,
    initPromise: null,
    observer: null,
};

jest.mock('../src/modules/state', () => ({
    state: mockState,
    TABS_BAR_ID: 'gmail-labels-as-tabs-bar',
    getAppSettings: () => mockState.currentSettings,
    setAppSettings: (v: any) => {
        mockState.currentSettings = v;
    },
    getUserEmail: () => mockState.currentUserEmail,
    setUserEmail: (v: any) => {
        mockState.currentUserEmail = v;
    },
}));

jest.mock('../src/modules/unread', () => ({
    updateUnreadCount: jest.fn(),
}));

jest.mock('../src/modules/dragdrop', () => ({
    isMoveMode: false,
    setMoveMode: jest.fn(),
    handleDragStart: jest.fn(),
    handleDragOver: jest.fn(),
    handleDragEnter: jest.fn(),
    handleDragLeave: jest.fn(),
    createHandleDrop: jest.fn(() => jest.fn()),
    handleDragEnd: jest.fn(),
}));

import { createTabsBar, renderTabs, updateActiveTab, setModalCallbacks, openTabAt } from '../src/modules/tabs';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const mockTabs: Tab[] = [
    { id: 'tab-1', title: 'Inbox', value: '#inbox', type: 'hash' },
    { id: 'tab-2', title: 'Work', value: 'Work', type: 'label' },
    { id: 'tab-3', title: 'Starred', value: '#starred', type: 'hash' },
];

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
    document.body.innerHTML = '';
    mockState.currentSettings = null;
    mockState.currentUserEmail = null;
    window.location.hash = '';

    setModalCallbacks({
        showPinModal: jest.fn(),
        showEditModal: jest.fn(),
        showDeleteModal: jest.fn(),
        toggleSettingsModal: jest.fn(),
    });
});

// ---------------------------------------------------------------------------
// createTabsBar
// ---------------------------------------------------------------------------

describe('createTabsBar', () => {
    test('returns element with correct id', () => {
        const bar = createTabsBar();
        expect(bar.id).toBe('gmail-labels-as-tabs-bar');
    });

    test('returns element with correct class', () => {
        const bar = createTabsBar();
        expect(bar.className).toBe('gmail-tabs-bar');
    });

    test('returns a div element', () => {
        const bar = createTabsBar();
        expect(bar.tagName).toBe('DIV');
    });
});

// ---------------------------------------------------------------------------
// renderTabs
// ---------------------------------------------------------------------------

describe('renderTabs', () => {
    test('exits early when bar element is absent', () => {
        mockState.currentSettings = { tabs: mockTabs, showUnreadCount: false, theme: 'system', rules: [] };
        expect(() => renderTabs()).not.toThrow();
    });

    test('exits early when settings is null', () => {
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = null;

        expect(() => renderTabs()).not.toThrow();
        expect(bar.children.length).toBe(0);
    });

    test('tab colors show as outlines unless the dot is chosen (1.12.1)', () => {
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = { tabs: mockTabs, showUnreadCount: false, theme: 'system', rules: [] };
        renderTabs();
        expect(bar.classList.contains('glt-color-outline')).toBe(true);
        mockState.currentSettings = { ...mockState.currentSettings, tabColorStyle: 'dot' };
        renderTabs();
        expect(bar.classList.contains('glt-color-outline')).toBe(false);
        mockState.currentSettings = { ...mockState.currentSettings, tabColorStyle: 'outline' };
        renderTabs();
        expect(bar.classList.contains('glt-color-outline')).toBe(true);
    });

    test('the first nine tabs name their shortcut; none when turned off', () => {
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = { tabs: mockTabs, showUnreadCount: false, theme: 'system', rules: [] };
        renderTabs();
        const first = bar.querySelector('.tab-name') as HTMLElement;
        expect(first.getAttribute('aria-keyshortcuts')).toBe('Alt+Shift+1');
        expect(first.title).toMatch(/, (Alt|Option)\+Shift\+1$/);

        mockState.currentSettings = { ...mockState.currentSettings, keyboardShortcuts: false };
        renderTabs();
        const off = bar.querySelector('.tab-name') as HTMLElement;
        expect(off.hasAttribute('aria-keyshortcuts')).toBe(false);
        expect(off.title).toBe(mockTabs[0].title);
    });

    test('openTabAt opens the tab at that position, false past the end', () => {
        mockState.currentSettings = { tabs: mockTabs, showUnreadCount: false, theme: 'system', rules: [] };
        window.location.hash = '#inbox';
        expect(openTabAt(mockTabs.length)).toBe(false);
        expect(openTabAt(1)).toBe(true);
        expect(window.location.hash).toBe('#label/Work');
    });

    test('renders correct number of tab elements', () => {
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = { tabs: mockTabs, showUnreadCount: false, theme: 'system', rules: [] };

        renderTabs();

        const tabElements = bar.querySelectorAll('.gmail-tab');
        expect(tabElements.length).toBe(3);
    });

    test('renders tab titles correctly', () => {
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = { tabs: mockTabs, showUnreadCount: false, theme: 'system', rules: [] };

        renderTabs();

        const names = bar.querySelectorAll('.tab-name');
        expect(names[0].textContent).toBe('Inbox');
        expect(names[1].textContent).toBe('Work');
        expect(names[2].textContent).toBe('Starred');
    });

    test('sets correct data attributes on tabs', () => {
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = { tabs: mockTabs, showUnreadCount: false, theme: 'system', rules: [] };

        renderTabs();

        const tabElements = bar.querySelectorAll('.gmail-tab');
        const firstTab = tabElements[0] as HTMLElement;
        expect(firstTab.dataset.value).toBe('#inbox');
        expect(firstTab.dataset.type).toBe('hash');
        expect(firstTab.dataset.index).toBe('0');
    });

    test('creates Save View and Manage action buttons', () => {
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = { tabs: mockTabs, showUnreadCount: false, theme: 'system', rules: [] };

        renderTabs();

        expect(bar.querySelector('.save-view-btn')).not.toBeNull();
        expect(bar.querySelector('.manage-btn')).not.toBeNull();
    });

    test('creates menu button on each tab', () => {
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = { tabs: mockTabs, showUnreadCount: false, theme: 'system', rules: [] };

        renderTabs();

        const menuBtns = bar.querySelectorAll('.gmail-tab-menu-btn');
        expect(menuBtns.length).toBe(3);
    });
});

// ---------------------------------------------------------------------------
// updateActiveTab
// ---------------------------------------------------------------------------

describe('updateActiveTab', () => {
    function setupBarWithTabs(): HTMLElement {
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = { tabs: mockTabs, showUnreadCount: false, theme: 'system', rules: [] };
        renderTabs();
        return bar;
    }

    test('highlights the matching hash tab', () => {
        const bar = setupBarWithTabs();
        window.location.hash = '#inbox';

        updateActiveTab();

        const tabs = bar.querySelectorAll('.gmail-tab');
        expect(tabs[0].classList.contains('active')).toBe(true);
        expect(tabs[1].classList.contains('active')).toBe(false);
        expect(tabs[2].classList.contains('active')).toBe(false);
    });

    test('highlights the matching label tab', () => {
        const bar = setupBarWithTabs();
        window.location.hash = '#label/Work';

        updateActiveTab();

        const tabs = bar.querySelectorAll('.gmail-tab');
        expect(tabs[0].classList.contains('active')).toBe(false);
        expect(tabs[1].classList.contains('active')).toBe(true);
    });

    test('clears previous active when hash changes', () => {
        const bar = setupBarWithTabs();

        window.location.hash = '#inbox';
        updateActiveTab();
        expect(bar.querySelectorAll('.gmail-tab')[0].classList.contains('active')).toBe(true);

        window.location.hash = '#starred';
        updateActiveTab();

        const tabs = bar.querySelectorAll('.gmail-tab');
        expect(tabs[0].classList.contains('active')).toBe(false);
        expect(tabs[2].classList.contains('active')).toBe(true);
    });

    test('no tab highlighted when hash matches nothing', () => {
        const bar = setupBarWithTabs();
        window.location.hash = '#drafts';

        updateActiveTab();

        const activeTabs = bar.querySelectorAll('.gmail-tab.active');
        expect(activeTabs.length).toBe(0);
    });
});

// ---------------------------------------------------------------------------
// updateActiveTab and nested labels
//
// Gmail writes a nested label as one encoded path, so a parent's name is a
// prefix of every child's. Reported on 2026-09-24: opening
// "Delete/OnlineOrderNotifications" lit its tab and the "Delete" tab with it.
// ---------------------------------------------------------------------------

describe('updateActiveTab with nested labels', () => {
    const nested: Tab[] = [
        { id: 'tab-1', title: 'Inbox', value: '#inbox', type: 'hash' },
        { id: 'tab-2', title: 'Delete', value: 'Delete', type: 'label' },
        { id: 'tab-3', title: 'OnlineOrders', value: 'Delete/OnlineOrderNotifications', type: 'label' },
        { id: 'tab-4', title: 'Deleted Items', value: 'Deleted Items', type: 'label' },
    ];

    function setupNestedBar(): HTMLElement {
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = { tabs: nested, showUnreadCount: false, theme: 'system', rules: [] };
        renderTabs();
        return bar;
    }

    /** The titles of every tab currently highlighted. */
    function activeTitles(bar: HTMLElement): string[] {
        return Array.from(bar.querySelectorAll<HTMLElement>('.gmail-tab.active')).map(
            (t) => t.querySelector('.tab-name')?.textContent?.trim() ?? ''
        );
    }

    test('a sublabel lights its own tab, not its parent as well', () => {
        const bar = setupNestedBar();
        window.location.hash = '#label/Delete%2FOnlineOrderNotifications';

        updateActiveTab();

        expect(activeTitles(bar)).toEqual(['OnlineOrders']);
    });

    test('the parent stays lit while a sublabel with no tab of its own is open', () => {
        // The most specific thing the bar can say is "you are inside Delete".
        const bar = setupNestedBar();
        window.location.hash = '#label/Delete%2FSpamletters';

        updateActiveTab();

        expect(activeTitles(bar)).toEqual(['Delete']);
    });

    test('an open thread keeps its label tab lit', () => {
        // Gmail appends the thread id to the label path.
        const bar = setupNestedBar();
        window.location.hash = '#label/Delete%2FOnlineOrderNotifications/FMfcgzQbgClcJBgGqJVCRrRqQpgLDLPG';

        updateActiveTab();

        expect(activeTitles(bar)).toEqual(['OnlineOrders']);
    });

    test('a page of results keeps the label lit', () => {
        const bar = setupNestedBar();
        window.location.hash = '#label/Delete/p2';

        updateActiveTab();

        expect(activeTitles(bar)).toEqual(['Delete']);
    });

    test('nesting is a path separator, not a bare prefix', () => {
        // "Delete" must not light up for "Deleted Items".
        const bar = setupNestedBar();
        window.location.hash = '#label/Deleted+Items';

        updateActiveTab();

        expect(activeTitles(bar)).toEqual(['Deleted Items']);
    });

    test('the parent alone lights up for the parent itself', () => {
        const bar = setupNestedBar();
        window.location.hash = '#label/Delete';

        updateActiveTab();

        expect(activeTitles(bar)).toEqual(['Delete']);
    });

    test('a label with a space is matched through its encoding', () => {
        const bar = setupNestedBar();
        window.location.hash = '#label/Deleted%20Items';

        updateActiveTab();

        expect(activeTitles(bar)).toEqual(['Deleted Items']);
    });

    test('a malformed escape does not throw or light anything', () => {
        const bar = setupNestedBar();
        window.location.hash = '#label/%E0%A4';

        expect(() => updateActiveTab()).not.toThrow();
        expect(activeTitles(bar)).toEqual([]);
    });

    test('aria-current follows the same single tab', () => {
        const bar = setupNestedBar();
        window.location.hash = '#label/Delete%2FOnlineOrderNotifications';

        updateActiveTab();

        const marked = bar.querySelectorAll('.tab-name[aria-current="page"]');
        expect(marked).toHaveLength(1);
        expect(marked[0].textContent?.trim()).toBe('OnlineOrders');
    });
});

// ---------------------------------------------------------------------------
// Tab Click Behavior
// ---------------------------------------------------------------------------

describe('tab click behavior', () => {
    test('clicking a hash tab sets window.location.hash', () => {
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = { tabs: mockTabs, showUnreadCount: false, theme: 'system', rules: [] };

        renderTabs();

        const tabElements = bar.querySelectorAll('.gmail-tab');
        const inboxTab = tabElements[0] as HTMLElement;
        const nameSpan = inboxTab.querySelector('.tab-name') as HTMLElement;
        nameSpan.click();

        expect(window.location.hash).toBe('#inbox');
    });

    test('clicking a tab saved from the advanced search form opens the search, not the form', () => {
        const bar = createTabsBar();
        document.body.appendChild(bar);
        const deals = {
            id: 'deals',
            title: 'DEALS',
            type: 'hash' as const,
            value: '#advanced-search/subset=all&has=has%3Agreen-check&within=1m&date=2026/12/02',
        };
        mockState.currentSettings = { tabs: [deals], showUnreadCount: false, theme: 'system', rules: [] };
        renderTabs();

        const tabEl = bar.querySelector('.gmail-tab') as HTMLElement;
        (tabEl.querySelector('.tab-name') as HTMLElement).click();

        expect(window.location.hash).toBe('#search/has%3Agreen-check+newer_than%3A1m');
        expect(tabEl.classList.contains('active')).toBe(true);
    });

    test('clicking a label tab sets encoded label hash', () => {
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = { tabs: mockTabs, showUnreadCount: false, theme: 'system', rules: [] };

        renderTabs();

        const tabElements = bar.querySelectorAll('.gmail-tab');
        const workTab = tabElements[1] as HTMLElement;
        const nameSpan = workTab.querySelector('.tab-name') as HTMLElement;
        nameSpan.click();

        expect(window.location.hash).toBe('#label/Work');
    });
});

// ---------------------------------------------------------------------------
// Dropdown menu
// ---------------------------------------------------------------------------

describe('tab dropdown menu', () => {
    function renderBar() {
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = { tabs: mockTabs, showUnreadCount: false, theme: 'system', rules: [] };
        renderTabs();
        return bar;
    }

    test('opens a dropdown when the menu button is clicked', () => {
        const bar = renderBar();
        const menuBtn = bar.querySelector('.gmail-tab-menu-btn') as HTMLElement;
        menuBtn.click();

        const dropdown = document.querySelector('.gmail-tab-dropdown');
        expect(dropdown).not.toBeNull();
        expect(dropdown!.querySelectorAll('.gmail-tab-dropdown-item').length).toBeGreaterThanOrEqual(3);
    });

    test('Edit Tab item invokes the edit modal callback', () => {
        const showEditModal = jest.fn();
        setModalCallbacks({
            showPinModal: jest.fn(),
            showEditModal,
            showDeleteModal: jest.fn(),
            toggleSettingsModal: jest.fn(),
        });

        const bar = renderBar();
        (bar.querySelector('.gmail-tab-menu-btn') as HTMLElement).click();

        const items = Array.from(document.querySelectorAll('.gmail-tab-dropdown-item')) as HTMLElement[];
        const editItem = items.find((i) => i.textContent?.includes('Edit'))!;
        editItem.click();

        expect(showEditModal).toHaveBeenCalledWith(mockTabs[0]);
    });

    test('Remove tab item invokes the delete modal callback', () => {
        const showDeleteModal = jest.fn();
        setModalCallbacks({
            showPinModal: jest.fn(),
            showEditModal: jest.fn(),
            showDeleteModal,
            toggleSettingsModal: jest.fn(),
        });

        const bar = renderBar();
        (bar.querySelector('.gmail-tab-menu-btn') as HTMLElement).click();

        const items = Array.from(document.querySelectorAll('.gmail-tab-dropdown-item')) as HTMLElement[];
        const closeItem = items.find((i) => i.textContent?.includes('Remove tab'))!;
        closeItem.click();

        expect(showDeleteModal).toHaveBeenCalledWith(mockTabs[0]);
    });

    test('Manage button invokes the settings-modal callback', () => {
        const toggleSettingsModal = jest.fn();
        setModalCallbacks({
            showPinModal: jest.fn(),
            showEditModal: jest.fn(),
            showDeleteModal: jest.fn(),
            toggleSettingsModal,
        });

        const bar = renderBar();
        (bar.querySelector('.manage-btn') as HTMLElement).click();

        expect(toggleSettingsModal).toHaveBeenCalled();
    });

    test('Save View button invokes the pin-modal callback', () => {
        const showPinModal = jest.fn();
        setModalCallbacks({
            showPinModal,
            showEditModal: jest.fn(),
            showDeleteModal: jest.fn(),
            toggleSettingsModal: jest.fn(),
        });

        const bar = renderBar();
        (bar.querySelector('.save-view-btn') as HTMLElement).click();

        expect(showPinModal).toHaveBeenCalled();
    });
});

// ---------------------------------------------------------------------------
// Accessibility
// ---------------------------------------------------------------------------

describe('accessibility', () => {
    function renderBar() {
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = { tabs: mockTabs, showUnreadCount: false, theme: 'system', rules: [] };
        renderTabs();
        return bar;
    }

    test('the bar is a labelled toolbar', () => {
        const bar = renderBar();
        expect(bar.getAttribute('role')).toBe('toolbar');
        expect(bar.getAttribute('aria-label')).toBe('Gmail tabs');
    });

    test('tab names are focusable buttons with labels', () => {
        const bar = renderBar();
        const name = bar.querySelector('.tab-name') as HTMLElement;
        expect(name.getAttribute('role')).toBe('button');
        expect(name.getAttribute('tabindex')).toBe('0');
        expect(name.getAttribute('aria-label')).toBe('Inbox');
    });

    test('pressing Enter on a tab name navigates', () => {
        const bar = renderBar();
        const name = bar.querySelectorAll('.tab-name')[1] as HTMLElement; // Work (label)
        name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        expect(window.location.hash).toBe('#label/Work');
    });

    test('ArrowRight moves focus to the next tab name', () => {
        const bar = renderBar();
        const names = bar.querySelectorAll('.tab-name');
        (names[0] as HTMLElement).focus();
        (names[0] as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        expect(document.activeElement).toBe(names[1]);
    });

    test('menu button exposes a collapsed popup that expands on open', () => {
        const bar = renderBar();
        const menuBtn = bar.querySelector('.gmail-tab-menu-btn') as HTMLElement;
        expect(menuBtn.getAttribute('aria-haspopup')).toBe('menu');
        expect(menuBtn.getAttribute('aria-expanded')).toBe('false');

        menuBtn.click();
        expect(menuBtn.getAttribute('aria-expanded')).toBe('true');

        const menu = document.querySelector('.gmail-tab-dropdown');
        expect(menu?.getAttribute('role')).toBe('menu');
        expect(menu?.querySelectorAll('[role="menuitem"]').length).toBeGreaterThanOrEqual(3);
    });

    test('Escape closes an open menu', () => {
        const bar = renderBar();
        (bar.querySelector('.gmail-tab-menu-btn') as HTMLElement).click();
        const menu = document.querySelector('.gmail-tab-dropdown') as HTMLElement;
        menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(document.querySelector('.gmail-tab-dropdown')).toBeNull();
    });

    test('the active tab name is marked aria-current', () => {
        window.location.hash = '#inbox';
        const bar = renderBar();
        const inboxName = bar.querySelector('.tab-name') as HTMLElement;
        expect(inboxName.getAttribute('aria-current')).toBe('page');
    });

    test('toolbar action buttons are labelled buttons', () => {
        const bar = renderBar();
        const manage = bar.querySelector('.manage-btn') as HTMLElement;
        const save = bar.querySelector('.save-view-btn') as HTMLElement;
        expect(manage.getAttribute('role')).toBe('button');
        expect(manage.getAttribute('aria-label')).toBeTruthy();
        expect(save.getAttribute('role')).toBe('button');
        expect(save.getAttribute('aria-label')).toBeTruthy();
    });
});

// ---------------------------------------------------------------------------
// updateActiveTab and pinned #label/ hash tabs (ADR-026)
// ---------------------------------------------------------------------------

describe('updateActiveTab with pinned #label/ hash tabs', () => {
    const pinned: Tab[] = [
        { id: 'tab-1', title: 'Inbox', value: '#inbox', type: 'hash' },
        { id: 'tab-2', title: 'Work', value: '#label/Work', type: 'hash' },
        { id: 'tab-3', title: 'Clients', value: '#label/Work%2FClients', type: 'hash' },
    ];

    function setupPinnedBar(): HTMLElement {
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = { tabs: pinned, showUnreadCount: false, theme: 'system', rules: [] };
        renderTabs();
        return bar;
    }

    function activeTitles(bar: HTMLElement): string[] {
        return Array.from(bar.querySelectorAll<HTMLElement>('.gmail-tab.active')).map(
            (t) => t.querySelector('.tab-name')?.textContent?.trim() ?? ''
        );
    }

    test('an open thread keeps a pinned label view lit', () => {
        const bar = setupPinnedBar();
        window.location.hash = '#label/Work/FMfcgzQbgClcJBgGqJVCRrRqQpgLDLPG';

        updateActiveTab();

        expect(activeTitles(bar)).toEqual(['Work']);
    });

    test('only the longest pinned match is lit', () => {
        const bar = setupPinnedBar();
        window.location.hash = '#label/Work%2FClients/FMfcgzQbgClcJBgGqJVCRrRqQpgLDLPG';

        updateActiveTab();

        expect(activeTitles(bar)).toEqual(['Clients']);
    });

    test('a non-label hash tab still matches exactly', () => {
        const bar = setupPinnedBar();
        window.location.hash = '#inbox';

        updateActiveTab();

        expect(activeTitles(bar)).toEqual(['Inbox']);
    });
});

describe('a view tab while a conversation from it is open (1.10.0 audit)', () => {
    test('Inbox stays lit inside a thread, and a search tab inside its own results', () => {
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = {
            tabs: [
                { id: 'i', title: 'Inbox', value: '#inbox', type: 'hash' },
                { id: 's', title: 'Unread', value: '#search/is%3Aunread', type: 'hash' },
            ],
            showUnreadCount: false,
            theme: 'system',
            rules: [],
        };
        renderTabs();
        const lit = () => [...bar.querySelectorAll('.gmail-tab.active .tab-name')].map((e) => e.textContent);
        window.location.hash = '#inbox/FMfcgzQbgClcJBgGqJVCRrRqQpgLDLPG';
        updateActiveTab();
        expect(lit()).toEqual(['Inbox']);
        window.location.hash = '#search/is%3Aunread/FMfcgzQbgClcJBgG';
        updateActiveTab();
        expect(lit()).toEqual(['Unread']);
        window.location.hash = '#inboxes';
        updateActiveTab();
        expect(lit()).toEqual([]);
    });
});

test('a label tab typed in another case lights up on its label (1.10.0 live run)', () => {
    const bar = createTabsBar();
    document.body.appendChild(bar);
    mockState.currentSettings = {
        tabs: [{ id: 'w', title: 'Work', value: 'work', type: 'label' }],
        showUnreadCount: false,
        theme: 'system',
        rules: [],
    };
    renderTabs();
    window.location.hash = '#label/Work';
    updateActiveTab();
    expect(bar.querySelector('.gmail-tab')!.classList.contains('active')).toBe(true);
});

describe('a label a drop found missing (1.12.0, ADR-049)', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const missing = require('../src/modules/missingLabels') as typeof import('../src/modules/missingLabels');
    afterEach(() => missing.resetMissingLabelsForTests());

    test('its tab gets a warning dot and a tooltip saying what to do; others do not', () => {
        missing.markLabelMissing('work');
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = { tabs: mockTabs, showUnreadCount: false, theme: 'system', rules: [] };
        renderTabs();
        const tabs = Array.from(bar.querySelectorAll<HTMLElement>('.gmail-tab'));
        const work = tabs.find((t) => t.dataset.value === 'Work')!;
        expect(work.classList.contains('is-missing')).toBe(true);
        expect(work.querySelector('.tab-missing-dot')!.getAttribute('aria-hidden')).toBe('true');
        const name = work.querySelector('.tab-name') as HTMLElement;
        // The warning first, and the shortcut still there.
        expect(name.title).toMatch(/^Gmail has no label called Work\. Edit this tab\. (Alt|Option)\+Shift\+2$/);
        expect(name.getAttribute('aria-label')).toBe('Work. Gmail has no label called Work. Edit this tab.');
        expect(tabs.filter((t) => t.classList.contains('is-missing'))).toHaveLength(1);
    });
});

describe('clicking the tab already showing reloads the list (1.12.1)', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const tabsModule = require('../src/modules/tabs') as typeof import('../src/modules/tabs');
    const shown = { height: 30, width: 30, top: 0, left: 0, right: 30, bottom: 30, x: 0, y: 0, toJSON: () => ({}) };

    function setup(withRefresh = true): { refresh: jest.Mock; bar: HTMLElement } {
        const toolbar = document.createElement('div');
        toolbar.className = 'G-atb';
        toolbar.getBoundingClientRect = () => shown as DOMRect;
        const refresh = jest.fn();
        if (withRefresh) {
            const btn = document.createElement('div');
            btn.setAttribute('role', 'button');
            btn.setAttribute('jslog', '110081; u014N:cOuCgd');
            btn.getBoundingClientRect = () => shown as DOMRect;
            btn.addEventListener('click', refresh);
            toolbar.appendChild(btn);
        }
        document.body.appendChild(toolbar);
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = { tabs: mockTabs, showUnreadCount: false, theme: 'system', rules: [] };
        renderTabs();
        return { refresh, bar };
    }

    const click = (bar: HTMLElement, value: string): void =>
        (bar.querySelector(`.gmail-tab[data-value="${value}"] .tab-name`) as HTMLElement).click();

    test.each([
        ['#label/Work', '#label/work', true],
        ['#label/Delete%2FBank', '#label/Delete/Bank', true],
        ['#search/is%3Aunread', '#search/is:unread', true],
        ['#inbox', '#inbox/FMfcgz', false],
        ['#inbox', '#sent', false],
    ])('sameView(%s, %s) is %s', (a, b, want) => {
        expect(tabsModule.sameView(a, b)).toBe(want);
    });

    test("on the Inbox, clicking Inbox presses Gmail's Refresh and leaves the address alone", () => {
        window.location.hash = '#inbox';
        const { refresh, bar } = setup();
        click(bar, '#inbox');
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(window.location.hash).toBe('#inbox');
    });

    test('on a label, clicking its tab refreshes too', () => {
        window.location.hash = '#label/Work';
        const { refresh, bar } = setup();
        click(bar, 'Work');
        expect(refresh).toHaveBeenCalledTimes(1);
    });

    test("inside a conversation, clicking its view's tab goes back to the list, no refresh", () => {
        window.location.hash = '#inbox/FMfcgzQjhKcJ';
        const { refresh, bar } = setup();
        click(bar, '#inbox');
        expect(refresh).not.toHaveBeenCalled();
        expect(window.location.hash).toBe('#inbox');
    });

    test('another tab still just opens', () => {
        window.location.hash = '#inbox';
        const { refresh, bar } = setup();
        click(bar, '#starred');
        expect(refresh).not.toHaveBeenCalled();
        expect(window.location.hash).toBe('#starred');
    });

    test('with no Refresh button to press, it says so rather than doing nothing', async () => {
        window.location.hash = '#inbox';
        const { bar } = setup(false);
        click(bar, '#inbox');
        await new Promise((r) => setTimeout(r, 40));
        expect(document.querySelector('#glt-drop-toast .glt-drop-toast-text')?.textContent).toBe(
            'Already showing Inbox.'
        );
    });
});

// ---------------------------------------------------------------------------
// Layouts when tabs do not fit (1.12.3, ADR-055)
// ---------------------------------------------------------------------------

describe('tab bar layouts', () => {
    const dragdrop = jest.requireMock('../src/modules/dragdrop') as { isMoveMode: boolean };

    function draw(layout?: unknown): HTMLElement {
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = {
            tabs: mockTabs,
            showUnreadCount: false,
            theme: 'system',
            rules: [],
            tabBarLayout: layout,
        };
        renderTabs();
        return bar;
    }

    const order = (bar: HTMLElement): string[] => Array.from(bar.children).map((el) => el.className.split(' ')[0]);

    afterEach(() => {
        dragdrop.isMoveMode = false;
    });

    test('wrap, the default: every tab in the strip, then + and the gear, no arrows', () => {
        const bar = draw();
        expect(order(bar)).toEqual(['glt-tab-strip', 'gmail-tab-btn', 'gmail-tab-btn']);
        expect(bar.querySelectorAll('.glt-tab-strip > .gmail-tab')).toHaveLength(3);
        expect(bar.classList.contains('glt-layout-wrap')).toBe(true);
        expect(bar.classList.contains('glt-layout-scroll')).toBe(false);
        expect(bar.querySelector('.glt-scroll-nav')).toBeNull();
    });

    test('an unknown stored layout, or the "pinned" of an early 1.12.3 build, draws as wrap', () => {
        for (const stored of ['sideways', 'pinned']) {
            const bar = draw(stored);
            expect(bar.classList.contains('glt-layout-wrap')).toBe(true);
            expect(bar.classList.contains('glt-layout-scroll')).toBe(false);
            expect(bar.querySelector('.glt-scroll-nav')).toBeNull();
            bar.remove();
        }
    });

    test('one line: the arrows sit between the tabs and +, as real buttons with names', () => {
        const bar = draw('scroll');
        expect(bar.classList.contains('glt-layout-scroll')).toBe(true);
        expect(order(bar)).toEqual(['glt-tab-strip', 'glt-scroll-nav', 'gmail-tab-btn', 'gmail-tab-btn']);
        const nav = bar.querySelector('.glt-scroll-nav')!;
        expect(nav.getAttribute('role')).toBe('group');
        expect(nav.getAttribute('aria-label')).toBe('Scroll tabs');
        const [prev, next] = Array.from(nav.querySelectorAll('button'));
        expect(prev.type).toBe('button');
        expect(prev.getAttribute('aria-label')).toBe('Earlier tabs');
        expect(next.getAttribute('aria-label')).toBe('More tabs');
        expect(prev.querySelector('.glt-scroll-dot')).not.toBeNull();
    });

    test('switching layouts back takes the classes and the arrows away', () => {
        const bar = draw('scroll');
        mockState.currentSettings = { ...mockState.currentSettings, tabBarLayout: 'wrap' };
        renderTabs();
        expect(bar.classList.contains('glt-layout-scroll')).toBe(false);
        expect(bar.classList.contains('glt-layout-wrap')).toBe(true);
        expect(bar.classList.contains('glt-overflowing')).toBe(false);
        expect(bar.querySelector('.glt-scroll-nav')).toBeNull();
    });

    test('move mode is always the plain wrapped bar, whatever the layout', () => {
        dragdrop.isMoveMode = true;
        const bar = draw('scroll');
        expect(bar.classList.contains('glt-layout-scroll')).toBe(false);
        expect(bar.classList.contains('glt-layout-wrap')).toBe(false);
        expect(bar.querySelector('.glt-scroll-nav')).toBeNull();
        expect(bar.querySelector('.done-btn')).not.toBeNull();
    });

    test('no empty extras holder when there is no chip or ask to show', () => {
        const bar = draw('scroll');
        expect(bar.querySelector('.glt-bar-extras')).toBeNull();
    });
});

describe('an open tab menu on the one-line row (1.12.3)', () => {
    test('follows its tab as the row scrolls, and closes once the tab leaves the row', async () => {
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = {
            tabs: mockTabs,
            showUnreadCount: false,
            theme: 'system',
            rules: [],
            tabBarLayout: 'scroll',
        };
        renderTabs();
        const strip = bar.querySelector<HTMLElement>('.glt-tab-strip')!;
        Object.defineProperty(strip, 'clientWidth', { get: () => 300 });
        const tab = bar.querySelectorAll<HTMLElement>('.gmail-tab')[1];
        let left = 100;
        tab.getBoundingClientRect = () => ({ left, right: left + 80, top: 10, bottom: 42 }) as DOMRect;
        strip.getBoundingClientRect = () => ({ left: 0, right: 300, top: 6, bottom: 46 }) as DOMRect;
        (tab.querySelector('.gmail-tab-menu-btn') as HTMLElement).click();
        const menu = document.querySelector<HTMLElement>('.gmail-tab-dropdown')!;
        expect(menu).not.toBeNull();

        const settle = () => new Promise((r) => setTimeout(r, 40));
        left = 40;
        strip.dispatchEvent(new Event('scroll'));
        await settle();
        expect(menu.style.left).toBe('40px');
        expect(menu.style.top).toBe('46px');

        left = -120;
        strip.dispatchEvent(new Event('scroll'));
        await settle();
        expect(document.querySelector('.gmail-tab-dropdown')).toBeNull();
    });
    test('a redraw without its tab closes the menu, in any layout', () => {
        for (const layout of ['wrap', 'scroll']) {
            document.body.innerHTML = '';
            const bar = createTabsBar();
            document.body.appendChild(bar);
            mockState.currentSettings = {
                tabs: mockTabs,
                showUnreadCount: false,
                theme: 'system',
                rules: [],
                tabBarLayout: layout,
            };
            renderTabs();
            (
                bar.querySelectorAll<HTMLElement>('.gmail-tab')[1].querySelector('.gmail-tab-menu-btn') as HTMLElement
            ).click();
            expect(document.querySelector('.gmail-tab-dropdown')).not.toBeNull();
            mockState.currentSettings = { ...mockState.currentSettings, tabs: mockTabs.filter((_, i) => i !== 1) };
            renderTabs();
            expect(document.querySelector('.gmail-tab-dropdown')).toBeNull();
        }
    });

    test('any redraw closes the menu: its button is redrawn, so nothing would be left to return focus to', () => {
        document.body.innerHTML = '';
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = {
            tabs: mockTabs,
            showUnreadCount: false,
            theme: 'system',
            rules: [],
            tabBarLayout: 'wrap',
        };
        renderTabs();
        (
            bar.querySelectorAll<HTMLElement>('.gmail-tab')[1].querySelector('.gmail-tab-menu-btn') as HTMLElement
        ).click();
        expect(document.querySelector('.gmail-tab-dropdown')).not.toBeNull();
        renderTabs();
        expect(document.querySelector('.gmail-tab-dropdown')).toBeNull();
    });

    test('a menu with focus closed because its tab scrolled out hands focus to the arrow on that side, not the tab', async () => {
        document.body.innerHTML = '';
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = {
            tabs: mockTabs,
            showUnreadCount: false,
            theme: 'system',
            rules: [],
            tabBarLayout: 'scroll',
        };
        renderTabs();
        const strip = bar.querySelector<HTMLElement>('.glt-tab-strip')!;
        Object.defineProperty(strip, 'clientWidth', { get: () => 300 });
        const tab = bar.querySelectorAll<HTMLElement>('.gmail-tab')[1];
        let left = 100;
        tab.getBoundingClientRect = () => ({ left, right: left + 80, top: 10, bottom: 42 }) as DOMRect;
        strip.getBoundingClientRect = () => ({ left: 0, right: 300, top: 6, bottom: 46 }) as DOMRect;
        (tab.querySelector('.gmail-tab-menu-btn') as HTMLElement).click();
        document.querySelector<HTMLElement>('.gmail-tab-dropdown [role="menuitem"]')!.focus();
        // A long row scrolled part way: both arrows have somewhere to go.
        Object.defineProperty(strip, 'scrollWidth', { get: () => 1000 });
        strip.scrollLeft = 300;
        const arrows = bar.querySelectorAll<HTMLButtonElement>('.glt-scroll-btn');

        left = -120;
        strip.dispatchEvent(new Event('scroll'));
        await new Promise((r) => setTimeout(r, 40));

        expect(document.querySelector('.gmail-tab-dropdown')).toBeNull();
        expect(document.activeElement).toBe(arrows[0]);
    });

    test('"Move tab" chosen from the menu gives focus to Done, not a hidden menu button', () => {
        document.body.innerHTML = '';
        const dragdrop = jest.requireMock('../src/modules/dragdrop') as {
            isMoveMode: boolean;
            setMoveMode: jest.Mock;
        };
        dragdrop.setMoveMode.mockImplementation((on: boolean) => (dragdrop.isMoveMode = on));
        try {
            const bar = createTabsBar();
            document.body.appendChild(bar);
            mockState.currentSettings = {
                tabs: mockTabs,
                showUnreadCount: false,
                theme: 'system',
                rules: [],
                tabBarLayout: 'wrap',
            };
            renderTabs();
            (
                bar.querySelectorAll<HTMLElement>('.gmail-tab')[1].querySelector('.gmail-tab-menu-btn') as HTMLElement
            ).click();
            const move = Array.from(document.querySelectorAll<HTMLElement>('.gmail-tab-dropdown-item')).find((i) =>
                i.textContent?.includes('Move tab')
            )!;
            move.focus();
            move.click();
            expect(document.activeElement).toBe(bar.querySelector('.done-btn'));
        } finally {
            dragdrop.isMoveMode = false;
            dragdrop.setMoveMode.mockReset();
        }
    });

    test('a menu closed by a redraw while it had focus gives focus back to the menu button of its tab', () => {
        document.body.innerHTML = '';
        const bar = createTabsBar();
        document.body.appendChild(bar);
        mockState.currentSettings = {
            tabs: mockTabs,
            showUnreadCount: false,
            theme: 'system',
            rules: [],
            tabBarLayout: 'wrap',
        };
        renderTabs();
        (
            bar.querySelectorAll<HTMLElement>('.gmail-tab')[1].querySelector('.gmail-tab-menu-btn') as HTMLElement
        ).click();
        const item = document.querySelector<HTMLElement>(
            '.gmail-tab-dropdown [role="menuitem"], .gmail-tab-dropdown button'
        );
        item?.focus();
        expect(document.querySelector('.gmail-tab-dropdown')!.contains(document.activeElement)).toBe(true);
        renderTabs();
        const button = bar.querySelectorAll<HTMLElement>('.gmail-tab')[1].querySelector('.gmail-tab-menu-btn');
        expect(document.activeElement).toBe(button);
    });
});
