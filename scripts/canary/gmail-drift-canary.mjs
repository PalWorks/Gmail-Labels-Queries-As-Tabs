// SPDX-License-Identifier: AGPL-3.0-only
/**
 * gmail-drift-canary.mjs
 *
 * Watches the structural facts about Gmail that the label-menu and sender
 * icons features depend on, and reports when one of them stops being true.
 *
 * It does NOT watch Gmail's obfuscated class names, with the two exceptions
 * W1 and W2 below. The rest are read at runtime and never written into our
 * source, so a rename cannot break us. Measured on
 * 2026-09-23: two independent Chrome installations, different user-data-dirs
 * and different Chrome patch builds, produced byte-identical class strings.
 * What varies is the Gmail build, and what a build can take away is structure.
 *
 * The contract, as recorded in .planning/phases/05-label-menu/PLAN.md:
 *
 *   C1  a label row exposes its name without classes
 *   C2  clicking the trigger makes exactly one [role="menu"] visible
 *   C3  that menu holds a [role="menuitem"] with no aria-haspopup and height
 *   C4  a clone of that item renders identically to it
 *   OURS  our own item is present, correctly labelled and correctly styled
 *
 * Since v1.10.0, where the tab bar itself sits:
 *
 *   B1  the bar is the next sibling of the visible inbox toolbar, inside
 *       [role="main"], touching it; and still so after a search and back
 *
 *   D1  with a row ticked, Gmail's "Move to" and "Labels" buttons carry jslog
 *       56752 and 56747 and list labels by title (drop on a tab, ADR-037)
 *   R1  Gmail's list Refresh button carries jslog 110081 (clicking the tab
 *       already showing presses it, 1.12.1)
 *   D4  a "Labels" item has one tick box that ticks without applying, and an
 *       "Apply" item appears (the default drop, ADR-051); closed without Apply
 *   D3  the ticked row has its star button, and in a label view the toolbar's
 *       "Move to Inbox" or "Move to" offers the inbox once, by the sidebar's word
 *       for it (drops on Starred and Inbox, ADR-048)
 *   D2  a real mouse drag of a row shows at least one of Gmail's two drag signs
 *       (page cursor image or `grabbing`, drag box `body > div.lE`); one alone is weak
 *
 * And, since v1.8, the sender icons contract (ADR-027):
 *
 *   S1  inbox rows are found by ARIA: tr[role="row"][id] inside [role="main"]
 *   S2  those rows expose the sender in an `email` attribute
 *   S3  each row's [role="link"] has a first child to hold the chip
 *   S4  our chips are drawn on the rows, and do not change the row height
 *   W1  the shipped row fallback (selectors.ts) still matches those rows
 *   W2  the shipped subject fallback still matches the chip's container
 *   W3  both favicon providers still answer with a real icon
 *
 * S1 to S4 failing is FAIL: the feature cannot draw. W1 to W3 failing, or the
 * extension drawing only through a fallback, is DEGRADED: nothing is broken
 * on screen yet, and that is the point of hearing about it now. When W1 or W2
 * fails while S1 to S3 hold, the canary knows exactly which elements the
 * fallback should have matched, reads what Gmail calls them today, and writes
 * a proposal (selector-proposal.json) that propose-selectors.mjs turns into a
 * pull request.
 *
 * C5, whether Gmail reuses one menu node across labels, is **recorded but not
 * asserted**. It was written as an assertion because an implementation that
 * injected once and left the item there would depend on it absolutely: the
 * item would keep acting on the label before last. Ours removes the item when
 * a menu closes and rebuilds it when one opens, and its removal searches the
 * whole document rather than one menu, so either behaviour is fine. Gmail has
 * been observed doing both. A change is still worth seeing in the fingerprint
 * diff, which is why it is recorded rather than dropped.
 *
 * It never touches the browser you are using. It copies the cookie and
 * preference files out of a signed-in profile (about 1.2 MB), runs headless
 * Chrome on a private port against the copy, and deletes the copy afterwards
 * whatever happens.
 *
 *   NODE_PATH=$(npm root -g) node scripts/canary/gmail-drift-canary.mjs [options]
 *
 *     --profile <dir>   source Chrome profile (default: $CANARY_SOURCE_PROFILE,
 *                       else auto-detected from a running Chrome, else
 *                       ~/.config/google-chrome)
 *     --account <a[,b]> the Google account(s) to measure, in order of
 *                       preference (default: $CANARY_ACCOUNT, else
 *                       CANARY_ACCOUNT in ~/.config/gmail-labels-as-tabs/alerts.env,
 *                       else whichever account is /u/0). See accounts.mjs
 *     --dist <dir>      built extension to load (default: ./dist)
 *     --json            print the fingerprint and nothing else
 *     --keep            do not delete the temporary profile (debugging)
 *     --no-record       judge, but write nothing to fingerprint.json or history
 *     --selectors-file <f>  read the sender fallbacks from f instead of
 *                       src/utils/selectors.ts (to rehearse a rotted fallback)
 *     --proposal-out <f>    where a selector proposal is written
 *
 * Exit codes, which the systemd unit and install-canary.sh depend on:
 *
 *     0  PASS     every contract held
 *     2  FAIL     at least one contract broke
 *     3  SKIPPED  could not reach a signed-in Gmail; nothing was learned
 *     4  ERROR    the canary itself could not run (no Playwright, no Chrome)
 *     5  DEGRADED everything works, but only because a fallback held, or a
 *                 fallback has stopped matching and would not hold next time
 *
 * SKIPPED is deliberately not FAIL. A canary that cries wolf when a cookie
 * expires is a canary that gets ignored inside a fortnight.
 *
 * Needs Playwright available (`npm i -g playwright`). It is intentionally not
 * a project dependency, for the same reason contrast-audit.mjs is not: it is a
 * tool, not part of `npm test`.
 */

import { createRequire } from 'node:module';
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import {
    parseAccounts,
    gmailUrl,
    candidates as buildCandidates,
    accountLabel,
    observedAccount,
    isExpectedAccount,
} from './accounts.mjs';
import { parseEnvFile, CONFIG_FILE } from './notify.mjs';

