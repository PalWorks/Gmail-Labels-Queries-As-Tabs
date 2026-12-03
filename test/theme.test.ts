// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * theme.test.ts
 *
 * Unit tests for the theme module.
 * Covers resolveSystemTheme(), applyTheme(), and listenForSystemThemeChanges().
 */

import { microtasks } from './helpers/async';
import {
    detectGmailTheme,
    resolveSystemTheme,
    applyTheme,
    commitGuessedTheme,
    resetThemeStateForTests,
    listenForSystemThemeChanges,
    watchGmailTheme,
    matchBarToGmailSurface,
    THEME_UNRESOLVED_CLASS,
    DETECTED_GMAIL_THEME_KEY,
    ThemeMode,
} from '../src/modules/theme';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Override getComputedStyle to return a controlled backgroundColor for
 * specific elements. Falls back to empty string for all other properties.
 */
function mockComputedStyle(elementBgMap: Map<Element, string>): void {
    window.getComputedStyle = jest.fn((el: Element) => {
        const bg = elementBgMap.get(el) || '';
        return { backgroundColor: bg } as CSSStyleDeclaration;
    });
}

/** Create a mock matchMedia that reports the given dark mode preference. */
function mockMatchMedia(prefersDark: boolean): jest.Mock {
    const listeners: Array<(e: { matches: boolean }) => void> = [];
    const mql = {
        matches: prefersDark,
        addEventListener: jest.fn((_event: string, cb: (e: { matches: boolean }) => void) => {
            listeners.push(cb);
        }),
        removeEventListener: jest.fn(),
    };
    const fn = jest.fn().mockReturnValue(mql);
    Object.defineProperty(window, 'matchMedia', { value: fn, writable: true });
    return fn;
}

// ---------------------------------------------------------------------------
// Setup / Teardown
// ---------------------------------------------------------------------------

beforeEach(() => {
    document.body.className = '';
    document.body.innerHTML = '';
    resetThemeStateForTests();
});

// ---------------------------------------------------------------------------
// detectGmailDarkMode
// ---------------------------------------------------------------------------

describe('resolveSystemTheme reads dark surfaces', () => {
    test('returns true for standard Gmail dark body background', () => {
        const map = new Map<Element, string>();
        map.set(document.body, 'rgb(32, 33, 36)');
        map.set(document.documentElement, '');
        mockComputedStyle(map);
        mockMatchMedia(false);

        expect(resolveSystemTheme() === 'dark').toBe(true);
    });

    test('returns true for alternate dark background', () => {
        const map = new Map<Element, string>();
        map.set(document.body, 'rgb(26, 26, 26)');
        map.set(document.documentElement, '');
        mockComputedStyle(map);
        mockMatchMedia(false);

        expect(resolveSystemTheme() === 'dark').toBe(true);
    });

    test('returns true when html element has dark background', () => {
        const map = new Map<Element, string>();
        map.set(document.body, 'rgb(255, 255, 255)');
        map.set(document.documentElement, 'rgb(41, 42, 45)');
        mockComputedStyle(map);
        mockMatchMedia(false);

        expect(resolveSystemTheme() === 'dark').toBe(true);
    });

    test('returns true when .nH content area has dark background', () => {
        const nH = document.createElement('div');
        nH.className = 'nH';
        document.body.appendChild(nH);

        const map = new Map<Element, string>();
        map.set(document.body, 'rgb(255, 255, 255)');
        map.set(document.documentElement, 'rgb(255, 255, 255)');
        map.set(nH, 'rgb(32, 33, 36)');
        mockComputedStyle(map);
        mockMatchMedia(false);

        expect(resolveSystemTheme() === 'dark').toBe(true);
    });

    test('returns true for arbitrary dark rgb via luminance fallback', () => {
        const map = new Map<Element, string>();
        map.set(document.body, 'rgb(20, 20, 20)');
        map.set(document.documentElement, 'rgb(255, 255, 255)');
        mockComputedStyle(map);
        mockMatchMedia(false);

        expect(resolveSystemTheme() === 'dark').toBe(true);
    });

    test('returns false for white/light background', () => {
        const map = new Map<Element, string>();
        map.set(document.body, 'rgb(255, 255, 255)');
        map.set(document.documentElement, 'rgb(255, 255, 255)');
        mockComputedStyle(map);
        mockMatchMedia(false);

        expect(resolveSystemTheme() === 'dark').toBe(false);
    });

    test('falls back to OS media query when background is unparseable', () => {
        const map = new Map<Element, string>();
        map.set(document.body, 'transparent');
        map.set(document.documentElement, 'transparent');
        mockComputedStyle(map);
        mockMatchMedia(true);

        expect(resolveSystemTheme() === 'dark').toBe(true);
    });
});

