// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * dropToast.test.ts
 *
 * The notice after a drop on a tab (owner's request, 2026-12-04): green and
 * brief when mail was labelled or moved, grey and longer when nothing changed.
 */

import {
    DROP_TOAST_ID,
    FAILURE_MS,
    hideDropToast,
    NOTICE_MS,
    showDropToast,
    SUCCESS_MS,
    toastKind,
    toastText,
} from '../src/modules/dropToast';
import type { DropOutcome } from '../src/modules/dropToTab';

const toast = (): HTMLElement | null => document.getElementById(DROP_TOAST_ID);

beforeEach(() => {
    jest.useFakeTimers();
    document.body.innerHTML = '';
});

afterEach(() => {
    hideDropToast();
    jest.useRealTimers();
});

describe('toastText', () => {
    const done: DropOutcome[] = ['labelled', 'moved', 'already', 'starred', 'already-starred'];
    const notDone: DropOutcome[] = [
        'ambiguous-selection',
        'changed',
        'not-a-label',
        'no-drag',
        'missing-label',
        'duplicate-label',
        'interrupted',
        'failed',
    ];

    test.each([...done, ...notDone])('%s has words', (outcome) => {
        expect(toastText(outcome, 'Work').length).toBeGreaterThan(5);
    });

    test('every outcome where nothing changed says so first', () => {
        for (const outcome of notDone) expect(toastText(outcome, 'Work')).toMatch(/^Nothing changed: /);
    });

    test('green when done, grey when nothing changed for a reason, red when it failed (1.12.0)', () => {
        for (const outcome of done) expect(toastKind(outcome)).toBe('ok');
        for (const outcome of ['ambiguous-selection', 'changed', 'interrupted'] as DropOutcome[]) {
            expect(toastKind(outcome)).toBe('info');
        }
        for (const outcome of [
            'not-a-label',
            'no-drag',
            'missing-label',
            'duplicate-label',
            'failed',
        ] as DropOutcome[]) {
            expect(toastKind(outcome)).toBe('error');
        }
    });

    test('a tab that takes no drops is named, so the user knows which', () => {
        expect(toastText('not-a-label', 'Meetings')).toBe(
            "Nothing changed: emails can't be dropped on Meetings. Drop on a label tab."
        );
    });
});

describe('showDropToast', () => {
    test('a success is green, slides in, and is removed after its time', () => {
        showDropToast('labelled', 'Clients');
        const el = toast()!;
        // Empty when it arrives, filled a frame later, so it is announced.
        expect(el.textContent).toBe('✓');
        jest.advanceTimersByTime(20);
        expect(el.textContent).toBe('✓Added to Clients');
        expect(el.className).toContain('glt-drop-toast-ok');
        expect(el.getAttribute('aria-live')).toBe('polite');
        jest.advanceTimersByTime(20);
        expect(el.classList.contains('glt-drop-toast-in')).toBe(true);
        jest.advanceTimersByTime(SUCCESS_MS);
        expect(el.classList.contains('glt-drop-toast-in')).toBe(false);
        jest.advanceTimersByTime(500);
        expect(toast()).toBeNull();
    });

    test('nothing changed is grey, has no tick, and stays longer', () => {
        showDropToast('changed', 'Clients');
        const el = toast()!;
        expect(el.className).toContain('glt-drop-toast-info');
        expect(el.querySelector('.glt-drop-toast-mark')).toBeNull();
        jest.advanceTimersByTime(SUCCESS_MS + 500);
        expect(toast()).not.toBeNull();
        jest.advanceTimersByTime(NOTICE_MS);
        expect(toast()).toBeNull();
    });

    test('a failure is red, announced at once, has a close cross, and stays longest', () => {
        showDropToast('failed', 'Clients');
        const el = toast()!;
        expect(el.className).toContain('glt-drop-toast-error');
        expect(el.getAttribute('role')).toBe('alert');
        expect(el.querySelector('.glt-drop-toast-text')!.textContent).toMatch(/^Nothing changed: /);
        expect(el.querySelector('.glt-drop-toast-close')!.getAttribute('aria-label')).toBe('Close');
        jest.advanceTimersByTime(NOTICE_MS + 500);
        expect(toast()).not.toBeNull();
        jest.advanceTimersByTime(FAILURE_MS);
        expect(toast()).toBeNull();
    });

    test('a failure offers Copy diagnostics, so a report can say which step Gmail did not answer (1.12.4)', () => {
        showDropToast('failed', 'Clients');
        const buttons = Array.from(toast()!.querySelectorAll('button')).map((b) => b.textContent);
        expect(buttons).toContain('Copy diagnostics');
    });

    test('a click that cut a drop short is grey, names the tab, and offers no diagnostics (1.12.4)', () => {
        showDropToast('interrupted', 'Clients');
        const el = toast()!;
        expect(el.className).toContain('glt-drop-toast-info');
        expect(toastText('interrupted', 'Clients')).toBe(
            'Nothing changed: a click interrupted the move to Clients. Drop it again.'
        );
        expect(Array.from(el.querySelectorAll('button')).map((b) => b.textContent)).not.toContain('Copy diagnostics');
    });

    test('a new drop replaces the notice showing, and the old timers cannot remove the new one', () => {
        showDropToast('labelled', 'One');
        jest.advanceTimersByTime(SUCCESS_MS - 100);
        showDropToast('moved', 'Two');
        expect(document.querySelectorAll(`#${DROP_TOAST_ID}`)).toHaveLength(1);
        jest.advanceTimersByTime(600);
        expect(toast()!.textContent).toBe('✓Moved to Two');
    });

    test('a label name is text, never markup', () => {
        showDropToast('labelled', '<img src=x onerror=alert(1)>');
        jest.advanceTimersByTime(20);
        expect(toast()!.querySelector('img')).toBeNull();
        expect(toast()!.textContent).toContain('<img');
    });

    test('hideDropToast removes it at once', () => {
        showDropToast('labelled', 'Work');
        hideDropToast();
        expect(toast()).toBeNull();
    });
});