const require = createRequire(import.meta.url);
let chromium;
try {
    ({ chromium } = require('playwright'));
} catch {
    console.error('Playwright not found. Install it (npm i -g playwright) and run with NODE_PATH=$(npm root -g).');
    process.exit(4);
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');

const EXIT = { PASS: 0, FAIL: 2, SKIPPED: 3, ERROR: 4, DEGRADED: 5 };

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

function arg(name, fallback) {
    const i = process.argv.indexOf(name);
    return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const FLAG = (name) => process.argv.includes(name);

const JSON_ONLY = FLAG('--json');
const KEEP = FLAG('--keep');
const DIST = path.resolve(arg('--dist', path.join(REPO, 'dist')));

const say = (...a) => {
    if (!JSON_ONLY) console.log(...a);
};
// The canary's output reaches canary.log and, on a failure, a public GitHub
// issue. Gmail URLs and Playwright errors carry the authuser address, so it is
// replaced before anything is printed.
const hideAccount = (text) => String(text).replace(/authuser=[^&#\s"]*/g, 'authuser=…');

// ---------------------------------------------------------------------------
// Locating things
// ---------------------------------------------------------------------------

/**
 * The profile to copy from. A running Chrome is the best signal available:
 * it is the one that is actually signed in. Falls back to the standard path,
 * which is right on a machine that runs plain Chrome.
 */
function findSourceProfiles() {
    const explicit = arg('--profile', process.env.CANARY_SOURCE_PROFILE);
    // A list, not one path. Several Chrome profiles on a machine can each hold
    // cookies while only one of them is signed into the Gmail we want, and
    // nothing on disk distinguishes them cheaply: both carry an `account_info`
    // block naming the same address. So the canary tries them in turn and lets
    // reaching a signed-in Gmail be the test, which is the only honest one.
    if (explicit)
        return explicit
            .split(':')
            .filter(Boolean)
            .map((d) => path.resolve(d));

    const candidates = [];
    try {
        const ps = execSync('ps -eo args', { encoding: 'utf8' });
        for (const m of ps.matchAll(/--user-data-dir=(\S+)/g)) {
            const d = m[1];
            // A temporary profile of our own is not a source of cookies.
            if (d.includes('/tmp/')) continue;
            if (!candidates.includes(d) && fs.existsSync(path.join(d, 'Default', 'Cookies'))) candidates.push(d);
        }
    } catch {
        /* ps is optional */
    }
    const standard = path.join(os.homedir(), '.config', 'google-chrome');
    if (fs.existsSync(path.join(standard, 'Default', 'Cookies'))) candidates.push(standard);
    return candidates.length ? candidates : [standard];
}

function findChrome() {
    const candidates = [
        process.env.CANARY_CHROME,
        '/opt/google/chrome/chrome',
        '/usr/bin/google-chrome',
        '/usr/bin/google-chrome-stable',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
    ].filter(Boolean);
    for (const c of candidates) if (fs.existsSync(c)) return c;
    return null;
}

function freePort() {
    return new Promise((resolve, reject) => {
        const s = net.createServer();
        s.once('error', reject);
        s.listen(0, '127.0.0.1', () => {
            const { port } = s.address();
            s.close(() => resolve(port));
        });
    });
}

// ---------------------------------------------------------------------------
// The slim clone
// ---------------------------------------------------------------------------

/**
 * Copy only what a signed-in session needs. A full profile is several GB and
 * copying it would be both slow and a good way to fill a disk; this is about
 * 1.2 MB and takes milliseconds.
 */
function cloneProfile(src, dst) {
    fs.mkdirSync(path.join(dst, 'Default'), { recursive: true });
    const root = ['Local State'];
    const inDefault = [
        'Cookies',
        'Preferences',
        'Secure Preferences',
        // Not 'Login Data': that is the saved passwords. The session rides on
        // the cookies alone, and the canary never types into a login form, so
        // copying the passwords would only put them somewhere else on disk.
        'Web Data',
        'Network Persistent State',
    ];
    let copied = 0;
    for (const f of root) {
        const from = path.join(src, f);
        if (fs.existsSync(from)) {
            fs.copyFileSync(from, path.join(dst, f));
            copied++;
        }
    }
    for (const f of inDefault) {
        const from = path.join(src, 'Default', f);
        if (fs.existsSync(from)) {
            fs.copyFileSync(from, path.join(dst, 'Default', f));
            copied++;
        }
    }
    // Newer Chrome keeps cookies under Default/Network.
    const netDir = path.join(src, 'Default', 'Network');
    if (fs.existsSync(netDir)) {
        fs.mkdirSync(path.join(dst, 'Default', 'Network'), { recursive: true });
        for (const f of fs.readdirSync(netDir)) {
            const from = path.join(netDir, f);
            if (fs.statSync(from).isFile()) {
                fs.copyFileSync(from, path.join(dst, 'Default', 'Network', f));
                copied++;
            }
        }
    }
    return copied;
}

// ---------------------------------------------------------------------------
// The probe, which runs inside the Gmail page
// ---------------------------------------------------------------------------

/**
 * Everything the contract needs, measured in one pass so the menu is opened
 * as few times as possible. Returns plain data; every judgement is made here
 * in Node, where it can be tested by eye in the output.
 */
/**
 * B1: where the tab bar sits, measured in the page. It must be the next
 * sibling of the toolbar of the view on screen, visible, and touching it.
 * Reported 2026-12-02: the bar sat below the message list, or vanished, until
 * a reload, after it had been placed against a container that was not a
 * toolbar. Never a count or a name: only geometry and booleans.
 */
const BAR_PLACEMENT = () => {
    const bar = document.getElementById('gmail-labels-as-tabs-bar');
    if (!bar) return { present: false, ok: false };
    const prev = bar.previousElementSibling;
    const underToolbar = Boolean(prev && prev.matches('.G-atb'));
    const barRect = bar.getBoundingClientRect();
    const prevRect = prev ? prev.getBoundingClientRect() : null;
    const visible = barRect.height > 0 && barRect.top < window.innerHeight;
    const inMain = Boolean(bar.closest('[role="main"]'));
    const gap = prevRect ? Math.round(barRect.top - prevRect.bottom) : null;
    const ok = underToolbar && visible && inMain && gap !== null && Math.abs(gap) <= 2;
    return { present: true, underToolbar, visible, inMain, gap, ok };
};

/**
 * D1: what dropping on a tab relies on (ADR-037). With one inbox row ticked,
 * Gmail's "Move to" and "Labels" buttons carry their visual-element ids
 * (jslog 56752 and 56747) and open menus that list labels as `menuitem` and
 * `menuitemcheckbox` with the label name in `title`. Archive (jslog 46743) must
 * be there too: a drop from an inbox category tab presses it after the label
 * (ADR-044); it is only looked for, never pressed. Read-only: the menus are
 * opened and closed, no label is chosen, and the row is unticked again.
 */
const DROP_PROBE = async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const visible = (el) => !!el && el.getBoundingClientRect().height > 0;
    const press = (el) => {
        const r = el.getBoundingClientRect();
        const init = {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: r.left + r.width / 2,
            clientY: r.top + r.height / 2,
        };
        for (const t of ['mouseover', 'mousedown', 'mouseup', 'click']) el.dispatchEvent(new MouseEvent(t, init));
    };
    const menu = () => [...document.querySelectorAll('[role="menu"]')].find(visible);
    const close = async () => {
        document.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true })
        );
        await wait(600);
    };
    const r = {
        row: false,
        moveTo: null,
        labels: null,
        archive: null,
        moveItems: 0,
        labelItems: 0,
        star: false,
        refresh: null,
        tickBox: 0,
        tickToggles: false,
        apply: 0,
        ok: false,
    };
    const box = [...document.querySelectorAll('[role="main"] tr[role="row"] [role="checkbox"]')].find(visible);
    if (!box) return r;
    r.row = true;
    const wasTicked = box.getAttribute('aria-checked') === 'true';
    // R1 (1.12.1): Gmail's Refresh, pressed when the tab already showing is clicked.
    // Read before the tick, while the toolbar shows the list's own buttons.
    r.refresh = [...document.querySelectorAll('.G-atb [role="button"][jslog^="110081;"]')].some(visible)
        ? 'jslog'
        : [...document.querySelectorAll('.G-atb [role="button"][aria-label="Refresh"]')].some(visible)
          ? 'name'
          : null;
    if (!wasTicked) press(box);
    await wait(800);
    const find = (jslog, name) => {
        const byId = [...document.querySelectorAll(`[role="button"][jslog^="${jslog};"]`)].find(visible);
        if (byId) return { el: byId, via: 'jslog' };
        const byName = [...document.querySelectorAll(`[role="button"][aria-label="${name}"]`)].find(visible);
        return byName ? { el: byName, via: 'name' } : null;
    };
    const move = find('56752', 'Move to');
    const labels = find('56747', 'Labels');
    r.moveTo = move?.via ?? null;
    r.labels = labels?.via ?? null;
    r.archive = find('46743', 'Archive')?.via ?? null;
    // D3 (1.12.0): the row's star, pressed by a drop on Starred. The inbox half
    // of D3 is read by INBOX_PROBE from a label view: in the inbox itself Gmail
    // never offers "Inbox" in "Move to", as the mail is already there.
    const row = box.closest('tr');
    r.star = !!row?.querySelector('.T-KT[role="button"]');
    if (move) {
        press(move.el);
        await wait(1200);
        r.moveItems = menu() ? [...menu().querySelectorAll('[role="menuitem"][title]')].length : 0;
        await close();
    }
    if (labels) {
        press(labels.el);
        await wait(1200);
        const m = menu();
        r.labelItems = m ? [...m.querySelectorAll('[role="menuitemcheckbox"][title]')].length : 0;
        // D4 (1.12.1): the default drop ticks and unticks labels by each item's
        // tick box (its one empty element), then presses the "Apply" that
        // appears. One box is pressed here and the menu closed without Apply,
        // which changes nothing (measured 2026-12-08). Closed by its own button
        // and a press outside, never Escape, which this menu ignores.
        const item = m && [...m.querySelectorAll('[role="menuitemcheckbox"][title]')].find(visible);
        if (item) {
            const empties = [...item.querySelectorAll('*')].filter((e) => e.childNodes.length === 0);
            r.tickBox = empties.length;
            if (empties.length === 1) {
                const shown = new Set([...m.querySelectorAll('[role="menuitem"]')].filter(visible));
                const was = item.getAttribute('aria-checked');
                press(empties[0]);
                await wait(600);
                r.tickToggles = !!menu() && item.getAttribute('aria-checked') !== was;
                // Gmail's own items only; ours is never in this menu (labelMenu.ts).
                r.apply = [...m.querySelectorAll('[role="menuitem"]')].filter(
                    (i) => visible(i) && !shown.has(i) && i.id !== 'glt-show-as-tabs'
                ).length;
            }
        }
        if (menu()) press(labels.el);
        await wait(600);
        if (menu()) {
            for (const t of ['mousedown', 'mouseup']) {
                document.body.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }));
            }
            await wait(600);
        }
        if (menu()) await close();
    }
    if (!wasTicked && box.getAttribute('aria-checked') === 'true') press(box);
    r.ok = r.moveTo === 'jslog' && r.labels === 'jslog' && r.archive === 'jslog' && r.moveItems > 0 && r.labelItems > 0;
    return r;
};

/**
 * D3, its inbox half: what a drop on an Inbox tab presses (dropToTab.ts,
 * findInboxButton, then the untitled "Move to" item by the sidebar's word for
 * the inbox). Run in a label view, where such a drop comes from: in the inbox
 * Gmail offers neither. Up to three rows are tried, since a row that is also
 * in the inbox may not be offered the inbox either. Read-only: the menu is
 * opened and closed, nothing is chosen, and each row is unticked again.
 */
const INBOX_PROBE = async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const visible = (el) => !!el && el.getBoundingClientRect().height > 0;
    const press = (el) => {
        const b = el.getBoundingClientRect();
        const init = {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: b.left + b.width / 2,
            clientY: b.top + b.height / 2,
        };
        for (const t of ['mouseover', 'mousedown', 'mouseup', 'click']) el.dispatchEvent(new MouseEvent(t, init));
    };
    const menu = () => [...document.querySelectorAll('[role="menu"]')].find(visible);
    const close = async () => {
        document.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true })
        );
        await wait(600);
    };
    const r = { rows: 0, button: 0, menuItems: 0, ok: false };
    const inboxLink = document.querySelector('.aim a[href$="#inbox"], [role="navigation"] a[href$="#inbox"]');
    const name = (inboxLink?.textContent ?? '').trim().toLowerCase() || 'inbox';
    const boxes = [...document.querySelectorAll('[role="main"] tr[role="row"] [role="checkbox"]')]
        .filter(visible)
        .slice(0, 3);
    for (const box of boxes) {
        if (box.getAttribute('aria-checked') === 'true') continue;
        r.rows++;
        press(box);
        await wait(800);
        const buttons = [...document.querySelectorAll('[role="button"][aria-label]')].filter(visible);
        r.button = buttons.filter((b) => {
            const l = (b.getAttribute('aria-label') ?? '').toLowerCase();
            return !(b.getAttribute('jslog') ?? '').startsWith('56752;') && l.includes(name) && l !== name;
        }).length;
        const move = buttons.find((b) => (b.getAttribute('jslog') ?? '').startsWith('56752;'));
        if (move) {
            press(move);
            await wait(1200);
            r.menuItems = menu()
                ? [...menu().querySelectorAll('[role="menuitem"]:not([title])')].filter(
                      (i) => visible(i) && (i.textContent ?? '').trim().toLowerCase() === name
                  ).length
                : 0;
            await close();
        }
        if (box.getAttribute('aria-checked') === 'true') press(box);
        await wait(400);
        r.ok = r.button === 1 || r.menuItems === 1;
        if (r.ok) break;
    }
    return r;
};

