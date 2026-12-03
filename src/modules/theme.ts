// SPDX-License-Identifier: AGPL-3.0-only
/**
 * theme.ts
 *
 * Theme management for Gmail Labels as Tabs.
 * Controls force-dark / force-light CSS class application.
 *
 * The source of truth for 'system' mode is *Gmail's own* rendered theme, not
 * the OS media query. Gmail's theme is an account setting, so a user on a dark
 * desktop can be reading a light Gmail; matching the OS there makes the tab bar
 * stand out instead of blending in. The OS query is a last resort, used only
 * when Gmail's background cannot be read yet (very early injection).
 */

export type ThemeMode = 'system' | 'light' | 'dark';

/** A theme actually rendered on screen — 'system' resolves to one of these. */
export type ResolvedTheme = 'light' | 'dark';

import { MAIN_CONTENT_SELECTOR, TOOLBAR_SELECTORS } from '../utils/selectors';
import { ignoreChromeError } from './extensionContext';

// Gmail dark mode background colors (and close variants)
const GMAIL_DARK_BG_COLORS = [
    'rgb(32, 33, 36)', // Standard Gmail dark
    'rgb(26, 26, 26)', // Alternate dark
    'rgb(41, 42, 45)', // Slightly lighter dark variant
];

// Luminance bands (0-255). The gap between them is deliberately left
// undecided so a mid-grey surface falls through to the next candidate
// element rather than guessing wrong.
const DARK_LUMINANCE_MAX = 110;
const LIGHT_LUMINANCE_MIN = 140;

/** Key under which the last detected Gmail theme is shared with other pages. */
export const DETECTED_GMAIL_THEME_KEY = 'detectedGmailTheme';

/**
 * On <body> while 'system' mode is still guessing.
 *
 * Gmail paints its own background well after the content script runs, so for
 * the first few hundred milliseconds `detectGmailTheme()` returns null and the
 * only answer available is the OS preference. That answer is frequently wrong:
 * a dark desktop reading a light Gmail is the configuration this module exists
 * for. The old behaviour was to paint the guess, which on a dark desktop meant
 * a black slab appearing above a light inbox and then turning white a moment
 * later.
 *
 * So the guess is marked, and toolbar.css gives the bar no background at all
 * while the mark is present. An unknown theme is drawn as nothing rather than
 * as a colour we are about to contradict. Everything else keeps the guessed
 * values, so the tabs are readable the moment they render.
 *
 * The mark is removed as soon as Gmail's theme can be read, and by
 * `commitGuessedTheme()` if it never can.
 */
export const THEME_UNRESOLVED_CLASS = 'theme-unresolved';

/**
 * Set once the guessing is over: Gmail's theme has been read at least once,
 * or the ladder ran out and committed the guess. After that a null detection
 * is a momentary blank (a repaint, a stylesheet swap), not the start of a new
 * wait, and nothing is left that would end one. Re-marking the bar then left
 * it transparent for the life of the tab.
 */
let themeSettled = false;

/** Forget that the theme was ever settled. Tests use this; nothing else should. */
export function resetThemeStateForTests(): void {
    themeSettled = false;
}

/**
 * Read Gmail's rendered theme from the page itself.
 *
 * Returns `null` — not a guess — when no candidate element has a readable,
 * non-transparent background yet. Callers decide what to do with "unknown":
 * the watcher re-checks, `applyTheme` falls back to the OS query.
 */
