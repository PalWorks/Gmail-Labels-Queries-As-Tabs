// SPDX-License-Identifier: AGPL-3.0-only
/**
 * tabs.ts
 *
 * Tab rendering, navigation, dropdown menus, and active tab highlighting.
 * This is the visual layer for the tab bar.
 */

import { Tab, savePreferences } from '../utils/storage';
import { tabBarLayoutOf, type TabBarLayout } from '../utils/tabBarLayout';
import { isValidTabColor, tabColorClass } from '../utils/colors';
import { TABS_BAR_ID, getAppSettings, setAppSettings, getUserEmail } from './state';
import { createSenderIconsChip, senderIconsChipDue } from './senderIconsChip';
import { labelForTab } from './dropToTab';
import { isLabelMissing } from './missingLabels';
import { showNotice } from './notice';
import { updateUnreadCount } from './unread';
import { createRatingNudge, ratingNudgeDue, recordTabClick } from './ratingNudge';
import { isOnboardingOpen } from './onboarding/onboardingModal';
import {
    isMoveMode,
    setMoveMode,
    handleDragStart,
    handleDragOver,
    handleDragEnter,
    handleDragLeave,
    createHandleDrop,
    handleDragEnd,
} from './dragdrop';
import { decodeGmailHashSegment, hashTabTarget } from '../utils/gmailHash';
import { ariaShortcut, shortcutLabel } from './shortcuts';
import { REFRESH_BUTTON_SELECTORS, TOOLBAR_SELECTORS } from '../utils/selectors';
import { STRIP_CLASS, disposeTabStrip, mountTabStrip, resetTabStrip, revealActiveTab } from './tabStrip';

// ---------------------------------------------------------------------------
// Module State
// ---------------------------------------------------------------------------

let activeDropdown: HTMLElement | null = null;
/** The tab whose menu is open, so the menu can follow it along the one-line row. */
let activeDropdownTabId: string | null = null;

// Callbacks injected by content.ts to avoid circular deps
let _showPinModal: () => void;
let _showEditModal: (tab: Tab) => void;
let _showDeleteModal: (tab: Tab) => void;
let _toggleSettingsModal: () => void;

export function setModalCallbacks(callbacks: {
    showPinModal: () => void;
    showEditModal: (tab: Tab) => void;
    showDeleteModal: (tab: Tab) => void;
    toggleSettingsModal: () => void;
}): void {
    _showPinModal = callbacks.showPinModal;
    _showEditModal = callbacks.showEditModal;
    _showDeleteModal = callbacks.showDeleteModal;
    _toggleSettingsModal = callbacks.toggleSettingsModal;
}

// ---------------------------------------------------------------------------
// Tab Bar Creation
// ---------------------------------------------------------------------------

/**
 * Create the container element for the tab bar.
 */
export function createTabsBar(): HTMLElement {
    const bar = document.createElement('div');
    bar.id = TABS_BAR_ID;
    bar.className = 'gmail-tabs-bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Gmail tabs');
    return bar;
}

// ---------------------------------------------------------------------------
// Accessibility helpers
// ---------------------------------------------------------------------------

/** Add button-like keyboard activation (Enter / Space) to a non-button element. */
function activateOnKey(el: HTMLElement, handler: (e: KeyboardEvent) => void): void {
    el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
            e.preventDefault();
            handler(e);
        }
    });
}

/** The address a tab opens. */
function tabTarget(tab: Tab): string {
    if (tab.type === 'label') return `#label/${encodeURIComponent(tab.value).replace(/%20/g, '+')}`;
    // A tab saved from Gmail's advanced search form opens as the search it
    // stands for, not as the form (see advancedSearchToSearchHash).
    return hashTabTarget(tab.value);
}

