// SPDX-License-Identifier: AGPL-3.0-only
/**
 * responsive-audit.mjs
 *
 * Renders every surface of the extension at screen widths from a 360px phone
 * to a 3840px monitor, in a real Chrome, and fails on what breaks: a page
 * that scrolls sideways, an element that runs off the screen, cards that
 * overlap, a dialog taller or wider than the window, a tap target too small,
 * or card numbers out of order. Owner's rule, 2026-12-07: every design works
 * at every size, and a test proves it.
 *
 * jsdom has no layout, so `npm test` cannot see any of this; this script is
 * the layout half of the test suite. Run it after any visual change:
 *
 *   npm run build
 *   NODE_PATH=$(npm root -g) node scripts/responsive-audit.mjs [--shots <dir>] [--only <surface>]
 *
 * Surfaces: the options page (each section, and its red notice), the welcome
 * page, and the in-Gmail surfaces (Configure tabs, starter tabs, the tour, the
 * red notice, the first drop's green notice, the tab bar with the sender icons chip), drawn on a blank page by scripts/responsive/harness.ts
 * with an in-memory stand-in for chrome.*. Nothing here signs in anywhere or
 * touches a real profile.
 *
 * Needs Playwright available (`npm i -g playwright`); like the other audits it
 * is intentionally not a project dependency. CHROMIUM_PATH picks a browser
 * binary when Playwright's own cannot load an extension headless.
 */

import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
let chromium;
try {
    ({ chromium } = require('playwright'));
} catch {
    console.error('Playwright not found. Install it (npm i -g playwright) and run with NODE_PATH=$(npm root -g).');
    process.exit(2);
}
const esbuild = require('esbuild');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const args = process.argv.slice(2);
const argValue = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : null;
};
const SHOTS = argValue('--shots');
const ONLY = argValue('--only');

/** Width and height pairs: phones, tablets, laptops, desktops, 4K. */
export const VIEWPORTS = [
    [360, 740],
    [390, 844],
    [412, 915],
    [768, 1024],
    [1024, 768],
    [1280, 720],
    [1366, 768],
    [1440, 900],
    [1536, 864],
    [1920, 1080],
    [2560, 1440],
    [3840, 2160],
];

/** At or below this width a window is treated as touch: targets need 40px. */
const TOUCH_MAX = 768;
const TOUCH_MIN_TARGET = 40;
/** WCAG 2.2 target size minimum, everywhere. */
const MIN_TARGET = 24;

const ACCOUNT = 'audit@example.com';

if (!existsSync(path.join(DIST, 'manifest.json'))) {
    console.error('dist/ is missing. Run npm run build first.');
    process.exit(2);
}

/** Bundle the harness into a temporary folder with the stylesheets it needs. */
async function buildHarness() {
    const dir = mkdtempSync(path.join(tmpdir(), 'glt-responsive-'));
    await esbuild.build({
        entryPoints: [path.join(ROOT, 'scripts/responsive/harness.ts')],
        bundle: true,
        outfile: path.join(dir, 'harness.js'),
        platform: 'browser',
        target: ['es2020'],
        logLevel: 'silent',
    });
    const css = ['toolbar.css', 'onboarding.css']
        .map((f) => `<link rel="stylesheet" href="${pathToFileURL(path.join(DIST, 'css', f)).href}">`)
        .join('\n');
    writeFileSync(
        path.join(dir, 'harness.html'),
        `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${css}</head><body><script src="harness.js"></script></body></html>`
    );
    return dir;
}