// ---------------------------------------------------------------------------
// applyTheme
// ---------------------------------------------------------------------------

describe('applyTheme', () => {
    test('dark mode adds force-dark class', () => {
        // Need getComputedStyle for system detection path (not reached for 'dark')
        mockMatchMedia(false);
        applyTheme('dark');

        expect(document.body.classList.contains('force-dark')).toBe(true);
        expect(document.body.classList.contains('force-light')).toBe(false);
    });

    test('light mode adds force-light class', () => {
        mockMatchMedia(false);
        applyTheme('light');

        expect(document.body.classList.contains('force-light')).toBe(true);
        expect(document.body.classList.contains('force-dark')).toBe(false);
    });

    test('system mode detects dark and adds force-dark', () => {
        const map = new Map<Element, string>();
        map.set(document.body, 'rgb(32, 33, 36)');
        map.set(document.documentElement, '');
        mockComputedStyle(map);
        mockMatchMedia(false);

        applyTheme('system');

        expect(document.body.classList.contains('force-dark')).toBe(true);
    });

    test('system mode detects light and adds force-light', () => {
        const map = new Map<Element, string>();
        map.set(document.body, 'rgb(255, 255, 255)');
        map.set(document.documentElement, 'rgb(255, 255, 255)');
        mockComputedStyle(map);
        mockMatchMedia(false);

        applyTheme('system');

        expect(document.body.classList.contains('force-light')).toBe(true);
    });

    test('switching themes removes previous class', () => {
        mockMatchMedia(false);

        applyTheme('dark');
        expect(document.body.classList.contains('force-dark')).toBe(true);

        applyTheme('light');
        expect(document.body.classList.contains('force-dark')).toBe(false);
        expect(document.body.classList.contains('force-light')).toBe(true);
    });
});

// ---------------------------------------------------------------------------
// listenForSystemThemeChanges
// ---------------------------------------------------------------------------

describe('listenForSystemThemeChanges', () => {
    test('registers a media query change listener', () => {
        const listeners: Array<(e: { matches: boolean }) => void> = [];
        const mql = {
            matches: false,
            addEventListener: jest.fn((_event: string, cb: (e: { matches: boolean }) => void) => {
                listeners.push(cb);
            }),
            removeEventListener: jest.fn(),
        };
        Object.defineProperty(window, 'matchMedia', {
            value: jest.fn().mockReturnValue(mql),
            writable: true,
        });

        const currentTheme: ThemeMode = 'system';
        listenForSystemThemeChanges(() => currentTheme);

        expect(mql.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));
    });
});

// ---------------------------------------------------------------------------
// detectGmailTheme — Gmail's own theme wins over the OS preference
// ---------------------------------------------------------------------------