/** True when two addresses name the same view, however Gmail escaped them. */
export function sameView(a: string, b: string): boolean {
    const norm = (h: string): string => decodeGmailHashSegment(h.replace(/^#/, '')).toLowerCase();
    return norm(a) === norm(b);
}

/**
 * Reload the list Gmail is showing by pressing its own Refresh button, as a
 * click on the current label in Gmail's sidebar does (1.12.1). A tab only
 * changes the address, and setting it to the address already showing does
 * nothing, so clicking the tab you were on did nothing either: a user waiting
 * for new mail had to reload the page. False when there is no button to press.
 */
export function refreshGmailList(): boolean {
    const toolbars = TOOLBAR_SELECTORS.flatMap((sel) => Array.from(document.querySelectorAll(sel))).filter(
        (el) => el.getBoundingClientRect().height > 0
    );
    for (const selector of REFRESH_BUTTON_SELECTORS) {
        const found = toolbars
            .flatMap((bar) => Array.from(bar.querySelectorAll<HTMLElement>(selector)))
            .filter((el) => el.getBoundingClientRect().height > 0);
        if (found.length !== 1) continue;
        const r = found[0].getBoundingClientRect();
        const init: MouseEventInit = {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: r.left + r.width / 2,
            clientY: r.top + r.height / 2,
        };
        for (const type of ['mousedown', 'mouseup', 'click']) found[0].dispatchEvent(new MouseEvent(type, init));
        return true;
    }
    return false;
}

/** Navigate to a tab's target view (shared by mouse click and keyboard). */
function navigateToTab(tab: Tab): void {
    recordTabClick();
    if (tab.type !== 'label' && tab.type !== 'hash') return;
    const target = tabTarget(tab);
    if (sameView(window.location.hash, target)) {
        // Already showing it: reload the list instead, and never end in silence.
        if (!refreshGmailList()) showNotice(`Already showing ${tab.title}.`, 'info');
    } else {
        window.location.hash = target;
    }
    updateActiveTab();
}

/**
 * Open the tab at this 0-based position on the bar, for the keyboard
 * shortcuts. False when there is no tab there, so the key is left alone.
 */
export function openTabAt(index: number): boolean {
    const tab = getAppSettings()?.tabs[index];
    if (!tab) return false;
    navigateToTab(tab);
    return true;
}

/** Move keyboard focus to the previous/next tab name for arrow-key navigation. */
function focusAdjacentTabName(current: HTMLElement, dir: 1 | -1): void {
    const bar = document.getElementById(TABS_BAR_ID);
    if (!bar) return;
    const names = Array.from(bar.querySelectorAll<HTMLElement>('.tab-name'));
    const idx = names.indexOf(current);
    if (idx === -1) return;
    const next = names[idx + dir];
    if (next) next.focus();
}

// ---------------------------------------------------------------------------
// Tab Rendering
// ---------------------------------------------------------------------------

function handleMoveModeKeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
        setMoveMode(false);
        renderTabs();
        document.removeEventListener('keydown', handleMoveModeKeydown);
    }
}

/**
 * Take this module's document listeners off, for a copy that stands down. Left
 * on, an Escape pressed later in move mode made the orphaned copy re-render
 * the live copy's bar with stale settings (1.10.0 audit).
 */
export function disposeTabs(): void {
    document.removeEventListener('keydown', handleMoveModeKeydown);
    document.removeEventListener('click', closeDropdownOutside);
    resetTabStrip();
    setMoveMode(false);
}

/** On the bar while tab colours show as outlines instead of dots (1.12.1). */
export const COLOR_OUTLINE_CLASS = 'glt-color-outline';

/** On the bar for each layout (1.12.3, ADR-055); with neither, as in "Move tab" mode, the bar is the plain one of 1.12.2. */
export const LAYOUT_CLASSES: Record<TabBarLayout, string> = {
    wrap: 'glt-layout-wrap',
    scroll: 'glt-layout-scroll',
};

/** Holds the sender icons chip or the rating ask, after the gear. */
const EXTRAS_CLASS = 'glt-bar-extras';

const CHEVRONS = {
    prev: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>',
    next: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/></svg>',
} as const;
const SCROLL_DOT = '<span class="glt-scroll-dot" aria-hidden="true"></span>';

/** One of the one-line layout's arrows; tabStrip.ts gives it its name and keeps its state. */
function scrollButton(which: 'prev' | 'next'): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'glt-scroll-btn';
    button.innerHTML = CHEVRONS[which] + SCROLL_DOT;
    return button;
}

/**
 * Render all tabs into the tab bar based on current settings.
 *
 * The tabs go in one container, `.glt-tab-strip`, in every layout. Wrapping
 * makes it a wrapping area of its own beside + and the gear, so they stay at
 * the right end of the first row; the one-line layout makes it a row that
 * scrolls, with arrows, managed by tabStrip.ts. "Move tab" mode draws it as if
 * it were not there (`display: contents`), the plain bar of 1.12.2 and
 * earlier: reordering needs every tab on screen and nothing else moving.
 */
