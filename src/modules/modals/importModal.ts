// SPDX-License-Identifier: AGPL-3.0-only
/**
 * importModal.ts
 *
 * Import Modal: Provides JSON file upload and paste interface for importing
 * tab configurations. Also contains exportSettings() for single-account export.
 */

import { getSettings, saveSettings, getGlobalTheme, setGlobalTheme, Settings } from '../../utils/storage';
import { applyTheme } from '../theme';
import {
    buildExportPayload,
    generateExportFilename,
    validateImportData,
    triggerDownload,
    sameAccount,
    MAX_IMPORT_BYTES,
} from '../../utils/importExport';
import { getUserEmail, setAppSettings } from '../state';
import { getRenderCallback } from './index';
import { makeDialog } from './dialogA11y';
import { renderContextInvalidatedNotice } from './contextNotice';
import { isContextInvalidatedError } from '../extensionContext';
import { showNotice } from '../notice';

export async function exportSettings(): Promise<void> {
    console.log('Gmail Tabs: Exporting settings...');
    if (!getUserEmail()) {
        console.error('Gmail Tabs: Export failed, no currentUserEmail');
        showNotice('Could not export: your Gmail address was not found yet. Try again in a moment.', 'error');
        return;
    }
    const settings = await getSettings(getUserEmail()!);
    const payload = buildExportPayload(getUserEmail()!, settings.tabs, settings.rules, await getGlobalTheme());
    const json = JSON.stringify(payload, null, 2);
    const filename = generateExportFilename(getUserEmail()!);

    try {
        const result = await triggerDownload(filename, json);
        if (result.success) {
            console.log('Gmail Tabs: Download initiated successfully', result.downloadId);
        } else {
            console.error('Gmail Tabs: Download failed', result.error);
            showNotice(`Could not download the backup${result.error ? `: ${result.error}` : ''}.`, 'error');
        }
    } catch (err) {
        console.error('Gmail Tabs: Unexpected error during export', err);
        showNotice('Could not export. Please try again.', 'error');
    }
}

export function showImportModal(): void {
    const modal = document.createElement('div');
    modal.className = 'gmail-tabs-modal';

    modal.innerHTML = `
        <div class="modal-content import-modal">
            <div class="modal-header">
                <h3>Import configuration</h3>
                <button class="close-btn" aria-label="Close">✕</button>
            </div>
            <div class="modal-body">
                <p style="margin-bottom: 8px; color: var(--modal-text);">Upload a JSON file or paste configuration below:</p>
                
                <div style="margin-bottom: 12px; display: flex; gap: 8px;">
                    <input type="file" id="import-file" accept=".json" style="display: none;">
                    <button id="import-file-btn" class="secondary-btn" style="width: 100%;">
                        📂 Select JSON File
                    </button>
                </div>

                <textarea id="import-json" class="import-textarea" placeholder='{"version": 1, "tabs": [...]}'></textarea>
                
                <div class="modal-actions">
                    <button class="secondary-btn close-btn-action">Cancel</button>
                    <button id="import-confirm-btn" class="primary-btn">Import</button>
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
        initialFocus: modal.querySelector<HTMLElement>('#import-file-btn'),
    });
    modal.querySelectorAll('.close-btn, .close-btn-action').forEach((btn) => {
        btn.addEventListener('click', close);
    });
    modal.addEventListener('click', (e) => {
        if (e.target === modal) close();
    });

    const fileInput = modal.querySelector('#import-file') as HTMLInputElement;
    const fileBtn = modal.querySelector('#import-file-btn') as HTMLButtonElement;
    const textArea = modal.querySelector('#import-json') as HTMLTextAreaElement;

    fileBtn.addEventListener('click', () => fileInput.click());

    fileInput.addEventListener('change', (e) => {
        const file = (e.target as HTMLInputElement).files?.[0];
        if (file && file.size > MAX_IMPORT_BYTES) {
            showNotice('That file is too large to be a backup.', 'error');
            fileInput.value = '';
            return;
        }
        if (file) {
            const reader = new FileReader();
            reader.onload = (e) => {
                if (e.target?.result) {
                    textArea.value = e.target.result as string;
                    fileBtn.textContent = `✅ Loaded: ${file.name}`;
                    setTimeout(() => (fileBtn.textContent = '📂 Select JSON File'), 3000);
                }
            };
            reader.readAsText(file);
        }
    });

    modal.querySelector('#import-confirm-btn')?.addEventListener('click', async () => {
        const jsonStr = textArea.value.trim();
        if (!jsonStr) {
            showNotice('Choose a backup file, or paste its text, first.', 'info');
            return;
        }

        try {
            const data = JSON.parse(jsonStr);
            validateImportData(data);

            if (data.email && getUserEmail() && !sameAccount(String(data.email), getUserEmail()!)) {
                showNotice(
                    `Not imported: this backup is for ${data.email}, and this Gmail is ${getUserEmail()}.`,
                    'error'
                );
                return;
            }

            if (getUserEmail() && confirm('This will replace your current tabs and rules. Are you sure?')) {
                const patch: Partial<Settings> = { tabs: data.tabs };
                if (Array.isArray(data.rules)) patch.rules = data.rules;
                await saveSettings(getUserEmail()!, patch);

                if (data.theme === 'light' || data.theme === 'dark' || data.theme === 'system') {
                    await setGlobalTheme(data.theme);
                    applyTheme(data.theme);
                }

                setAppSettings(await getSettings(getUserEmail()!));
                getRenderCallback()();
                close();
                showNotice('Backup imported', 'ok');
            }
        } catch (e: any) {
            // An orphaned tab says so, as every other control here does,
            // rather than alerting "Extension context invalidated" (1.10.0 audit).
            if (isContextInvalidatedError(e)) {
                renderContextInvalidatedNotice(modal.querySelector('.modal-content') ?? modal, close);
                return;
            }
            showNotice(`Not imported: ${e?.message ?? 'the backup could not be read'}`, 'error');
        }
    });
}
