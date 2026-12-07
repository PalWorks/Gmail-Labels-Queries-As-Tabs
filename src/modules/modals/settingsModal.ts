// SPDX-License-Identifier: AGPL-3.0-only
/**
 * settingsModal.ts
 *
 * Settings (Configure Tabs) Modal: The main settings overlay injected into Gmail.
 * Provides theme selection, tab add/remove/reorder, unread count toggle,
 * import/export controls, and uninstall access.
 */

import { getSettings, savePreferences, addTab, getGlobalTheme, setGlobalTheme } from '../../utils/storage';
import { MODAL_ID, setAppSettings, getUserEmail } from '../state';
import { applyTheme, ThemeMode } from '../theme';
import { renderManagedTabList, parseTabInput, isUrlLikeInput, deriveTitleFromUrl, tabInputError } from '../tabManager';
import { getRenderCallback } from './index';
import { exportSettings, showImportModal } from './importModal';
import { showUninstallModal } from './uninstallModal';
import { isExtensionContextAlive, isContextInvalidatedError, catchChromeError } from '../extensionContext';
import { renderContextInvalidatedNotice, reportSettingsWriteFailure } from './contextNotice';
import { makeDialog } from './dialogA11y';
import { showStarterModal } from './starterModal';
import { showTabSetModal } from './tabSetModal';
import { OPEN_OPTIONS_PAGE_ACTION } from '../messages';

/** The order the header's theme button steps through. */
export const THEME_CYCLE: readonly ThemeMode[] = ['system', 'light', 'dark'];

/** What each theme is called on the button. */
export const THEME_NAMES: Readonly<Record<ThemeMode, string>> = {
    system: 'Auto (matches Gmail)',
    light: 'Light',
    dark: 'Dark',
};

/** The theme after this one. */
export function nextTheme(current: ThemeMode): ThemeMode {
    const i = THEME_CYCLE.indexOf(current);
    return THEME_CYCLE[(i + 1) % THEME_CYCLE.length];
}

/* Material icon paths, 24px grid. */
const THEME_ICON_PATHS: Readonly<Record<ThemeMode, string>> = {
    system: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18V4a8 8 0 0 1 0 16z',
    light: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM2 13h2a1 1 0 0 0 0-2H2a1 1 0 0 0 0 2zm18 0h2a1 1 0 0 0 0-2h-2a1 1 0 0 0 0 2zM11 2v2a1 1 0 0 0 2 0V2a1 1 0 0 0-2 0zm0 18v2a1 1 0 0 0 2 0v-2a1 1 0 0 0-2 0zM5.99 4.58a1 1 0 0 0-1.41 1.41l1.06 1.06a1 1 0 0 0 1.41-1.41L5.99 4.58zm12.37 12.37a1 1 0 0 0-1.41 1.41l1.06 1.06a1 1 0 0 0 1.41-1.41l-1.06-1.06zm1.06-10.96a1 1 0 0 0-1.41-1.41l-1.06 1.06a1 1 0 0 0 1.41 1.41l1.06-1.06zM7.05 18.36a1 1 0 0 0-1.41-1.41l-1.06 1.06a1 1 0 0 0 1.41 1.41l1.06-1.06z',
    dark: 'M12 3a9 9 0 1 0 9 9c0-.46-.04-.92-.1-1.36a5.39 5.39 0 0 1-4.4 2.26 5.4 5.4 0 0 1-3.14-9.8c-.44-.06-.9-.1-1.36-.1z',
};
const WRENCH_PATH =
    'M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z';
