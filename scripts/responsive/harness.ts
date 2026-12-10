// SPDX-License-Identifier: AGPL-3.0-only
/**
 * harness.ts
 *
 * Draws the extension's in-Gmail surfaces on a blank page, for the responsive
 * audit (scripts/responsive-audit.mjs). Never shipped: build.js does not list
 * it, and the audit bundles it into a temporary folder.
 *
 * Which surface is chosen by the page's hash: #modal (Configure tabs),
 * #starter (starter tabs), #tabset (paste a tab set), #tour (the first-run tour),
 * #notice (the red notice), #droptip (the first drop's green notice with Settings, 1.12.1)
 * #bar (the tab bar with the sender icons chip), or #bar-pinned and #bar-scroll (the same bar in
 * the two other layouts, 1.12.3). `chrome.*` is a small in-memory stand-in, so
 * nothing here touches a real profile or the network.
 */

import { Settings, Tab } from '../../src/utils/storage';
import { setAppSettings, setUserEmail } from '../../src/modules/state';

const ACCOUNT = 'audit@example.com';

/** Long names on purpose: the audit is looking for what breaks. */
const TABS: Tab[] = [
    { id: 't1', title: 'Inbox', type: 'hash', value: '#inbox' },
    { id: 't2', title: 'Clients and partners', type: 'label', value: 'Clients and partners', color: 'orange' },
    { id: 't3', title: 'Invoices', type: 'label', value: 'Invoices', color: 'green' },
    {
        id: 't4',
        title: 'Professional Newsletters and Industry Updates',
        type: 'label',
        value: 'Professional Newsletters and Industry Updates',
    },
    { id: 't5', title: 'UAE Company Establishment', type: 'label', value: 'UAE Company Establishment' },
    { id: 't6', title: 'Receipts and bills', type: 'hash', value: '#search/receipt' },
    { id: 't7', title: 'Starred', type: 'hash', value: '#starred' },
    { id: 't8', title: 'Spamletters', type: 'label', value: 'Spamletters' },
];

const SETTINGS: Settings = {
    tabs: TABS,
    rules: [],
    theme: 'system',
    showUnreadCount: true,
    senderIcons: true,
    senderIconsFavicons: true,
    senderIconsDomain: true,
    senderIconsMailbox: 'initial',
    keyboardShortcuts: true,
    dropAction: 'move',
    rev: 1,
};

function memoryArea(seed: Record<string, unknown>) {
    const data: Record<string, unknown> = { ...seed };
    const pick = (keys: unknown): Record<string, unknown> => {
        if (keys == null) return { ...data };
        const list = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys as object);
        const out: Record<string, unknown> = {};
        for (const k of list as string[]) if (k in data) out[k] = data[k];
        return out;
    };
    return {
        get(keys: unknown, cb?: (items: Record<string, unknown>) => void) {
            const items = pick(keys);
            if (cb) cb(items);
            return Promise.resolve(items);
        },
        set(items: Record<string, unknown>, cb?: () => void) {
            Object.assign(data, items);
            if (cb) cb();
            return Promise.resolve();
        },
        remove(_keys: unknown, cb?: () => void) {
            if (cb) cb();
            return Promise.resolve();
        },
    };
}

(window as unknown as { chrome: unknown }).chrome = {
    runtime: {
        id: 'responsive-audit',
        lastError: undefined,
        getURL: (p: string) => p,
        sendMessage: () => Promise.resolve({ ok: true }),
        onMessage: { addListener() {}, removeListener() {} },
    },
    storage: {
        sync: memoryArea({ [`account_${ACCOUNT}`]: SETTINGS }),
        local: memoryArea({ globalTheme: 'light' }),
        onChanged: { addListener() {}, removeListener() {} },
    },
};

async function main(): Promise<void> {
    setUserEmail(ACCOUNT);
    setAppSettings(SETTINGS);
    const surface = location.hash.slice(1) || 'modal';

    if (surface === 'modal') {
        const { toggleSettingsModal } = await import('../../src/modules/modals/settingsModal');
        toggleSettingsModal();
    } else if (surface === 'starter') {
        const { showStarterModal } = await import('../../src/modules/modals/starterModal');
        showStarterModal();
    } else if (surface === 'tour') {
        const { showOnboarding } = await import('../../src/modules/onboarding/onboardingModal');
        showOnboarding();
    } else if (surface === 'tabset') {
        // "Paste a tab set" with a set pasted: the preview, a problem and the note.
        const { showTabSetModal } = await import('../../src/modules/modals/tabSetModal');
        showTabSetModal();
        const input = document.querySelector<HTMLTextAreaElement>('#gmail-labels-tab-set textarea');
        if (input) {
            input.value = JSON.stringify({
                gmailTabsSet: 1,
                tabs: [
                    { title: 'Boss', search: 'from:boss@example.com is:unread', color: 'red' },
                    { title: 'Clients and partners in every region', label: 'Clients' },
                    { view: 'inbox' },
                    { view: 'starred', color: 'yellow' },
                    { view: 'nowhere' },
                ],
            });
            input.dispatchEvent(new Event('input'));
        }
    } else if (surface === 'notice') {
        // The red notice at its fullest: long words, an action and the cross.
        const { showNotice } = await import('../../src/modules/notice');
        showNotice(
            'Nothing changed: emails can’t be dropped on Professional Newsletters and Industry Updates. Drop on a label tab.',
            'error',
            { ms: 600000, action: { label: 'Copy diagnostics', run: () => {} } }
        );
    } else if (surface === 'droptip') {
        // The first drop's notice at its longest: the longest words and a long tab name.
        const { showNotice } = await import('../../src/modules/notice');
        const { dropTipText } = await import('../../src/modules/dropTip');
        showNotice(dropTipText('replace', 'Professional Newsletters and Industry Updates'), 'ok', {
            ms: 600000,
            action: { label: 'Settings', run: () => {} },
        });
    } else if (surface === 'bar' || surface === 'bar-pinned' || surface === 'bar-scroll') {
        // The two other layouts (1.12.3), with the last tab open so the one-line
        // row has to bring it into view.
        if (surface !== 'bar') {
            setAppSettings({ ...SETTINGS, tabBarLayout: surface === 'bar-pinned' ? 'pinned' : 'scroll' });
            history.replaceState(null, '', '#label/Spamletters');
        }
        const tabs = await import('../../src/modules/tabs');
        const chip = await import('../../src/modules/senderIconsChip');
        const noop = () => {};
        tabs.setModalCallbacks({
            showPinModal: noop,
            showEditModal: noop,
            showDeleteModal: noop,
            toggleSettingsModal: noop,
        });
        document.body.appendChild(tabs.createTabsBar());
        await chip.initSenderIconsChip(() => tabs.renderTabs());
        tabs.renderTabs();
    }
    document.documentElement.dataset.ready = surface;
}

main().catch((e: unknown) => {
    document.documentElement.dataset.ready = 'error';
    document.documentElement.dataset.error = String(e);
});