describe('detectGmailTheme', () => {
    test('reports light for a light Gmail background even when the OS is dark', () => {
        const map = new Map<Element, string>();
        // Gmail's real light surface, which is not pure white.
        map.set(document.body, 'rgb(248, 250, 253)');
        map.set(document.documentElement, 'rgba(0, 0, 0, 0)');
        mockComputedStyle(map);
        mockMatchMedia(true);

        expect(detectGmailTheme()).toBe('light');
        expect(resolveSystemTheme() === 'dark').toBe(false);
    });

    test('reports dark for a dark Gmail background even when the OS is light', () => {
        const map = new Map<Element, string>();
        map.set(document.body, 'rgb(32, 33, 36)');
        map.set(document.documentElement, 'rgba(0, 0, 0, 0)');
        mockComputedStyle(map);
        mockMatchMedia(false);

        expect(detectGmailTheme()).toBe('dark');
    });

    test('skips transparent surfaces and reads the next candidate', () => {
        const map = new Map<Element, string>();
        map.set(document.body, 'transparent');
        map.set(document.documentElement, 'rgb(26, 26, 26)');
        mockComputedStyle(map);
        mockMatchMedia(false);

        expect(detectGmailTheme()).toBe('dark');
    });

    test('returns null when nothing readable has painted yet', () => {
        const map = new Map<Element, string>();
        map.set(document.body, 'rgba(0, 0, 0, 0)');
        map.set(document.documentElement, 'transparent');
        mockComputedStyle(map);
        mockMatchMedia(true);

        expect(detectGmailTheme()).toBeNull();
    });

    test('resolveSystemTheme uses the OS only when Gmail is unreadable', () => {
        const map = new Map<Element, string>();
        map.set(document.body, 'transparent');
        map.set(document.documentElement, 'transparent');
        mockComputedStyle(map);
        mockMatchMedia(true);

        expect(resolveSystemTheme()).toBe('dark');
    });

    test('system mode follows Gmail light while the OS asks for dark', () => {
        const map = new Map<Element, string>();
        map.set(document.body, 'rgb(248, 250, 253)');
        map.set(document.documentElement, 'rgba(0, 0, 0, 0)');
        mockComputedStyle(map);
        mockMatchMedia(true);

        applyTheme('system');

        expect(document.body.classList.contains('force-light')).toBe(true);
        expect(document.body.classList.contains('force-dark')).toBe(false);
    });
});

// ---------------------------------------------------------------------------
// An unknown theme is drawn as nothing, not as a guess
// ---------------------------------------------------------------------------

/**
 * The bug these cover, reported from a desktop set to dark reading a light
 * Gmail: the bar appeared as a black slab, settled to white a moment later,
 * and only then filled with tabs. The black was the OS answer being painted
 * during the window where Gmail had not yet drawn a background to read.
 *
 * The fix is not a faster guess. It is to stop painting one: while 'system'
 * mode has no real answer the bar carries no background at all, so what shows
 * through is the Gmail already on screen.
 */
