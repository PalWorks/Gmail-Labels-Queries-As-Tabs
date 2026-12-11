// SPDX-License-Identifier: AGPL-3.0-only
/**
 * options.ts
 *
 * Entry point for the Options page.
 * Handles hash-based routing between sections, loads settings
 * from chrome.storage.sync, and wires up UI controls.
 *
 * Settings section mirrors the Gmail modal:
 * Theme buttons, Add Tab (smart detection), Draggable tab list,
 * Show Unread Count, Sender icons, Export/Import, Uninstall, Connected account.
 */

import {
    getSettings,
    mutateSettings,
    saveSettings,
    savePreferences,
    patchRule,
    accountStorageKey,
    getAllAccounts,
    addTab,
    getGlobalTheme,
    setGlobalTheme,
    GLOBAL_THEME_STORAGE_KEY,
    describeWriteFailure,
    isQuotaError,
    clampDaysOld,
    MIN_DAYS_OLD,
    MAX_DAYS_OLD,
    Tab,
    Rule,
    Settings,
    PrefKey,
    Theme,
    DropAction,
    TabColorStyle,
} from './utils/storage';
import { tabBarLayoutOf } from './utils/tabBarLayout';
import { dropActionOf } from './utils/dropAction';
import {
    buildExportPayload,
    generateExportFilename,
    validateImportData,
    triggerDownload,
    sameAccount,
    MAX_IMPORT_BYTES,
} from './utils/importExport';
import { escapeHtml } from './utils/tabListRenderer';
import { generateAppsScript, ruleProblem, tabToRuleTarget } from './modules/rules';
import {
    RULE_TEMPLATES,
    RULE_TEMPLATES_ENABLED,
    RuleTemplate,
    applyRuleTemplate,
    describeTemplateScope,
} from './modules/ruleTemplates';
import { setAppSettings, setUserEmail } from './modules/state';
import { DETECTED_GMAIL_THEME_KEY, ResolvedTheme } from './modules/theme';
import { writeMirroredTheme } from './modules/themeMirror';
import {
    ComponentHealth,
    IntegrationHealth,
    describeComponentHealth,
    formatDiagnostics,
    readIntegrationHealth,
    isHealthKey,
} from './modules/health';
import {
    FeedbackCategory,
    MAX_MESSAGE_CHARS,
    buildDiagnostics,
    submitFeedback,
    validateFeedback,
} from './modules/feedback';
import {
    renderManagedTabList,
    parseTabInput,
    isUrlLikeInput,
    deriveTitleFromUrl,
    tabInputError,
} from './modules/tabManager';
import { catchChromeError } from './modules/extensionContext';
import { START_TOUR_ACTION } from './modules/messages';
import { isMacPlatform } from './modules/shortcuts';
import { createStarterPicker } from './modules/starterPicker';
import { addStarterTabs } from './modules/starterTabs';
import { showNotice } from './modules/notice';
import { createTabSetForm } from './modules/tabSetForm';

// ---------------------------------------------------------------------------
// Navigation & Routing
// ---------------------------------------------------------------------------

const SECTIONS = ['settings', 'rules', 'guide', 'privacy', 'contact', 'logs'] as const;
type SectionId = (typeof SECTIONS)[number];
// The account chip stays on every section: which account you are editing is
// context you need on the Rules page as much as on Settings, and losing it
// when you navigate is how people edit the wrong account.

function navigateToSection(sectionId: SectionId): void {
    document.querySelectorAll('.nav-item').forEach((item) => {
        item.classList.toggle('active', item.getAttribute('data-section') === sectionId);
    });
    SECTIONS.forEach((id) => {
        const el = document.getElementById(`section-${id}`);
        if (el) el.classList.toggle('hidden', id !== sectionId);
    });
}