/**
 * D2: the signs drop on a tab reads to know Gmail is dragging (dropToTab.ts,
 * gmailIsDragging). Driven with the real mouse, since Gmail ignores dispatched
 * drags: press on a row, carry it 30px, read the signs, carry it back over the
 * list and release there, where Gmail's own drop does nothing.
 */
async function probeDragSigns(page) {
    const r = { row: false, cursor: null, box: false, ok: false };
    const at = await page
        .evaluate(() => {
            const row = [...document.querySelectorAll('[role="main"] tr[role="row"][id]')].find(
                (el) => el.getBoundingClientRect().height > 0
            );
            const s = row && (row.querySelector('.bog, .y6') || row);
            if (!s) return null;
            const b = s.getBoundingClientRect();
            return { x: b.left + Math.min(20, b.width / 2), y: b.top + b.height / 2 };
        })
        .catch(() => null);
    if (!at) return r;
    r.row = true;
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    try {
        for (let i = 1; i <= 5; i++) await page.mouse.move(at.x + i * 6, at.y + i * 2);
        await page.waitForTimeout(100);
        const seen = await page.evaluate(() => {
            const cursor = getComputedStyle(document.body).cursor || '';
            const box = document.querySelector('body > div.lE');
            return {
                cursor: /url\(/.test(cursor) ? 'image' : /\bgrabbing\b/.test(cursor) ? 'grabbing' : cursor || 'none',
                box: !!box && box.getClientRects().length > 0,
            };
        });
        Object.assign(r, seen);
    } finally {
        await page.mouse.move(at.x, at.y);
        await page.mouse.up();
    }
    r.ok = (r.cursor === 'image' || r.cursor === 'grabbing') && r.box;
    return r;
}

const PROBE = async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const click = (el) =>
        ['mousedown', 'mouseup', 'click'].forEach((t) =>
            el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window, button: 0 }))
        );
    const escape = () =>
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
    const visibleMenus = () =>
        [...document.querySelectorAll('[role="menu"]')].filter((m) => m.getBoundingClientRect().height > 0);

    /**
     * Open a label's menu and wait for it, rather than clicking once and
     * hoping. Gmail binds its own handlers on its own schedule, and a canary
     * that reports a redesign because it clicked 200ms too early is a canary
     * nobody reads. Three attempts, each polled for up to 2.5 seconds.
     */
    /**
     * Open a label's menu, patiently, and click **once**.
     *
     * The clicking-again-until-it-works instinct is wrong here, and measurably
     * so. On 2026-09-23 a loop that clicked every 2.3s for 152 seconds never
     * opened the menu at all, while a single click with a 12-second window
     * opened it in 4.1 seconds on the same profile: the second click arrives
     * while Gmail is still opening the menu and cancels it, and every
     * subsequent one does the same.
     *
     * So: one click, a long window, and at most one more attempt in case the
     * first genuinely landed before Gmail was listening.
     */
    const openMenu = async (trigger, windowMs = 12000, attempts = 3) => {
        const startedAt = Date.now();
        for (let attempt = 1; attempt <= attempts; attempt++) {
            const clickedAt = Date.now();
            click(trigger);
            for (let waited = 0; waited < windowMs; waited += 100) {
                await sleep(100);
                const m = visibleMenus();
                if (m.length) {
                    return {
                        menus: m,
                        attempts: attempt,
                        waitedMs: Date.now() - startedAt,
                        // How long Gmail took from the click that armed the
                        // extension. This is the number the extension's own
                        // ceiling is measured against, not the total above.
                        sinceClickMs: Date.now() - clickedAt,
                    };
                }
            }
            // Five seconds between attempts, not none. A retry that treads on
            // the previous one is the failure this whole comment exists about;
            // a retry five seconds later is a genuinely fresh attempt at a
            // Gmail that was not listening yet. Measured across three cold
            // profiles: opened at 4.9s, never, and 6.1s.
            escape();
            await sleep(5000);
        }
        return { menus: [], attempts, waitedMs: Date.now() - startedAt, sinceClickMs: null };
    };

    const r = {
        gmailBuild: (window.GLOBALS && window.GLOBALS[9]) || null,
        // Which account opened, so the canary can tell it measured the one it
        // was asked to. Judged in Node by accounts.mjs, never recorded.
        pageTitle: document.title || null,
        globals10: (window.GLOBALS && typeof window.GLOBALS[10] === 'string' && window.GLOBALS[10]) || null,
        signedIn: false,
        // Proof that the extension under test is actually running here. If it
        // is not, an absent menu item says nothing about Gmail.
        extensionActive: Boolean(document.getElementById('gmail-labels-as-tabs-bar')),
        labelRows: document.querySelectorAll('div.aim').length,
        c1: { ok: false, source: null, sample: null, userLabels: 0 },
        c2: { ok: false, visibleMenus: 0, totalMenus: document.querySelectorAll('[role="menu"]').length },
        c3: { ok: false, menuItems: 0, modelText: null },
        c4: { ok: false, height: null, modelHeight: null, font: false, padding: false, colour: false },
        c5: { ok: false, sameNode: null },
        ours: {
            applicable: false,
            present: false,
            text: null,
            inheritedClasses: null,
            styledLikeSibling: null,
            highlights: null,
        },
        hover: { gmailAddsClass: null, gmailClasses: null, modelRestored: null },
        observed: {},
    };

    r.signedIn = /mail\.google\.com/.test(location.href) && !/accounts\.google\.com/.test(location.href);
    if (!r.signedIn) return r;

    // --- U1: the count a badge copies (ADR-030) ------------------------------
    // The badge reads the count beside the inbox link in Gmail's sidebar row.
    // If the row stops being `.TO`, or the count stops being `.bsU` beside
    // the link, the badge has only its fallbacks left.
    {
        const link = document.querySelector('.aim a[href$="#inbox"], [role="navigation"] a[href$="#inbox"]');
        const row = link ? link.closest('.TO') : null;
        const count = row ? [...row.querySelectorAll('.bsU')].find((e) => e.closest('.TO') === row) : null;
        const gmail = count ? (count.textContent || '').trim() : null;
        const badgeEl = document.querySelector(
            '#gmail-labels-as-tabs-bar .gmail-tab[data-value="#inbox"] .unread-count'
        );
        const badge = badgeEl ? (badgeEl.textContent || '').trim() : null;
        r.unread = {
            link: Boolean(link),
            row: Boolean(row),
            countEl: Boolean(count),
            gmail,
            badge,
            ok: Boolean(row && count) && (badge === null || badge === gmail),
        };
    }

    // --- C1: read a label name with no class in sight -----------------------
    let triggers = [...document.querySelectorAll('[data-label-name]')];
    let source = 'data-label-name';
    if (!triggers.length) {
        triggers = [...document.querySelectorAll('[data-tooltip]')].filter((e) => e.closest('[role="navigation"]'));
        source = 'data-tooltip';
    }
    if (!triggers.length) {
        triggers = [...document.querySelectorAll('a[href*="#label/"]')];
        source = 'label-href';
    }
    const nameOf = (e) =>
        e.getAttribute('data-label-name') ||
        e.getAttribute('data-tooltip') ||
        decodeURIComponent((e.getAttribute('href') || '').split('#label/')[1] || '').replace(/\+/g, ' ');

    const userTriggers = triggers.filter((e) => {
        const n = nameOf(e);
        return n && !n.startsWith('^') && !n.startsWith('#^');
    });
    r.c1.ok = userTriggers.length > 0;
    r.c1.source = source;
    r.c1.userLabels = userTriggers.length;
    r.c1.sample = userTriggers.length ? nameOf(userTriggers[0]) : null;
    r.observed.triggerClasses = userTriggers.length ? userTriggers[0].className : null;
    if (!r.c1.ok) return r;

    // --- C2: exactly one menu becomes visible -------------------------------
    const firstOpen = await openMenu(userTriggers[0]);
    const menusA = firstOpen.menus;
    r.openedAfterMs = firstOpen.waitedMs;
    r.openedSinceClickMs = firstOpen.sinceClickMs;
    r.openAttempts = firstOpen.attempts;
    r.c2.visibleMenus = menusA.length;
    r.c2.totalMenus = document.querySelectorAll('[role="menu"]').length;
    r.c2.ok = menusA.length === 1;
    const menuA = menusA[menusA.length - 1];
    if (!menuA) return r;
    r.observed.menuClasses = menuA.className;

    // --- C3: a plain item exists to use as a model --------------------------
    // Our own item is excluded: measuring a clone against our clone would be
    // circular, and it is exactly the mistake that makes a check look green
    // while testing nothing.
    const itemsA = [...menuA.querySelectorAll('[role="menuitem"]')].filter(
        (i) => i.getBoundingClientRect().height > 0 && i.id !== 'glt-show-as-tabs'
    );
    r.c3.menuItems = itemsA.length;
    const model = [...itemsA].reverse().find((i) => !i.hasAttribute('aria-haspopup'));
    r.c3.ok = Boolean(model);
    r.c3.modelText = model ? model.innerText.trim().replace(/\n/g, ' ') : null;
    if (!model) return r;
    r.observed.menuItemClasses = [...new Set(itemsA.map((i) => i.className))];
    // A separator, identified without a class: a direct child that carries no
    // role, holds no menu item and has no text of its own. The section
    // headings Gmail puts in this menu ("In message list") also carry no role,
    // which is why the empty-text test is what distinguishes them.
    const sep = [...menuA.children].find(
        (c) =>
            !c.hasAttribute('role') &&
            !c.querySelector('[role="menuitem"]') &&
            c.textContent.trim() === '' &&
            c.getBoundingClientRect().height > 0
    );
    r.observed.separatorClasses = sep ? sep.className : null;

    // --- OURS: did the extension put its item here? -------------------------
    // The extension polls for the menu on its own schedule, so it can only add
    // the item after Gmail has shown it. Reading immediately would be a race
    // the canary wins and the extension loses, reporting a broken feature that
    // is merely a few milliseconds behind.
    let ourItem = null;
    for (let waited = 0; waited < 3000 && !ourItem; waited += 100) {
        await sleep(100);
        ourItem = menuA.querySelector('#glt-show-as-tabs');
    }
    r.ours.present = Boolean(ourItem);
    if (ourItem) {
        const ocs = getComputedStyle(ourItem);
        const mcs = getComputedStyle(model);
        r.ours.text = ourItem.innerText.trim();
        r.ours.inheritedClasses = ourItem.className;
        r.ours.styledLikeSibling =
            ocs.fontSize === mcs.fontSize &&
            ocs.fontFamily === mcs.fontFamily &&
            ocs.padding === mcs.padding &&
            Math.round(ourItem.getBoundingClientRect().height) === Math.round(model.getBoundingClientRect().height);
    }

    // --- Hover: how Gmail highlights, and whether ours does too -------------
    // Gmail highlights the item under the pointer from its own `jsaction`
    // handler, not from a `:hover` rule, so a clone with its wiring stripped
    // sits dead under the pointer unless the extension puts the highlight back.
    // The extension learns the class at runtime; this watches that it still
    // can, and that our item lights up whichever way it ended up doing it.
    const hoverProbe = (el) => {
        const before = el.getAttribute('class') || '';
        const styleBefore = el.style.backgroundColor || '';
        el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true, view: window }));
        el.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false, cancelable: true, view: window }));
        const during = { cls: el.getAttribute('class') || '', style: el.style.backgroundColor || '' };
        el.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, cancelable: true, view: window }));
        el.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false, cancelable: true, view: window }));
        const after = el.getAttribute('class') || '';
        // Leave Gmail's own element exactly as it was found.
        if (after !== before) el.setAttribute('class', before);
        return { before, styleBefore, during, after };
    };

    const gmailHover = hoverProbe(model);
    const had = new Set(gmailHover.before.split(/\s+/).filter(Boolean));
    const gained = gmailHover.during.cls.split(/\s+/).filter((c) => c && !had.has(c));
    r.hover.gmailAddsClass = gained.length > 0;
    r.hover.gmailClasses = gained.join(' ') || null;
    r.hover.modelRestored = gmailHover.after === gmailHover.before;

    if (ourItem) {
        const ownHover = hoverProbe(ourItem);
        r.ours.highlights = ownHover.during.cls !== ownHover.before || ownHover.during.style !== ownHover.styleBefore;
    }

    // --- C4: a clone of the model renders identically -----------------------
    menuA.querySelector('#glt-canary-probe')?.remove();
    const clone = model.cloneNode(true);
    clone.id = 'glt-canary-probe';
    clone.removeAttribute('aria-hidden');
    (clone.firstElementChild || clone).textContent = 'Canary';
    model.after(clone);
    await sleep(200);
    const cr = clone.getBoundingClientRect();
    const mr = model.getBoundingClientRect();
    const ccs = getComputedStyle(clone);
    const mcs2 = getComputedStyle(model);
    r.c4.height = Math.round(cr.height);
    r.c4.modelHeight = Math.round(mr.height);
    r.c4.font = ccs.fontSize === mcs2.fontSize && ccs.fontFamily === mcs2.fontFamily;
    r.c4.padding = ccs.padding === mcs2.padding;
    r.c4.colour = ccs.color === mcs2.color;
    r.c4.ok = cr.height > 0 && r.c4.height === r.c4.modelHeight && r.c4.font && r.c4.padding && r.c4.colour;
    clone.remove();

    // --- C5: is the same menu node reused for another label? ----------------
    escape();
    await sleep(600);
    const second = userTriggers[1] || userTriggers[0];
    // Gmail is demonstrably awake by now, so this one needs less patience.
    const menusB = (await openMenu(second, 8000, 2)).menus;
    const menuB = menusB[menusB.length - 1];
    // Recorded, not asserted. Whether Gmail reuses one node or builds a fresh
    // one per open changes nothing for us, because the item is removed when a
    // menu closes and rebuilt when one opens, and `removeMenuItem` searches
    // the whole document rather than one menu. It is recorded because a change
    // in it is worth seeing in the fingerprint diff, and because a future
    // implementation that injected once would depend on it absolutely.
    r.c5.sameNode = Boolean(menuB) && menuA === menuB;
    r.c5.ok = Boolean(menuB);
    escape();
    await sleep(200);

    return r;
};