export function renderTabs(): void {
    const bar = document.getElementById(TABS_BAR_ID);
    if (!bar || !getAppSettings()) return;
    // An open tab menu belongs to a button this redraw replaces: Escape would
    // send focus to a button that is gone, and the tab may be gone too.
    const refocusTabId = closeDropdownForRedraw();
    const chosen = tabBarLayoutOf(getAppSettings()!.tabBarLayout);
    const layout: TabBarLayout | null = isMoveMode ? null : chosen;
    // Where the one-line row was scrolled to is kept while one line is the
    // chosen layout, across "Move tab" mode too, and forgotten otherwise.
    if (chosen === 'scroll') disposeTabStrip();
    else resetTabStrip();
    bar.innerHTML = '';
    // How tab colours show (1.12.1): an outline, which takes no width, unless
    // the user chose the dot before the name that 1.12.0 and earlier drew.
    bar.classList.toggle(COLOR_OUTLINE_CLASS, getAppSettings()!.tabColorStyle !== 'dot');

    const handleDrop = createHandleDrop(renderTabs);

    bar.classList.toggle(LAYOUT_CLASSES.wrap, layout === 'wrap');
    bar.classList.toggle(LAYOUT_CLASSES.scroll, layout === 'scroll');
    const strip = document.createElement('div');
    strip.className = STRIP_CLASS;
    bar.appendChild(strip);

    if (isMoveMode) {
        bar.classList.add('move-mode');
        document.addEventListener('keydown', handleMoveModeKeydown);
    } else {
        bar.classList.remove('move-mode');
        document.removeEventListener('keydown', handleMoveModeKeydown);
    }

    getAppSettings()!.tabs.forEach((tab, index) => {
        const tabEl = document.createElement('div');
        tabEl.className = 'gmail-tab';
        if (isValidTabColor(tab.color)) tabEl.classList.add(tabColorClass(tab.color));
        tabEl.setAttribute('draggable', isMoveMode ? 'true' : 'false');
        tabEl.dataset.index = index.toString();
        tabEl.dataset.tabId = tab.id;
        tabEl.dataset.value = tab.value;
        tabEl.dataset.type = tab.type;

        // Drag Handle
        const dragHandle = document.createElement('div');
        dragHandle.className = 'tab-drag-handle';
        dragHandle.title = 'Drag to reorder';
        dragHandle.innerHTML =
            '<svg viewBox="0 0 24 24"><path d="M11 18c0 1.1-.9 2-2 2s-2-.9-2-2 .9-2 2-2 2 .9 2 2zm-2-8c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0-6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm6 4c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/></svg>';
        tabEl.appendChild(dragHandle);

        const nameSpan = document.createElement('span');
        nameSpan.className = 'tab-name';
        nameSpan.textContent = tab.title;
        // The whole name, for when a long one is cut short with an ellipsis,
        // and its keyboard shortcut when it has one.
        const shortcutsOn = getAppSettings()!.keyboardShortcuts !== false;
        const label = shortcutsOn ? shortcutLabel(index) : null;
        const aria = shortcutsOn ? ariaShortcut(index) : null;
        nameSpan.title = label ? `${tab.title}, ${label}` : tab.title;
        if (aria) nameSpan.setAttribute('aria-keyshortcuts', aria);
        // A label a drop found missing in Gmail (missingLabels.ts): a warning
        // dot, and the tooltip says what to do.
        const tabLabel = labelForTab(tabEl);
        let missingNote: string | null = null;
        if (tabLabel && isLabelMissing(tabLabel)) {
            tabEl.classList.add('is-missing');
            const warning = `Gmail has no label called ${tabLabel}. Edit this tab.`;
            nameSpan.title = label ? `${warning} ${label}` : warning;
            // Said to screen readers too, not only by the dot.
            missingNote = warning;
            const dot = document.createElement('span');
            dot.className = 'tab-missing-dot';
            dot.setAttribute('aria-hidden', 'true');
            tabEl.appendChild(dot);
        }
        // Make the tab name the keyboard-focusable activation target.
        nameSpan.setAttribute('role', 'button');
        nameSpan.setAttribute('tabindex', '0');
        nameSpan.setAttribute('aria-label', missingNote ? `${tab.title}. ${missingNote}` : tab.title);
        nameSpan.addEventListener('keydown', (e) => {
            if (isMoveMode) return;
            if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
                e.preventDefault();
                navigateToTab(tab);
            } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                focusAdjacentTabName(nameSpan, 1);
            } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                focusAdjacentTabName(nameSpan, -1);
            }
        });
        tabEl.appendChild(nameSpan);

        // Unread Count
        if (getAppSettings() && getAppSettings()!.showUnreadCount) {
            const countSpan = document.createElement('span');
            countSpan.className = 'unread-count';
            countSpan.textContent = '';
            tabEl.appendChild(countSpan);

            // Non-critical: a badge that cannot be filled stays empty. Logged
            // rather than dropped, so a persistent failure is findable.
            updateUnreadCount(tab, tabEl).catch((e) => {
                console.warn('Gmail Tabs: could not update the unread count for', tab.value, e);
            });
        }

        // Menu Button (Chevron)
        const menuBtn = document.createElement('div');
        menuBtn.className = 'gmail-tab-menu-btn';
        menuBtn.innerHTML =
            '<svg viewBox="0 0 24 24"><path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/></svg>';
        menuBtn.title = 'Tab options';
        menuBtn.setAttribute('role', 'button');
        menuBtn.setAttribute('tabindex', '0');
        menuBtn.setAttribute('aria-haspopup', 'menu');
        menuBtn.setAttribute('aria-expanded', 'false');
        menuBtn.setAttribute('aria-label', `Options for ${tab.title}`);
        menuBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleDropdown(tab, menuBtn);
        });
        activateOnKey(menuBtn, () => toggleDropdown(tab, menuBtn));
        tabEl.appendChild(menuBtn);

        tabEl.addEventListener('click', (e) => {
            if (
                (e.target as HTMLElement).closest('.gmail-tab-menu-btn') ||
                (e.target as HTMLElement).closest('.tab-drag-handle') ||
                isMoveMode
            ) {
                return;
            }

            navigateToTab(tab);
        });

        // Drag Events
        tabEl.addEventListener('dragstart', handleDragStart);
        tabEl.addEventListener('dragenter', handleDragEnter);
        tabEl.addEventListener('dragover', handleDragOver);
        tabEl.addEventListener('dragleave', handleDragLeave);
        tabEl.addEventListener('drop', handleDrop);
        tabEl.addEventListener('dragend', handleDragEnd);

        strip.appendChild(tabEl);
    });

    // The one-line layout's arrows, between the tabs and +.
    let arrows: { prev: HTMLButtonElement; next: HTMLButtonElement } | null = null;
    if (layout === 'scroll') {
        const nav = document.createElement('div');
        nav.className = 'glt-scroll-nav';
        nav.setAttribute('role', 'group');
        nav.setAttribute('aria-label', 'Scroll tabs');
        arrows = { prev: scrollButton('prev'), next: scrollButton('next') };
        nav.append(arrows.prev, arrows.next);
        bar.appendChild(nav);
    }

    // "Save View" Button
    const saveViewBtn = document.createElement('div');
    saveViewBtn.className = 'gmail-tab-btn save-view-btn';
    saveViewBtn.innerHTML =
        '<svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm5 11h-4v4h-2v-4H7v-2h4V7h2v4h4v2z"/></svg>';
    saveViewBtn.title = 'Save current view as tab';
    saveViewBtn.setAttribute('role', 'button');
    saveViewBtn.setAttribute('tabindex', '0');
    saveViewBtn.setAttribute('aria-label', 'Save current view as tab');
    saveViewBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        _showPinModal();
    });
    activateOnKey(saveViewBtn, () => _showPinModal());
    bar.appendChild(saveViewBtn);

    // "Manage Tabs" Button
    const manageBtn = document.createElement('div');
    manageBtn.className = 'gmail-tab-btn manage-btn';
    manageBtn.innerHTML =
        '<svg viewBox="0 0 24 24"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>';
    manageBtn.title = 'Manage tabs';
    manageBtn.setAttribute('role', 'button');
    manageBtn.setAttribute('tabindex', '0');
    manageBtn.setAttribute('aria-label', 'Manage tabs and settings');
    manageBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        _toggleSettingsModal();
    });
    activateOnKey(manageBtn, () => _toggleSettingsModal());
    bar.appendChild(manageBtn);

    // One ask at a time at the end of the bar, never over the tour or while
    // moving tabs: the sender icons chip on the first visits (1.12.0), then
    // the rating ask when it is due.
    const extras = document.createElement('div');
    extras.className = EXTRAS_CLASS;
    if (!isMoveMode && !isOnboardingOpen()) {
        if (senderIconsChipDue(getAppSettings())) {
            extras.appendChild(
                createSenderIconsChip({
                    save: async (prefs) => {
                        const account = getUserEmail();
                        if (!account) throw new Error('No Gmail account found on this page.');
                        setAppSettings(await savePreferences(account, prefs));
                    },
                    notify: (message, ok) => showNotice(message, ok ? 'ok' : 'info'),
                })
            );
        } else if (ratingNudgeDue()) {
            extras.appendChild(createRatingNudge());
        }
    }
    if (extras.childElementCount > 0) bar.appendChild(extras);

    // Done Button (Move Mode only)
    if (isMoveMode) {
        const doneBtn = document.createElement('button');
        doneBtn.className = 'done-btn';
        doneBtn.innerText = 'Done';
        doneBtn.addEventListener('click', () => {
            setMoveMode(false);
            renderTabs();
            document.removeEventListener('keydown', handleMoveModeKeydown);
        });
        bar.appendChild(doneBtn);
    }

    // The open tab is marked first, so the one-line row can bring it into view.
    updateActiveTab();
    // An open tab menu is placed under its tab when it opens: it follows the
    // tab as the row scrolls or its tabs move, and closes once the tab is out of view.
    if (arrows) {
        mountTabStrip({ bar, strip, prev: arrows.prev, next: arrows.next, onUpdate: () => followDropdown(strip) });
    }
    if (refocusTabId !== null) {
        // "Move tab" hides the menu buttons; Done is what the keyboard needs then.
        const done = isMoveMode ? bar.querySelector<HTMLElement>('.done-btn') : null;
        if (done) done.focus({ preventScroll: true });
        else focusTabMenuButton(bar, refocusTabId);
    }
}