function handleHashChange(): void {
    const hash = window.location.hash.replace('#', '') as SectionId;
    navigateToSection(SECTIONS.includes(hash) ? hash : 'settings');
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

/**
 * The account to open on: the Gmail account the page was opened from, named
 * in `?account=`, when it is one we know. Otherwise the first stored.
 */
let currentAccountId: string | null = requestedAccount();

/**
 * Keep `?account=` in step with the account shown, so a reload stays on it
 * instead of going back to the account the page was first opened on.
 */
function rememberAccountInAddress(account: string): void {
    try {
        const url = new URL(window.location.href);
        url.searchParams.set('account', account);
        window.history.replaceState(window.history.state, '', url.toString());
    } catch {
        /* a page that cannot rewrite its own address still works */
    }
}

function requestedAccount(): string | null {
    try {
        return new URLSearchParams(window.location.search).get('account');
    } catch {
        return null;
    }
}
let currentSettings: Settings | null = null;
// Theme is browser-wide (shared by all accounts), not part of currentSettings.
let currentTheme: Theme = 'system';
// Count only, for the feedback diagnostics; addresses never leave the page.
let knownAccountCount = 0;
/** The accounts the selector lists, sorted, so a swap of one for another is noticed too. */
let knownAccountKey = '';

/**
 * Say a settings write failed, in words that say what to do, and put the page
 * back on what storage actually holds, and says so in the red notice
 * (notice.ts; a browser pop-up until 1.12.0). A full sync quota gets its own
 * sentence, because "try again" is the wrong advice there: it fails the same
 * way until something is removed.
 */
function reportWriteFailure(context: string, error: unknown): void {
    console.error(`Options: ${context}`, error);
    showNotice(describeWriteFailure(error), 'error');
    // Renders its own failure; see reloadCurrentAccount's callers.
    void reloadCurrentAccount().catch((e) => console.error('Options: failed to sync settings', e));
}

/**
 * Say a settings change reached storage (owner, 2026-12-11, ADR-056). Most of
 * what this page changes shows only in Gmail, so without this a change ended
 * in silence. Said after the write resolves, never before.
 */
function saySaved(message = 'Settings saved'): void {
    showNotice(message, 'ok');
}

// ---------------------------------------------------------------------------
// Settings Loading
// ---------------------------------------------------------------------------

async function loadSettings(): Promise<void> {
    try {
        const accounts = await getAllAccounts();

        if (accounts.length === 0) {
            populateAccountSelector([]);
            showEmptyState(
                'settings-tab-list',
                'No account yet. Open Gmail in a tab and the extension will set this up automatically.'
            );
            return;
        }

        // The requested or current account when it is stored (compared
        // without case, as Gmail is), otherwise the first.
        const match = currentAccountId
            ? accounts.find((a) => a.toLowerCase() === currentAccountId!.toLowerCase())
            : undefined;
        currentAccountId = match ?? accounts[0];

        knownAccountCount = accounts.length;
        knownAccountKey = [...accounts].sort().join('\n');
        populateAccountSelector(accounts);

        // Bridge local state into the shared state module so shared
        // drag-and-drop handlers can access the account ID.
        setUserEmail(currentAccountId);
        prefillFeedbackEmail();

        currentSettings = await getSettings(currentAccountId);
        setAppSettings(currentSettings);

        currentTheme = await getGlobalTheme();
        await loadDetectedGmailTheme();
        renderThemeButtons(currentTheme);
        applyThemeToPage(currentTheme);
        renderSettingsTabList(currentSettings.tabs);
        renderPreferences(currentSettings);
        renderRulesList(currentSettings.tabs, currentSettings.rules);
    } catch (e) {
        console.error('Options: Failed to load settings', e);
        showEmptyState('settings-tab-list', 'Failed to load settings. Please try again.');
    }
}

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------

function renderThemeButtons(activeTheme: string): void {
    const group = document.getElementById('settings-theme-group');
    if (!group) return;

    group.querySelectorAll('.theme-btn').forEach((btn) => {
        const on = btn.getAttribute('data-theme') === activeTheme;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-pressed', String(on));
    });
}

// Last theme Gmail reported for this profile. The options page has no Gmail
// DOM to sample, so in 'system' mode it mirrors what the content script saw
// rather than the OS, which can disagree with the user's Gmail theme.
let detectedGmailTheme: ResolvedTheme | null = null;

/** Load the theme Gmail last reported. Safe when storage is unavailable. */
async function loadDetectedGmailTheme(): Promise<void> {
    detectedGmailTheme = await new Promise<ResolvedTheme | null>((resolve) => {
        try {
            chrome.storage.local.get([DETECTED_GMAIL_THEME_KEY], (items) => {
                if (chrome.runtime.lastError) {
                    resolve(null);
                    return;
                }
                const t = items[DETECTED_GMAIL_THEME_KEY];
                resolve(t === 'light' || t === 'dark' ? t : null);
            });
        } catch {
            resolve(null);
        }
    });
}

/** Resolve 'system' for this page: Gmail's theme first, OS only as fallback. */
function resolveSystemThemeForPage(): ResolvedTheme {
    if (detectedGmailTheme) return detectedGmailTheme;
    try {
        return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
        return 'light';
    }
}

function applyThemeToPage(theme: string): void {
    document.body.classList.remove('theme-light', 'theme-dark');
    const resolved = theme === 'light' || theme === 'dark' ? theme : resolveSystemThemeForPage();
    document.body.classList.add(resolved === 'dark' ? 'theme-dark' : 'theme-light');
    // So the next extension page to open paints this on its first frame
    // rather than its stylesheet's default. See modules/themeMirror.ts.
    writeMirroredTheme(resolved);
    updateSidebarThemeIcon(theme);
}

function setupThemeButtons(): void {
    const group = document.getElementById('settings-theme-group');
    if (!group) return;

    group.addEventListener('click', async (e) => {
        const btn = (e.target as HTMLElement).closest('.theme-btn') as HTMLElement | null;
        if (!btn) return;
        const theme = btn.getAttribute('data-theme') as Theme;
        // The theme already in force: nothing to store, nothing to say.
        if (!theme || theme === currentTheme) return;

        if (!(await saveTheme(theme))) return;
        currentTheme = theme;
        renderThemeButtons(theme);
        applyThemeToPage(theme);
        saySaved();
    });
}

// Sidebar theme toggle
function setupSidebarThemeToggle(): void {
    const toggleBtn = document.getElementById('sidebar-theme-toggle');
    if (!toggleBtn) return;

    toggleBtn.addEventListener('click', async () => {
        const next: Theme = currentTheme === 'dark' ? 'light' : 'dark';

        if (!(await saveTheme(next))) return;
        currentTheme = next;
        renderThemeButtons(next);
        applyThemeToPage(next);
        saySaved();
    });
}

/**
 * Store the theme, or say why not. A failed write used to reject out of the
 * click handler with nothing on screen; the page now stays on the theme in
 * force and says so in red.
 */
async function saveTheme(theme: Theme): Promise<boolean> {
    try {
        await setGlobalTheme(theme);
        return true;
    } catch (e) {
        console.error('Options: could not save the theme', e);
        showNotice(describeWriteFailure(e), 'error');
        return false;
    }
}

/**
 * Apply the stored theme before account data loads, so the page never flashes
 * the wrong mode (and is themed at all when no account exists yet).
 */
async function applyStoredThemeEarly(): Promise<void> {
    currentTheme = await getGlobalTheme();
    await loadDetectedGmailTheme();
    renderThemeButtons(currentTheme);
    applyThemeToPage(currentTheme);
}

/**
 * Stamp the sidebar version from the manifest. Hardcoding it here meant the
 * page kept claiming an old version after every release bump.
 */
function renderVersionTag(): void {
    const el = document.getElementById('version-tag');
    if (!el) return;
    try {
        el.textContent = 'v' + chrome.runtime.getManifest().version;
    } catch {
        el.textContent = '';
    }
}

/**
 * Show whether the Gmail integrations are currently working.
 *
 * This exists because the drift canary only ever sees one account on one
 * Gmail build in one A/B bucket. Gmail runs experiments, so a structure that
 * is present for us can be absent for a slice of users, and nothing we run
 * locally will ever show that. This row is what lets those users tell us.
 *
 * Nothing is transmitted. The button copies a string; the user decides where
 * it goes, if anywhere.
 */
async function renderIntegrationHealth(): Promise<void> {
    const health: IntegrationHealth = await readIntegrationHealth();
    renderHealthPill('health-tab-bar', health.tabBar);
    renderHealthPill('health-label-menu', health.labelMenu);
    renderHealthPill('health-drop-to-tab', health.dropToTab);
    renderHealthPill(
        'health-sender-icons',
        health.senderIcons,
        currentSettings && !currentSettings.senderIcons ? 'Off' : undefined
    );
}

/**
 * One row's pill. The word carries the meaning; the colour only reinforces
 * it, and a degraded verdict deliberately has none of its own: it is
 * working, and its sentence says what it is working around.
 */
function renderHealthPill(id: string, entry: ComponentHealth | undefined, override?: string): void {
    const pill = document.getElementById(id);
    if (!pill) return;
    pill.textContent = override ?? describeComponentHealth(entry);
    pill.classList.remove('is-active', 'is-unavailable');
    if (override) return;
    if (entry?.status === 'active') pill.classList.add('is-active');
    else if (entry?.status === 'unavailable') pill.classList.add('is-unavailable');
}

function setupIntegrationHealth(): void {
    const button = document.getElementById('health-copy-btn');
    if (button) {
        button.addEventListener('click', () => {
            void (async () => {
                let version = '';
                try {
                    version = chrome.runtime.getManifest().version;
                } catch {
                    /* an orphaned page still has something useful to copy */
                }
                const text = formatDiagnostics(await readIntegrationHealth(), version);
                try {
                    await navigator.clipboard.writeText(text);
                    button.textContent = 'Copied';
                } catch {
                    // Clipboard permission can be refused, and a button that
                    // silently does nothing is the defect this codebase has
                    // fixed most often. Show the text instead of hiding it.
                    button.textContent = 'Could not copy';
                    console.warn('Options: clipboard unavailable. Diagnostics:\n' + text);
                }
                setTimeout(() => {
                    button.textContent = 'Copy diagnostics';
                }, 2000);
            })();
        });
    }

    // A Gmail tab records its verdict while this page is open, so follow it
    // rather than showing whatever was true when the page loaded. Guarded the
    // same way every other listener here is: an orphaned page has no
    // `storage.onChanged` to attach to, and a page that cannot follow changes
    // must still render the ones it already has.
    if (!chrome.storage?.onChanged) return;
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && Object.keys(changes).some(isHealthKey)) {
            void renderIntegrationHealth();
        }
    });
}

function updateSidebarThemeIcon(theme: string): void {
    const moon = document.getElementById('theme-icon-moon');
    const sun = document.getElementById('theme-icon-sun');
    if (!moon || !sun) return;

    if (theme === 'light') {
        moon.classList.add('hidden');
        sun.classList.remove('hidden');
    } else {
        moon.classList.remove('hidden');
        sun.classList.add('hidden');
    }
}

// ---------------------------------------------------------------------------
// Add Tab (Smart Detection)
// ---------------------------------------------------------------------------

function setupAddTab(): void {
    const input = document.getElementById('settings-add-input') as HTMLInputElement | null;
    const titleInput = document.getElementById('settings-add-title') as HTMLInputElement | null;
    const titleGroup = document.getElementById('settings-add-title-group');
    const addBtn = document.getElementById('settings-add-btn') as HTMLButtonElement | null;
    const errorEl = document.getElementById('settings-add-error');

    if (!input || !titleInput || !titleGroup || !addBtn || !errorEl) return;

    input.addEventListener('input', () => {
        const value = input.value.trim();

        if (isUrlLikeInput(value)) {
            titleGroup.classList.remove('hidden');
            if (!titleInput.value) {
                const derived = deriveTitleFromUrl(value);
                if (derived) titleInput.value = derived;
            }
        } else if (!titleInput.value) {
            titleGroup.classList.add('hidden');
        }

        addBtn.disabled = value === '';
        errorEl.classList.add('hidden');
    });

    addBtn.addEventListener('click', async () => {
        if (!currentAccountId) return;
        const raw = input.value.trim();
        if (!raw) return;
        const invalid = tabInputError(raw);
        if (invalid) {
            errorEl.textContent = invalid;
            errorEl.classList.remove('hidden');
            return;
        }

        const { type, value } = parseTabInput(raw);
        const title = type === 'hash' ? titleInput.value.trim() || value : value;

        try {
            await addTab(currentAccountId, title, value, type);
        } catch (e: any) {
            errorEl.textContent = isQuotaError(e) ? describeWriteFailure(e) : e.message || 'Failed to add tab';
            errorEl.classList.remove('hidden');
            return;
        }
        // Stored: the field is cleared and the green says so, even if the
        // list cannot be read back, so a second press cannot add it twice.
        input.value = '';
        titleInput.value = '';
        titleGroup.classList.add('hidden');
        addBtn.disabled = true;
        saySaved('Tab added');
        try {
            currentSettings = await getSettings(currentAccountId);
            renderSettingsTabList(currentSettings.tabs);
            renderRulesList(currentSettings.tabs, currentSettings.rules);
        } catch (e) {
            console.error('Options: could not read the tabs back after adding one', e);
            showNotice('Your tab was added. Reload this page to see it.', 'error');
        }
    });
}

