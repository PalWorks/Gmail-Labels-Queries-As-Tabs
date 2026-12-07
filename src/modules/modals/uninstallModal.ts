// SPDX-License-Identifier: AGPL-3.0-only
/**
 * uninstallModal.ts
 *
 * Uninstall Modal: Confirmation dialog that offers to export all account
 * settings before uninstalling the extension.
 */

import { getSettings, getAllAccounts, getGlobalTheme } from '../../utils/storage';
import { buildExportPayload, generateExportFilename, triggerDownload } from '../../utils/importExport';
import { getUserEmail } from '../state';
import { isExtensionContextAlive, isContextInvalidatedError, catchChromeError } from '../extensionContext';
import { renderContextInvalidatedNotice } from './contextNotice';
import { makeDialog } from './dialogA11y';
import { showNotice } from '../notice';

export function showUninstallModal(): void {
    const modal = document.createElement('div');
    modal.className = 'gmail-tabs-modal';

    modal.innerHTML = `
        <div class="modal-content delete-tab-modal">
            <div class="modal-body" style="text-align: center; padding: 32px;">
                <div class="delete-icon-wrapper">
                    <svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/></svg>
                </div>
                <h3 style="margin: 16px 0 8px 0; font-size: 20px; font-weight: 500;">Uninstall the extension?</h3>
                <p style="color: var(--gmail-tab-text); margin-bottom: 24px; font-size: 14px; line-height: 1.5;">
                    Do you want to export your tab details, so that you can import them again when you reinstall?
                </p>
                <div class="modal-actions" style="justify-content: center; gap: 12px; margin-top: 0;">
                    <button id="uninstall-no-btn" class="secondary-btn">No</button>
                    <button id="uninstall-yes-btn" class="primary-btn">Yes</button>
                </div>
                <div style="margin-top: 12px;">
                    <button type="button" class="uninstall-cancel close-btn-action">Cancel</button>
                </div>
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
    const releaseDialog = makeDialog(modal.querySelector('.modal-content') as HTMLElement, modal.querySelector('h3'), {
        onEscape: close,
        initialFocus: modal.querySelector<HTMLElement>('#uninstall-no-btn'),
    });
    modal.querySelectorAll('.close-btn-action').forEach((btn) => {
        btn.addEventListener('click', close);
    });
    modal.addEventListener('click', (e) => {
        if (e.target === modal) close();
    });

    /**
     * Ask the worker to uninstall, and say so if the request cannot leave.
     *
     * Until v1.5.0 this was a bare `sendMessage` whose promise nobody held.
     * In an orphaned tab the click removed the dialog and nothing else
     * happened, which reads exactly like an uninstall that worked. The modal
     * now stays put unless the request actually went out.
     */
    const requestUninstall = (): void => {
        console.log('Gmail Tabs: Requesting uninstall...');

        if (!isExtensionContextAlive()) {
            showDeadContextNotice();
            return;
        }

        const report = (e: unknown): void => {
            if (isContextInvalidatedError(e)) {
                showDeadContextNotice();
                return;
            }
            console.error('Gmail Tabs: the uninstall request failed', e);
        };

        try {
            catchChromeError(chrome.runtime.sendMessage({ action: 'UNINSTALL_SELF' }), report);
        } catch (e) {
            report(e);
            return;
        }
        close();
    };

    function showDeadContextNotice(): void {
        const content = modal.querySelector('.modal-content');
        if (content) renderContextInvalidatedNotice(content, close);
    }

    // The backup is the reason to press Yes, so an uninstall without one is
    // not what was asked for. If any account's file did not download, stop
    // and say so: the user can retry, or choose No knowing what it means.
    const yesBtn = modal.querySelector<HTMLButtonElement>('#uninstall-yes-btn');
    const noBtn = modal.querySelector<HTMLButtonElement>('#uninstall-no-btn');
    yesBtn?.addEventListener('click', () => {
        // A double click downloaded every backup twice and asked Chrome to
        // uninstall twice (1.10.0 audit). The buttons wait for the first.
        if (yesBtn.disabled) return;
        yesBtn.disabled = true;
        if (noBtn) noBtn.disabled = true;
        void (async () => {
            let failure: string | null = null;
            try {
                failure = await exportAllAccounts();
            } catch (e) {
                console.error('Export failed', e);
                failure = e instanceof Error ? e.message : String(e);
            }
            if (failure !== null) {
                yesBtn.disabled = false;
                if (noBtn) noBtn.disabled = false;
                showNotice(
                    'The backup could not be downloaded, so nothing was uninstalled. ' +
                        (failure ? `(${failure}) ` : '') +
                        'Try again, or choose No to uninstall without a backup.',
                    'error'
                );
                return;
            }
            requestUninstall();
        })();
    });

    modal.querySelector('#uninstall-no-btn')?.addEventListener('click', () => {
        requestUninstall();
    });
}

/**
 * Download a backup file for every account.
 *
 * Each file carries tabs, rules and the browser-wide theme, the same payload
 * the options page exports, so importing it after a reinstall restores
 * everything and not just the tabs. Resolves to null when every download
 * started, or to the reason one did not.
 */
async function exportAllAccounts(): Promise<string | null> {
    console.log('Gmail Tabs: Exporting all accounts...');
    try {
        const accounts = await getAllAccounts();
        console.log('Gmail Tabs: Found accounts:', accounts);

        if (accounts.length === 0 && getUserEmail()) {
            accounts.push(getUserEmail()!);
        }

        const theme = await getGlobalTheme();
        for (const email of accounts) {
            const settings = await getSettings(email);
            const payload = buildExportPayload(email, settings.tabs, settings.rules, theme);
            const json = JSON.stringify(payload, null, 2);
            const filename = generateExportFilename(email);
            const result = await triggerDownload(filename, json);
            if (!result.success) return result.error || 'the download did not start';
        }
        return null;
    } catch (e) {
        console.error('Gmail Tabs: Error exporting all accounts', e);
        throw e;
    }
}