// ---------------------------------------------------------------------------
// The sender icons probe
// ---------------------------------------------------------------------------

/**
 * The sender icon fallbacks as this build ships them, read out of the source
 * rather than copied: a copy here would be a second place to update, and the
 * one that got missed would make W1 and W2 measure the wrong thing.
 */
function readSenderFallbacks() {
    // --selectors-file exists to rehearse a rotted fallback without editing
    // the real registry: point it at a copy with a stale value in it.
    const file = arg('--selectors-file', path.join(REPO, 'src', 'utils', 'selectors.ts'));
    const src = fs.readFileSync(file, 'utf8');
    const read = (name) => src.match(new RegExp(`export const ${name}\\s*=\\s*'([^']+)'`))?.[1] ?? null;
    return { row: read('SENDER_ROW_FALLBACK'), subject: read('SENDER_SUBJECT_FALLBACK') };
}

/**
 * The favicon endpoints the extension uses, read out of its source for the
 * same reason. Each is a string prefix the domain is appended to.
 */
function readFaviconProviders() {
    const src = fs.readFileSync(path.join(REPO, 'src', 'modules', 'senderIcons.ts'), 'utf8');
    const block = src.slice(
        src.indexOf('const FAVICON_PROVIDERS'),
        src.indexOf('];', src.indexOf('const FAVICON_PROVIDERS'))
    );
    return [...block.matchAll(/'(https:\/\/[^']+)'/g)].map((m) => m[1]);
}

/**
 * Turn the sender icons on in the canary's own throwaway profile. The
 * extension ships with them off, so without this S4 would measure nothing.
 * Every chip is made eligible for an icon (the provider style for mailbox
 * senders too), so W3 is judged against the real inbox rather than luck.
 */
async function enableSenderIcons(ctx, extensionId) {
    const ours = (w) => w.url().startsWith(`chrome-extension://${extensionId}/`);
    let sw = ctx.serviceWorkers().find(ours);
    for (let i = 0; i < 40 && !sw; i++) {
        await new Promise((r) => setTimeout(r, 250));
        sw = ctx.serviceWorkers().find(ours);
    }
    if (!sw) return false;
    // The content script registers the account once it has read it from the
    // page, so the key to write into may not exist for a few seconds.
    for (let i = 0; i < 60; i++) {
        const done = await sw
            .evaluate(async () => {
                const all = await chrome.storage.sync.get(null);
                const keys = Object.keys(all).filter((k) => k.startsWith('account_'));
                for (const k of keys) {
                    await chrome.storage.sync.set({
                        [k]: {
                            ...(all[k] || {}),
                            senderIcons: true,
                            senderIconsFavicons: true,
                            senderIconsDomain: true,
                            senderIconsMailbox: 'provider',
                        },
                    });
                }
                return keys.length > 0;
            })
            .catch(() => false);
        if (done) return true;
        await new Promise((r) => setTimeout(r, 500));
    }
    return false;
}