/** A Material icon from one of the path constants above. Never user data. */
function settingsIcon(d: string): string {
    return `<svg xmlns="http://www.w3.org/2000/svg" height="20" viewBox="0 0 24 24" width="20" fill="currentColor" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;
}
const EXPORT_PATH = 'M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z';
const IMPORT_PATH = 'M5 20h14v-2H5v2zm0-10h4v6h6v-6h4l-7-7-7 7z';
const UNINSTALL_PATH = 'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z';

/** Contact route on the marketing site (PalWorks/Gmail-Labels-As-Tabs). */
export const SITE_CONTACT_URL = 'https://palworks.github.io/Gmail-Labels-As-Tabs/contact/';

export function toggleSettingsModal(): void {
    const modal = document.getElementById(MODAL_ID);
    if (modal) {
        if ((modal as any)._close) {
            (modal as any)._close();
        } else {
            modal.remove();
        }
    } else {
        createSettingsModal();
    }
}

/**
 * Open the extension's own options page.
 *
 * This asks the service worker to do it, and that indirection is the whole
 * point. Until v1.5.0 this code ran `window.open(chrome.runtime.getURL(...))`
 * straight from the content script, and Chrome blocked every attempt with
 * ERR_BLOCKED_BY_CLIENT: the navigation's initiator is `mail.google.com`, and
 * a web origin may only reach an extension resource listed in
 * `web_accessible_resources`. `options.html` is deliberately not listed, and
 * should not be, because listing it would let any script on the Gmail page
 * frame or probe the settings UI.
 *
 * The worker has no such restriction. `chrome.runtime.openOptionsPage()` also
 * focuses an options tab that is already open instead of piling up duplicates.
 *
 * `chrome.runtime.sendMessage` throws once the extension context is
 * invalidated, which happens on every reload in development and on an update
 * in the wild. Nothing useful can be done about that from a page that is
 * already orphaned.
 */
/** The account this Gmail page is signed in to, so the options page opens on it. */
function accountField(): { account?: string } {
    const account = getUserEmail();
    return account ? { account } : {};
}

function openOptionsPage(): void {
    if (!isExtensionContextAlive()) {
        showContextInvalidatedNotice();
        return;
    }
    try {
        // The context can die between the check above and the reply.
        catchChromeError(chrome.runtime.sendMessage({ action: OPEN_OPTIONS_PAGE_ACTION, ...accountField() }), (e) => {
            if (isContextInvalidatedError(e)) {
                showContextInvalidatedNotice();
                return;
            }
            console.error('Gmail Tabs: could not ask the extension to open the options page', e);
        });
    } catch (e: unknown) {
        if (isContextInvalidatedError(e)) {
            showContextInvalidatedNotice();
            return;
        }
        console.error('Gmail Tabs: could not ask the extension to open the options page', e);
    }
}

/**
 * Replace the modal's contents with the one thing that will actually help.
 *
 * An orphaned content script cannot re-establish itself, so every other
 * control in this modal is dead too. Saying so, once, beats twelve buttons
 * that each do nothing.
 */
function showContextInvalidatedNotice(close?: () => void): void {
    const modal = document.getElementById(MODAL_ID);
    if (!modal) return;
    const content = modal.querySelector('.modal-content');
    if (!content) return;
    renderContextInvalidatedNotice(content, () => (close ? close() : modal.remove()));
}

/**
 * Run a settings action and, if it fails only because this script has been
 * orphaned, say so instead of doing nothing at all.
 *
 * The check when the modal opens catches the common case, where the user
 * comes back to a Gmail tab left open overnight. This catches the other one:
 * the extension updating while the modal is already on screen, where every
 * control silently stops working and the modal still looks fine.
 *
 * Anything that is not a dead context is not dressed up as one, because
 * telling someone to reload when reloading will not help is worse than saying
 * nothing. It still has to be visible: the production build drops console
 * output, so a sync quota error that was only logged left the user pressing a
 * button that silently did nothing.
 */
function guardedAction(work: Promise<unknown>): void {
    void work.catch(reportActionFailure);
}

/** The rejection half of `guardedAction`, for callers that already have a handler slot. */
function reportActionFailure(e: unknown): void {
    if (isContextInvalidatedError(e)) {
        showContextInvalidatedNotice();
        return;
    }
    reportSettingsWriteFailure(e);
}

function createSettingsModal(): void {
    console.log('Gmail Tabs: Creating settings modal (v2)');
    const modal = document.createElement('div');
    modal.id = MODAL_ID;
    modal.className = 'gmail-tabs-modal';

    const themeIcons = THEME_CYCLE.map(
        (t) =>
            `<span class="theme-cycle-icon" data-theme-icon="${t}" hidden>${settingsIcon(THEME_ICON_PATHS[t])}</span>`
    ).join('');

    modal.innerHTML = `
        <div class="modal-content settings-modal-content">
            <div class="modal-header">
                <h3>Configure tabs</h3>
                <div class="modal-header-actions">
                    <button type="button" id="modal-theme-cycle" class="header-icon-btn has-tip" data-theme="system"
                        aria-label="Theme: Auto. Click to change." title="Theme: Auto. Click to change.">
                        ${themeIcons}
                    </button>
                    <button type="button" id="modal-open-options" class="header-icon-btn"
                        aria-label="Open the full settings page in a new tab"
                        title="Full settings: all accounts, rules, privacy and logs">
                        ${settingsIcon(WRENCH_PATH)}
                    </button>
                    <button type="button" class="close-btn" aria-label="Close settings">✕</button>
                </div>
            </div>
            <div class="modal-body">
                <div class="add-tab-section">
                    <div class="settings-add-row">
                        <input type="text" id="modal-new-label" aria-label="Label name or Gmail link" placeholder="Label name or Gmail link">
                        <button id="modal-add-btn" class="primary-btn" type="button" disabled>Add</button>
                    </div>
                    <div id="modal-error-msg" class="input-error-msg" style="display: none;"></div>
                    <div class="input-group" id="modal-title-group" style="display:none;">
                        <input type="text" id="modal-new-title" aria-label="Tab title" placeholder="Tab title">
                    </div>
                    <button id="modal-starter-btn" class="settings-starter-row" type="button">
                        <span>Add starter tabs</span>
                        <span class="settings-plus" aria-hidden="true"></span>
                    </button>
                    <button id="modal-tabset-btn" class="settings-link-btn" type="button">Paste a tab set</button>
                </div>
                <ul id="modal-labels-list"></ul>

                <div class="form-group checkbox-group settings-unread-row">
                    <input type="checkbox" id="modal-unread-toggle">
                    <label for="modal-unread-toggle">Show unread count</label>
                </div>

                <div class="settings-data-row">
                    <button id="export-btn" class="secondary-btn" type="button" title="Save your tabs and settings to a file">
                        ${settingsIcon(EXPORT_PATH)}<span>Export</span>
                    </button>
                    <button id="import-btn" class="secondary-btn" type="button" title="Load tabs and settings from a file">
                        ${settingsIcon(IMPORT_PATH)}<span>Import</span>
                    </button>
                    <button id="uninstall-btn" class="secondary-btn settings-danger-btn" type="button" title="Remove the extension">
                        ${settingsIcon(UNINSTALL_PATH)}<span>Uninstall</span>
                    </button>
                </div>
            </div>
            <div class="modal-footer settings-modal-footer">
                <span class="settings-account">
                    <span id="modal-account-email">Detecting...</span> &middot;
                    <a href="#" id="modal-manage-accounts">All accounts</a>
                </span>
                <button type="button" id="modal-help-btn" class="header-icon-btn" aria-label="Help and support" title="Help &amp; Support">
                    <svg xmlns="http://www.w3.org/2000/svg" height="20" viewBox="0 -960 960 960" width="20" fill="currentColor" aria-hidden="true" focusable="false"><path d="M478-240q21 0 35.5-14.5T528-290q0-21-14.5-35.5T478-340q-21 0-35.5 14.5T428-290q0 21 14.5 35.5T478-240Zm-36-154h74q0-33 7.5-52t42.5-52q26-26 41-49.5t15-56.5q0-56-41-86t-97-30q-57 0-92.5 30T342-618l66 26q5-18 22.5-39t53.5-21q32 0 48 17.5t16 38.5q0 20-13 37t-53 49q-27.5 23-40.5 46T442-394ZM480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z"/></svg>
                </button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    const onKeyDown = (e: KeyboardEvent) => {
        // Removed by a copy of the extension that stood down (an update): stop listening.
        if (!modal.isConnected) {
            document.removeEventListener('keydown', onKeyDown);
            return;
        }
        if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKeyDown);

    const close = () => {
        document.removeEventListener('keydown', onKeyDown);
        releaseDialog();
        modal.remove();
    };
    const releaseDialog = makeDialog(
        modal.querySelector('.modal-content') as HTMLElement,
        modal.querySelector('.modal-header h3'),
        { onEscape: close }
    );
    (modal as any)._close = close;

    // If this script is already orphaned, nothing else in the modal can work:
    // every control here ends in a `chrome.*` call. Say so once, rather than
    // letting the user discover it one dead button at a time. Placed after the
    // close wiring so the notice dismisses like any other modal.
    if (!isExtensionContextAlive()) {
        showContextInvalidatedNotice(close);
        return;
    }

    setTimeout(() => {
        const input = modal.querySelector('#modal-new-label') as HTMLInputElement;
        if (input) input.focus();
    }, 100);

    // Export/Import Listeners
    // Through the guard like every other control: a failed read used to be an
    // unhandled rejection with nothing on screen (1.10.0 audit).
    modal.querySelector('#export-btn')?.addEventListener('click', () => guardedAction(exportSettings()));
    modal.querySelector('#import-btn')?.addEventListener('click', () => {
        close();
        showImportModal();
    });

    // Uninstall Button
    modal.querySelector('#uninstall-btn')?.addEventListener('click', () => {
        close();
        showUninstallModal();
    });

    // Help Button
    //
    // The marketing site lives in PalWorks/Gmail-Labels-As-Tabs, not in this
    // repository. Until v1.5.0 this pointed at a second Pages site built from
    // a leftover `website/` folder here; that site is retired, so this link
    // would have started 404ing for every installed user. Since 2026-09-29
    // the site serves real pages, so this is `/contact/`; the old `#/contact`
    // form still works there, redirected, for versions already installed.
    modal.querySelector('#modal-help-btn')?.addEventListener('click', () => {
        window.open(SITE_CONTACT_URL, '_blank');
    });

    // Header shortcut to the full options dashboard. The footer already has a
    // "Manage all accounts" link to the same place, but it sits below the fold
    // of a tall modal and reads as an account control rather than a way out to
    // everything this modal does not show: rules, privacy and logs.
    modal.querySelector('#modal-open-options')?.addEventListener('click', () => openOptionsPage());

    // "Manage all accounts" opens the full options dashboard (multi-account).
    modal.querySelector('#modal-manage-accounts')?.addEventListener('click', (e) => {
        e.preventDefault();
        openOptionsPage();
    });

    // Set Account Email
    const emailSpan = modal.querySelector('#modal-account-email');
    if (emailSpan && getUserEmail()) {
        emailSpan.textContent = getUserEmail()!;
    }

    // Event Listeners
    modal.querySelector('.close-btn')?.addEventListener('click', () => close());
    modal.addEventListener('click', (e) => {
        if (e.target === modal) close();
    });

    // A tab set (1.12.1, ADR-050) opens in its own dialog, in place of this one.
    modal.querySelector('#modal-tabset-btn')?.addEventListener('click', () => {
        close();
        showTabSetModal();
    });

    // Starter tabs (1.12.0) open in their own dialog, in place of this one.
    modal.querySelector('#modal-starter-btn')?.addEventListener('click', () => {
        close();
        showStarterModal();
    });

    const addBtn = modal.querySelector('#modal-add-btn') as HTMLButtonElement;
    const input = modal.querySelector('#modal-new-label') as HTMLInputElement;
    const titleInput = modal.querySelector('#modal-new-title') as HTMLInputElement;
    const titleGroup = modal.querySelector('#modal-title-group') as HTMLElement;
    const list = modal.querySelector('#modal-labels-list') as HTMLUListElement;

    // Smart Input Detection
    input.addEventListener('input', () => {
        const value = input.value.trim();

        if (isUrlLikeInput(value)) {
            titleGroup.style.display = 'flex';
            if (!titleInput.value) {
                const derived = deriveTitleFromUrl(value);
                if (derived) titleInput.value = derived;
            }
        } else if (!titleInput.value) {
            titleGroup.style.display = 'none';
        }

        addBtn.disabled = value === '';
    });

    // Tab list refresh function (declared before use). Behavior (list render,
    // remove/reorder persistence, drag-and-drop) lives in the shared tabManager;
    // this wrapper supplies the modal's account, Gmail-bar re-render, and refresh.
    async function refreshList() {
        if (!getUserEmail()) return;
        const settings = await getSettings(getUserEmail()!);
        renderManagedTabList({
            listEl: list,
            tabs: settings.tabs,
            getAccountId: getUserEmail,
            renderTabBar: getRenderCallback(),
            reRender: async () => {
                await refreshList();
                setAppSettings(await getSettings(getUserEmail()!));
                getRenderCallback()();
            },
            // Remove and reorder run through the same guard as every other
            // control here, so an orphaned tab says so rather than leaving
            // the row on screen as if the button were broken.
            onError: reportActionFailure,
        });
    }

    const errorMsg = modal.querySelector('#modal-error-msg') as HTMLElement;

    input.addEventListener('input', () => {
        input.classList.remove('input-error');
        errorMsg.style.display = 'none';
    });

    addBtn.addEventListener('click', () => guardedAction(handleAddTab()));

    async function handleAddTab(): Promise<void> {
        const value = input.value.trim();
        const title = titleInput.value.trim();

        if (value && getUserEmail()) {
            const invalid = tabInputError(value);
            if (invalid) {
                input.classList.add('input-error');
                errorMsg.textContent = invalid;
                errorMsg.style.display = 'block';
                return;
            }
            const { type, value: finalValue } = parseTabInput(value);

            const settings = await getSettings(getUserEmail()!);
            const existingTab = settings.tabs.find((t) => t.value === finalValue);

            if (existingTab) {
                input.classList.add('input-error');
                errorMsg.textContent = `Already a tab: "${existingTab.title}".`;
                errorMsg.style.display = 'block';
                return;
            }

            if (type === 'hash') {
                if (!title) {
                    // Said beside the field, not in a pop-up (1.12.0).
                    errorMsg.textContent = 'Give this tab a title.';
                    errorMsg.style.display = 'block';
                    titleInput.focus();
                    return;
                }
                await addTab(getUserEmail()!, title, finalValue, 'hash');
            } else {
                await addTab(getUserEmail()!, title || finalValue, finalValue, 'label');
            }

            input.value = '';
            titleInput.value = '';
            titleGroup.style.display = 'none';
            input.classList.remove('input-error');
            errorMsg.style.display = 'none';

            await refreshList();
            setAppSettings(await getSettings(getUserEmail()!));
            getRenderCallback()();

            const originalText = addBtn.textContent;
            addBtn.textContent = 'Tab added';
            addBtn.classList.add('success');
            setTimeout(() => {
                addBtn.textContent = originalText;
                addBtn.classList.remove('success');
                addBtn.disabled = true;
            }, 1000);
        }
    }

    guardedAction(refreshList());

    // Theme: one button in the header that steps Auto, Light, Dark (owner,
    // 2026-12-07). Browser-wide, shared by all accounts in the window. A click
    // before the first read resolves wins: on slow storage the late read used
    // to mark the old theme again (1.10.0 audit).
    const themeBtn = modal.querySelector('#modal-theme-cycle') as HTMLButtonElement;
    const updateThemeUI = (activeTheme: ThemeMode) => {
        themeBtn.dataset.theme = activeTheme;
        const label = `Theme: ${THEME_NAMES[activeTheme]}. Click to change.`;
        themeBtn.setAttribute('aria-label', label);
        themeBtn.title = label;
        themeBtn.querySelectorAll<HTMLElement>('[data-theme-icon]').forEach((el) => {
            el.hidden = el.dataset.themeIcon !== activeTheme;
        });
    };
    updateThemeUI('system');

    let themeTouched = false;
    guardedAction(
        getGlobalTheme().then((theme) => {
            if (!themeTouched) updateThemeUI(theme);
        })
    );

    themeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        themeTouched = true;
        const before = (themeBtn.dataset.theme as ThemeMode) || 'system';
        const theme = nextTheme(before);
        updateThemeUI(theme);
        themeBtn.classList.remove('is-turning');
        void themeBtn.offsetWidth; // restart the turn
        themeBtn.classList.add('is-turning');
        guardedAction(
            setGlobalTheme(theme).then(
                () => applyTheme(theme),
                (e: unknown) => {
                    // Not saved: the button goes back to what is in force, so the
                    // next press steps on from the truth.
                    if (themeBtn.dataset.theme === theme) updateThemeUI(before);
                    throw e;
                }
            )
        );
    });

    // Unread Count Toggle
    const unreadToggle = modal.querySelector('#modal-unread-toggle') as HTMLInputElement;

    let unreadTouched = false;
    if (getUserEmail()) {
        guardedAction(
            getSettings(getUserEmail()!).then((settings) => {
                if (!unreadTouched) unreadToggle.checked = settings.showUnreadCount;
            })
        );
    }

    unreadToggle.addEventListener('change', () => {
        unreadTouched = true;
        if (!getUserEmail()) return;
        guardedAction(
            savePreferences(getUserEmail()!, { showUnreadCount: unreadToggle.checked }).then((next) => {
                setAppSettings(next);
                getRenderCallback()();
            })
        );
    });
}