describe('system mode while Gmail has not painted yet', () => {
    /** Gmail unreadable: every candidate surface is transparent. */
    function gmailNotPaintedYet(): Map<Element, string> {
        const map = new Map<Element, string>();
        map.set(document.body, 'transparent');
        map.set(document.documentElement, 'rgba(0, 0, 0, 0)');
        mockComputedStyle(map);
        return map;
    }

    test('marks the theme unresolved rather than painting the OS guess', () => {
        gmailNotPaintedYet();
        mockMatchMedia(true);

        applyTheme('system');

        // The guess is still applied, so the tabs are readable when they land.
        expect(document.body.classList.contains('force-dark')).toBe(true);
        // But it is marked as a guess, and the stylesheet drops the background.
        expect(document.body.classList.contains(THEME_UNRESOLVED_CLASS)).toBe(true);
    });

    test('drops the mark as soon as Gmail can actually be read', () => {
        const map = gmailNotPaintedYet();
        mockMatchMedia(true);
        applyTheme('system');
        expect(document.body.classList.contains(THEME_UNRESOLVED_CLASS)).toBe(true);

        map.set(document.body, 'rgb(248, 250, 253)');
        applyTheme('system');

        expect(document.body.classList.contains('force-light')).toBe(true);
        expect(document.body.classList.contains(THEME_UNRESOLVED_CLASS)).toBe(false);
    });

    test('an explicit theme is never a guess, and clears a stale mark', () => {
        gmailNotPaintedYet();
        mockMatchMedia(true);
        applyTheme('system');
        expect(document.body.classList.contains(THEME_UNRESOLVED_CLASS)).toBe(true);

        applyTheme('light');

        expect(document.body.classList.contains('force-light')).toBe(true);
        expect(document.body.classList.contains(THEME_UNRESOLVED_CLASS)).toBe(false);
    });

    test('commitGuessedTheme stops waiting and wears the guess', () => {
        gmailNotPaintedYet();
        mockMatchMedia(true);
        applyTheme('system');

        commitGuessedTheme();

        expect(document.body.classList.contains('force-dark')).toBe(true);
        expect(document.body.classList.contains(THEME_UNRESOLVED_CLASS)).toBe(false);
    });

    test('once the guess is committed, a later system apply does not hide the bar again', () => {
        gmailNotPaintedYet();
        mockMatchMedia(true);
        applyTheme('system');
        commitGuessedTheme();

        // The OS flips, or anything else re-applies 'system', and Gmail is
        // still unreadable. Nothing is left that would end a new wait.
        applyTheme('system');

        expect(document.body.classList.contains(THEME_UNRESOLVED_CLASS)).toBe(false);
    });

    test('once Gmail has been read, a momentary blank is not a new guess', () => {
        const map = gmailNotPaintedYet();
        mockMatchMedia(true);
        map.set(document.body, 'rgb(255, 255, 255)');
        applyTheme('system');

        map.set(document.body, 'transparent');
        applyTheme('system');

        expect(document.body.classList.contains(THEME_UNRESOLVED_CLASS)).toBe(false);
    });

    test("only a real reading is published as Gmail's theme", () => {
        const set = jest.fn();
        (globalThis as unknown as { chrome: unknown }).chrome = { storage: { local: { set } } };

        try {
            const map = gmailNotPaintedYet();
            mockMatchMedia(true);

            applyTheme('system');
            // A guess must not be shared as "this is Gmail's theme": the popup
            // and the welcome page fall back to the OS themselves when the key
            // is absent, and would have no way to tell a reading from a guess.
            expect(set).not.toHaveBeenCalled();

            map.set(document.body, 'rgb(32, 33, 36)');
            applyTheme('system');

            expect(set).toHaveBeenCalledWith({ [DETECTED_GMAIL_THEME_KEY]: 'dark' });
        } finally {
            delete (globalThis as unknown as { chrome?: unknown }).chrome;
        }
    });

    test('the watcher commits the guess when Gmail never becomes readable', () => {
        jest.useFakeTimers();
        gmailNotPaintedYet();
        mockMatchMedia(true);

        const stop = watchGmailTheme(() => 'system');
        applyTheme('system');
        expect(document.body.classList.contains(THEME_UNRESOLVED_CLASS)).toBe(true);

        // Halfway through the ladder there is still hope, so still no paint.
        jest.advanceTimersByTime(3000);
        expect(document.body.classList.contains(THEME_UNRESOLVED_CLASS)).toBe(true);

        // Out of chances. A bar that stays invisible looks broken, which is a
        // worse failure than a bar that is merely the wrong colour.
        jest.advanceTimersByTime(8000);
        expect(document.body.classList.contains(THEME_UNRESOLVED_CLASS)).toBe(false);
        expect(document.body.classList.contains('force-dark')).toBe(true);

        stop();
        jest.useRealTimers();
    });

    test('the watcher leaves no mark behind once Gmail paints', () => {
        jest.useFakeTimers();
        const map = gmailNotPaintedYet();
        mockMatchMedia(true);

        const stop = watchGmailTheme(() => 'system');
        applyTheme('system');
        expect(document.body.classList.contains(THEME_UNRESOLVED_CLASS)).toBe(true);

        map.set(document.body, 'rgb(255, 255, 255)');
        jest.advanceTimersByTime(300);

        expect(document.body.classList.contains('force-light')).toBe(true);
        expect(document.body.classList.contains(THEME_UNRESOLVED_CLASS)).toBe(false);

        // And the commit timer, firing later, must not undo anything.
        jest.advanceTimersByTime(11000);
        expect(document.body.classList.contains('force-light')).toBe(true);
        expect(document.body.classList.contains(THEME_UNRESOLVED_CLASS)).toBe(false);

        stop();
        jest.useRealTimers();
    });
});

// ---------------------------------------------------------------------------
// watchGmailTheme
// ---------------------------------------------------------------------------