const SENDER_PROBE = async ({ fallbacks, providers }) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const main = document.querySelector('[role="main"]') || document;
    const hasSender = (row) => Boolean(row.querySelector('[email], [data-hovercard-id]'));
    const shared = (els) => {
        if (els.length < 3) return null;
        let set = new Set(els[0].classList);
        for (const el of els.slice(1)) set = new Set([...el.classList].filter((c) => set.has(c)));
        return [...set].find((c) => /^[A-Za-z_][A-Za-z0-9_-]{0,40}$/.test(c)) || null;
    };
    const r = { s1: {}, s2: {}, s3: {}, s4: {}, w1: {}, w2: {}, w3: {}, observed: {} };

    // The chips are drawn by the extension on its own schedule; give it a
    // moment rather than racing it.
    for (let i = 0; i < 50 && !document.querySelector('[data-glt-sender]'); i++) await sleep(200);

    const aria = [...main.querySelectorAll('tr[role="row"][id]')].filter(hasSender);
    const anyRows = [...main.querySelectorAll('tr[id]')].filter(hasSender);
    r.s1 = {
        ok: aria.length > 0,
        aria: aria.length,
        anyStructure: anyRows.length,
        senders: main.querySelectorAll('[email], [data-hovercard-id]').length,
    };

    const withEmail = aria.filter((row) => row.querySelector('[email]'));
    r.s2 = {
        ok: aria.length > 0 && withEmail.length === aria.length,
        withEmail: withEmail.length,
        hovercardOnly: aria.length - withEmail.length,
    };

    const anchors = aria.map((row) => row.querySelector('[role="link"]')?.firstElementChild).filter(Boolean);
    r.s3 = { ok: aria.length > 0 && anchors.length === aria.length, anchored: anchors.length };

    const chips = [...document.querySelectorAll('[data-glt-sender]')].filter(
        (c) => c.getBoundingClientRect().height > 0
    );
    const heights = aria.map((row) => Math.round(row.getBoundingClientRect().height)).filter((h) => h > 0);
    r.s4 = {
        ok:
            aria.length > 0 &&
            chips.length >= Math.ceil(aria.length * 0.9) &&
            Math.max(...heights) - Math.min(...heights) <= 1,
        chips: chips.length,
        icons: chips.filter((c) => c.getAttribute('data-glt-kind') === 'icon').length,
        rowHeights: [...new Set(heights)],
        inAnchor: chips.filter((c) => anchors.includes(c.parentElement)).length,
    };

    // W1/W2: would the shipped fallbacks find the same elements?
    const rowMatch = fallbacks.row ? aria.filter((row) => row.matches(fallbacks.row)).length : 0;
    r.w1 = {
        ok: aria.length > 0 && rowMatch === aria.length,
        selector: fallbacks.row,
        matched: rowMatch,
        of: aria.length,
    };
    const subjMatch = fallbacks.subject ? anchors.filter((a) => a.matches(fallbacks.subject)).length : 0;
    r.w2 = {
        ok: anchors.length > 0 && subjMatch === anchors.length,
        selector: fallbacks.subject,
        matched: subjMatch,
        of: anchors.length,
    };
    r.observed.rowClass = shared(aria);
    r.observed.subjectClass = shared(anchors);

    // W3: each provider, asked about a domain that certainly has an icon.
    const probeImg = (url) =>
        new Promise((res) => {
            const img = new Image();
            const t = setTimeout(() => res({ ok: false, why: 'timeout' }), 10000);
            img.referrerPolicy = 'no-referrer';
            img.onload = () => {
                clearTimeout(t);
                res({ ok: img.naturalWidth >= 24, why: `${img.naturalWidth}px` });
            };
            img.onerror = () => {
                clearTimeout(t);
                res({ ok: false, why: 'error' });
            };
            img.src = url;
        });
    r.w3.providers = [];
    for (const prefix of providers) {
        const url = prefix + encodeURIComponent(prefix.includes('url=') ? 'https://github.com' : 'github.com');
        const got = await probeImg(url);
        r.w3.providers.push({ host: new URL(prefix).host, ...got });
    }
    r.w3.ok = r.w3.providers.length > 0 && r.w3.providers.every((p) => p.ok);
    r.w3.anyOk = r.w3.providers.some((p) => p.ok);
    return r;
};

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

let chromeProc = null;
let tmpProfile = null;

/**
 * Stop Chrome and wait for it to actually be gone.
 *
 * Deleting the profile directory while Chrome is still shutting down does not
 * work: it flushes its own writes on the way out and recreates what was just
 * removed. The first version of this script left a temporary profile behind
 * after every successful run, which the phase-1 audit caught.
 */
function stopChrome() {
    return new Promise((resolve) => {
        if (!chromeProc || chromeProc.exitCode !== null || chromeProc.killed) return resolve();
        const done = () => {
            clearTimeout(hard);
            resolve();
        };
        chromeProc.once('exit', done);
        const hard = setTimeout(() => {
            try {
                chromeProc.kill('SIGKILL');
            } catch {
                /* already gone */
            }
            setTimeout(done, 300);
        }, 4000);
        try {
            chromeProc.kill('SIGTERM');
        } catch {
            done();
        }
    });
}

/** Ordered cleanup: Chrome first, then the profile it was writing to. */
async function cleanupAsync() {
    await stopChrome();
    if (tmpProfile && !KEEP) {
        try {
            fs.rmSync(tmpProfile, { recursive: true, force: true });
        } catch {
            /* backstop below */
        }
    }
}

/**
 * Synchronous backstop for the paths that cannot await: an uncaught throw, a
 * signal, `process.exit` from somewhere unexpected. It can lose the race with
 * a shutting-down Chrome, which is exactly why cleanupAsync exists and runs
 * first on every normal path.
 */
function cleanup() {
    if (chromeProc && !chromeProc.killed) {
        try {
            chromeProc.kill('SIGKILL');
        } catch {
            /* already gone */
        }
    }
    if (tmpProfile && !KEEP) {
        try {
            fs.rmSync(tmpProfile, { recursive: true, force: true });
        } catch {
            /* best effort */
        }
    }
}
process.on('exit', cleanup);
process.on('SIGINT', () => {
    cleanup();
    process.exit(EXIT.ERROR);
});
process.on('SIGTERM', () => {
    cleanup();
    process.exit(EXIT.ERROR);
});

/**
 * The extension's own ceiling for how long it waits for a menu, read from the
 * source so the two cannot drift apart. Falls back to the value at the time of
 * writing if the source is not where this expects it.
 */
function readMenuWaitMs() {
    try {
        const src = fs.readFileSync(path.join(REPO, 'src', 'modules', 'labelMenu.ts'), 'utf8');
        const m = src.match(/const MENU_WAIT_MS\s*=\s*(\d+)/);
        if (m) return Number(m[1]);
    } catch {
        /* fall through */
    }
    return 10000;
}

function record(result, verdict, failures, probe) {
    const fp = {
        observedAt: new Date().toISOString(),
        verdict,
        // Which configured account was measured, by position, never by
        // address: this file is committed to a public repository.
        account: result.accountLabel ?? null,
        gmailBuild: probe?.gmailBuild ?? null,
        chrome: result.chromeVersion ?? null,
        // Present or not, never how many: this file is public, and a count of
        // someone's labels is theirs.
        labelRowsPresent: probe ? (probe.labelRows ?? 0) > 0 : null,
        extensionActive: probe?.extensionActive ?? null,
        // Recorded, not asserted: how long Gmail took to answer is about the
        // canary's environment, not about Gmail's structure.
        menuOpenedAfterMs: probe?.openedAfterMs ?? null,
        menuOpenedSinceClickMs: probe?.openedSinceClickMs ?? null,
        labelTriggersPresent: probe?.c1 ? (probe.c1.userLabels ?? 0) > 0 : null,
        labelNameSource: probe?.c1?.source ?? null,
        menuClasses: probe?.observed?.menuClasses ?? null,
        menuItemClasses: probe?.observed?.menuItemClasses ?? null,
        separatorClasses: probe?.observed?.separatorClasses ?? null,
        triggerClasses: probe?.observed?.triggerClasses ?? null,
        visibleMenuItems: probe?.c3?.menuItems ?? null,
        menuNodeReused: probe?.c5?.sameNode ?? null,
        // Recorded, not asserted, for the same reason as C5: whether Gmail
        // highlights by class or by stylesheet changes nothing for us, because
        // the extension falls back to a wash of its own. A change is still
        // worth seeing in the diff, and the class itself is the one Gmail
        // string this project deliberately never writes down.
        hoverAddsClass: probe?.hover?.gmailAddsClass ?? null,
        hoverClasses: probe?.hover?.gmailClasses ?? null,
        contract: {
            C1: probe?.c1?.ok ?? null,
            C2: probe?.c2?.ok ?? null,
            C3: probe?.c3?.ok ?? null,
            C4: probe?.c4?.ok ?? null,
            C5: 'recorded, not asserted',
            OURS: probe?.ours?.applicable ? probe.ours.present && probe.ours.styledLikeSibling : 'n/a',
            HOVER: 'recorded, not asserted',
            // Whether the badge's source is where ADR-030 reads it. Never the
            // count itself: this file is public.
            U1: probe?.unread?.ok ?? null,
            B1: probe?.barPlacement
                ? Boolean(probe.barPlacement.inbox?.ok && probe.barPlacement.afterSearch?.ok)
                : 'n/a',
            D1: probe?.drop ? probe.drop.ok : 'n/a',
            D2: probe?.dragSigns ? probe.dragSigns.ok : 'n/a',
            D3: probe?.drop?.row && probe?.dropInbox ? Boolean(probe.drop.star && probe.dropInbox.ok) : 'n/a',
            R1: probe?.drop?.row ? probe.drop.refresh === 'jslog' : 'n/a',
            D4: probe?.drop?.labelItems
                ? Boolean(probe.drop.tickBox === 1 && probe.drop.tickToggles && probe.drop.apply === 1)
                : 'n/a',
        },
        ownItemText: probe?.ours?.text ?? null,
        // Sender icons. Structure only: counts change with the inbox every
        // day, and recording them would rewrite this file every day too.
        senderRowClass: result.sender?.observed?.rowClass ?? null,
        senderSubjectClass: result.sender?.observed?.subjectClass ?? null,
        senderContract: result.sender
            ? {
                  S1: result.sender.s1.ok,
                  S2: result.sender.s2.ok,
                  S3: result.sender.s3.ok,
                  S4: result.sender.s4.ok,
                  W1: result.sender.w1.ok,
                  W2: result.sender.w2.ok,
                  W3: Object.fromEntries(result.sender.w3.providers.map((p) => [p.host, p.ok])),
              }
            : null,
        degradations: result.degradations ?? [],
        failures,
    };

    const fpPath = path.join(HERE, 'fingerprint.json');
    const historyPath = path.join(HERE, 'history.ndjson');
    // A rehearsal (--no-record) must not become part of the record.
    if (FLAG('--no-record')) return { fp, changed: false };

    // Append every run, including skips: the rate of change is only knowable
    // if the quiet runs are recorded too.
    try {
        fs.appendFileSync(historyPath, JSON.stringify(fp) + '\n');
        // A daily job appending for years is a file nobody ever trims. Keeping
        // the last 500 runs is well over a year of history and stays readable.
        const lines = fs.readFileSync(historyPath, 'utf8').split('\n').filter(Boolean);
        if (lines.length > 500) {
            fs.writeFileSync(historyPath, lines.slice(-500).join('\n') + '\n');
        }
    } catch {
        /* non-fatal */
    }

    // The committed fingerprint records what Gmail looks like when everything
    // works, so only a PASS may write it. A failing run that overwrote it
    // would destroy the very baseline needed to diagnose the failure, which
    // the phase-1 audit caught it doing.
    //
    // And even a PASS writes only when something it records has actually
    // moved, so the file's git history is a log of Gmail changes rather than
    // a daily timestamp commit.
    let changed = true;
    if (fs.existsSync(fpPath)) {
        try {
            const prev = JSON.parse(fs.readFileSync(fpPath, 'utf8'));
            // Everything that describes the run rather than Gmail is stripped
            // before comparing, or the file would be rewritten every single
            // day and its history would stop being a log of Gmail changes.
            const strip = (o) => {
                const c = { ...o };
                delete c.observedAt;
                delete c.account;
                delete c.chrome;
                delete c.menuOpenedAfterMs;
                delete c.menuOpenedSinceClickMs;
                return JSON.stringify(c);
            };
            changed = strip(prev) !== strip(fp);
        } catch {
            changed = true;
        }
    }
    // DEGRADED is a working state, so it may record what working looks like.
    if (changed && (verdict === 'PASS' || verdict === 'DEGRADED')) {
        fs.writeFileSync(fpPath, JSON.stringify(fp, null, 2) + '\n');
    }
    return { fp, changed };
}