// ---------------------------------------------------------------------------
// Dropdown Logic
// ---------------------------------------------------------------------------

/** Move roving focus within an open dropdown menu. */
function moveMenuFocus(items: HTMLElement[], dir: 1 | -1): void {
    const active = document.activeElement as HTMLElement;
    const idx = items.indexOf(active);
    const nextIdx = idx === -1 ? 0 : idx + dir;
    if (items[nextIdx]) items[nextIdx].focus();
}

function toggleDropdown(tab: Tab, triggerBtn: HTMLElement): void {
    if (activeDropdown) {
        activeDropdown.remove();
        activeDropdown = null;
        activeDropdownTabId = null;
        if (triggerBtn.classList.contains('active')) {
            triggerBtn.classList.remove('active');
            triggerBtn.setAttribute('aria-expanded', 'false');
            return;
        }
        document.querySelectorAll('.gmail-tab-menu-btn').forEach((b) => {
            b.classList.remove('active');
            b.setAttribute('aria-expanded', 'false');
        });
    }

    triggerBtn.classList.add('active');
    triggerBtn.setAttribute('aria-expanded', 'true');

    const rect = triggerBtn.getBoundingClientRect();
    const dropdown = document.createElement('div');
    dropdown.className = 'gmail-tab-dropdown show';

    const tabEl = triggerBtn.closest('.gmail-tab');
    if (tabEl) {
        const tabRect = tabEl.getBoundingClientRect();
        dropdown.style.top = `${tabRect.bottom + 4}px`;
        dropdown.style.left = `${tabRect.left}px`;
    } else {
        dropdown.style.top = `${rect.bottom + 4}px`;
        dropdown.style.left = `${rect.left}px`;
    }

    // Remove tab (removes it from the bar; the label in Gmail is untouched)
    const closeItem = document.createElement('div');
    closeItem.className = 'gmail-tab-dropdown-item delete-item';
    closeItem.innerHTML =
        '<svg viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg> Remove tab';
    closeItem.addEventListener('click', () => {
        _showDeleteModal(tab);
        closeDropdown();
    });
    dropdown.appendChild(closeItem);

    // Edit Tab
    const editItem = document.createElement('div');
    editItem.className = 'gmail-tab-dropdown-item';
    editItem.innerHTML =
        '<svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg> Edit tab';
    editItem.addEventListener('click', () => {
        _showEditModal(tab);
        closeDropdown();
    });
    dropdown.appendChild(editItem);

    // Move Tab
    const moveItem = document.createElement('div');
    moveItem.className = 'gmail-tab-dropdown-item';
    moveItem.innerHTML =
        '<svg viewBox="0 0 24 24"><path d="M10 9h4V6h3l-5-5-5 5h3v3zm-1 1H6V7l-5 5 5 5v-3h3v-4zm14 2l-5-5v3h-3v4h3v3l5-5zm-9 3h-4v3H7l5 5 5-5h-3v-3z"/></svg> Move tab';
    moveItem.addEventListener('click', () => {
        setMoveMode(true);
        renderTabs();
        closeDropdown();
    });
    dropdown.appendChild(moveItem);

    // Menu semantics + keyboard operability.
    dropdown.setAttribute('role', 'menu');
    const items = Array.from(dropdown.querySelectorAll<HTMLElement>('.gmail-tab-dropdown-item'));
    items.forEach((item) => {
        item.setAttribute('role', 'menuitem');
        item.setAttribute('tabindex', '0');
        activateOnKey(item, () => item.click());
    });
    dropdown.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') {
            closeDropdown();
            triggerBtn.focus();
        } else if (ev.key === 'ArrowDown') {
            ev.preventDefault();
            moveMenuFocus(items, 1);
        } else if (ev.key === 'ArrowUp') {
            ev.preventDefault();
            moveMenuFocus(items, -1);
        }
    });

    document.body.appendChild(dropdown);
    activeDropdown = dropdown;
    activeDropdownTabId = tab.id;
    items[0]?.focus();

    setTimeout(() => {
        document.addEventListener('click', closeDropdownOutside);
    }, 0);
}