// ---------------------------------------------------------------------------
// Settings Tab List (Draggable)
// ---------------------------------------------------------------------------

function renderSettingsTabList(tabs: Tab[]): void {
    const list = document.getElementById('settings-tab-list');
    if (!list) return;

    renderManagedTabList({
        listEl: list,
        tabs,
        getAccountId: () => currentAccountId,
        enableColorPicker: true,
        // The options page has no Gmail tab bar to re-render.
        renderTabBar: () => {},
        reRender: async () => {
            if (!currentAccountId) return;
            currentSettings = await getSettings(currentAccountId);
            setAppSettings(currentSettings);
            renderSettingsTabList(currentSettings.tabs);
            renderRulesList(currentSettings.tabs, currentSettings.rules);
        },
        // A failed remove or reorder used to leave the row exactly where it
        // was with nothing said, which reads as a broken button. `alert` is
        // this page's existing idiom for a data operation that did not work.
        onError: (e) => {
            console.error('Options: tab list action failed', e);
            showNotice(describeWriteFailure(e), 'error');
        },
        onSaved: saySaved,
    });
}

// ---------------------------------------------------------------------------
// Preferences
// ---------------------------------------------------------------------------

function setupPreferences(): void {
    const unreadCheck = document.getElementById('pref-unread') as HTMLInputElement | null;
    if (unreadCheck) {
        unreadCheck.addEventListener('change', async () => {
            if (!currentAccountId) return;
            try {
                currentSettings = await savePreferences(currentAccountId, { showUnreadCount: unreadCheck.checked });
                saySaved();
            } catch (e) {
                // Same handling as the sender icon controls: say so, and
                // show what storage holds rather than a toggle that lies.
                console.error('Options: could not save the unread count preference', e);
                showNotice(describeWriteFailure(e), 'error');
                if (currentSettings) renderPreferences(currentSettings);
            }
        });
    }
    // On a Mac the key is labelled Option.
    const altKey = document.getElementById('pref-shortcuts-alt');
    if (altKey && isMacPlatform()) altKey.textContent = 'Option';
    const shortcutsCheck = document.getElementById('pref-shortcuts') as HTMLInputElement | null;
    if (shortcutsCheck) {
        shortcutsCheck.addEventListener('change', async () => {
            if (!currentAccountId) return;
            try {
                currentSettings = await savePreferences(currentAccountId, {
                    keyboardShortcuts: shortcutsCheck.checked,
                });
                saySaved();
            } catch (e) {
                console.error('Options: could not save the keyboard shortcuts preference', e);
                showNotice(describeWriteFailure(e), 'error');
                if (currentSettings) renderPreferences(currentSettings);
            }
        });
    }
    const dropSelect = document.getElementById('pref-drop-action') as HTMLSelectElement | null;
    if (dropSelect) {
        dropSelect.addEventListener('change', async () => {
            if (!currentAccountId) return;
            const value = dropActionOf({ dropAction: dropSelect.value as DropAction });
            try {
                currentSettings = await savePreferences(currentAccountId, { dropAction: value });
                saySaved();
            } catch (e) {
                console.error('Options: could not save the drop preference', e);
                showNotice(describeWriteFailure(e), 'error');
                if (currentSettings) renderPreferences(currentSettings);
            }
        });
    }
    const styleSelect = document.getElementById('pref-color-style') as HTMLSelectElement | null;
    if (styleSelect) {
        styleSelect.addEventListener('change', async () => {
            if (!currentAccountId) return;
            const value: TabColorStyle = styleSelect.value === 'dot' ? 'dot' : 'outline';
            try {
                currentSettings = await savePreferences(currentAccountId, { tabColorStyle: value });
                saySaved();
            } catch (e) {
                console.error('Options: could not save the tab color style', e);
                showNotice(describeWriteFailure(e), 'error');
                if (currentSettings) renderPreferences(currentSettings);
            }
        });
    }
    const layoutSelect = document.getElementById('pref-tab-layout') as HTMLSelectElement | null;
    if (layoutSelect) {
        layoutSelect.addEventListener('change', async () => {
            if (!currentAccountId) return;
            const value = tabBarLayoutOf(layoutSelect.value);
            try {
                currentSettings = await savePreferences(currentAccountId, { tabBarLayout: value });
                saySaved();
            } catch (e) {
                console.error('Options: could not save the tab bar layout', e);
                showNotice(describeWriteFailure(e), 'error');
                if (currentSettings) renderPreferences(currentSettings);
            }
        });
    }
    setupSenderIconPreferences();
}

/** The sender icon controls, by id. Absent on a page that does not carry the card. */
function senderIconControls(): {
    enabled: HTMLInputElement;
    domain: HTMLInputElement;
    favicons: HTMLInputElement;
    mailbox: HTMLSelectElement;
} | null {
    const enabled = document.getElementById('pref-sender-icons');
    const domain = document.getElementById('pref-sender-domain');
    const favicons = document.getElementById('pref-sender-favicons');
    const mailbox = document.getElementById('pref-sender-mailbox');
    if (
        !(enabled instanceof HTMLInputElement) ||
        !(domain instanceof HTMLInputElement) ||
        !(favicons instanceof HTMLInputElement) ||
        !(mailbox instanceof HTMLSelectElement)
    ) {
        return null;
    }
    return { enabled, domain, favicons, mailbox };
}

/**
 * The detail controls only mean anything while the feature is on, so they
 * are disabled rather than hidden: a user deciding whether to turn it on can
 * still read what turning it on would offer.
 */
function syncSenderIconControlState(): void {
    const c = senderIconControls();
    if (!c) return;
    const off = !c.enabled.checked;
    c.domain.disabled = off;
    c.favicons.disabled = off;
    c.mailbox.disabled = off;
}

function setupSenderIconPreferences(): void {
    const c = senderIconControls();
    if (!c) return;

    // One save path for all four, so a failure reads the same wherever it
    // happens and the page falls back to what storage actually holds.
    const save = (prefs: Partial<Pick<Settings, PrefKey>>) => {
        if (!currentAccountId) return;
        savePreferences(currentAccountId, prefs)
            .then((next) => {
                currentSettings = next;
                saySaved();
            })
            .catch((e) => {
                console.error('Options: could not save sender icon preference', e);
                showNotice(describeWriteFailure(e), 'error');
                if (currentSettings) renderPreferences(currentSettings);
            });
    };

    c.enabled.addEventListener('change', () => {
        syncSenderIconControlState();
        save({ senderIcons: c.enabled.checked });
    });
    c.domain.addEventListener('change', () => save({ senderIconsDomain: c.domain.checked }));
    c.favicons.addEventListener('change', () => save({ senderIconsFavicons: c.favicons.checked }));
    c.mailbox.addEventListener('change', () => {
        const value = c.mailbox.value === 'provider' ? 'provider' : 'initial';
        save({ senderIconsMailbox: value });
    });
}