describe('watchGmailTheme', () => {
    test('re-applies the theme when Gmail switches from light to dark', () => {
        jest.useFakeTimers();
        const map = new Map<Element, string>();
        map.set(document.body, 'rgb(255, 255, 255)');
        map.set(document.documentElement, 'rgba(0, 0, 0, 0)');
        mockComputedStyle(map);
        mockMatchMedia(false);

        const stop = watchGmailTheme(() => 'system');
        expect(document.body.classList.contains('force-light')).toBe(true);

        // Gmail repaints dark; the settling ladder picks it up.
        map.set(document.body, 'rgb(32, 33, 36)');
        jest.advanceTimersByTime(1000);

        expect(document.body.classList.contains('force-dark')).toBe(true);
        stop();
        jest.useRealTimers();
    });

    test('a late paint after the settle ladder is still picked up on load', () => {
        jest.useFakeTimers();
        const map = new Map<Element, string>();
        // Nothing readable yet: this is what a slow connection looks like.
        map.set(document.body, 'transparent');
        map.set(document.documentElement, 'transparent');
        mockComputedStyle(map);
        mockMatchMedia(true); // OS says dark, Gmail will say light

        Object.defineProperty(document, 'readyState', { value: 'loading', configurable: true });
        const stop = watchGmailTheme(() => 'system');

        // Ladder runs out with Gmail still unpainted.
        jest.advanceTimersByTime(11000);

        // Gmail finally paints a light surface, via a stylesheet rather than an
        // attribute the observer watches.
        map.set(document.body, 'rgb(248, 250, 253)');
        window.dispatchEvent(new Event('load'));

        expect(document.body.classList.contains('force-light')).toBe(true);
        stop();
        jest.useRealTimers();
    });

    test('a stylesheet arriving after the ladder has expired still flips the theme', async () => {
        // This is the gap the ladder alone could not cover: Gmail's background
        // usually comes from a stylesheet, and a stylesheet loading changes no
        // attribute on <html> or <body>, so the attribute observer never fires.
        // On a slow connection that stylesheet lands after 10 seconds.
        jest.useFakeTimers();
        const map = new Map<Element, string>();
        map.set(document.body, 'rgb(255, 255, 255)');
        map.set(document.documentElement, 'rgba(0, 0, 0, 0)');
        mockComputedStyle(map);
        mockMatchMedia(false);

        const stop = watchGmailTheme(() => 'system');
        expect(document.body.classList.contains('force-light')).toBe(true);

        // Ladder fully spent. Drain the observer callback our own class write
        // queued, so the assertion below is about the stylesheet and nothing else.
        await microtasks();
        jest.advanceTimersByTime(20_000);
        await microtasks();
        jest.advanceTimersByTime(200);
        expect(document.body.classList.contains('force-light')).toBe(true);

        // Gmail's dark stylesheet finally lands.
        map.set(document.body, 'rgb(32, 33, 36)');
        document.head.appendChild(document.createElement('style'));

        // MutationObserver callbacks are microtasks; then the debounce fires.
        await microtasks();
        jest.advanceTimersByTime(200);

        expect(document.body.classList.contains('force-dark')).toBe(true);
        stop();
        jest.useRealTimers();
    });

    test('ignores head churn that is not a stylesheet', async () => {
        jest.useFakeTimers();
        const map = new Map<Element, string>();
        map.set(document.body, 'rgb(255, 255, 255)');
        map.set(document.documentElement, 'rgba(0, 0, 0, 0)');
        mockComputedStyle(map);
        mockMatchMedia(false);

        const stop = watchGmailTheme(() => 'system');
        await microtasks();
        jest.advanceTimersByTime(20_000);
        await microtasks();
        jest.advanceTimersByTime(200);

        // Gmail rewrites <head> constantly. A <meta> is not a repaint.
        map.set(document.body, 'rgb(32, 33, 36)');
        document.head.appendChild(document.createElement('meta'));
        await microtasks();
        jest.advanceTimersByTime(200);

        expect(document.body.classList.contains('force-light')).toBe(true);
        stop();
        jest.useRealTimers();
    });

    test('re-checks when a background tab becomes visible', async () => {
        jest.useFakeTimers();
        const map = new Map<Element, string>();
        map.set(document.body, 'rgb(255, 255, 255)');
        map.set(document.documentElement, 'rgba(0, 0, 0, 0)');
        mockComputedStyle(map);
        mockMatchMedia(false);

        const stop = watchGmailTheme(() => 'system');
        await microtasks();
        jest.advanceTimersByTime(20_000);
        await microtasks();
        jest.advanceTimersByTime(200);

        map.set(document.body, 'rgb(32, 33, 36)');
        Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        await microtasks();
        jest.advanceTimersByTime(200);

        expect(document.body.classList.contains('force-dark')).toBe(true);
        stop();
        jest.useRealTimers();
    });

    test('teardown stops every source, including a pending debounce', async () => {
        jest.useFakeTimers();
        const map = new Map<Element, string>();
        map.set(document.body, 'rgb(255, 255, 255)');
        map.set(document.documentElement, 'rgba(0, 0, 0, 0)');
        mockComputedStyle(map);
        mockMatchMedia(false);

        const stop = watchGmailTheme(() => 'system');
        map.set(document.body, 'rgb(32, 33, 36)');
        document.head.appendChild(document.createElement('style'));
        await microtasks();

        // Stop between the observer firing and the debounce elapsing.
        stop();
        jest.advanceTimersByTime(20_000);

        expect(document.body.classList.contains('force-light')).toBe(true);
        jest.useRealTimers();
    });

    test('leaves an explicit light/dark preference alone', () => {
        jest.useFakeTimers();
        const map = new Map<Element, string>();
        map.set(document.body, 'rgb(32, 33, 36)');
        map.set(document.documentElement, 'rgba(0, 0, 0, 0)');
        mockComputedStyle(map);
        mockMatchMedia(false);

        document.body.classList.add('force-light');
        const stop = watchGmailTheme(() => 'light');
        jest.advanceTimersByTime(6000);

        expect(document.body.classList.contains('force-light')).toBe(true);
        expect(document.body.classList.contains('force-dark')).toBe(false);
        stop();
        jest.useRealTimers();
    });
});

