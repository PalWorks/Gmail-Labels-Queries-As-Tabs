// SPDX-License-Identifier: AGPL-3.0-only
/**
 * starterModal.ts
 *
 * The starter tabs chooser as a dialog over Gmail (1.12.0). Opened after the
 * first-run tour is finished, and from "Manage tabs". Over Gmail it can offer
 * the user's own labels, read from Gmail's sidebar with the unread counts Gmail
 * shows there.
 */

import { Tab } from '../../utils/storage';
import { LABEL_LINK_SELECTOR } from '../../utils/selectors';
import { decodeGmailHashSegment } from '../../utils/gmailHash';
import { getAppSettings, getUserEmail, setAppSettings } from '../state';
import { readSidebarCount } from '../unread';
import { getRenderCallback } from './index';
import { makeDialog } from './dialogA11y';
import { SidebarLabel, addStarterTabs, isOnBar, sortLabels } from '../starterTabs';
import { createStarterPicker } from '../starterPicker';
import { recordSuccess } from '../ratingNudge';
import { showNotice } from '../notice';

export const STARTER_MODAL_ID = 'gmail-labels-starter-tabs';

/** Gmail's own views, which appear in the sidebar too but are not labels. */
const SYSTEM = new Set(['inbox', 'starred', 'snoozed', 'important', 'sent', 'drafts', 'spam', 'trash', 'chats']);

/** The user's labels in Gmail's sidebar that are not on the bar yet, busiest first. */
export function readSidebarLabels(tabs: readonly Tab[]): SidebarLabel[] {
    const found = new Map<string, SidebarLabel>();
    for (const link of Array.from(document.querySelectorAll(LABEL_LINK_SELECTOR))) {
        const href = link.getAttribute('href') ?? '';
        const raw = href.split('#label/')[1];
        if (!raw) continue;
        // The view only: a link can carry a page or a conversation after the name.
        const name = decodeGmailHashSegment(raw.split('/')[0] ?? '').trim();
        if (!name || SYSTEM.has(name.toLowerCase()) || name.toUpperCase().startsWith('CATEGORY_')) continue;
        if (isOnBar(tabs, name) || found.has(name.toLowerCase())) continue;
        const count = Number((readSidebarCount(link) || '0').replace(/[^\d]/g, '')) || 0;
        found.set(name.toLowerCase(), { name, count });
    }
    return sortLabels(Array.from(found.values()));
}

export function isStarterModalOpen(): boolean {
    return document.getElementById(STARTER_MODAL_ID) !== null;
}

export function showStarterModal(): void {
    const email = getUserEmail();
    const settings = getAppSettings();
    if (!email || !settings || isStarterModalOpen()) return;

    const modal = document.createElement('div');
    modal.id = STARTER_MODAL_ID;
    modal.className = 'gmail-tabs-modal';
    const content = document.createElement('div');
    content.className = 'modal-content glt-starter-modal';

    const header = document.createElement('div');
    header.className = 'modal-header';
    const titleWrap = document.createElement('div');
    const h3 = document.createElement('h3');
    h3.textContent = 'Start with a few tabs';
    const sub = document.createElement('p');
    sub.className = 'glt-starter-sub';
    sub.textContent = 'Pick what goes on your bar. Change it any time.';
    titleWrap.append(h3, sub);
    const closeBtn = document.createElement('button');
    closeBtn.className = 'close-btn';
    closeBtn.textContent = '✕';
    closeBtn.setAttribute('aria-label', 'Close');
    header.append(titleWrap, closeBtn);

    const body = document.createElement('div');
    body.className = 'modal-body';

    // Escape reaches both the page listener and the dialog's own: close once.
    let closed = false;
    const close = (): void => {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKeyDown);
        releaseDialog();
        modal.remove();
    };
    const onKeyDown = (e: KeyboardEvent): void => {
        if (!modal.isConnected) {
            document.removeEventListener('keydown', onKeyDown);
            return;
        }
        if (e.key === 'Escape') close();
    };

    const picker = createStarterPicker({
        labels: readSidebarLabels(settings.tabs),
        email,
        currentTabs: () => getAppSettings()?.tabs ?? [],
        onSkip: close,
        onAdd: async (choice) => {
            // A failed write rejects here, and the picker shows it with the choice kept.
            const { added, settings: saved } = await addStarterTabs(email, choice, getAppSettings()?.tabs ?? []);
            close();
            // The write returns what it stored, so the bar redraws without a second read
            // that could fail after the tabs were already added.
            setAppSettings(saved);
            getRenderCallback()();
            if (added > 0) {
                showNotice(added === 1 ? 'Added 1 tab' : `Added ${added} tabs`, 'ok');
                void recordSuccess();
            } else {
                // Another Gmail tab added the same ones a moment before.
                showNotice('Already on your bar.', 'info');
            }
        },
    });
    body.appendChild(picker.element);
    content.append(header, body);
    modal.appendChild(content);
    document.body.appendChild(modal);

    document.addEventListener('keydown', onKeyDown);
    const releaseDialog = makeDialog(content, h3, { onEscape: close });
    closeBtn.addEventListener('click', close);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) close();
    });
}