function renderPreferences(settings: Settings): void {
    const unreadCheck = document.getElementById('pref-unread') as HTMLInputElement | null;
    if (unreadCheck) {
        unreadCheck.checked = settings.showUnreadCount;
    }
    const shortcutsCheck = document.getElementById('pref-shortcuts') as HTMLInputElement | null;
    if (shortcutsCheck) {
        shortcutsCheck.checked = settings.keyboardShortcuts !== false;
    }
    const dropSelect = document.getElementById('pref-drop-action') as HTMLSelectElement | null;
    if (dropSelect) {
        dropSelect.value = dropActionOf(settings);
    }
    const styleSelect = document.getElementById('pref-color-style') as HTMLSelectElement | null;
    if (styleSelect) {
        styleSelect.value = settings.tabColorStyle === 'dot' ? 'dot' : 'outline';
    }
    const layoutSelect = document.getElementById('pref-tab-layout') as HTMLSelectElement | null;
    if (layoutSelect) {
        layoutSelect.value = tabBarLayoutOf(settings.tabBarLayout);
    }
    const c = senderIconControls();
    if (c) {
        c.enabled.checked = settings.senderIcons;
        c.domain.checked = settings.senderIconsDomain;
        c.favicons.checked = settings.senderIconsFavicons;
        c.mailbox.value = settings.senderIconsMailbox;
        syncSenderIconControlState();
    }
    // The health row reads "Off" while the feature is off, rather than
    // reporting the last verdict of a feature nobody is using. Bare `void`:
    // readIntegrationHealth resolves `{}` on every failure, so this cannot reject.
    void renderIntegrationHealth();
}

// ---------------------------------------------------------------------------
// Export / Import / Uninstall
// ---------------------------------------------------------------------------

function setupDataControls(): void {
    // Export
    document.getElementById('settings-export-btn')?.addEventListener('click', async () => {
        if (!currentAccountId || !currentSettings) return;
        // A rule edit still in its debounce window is part of what the user
        // sees, so it is committed and read back before the backup is built.
        try {
            await flushPendingRuleWrites();
            currentSettings = await getSettings(currentAccountId);
        } catch (e) {
            reportWriteFailure('could not read your settings for the backup', e);
            return;
        }

        const payload = buildExportPayload(
            currentAccountId,
            currentSettings.tabs,
            currentSettings.rules,
            await getGlobalTheme()
        );
        const json = JSON.stringify(payload, null, 2);
        const filename = generateExportFilename(currentAccountId);

        const result = await triggerDownload(filename, json);
        if (!result.success) {
            // A refused or blocked download did nothing visible (1.10.0 audit).
            showNotice(
                'The backup could not be downloaded. Check that Chrome allows downloads, then try again.',
                'error'
            );
            return;
        }
        showNotice('Backup saved to your downloads', 'ok');
    });

    // Import
    document.getElementById('settings-import-btn')?.addEventListener('click', () => {
        // With no account yet there is nowhere to import into; the write used
        // to fail with "mutateSettings called without an account id" (1.10.0 audit).
        if (!currentAccountId) {
            showNotice('Open Gmail first, so the extension knows which account to import into.', 'info');
            return;
        }
        showImportDialog();
    });

    // Tour. The fourth way in, after install, the toolbar menu and a direct
    // message: someone who dismissed it on day one had no route back at all.
    document.getElementById('settings-tour-btn')?.addEventListener('click', () => {
        catchChromeError(chrome.runtime.sendMessage({ action: START_TOUR_ACTION }), (e) => {
            console.error('Options: could not start the tour', e);
            showNotice('The tour could not be opened. Please try again.', 'error');
        });
    });

    // Uninstall
    document.getElementById('settings-uninstall-btn')?.addEventListener('click', () => {
        if (
            confirm(
                'Are you sure you want to uninstall this extension? Export your settings first if you want to keep them.'
            )
        ) {
            catchChromeError(chrome.runtime.sendMessage({ action: 'UNINSTALL_SELF' }), (e) => {
                console.error('Options: the uninstall request failed', e);
                showNotice('Could not uninstall from here. Remove it from chrome://extensions instead.', 'error');
            });
        }
    });
}

function showImportDialog(): void {
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.json';

    fileInput.addEventListener('change', (e) => {
        const file = (e.target as HTMLInputElement).files?.[0];
        if (!file) return;
        // Checked before reading, so a large file is never pulled into memory.
        // validateImportData checks the parsed size too, for the in-Gmail
        // import, which reads pasted text rather than a file.
        if (file.size > MAX_IMPORT_BYTES) {
            showNotice(`Not imported: a backup is at most ${MAX_IMPORT_BYTES / 1024} KB.`, 'error');
            return;
        }

        const reader = new FileReader();
        reader.onload = async (evt) => {
            try {
                const data = JSON.parse(evt.target?.result as string);
                validateImportData(data);

                if (
                    typeof data.email === 'string' &&
                    data.email &&
                    currentAccountId &&
                    !sameAccount(data.email, currentAccountId)
                ) {
                    showNotice(`Not imported: this backup is for ${data.email}, not ${currentAccountId}.`, 'error');
                    return;
                }

                // validateImportData rebuilt both arrays from known fields and
                // always leaves `rules` an array.
                const ruleCount = Array.isArray(data.rules) ? data.rules.length : 0;
                const summary =
                    `Import ${data.tabs.length} tabs` +
                    (ruleCount ? ` and ${ruleCount} rules` : '') +
                    '? This will replace your current tabs and rules.';

                if (confirm(summary)) {
                    const patch: Partial<Settings> = { tabs: data.tabs };
                    if (Array.isArray(data.rules)) patch.rules = data.rules;
                    await saveSettings(currentAccountId!, patch);

                    if (data.theme === 'light' || data.theme === 'dark' || data.theme === 'system') {
                        await setGlobalTheme(data.theme);
                        currentTheme = data.theme;
                        renderThemeButtons(currentTheme);
                        applyThemeToPage(currentTheme);
                    }

                    currentSettings = await getSettings(currentAccountId!);
                    renderSettingsTabList(currentSettings.tabs);
                    renderRulesList(currentSettings.tabs, currentSettings.rules);

                    showNotice('Backup imported', 'ok');
                }
            } catch (err: any) {
                showNotice(
                    isQuotaError(err)
                        ? describeWriteFailure(err)
                        : `Not imported: ${err?.message ?? 'the backup could not be read'}`,
                    'error'
                );
            }
        };
        reader.readAsText(file);
    });

    fileInput.click();
}

// ---------------------------------------------------------------------------
// Rule Templates (one-click starter presets, feature-flagged)
// ---------------------------------------------------------------------------

function renderRuleTemplates(): void {
    const card = document.getElementById('rule-templates-card');
    const grid = document.getElementById('rule-templates-grid');
    if (!card || !grid) return;

    // Feature flag off → keep the card hidden and render nothing.
    if (!RULE_TEMPLATES_ENABLED) {
        card.classList.add('hidden');
        return;
    }
    card.classList.remove('hidden');

    grid.innerHTML = RULE_TEMPLATES.map(
        (t) => `
        <div class="rule-template-card" data-template-id="${escapeHtml(t.id)}">
            <span class="rt-title">${escapeHtml(t.icon)} ${escapeHtml(t.name)}</span>
            <span class="rt-desc">${escapeHtml(t.description)}</span>
            <span class="rt-meta">${escapeHtml(describeTemplateScope(t))} · ${escapeHtml(t.action)} · ${escapeHtml(String(t.daysOld))}d</span>
            <button class="btn-secondary rt-apply" data-template-id="${escapeHtml(t.id)}">Apply</button>
        </div>
    `
    ).join('');

    grid.querySelectorAll<HTMLButtonElement>('.rt-apply').forEach((btn) => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-template-id');
            const template = RULE_TEMPLATES.find((t) => t.id === id);
            // Reports its own failure on the button; cannot reject.
            if (template) void applyTemplate(template, btn);
        });
    });
}

async function applyTemplate(template: RuleTemplate, btn: HTMLButtonElement): Promise<void> {
    if (!currentAccountId) return;
    try {
        await applyRuleTemplate(currentAccountId, template);
        currentSettings = await getSettings(currentAccountId);
        setAppSettings(currentSettings);
        renderSettingsTabList(currentSettings.tabs);
        renderRulesList(currentSettings.tabs, currentSettings.rules);

        btn.textContent = '✅ Applied';
        btn.classList.add('applied');
        setTimeout(() => {
            btn.textContent = 'Apply';
            btn.classList.remove('applied');
        }, 2000);
    } catch (e) {
        console.error('Options: Failed to apply template', e);
        btn.textContent = '⚠️ Failed';
        setTimeout(() => {
            btn.textContent = 'Apply';
        }, 2000);
    }
}

