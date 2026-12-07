// SPDX-License-Identifier: AGPL-3.0-only
/**
 * shortcuts.ts
 *
 * Alt+Shift+1 to Alt+Shift+9 open the first nine tabs on the bar (Option+Shift
 * on a Mac). Plain Alt+digit is Chrome's own tab switching on Linux, so the
 * shortcut takes Shift as well (owner, 2026-12-07; plan 1.12.0 section 1).
 *
 * One capture-phase `keydown` listener on the document, page-scoped: no
 * permission and no `chrome.commands`. The key is read from `event.code`,
 * the physical key, because `event.key` with Option on a Mac is a symbol.
 * A shortcut never eats what someone types: it is ignored while focus is in a
 * text field, a contenteditable (compose, reply, chat) or anything Gmail marks
 * as a textbox, and whenever Ctrl or Meta is also held.
 */

/** How many tabs have a shortcut. */
export const SHORTCUT_COUNT = 9;

/** True on macOS, where Alt is the Option key. */
export function isMacPlatform(): boolean {
    const platform =
        (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ??
        navigator.platform ??
        '';
    return /mac/i.test(platform);
}

/** The shortcut for the tab at `index` (0-based), for `aria-keyshortcuts`, or null past the ninth. */
export function ariaShortcut(index: number): string | null {
    return index >= 0 && index < SHORTCUT_COUNT ? `Alt+Shift+${index + 1}` : null;
}

/** The shortcut as the user's keyboard names it, for a tooltip, or null past the ninth. */
export function shortcutLabel(index: number, mac = isMacPlatform()): string | null {
    if (index < 0 || index >= SHORTCUT_COUNT) return null;
    return `${mac ? 'Option' : 'Alt'}+Shift+${index + 1}`;
}

/** The 0-based tab index a key event asks for, or null when it is not one of the shortcuts. */
export function shortcutIndex(e: KeyboardEvent): number | null {
    if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || e.isComposing) return null;
    const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code ?? '');
    return m ? Number(m[1]) - 1 : null;
}

const EDITABLE_SELECTOR =
    'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"], [role="textbox"], [role="combobox"], [role="searchbox"]';

/** True when the key is going to something the user types into. */
export function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    if (target instanceof HTMLElement && target.isContentEditable) return true;
    return !!target.closest(EDITABLE_SELECTOR);
}

export interface ShortcutOptions {
    /** Read on every key press, so a change in Settings applies at once. */
    isEnabled: () => boolean;
    /** Open the tab at this 0-based index; false when there is no such tab. */
    open: (index: number) => boolean;
    /**
     * Say why a press did nothing (1.12.0, ADR-049): there is no tab at that
     * number, or shortcuts are off. The key is still left alone for others.
     */
    explain?: (message: string) => void;
    /** How many tabs there are, for "No tab 8. You have 6 tabs." */
    tabCount?: () => number;
}

/** The words for a number with no tab behind it. */
export function noTabMessage(index: number, count: number): string {
    const have = count === 0 ? 'You have no tabs.' : count === 1 ? 'You have 1 tab.' : `You have ${count} tabs.`;
    return `No tab ${index + 1}. ${have}`;
}

export const SHORTCUTS_OFF_MESSAGE = 'Keyboard shortcuts are off. Turn them on in Settings.';

/** Start listening; returns the teardown. */
export function installShortcuts(options: ShortcutOptions): () => void {
    // Said once per page: someone who turned them off for a clash with another
    // app should not be told on every press.
    let toldOff = false;
    const onKeyDown = (e: KeyboardEvent): void => {
        const index = shortcutIndex(e);
        if (index === null) return;
        // The real target, even inside a shadow root.
        const target = (typeof e.composedPath === 'function' ? e.composedPath()[0] : null) ?? e.target;
        if (isEditableTarget(target) || isEditableTarget(document.activeElement)) return;
        if (!options.isEnabled()) {
            if (!toldOff && !e.repeat) {
                toldOff = true;
                options.explain?.(SHORTCUTS_OFF_MESSAGE);
            }
            return;
        }
        if (!options.open(index)) {
            // A key held down repeats; one message is enough.
            if (!e.repeat) options.explain?.(noTabMessage(index, options.tabCount?.() ?? 0));
            return;
        }
        e.preventDefault();
        e.stopPropagation();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
}
