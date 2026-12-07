// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * shortcuts.test.ts
 *
 * Alt+Shift+1 to 9 open the first nine tabs (plan 1.12.0, section 1).
 */

import {
    ariaShortcut,
    installShortcuts,
    noTabMessage,
    SHORTCUTS_OFF_MESSAGE,
    isEditableTarget,
    shortcutIndex,
    shortcutLabel,
} from '../src/modules/shortcuts';

function key(code: string, init: KeyboardEventInit = {}): KeyboardEvent {
    return new KeyboardEvent('keydown', {
        code,
        altKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
        ...init,
    });
}

describe('shortcutIndex', () => {
    test('Alt+Shift+1 to 9 map to tabs 0 to 8, top row and keypad', () => {
        for (let n = 1; n <= 9; n++) {
            expect(shortcutIndex(key(`Digit${n}`))).toBe(n - 1);
            expect(shortcutIndex(key(`Numpad${n}`))).toBe(n - 1);
        }
    });

    test('plain Alt+digit is left to Chrome', () => {
        expect(shortcutIndex(key('Digit1', { shiftKey: false }))).toBeNull();
    });

    test('Shift alone, Ctrl or Meta held, 0, letters and IME composition are not shortcuts', () => {
        expect(shortcutIndex(key('Digit1', { altKey: false }))).toBeNull();
        expect(shortcutIndex(key('Digit1', { ctrlKey: true }))).toBeNull();
        expect(shortcutIndex(key('Digit1', { metaKey: true }))).toBeNull();
        expect(shortcutIndex(key('Digit0'))).toBeNull();
        expect(shortcutIndex(key('KeyA'))).toBeNull();
        expect(shortcutIndex(key('Digit1', { isComposing: true }))).toBeNull();
    });
});

describe('labels', () => {
    test('aria shortcut for the first nine only', () => {
        expect(ariaShortcut(0)).toBe('Alt+Shift+1');
        expect(ariaShortcut(8)).toBe('Alt+Shift+9');
        expect(ariaShortcut(9)).toBeNull();
        expect(ariaShortcut(-1)).toBeNull();
    });

    test('tooltip names Option on a Mac and Alt elsewhere', () => {
        expect(shortcutLabel(2, false)).toBe('Alt+Shift+3');
        expect(shortcutLabel(2, true)).toBe('Option+Shift+3');
        expect(shortcutLabel(9, false)).toBeNull();
    });
});

describe('isEditableTarget', () => {
    afterEach(() => {
        document.body.innerHTML = '';
    });

    test.each([
        '<input id="t">',
        '<textarea id="t"></textarea>',
        '<select id="t"></select>',
        '<div contenteditable="true"><span id="t">x</span></div>',
        '<div role="textbox"><span id="t">x</span></div>',
        '<div role="combobox" id="t"></div>',
    ])('%s is editable', (html) => {
        document.body.innerHTML = html;
        expect(isEditableTarget(document.getElementById('t'))).toBe(true);
    });

    test('a plain element and a non-element are not', () => {
        document.body.innerHTML = '<div id="t"></div>';
        expect(isEditableTarget(document.getElementById('t'))).toBe(false);
        expect(isEditableTarget(null)).toBe(false);
        expect(isEditableTarget(window)).toBe(false);
    });
});

describe('installShortcuts', () => {
    let dispose: (() => void) | null = null;
    afterEach(() => {
        dispose?.();
        dispose = null;
        document.body.innerHTML = '';
    });

    function setup(enabled = true, tabs = 3) {
        const open = jest.fn((i: number) => i < tabs);
        dispose = installShortcuts({ isEnabled: () => enabled, open });
        return open;
    }

    test('opens the tab and keeps the key from Gmail', () => {
        const open = setup();
        const e = key('Digit2');
        document.body.dispatchEvent(e);
        expect(open).toHaveBeenCalledWith(1);
        expect(e.defaultPrevented).toBe(true);
    });

    test('a number past the last tab does nothing and leaves the key alone', () => {
        const open = setup(true, 3);
        const e = key('Digit7');
        document.body.dispatchEvent(e);
        expect(open).toHaveBeenCalledWith(6);
        expect(e.defaultPrevented).toBe(false);
    });

    test('ignored when turned off', () => {
        const open = setup(false);
        const e = key('Digit1');
        document.body.dispatchEvent(e);
        expect(open).not.toHaveBeenCalled();
        expect(e.defaultPrevented).toBe(false);
    });

    test('ignored while typing in compose, a field or the search box', () => {
        const open = setup();
        document.body.innerHTML = '<div contenteditable="true" id="c"></div><input id="i">';
        document.getElementById('c')!.dispatchEvent(key('Digit1'));
        document.getElementById('i')!.dispatchEvent(key('Digit1'));
        expect(open).not.toHaveBeenCalled();
    });

    test('ignored when focus is in a field even if the event comes from elsewhere', () => {
        const open = setup();
        document.body.innerHTML = '<input id="i">';
        document.getElementById('i')!.focus();
        document.body.dispatchEvent(key('Digit1'));
        expect(open).not.toHaveBeenCalled();
    });

    test('the teardown removes the listener', () => {
        const open = setup();
        dispose!();
        dispose = null;
        document.body.dispatchEvent(key('Digit1'));
        expect(open).not.toHaveBeenCalled();
    });
});

describe('a press that does nothing says why (1.12.0, ADR-049)', () => {
    let dispose: (() => void) | null = null;
    afterEach(() => {
        dispose?.();
        dispose = null;
    });

    function setup(enabled: boolean, tabs: number) {
        const explain = jest.fn();
        dispose = installShortcuts({
            isEnabled: () => enabled,
            open: (i) => i < tabs,
            explain,
            tabCount: () => tabs,
        });
        return explain;
    }

    test.each([
        [7, 6, 'No tab 8. You have 6 tabs.'],
        [1, 1, 'No tab 2. You have 1 tab.'],
        [0, 0, 'No tab 1. You have no tabs.'],
    ])('noTabMessage(%i, %i)', (index, count, want) => {
        expect(noTabMessage(index, count)).toBe(want);
    });

    test('a number with no tab behind it says so, and the key is still left alone', () => {
        const explain = setup(true, 6);
        const e = key('Digit8');
        document.body.dispatchEvent(e);
        expect(explain).toHaveBeenCalledWith('No tab 8. You have 6 tabs.');
        expect(e.defaultPrevented).toBe(false);
    });

    test('a key held down says it once', () => {
        const explain = setup(true, 2);
        document.body.dispatchEvent(key('Digit9'));
        document.body.dispatchEvent(key('Digit9', { repeat: true }));
        document.body.dispatchEvent(key('Digit9', { repeat: true }));
        expect(explain).toHaveBeenCalledTimes(1);
    });

    test('with shortcuts off, the first press on the page says so, and no later one', () => {
        const explain = setup(false, 6);
        document.body.dispatchEvent(key('Digit1'));
        document.body.dispatchEvent(key('Digit2'));
        expect(explain).toHaveBeenCalledTimes(1);
        expect(explain).toHaveBeenCalledWith(SHORTCUTS_OFF_MESSAGE);
    });

    test('nothing is said while typing', () => {
        const explain = setup(true, 1);
        document.body.innerHTML = '<input id="i">';
        const input = document.getElementById('i')!;
        input.focus();
        input.dispatchEvent(key('Digit9'));
        expect(explain).not.toHaveBeenCalled();
        document.body.innerHTML = '';
    });
});