/** Everything a page can get wrong at one size, measured in the page. */
function measure({ touch, touchMin, min }) {
    const failures = [];
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const name = (el) => {
        if (el.id) return `#${el.id}`;
        const cls = (el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.');
        return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}`;
    };
    const visible = (el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        const s = getComputedStyle(el);
        return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05;
    };
    /** Inside something that scrolls or clips sideways on purpose. */
    const clipped = (el) => {
        for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
            const o = getComputedStyle(p).overflowX;
            if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return true;
        }
        return false;
    };

    // 1. The page itself never scrolls sideways.
    const sw = document.scrollingElement.scrollWidth;
    if (sw > vw + 1) failures.push(`page scrolls sideways: ${sw}px content in ${vw}px`);

    // 2. Nothing runs off the right or left edge.
    const all = Array.from(document.body.querySelectorAll('*')).filter(visible);
    const off = all.filter((el) => {
        const r = el.getBoundingClientRect();
        return (
            (r.right > vw + 1 || r.left < -1) &&
            !clipped(el) &&
            getComputedStyle(el).position !== 'fixed' &&
            !el.closest('[aria-hidden="true"]') // off-screen on purpose, such as a spam trap
        );
    });
    for (const el of off.slice(0, 5)) failures.push(`off screen: ${name(el)}`);

    // 3. Controls big enough to hit.
    const controls = all.filter((el) =>
        el.matches(
            'button, a[href].btn-secondary, a[href].btn-primary, select, input:not([type="hidden"]), [role="button"]'
        )
    );
    for (const el of controls) {
        const r = el.getBoundingClientRect();
        const isBox = el.matches('input[type="checkbox"], input[type="radio"]');
        // A checkbox counts with its label: the whole label is the target.
        const labels = isBox && el.labels ? Array.from(el.labels) : [];
        // A tab's name is not its own target: the whole tab takes the click.
        const host = el.matches('.tab-name') ? el.closest('.gmail-tab') : null;
        const h = Math.max(
            r.height,
            host ? host.getBoundingClientRect().height : 0,
            ...labels.map((l) => l.getBoundingClientRect().height)
        );
        const need = touch && !isBox ? touchMin : min;
        if (h + 0.5 < need && !el.closest('[aria-hidden="true"]')) {
            failures.push(
                `small target (${Math.round(h)}px < ${need}px): ${name(el)} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)}"`
            );
        }
    }

    // 4. Cards never overlap.
    const cards = all.filter((el) => el.classList.contains('card'));
    for (let i = 0; i < cards.length; i++) {
        for (let j = i + 1; j < cards.length; j++) {
            if (cards[i].contains(cards[j]) || cards[j].contains(cards[i])) continue;
            const a = cards[i].getBoundingClientRect();
            const b = cards[j].getBoundingClientRect();
            const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (w > 2 && h > 2) failures.push(`cards overlap: ${name(cards[i])} and ${name(cards[j])}`);
        }
    }

    // 5. Card numbers run 1, 2, 3 in the section showing.
    const nums = Array.from(document.querySelectorAll('.section:not(.hidden) .card-num'))
        .filter(visible)
        .map((n) => Number(n.textContent));
    nums.forEach((n, i) => {
        if (n !== i + 1) failures.push(`card numbers out of order: ${nums.join(', ')}`);
    });

    // 6. Dialogs fit the window.
    for (const box of all.filter((el) => el.matches('.modal-content, .glt-ob, .glt-drop-toast'))) {
        const r = box.getBoundingClientRect();
        if (r.top < -1 || r.left < -1 || r.bottom > vh + 1 || r.right > vw + 1) {
            failures.push(
                `dialog does not fit: ${name(box)} ${Math.round(r.width)}x${Math.round(r.height)} in ${vw}x${vh}`
            );
        }
    }

    // 6b. The starter tabs dialog keeps its own width: a shared cap once shrank it to 400px.
    for (const box of all.filter((el) => el.matches('.glt-starter-modal'))) {
        const want = Math.min(760, vw - 32);
        const got = box.getBoundingClientRect().width;
        if (got + 1 < want) failures.push(`starter tabs dialog too narrow: ${Math.round(got)}px, expected ${want}px`);
    }

    // 7. Settings: two columns from 1200px, one below, each card whole.
    const cols = Array.from(document.querySelectorAll('#section-settings:not(.hidden) .settings-col')).filter(visible);
    if (cols.length === 2) {
        const [a, b] = cols.map((c) => c.getBoundingClientRect());
        const side = Math.abs(a.top - b.top) < 2 && b.left > a.right - 1;
        if (window.innerWidth >= 1200 && !side) failures.push('settings: expected two columns side by side');
        if (window.innerWidth < 1200 && side) failures.push('settings: expected one column');
    }

    return [...new Set(failures)];
}