// ---------------------------------------------------------------------------
// Automation Rules
// ---------------------------------------------------------------------------

function renderRulesList(tabs: Tab[], rules: Rule[]): void {
    const container = document.getElementById('rules-list');
    if (!container) return;

    if (tabs.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">\ud83d\udccb</div>
                <p>No tabs configured yet. Go to Settings and add tabs first.</p>
            </div>
        `;
        return;
    }

    // Automation rules run as Gmail searches scoped to a label or to one of
    // Gmail's inbox categories, so they apply to tabs that resolve to one:
    // label tabs, #label/ hash tabs and #category/ hash tabs. Other hash tabs
    // (#inbox, #starred, #search/...) are excluded. rules.ts decides.
    const ruleTabs = tabs.filter((tab) => tabToRuleTarget(tab) !== null);

    if (ruleTabs.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">\ud83c\udff7\ufe0f</div>
                <p>No label or category tabs yet. Automation rules apply to Gmail labels and to the Promotions, Social, Updates and Forums categories. Add one as a tab in Settings to configure a rule.</p>
            </div>
        `;
        return;
    }

    const ruleMap = new Map(rules.map((r) => [r.tabId, r]));

    container.innerHTML = `
        <div class="rule-row rule-row-header">
            <span>Tab</span>
            <span>Action</span>
            <span>After (days)</span>
            <span>Enabled</span>
        </div>
        ${ruleTabs
            .map((tab) => {
                const rule = ruleMap.get(tab.id);
                // A category tab says so, because its rule searches the
                // category and not a label, and its title alone can read as
                // either.
                const target = tabToRuleTarget(tab);
                const category = target?.kind === 'category' ? target.category : '';
                const action = rule?.action || 'trash';
                const daysOld = rule?.daysOld ?? 30;
                const enabled = rule?.enabled ?? false;
                const targetLabel = rule?.targetLabel || '';

                return `
                <div class="rule-row" data-tab-id="${escapeHtml(tab.id)}">
                    <span class="rule-tab-name">${escapeHtml(tab.title)}${category ? `<span class="rule-tab-scope">category:${escapeHtml(category)}</span>` : ''}</span>
                    <select class="input-select rule-action" data-tab-id="${escapeHtml(tab.id)}">
                        <option value="trash" ${action === 'trash' ? 'selected' : ''}>\ud83d\uddd1 Trash</option>
                        <option value="archive" ${action === 'archive' ? 'selected' : ''}>\ud83d\udce6 Archive</option>
                        <option value="markRead" ${action === 'markRead' ? 'selected' : ''}>✉️ Mark Read</option>
                        <option value="moveToLabel" ${action === 'moveToLabel' ? 'selected' : ''}>\ud83c\udff7 Move to Label</option>
                    </select>
                    <input type="number" class="input-number rule-days" data-tab-id="${escapeHtml(tab.id)}" value="${escapeHtml(String(daysOld))}" min="${escapeHtml(String(MIN_DAYS_OLD))}" max="${escapeHtml(String(MAX_DAYS_OLD))}" step="1">
                    <label class="toggle-switch">
                        <input type="checkbox" class="rule-enabled" data-tab-id="${escapeHtml(tab.id)}" ${enabled ? 'checked' : ''}>
                        <span class="toggle-slider"></span>
                    </label>
                </div>
                ${
                    action === 'moveToLabel'
                        ? `
                    <div class="rule-target-row" data-tab-id="${escapeHtml(tab.id)}-target">
                        <span class="label">\u21b3 Target label:</span>
                        <input type="text" class="input-text rule-target-label" data-tab-id="${escapeHtml(tab.id)}" value="${escapeHtml(targetLabel)}" placeholder="e.g. Archive/Newsletters" aria-describedby="rule-problem-${escapeHtml(tab.id)}">
                        <span class="rule-problem" id="rule-problem-${escapeHtml(tab.id)}" role="status">${escapeHtml(rule ? (ruleProblem(rule, tab) ?? '') : '')}</span>
                    </div>
                `
                        : ''
                }
            `;
            })
            .join('')}
    `;

    // Remove prior listener to prevent duplicates on re-render
    container.removeEventListener('change', handleRuleChange);
    container.addEventListener('change', handleRuleChange);
}

/**
 * Debounce window for the free-text and numeric rule fields.
 *
 * `change` fires on commit rather than per keystroke, so the write rate is
 * already low, but a number input's spinner can be clicked rapidly and
 * chrome.storage.sync allows only 120 writes a minute. Coalescing costs
 * nothing and removes the ceiling as a concern.
 */
const RULE_WRITE_DEBOUNCE_MS = 250;

interface PendingWrite {
    timer: ReturnType<typeof setTimeout>;
    run: () => Promise<void>;
}
const pendingRuleWrites = new Map<string, PendingWrite>();

/**
 * Commit anything still sitting in the debounce window.
 *
 * Called when the page is hidden, because a tab closed 100ms after the last
 * edit would otherwise drop it, and losing a setting to save a storage write
 * is a bad trade. Also called before anything that reads the rules back
 * (generating the script, switching account, redrawing from storage), so
 * none of them acts on a value the user has already changed.
 *
 * A failure is reported by the write itself, so this never rejects.
 */
async function flushPendingRuleWrites(): Promise<void> {
    const queued = Array.from(pendingRuleWrites.values());
    pendingRuleWrites.clear();
    await Promise.all(
        queued.map(({ timer, run }) => {
            clearTimeout(timer);
            return run();
        })
    );
}

/** What a tab with no rule shows, and what a first edit creates the rule from. */
function defaultRuleFor(tabId: string): Rule {
    return { tabId, action: 'trash', daysOld: 30, enabled: false };
}

async function handleRuleChange(e: Event): Promise<void> {
    const target = e.target as HTMLElement;
    const tabId = target.getAttribute('data-tab-id');
    // Captured now, at the moment of the edit. Reading it when the debounce
    // timer fires would write an edit made on one account into whichever
    // account the page had switched to in the meantime.
    const accountId = currentAccountId;
    if (!tabId || !accountId) return;

    const updates: Partial<Rule> = {};
    let redrawRow = false;

    if (target.classList.contains('rule-action')) {
        updates.action = (target as HTMLSelectElement).value as Rule['action'];
        // Switching action shows or hides the target-label input.
        redrawRow = true;
    }
    if (target.classList.contains('rule-days')) {
        const input = target as HTMLInputElement;
        updates.daysOld = clampDaysOld(parseInt(input.value, 10));
        // Show what will be saved. `min` and `max` only constrain the
        // spinner; a typed 0, 99999 or 2.5 would otherwise sit in the field
        // while storage held something else.
        input.value = String(updates.daysOld);
    }
    if (target.classList.contains('rule-enabled')) {
        updates.enabled = (target as HTMLInputElement).checked;
    }
    if (target.classList.contains('rule-target-label')) {
        updates.targetLabel = (target as HTMLInputElement).value;
    }
    if (Object.keys(updates).length === 0) return;

    // Only the changed fields travel. They are merged into the rule inside
    // the op queue, against whatever storage holds by then, so two queued
    // edits to one rule (days, then target label) cannot write each other's
    // field back as it was. Never rejects: a failure is reported here.
    const write = async (): Promise<void> => {
        try {
            const next = await patchRule(accountId, tabId, updates, defaultRuleFor(tabId));
            // The page may have moved to another account since the edit.
            if (accountId !== currentAccountId) return;
            currentSettings = next;
            saySaved('Rule saved');
            const focus = captureFocus();
            if (redrawRow || target.classList.contains('rule-target-label')) {
                renderRulesList(next.tabs, next.rules);
                restoreFocus(focus);
            }
        } catch (err) {
            reportWriteFailure('failed to save rule', err);
        }
    };

    const debounced = target.classList.contains('rule-days') || target.classList.contains('rule-target-label');
    if (!debounced) {
        await write();
        return;
    }

    const key = `${accountId}:${tabId}:${target.className}`;
    const queued = pendingRuleWrites.get(key);
    if (queued) clearTimeout(queued.timer);
    pendingRuleWrites.set(key, {
        run: write,
        timer: setTimeout(() => {
            pendingRuleWrites.delete(key);
            // Reports its own failure; cannot reject.
            void write();
        }, RULE_WRITE_DEBOUNCE_MS),
    });
}