// ---------------------------------------------------------------------------
// The bar takes Gmail's own surface colour (requested 2026-12-01)
// ---------------------------------------------------------------------------

describe('matchBarToGmailSurface', () => {
    const DARK_TEXT = { '--gmail-tab-text': '#9aa0a6', '--gmail-add-btn-text': '#9aa0a6' };
    const LIGHT_TEXT = { '--gmail-tab-text': '#5f6368', '--gmail-add-btn-text': '#5f6368' };
    const realGetComputedStyle = window.getComputedStyle;

    /** surface > wrapper (transparent) > bar, with controlled computed styles. */
    function setup(
        surface: { backgroundColor: string; backgroundImage?: string },
        text: Record<string, string>,
        bodyBackground = 'rgb(255, 255, 255)'
    ): HTMLElement {
        document.body.innerHTML = '';
        document.body.className = '';
        const surfaceEl = document.createElement('div');
        const wrapper = document.createElement('div');
        const bar = document.createElement('div');
        bar.className = 'gmail-tabs-bar';
        wrapper.appendChild(bar);
        surfaceEl.appendChild(wrapper);
        document.body.appendChild(surfaceEl);
        const styles = new Map<Element, Partial<CSSStyleDeclaration>>([
            [
                surfaceEl,
                { backgroundColor: surface.backgroundColor, backgroundImage: surface.backgroundImage ?? 'none' },
            ],
            [wrapper, { backgroundColor: 'rgba(0, 0, 0, 0)', backgroundImage: 'none' }],
            [document.body, { backgroundColor: bodyBackground, backgroundImage: 'none' }],
        ]);
        window.getComputedStyle = jest.fn((el: Element) => {
            if (el === bar) return { getPropertyValue: (name: string) => text[name] ?? '' } as CSSStyleDeclaration;
            return (styles.get(el) ?? { backgroundColor: '', backgroundImage: 'none' }) as CSSStyleDeclaration;
        });
        return bar;
    }

    afterEach(() => {
        window.getComputedStyle = realGetComputedStyle;
    });

    test("takes Gmail's dark surface when the dark text still reads on it", () => {
        const bar = setup({ backgroundColor: 'rgb(31, 31, 31)' }, DARK_TEXT);
        matchBarToGmailSurface(bar);
        expect(bar.style.getPropertyValue('--gmail-tabs-bg')).toBe('rgb(31, 31, 31)');
    });

    test("takes Gmail's light surface in the light theme", () => {
        const bar = setup({ backgroundColor: 'rgb(248, 250, 253)' }, LIGHT_TEXT);
        matchBarToGmailSurface(bar);
        expect(bar.style.getPropertyValue('--gmail-tabs-bg')).toBe('rgb(248, 250, 253)');
    });

    test('keeps the token when the text would not reach AA (a dark theme over a light Gmail)', () => {
        const bar = setup({ backgroundColor: 'rgb(255, 255, 255)' }, DARK_TEXT);
        matchBarToGmailSurface(bar);
        expect(bar.style.getPropertyValue('--gmail-tabs-bg')).toBe('');
    });

    test('keeps the token over a background image', () => {
        const bar = setup({ backgroundColor: 'rgb(31, 31, 31)', backgroundImage: 'url(theme.jpg)' }, DARK_TEXT);
        matchBarToGmailSurface(bar);
        expect(bar.style.getPropertyValue('--gmail-tabs-bg')).toBe('');
    });

    // Gmail's own Dark theme, as measured on 2026-12-03: a translucent grey
    // over a near-black body. The bar must take the blend, rgb(44, 44, 44),
    // which is what the eye sees around it, not keep #202124.
    test("blends Gmail's translucent dark surface over the layer beneath it", () => {
        const bar = setup({ backgroundColor: 'rgba(51, 51, 51, 0.8)' }, DARK_TEXT, 'rgb(17, 17, 17)');
        matchBarToGmailSurface(bar);
        expect(bar.style.getPropertyValue('--gmail-tabs-bg')).toBe('rgb(44, 44, 44)');
    });

    test('keeps the token when nothing opaque lies under a translucent surface', () => {
        const bar = setup({ backgroundColor: 'rgba(31, 31, 31, 0.6)' }, DARK_TEXT, 'rgba(0, 0, 0, 0)');
        matchBarToGmailSurface(bar);
        expect(bar.style.getPropertyValue('--gmail-tabs-bg')).toBe('');
    });

    test('keeps the token when the blend is too light for the text', () => {
        const bar = setup({ backgroundColor: 'rgba(31, 31, 31, 0.6)' }, DARK_TEXT, 'rgb(255, 255, 255)');
        matchBarToGmailSurface(bar);
        expect(bar.style.getPropertyValue('--gmail-tabs-bg')).toBe('');
    });

    test('samples nothing while the theme is still a guess, and drops an earlier sample', () => {
        const bar = setup({ backgroundColor: 'rgb(31, 31, 31)' }, DARK_TEXT);
        bar.style.setProperty('--gmail-tabs-bg', 'rgb(1, 2, 3)');
        document.body.classList.add(THEME_UNRESOLVED_CLASS);
        matchBarToGmailSurface(bar);
        expect(bar.style.getPropertyValue('--gmail-tabs-bg')).toBe('');
    });
});