function closeDropdown(): void {
    if (activeDropdown) {
        activeDropdown.remove();
        activeDropdown = null;
    }
    activeDropdownTabId = null;
    document.querySelectorAll('.gmail-tab-menu-btn').forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-expanded', 'false');
    });
    document.removeEventListener('click', closeDropdownOutside);
}

/**
 * The one-line row scrolled (1.12.3): keep an open tab menu under its tab, or
 * close it once the tab has left the visible part of the row.
 */
function followDropdown(strip: HTMLElement): void {
    if (!activeDropdown || !activeDropdownTabId) return;
    const tabEl = Array.from(strip.querySelectorAll<HTMLElement>('.gmail-tab')).find(
        (t) => t.dataset.tabId === activeDropdownTabId
    );
    if (!tabEl) {
        closeDropdownForRedraw();
        return;
    }
    // Every read before the writes, so a scroll frame lays out once.
    const r = tabEl.getBoundingClientRect();
    const view = strip.getBoundingClientRect();
    const room = window.innerWidth - activeDropdown.offsetWidth - 8;
    if (r.right <= view.left || r.left >= view.right) {
        // Focus goes to the arrow on the side the tab left by: on the tab
        // itself, it would bring the tab back and undo the user's scroll.
        if (closeDropdownForRedraw() !== null) {
            const arrows = strip.parentElement?.querySelectorAll<HTMLElement>('.glt-scroll-btn');
            arrows?.[r.right <= view.left ? 0 : 1]?.focus({ preventScroll: true });
        }
        return;
    }
    activeDropdown.style.top = `${r.bottom + 4}px`;
    activeDropdown.style.left = `${Math.max(8, Math.min(r.left, room))}px`;
}