export function detectGmailTheme(): ResolvedTheme | null {
    // Pass 0: the colour Gmail writes its own text in. Backgrounds cannot tell
    // a photo theme apart: measured 2026-12-03, a photo theme paints <body>
    // rgb(68, 68, 68) behind a light card with dark text, which the background
    // passes read as dark. The text is unambiguous: rgb(32, 33, 36) in the
    // Default and light photo themes, rgba(255, 255, 255, 0.7) in Dark.
    const fromText = themeFromGmailText();
    if (fromText) return fromText;

    const candidates: Element[] = [document.body, document.documentElement];
    const mainContent = document.querySelector(MAIN_CONTENT_SELECTOR);
    if (mainContent) candidates.push(mainContent);

    const backgrounds = candidates
        .filter((el): el is Element => !!el)
        .map((el) => getComputedStyle(el).backgroundColor)
        .filter((bg) => !!bg && !isTransparent(bg));

    // Pass 1: an exact Gmail dark surface anywhere is conclusive. Gmail keeps a
    // light <body> in some dark layouts, so this must beat the luminance pass.
    if (backgrounds.some((bg) => GMAIL_DARK_BG_COLORS.includes(bg))) return 'dark';

    // Pass 2: judge by perceived luminance, nearest surface first.
    for (const bg of backgrounds) {
        const luminance = parseLuminance(bg);
        if (luminance === null) continue;
        if (luminance < DARK_LUMINANCE_MAX) return 'dark';
        if (luminance > LIGHT_LUMINANCE_MIN) return 'light';
    }

    return null;
}

/** Relative luminance above which Gmail's text is light, so the theme is dark. */
const LIGHT_TEXT_MIN = 0.5;
/** Relative luminance below which Gmail's text is dark, so the theme is light. */
const DARK_TEXT_MAX = 0.2;

/**
 * The theme Gmail's own text implies, or null when no text can be read.
 * Reads a message row in the view on screen first, then the toolbar, through
 * ARIA and the selector registry only. Alpha is ignored: what matters is
 * whether the text is light or dark, not how strongly it is drawn.
 */
function themeFromGmailText(): ResolvedTheme | null {
    const main = document.querySelector('[role="main"]');
    const containers: Element[] = [];
    const row = main?.querySelector('tr[role="row"]');
    if (row) containers.push(row);
    for (const sel of TOOLBAR_SELECTORS) {
        const toolbar = (main ?? document).querySelector(sel);
        if (toolbar) containers.push(toolbar);
    }
    for (const container of containers) {
        const leaves = Array.from(container.querySelectorAll('span, div')).slice(0, 60);
        const leaf = leaves.find((el) => el.children.length === 0 && (el.textContent ?? '').trim().length > 0);
        if (!leaf) continue;
        const color = parseColor(getComputedStyle(leaf).color ?? '');
        if (!color || color.a === 0) continue;
        const luminance = relativeLuminance(color);
        if (luminance > LIGHT_TEXT_MIN) return 'dark';
        if (luminance < DARK_TEXT_MAX) return 'light';
    }
    return null;
}

/**
 * Resolve 'system' to a concrete theme: Gmail's own theme when it can be read,
 * the OS preference only as a fallback.
 */
export function resolveSystemTheme(): ResolvedTheme {
    const detected = detectGmailTheme();
    if (detected) return detected;
    return prefersDarkOS() ? 'dark' : 'light';
}

/** True when the string is a fully transparent / absent color. */
function isTransparent(color: string): boolean {
    const normalized = color.replace(/\s/g, '').toLowerCase();
    return normalized === 'transparent' || normalized === 'rgba(0,0,0,0)';
}

/** True when the OS asks for dark. Safe when matchMedia is unavailable. */
function prefersDarkOS(): boolean {
    try {
        return window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch {
        return false;
    }
}

/**
 * Parse an rgb/rgba string and return approximate luminance (0-255).
 * Returns null if the color string can't be parsed.
 */
function parseLuminance(color: string): number | null {
    const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (!match) return null;
    const r = parseInt(match[1], 10);
    const g = parseInt(match[2], 10);
    const b = parseInt(match[3], 10);
    // Perceived luminance (ITU-R BT.709)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast a tab's text needs against the bar (AA, normal text). */
const MIN_BAR_TEXT_CONTRAST = 4.5;

/** The text colours that sit directly on the bar, as toolbar.css names them. */
const BAR_TEXT_TOKENS = ['--gmail-tab-text', '--gmail-add-btn-text'];

/** Parse `#rgb`, `#rrggbb`, `rgb()` or `rgba()` into channels and alpha, or null. */
function parseColor(color: string): { r: number; g: number; b: number; a: number } | null {
    const value = color.trim().toLowerCase();
    const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
    if (hex) {
        const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
        return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 };
    }
    const rgb = value.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)$/);
    if (!rgb) return null;
    const alpha = rgb[4] === undefined ? 1 : rgb[4].endsWith('%') ? parseFloat(rgb[4]) / 100 : parseFloat(rgb[4]);
    return { r: +rgb[1], g: +rgb[2], b: +rgb[3], a: alpha };
}