describe('watchGmailTheme re-samples the bar when the user picked a theme', () => {
    const realGetComputedStyle = window.getComputedStyle;
    afterEach(() => {
        window.getComputedStyle = realGetComputedStyle;
        document.body.innerHTML = '';
        document.body.className = '';
    });

    test('a Gmail theme change reaches the bar in forced dark mode, without re-applying the theme', () => {
        document.body.className = 'force-dark';
        const bar = document.createElement('div');
        bar.className = 'gmail-tabs-bar';
        document.body.appendChild(bar);
        window.getComputedStyle = jest.fn((el: Element) => {
            if (el === bar) return { getPropertyValue: () => '#9aa0a6' } as unknown as CSSStyleDeclaration;
            if (el === document.body)
                return { backgroundColor: 'rgb(17, 17, 17)', backgroundImage: 'none' } as CSSStyleDeclaration;
            return { backgroundColor: '', backgroundImage: 'none' } as CSSStyleDeclaration;
        });

        const stop = watchGmailTheme(() => 'dark');

        expect(bar.style.getPropertyValue('--gmail-tabs-bg')).toBe('rgb(17, 17, 17)');
        // The user's choice stands: no switch to what Gmail shows.
        expect(document.body.classList.contains('force-dark')).toBe(true);
        stop();
    });
});

// ---------------------------------------------------------------------------
// Photo themes (2026-12-03): Gmail's text decides the theme, and the stack
// under the bar, not its ancestors, holds the photo.
// ---------------------------------------------------------------------------