// ---------------------------------------------------------------------------
// Script Generation
// ---------------------------------------------------------------------------

function setupScriptGeneration(): void {
    const btn = document.getElementById('generate-script-btn');
    const sheetUrlInput = document.getElementById('sheet-url') as HTMLInputElement | null;

    if (!btn) return;

    btn.addEventListener('click', async () => {
        if (!currentSettings || !currentAccountId) return;

        // A days or target-label edit made just before the click is still in
        // the debounce window. Commit it and read back what storage holds, or
        // the script is built from the value before the edit.
        try {
            await flushPendingRuleWrites();
            currentSettings = await getSettings(currentAccountId);
        } catch (e) {
            console.error('Options: could not read the rules to generate the script', e);
            btn.textContent = '\u26a0\ufe0f Could not read your rules. Please try again.';
            setTimeout(() => {
                btn.textContent = 'Generate and copy script';
            }, 3000);
            return;
        }

        const sheetUrl = sheetUrlInput?.value?.trim() || undefined;
        const enabledRules = currentSettings.rules.filter((r) => r.enabled);

        if (enabledRules.length === 0) {
            btn.textContent = '\u26a0\ufe0f No enabled rules. Enable at least one!';
            btn.classList.remove('success');
            setTimeout(() => {
                btn.textContent = 'Generate and copy script';
            }, 3000);
            return;
        }

        const script = generateAppsScript(currentSettings.tabs, currentSettings.rules, currentAccountId, sheetUrl);

        try {
            await navigator.clipboard.writeText(script);
            btn.textContent = '\u2705 Copied to clipboard!';
            btn.classList.add('success');
            // The next step, in front of the user: where to paste it (1.11.0).
            const next = document.getElementById('script-next');
            if (next) next.hidden = false;
            // script.new opens in the browser's default Google account; the script refuses any other.
            const who = document.getElementById('script-next-account');
            if (who) who.textContent = currentAccountId;
        } catch {
            btn.textContent = '\u26a0\ufe0f Copy failed. Please try again.';
        }

        setTimeout(() => {
            btn.textContent = 'Generate and copy script';
            btn.classList.remove('success');
        }, 3000);
    });

    const guideLink = document.getElementById('view-guide-link');
    if (guideLink) {
        guideLink.addEventListener('click', (e) => {
            e.preventDefault();
            window.location.hash = '#guide';
        });
    }
}

// ---------------------------------------------------------------------------
// Account Selector
// ---------------------------------------------------------------------------

function populateAccountSelector(accounts: string[]): void {
    const select = document.getElementById('account-select') as HTMLSelectElement | null;
    const bar = document.getElementById('account-selector-bar');
    if (!select) return;

    select.innerHTML = '';

    // No account yet: say so in the chip itself rather than leaving an empty
    // dropdown that looks broken.
    if (accounts.length === 0) {
        const option = document.createElement('option');
        option.textContent = 'No account yet — open Gmail';
        select.appendChild(option);
        select.disabled = true;
        bar?.classList.add('is-empty');
        return;
    }

    select.disabled = false;
    bar?.classList.remove('is-empty');
    bar?.classList.toggle('is-single', accounts.length === 1);

    accounts.forEach((email) => {
        const option = document.createElement('option');
        option.value = email;
        option.textContent = email;
        if (email === currentAccountId) option.selected = true;
        select.appendChild(option);
    });
}

function setupAccountSwitcher(): void {
    const select = document.getElementById('account-select') as HTMLSelectElement | null;
    if (!select) return;

    select.addEventListener('change', async () => {
        const newAccountId = select.value;
        if (!newAccountId || newAccountId === currentAccountId) return;

        // Land the previous account's pending edits before leaving it. Each
        // carries the account it was made on, so this is about not losing
        // them to a closed tab, not about where they go.
        await flushPendingRuleWrites();

        // A later switch made while the flush was running has the last word.
        if (select.value !== newAccountId) return;

        // Load first, commit after. Until the new account's settings are in
        // hand, everything on the page (rules, preferences, export, the
        // address) still belongs to the account shown, so an edit made in
        // the meantime, or after a failed load, cannot land on the wrong one.
        let loaded: Settings;
        try {
            loaded = await getSettings(newAccountId);
        } catch (e) {
            if (select.value !== newAccountId) return;
            console.error('Options: could not load the selected account', e);
            select.value = currentAccountId ?? '';
            showNotice("That account's settings could not be loaded. Please try again.", 'error');
            return;
        }
        // A switch made while this account's settings were loading has the
        // last word; drawing these now would put one account's tabs under
        // another's name.
        if (select.value !== newAccountId) return;

        currentAccountId = newAccountId;
        setUserEmail(currentAccountId);
        prefillFeedbackEmail();
        rememberAccountInAddress(currentAccountId);
        currentSettings = loaded;
        setAppSettings(currentSettings);
        // A starter picker or tab set opened for the previous account would
        // preview this one's tabs and add to that one's: closed instead.
        accountPanelClosers.forEach((closePanel) => closePanel());

        // Theme is global, so it stays put when switching accounts.
        renderSettingsTabList(currentSettings.tabs);
        renderPreferences(currentSettings);
        renderRulesList(currentSettings.tabs, currentSettings.rules);
    });
}

// ---------------------------------------------------------------------------
// Feedback form (Support & Feedback)
// ---------------------------------------------------------------------------

function setStatus(el: HTMLElement, message: string, kind: 'error' | 'success' | 'none'): void {
    el.textContent = message;
    el.classList.remove('is-error', 'is-success');
    if (kind !== 'none') el.classList.add(kind === 'error' ? 'is-error' : 'is-success');
}

/**
 * The address the feedback form's email field was last filled with by us, or
 * null when it was never filled or the user has typed in it since. Once the
 * user edits the field, including clearing it, it is theirs and is never
 * filled again.
 */
let feedbackEmailFilledWith: string | null = null;
let feedbackEmailEdited = false;

/**
 * Fill the feedback form's reply address with the account on show, so a
 * reply needs no typing. Optional, visible and editable: the user can clear
 * it, and an address they typed or cleared is never replaced.
 */
function prefillFeedbackEmail(): void {
    const emailEl = document.getElementById('feedback-email') as HTMLInputElement | null;
    if (!emailEl || feedbackEmailEdited) return;
    const account = currentAccountId ?? '';
    if (!account.includes('@')) return;
    if (emailEl.value === '' || emailEl.value === feedbackEmailFilledWith) {
        emailEl.value = account;
        feedbackEmailFilledWith = account;
    }
}

function setupFeedbackForm(): void {
    const form = document.getElementById('feedback-form') as HTMLFormElement | null;
    if (!form) return;

    const categoryEl = document.getElementById('feedback-category') as HTMLSelectElement;
    const messageEl = document.getElementById('feedback-message') as HTMLTextAreaElement;
    const emailEl = document.getElementById('feedback-email') as HTMLInputElement;
    const diagnosticsEl = document.getElementById('feedback-diagnostics') as HTMLInputElement;
    const honeypotEl = document.getElementById('feedback-website') as HTMLInputElement;
    const submitBtn = document.getElementById('feedback-submit') as HTMLButtonElement;
    const statusEl = document.getElementById('feedback-status') as HTMLElement;
    const countEl = document.getElementById('feedback-count') as HTMLElement;

    messageEl.addEventListener('input', () => {
        countEl.textContent = `${messageEl.value.length} / ${MAX_MESSAGE_CHARS}`;
    });
    emailEl.addEventListener('input', () => {
        feedbackEmailEdited = true;
    });
    prefillFeedbackEmail();

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        // A bot filled the honeypot: accept visually, send nothing.
        if (honeypotEl.value.trim()) {
            setStatus(statusEl, 'Thanks, your feedback is on its way.', 'success');
            form.reset();
            return;
        }

        const input = {
            category: categoryEl.value as FeedbackCategory,
            message: messageEl.value,
            replyTo: emailEl.value,
        };

        const problem = validateFeedback(input);
        if (problem) {
            setStatus(statusEl, problem, 'error');
            (problem.includes('email') ? emailEl : messageEl).focus();
            return;
        }

        submitBtn.disabled = true;
        // What is being sent is fixed while it goes; typing on would be wiped by the success.
        messageEl.readOnly = true;
        setStatus(statusEl, 'Sending…', 'none');

        const result = await submitFeedback({
            ...input,
            diagnostics: diagnosticsEl.checked
                ? buildDiagnostics({
                      tabCount: currentSettings?.tabs.length ?? 0,
                      ruleCount: currentSettings?.rules.length ?? 0,
                      accountCount: knownAccountCount,
                  })
                : undefined,
        });

        submitBtn.disabled = false;
        messageEl.readOnly = false;

        if (result.ok) {
            setStatus(statusEl, 'Thanks. Your feedback is on its way.', 'success');
            messageEl.value = '';
            countEl.textContent = `0 / ${MAX_MESSAGE_CHARS}`;
        } else {
            setStatus(statusEl, result.error, 'error');
        }
    });
}