/**
 * Close the tab menu for a reason of the bar's own (a redraw, its tab leaving
 * the row). Returns the menu's tab when the menu had keyboard focus, so focus
 * can go back to that tab instead of falling to the page and Gmail's shortcuts.
 */
function closeDropdownForRedraw(): string | null {
    if (!activeDropdown) return null;
    const hadFocus = activeDropdown.contains(document.activeElement);
    const tabId = activeDropdownTabId;
    closeDropdown();
    return hadFocus ? tabId : null;
}

/** Focus a tab's menu button, or the first tab's name if the tab is gone. */
function focusTabMenuButton(root: HTMLElement, tabId: string): void {
    const tabEl = Array.from(root.querySelectorAll<HTMLElement>('.gmail-tab')).find((t) => t.dataset.tabId === tabId);
    const target =
        tabEl?.querySelector<HTMLElement>('.gmail-tab-menu-btn') ?? root.querySelector<HTMLElement>('.tab-name');
    target?.focus({ preventScroll: true });
}

function closeDropdownOutside(e: MouseEvent): void {
    if (activeDropdown && !activeDropdown.contains(e.target as Node)) {
        closeDropdown();
    }
}

// ---------------------------------------------------------------------------
// Active Tab Highlighting
// ---------------------------------------------------------------------------

