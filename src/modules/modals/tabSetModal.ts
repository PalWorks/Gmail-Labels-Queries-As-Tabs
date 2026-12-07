// SPDX-License-Identifier: AGPL-3.0-only
/**
 * tabSetModal.ts
 *
 * "Add a tab set" as a dialog over Gmail (1.12.1, ADR-050), opened from
 * Configure tabs. The form itself is tabSetForm.ts, shared with Settings.
 */

import { describeWriteFailure, mutateSettings } from '../../utils/storage';
import { getAppSettings, getUserEmail, setAppSettings } from '../state';
import { getRenderCallback } from './index';
import { makeDialog } from './dialogA11y';
import { createTabSetForm } from '../tabSetForm';
import { showNotice } from '../notice';
import { isContextInvalidatedError } from '../extensionContext';
import { reportSettingsWriteFailure } from './contextNotice';

export const TAB_SET_MODAL_ID = 'gmail-labels-tab-set';

export function isTabSetModalOpen(): boolean {
    return document.getElementById(TAB_SET_MODAL_ID) !== null;
}

export function showTabSetModal(): void {
    const email = getUserEmail();
    if (!email || !getAppSettings() || isTabSetModalOpen()) return;

    const modal = document.createElement('div');
    modal.id = TAB_SET_MODAL_ID;
    modal.className = 'gmail-tabs-modal';
    const content = document.createElement('div');
    content.className = 'modal-content glt-tabset-modal';

    const header = document.createElement('div');
    header.className = 'modal-header';
    const h3 = document.createElement('h3');
    h3.textContent = 'Add a tab set';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'close-btn';
    closeBtn.textContent = '✕';
    closeBtn.setAttribute('aria-label', 'Close');
    header.append(h3, closeBtn);

    const body = document.createElement('div');
    body.className = 'modal-body';
    const sub = document.createElement('p');
    sub.className = 'glt-tabset-sub';
    sub.textContent = 'Paste a tab set, such as one an AI assistant wrote for you.';
    body.appendChild(sub);

    let closed = false;
    const close = (): void => {
        if (closed) return;
        closed = true;
        releaseDialog();
        modal.remove();
    };

    const form = createTabSetForm({
        currentTabs: () => getAppSettings()?.tabs ?? [],
        onCancel: close,
        onAdd: async (tabs) => {
            let saved;
            try {
                saved = await mutateSettings(email, { kind: 'addTabs', tabs, rules: [] });
            } catch (e) {
                // A dead context needs the reload notice, not a line in the form.
                if (isContextInvalidatedError(e)) {
                    close();
                    reportSettingsWriteFailure(e);
                    return;
                }
                throw new Error(describeWriteFailure(e));
            }
            close();
            setAppSettings(saved);
            getRenderCallback()();
            // Counted from what was stored: another Gmail tab may have added some first.
            const added = saved.tabs.filter((t) => tabs.some((x) => x.id === t.id)).length;
            if (added === 0) showNotice('Already on your bar.', 'info');
            else showNotice(added === 1 ? 'Added 1 tab' : `Added ${added} tabs`, 'ok');
        },
    });
    body.appendChild(form.element);
    content.append(header, body);
    modal.appendChild(content);
    document.body.appendChild(modal);

    const releaseDialog = makeDialog(content, h3, { onEscape: close });
    closeBtn.addEventListener('click', close);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) close();
    });
    form.input.focus();
}