// ---------------------------------------------------------------------------
// Settings Sync (react to edits made in a Gmail tab while this page is open)
// ---------------------------------------------------------------------------

interface FocusSnapshot {
    selector: string;
    start: number | null;
    end: number | null;
}

/** Escape a value for use inside an attribute selector. */
function escapeSelectorValue(value: string): string {
    const api = (globalThis as { CSS?: { escape?: (v: string) => string } }).CSS;
    if (api && typeof api.escape === 'function') return api.escape(value);
    return value.replace(/["\\]/g, '\\$&');
}

/**
 * Remember enough about the focused control to find it again after a
 * re-render. Without this, a change arriving from a Gmail tab would yank the
 * caret out of whatever the user is typing here.
 */
function captureFocus(): FocusSnapshot | null {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return null;
    const tabId = el.getAttribute('data-tab-id');
    if (!tabId) return null;
    const cls = Array.from(el.classList).find((c) => c.startsWith('rule-') || c.startsWith('tab-'));
    if (!cls) return null;

    let start: number | null = null;
    let end: number | null = null;
    try {
        // Throws on input types that have no text selection (number, checkbox).
        const input = el as HTMLInputElement;
        start = input.selectionStart;
        end = input.selectionEnd;
    } catch {
        /* not a text input */
    }

    return { selector: `.${cls}[data-tab-id="${escapeSelectorValue(tabId)}"]`, start, end };
}

function restoreFocus(snapshot: FocusSnapshot | null): void {
    if (!snapshot) return;
    const el = document.querySelector<HTMLElement>(snapshot.selector);
    if (!el) return;
    el.focus();
    if (snapshot.start === null) return;
    try {
        (el as HTMLInputElement).setSelectionRange(snapshot.start, snapshot.end ?? snapshot.start);
    } catch {
        /* not a text input */
    }
}

/**
 * True while the user is dragging a row in this page.
 *
 * Redrawing the list mid-drag pulls the element out from under the pointer and
 * abandons the drag, so a change arriving from a Gmail tab waits for the drop.
 * Tracked from bubbled DOM events rather than from dragdrop.ts, whose drag
 * state is closure-local by design.
 */
let dragInProgress = false;
let reloadDeferredByDrag = false;

function setupDragAwareness(): void {
    document.addEventListener('dragstart', () => {
        dragInProgress = true;
    });
    const end = (): void => {
        if (!dragInProgress) return;
        dragInProgress = false;
        if (!reloadDeferredByDrag) return;
        reloadDeferredByDrag = false;
        void reloadCurrentAccount().catch((e) => console.error('Options: failed to sync settings', e));
    };
    document.addEventListener('dragend', end);
    document.addEventListener('drop', end);
}

/** Re-read this account's settings and redraw everything that shows them. */
/**
 * Starter tabs on the options page (1.12.0): the packs and tidy-up tabs, in an
 * accordion (owner, 2026-12-07) whose button stays put and shows a plus or a
 * minus. The user's own labels live in Gmail's sidebar, so that layer is
 * offered over Gmail only.
 */
/** Panels that add to one account, closed when the page switches to another. */
const accountPanelClosers: (() => void)[] = [];

function setupStarterTabs(): void {
    const openBtn = document.getElementById('settings-starter-btn') as HTMLButtonElement | null;
    const holder = document.getElementById('settings-starter-picker');
    if (!openBtn || !holder) return;
    // A toggle wired twice would open and close on one click.
    if (openBtn.dataset.wired) return;
    openBtn.dataset.wired = 'true';
    const close = (): void => {
        holder.hidden = true;
        holder.replaceChildren();
        openBtn.setAttribute('aria-expanded', 'false');
    };
    accountPanelClosers.push(close);
    const open = (): void => {
        if (!currentAccountId) return;
        const accountId = currentAccountId;
        const picker = createStarterPicker({
            labels: [],
            email: accountId,
            currentTabs: () => currentSettings?.tabs ?? [],
            onSkip: () => {
                close();
                openBtn.focus();
            },
            onAdd: async (choice) => {
                let added: number;
                try {
                    ({ added } = await addStarterTabs(accountId, choice, currentSettings?.tabs ?? []));
                } catch (e) {
                    throw new Error(describeWriteFailure(e));
                }
                close();
                openBtn.focus();
                if (added > 0) showNotice(added === 1 ? 'Added 1 tab' : `Added ${added} tabs`, 'ok');
                else showNotice('Already on your bar.', 'info');
                // The picker is gone by now, so a failed redraw has to speak for itself.
                await reloadCurrentAccount().catch(() =>
                    showNotice('Your tabs were added. Reload this page to see them.', 'error')
                );
            },
        });
        holder.replaceChildren(picker.element);
        holder.hidden = false;
        openBtn.setAttribute('aria-expanded', 'true');
    };
    openBtn.addEventListener('click', () => {
        if (openBtn.getAttribute('aria-expanded') === 'true') close();
        else open();
    });
}

/**
 * "Paste a tab set" (1.12.1, ADR-050): the text an AI assistant or a person
 * wrote, previewed, then added to this account's bar. Only ever adds.
 */
function setupTabSet(): void {
    const openBtn = document.getElementById('settings-tabset-btn') as HTMLButtonElement | null;
    const holder = document.getElementById('settings-tabset-panel');
    if (!openBtn || !holder || openBtn.dataset.wired) return;
    openBtn.dataset.wired = 'true';
    const close = (): void => {
        holder.hidden = true;
        holder.replaceChildren();
        openBtn.setAttribute('aria-expanded', 'false');
    };
    accountPanelClosers.push(close);
    openBtn.addEventListener('click', () => {
        if (openBtn.getAttribute('aria-expanded') === 'true') {
            close();
            return;
        }
        if (!currentAccountId) {
            showNotice('Open Gmail first, so the extension knows which account to add to.', 'info');
            return;
        }
        const accountId = currentAccountId;
        const form = createTabSetForm({
            currentTabs: () => currentSettings?.tabs ?? [],
            onCancel: () => {
                close();
                openBtn.focus();
            },
            onAdd: async (tabs) => {
                let saved: Settings;
                try {
                    saved = await mutateSettings(accountId, { kind: 'addTabs', tabs, rules: [] });
                } catch (e) {
                    throw new Error(describeWriteFailure(e));
                }
                close();
                openBtn.focus();
                const added = saved.tabs.filter((t) => tabs.some((x) => x.id === t.id)).length;
                if (added === 0) showNotice('Already on your bar.', 'info');
                else showNotice(added === 1 ? 'Added 1 tab' : `Added ${added} tabs`, 'ok');
                await reloadCurrentAccount().catch(() =>
                    showNotice('Your tabs were added. Reload this page to see them.', 'error')
                );
            },
        });
        holder.replaceChildren(form.element);
        holder.hidden = false;
        openBtn.setAttribute('aria-expanded', 'true');
        form.input.focus();
    });
}

async function reloadCurrentAccount(): Promise<void> {
    if (!currentAccountId) return;
    if (dragInProgress) {
        reloadDeferredByDrag = true;
        return;
    }
    // Commit anything still in the debounce window first. Re-rendering would
    // reset the inputs from storage, and the pending write would then land
    // afterwards, leaving the field showing one value and storage holding
    // another.
    await flushPendingRuleWrites();
    const snapshot = captureFocus();
    currentSettings = await getSettings(currentAccountId);
    setAppSettings(currentSettings);
    renderSettingsTabList(currentSettings.tabs);
    renderPreferences(currentSettings);
    renderRulesList(currentSettings.tabs, currentSettings.rules);
    restoreFocus(snapshot);
}

/**
 * Follow changes another surface makes to the account being edited.
 *
 * Until v1.5 this page listened only to storage.local, for the theme. Its
 * in-memory settings therefore went stale the moment anything changed in a
 * Gmail tab and stayed stale indefinitely, which is what turned a race into
 * real data loss: the page would render five tabs, Gmail would add a sixth,
 * and a drag here would write the five-tab array straight over the top.
 * Ordering by id fixed the write; this fixes the staleness that caused it.
 */
function setupSettingsSync(): void {
    if (!chrome.storage?.onChanged) return;
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'sync') return;

        // The page opened before any Gmail tab had registered an account, so
        // it is showing "No account yet". The first one to appear should
        // replace that without a manual reload.
        if (!currentAccountId) {
            if (Object.keys(changes).some((k) => k.startsWith('account_'))) {
                // Renders its own failure into the tab list; cannot reject.
                void loadSettings();
            }
            return;
        }

        const change = changes[accountStorageKey(currentAccountId)];
        if (!change) {
            // Some other account was created or edited: the selector should
            // show a newly registered account without a manual reload.
            if (Object.keys(changes).some((k) => k.startsWith('account_'))) {
                void refreshAccountListIfChanged();
            }
            return;
        }

        // Skip our own writes: storage already matching what we hold means
        // there is nothing to do. The rev alone cannot say that. Two devices
        // editing offline each bump the same rev to the same number with
        // different content, and Chrome Sync then delivers the other one's
        // under a rev this page already holds. So the content has to match
        // too.
        const incoming = change.newValue as Settings | undefined;
        if (
            incoming &&
            currentSettings &&
            typeof incoming.rev === 'number' &&
            incoming.rev === currentSettings.rev &&
            settingsFingerprint(incoming) === settingsFingerprint(currentSettings)
        ) {
            return;
        }

        void reloadCurrentAccount().catch((e) => console.error('Options: failed to sync settings', e));
    });
}