async function main() {
    const userDir = mkdtempSync(path.join(tmpdir(), 'glt-responsive-profile-'));
    const harnessDir = await buildHarness();
    const context = await chromium.launchPersistentContext(userDir, {
        headless: true,
        // The new headless mode, which loads extensions; the headless shell does not.
        channel: process.env.CHROMIUM_PATH ? undefined : 'chromium',
        executablePath: process.env.CHROMIUM_PATH || undefined,
        args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
    });
    let [worker] = context.serviceWorkers();
    if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 15000 });
    const extId = new URL(worker.url()).host;

    // An account with long tab names, as a real user would have.
    await worker.evaluate(async (account) => {
        const tabs = [
            { id: 'a', title: 'Inbox', type: 'hash', value: '#inbox' },
            { id: 'b', title: 'Clients and partners', type: 'label', value: 'Clients and partners', color: 'orange' },
            { id: 'c', title: 'Professional Newsletters and Industry Updates', type: 'label', value: 'Newsletters' },
            { id: 'd', title: 'UAE Company Establishment', type: 'label', value: 'UAE' },
            { id: 'e', title: 'Receipts and bills', type: 'hash', value: '#search/receipt' },
        ];
        await chrome.storage.sync.set({
            [`account_${account}`]: { tabs, rules: [], theme: 'system', showUnreadCount: true, rev: 1 },
        });
        await chrome.storage.local.set({ globalTheme: 'light' });
    }, ACCOUNT);

    const ext = (p) => `chrome-extension://${extId}/${p}`;
    const harness = (h) => `${pathToFileURL(path.join(harnessDir, 'harness.html')).href}#${h}`;

    /** Each surface: where it lives, and what to do once it has loaded. */
    const SURFACES = [
        ...['settings', 'rules', 'guide', 'privacy', 'contact', 'logs'].map((s) => ({
            id: `options-${s}`,
            url: ext(`options.html#${s}`),
            ready: '#settings-tab-list li:not(.muted)',
        })),
        {
            id: 'options-settings-starter-open',
            url: ext('options.html#settings'),
            ready: '#settings-tab-list li:not(.muted)',
            then: async (page) => {
                await page.click('#settings-starter-btn');
                await page.waitForSelector('.glt-starter-pack', { timeout: 5000 });
            },
        },
        { id: 'welcome', url: ext('welcome.html'), ready: '.glt-ob' },
        { id: 'gmail-configure-tabs', url: harness('modal'), ready: 'html[data-ready="modal"]' },
        { id: 'gmail-starter-tabs', url: harness('starter'), ready: 'html[data-ready="starter"]' },
        { id: 'gmail-tab-set', url: harness('tabset'), ready: 'html[data-ready="tabset"]' },
        {
            id: 'options-settings-tab-set-open',
            url: ext('options.html#settings'),
            ready: '#settings-tab-list li:not(.muted)',
            then: async (page) => {
                await page.click('#settings-tabset-btn');
                await page.fill(
                    '#settings-tabset-panel textarea',
                    JSON.stringify({
                        gmailTabsSet: 1,
                        tabs: [{ label: 'Clients' }, { view: 'starred', color: 'red' }, { view: 'x' }],
                    })
                );
            },
        },
        { id: 'gmail-tour', url: harness('tour'), ready: 'html[data-ready="tour"]' },
        {
            id: 'gmail-tour-sender-icons',
            url: harness('tour'),
            ready: 'html[data-ready="tour"]',
            then: async (page) => {
                for (let i = 0; i < 5; i++) await page.click('.glt-ob-next');
            },
        },
        // Gmail's own toolbar is dense and desktop-only (Chrome runs no
        // extensions on phones), so the bar is held to 24px, not 40px.
        { id: 'gmail-notice-red', url: harness('notice'), ready: 'html[data-ready="notice"]' },
        { id: 'gmail-drop-tip', url: harness('droptip'), ready: 'html[data-ready="droptip"]' },
        {
            // The same notice on the options page, styled by options.css.
            id: 'options-notice-red',
            url: ext('options.html#settings'),
            ready: '#settings-tab-list li:not(.muted)',
            then: async (page) => {
                await page.evaluate(() => {
                    const t = document.createElement('div');
                    t.id = 'glt-drop-toast';
                    t.className = 'glt-drop-toast glt-drop-toast-error glt-drop-toast-interactive glt-drop-toast-in';
                    t.setAttribute('role', 'alert');
                    const text = document.createElement('span');
                    text.className = 'glt-drop-toast-text';
                    text.textContent =
                        'Settings are full: Chrome sync allows about 8 KB per account. Remove some tabs or rules.';
                    const close = document.createElement('button');
                    close.className = 'glt-drop-toast-close';
                    close.setAttribute('aria-label', 'Close');
                    close.textContent = '×';
                    t.append(text, close);
                    document.body.appendChild(t);
                });
            },
        },
        {
            // The green "Settings saved" after a real change on the options
            // page (1.12.3, ADR-056): the save path itself, not a copy of it.
            id: 'options-notice-green',
            url: ext('options.html#settings'),
            ready: '#settings-tab-list li:not(.muted)',
            then: async (page) => {
                await page.evaluate(() => {
                    const c = document.getElementById('pref-unread');
                    c.checked = !c.checked;
                    c.dispatchEvent(new Event('change'));
                });
                await page.waitForSelector('#glt-drop-toast.glt-drop-toast-ok.glt-drop-toast-in');
                const text = await page.textContent('#glt-drop-toast .glt-drop-toast-text');
                if (text !== 'Settings saved') throw new Error(`green notice says "${text}"`);
            },
        },
        { id: 'gmail-bar-with-chip', url: harness('bar'), ready: 'html[data-ready="bar"]', desktopOnly: true },
        {
            // A first tab with the longest name the bar shows (1.12.3): wrapping,
            // it shrinks with an ellipsis and never runs under + and the gear.
            id: 'gmail-bar-long-tab',
            url: harness('bar'),
            ready: 'html[data-ready="bar"]',
            desktopOnly: true,
            then: async (page) => {
                const overlap = await page.evaluate(() => {
                    const name = document.querySelector('#gmail-labels-as-tabs-bar .gmail-tab .tab-name');
                    name.textContent = 'Professional Newsletters and Industry Updates from Every Vendor';
                    const tab = name.closest('.gmail-tab').getBoundingClientRect();
                    const plus = document
                        .querySelector('#gmail-labels-as-tabs-bar .save-view-btn')
                        .getBoundingClientRect();
                    return tab.top < plus.bottom && tab.bottom > plus.top && tab.right > plus.left;
                });
                if (overlap) throw new Error('the first tab runs under + and the gear');
            },
        },
        // The other layout (1.12.3): one line with arrows.
        {
            // Gmail in Hebrew or Arabic (1.12.3): the arrows still page the row.
            id: 'gmail-bar-scroll-rtl',
            url: harness('bar-scroll'),
            ready: 'html[data-ready="bar-scroll"]',
            desktopOnly: true,
            then: async (page) => {
                const moved = await page.evaluate(async () => {
                    document.documentElement.dir = 'rtl';
                    const strip = document.querySelector('#gmail-labels-as-tabs-bar .glt-tab-strip');
                    const [prev, next] = document.querySelectorAll('#gmail-labels-as-tabs-bar .glt-scroll-btn');
                    if (strip.scrollWidth <= strip.clientWidth) return true; // the tabs fit: no arrows
                    strip.scrollTo({ left: 0, behavior: 'auto' });
                    await new Promise((r) => setTimeout(r, 100));
                    next.click();
                    await new Promise((r) => setTimeout(r, 900));
                    const after = strip.scrollLeft;
                    prev.click();
                    await new Promise((r) => setTimeout(r, 900));
                    return after > 0 && strip.scrollLeft < after;
                });
                if (!moved) throw new Error('right to left, the arrows do not page the row');
            },
        },
        {
            id: 'gmail-bar-scroll',
            url: harness('bar-scroll'),
            ready: 'html[data-ready="bar-scroll"]',
            desktopOnly: true,
        },
    ].filter((s) => !ONLY || s.id.startsWith(ONLY));

    const page = await context.newPage();
    page.on('pageerror', (e) => console.error(`page error: ${e.message}`));
    let failed = 0;
    const rows = [];
    for (const surface of SURFACES) {
        for (const [w, h] of VIEWPORTS) {
            await page.setViewportSize({ width: w, height: h });
            let failures;
            try {
                // A fresh document every time: the same URL twice would keep the old state.
                await page.goto('about:blank');
                await page.goto(surface.url);
                await page.waitForSelector(surface.ready, { state: 'attached', timeout: 10000 });
                if (surface.then) await surface.then(page);
                await page.waitForTimeout(450); // let entrances and slides settle
                failures = await page.evaluate(measure, {
                    touch: w <= TOUCH_MAX && !surface.desktopOnly,
                    touchMin: TOUCH_MIN_TARGET,
                    min: MIN_TARGET,
                });
            } catch (e) {
                failures = [`did not render: ${String(e.message || e).split('\n')[0]}`];
            }
            if (SHOTS) {
                mkdirSync(SHOTS, { recursive: true });
                await page.screenshot({ path: path.join(SHOTS, `${surface.id}-${w}.png`), fullPage: true });
            }
            rows.push({ surface: surface.id, width: w, failures });
            if (failures.length) failed++;
        }
    }
    await context.close();
    rmSync(userDir, { recursive: true, force: true });
    rmSync(harnessDir, { recursive: true, force: true });

    for (const r of rows) {
        const mark = r.failures.length ? 'FAIL' : 'ok  ';
        console.log(`${mark} ${r.surface} @ ${r.width}px`);
        for (const f of r.failures) console.log(`       ${f}`);
    }
    console.log(`\n${rows.length - failed} of ${rows.length} surface and width pairs pass.`);
    process.exit(failed ? 1 : 0);
}

main().catch((e) => {
    console.error(e);
    process.exit(2);
});