/**
 * One run against one profile and one account.
 *
 * `target.account` is the address to open (null: /u/0). `target.moreToTry`
 * says whether another candidate follows; only then may a mailbox with no
 * user labels be passed over as SKIPPED, because on the last candidate there
 * is nowhere left to look and "no labels" must be reported as what it is.
 */
async function runAgainst(chrome, src, target = { account: null, accountIndex: 0, total: 0, moreToTry: false }) {
    tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'glt-canary-'));
    const files = cloneProfile(src, tmpProfile);
    const label = accountLabel(target.accountIndex, target.total);
    say(`profile: ${src} (${files} files cloned), ${label}`);

    const port = await freePort();
    chromeProc = spawn(
        chrome,
        [
            '--headless=new',
            `--remote-debugging-port=${port}`,
            `--user-data-dir=${tmpProfile}`,
            '--disable-sync',
            '--no-first-run',
            '--no-default-browser-check',
            '--window-size=1400,1000',
            '--hide-scrollbars',
            'about:blank',
        ],
        { stdio: 'ignore', detached: false }
    );

    // Wait for the debugging endpoint rather than sleeping a guessed amount.
    let browser = null;
    for (let i = 0; i < 60 && !browser; i++) {
        try {
            browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
        } catch {
            await new Promise((r) => setTimeout(r, 250));
        }
    }
    if (!browser) {
        console.error('Chrome did not expose a debugging endpoint.');
        return { code: EXIT.ERROR };
    }
    const result = { chromeVersion: browser.version?.() ?? null, accountLabel: target.account ? label : null };

    // Chrome 137 and later ignore --load-extension. This is the supported way.
    let extensionLoaded = false;
    let extensionId = null;
    try {
        if (FLAG('--no-extension')) throw new Error('skipped by --no-extension');
        const session = await browser.newBrowserCDPSession();
        extensionId = (await session.send('Extensions.loadUnpacked', { path: DIST }))?.id ?? null;
        extensionLoaded = true;
    } catch (err) {
        say(`note: could not load the extension (${err.message.split('\n')[0]}); contract checks still run`);
    }

    const ctx = browser.contexts()[0];
    const page = await ctx.newPage();
    let probe = null;
    let senderProbe = null;
    let senderEnabled = false;
    try {
        // Gmail replaces its own initial navigation, which surfaces as
        // ERR_ABORTED even though the page goes on to load perfectly. The
        // selector wait below is the real readiness signal, so a goto that
        // throws is noted and stepped over rather than treated as failure.
        // Installing an unpacked extension aborts whatever navigation the
        // browser is in the middle of, so the first goto after it reliably
        // reports ERR_ABORTED and lands on about:blank. Retrying is the fix;
        // by the second attempt the extension is installed and settled.
        for (let attempt = 1; attempt <= 3; attempt++) {
            try {
                await page.goto(gmailUrl(target.account), { waitUntil: 'commit', timeout: 90000 });
                break;
            } catch (err) {
                say(`note: navigation attempt ${attempt} reported "${hideAccount(err.message.split('\n')[0])}"`);
                await page.waitForTimeout(1500);
            }
        }
        try {
            // `attached`, not the default `visible`: the first matching
            // element is one of Gmail's own hidden system labels, so waiting
            // for visibility waits the full timeout on every single run.
            // Two waits, because they mean different things. The first is
            // "the label list exists"; the second is "Gmail has finished
            // laying it out", and only the second predicts whether a click on
            // a label's menu trigger will be answered.
            //
            // Measured on 2026-09-23: attached at 25.2s, visible at 25.3s,
            // and a click 2.3s later opened the menu. Before this was
            // explicit, the wait came from a `visible` selector that could
            // never match (Gmail's first label row is one of its own hidden
            // system labels) and therefore burned its full 60s timeout on
            // every run. That accident was load-bearing, which is the worst
            // kind of thing to leave in a canary.
            await page.waitForSelector('[data-label-name], a[href*="#label/"]', {
                state: 'attached',
                timeout: 60000,
            });
            await page.waitForSelector('a[href*="#label/"]', { state: 'visible', timeout: 90000 });
        } catch {
            /* handled by the signedIn check below */
        }
        // The extension installs its menu item after its own settings load,
        // which is not covered by any Gmail signal.
        await page.waitForTimeout(3000);
        say(`landed on: ${hideAccount(page.url())}`);
        // Sender icons first, so they draw while the menu checks run.
        senderEnabled = extensionLoaded && extensionId ? await enableSenderIcons(ctx, extensionId) : false;
        probe = await page.evaluate(PROBE);
        if (probe?.signedIn) {
            senderProbe = await page
                .evaluate(SENDER_PROBE, { fallbacks: readSenderFallbacks(), providers: readFaviconProviders() })
                .catch((err) => {
                    say(`note: the sender icons probe could not run (${err.message.split('\n')[0]})`);
                    return null;
                });
        }
        if (probe?.signedIn) {
            probe.drop = await page.evaluate(DROP_PROBE).catch(() => null);
            probe.dragSigns = await probeDragSigns(page).catch(() => null);
        }
        if (probe?.signedIn && probe.extensionActive) {
            // Last, because it navigates: every check above is judged on the
            // inbox exactly as it first loaded.
            const placement = { inbox: await page.evaluate(BAR_PLACEMENT).catch(() => null), afterSearch: null };
            await page
                .evaluate(() => {
                    location.hash = '#search/in%3Ainbox';
                })
                .catch(() => {});
            await page.waitForTimeout(4000);
            await page
                .evaluate(() => {
                    location.hash = '#inbox';
                })
                .catch(() => {});
            await page.waitForTimeout(4000);
            placement.afterSearch = await page.evaluate(BAR_PLACEMENT).catch(() => null);
            probe.barPlacement = placement;
        }
        if (probe?.signedIn && probe.drop?.row) {
            // D3's inbox half, from a label view (INBOX_PROBE). The first of up to
            // three sidebar labels with conversations in it; its name is never kept.
            const hashes = await page
                .evaluate(() =>
                    [...document.querySelectorAll('a[href*="#label/"]')]
                        .filter((a) => a.getBoundingClientRect().height > 0)
                        .map((a) => a.getAttribute('href').replace(/^[^#]*/, ''))
                        .slice(0, 3)
                )
                .catch(() => []);
            for (const hash of hashes) {
                await page.evaluate((h) => (location.hash = h), hash).catch(() => {});
                await page.waitForTimeout(4000);
                const inbox = await page.evaluate(INBOX_PROBE).catch(() => null);
                if (inbox?.rows) {
                    probe.dropInbox = inbox;
                    if (inbox.ok) break;
                }
            }
            await page.evaluate(() => (location.hash = '#inbox')).catch(() => {});
        }
    } catch (err) {
        say(`navigation failed: ${hideAccount(err.message.split('\n')[0])}`);
    } finally {
        await browser.close().catch(() => {});
    }

    if (!probe || !probe.signedIn) {
        const { fp } = record(result, 'SKIPPED', ['not signed in, or Gmail never loaded'], probe);
        if (JSON_ONLY) console.log(JSON.stringify(fp, null, 2));
        else say('SKIPPED: could not reach a signed-in Gmail. Nothing was learned; this is not a failure.');
        return { code: EXIT.SKIPPED };
    }

    // The mailbox that opened must be the one asked for. Gmail opens /u/0
    // when authuser names an account the profile does not hold, and measuring
    // somebody else's mailbox is exactly how this canary cried wolf for three
    // weeks (accounts.mjs).
    const seen = observedAccount(probe.pageTitle, probe.globals10);
    if (target.account && !seen) say(`note: Gmail did not say which account it opened; assuming ${label}`);
    if (!isExpectedAccount(target.account, seen)) {
        const why = `Gmail opened a different account than ${label}`;
        const { fp } = record(result, 'SKIPPED', [why], probe);
        if (JSON_ONLY) console.log(JSON.stringify(fp, null, 2));
        else say(`SKIPPED: ${why}. Nothing was learned; this is not a failure.`);
        return { code: EXIT.SKIPPED };
    }

    // Only judge our own item when the build actually ships it.
    let shipsOwnItem = false;
    try {
        shipsOwnItem = fs.readFileSync(path.join(DIST, 'js', 'content.js'), 'utf8').includes('glt-show-as-tabs');
    } catch {
        /* treated as not shipped */
    }
    probe.ours.applicable = shipsOwnItem;

    // An extension that never injected cannot be judged on whether its menu
    // item appeared. That is a broken canary, not a Gmail change, and calling
    // it FAIL would send us looking in the wrong place.
    if (shipsOwnItem && !probe.extensionActive) {
        const { fp } = record(result, 'SKIPPED', ['the extension under test did not inject its tab bar'], probe);
        if (JSON_ONLY) console.log(JSON.stringify(fp, null, 2));
        else say('SKIPPED: the extension did not load in the canary browser, so its menu item could not be judged.');
        return { code: EXIT.SKIPPED };
    }

    // A mailbox with no user labels has no label menu to open, so C1 to
    // HOVER would all fail and say nothing about Gmail. While another
    // candidate remains, that is a reason to look there. On the last one it
    // is reported as the FAIL it is: the account this canary was told to
    // watch has labels, and Gmail no longer shows any.
    if (!probe.c1.ok && probe.c1.userLabels === 0 && target.moreToTry) {
        const why = `${label} shows no user labels, so the label menu cannot be judged here (${probe.labelRows > 0 ? 'system rows only' : 'no label rows'})`;
        const { fp } = record(result, 'SKIPPED', [why], probe);
        if (JSON_ONLY) console.log(JSON.stringify(fp, null, 2));
        else say(`SKIPPED: ${why}.`);
        return { code: EXIT.SKIPPED, noLabels: true };
    }

    const checks = [
        [
            'C1',
            probe.c1.ok,
            `label name readable without classes (via ${probe.c1.source}, ${probe.c1.userLabels > 0 ? 'user labels found' : 'no user labels'})`,
        ],
        ['C2', probe.c2.ok, `exactly one [role="menu"] became visible (saw ${probe.c2.visibleMenus})`],
        ['C3', probe.c3.ok, `a plain [role="menuitem"] exists to clone (model: ${probe.c3.modelText})`],
        [
            'C4',
            probe.c4.ok,
            `a clone renders identically (h ${probe.c4.height} vs ${probe.c4.modelHeight}, font ${probe.c4.font}, padding ${probe.c4.padding}, colour ${probe.c4.colour})`,
        ],
    ];
    // The extension stops waiting for a menu after MENU_WAIT_MS. Read out of
    // the source rather than copied, because a copy of a constant is a copy
    // that goes stale, and a stale one here would make this canary report a
    // broken feature that is behaving exactly as built.
    const EXTENSION_MENU_WAIT_MS = readMenuWaitMs();
    const tookTooLong = (probe.openedSinceClickMs ?? 0) > EXTENSION_MENU_WAIT_MS;

    if (shipsOwnItem && tookTooLong && !probe.ours.present) {
        // Gmail took longer to open the menu than the extension waits, so an
        // absent item is the extension behaving exactly as designed. Failing
        // here would report a broken feature every time this cold headless
        // profile was slow, which is most of the reason a canary gets ignored.
        say(
            `note: Gmail took ${Math.round((probe.openedSinceClickMs ?? 0) / 1000)}s to open the menu, ` +
                `past the extension's ${EXTENSION_MENU_WAIT_MS / 1000}s ceiling. OURS not judged this run.`
        );
    } else if (shipsOwnItem) {
        checks.push([
            'OURS',
            probe.ours.present && probe.ours.styledLikeSibling === true,
            `our item is present and styled like its siblings (present ${probe.ours.present}, text ${JSON.stringify(probe.ours.text)}, styled ${probe.ours.styledLikeSibling})`,
        ]);
        // Asserted separately from OURS so a dead highlight reads as a dead
        // highlight rather than as a missing item. It is asserted at all
        // because an item that does not react to the pointer reads as broken
        // even though it works, which is the report a user actually sends.
        checks.push([
            'HOVER',
            probe.ours.highlights === true,
            `our item lights up under the pointer (Gmail adds ${JSON.stringify(probe.hover.gmailClasses)}, ours reacts ${probe.ours.highlights}, Gmail's item restored ${probe.hover.modelRestored})`,
        ]);
    }

    // --- Sender icons -------------------------------------------------------
    let shipsSenderIcons = false;
    try {
        shipsSenderIcons = fs.readFileSync(path.join(DIST, 'js', 'content.js'), 'utf8').includes('data-glt-sender');
    } catch {
        /* treated as not shipped */
    }
    const degradations = [];
    let proposal = null;
    if (shipsSenderIcons && !senderEnabled) {
        say('note: sender icons could not be switched on in the canary profile; S1 to W3 not judged this run');
    } else if (shipsSenderIcons && !senderProbe) {
        say('note: the sender icons probe returned nothing; S1 to W3 not judged this run');
    } else if (shipsSenderIcons && senderProbe.s1.senders === 0 && senderProbe.s1.anyStructure === 0) {
        // An empty inbox has no rows to judge. Calling that S1 FAIL would page
        // someone on the day they reached inbox zero. W3 needs no rows.
        say('note: the inbox shows no senders at all (empty, or not an inbox); S1 to W2 not judged this run');
        const sp = senderProbe;
        const w3 = [
            'W3',
            sp.w3.ok,
            `favicon providers answer with a real icon (${sp.w3.providers.map((p) => `${p.host} ${p.ok ? 'ok' : p.why}`).join(', ')})`,
            'weak',
        ];
        checks.push(w3);
        if (!sp.w3.ok) degradations.push(`W3: ${w3[2]}`);
    } else if (shipsSenderIcons) {
        const sp = senderProbe;
        checks.push(
            [
                'S1',
                sp.s1.ok,
                `inbox rows found by ARIA (${sp.s1.aria} rows; ${sp.s1.anyStructure} rows by structure, ${sp.s1.senders} sender attributes on the page)`,
            ],
            [
                'S2',
                sp.s2.ok,
                `rows name the sender in an email attribute (${sp.s2.withEmail} of ${sp.s1.aria}; ${sp.s2.hovercardOnly} only via the hovercard fallback)`,
            ],
            [
                'S3',
                sp.s3.ok,
                `each row's [role="link"] has a first child for the chip (${sp.s3.anchored} of ${sp.s1.aria})`,
            ],
            [
                'S4',
                sp.s4.ok,
                `our chips are drawn and rows keep their height (${sp.s4.chips} chips, ${sp.s4.icons} with icons, ${sp.s4.inAnchor} in the ARIA anchor, row heights ${JSON.stringify(sp.s4.rowHeights)})`,
            ]
        );
        const weak = [
            [
                'W1',
                sp.w1.ok,
                `the shipped row fallback ${JSON.stringify(sp.w1.selector)} matches ${sp.w1.matched} of ${sp.w1.of} rows (Gmail's shared row class today: ${JSON.stringify(sp.observed.rowClass)})`,
            ],
            [
                'W2',
                sp.w2.ok,
                `the shipped subject fallback ${JSON.stringify(sp.w2.selector)} matches ${sp.w2.matched} of ${sp.w2.of} chip containers (today: ${JSON.stringify(sp.observed.subjectClass)})`,
            ],
            [
                'W3',
                sp.w3.ok,
                `favicon providers answer with a real icon (${sp.w3.providers.map((p) => `${p.host} ${p.ok ? 'ok' : p.why}`).join(', ')})`,
            ],
        ];
        checks.push(...weak.map(([id, ok, why]) => [id, ok, why, 'weak']));
        for (const [id, ok, why] of weak) if (!ok) degradations.push(`${id}: ${why}`);
        if (sp.s2.hovercardOnly > 0)
            degradations.push(`S2: ${sp.s2.hovercardOnly} rows name their sender only through the hovercard fallback`);

        // A fallback that has rotted while the primary path still works is
        // the one case where the right new value is known exactly: it is
        // whatever Gmail calls the elements the primary path found.
        if (sp.s1.ok && sp.s3.ok && (!sp.w1.ok || !sp.w2.ok)) {
            const next = {};
            if (!sp.w1.ok && sp.observed.rowClass) next.SENDER_ROW_FALLBACK = `tr.${sp.observed.rowClass}`;
            if (!sp.w2.ok && sp.observed.subjectClass) next.SENDER_SUBJECT_FALLBACK = `.${sp.observed.subjectClass}`;
            if (Object.keys(next).length) {
                proposal = { observedAt: new Date().toISOString(), gmailBuild: probe.gmailBuild, selectors: next };
            }
        }
    }
    const proposalPath = arg('--proposal-out', path.join(HERE, 'selector-proposal.json'));
    if (proposal) fs.writeFileSync(proposalPath, JSON.stringify(proposal, null, 2) + '\n');
    else if (fs.existsSync(proposalPath)) fs.rmSync(proposalPath);

    if (probe.unread) {
        const u = probe.unread;
        const u1 = [
            'U1',
            u.ok,
            `the inbox count sits in a .TO row as .bsU beside the link, and our inbox badge copies it (row ${u.row}, count ${u.countEl}, badge matches ${u.badge === null ? 'n/a, no inbox tab' : u.badge === u.gmail})`,
            'weak',
        ];
        checks.push(u1);
        if (!u.ok) degradations.push(`U1: ${u1[2]}`);
    }
    if (probe.drop) {
        const d = probe.drop;
        const why = `with a row ticked, "Move to" found by ${d.moveTo ?? 'nothing'}, "Labels" by ${d.labels ?? 'nothing'} and "Archive" by ${d.archive ?? 'nothing'}; their menus list ${d.moveItems} and ${d.labelItems} labels by title`;
        if (d.ok) checks.push(['D1', true, why]);
        else if (d.moveTo && d.labels && d.archive && d.moveItems > 0 && d.labelItems > 0) {
            // Only the English names held: drop on a tab still works here, and
            // for nobody whose Gmail is in another language.
            checks.push(['D1', false, why, 'weak']);
            degradations.push(`D1: ${why}`);
        } else checks.push(['D1', false, why]);
    }
    if (probe.drop?.row) {
        // D3: weak. Without them only drops on Starred and Inbox stop, and they say so.
        const d = probe.drop;
        const i = probe.dropInbox;
        const inboxOk = i ? i.ok : true;
        const ok = d.star && inboxOk;
        const why =
            `the ticked row has ${d.star ? 'a' : 'no'} star button, and ` +
            (i
                ? `in a label view the toolbar has ${i.button} "Move to Inbox" button(s) and "Move to" lists the inbox ${i.menuItems} time(s) (${i.rows} row(s) tried)`
                : 'the inbox part was not read (no label view with conversations)');
        checks.push(['D3', ok, why, 'weak']);
        if (!ok) degradations.push(`D3: ${why}`);
    }
    if (probe.drop?.labelItems) {
        // D4: not weak. The default drop (replace, ADR-051) needs both; without
        // them every such drop fails closed and says so in red.
        const d = probe.drop;
        const ok = d.tickBox === 1 && d.tickToggles && d.apply === 1;
        const why = `a "Labels" item has ${d.tickBox} empty element(s) for its tick box, pressing it ${d.tickToggles ? 'ticks without applying' : 'does not tick'}, and ${d.apply} "Apply" item(s) appear`;
        checks.push(['D4', ok, why]);
    }
    if (probe.drop?.row) {
        // R1: weak. Without it, clicking the tab already showing says so instead of reloading.
        const d = probe.drop;
        const why = `Gmail's Refresh found by ${d.refresh ?? 'nothing'}`;
        checks.push(['R1', d.refresh === 'jslog', why, 'weak']);
        if (d.refresh !== 'jslog') degradations.push(`R1: ${why}`);
    }
    if (probe.dragSigns?.row) {
        const g = probe.dragSigns;
        const known = g.cursor === 'image' || g.cursor === 'grabbing';
        const why = `dragging a row, the page cursor reads ${g.cursor} and Gmail's drag box is ${g.box ? 'there' : 'missing'}`;
        if (g.ok) checks.push(['D2', true, why]);
        else if (known || g.box) {
            // One sign is enough for drops to work; the other has drifted.
            checks.push(['D2', false, why, 'weak']);
            degradations.push(`D2: ${why}`);
        } else checks.push(['D2', false, why]);
    }
    if (probe.barPlacement) {
        const { inbox, afterSearch } = probe.barPlacement;
        const show = (p) =>
            p
                ? `under toolbar ${p.underToolbar ?? false}, visible ${p.visible ?? false}, in main ${p.inMain ?? false}, gap ${p.gap ?? 'n/a'}px`
                : 'not measured';
        checks.push([
            'B1',
            Boolean(inbox?.ok && afterSearch?.ok),
            `the tab bar sits directly under the inbox toolbar, and again after a search and back (inbox: ${show(inbox)}; after search: ${show(afterSearch)})`,
        ]);
    }
    const failures = checks.filter(([, ok, , kind]) => !ok && kind !== 'weak').map(([id, , why]) => `${id}: ${why}`);
    const verdict = failures.length ? 'FAIL' : degradations.length ? 'DEGRADED' : 'PASS';
    result.sender = senderProbe;
    result.degradations = degradations;
    const { fp, changed } = record(result, verdict, failures, probe);

    if (JSON_ONLY) {
        console.log(JSON.stringify(fp, null, 2));
    } else {
        say('');
        for (const [id, ok, why, kind] of checks)
            say(`  ${ok ? 'ok  ' : kind === 'weak' ? 'WEAK' : 'FAIL'} ${id}  ${why}`);
        say('');
        say(
            `Gmail build ${probe.gmailBuild}, ${probe.labelRows > 0 ? 'label rows present' : 'no label rows'}, extension ` +
                `${probe.extensionActive ? 'active' : 'NOT active'}, menu opened after ` +
                `${Math.round((probe.openedAfterMs ?? 0) / 1000)}s on attempt ${probe.openAttempts ?? '?'}`
        );
        say(
            verdict !== 'PASS'
                ? 'fingerprint.json left alone: it records the last good state'
                : changed
                  ? 'fingerprint.json updated: something moved'
                  : 'fingerprint.json unchanged'
        );
        if (proposal) say(`proposal written: ${JSON.stringify(proposal.selectors)} (selector-proposal.json)`);
        say(
            verdict === 'PASS'
                ? 'PASS'
                : verdict === 'DEGRADED'
                  ? `DEGRADED\n  ${degradations.join('\n  ')}`
                  : `FAIL\n  ${failures.join('\n  ')}`
        );
    }
    if (verdict === 'PASS') return { code: EXIT.PASS };
    if (verdict === 'DEGRADED') return { code: EXIT.DEGRADED };
    // A run where the menu simply never appeared is the one flaky outcome this
    // canary has. Everything downstream of C2 fails with it, so a whole fresh
    // browser is a genuinely independent second opinion, and worth taking
    // before telling anyone Gmail has changed.
    const onlyC2 = !probe.c2.ok;
    return { code: EXIT.FAIL, retryable: onlyC2 };
}

/**
 * Try each candidate (account, profile) pair until one gives a verdict.
 *
 * Only a SKIPPED moves on to the next: a FAIL means the canary got where it
 * was going and found Gmail changed, which is the answer, not a reason to go
 * looking somewhere else.
 */
/**
 * Delete profile copies an earlier run left behind.
 *
 * cleanupAsync waits for Chrome to exit before deleting its profile, and
 * still, now and then, a helper process Chrome leaves running writes its
 * component caches back after the delete: 181 MB each, found twice in /tmp on
 * 2026-11-22. They held no cookies (those are deleted with the copy), but a
 * daily job that leaks a folder now and then fills a disk between reboots. So
 * each run sweeps what earlier runs left: our prefix only, and only folders
 * older than any run could still be using, so a concurrent run is never
 * touched.
 */
function sweepStaleProfiles(maxAgeMs = 6 * 60 * 60 * 1000) {
    const dir = os.tmpdir();
    let removed = 0;
    let names = [];
    try {
        names = fs.readdirSync(dir).filter((n) => n.startsWith('glt-canary-'));
    } catch {
        return 0;
    }
    for (const n of names) {
        const p = path.join(dir, n);
        try {
            const st = fs.lstatSync(p);
            if (!st.isDirectory() || st.uid !== process.getuid?.() || Date.now() - st.mtimeMs < maxAgeMs) continue;
            fs.rmSync(p, { recursive: true, force: true });
            removed++;
        } catch {
            /* not ours to worry about */
        }
    }
    if (removed) say(`note: removed ${removed} profile cop${removed === 1 ? 'y' : 'ies'} left behind by earlier runs`);
    return removed;
}

async function main() {
    if (!KEEP) sweepStaleProfiles();
    const chrome = findChrome();
    if (!chrome) {
        console.error('No Chrome binary found. Set CANARY_CHROME to its path.');
        return EXIT.ERROR;
    }
    if (!fs.existsSync(path.join(DIST, 'manifest.json'))) {
        console.error(`No built extension at ${DIST}. Run "npm run build" first.`);
        return EXIT.ERROR;
    }

    const profiles = findSourceProfiles().filter(
        (d) =>
            fs.existsSync(path.join(d, 'Default', 'Cookies')) ||
            fs.existsSync(path.join(d, 'Default', 'Network', 'Cookies'))
    );
    if (profiles.length === 0) {
        console.error('No Chrome profile with a cookie store. Pass --profile <dir> or set CANARY_SOURCE_PROFILE.');
        return EXIT.SKIPPED;
    }

    let accounts;
    try {
        accounts = readAccounts();
    } catch (err) {
        console.error(`CANARY_ACCOUNT is not valid: ${err.message}`);
        return EXIT.ERROR;
    }
    const list = buildCandidates(accounts, profiles);

    const attempt = async (c, moreToTry) => {
        const target = { ...c, total: accounts.length, moreToTry };
        let outcome = await runAgainst(chrome, c.profile, target);
        if (outcome.retryable) {
            say('the menu never opened; taking a second opinion in a fresh browser before reporting it');
            await cleanupAsync();
            outcome = await runAgainst(chrome, c.profile, target);
        }
        return outcome;
    };

    let last = EXIT.SKIPPED;
    let firstNoLabels = null;
    for (let i = 0; i < list.length; i++) {
        const outcome = await attempt(list[i], i < list.length - 1);
        last = outcome.code;
        if (last !== EXIT.SKIPPED) return last;
        if (outcome.noLabels && !firstNoLabels) firstNoLabels = list[i];
        await cleanupAsync();
        if (i < list.length - 1) say(`(trying the next candidate)`);
    }
    // Nothing gave a verdict, but a signed-in mailbox without labels was
    // passed over on the way. Reporting SKIPPED now would hide the one case
    // where "no labels" may be Gmail's doing, so that mailbox is judged.
    if (firstNoLabels) {
        say('no candidate could be judged; judging the mailbox that showed no user labels');
        last = (await attempt(firstNoLabels, false)).code;
    }
    return last;
}

/** --account, else $CANARY_ACCOUNT, else CANARY_ACCOUNT in alerts.env. */
function readAccounts() {
    let value = arg('--account', process.env.CANARY_ACCOUNT);
    if (!value) {
        try {
            value = parseEnvFile(fs.readFileSync(CONFIG_FILE, 'utf8')).CANARY_ACCOUNT;
        } catch {
            /* no alerts.env: no account configured */
        }
    }
    return parseAccounts(value);
}

main()
    .then(async (code) => {
        await cleanupAsync();
        process.exit(code);
    })
    .catch(async (err) => {
        console.error('canary error:', err);
        await cleanupAsync();
        process.exit(EXIT.ERROR);
    });