/**
 * The parts of an account's settings this page draws, as one comparable
 * string. Key order is fixed here rather than taken from the objects, which
 * can come from different writers.
 */
function settingsFingerprint(settings: Settings): string {
    return JSON.stringify([
        settings.tabs,
        settings.rules,
        settings.showUnreadCount,
        settings.keyboardShortcuts !== false,
        dropActionOf(settings),
        settings.tabColorStyle === 'dot' ? 'dot' : 'outline',
        tabBarLayoutOf(settings.tabBarLayout),
        settings.senderIcons,
        settings.senderIconsFavicons,
        settings.senderIconsDomain,
        settings.senderIconsMailbox,
    ]);
}

/** Repopulate the account selector when the set of accounts actually changed. */
async function refreshAccountListIfChanged(): Promise<void> {
    try {
        const accounts = await getAllAccounts();
        const key = [...accounts].sort().join('\n');
        if (key === knownAccountKey) return;
        knownAccountKey = key;
        knownAccountCount = accounts.length;
        populateAccountSelector(accounts);
    } catch (e) {
        console.warn('Options: could not refresh the account list', e);
    }
}

// ---------------------------------------------------------------------------
// Theme Sync (react to global theme changes made elsewhere)
// ---------------------------------------------------------------------------

function setupThemeSync(): void {
    if (!chrome.storage?.onChanged) return;
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;

        // Gmail reported a different rendered theme: follow it while the
        // preference is 'system'.
        if (changes[DETECTED_GMAIL_THEME_KEY]) {
            const d = changes[DETECTED_GMAIL_THEME_KEY].newValue;
            detectedGmailTheme = d === 'light' || d === 'dark' ? d : null;
            if (currentTheme === 'system') applyThemeToPage('system');
        }

        if (!changes[GLOBAL_THEME_STORAGE_KEY]) return;
        const t = changes[GLOBAL_THEME_STORAGE_KEY].newValue;
        if (t === 'light' || t === 'dark' || t === 'system') {
            currentTheme = t;
            renderThemeButtons(t);
            applyThemeToPage(t);
        }
    });
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function showEmptyState(containerId: string, message: string): void {
    const el = document.getElementById(containerId);
    if (el) {
        el.innerHTML = `<li class="empty-state"><p>${escapeHtml(message)}</p></li>`;
    }
}

/** The pages whose cards are numbered, by section id. */
export const NUMBERED_SECTIONS: readonly string[] = ['settings', 'rules', 'guide', 'privacy', 'contact', 'logs'];

/**
 * Number each page's cards 1, 2, 3 in a filled circle beside the title, so
 * the eye knows where to start and anyone can name a card (owner,
 * 2026-12-07). Counted in reading order, which is DOM order, and only among
 * the cards showing: a hidden card would leave a gap in the sequence. Safe to
 * run again; it rewrites the numbers rather than adding badges.
 */
export function numberCards(root: ParentNode = document): void {
    for (const section of NUMBERED_SECTIONS) {
        const cards = root.querySelectorAll<HTMLElement>(`#section-${section} .card`);
        let n = 0;
        cards.forEach((card) => {
            const shown = !card.classList.contains('hidden') && !card.hidden;
            let badge = card.querySelector<HTMLElement>('.card-num');
            if (!shown) {
                badge?.remove();
                return;
            }
            n++;
            if (!badge) {
                badge = document.createElement('span');
                badge.className = 'card-num';
                badge.setAttribute('aria-hidden', 'true');
                const title = card.querySelector(':scope > h3, :scope > h2');
                if (title) title.prepend(badge);
                else card.prepend(badge);
            }
            badge.textContent = String(n);
        });
    }
}

/**
 * Renumber whenever a card is shown or hidden, so the sequence never has a gap.
 * Cards themselves are static markup in options.html; only their visibility
 * changes, so watching their class and `hidden` is enough, and cheap.
 */
function keepCardsNumbered(): void {
    const main = document.querySelector('.content') ?? document.body;
    let queued = false;
    new MutationObserver((records) => {
        if (queued) return;
        const relevant = records.some((r) => r.target instanceof HTMLElement && r.target.classList.contains('card'));
        if (!relevant) return;
        queued = true;
        queueMicrotask(() => {
            queued = false;
            numberCards();
        });
    }).observe(main, { subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });
}

// ---------------------------------------------------------------------------
// Initialization
// ---------------------------------------------------------------------------

document.addEventListener('DOMContentLoaded', () => {
    // Hash-based routing
    window.addEventListener('hashchange', handleHashChange);
    handleHashChange();

    // Nav clicks
    document.querySelectorAll('.nav-item').forEach((item) => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            const section = (item as HTMLElement).getAttribute('data-section');
            if (section) window.location.hash = `#${section}`;
        });
    });

    // Settings controls
    setupThemeButtons();
    setupSidebarThemeToggle();
    setupAccountSwitcher();
    setupThemeSync();
    setupDragAwareness();
    setupSettingsSync();
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') void flushPendingRuleWrites();
    });
    setupPreferences();
    setupAddTab();
    setupStarterTabs();
    setupTabSet();
    setupDataControls();
    setupFeedbackForm();

    // Page chrome that must render even with no Gmail account set up yet.
    numberCards();
    keepCardsNumbered();
    renderVersionTag();
    setupIntegrationHealth();
    renderIntegrationHealth().catch((e) => {
        // The row stays on its placeholder rather than the page failing.
        console.error('Options: could not read integration health', e);
    });
    applyStoredThemeEarly().catch((e) => {
        // Leaves the page on its default theme rather than unthemed and silent.
        console.error('Options: could not apply the stored theme', e);
    });

    // Load data
    renderRuleTemplates();
    // Renders its own failure into the tab list; cannot reject.
    void loadSettings();
    setupScriptGeneration();
});
