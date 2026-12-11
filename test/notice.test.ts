// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * notice.test.ts
 *
 * The one notice (1.12.0, ADR-049): green done, grey nothing changed, red
 * failed; one at a time; held while pointed at; never markup.
 */

import {
    ERROR_MS,
    hideNotice,
    HOLD_RELEASE_MS,
    INFO_MS,
    NOTICE_ID,
    showNotice,
    SUCCESS_MS,
} from '../src/modules/notice';

const el = (): HTMLElement | null => document.getElementById(NOTICE_ID);

beforeEach(() => {
    jest.useFakeTimers();
    document.body.innerHTML = '';
});

afterEach(() => {
    hideNotice();
    jest.useRealTimers();
});

describe('the three kinds', () => {
    test('ok: green, a tick, polite, gone after SUCCESS_MS', () => {
        showNotice('Saved', 'ok');
        expect(el()!.className).toContain('glt-drop-toast-ok');
        expect(el()!.getAttribute('aria-live')).toBe('polite');
        expect(el()!.querySelector('.glt-drop-toast-mark')).not.toBeNull();
        jest.advanceTimersByTime(20);
        expect(el()!.querySelector('.glt-drop-toast-text')!.textContent).toBe('Saved');
        jest.advanceTimersByTime(SUCCESS_MS + 500);
        expect(el()).toBeNull();
    });

    test('info: grey, no tick, no buttons, takes no clicks, gone after INFO_MS', () => {
        showNotice('Nothing to do', 'info');
        expect(el()!.className).toContain('glt-drop-toast-info');
        expect(el()!.querySelector('button')).toBeNull();
        expect(el()!.classList.contains('glt-drop-toast-interactive')).toBe(false);
        jest.advanceTimersByTime(INFO_MS + 500);
        expect(el()).toBeNull();
    });

    test('error: red, an alert with its words at once, a close cross, the longest stay', () => {
        showNotice('It broke', 'error');
        expect(el()!.className).toContain('glt-drop-toast-error');
        expect(el()!.getAttribute('role')).toBe('alert');
        expect(el()!.querySelector('.glt-drop-toast-text')!.textContent).toBe('It broke');
        expect(el()!.classList.contains('glt-drop-toast-interactive')).toBe(true);
        jest.advanceTimersByTime(INFO_MS + 100);
        expect(el()).not.toBeNull();
        jest.advanceTimersByTime(ERROR_MS);
        expect(el()).toBeNull();
    });

    test('the cross closes it', () => {
        showNotice('It broke', 'error');
        (el()!.querySelector('.glt-drop-toast-close') as HTMLButtonElement).click();
        jest.advanceTimersByTime(500);
        expect(el()).toBeNull();
    });

    test('an action button runs, sits before the cross, and makes it take clicks', () => {
        const run = jest.fn();
        showNotice('Broken', 'error', { action: { label: 'Copy diagnostics', run } });
        const buttons = Array.from(el()!.querySelectorAll('button'));
        expect(buttons.map((b) => b.className)).toEqual(['glt-drop-toast-action', 'glt-drop-toast-close']);
        buttons[0].click();
        expect(run).toHaveBeenCalledTimes(1);
    });
});

describe('one at a time, and held while read', () => {
    test('a new notice replaces the old, and the old timers cannot remove it', () => {
        showNotice('One', 'ok');
        jest.advanceTimersByTime(SUCCESS_MS - 100);
        showNotice('Two', 'error');
        expect(document.querySelectorAll(`#${NOTICE_ID}`)).toHaveLength(1);
        jest.advanceTimersByTime(600);
        expect(el()!.textContent).toContain('Two');
    });

    test('the same green words again keep the one showing and start its time again (ADR-056)', () => {
        showNotice('Settings saved', 'ok');
        jest.advanceTimersByTime(50);
        const first = el();
        jest.advanceTimersByTime(SUCCESS_MS - 200);
        expect(showNotice('Settings saved', 'ok')).toBe(first);
        // Never blank, not even for a frame the browser may not draw.
        expect(first!.querySelector('.glt-drop-toast-text')!.textContent).toBe('Settings saved');
        jest.advanceTimersByTime(SUCCESS_MS - 200);
        expect(el()).toBe(first);
        jest.advanceTimersByTime(600);
        expect(el()).toBeNull();
    });

    test('different words, or a red one, still replace it', () => {
        showNotice('Settings saved', 'ok');
        jest.advanceTimersByTime(50);
        const first = el();
        showNotice('Tab removed', 'ok');
        expect(el()).not.toBe(first);
        jest.advanceTimersByTime(50);
        const second = el();
        showNotice('Tab removed', 'error');
        expect(el()).not.toBe(second);
        expect(el()!.className).toContain('glt-drop-toast-error');
    });

    test('pointing at it holds it; leaving lets it go after HOLD_RELEASE_MS', () => {
        showNotice('Read me', 'error');
        const notice = el()!;
        notice.dispatchEvent(new MouseEvent('mouseenter'));
        jest.advanceTimersByTime(ERROR_MS * 3);
        expect(el()).not.toBeNull();
        notice.dispatchEvent(new MouseEvent('mouseleave'));
        jest.advanceTimersByTime(HOLD_RELEASE_MS + 500);
        expect(el()).toBeNull();
    });

    test('focus inside holds it too', () => {
        showNotice('Read me', 'error', { action: { label: 'Copy', run: () => {} } });
        el()!.querySelector('button')!.focus();
        jest.advanceTimersByTime(ERROR_MS * 2);
        expect(el()).not.toBeNull();
    });

    test('a custom stay is honoured', () => {
        showNotice('Long', 'error', { ms: 15000 });
        jest.advanceTimersByTime(ERROR_MS + 1000);
        expect(el()).not.toBeNull();
    });

    test('words are text, never markup', () => {
        showNotice('<img src=x onerror=alert(1)>', 'error');
        expect(el()!.querySelector('img')).toBeNull();
        expect(el()!.textContent).toContain('<img');
    });

    test('hideNotice removes it at once', () => {
        showNotice('Gone', 'info');
        hideNotice();
        expect(el()).toBeNull();
    });
});