/**
 * The label path Gmail is currently showing, decoded, or `null` when the view
 * is not a label at all.
 *
 * Gmail encodes a nested label as one path: `#label/Delete%2FOnlineOrders`,
 * and spaces as `+`. Reading it back is the only way to compare a tab's stored
 * label name against the address bar without guessing at the encoding.
 */
function currentLabelPath(hash: string): string | null {
    if (!hash.startsWith('#label/')) return null;
    return decodeGmailHashSegment(hash.slice('#label/'.length));
}

/**
 * Highlight the active tab based on the current URL hash.
 *
 * A label tab matches its own label **and anything nested under it**, because
 * an open thread reads `#label/Work/FMfcgzQb...` and the tab for Work should
 * stay lit while it is being read. That rule alone lights a parent whenever a
 * child is open, which is what a user reported on 2026-09-24: selecting
 * "Delete/OnlineOrderNotifications" lit both that tab and "Delete".
 *
 * So the longest match wins. The child's tab is a longer path than its
 * parent's, so it takes the highlight on its own; the parent keeps it only
 * while the open sublabel has no tab of its own, which is the one case where
 * "you are inside Delete" is the most specific thing the bar can say.
 */
export function updateActiveTab(): void {
    const hash = window.location.hash;
    const bar = document.getElementById(TABS_BAR_ID);
    if (!bar) return;

    const labelPath = currentLabelPath(hash);
    const tabs = Array.from(bar.querySelectorAll<HTMLElement>('.gmail-tab'));

    // Nesting is on a path separator, never on a bare prefix: "Delete" must
    // not match "Deleted Items".
    // Gmail label names are case-insensitive: a tab typed as "work" opens the
    // label "Work", and must light up there too (found in the 1.10.0 live run).
    const path = labelPath?.toLowerCase() ?? null;
    const covers = (value: string): boolean => {
        const v = value.toLowerCase();
        return path !== null && (path === v || path.startsWith(`${v}/`));
    };

    // The label a tab points at, decoded, or null for a hash view that is not
    // a label. A pinned `#label/X` hash tab is the same view as a label tab
    // for X, so it gets the same nesting rule: comparing the raw hash lost
    // the highlight the moment a thread inside it was opened.
    const labelOf = (tabEl: HTMLElement): string | null => {
        const value = tabEl.dataset.value;
        if (!value) return null;
        if (tabEl.dataset.type !== 'hash') return value;
        return currentLabelPath(value);
    };

    let longestMatch = -1;
    for (const tabEl of tabs) {
        const label = labelOf(tabEl);
        if (label !== null && covers(label)) longestMatch = Math.max(longestMatch, label.length);
    }

    // A view tab (Inbox, a search) stays lit while a conversation opened from
    // it is read: the address becomes `#inbox/FMfcg...` or `#search/x/FMfcg...`.
    // It went dark there while label tabs stayed lit (1.10.0 audit). The
    // longest view wins, as for labels.
    const viewMatch = (value: string): number => {
        const target = hashTabTarget(value);
        return hash === target || hash.startsWith(`${target}/`) ? target.length : -1;
    };
    let longestView = -1;
    for (const tabEl of tabs) {
        const value = tabEl.dataset.value;
        if (value && labelOf(tabEl) === null) longestView = Math.max(longestView, viewMatch(value));
    }

    for (const tabEl of tabs) {
        const value = tabEl.dataset.value;
        if (!value) continue;

        const label = labelOf(tabEl);
        const isActive =
            label === null
                ? longestView >= 0 && viewMatch(value) === longestView
                : covers(label) && label.length === longestMatch;

        const nameSpan = tabEl.querySelector('.tab-name');
        if (isActive) {
            tabEl.classList.add('active');
            nameSpan?.setAttribute('aria-current', 'page');
        } else {
            tabEl.classList.remove('active');
            nameSpan?.removeAttribute('aria-current');
        }
    }
    // In the one-line layout, the open tab is scrolled into view.
    revealActiveTab();
}