/** WCAG relative luminance of an opaque colour (0 to 1). */
function relativeLuminance({ r, g, b }: { r: number; g: number; b: number }): number {
    const lin = (c: number): number => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }): number {
    const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

/**
 * Paint the bar in the colour Gmail is painting behind it.
 *
 * The bar's own background is a token per theme (#202124 in dark), and Gmail's
 * dark surfaces are not that colour, so the bar read as a slab of a slightly
 * different grey (reported 2026-12-01). So the bar takes the colour Gmail
 * paints under it, read from the stack of elements at the bar's right end
 * (the bar's ancestors when it is off screen), set as an inline
 * `--gmail-tabs-bg` on the bar, which only the bar reads. Over a photo theme
 * the bar goes transparent instead, so Gmail's own translucent card shows
 * through it, under the conditions written out below.
 *
 * Only when that is safe. The tabs' text colours come from the stylesheet and
 * were checked against the token; a sampled colour is used only if every text
 * colour on the bar still reaches AA against it, which also rejects a surface
 * of the opposite lightness (a dark theme chosen over a light Gmail). A
 * translucent layer is blended over the layers beneath it, down to the first
 * opaque one.
 * While the theme is still a guess nothing is sampled, and the bar stays
 * transparent as before (ADR-020).
 */
export function matchBarToGmailSurface(bar: HTMLElement): void {
    bar.style.removeProperty('--gmail-tabs-bg');
    if (document.body.classList.contains(THEME_UNRESOLVED_CLASS)) return;

    const sample = sampleUnderBar(bar) ?? sampleAncestors(bar);
    if (!sample) return;

    const barStyle = getComputedStyle(bar);
    const textColors = BAR_TEXT_TOKENS.map((token) => parseColor(barStyle.getPropertyValue(token)));
    const readable = (surface: { r: number; g: number; b: number }): boolean =>
        textColors.every((text) => !!text && contrastRatio(text, surface) >= MIN_BAR_TEXT_CONTRAST);

    if (sample.image) {
        // A photo theme. Gmail lays a translucent card over the photo and
        // writes on the card; the bar can only blend in by letting the same
        // card show through. Only when the card is substantial, our text reads
        // on it over a mid-grey photo, and Gmail's text says the same theme as
        // the bar is in, since a photo can be any colour.
        const coverage = 1 - sample.layers.reduce((clear, layer) => clear * (1 - layer.a), 1);
        if (coverage < MIN_CARD_COVERAGE) return;
        const overMidGrey = composite([...sample.layers, { r: 128, g: 128, b: 128, a: 1 }]);
        const resolved: ResolvedTheme = document.body.classList.contains('force-dark') ? 'dark' : 'light';
        if (themeFromGmailText() !== resolved || !readable(overMidGrey)) return;
        bar.style.setProperty('--gmail-tabs-bg', 'transparent');
        return;
    }

    const surface = composite(sample.layers);
    if (!readable(surface)) return;
    bar.style.setProperty('--gmail-tabs-bg', `rgb(${surface.r}, ${surface.g}, ${surface.b})`);
}

type Rgba = { r: number; g: number; b: number; a: number };

/** How much of a photo a card must hide before the bar lets it show through. */
const MIN_CARD_COVERAGE = 0.6;

/** Blend layers, topmost first, down to the last one, which must be opaque. */
function composite(layers: Rgba[]): { r: number; g: number; b: number } {
    return layers.reduceRight((under, over) => ({
        r: Math.round(over.r * over.a + under.r * (1 - over.a)),
        g: Math.round(over.g * over.a + under.g * (1 - over.a)),
        b: Math.round(over.b * over.a + under.b * (1 - over.a)),
        a: 1,
    }));
}

/** True for an element that paints a picture rather than a colour. */
function paintsImage(el: Element, style: CSSStyleDeclaration): boolean {
    return /url\(/.test(style.backgroundImage ?? '') || /^(IMG|VIDEO|CANVAS|PICTURE)$/.test(el.tagName);
}

/**
 * Everything painted under the bar's right end, topmost first, down to the
 * first opaque colour or the first picture. Gmail's photo sits in a layer of
 * its own, not in the bar's ancestors (measured 2026-12-03), so only the
 * stack at a point sees it. Null when the bar is off screen or the browser
 * cannot answer, and the caller falls back to the ancestors.
 */
function sampleUnderBar(bar: HTMLElement): { layers: Rgba[]; image: boolean } | null {
    if (typeof document.elementsFromPoint !== 'function') return null;
    const rect = bar.getBoundingClientRect();
    if (rect.height <= 0 || rect.bottom <= 0 || rect.top >= window.innerHeight) return null;
    const stack = document.elementsFromPoint(Math.max(rect.left, rect.right - 8), rect.top + rect.height / 2);
    const start = stack.findIndex((el) => el === bar || bar.contains(el));
    if (start === -1) return null;
    return collectLayers(stack.slice(start).filter((el) => el !== bar && !bar.contains(el)));
}

/** The bar's ancestors as a stack, nearest first: the fallback when there is no point to sample. */
function sampleAncestors(bar: HTMLElement): { layers: Rgba[]; image: boolean } | null {
    const chain: Element[] = [];
    for (let el = bar.parentElement; el && el !== document.documentElement; el = el.parentElement) chain.push(el);
    return collectLayers(chain);
}

function collectLayers(elements: Element[]): { layers: Rgba[]; image: boolean } | null {
    const layers: Rgba[] = [];
    for (const el of elements) {
        const style = getComputedStyle(el);
        if (paintsImage(el, style)) return { layers, image: true };
        if (isTransparent(style.backgroundColor ?? '')) continue;
        const parsed = parseColor(style.backgroundColor);
        if (!parsed) return null;
        layers.push(parsed);
        if (parsed.a >= 1) return { layers, image: false };
    }
    return null;
}

/**
 * Share the detected Gmail theme with the extension's other pages (the options
 * page has no Gmail DOM to sample, so it mirrors this value in 'system' mode).
 * Best-effort: never throws, never blocks rendering.
 */
export function publishDetectedTheme(theme: ResolvedTheme): void {
    try {
        // The try/catch alone was not enough: an orphaned context rejects
        // rather than throws, so the failure this comment claimed to handle
        // was escaping as an unhandled rejection.
        ignoreChromeError(chrome?.storage?.local?.set({ [DETECTED_GMAIL_THEME_KEY]: theme }));
    } catch {
        // Storage unavailable (context invalidated, or unit test): ignore.
    }
}

/**
 * Apply the selected theme by toggling CSS classes on document.body.
 * - 'light'  → force-light (overrides any dark media query)
 * - 'dark'   → force-dark
 * - 'system' → match Gmail's own rendered theme
 */
export function applyTheme(theme: ThemeMode): void {
    document.body.classList.remove('force-dark', 'force-light');

    let resolved: ResolvedTheme;
    let guessing = false;

    if (theme === 'dark' || theme === 'light') {
        // The user named a theme. There is nothing to be unsure about.
        resolved = theme;
    } else {
        const detected = detectGmailTheme();
        if (detected) {
            resolved = detected;
            themeSettled = true;
            // Only a real reading is published. The other pages fall back to
            // the OS themselves when this key is absent, so publishing a guess
            // would have told them "this is Gmail's theme" about a value that
            // never came from Gmail.
            publishDetectedTheme(resolved);
        } else {
            resolved = prefersDarkOS() ? 'dark' : 'light';
            guessing = !themeSettled;
        }
    }

    document.body.classList.add(resolved === 'dark' ? 'force-dark' : 'force-light');
    document.body.classList.toggle(THEME_UNRESOLVED_CLASS, guessing);
    rematchBar();
}

/** Re-sample Gmail's surface for the bar, if the bar is on the page. */
function rematchBar(): void {
    const bar = document.querySelector<HTMLElement>('.gmail-tabs-bar');
    if (bar) matchBarToGmailSurface(bar);
}

/**
 * Stop waiting: draw the guess.
 *
 * Called when every source of a real answer has been exhausted. Without it a
 * page whose background is never readable would leave the bar transparent for
 * the life of the tab, which is a worse failure than a wrong colour because it
 * looks like the extension is broken rather than merely mistaken.
 */
export function commitGuessedTheme(): void {
    themeSettled = true;
    document.body.classList.remove(THEME_UNRESOLVED_CLASS);
    rematchBar();
}

/**
 * Set up a listener for OS-level theme changes so that 'system' mode
 * auto-updates when the user toggles OS dark mode.
 */
export function listenForSystemThemeChanges(getCurrentTheme: () => ThemeMode): () => void {
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (): void => {
        if (getCurrentTheme() === 'system') {
            applyTheme('system');
        }
    };
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
}

// Gmail paints its real background well after injection, and the user can flip
// the Gmail theme without a reload, so 'system' mode re-checks on a short
// settling ladder and then on anything that could repaint the page.
//
// The ladder always runs all five steps. Stopping early once two consecutive
// detections agree was considered and rejected: five timers over ten seconds
// cost nothing measurable, and an early stop trades real robustness on a slow
// connection for an imaginary saving. See ADR-015.
const SETTLE_DELAYS_MS = [250, 750, 2000, 5000, 10000];

/** Extra samples of the surface after Gmail's theme changes, while it finishes repainting. */
const SURFACE_FOLLOW_UP_MS = [150, 500, 1000, 2000, 4000];

/** Debounce for observer-driven re-checks, so a burst of DOM churn costs one check. */
const RECHECK_DEBOUNCE_MS = 150;

/**
 * Keep 'system' mode in step with Gmail's own theme.
 *
 * Three sources, because no one of them is sufficient:
 *
 *  - a settling ladder, for the common case where Gmail simply has not painted
 *    yet when the content script runs;
 *  - attribute mutations on <html> and <body>, for a theme switch that Gmail
 *    applies by swapping a class;
 *  - stylesheet arrivals in <head>, because Gmail's background usually comes
 *    from a stylesheet, and a stylesheet loading changes no attribute the
 *    observer above would ever see. On a slow connection that stylesheet can
 *    land after the ladder has run out.
 *
 * Plus `load`, and `visibilitychange` for a tab that was restored from the
 * background and only painted when it was shown.
 *
 * Returns a teardown function (used by tests; the content script runs for the
 * life of the tab).
 */
export function watchGmailTheme(getCurrentTheme: () => ThemeMode): () => void {
    let lastResolved: ResolvedTheme | null = null;
    let everDetected = false;
    let disposed = false;

    // What the bar is matched against. Default to a photo theme keeps Gmail
    // light, so the theme alone does not change, but the surface does.
    let lastSurface: string | null = null;
    const check = (): void => {
        if (disposed) return;
        const detected = detectGmailTheme();
        if (!detected) return;
        everDetected = true;
        const surface = `${detected}|${getComputedStyle(document.body).backgroundColor}`;
        if (detected === lastResolved && surface === lastSurface) return;
        lastSurface = surface;
        // Gmail repaints a new theme in stages, and the last stage can arrive
        // with nothing this watcher observes (measured 2026-12-03: the bar was
        // sampled once against a half-painted Dark theme and kept #202124). So
        // a change is followed by a few more samples while it settles.
        for (const ms of SURFACE_FOLLOW_UP_MS) timers.push(setTimeout(() => !disposed && rematchBar(), ms));
        if (detected === lastResolved) {
            rematchBar();
            return;
        }
        lastResolved = detected;
        // A Gmail theme change moves the surface behind the bar even when the
        // user picked the bar's theme, so the colour is sampled again either way.
        if (getCurrentTheme() === 'system') applyTheme('system');
        else rematchBar();
    };

    const timers = SETTLE_DELAYS_MS.map((ms) => setTimeout(check, ms));

    // The ladder is the last thing that can turn a guess into an answer. When
    // it runs out having never read Gmail's background, the bar stops waiting
    // and wears the guess, rather than staying invisible forever.
    timers.push(
        setTimeout(
            () => {
                if (disposed || everDetected) return;
                if (getCurrentTheme() !== 'system') return;
                commitGuessedTheme();
            },
            SETTLE_DELAYS_MS[SETTLE_DELAYS_MS.length - 1]
        )
    );

    let scheduled: ReturnType<typeof setTimeout> | null = null;
    const scheduleCheck = (): void => {
        if (scheduled !== null || disposed) return;
        scheduled = setTimeout(() => {
            scheduled = null;
            check();
        }, RECHECK_DEBOUNCE_MS);
    };

    // Note: applying a theme rewrites body's class list, which this observer
    // watches, so every change we make schedules one more check. That is
    // deliberate rather than guarded: the check is idempotent and returns
    // immediately when the detected theme already matches, so the loop settles
    // after exactly one extra pass. Suppressing it would need shared mutable
    // state between the writer and the observer for no measurable gain.
    const attributeObserver = new MutationObserver(scheduleCheck);
    const attributeOptions: MutationObserverInit = { attributes: true, attributeFilter: ['class', 'style'] };
    attributeObserver.observe(document.documentElement, attributeOptions);
    if (document.body) attributeObserver.observe(document.body, attributeOptions);

    // Gmail churns <head> constantly, so only a stylesheet is worth a re-check.
    const isStyleNode = (node: Node): boolean =>
        node.nodeType === Node.ELEMENT_NODE &&
        ((node as Element).tagName === 'STYLE' || (node as Element).tagName === 'LINK');

    // A stylesheet arriving, and also one rewritten or switched in place:
    // Gmail can change a theme by editing a <style> it already has, or a
    // <link>'s href, and neither adds a node.
    const styleObserver = new MutationObserver((records) => {
        for (const record of records) {
            const target = record.target.nodeType === Node.ELEMENT_NODE ? record.target : record.target.parentNode;
            if (
                Array.from(record.addedNodes).some(isStyleNode) ||
                (record.type !== 'childList' && !!target && isStyleNode(target)) ||
                (record.type === 'childList' && !!target && isStyleNode(target))
            ) {
                scheduleCheck();
                return;
            }
        }
    });
    if (document.head) {
        styleObserver.observe(document.head, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeFilter: ['href', 'media', 'disabled'],
        });
    }

    // On a slow connection Gmail can still be painting when the ladder runs
    // out, and its background often arrives via a stylesheet rather than an
    // attribute. `load` is the backstop.
    const onLoad = (): void => check();
    if (document.readyState !== 'complete') {
        window.addEventListener('load', onLoad, { once: true });
    }

    // A tab restored from the background may not have painted while hidden.
    const onVisibility = (): void => {
        if (document.visibilityState === 'visible') scheduleCheck();
    };
    document.addEventListener('visibilitychange', onVisibility);

    check();

    return () => {
        disposed = true;
        timers.forEach(clearTimeout);
        if (scheduled !== null) clearTimeout(scheduled);
        attributeObserver.disconnect();
        styleObserver.disconnect();
        window.removeEventListener('load', onLoad);
        document.removeEventListener('visibilitychange', onVisibility);
    };
}