describe('photo themes', () => {
    const realGetComputedStyle = window.getComputedStyle;
    const realElementsFromPoint = (document as any).elementsFromPoint;

    type Style = Partial<CSSStyleDeclaration> & { getPropertyValue?: (n: string) => string };

    function build(gmailText: string, theme: 'force-light' | 'force-dark') {
        document.body.innerHTML = '';
        document.body.className = theme;
        const main = document.createElement('div');
        main.setAttribute('role', 'main');
        main.innerHTML = '<table><tbody><tr role="row"><td><span id="sender">Alice</span></td></tr></tbody></table>';
        const bar = document.createElement('div');
        bar.className = 'gmail-tabs-bar';
        main.appendChild(bar);
        document.body.appendChild(main);
        bar.getBoundingClientRect = () =>
            ({
                top: 112,
                bottom: 177,
                left: 324,
                right: 1800,
                height: 65,
                width: 1476,
                x: 324,
                y: 112,
                toJSON: () => ({}),
            }) as DOMRect;
        const styles = new Map<Element, Style>();
        styles.set(document.getElementById('sender')!, { color: gmailText });
        styles.set(document.body, { backgroundColor: 'rgb(68, 68, 68)', backgroundImage: 'none' });
        const text = theme === 'force-dark' ? '#9aa0a6' : '#5f6368';
        styles.set(bar, { getPropertyValue: (n: string) => (n.startsWith('--gmail-') ? text : '') });
        window.getComputedStyle = jest.fn(
            (el: Element) =>
                (styles.get(el) ?? {
                    backgroundColor: 'rgba(0, 0, 0, 0)',
                    backgroundImage: 'none',
                    color: '',
                }) as CSSStyleDeclaration
        );
        const layer = (bg: string, image = 'none'): HTMLElement => {
            const el = document.createElement('div');
            styles.set(el, { backgroundColor: bg, backgroundImage: image });
            return el;
        };
        const stack = (...below: Element[]) => {
            (document as any).elementsFromPoint = jest.fn(() => [bar, ...below]);
        };
        return { bar, layer, stack };
    }

    afterEach(() => {
        window.getComputedStyle = realGetComputedStyle;
        (document as any).elementsFromPoint = realElementsFromPoint;
        document.body.innerHTML = '';
        document.body.className = '';
    });

    test("Gmail's dark text means a light theme, whatever the body is painted", () => {
        build('rgb(32, 33, 36)', 'force-light');
        expect(detectGmailTheme()).toBe('light');
    });

    test("Gmail's light text means a dark theme", () => {
        build('rgba(255, 255, 255, 0.7)', 'force-dark');
        expect(detectGmailTheme()).toBe('dark');
    });

    test('over a photo with a light card, the bar lets the card show through', () => {
        const { bar, layer, stack } = build('rgb(32, 33, 36)', 'force-light');
        stack(
            layer('rgba(0, 0, 0, 0)'),
            layer('rgba(255, 255, 255, 0.8)'),
            layer('rgba(0, 0, 0, 0)', 'url("photo.jpg")')
        );
        matchBarToGmailSurface(bar);
        expect(bar.style.getPropertyValue('--gmail-tabs-bg')).toBe('transparent');
    });

    test('keeps the token over a photo when the bar is in the other theme', () => {
        const { bar, layer, stack } = build('rgb(32, 33, 36)', 'force-dark');
        stack(layer('rgba(255, 255, 255, 0.8)'), layer('rgba(0, 0, 0, 0)', 'url("photo.jpg")'));
        matchBarToGmailSurface(bar);
        expect(bar.style.getPropertyValue('--gmail-tabs-bg')).toBe('');
    });

    test('keeps the token over a photo with no card to speak of', () => {
        const { bar, layer, stack } = build('rgb(32, 33, 36)', 'force-light');
        stack(layer('rgba(255, 255, 255, 0.3)'), layer('rgba(0, 0, 0, 0)', 'url("photo.jpg")'));
        matchBarToGmailSurface(bar);
        expect(bar.style.getPropertyValue('--gmail-tabs-bg')).toBe('');
    });

    test('blends the stack under the bar in the Dark theme', () => {
        const { bar, layer, stack } = build('rgba(255, 255, 255, 0.7)', 'force-dark');
        stack(layer('rgba(51, 51, 51, 0.8)'), layer('rgb(17, 17, 17)'));
        matchBarToGmailSurface(bar);
        expect(bar.style.getPropertyValue('--gmail-tabs-bg')).toBe('rgb(44, 44, 44)');
    });

    test('ignores whatever sits on top of the bar, such as a dialog scrim', () => {
        const { bar, layer } = build('rgb(32, 33, 36)', 'force-light');
        const scrim = layer('rgba(0, 0, 0, 0.32)');
        const white = layer('rgb(255, 255, 255)');
        (document as any).elementsFromPoint = jest.fn(() => [scrim, bar, white]);
        matchBarToGmailSurface(bar);
        expect(bar.style.getPropertyValue('--gmail-tabs-bg')).toBe('rgb(255, 255, 255)');
    });
});
