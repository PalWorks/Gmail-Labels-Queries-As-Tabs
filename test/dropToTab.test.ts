// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * dropToTab.test.ts
 *
 * Conversations dropped on a label tab get the label through Gmail's own menu
 * (ADR-037). The fixture follows what live Gmail showed on 2026-12-03: rows
 * are `tr[role="row"]` in `[role="main"]` with a `[role="checkbox"]`; the
 * "Move to" and "Labels" buttons carry `jslog` 56752 and 56747 and appear only
 * while something is selected; their menus list labels as `menuitem` and
 * `menuitemcheckbox` with the full label name in `title`; Gmail shows its own
 * cursor image on <body> while it carries conversations.
 *
 * Measured again on 2026-12-04: the label menu takes focus into its search box
 * and ignores an Escape dispatched by a script, but closes when its toolbar
 * button is pressed again or on a mousedown outside it. The fixture does the
 * same, so a test can no longer pass on an Escape that real Gmail ignores.
 */

const mockRecord = jest.fn();
const mockRecordSuccess = jest.fn().mockResolvedValue(undefined);
jest.mock('../src/modules/ratingNudge', () => ({
    recordSuccess: (...args: unknown[]) => mockRecordSuccess(...args),
}));
jest.mock('../src/modules/health', () => ({
    recordIntegrationHealth: (...args: unknown[]) => mockRecord(...args),
}));
import { isLabelMissing, resetMissingLabelsForTests } from '../src/modules/missingLabels';
import { mountTabStrip, resetTabStrip } from '../src/modules/tabStrip';

import * as fs from 'fs';
import * as path from 'path';
import {
    applyDrop,
    applyDropTo,
    dropTargetFor,
    DROP_REFUSED_CLASS,
    DROPPING_CLASS,
    isApplied,
    installDropToTab,
    labelForTab,
    labelOfView,
    labelsToTakeOff,
    modeForView,
    DROP_TARGET_CLASS,
    isGmailDragCursor,
} from '../src/modules/dropToTab';

const visibleRect = (top = 0, left = 0, width = 100, height = 20): DOMRect =>
    ({
        top,
        left,
        width,
        height,
        right: left + width,
        bottom: top + height,
        x: left,
        y: top,
        toJSON: () => ({}),
    }) as DOMRect;

/** What each test can inspect afterwards. */
interface Fixture {
    rows: HTMLElement[];
    boxes: HTMLElement[];
    menuClicks: string[];
    labelsOnRow: Map<HTMLElement, string[]>;
}

/**
 * A miniature Gmail: rows with checkboxes, toolbar buttons that show while
 * something is ticked, and menus that apply a label to the ticked rows.
 */
function buildGmail(
    labels: string[],
    opts: {
        jslog?: boolean;
        rows?: number;
        splitPane?: boolean;
        ignoresToggle?: boolean;
        neverCloses?: boolean;
        noTitles?: boolean;
        noArchive?: boolean;
        onOpen?: (menu: HTMLElement) => void;
        /** "Move to" lists the inbox, as measured 2026-12-07: no title, plus a hidden twin. */
        inboxItem?: string | false;
        /** No "Move to"; the toolbar's own "Move to Inbox" instead (a search, Sent). */
        inboxButton?: boolean;
        /** Rows start starred. */
        starred?: boolean;
        /** Rows have no star. */
        noStar?: boolean;
        /** "Labels" items have no tick box of their own (Gmail changed it). */
        noTickBox?: boolean;
        /** No "Apply" ever shows. */
        noApply?: boolean;
        /** "Apply" redraws each ticked row as a new element, as Gmail does (measured 2026-12-08). */
        redrawOnApply?: boolean;
        /** These labels' tick boxes take a press but never change (a tick Gmail did not take). */
        deadTicks?: string[];
        /** "Apply" shows this long after the tick that calls for it. */
        lateApplyMs?: number;
    } = {}
): Fixture {
    document.body.innerHTML = '';
    const main = document.createElement('div');
    main.setAttribute('role', 'main');
    const table = document.createElement('table');
    const tbody = document.createElement('tbody');
    table.appendChild(tbody);
    main.appendChild(table);
    document.body.appendChild(main);

    const fx: Fixture = { rows: [], boxes: [], menuClicks: [], labelsOnRow: new Map() };
    const anyTicked = (): boolean => fx.boxes.some((b) => b.getAttribute('aria-checked') === 'true');

    for (let i = 0; i < (opts.rows ?? 2); i++) {
        const tr = document.createElement('tr');
        tr.setAttribute('role', 'row');
        tr.id = `:r${i}`;
        const td = document.createElement('td');
        const box = document.createElement('div');
        box.setAttribute('role', 'checkbox');
        box.setAttribute('aria-checked', 'false');
        box.getBoundingClientRect = () => visibleRect(200 + i * 30);
        box.addEventListener('click', () =>
            box.setAttribute('aria-checked', box.getAttribute('aria-checked') === 'true' ? 'false' : 'true')
        );
        const subject = document.createElement('span');
        subject.textContent = `Conversation ${i}`;
        subject.setAttribute('data-legacy-thread-id', `thread-${i}`);
        td.append(box, subject);
        if (!opts.noStar) {
            // Gmail's star: aXw while not starred, gone when starred (measured 2026-12-07).
            const star = document.createElement('span');
            star.setAttribute('role', 'button');
            star.className = opts.starred ? 'T-KT xj' : 'aXw T-KT';
            star.addEventListener('click', () => {
                const on = !star.classList.contains('aXw');
                star.className = on ? 'aXw T-KT' : 'T-KT xj';
                fx.menuClicks.push(`star:${i}:${on ? 'off' : 'on'}`);
            });
            td.appendChild(star);
        }
        tr.appendChild(td);
        tr.getBoundingClientRect = () => visibleRect(200 + i * 30, 0, 1000, 28);
        tbody.appendChild(tr);
        if (opts.splitPane) {
            // Gmail's split reading pane: the snippet line is a second row with no id.
            const more = document.createElement('tr');
            more.setAttribute('role', 'row');
            const cell = document.createElement('td');
            const snippet = document.createElement('span');
            snippet.className = 'snippet';
            snippet.textContent = `Snippet ${i}`;
            cell.appendChild(snippet);
            more.appendChild(cell);
            tbody.appendChild(more);
        }
        fx.rows.push(tr);
        fx.boxes.push(box);
        fx.labelsOnRow.set(tr, []);
    }

    const openMenu = (role: 'menuitem' | 'menuitemcheckbox'): void => {
        document
            .querySelectorAll('[role="menu"]:not([data-test-panel]):not([data-test-foreign])')
            .forEach((m) => m.remove());
        const menu = document.createElement('div');
        menu.setAttribute('role', 'menu');
        menu.getBoundingClientRect = () => visibleRect(100);
        for (const name of labels) {
            const item = document.createElement('div');
            item.setAttribute('role', role);
            if (!opts.noTitles) item.setAttribute('title', name);
            item.getBoundingClientRect = () => visibleRect(120);
            const ticked = fx.rows.filter((r, i) => fx.boxes[i].getAttribute('aria-checked') === 'true');
            if (role === 'menuitemcheckbox') {
                // Gmail's three states, all read as aria-checked "true" but none
                // (measured 2026-12-08): every ticked row has it, some do, none do.
                const having = ticked.filter((r) => fx.labelsOnRow.get(r)!.includes(name)).length;
                const state = having === 0 ? 'none' : having === ticked.length ? 'all' : 'some';
                item.dataset.state = state;
                item.dataset.initial = state;
                item.setAttribute('aria-checked', state === 'none' ? 'false' : 'true');
                if (!opts.noTickBox) {
                    // The tick box ticks or unticks without applying: some, all, none, some.
                    const tick = document.createElement('div');
                    tick.getBoundingClientRect = () => visibleRect(120, 0, 16, 16);
                    tick.addEventListener('click', (e) => {
                        e.stopPropagation();
                        if (opts.deadTicks?.includes(name)) return;
                        const now = item.dataset.state!;
                        const next =
                            now === 'all'
                                ? 'none'
                                : now === 'none'
                                  ? item.dataset.initial === 'some'
                                      ? 'some'
                                      : 'all'
                                  : 'all';
                        item.dataset.state = next;
                        item.setAttribute('aria-checked', next === 'none' ? 'false' : 'true');
                        fx.menuClicks.push(`tick:${name}:${next}`);
                        syncApply();
                    });
                    item.appendChild(tick);
                }
            }
            item.appendChild(document.createTextNode(name));
            item.addEventListener('click', () => {
                fx.menuClicks.push(`${role}:${name}`);
                for (const r of ticked) fx.labelsOnRow.get(r)!.push(name);
                menu.remove();
            });
            menu.appendChild(item);
        }
        // "Apply" shows once something is ticked or unticked, and "Create new" goes.
        const apply = document.createElement('div');
        apply.setAttribute('role', 'menuitem');
        apply.textContent = 'Apply';
        const createNew = document.createElement('div');
        createNew.setAttribute('role', 'menuitem');
        createNew.textContent = 'Create new';
        const pending = (): HTMLElement[] =>
            Array.from(menu.querySelectorAll<HTMLElement>('[data-state]')).filter(
                (i) => i.dataset.state !== i.dataset.initial
            );
        const syncApply = (): void => {
            const shown = pending().length > 0 && !opts.noApply;
            const draw = (): void => {
                apply.getBoundingClientRect = () => (shown ? visibleRect(160) : visibleRect(0, 0, 0, 0));
                createNew.getBoundingClientRect = () => (shown ? visibleRect(0, 0, 0, 0) : visibleRect(160));
            };
            if (shown && opts.lateApplyMs) setTimeout(draw, opts.lateApplyMs);
            else draw();
        };
        apply.addEventListener('click', () => {
            const ticked = fx.rows.filter((r, i) => fx.boxes[i].getAttribute('aria-checked') === 'true');
            for (const i of pending()) {
                const name = i.getAttribute('title') ?? '';
                for (const r of ticked) {
                    const list = fx.labelsOnRow.get(r)!;
                    if (i.dataset.state === 'all' && !list.includes(name)) list.push(name);
                    if (i.dataset.state === 'none')
                        fx.labelsOnRow.set(
                            r,
                            list.filter((l) => l !== name)
                        );
                }
            }
            fx.menuClicks.push('apply');
            menu.remove();
            if (opts.redrawOnApply) {
                for (const old of ticked) {
                    const tr = document.createElement('tr');
                    tr.setAttribute('role', 'row');
                    tr.id = old.id;
                    tr.getBoundingClientRect = old.getBoundingClientRect;
                    tr.append(...Array.from(old.childNodes));
                    old.replaceWith(tr);
                    fx.labelsOnRow.set(tr, fx.labelsOnRow.get(old)!);
                    fx.rows[fx.rows.indexOf(old)] = tr;
                }
            }
        });
        if (role === 'menuitemcheckbox') {
            syncApply();
            menu.append(createNew, apply);
        }
        if (role === 'menuitem' && opts.inboxItem !== false) {
            for (const shown of [true, false]) {
                const item = document.createElement('div');
                item.setAttribute('role', 'menuitem');
                item.textContent = opts.inboxItem ?? 'Inbox';
                item.getBoundingClientRect = () => (shown ? visibleRect(140) : visibleRect(0, 0, 0, 0));
                item.addEventListener('click', () => {
                    fx.menuClicks.push('menuitem:INBOX');
                    menu.remove();
                });
                menu.appendChild(item);
            }
        }
        // Gmail closes the menu on a mousedown outside it, not on a scripted Escape.
        document.addEventListener('mousedown', function outside(e) {
            if (e.target === document.body && !opts.neverCloses) {
                menu.remove();
                document.removeEventListener('mousedown', outside);
            }
        });
        document.body.appendChild(menu);
        opts.onOpen?.(menu);
    };
    const menuOpen = (): boolean =>
        !!document.querySelector('[role="menu"]:not([data-test-panel]):not([data-test-foreign])');

    // Gmail's list toolbar, where the action buttons live.
    const toolbar = document.createElement('div');
    toolbar.className = 'G-atb';
    toolbar.getBoundingClientRect = () => visibleRect(60, 0, 1000, 48);
    main.prepend(toolbar);

    const button = (jslog: string, name: string, role: 'menuitem' | 'menuitemcheckbox'): void => {
        const b = document.createElement('div');
        b.setAttribute('role', 'button');
        b.setAttribute('aria-label', name);
        if (opts.jslog !== false) b.setAttribute('jslog', `${jslog}; u014N:xr6bB`);
        b.getBoundingClientRect = () => (anyTicked() ? visibleRect(60) : visibleRect(0, 0, 0, 0));
        b.addEventListener('click', () => {
            // Pressed again while its menu is open, the button closes it.
            if (menuOpen()) {
                if (!opts.ignoresToggle && !opts.neverCloses) {
                    document
                        .querySelectorAll('[role="menu"]:not([data-test-panel]):not([data-test-foreign])')
                        .forEach((m) => m.remove());
                }
                return;
            }
            openMenu(role);
        });
        toolbar.appendChild(b);
    };
    if (opts.inboxButton) {
        const b = document.createElement('div');
        b.setAttribute('role', 'button');
        b.setAttribute('aria-label', 'Move to Inbox');
        b.getBoundingClientRect = () => (anyTicked() ? visibleRect(60) : visibleRect(0, 0, 0, 0));
        b.addEventListener('click', () => {
            fx.boxes.forEach((box, i) => {
                if (box.getAttribute('aria-checked') === 'true') fx.menuClicks.push(`to-inbox:${i}`);
            });
        });
        toolbar.appendChild(b);
    } else {
        button('56752', 'Move to', 'menuitem');
    }
    button('56747', 'Labels', 'menuitemcheckbox');
    // Gmail's own sidebar link to the inbox, read for the inbox's name.
    const nav = document.createElement('div');
    nav.className = 'aim';
    const inboxLink = document.createElement('a');
    inboxLink.href = '#inbox';
    inboxLink.textContent = typeof opts.inboxItem === 'string' ? opts.inboxItem : 'Inbox';
    nav.appendChild(inboxLink);
    document.body.appendChild(nav);
    if (!opts.noArchive) {
        // Gmail's Archive button: takes the ticked conversations out of the inbox.
        const archive = document.createElement('div');
        archive.setAttribute('role', 'button');
        archive.setAttribute('aria-label', 'Archive');
        if (opts.jslog !== false) archive.setAttribute('jslog', '46743; u014N:xr6bB');
        archive.getBoundingClientRect = () => (anyTicked() ? visibleRect(60) : visibleRect(0, 0, 0, 0));
        archive.addEventListener('click', () => {
            fx.boxes.forEach((b, i) => {
                if (b.getAttribute('aria-checked') === 'true') fx.menuClicks.push(`archive:${i}`);
            });
        });
        toolbar.appendChild(archive);
    }
    return fx;
}

beforeEach(() => {
    mockRecord.mockReset();
    mockRecordSuccess.mockClear();
    window.location.hash = '#search/test';
});

/** Resolves once `test` holds, polling, or after `ms` regardless (the assertion then says what was wrong). */
async function waitUntil(test: () => boolean, ms: number): Promise<void> {
    const start = Date.now();
    while (!test() && Date.now() - start < ms) await new Promise((r) => setTimeout(r, 50));
}

/** What a mousedown would have read: the row, its conversation, the view and the selection. */
function subjectOf(fx: Fixture, i: number, rowChecked = false, others = 0) {
    return { row: fx.rows[i], thread: `thread-${i}`, hash: window.location.hash, rowChecked, others };
}

describe('labelForTab', () => {
    const tab = (type: string, value: string): HTMLElement => {
        const el = document.createElement('div');
        el.dataset.type = type;
        el.dataset.value = value;
        return el;
    };

    test.each([
        ['label', 'Work', 'Work'],
        ['label', 'Bills/Finance', 'Bills/Finance'],
        ['hash', '#label/Bills%2FFinance', 'Bills/Finance'],
        ['hash', '#label/Team+Updates/FMfcgzQbgClcJBgG', 'Team Updates'],
    ])('a %s tab for %s drops on %s', (type, value, label) => {
        expect(labelForTab(tab(type, value))).toBe(label);
    });

    test.each([
        ['hash', '#inbox'],
        ['hash', '#search/is%3Aunread'],
        ['label', 'Inbox'],
        ['label', 'SENT'],
        ['label', 'CATEGORY_PROMOTIONS'],
        ['hash', '#category/social'],
    ])('a %s tab for %s takes no drop', (type, value) => {
        expect(labelForTab(tab(type, value))).toBeNull();
    });
});

describe('labelsToTakeOff', () => {
    const tab = (type: string, value: string): HTMLElement => {
        const el = document.createElement('div');
        el.dataset.type = type;
        el.dataset.value = value;
        return el;
    };

    test('the other label tabs and the view dragged from, never the target, a system view or a search', () => {
        const tabs = [
            tab('label', 'Work'),
            tab('label', 'Clients'),
            tab('hash', '#label/Bills%2FFinance'),
            tab('hash', '#inbox'),
            tab('hash', '#search/is%3Aunread'),
            tab('label', 'work'),
        ];
        expect(labelsToTakeOff('Work', '#label/Old', tabs)).toEqual(['Old', 'Clients', 'Bills/Finance']);
        expect(labelsToTakeOff('Clients', '#inbox', tabs)).toEqual(['Work', 'Bills/Finance']);
    });
});

describe('modeForView', () => {
    test.each([
        ['#inbox', 'replace-archive'],
        ['#category/updates', 'replace-archive'],
        ['#label/Work', 'replace'],
        ['#search/is%3Aunread', 'replace'],
        ['#starred', 'replace'],
    ])('replacing: %s uses %s', (hash, mode) => {
        expect(modeForView(hash, 'replace')).toBe(mode);
    });

    test.each([
        ['#inbox', 'move'],
        ['#inbox/FMfcgzQbgClcJBgG', 'move'],
        ['#category/updates', 'label-archive'],
        ['#category/promotions', 'label-archive'],
        ['#search/is%3Aunread', 'label'],
        ['#label/Work', 'move'],
        ['#label/Bills%2FFinance', 'move'],
        ['#starred', 'label'],
        ['#inboxes', 'label'],
    ])('moving: %s uses %s', (hash, mode) => {
        expect(modeForView(hash)).toBe(mode);
        expect(modeForView(hash, 'move')).toBe(mode);
    });

    test.each(['#inbox', '#category/promotions', '#label/Work', '#search/x', '#starred'])(
        'only labelling: %s just adds the label',
        (hash) => {
            expect(modeForView(hash, 'label')).toBe('label');
        }
    );
});

describe('labelOfView', () => {
    test.each([
        ['#label/Work', 'Work'],
        ['#label/Bills%2FFinance', 'Bills/Finance'],
        ['#label/UAE%2FUAE+Company+Establishment', 'UAE/UAE Company Establishment'],
        ['#label/Work/FMfcgzQbgClcJBgG', 'Work'],
        ['#inbox', null],
        ['#search/label%3AWork', null],
    ])('%s is %s', (hash, label) => {
        expect(labelOfView(hash)).toBe(label);
    });
});

describe('applyDrop', () => {
    test('labels an unselected conversation, then leaves it unselected as it was', async () => {
        const fx = buildGmail(['Bills/Finance', 'Work']);
        const ok = isApplied(await applyDrop(subjectOf(fx, 0, false, 0), 'Bills/Finance', 'label'));
        expect(ok).toBe(true);
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Bills/Finance']);
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'active', undefined);
    });

    test('moves through "Move to" from the inbox', async () => {
        const fx = buildGmail(['Work']);
        isApplied(await applyDrop(subjectOf(fx, 1, false, 0), 'Work', 'move'));
        expect(fx.menuClicks).toEqual(['menuitem:Work']);
    });

    test("from an inbox category: labels, then archives with Gmail's own button", async () => {
        const fx = buildGmail(['Work']);
        const outcome = await applyDrop(subjectOf(fx, 0, false, 0), 'Work', 'label-archive');
        expect(outcome).toBe('moved');
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Work']);
        expect(fx.menuClicks).toEqual(['menuitemcheckbox:Work', 'archive:0']);
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'active', undefined);
    });

    test('from an inbox category with the label already on: still archived', async () => {
        const fx = buildGmail(['Work']);
        fx.labelsOnRow.get(fx.rows[0])!.push('Work');
        const outcome = await applyDrop(subjectOf(fx, 0, false, 0), 'Work', 'label-archive');
        expect(outcome).toBe('moved');
        expect(fx.menuClicks).toEqual(['archive:0']);
    });

    describe('replace: moved there and off the other tabs (1.12.1)', () => {
        test('from a label view: the target on, the view label and other tab labels off, others kept', async () => {
            const fx = buildGmail(['Old', 'Clients', 'Receipts', 'New']);
            fx.labelsOnRow.get(fx.rows[0])!.push('Old', 'Clients', 'Receipts');
            const outcome = await applyDrop(subjectOf(fx, 0, false, 0), 'New', 'replace', ['Old', 'Clients']);
            expect(outcome).toBe('moved');
            expect(fx.labelsOnRow.get(fx.rows[0])!.sort()).toEqual(['New', 'Receipts']);
            expect(fx.menuClicks).toEqual(['tick:New:all', 'tick:Old:none', 'tick:Clients:none', 'apply']);
            expect(document.querySelector('[role="menu"]')).toBeNull();
            expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
            expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'active', undefined);
        });

        test('from the inbox: applied, then archived, as a move takes it out of there', async () => {
            const fx = buildGmail(['Old', 'New']);
            fx.labelsOnRow.get(fx.rows[0])!.push('Old');
            const outcome = await applyDrop(subjectOf(fx, 0, false, 0), 'New', 'replace-archive', ['Old']);
            expect(outcome).toBe('moved');
            expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['New']);
            expect(fx.menuClicks).toEqual(['tick:New:all', 'tick:Old:none', 'apply', 'archive:0']);
        });

        test('Gmail redraws the row on Apply: the new row is archived', async () => {
            const fx = buildGmail(['Old', 'New'], { redrawOnApply: true });
            fx.labelsOnRow.get(fx.rows[0])!.push('Old');
            const outcome = await applyDrop(subjectOf(fx, 0, false, 0), 'New', 'replace-archive', ['Old']);
            expect(outcome).toBe('moved');
            expect(fx.menuClicks).toEqual(['tick:New:all', 'tick:Old:none', 'apply', 'archive:0']);
            expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'active', undefined);
        });

        test('Gmail redraws the row on Apply in a search: the new row is unticked again', async () => {
            const fx = buildGmail(['Old', 'New'], { redrawOnApply: true });
            const outcome = await applyDrop(subjectOf(fx, 0, false, 0), 'New', 'replace', ['Old']);
            expect(outcome).toBe('moved');
            expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
        });

        test('nothing to change: no Apply, the menu is closed, and it says so', async () => {
            const fx = buildGmail(['Old', 'New']);
            fx.labelsOnRow.get(fx.rows[0])!.push('New');
            const outcome = await applyDrop(subjectOf(fx, 0, false, 0), 'New', 'replace', ['Old']);
            expect(outcome).toBe('already');
            expect(fx.menuClicks).toEqual([]);
            expect(document.querySelector('[role="menu"]')).toBeNull();
        });

        test('a label to take off that Gmail does not list is skipped, not guessed at', async () => {
            const fx = buildGmail(['New']);
            const outcome = await applyDrop(subjectOf(fx, 0, false, 0), 'New', 'replace', ['Gone']);
            expect(outcome).toBe('moved');
            expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['New']);
        });

        test('several conversations: a label some carry ends on all, and one some carry comes off all', async () => {
            const fx = buildGmail(['Old', 'New'], { rows: 3 });
            fx.labelsOnRow.get(fx.rows[0])!.push('New', 'Old');
            fx.labelsOnRow.get(fx.rows[1])!.push('Old');
            fx.boxes[0].click();
            fx.boxes[1].click();
            const outcome = await applyDrop(subjectOf(fx, 0, true, 1), 'New', 'replace', ['Old']);
            expect(outcome).toBe('moved');
            expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['New']);
            expect(fx.labelsOnRow.get(fx.rows[1])).toEqual(['New']);
            expect(fx.labelsOnRow.get(fx.rows[2])).toEqual([]);
        });

        test('several conversations that all carry the target: it stays on all', async () => {
            const fx = buildGmail(['Old', 'New'], { rows: 2 });
            for (const r of fx.rows) fx.labelsOnRow.get(r)!.push('New');
            fx.labelsOnRow.get(fx.rows[1])!.push('Old');
            fx.boxes[0].click();
            fx.boxes[1].click();
            const outcome = await applyDrop(subjectOf(fx, 0, true, 1), 'New', 'replace', ['Old']);
            expect(outcome).toBe('moved');
            expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['New']);
            expect(fx.labelsOnRow.get(fx.rows[1])).toEqual(['New']);
        });

        test('several conversations that already all carry the target, nothing to take off: already', async () => {
            const fx = buildGmail(['Old', 'New'], { rows: 2 });
            for (const r of fx.rows) fx.labelsOnRow.get(r)!.push('New');
            fx.boxes[0].click();
            fx.boxes[1].click();
            const outcome = await applyDrop(subjectOf(fx, 0, true, 1), 'New', 'replace', ['Old']);
            expect(outcome).toBe('already');
            expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['New']);
            expect(document.querySelector('[role="menu"]')).toBeNull();
        });

        test('a tick Gmail did not take: nothing applied, never labels off without the new one on', async () => {
            const fx = buildGmail(['Old', 'New'], { deadTicks: ['New'] });
            fx.labelsOnRow.get(fx.rows[0])!.push('Old');
            const outcome = await applyDrop(subjectOf(fx, 0, false, 0), 'New', 'replace-archive', ['Old']);
            expect(outcome).toBe('failed');
            expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Old']);
            expect(fx.menuClicks).not.toContain('apply');
            expect(fx.menuClicks.some((c) => c.startsWith('archive'))).toBe(false);
            expect(document.querySelector('[role="menu"]')).toBeNull();
            expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'unavailable', 'tick-mismatch');
        });

        test('a label to take off that would not untick: nothing applied', async () => {
            const fx = buildGmail(['Old', 'New'], { deadTicks: ['Old'] });
            fx.labelsOnRow.get(fx.rows[0])!.push('Old');
            const outcome = await applyDrop(subjectOf(fx, 0, false, 0), 'New', 'replace', ['Old']);
            expect(outcome).toBe('failed');
            expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Old']);
            expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'unavailable', 'tick-mismatch');
        });

        test('"Apply" drawn a little late on a slow page is still found', async () => {
            const fx = buildGmail(['Old', 'New'], { lateApplyMs: 400 });
            fx.labelsOnRow.get(fx.rows[0])!.push('Old');
            const outcome = await applyDrop(subjectOf(fx, 0, false, 0), 'New', 'replace', ['Old']);
            expect(outcome).toBe('moved');
            expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['New']);
        });

        test('our own "Show as Tabs" item in the menu is never taken for "Apply"', async () => {
            const fx = buildGmail(['Old', 'New'], {
                onOpen: (menu) => {
                    const ours = document.createElement('div');
                    ours.id = 'glt-show-as-tabs';
                    ours.setAttribute('role', 'menuitem');
                    ours.textContent = 'Show as Tabs';
                    ours.getBoundingClientRect = () => visibleRect(0, 0, 0, 0);
                    menu.appendChild(ours);
                    // It shows only once something in the menu is pressed.
                    menu.addEventListener('click', () => (ours.getBoundingClientRect = () => visibleRect(180)), true);
                },
            });
            fx.labelsOnRow.get(fx.rows[0])!.push('Old');
            const outcome = await applyDrop(subjectOf(fx, 0, false, 0), 'New', 'replace', ['Old']);
            expect(outcome).toBe('moved');
            expect(fx.menuClicks).toContain('apply');
        });

        test('no tick box in the menu: nothing applied, the menu closed, and it is recorded', async () => {
            const fx = buildGmail(['Old', 'New'], { noTickBox: true });
            fx.labelsOnRow.get(fx.rows[0])!.push('Old');
            const outcome = await applyDrop(subjectOf(fx, 0, false, 0), 'New', 'replace', ['Old']);
            expect(outcome).toBe('failed');
            expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Old']);
            expect(document.querySelector('[role="menu"]')).toBeNull();
            expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
            expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'unavailable', 'no-tick-box');
        });

        test('no Apply: nothing applied, the menu closed, and it is recorded', async () => {
            const fx = buildGmail(['Old', 'New'], { noApply: true });
            fx.labelsOnRow.get(fx.rows[0])!.push('Old');
            const outcome = await applyDrop(subjectOf(fx, 0, false, 0), 'New', 'replace', ['Old']);
            expect(outcome).toBe('failed');
            expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Old']);
            expect(document.querySelector('[role="menu"]')).toBeNull();
            expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'unavailable', 'no-apply');
        });
    });

    test('no Archive button: the label stays, nothing is archived, and it is recorded', async () => {
        const fx = buildGmail(['Work'], { noArchive: true });
        const outcome = await applyDrop(subjectOf(fx, 0, false, 0), 'Work', 'label-archive');
        expect(outcome).toBe('labelled');
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Work']);
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'degraded', 'no-archive');
    });

    test('Archive found only by its English name is recorded as degraded', async () => {
        const fx = buildGmail(['Work'], { jslog: false });
        const outcome = await applyDrop(subjectOf(fx, 0, false, 0), 'Work', 'label-archive');
        expect(outcome).toBe('moved');
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'degraded', 'fallback-button');
    });

    test('a selected conversation keeps its selection', async () => {
        const fx = buildGmail(['Work']);
        fx.boxes[0].click();
        isApplied(await applyDrop(subjectOf(fx, 0, true, 0), 'Work', 'label'));
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Work']);
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('true');
    });

    test('does nothing when another conversation is selected and the dragged one is not', async () => {
        const fx = buildGmail(['Work']);
        fx.boxes[1].click();
        const ok = isApplied(await applyDrop(subjectOf(fx, 0, false, 1), 'Work', 'label'));
        expect(ok).toBe(false);
        expect(fx.menuClicks).toEqual([]);
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
        expect(fx.boxes[1].getAttribute('aria-checked')).toBe('true');
    });

    test('a label the conversation already has is left alone', async () => {
        const fx = buildGmail(['Work']);
        fx.labelsOnRow.get(fx.rows[0])!.push('Work');
        const ok = isApplied(await applyDrop(subjectOf(fx, 0, false, 0), 'Work', 'label'));
        expect(ok).toBe(true);
        expect(fx.menuClicks).toEqual([]);
        expect(document.querySelector('[role="menu"]')).toBeNull();
    });

    test('never guesses between two labels Gmail shows under the same name', async () => {
        const fx = buildGmail(['Work', 'Work']);
        const ok = isApplied(await applyDrop(subjectOf(fx, 0, false, 0), 'Work', 'label'));
        expect(ok).toBe(false);
        expect(fx.menuClicks).toEqual([]);
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
        expect(mockRecord).not.toHaveBeenCalled();
    });

    test('a label missing from the menu changes nothing and is not blamed on Gmail', async () => {
        const fx = buildGmail(['Other']);
        const ok = isApplied(await applyDrop(subjectOf(fx, 0, false, 0), 'Work', 'move'));
        expect(ok).toBe(false);
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'active');
    });

    test('finding the button only by its English name is recorded as degraded', async () => {
        const fx = buildGmail(['Work'], { jslog: false });
        const ok = isApplied(await applyDrop(subjectOf(fx, 0, false, 0), 'Work', 'label'));
        expect(ok).toBe(true);
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'degraded', 'fallback-button');
    });

    test('no button at all: the selection is put back and the reason recorded', async () => {
        const fx = buildGmail(['Work']);
        document.querySelectorAll('[role="button"]').forEach((b) => b.remove());
        const ok = isApplied(await applyDrop(subjectOf(fx, 0, false, 0), 'Work', 'label'));
        expect(ok).toBe(false);
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'unavailable', 'no-menu');
    });
});

describe('the 1.10.0 audit', () => {
    test('a label tab typed in another case still reaches the label', async () => {
        const fx = buildGmail(['Work']);
        const ok = isApplied(await applyDrop(subjectOf(fx, 0), 'work', 'label'));
        expect(ok).toBe(true);
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Work']);
    });

    test('a list redrawn since the drop changes nothing', async () => {
        const fx = buildGmail(['Work']);
        const subject = subjectOf(fx, 0);
        fx.rows[0].remove();
        expect(isApplied(await applyDrop(subject, 'Work', 'label'))).toBe(false);
        expect(fx.menuClicks).toEqual([]);
        expect(mockRecord).not.toHaveBeenCalled();
    });

    test('a row now showing another conversation changes nothing', async () => {
        const fx = buildGmail(['Work']);
        const subject = subjectOf(fx, 0);
        fx.rows[0].querySelector('[data-legacy-thread-id]')!.setAttribute('data-legacy-thread-id', 'someone-else');
        expect(isApplied(await applyDrop(subject, 'Work', 'label'))).toBe(false);
        expect(fx.menuClicks).toEqual([]);
    });

    test('a view changed since the drop changes nothing', async () => {
        const fx = buildGmail(['Work']);
        const subject = subjectOf(fx, 0);
        window.location.hash = '#starred';
        expect(isApplied(await applyDrop(subject, 'Work', 'label'))).toBe(false);
    });

    test('two visible "Labels" buttons are ambiguous, so neither is pressed', async () => {
        const fx = buildGmail(['Work']);
        const toolbar = document.querySelector('.G-atb')!;
        const twin = toolbar.querySelector('[jslog^="56747;"]')!.cloneNode(true) as HTMLElement;
        twin.getBoundingClientRect = () => visibleRect(60);
        toolbar.appendChild(twin);
        expect(isApplied(await applyDrop(subjectOf(fx, 0), 'Work', 'label'))).toBe(false);
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'unavailable', 'no-menu');
    });

    test('a button outside the list toolbar is never used', async () => {
        const fx = buildGmail(['Work']);
        const toolbar = document.querySelector('.G-atb')!;
        document.body.append(...Array.from(toolbar.children));
        expect(isApplied(await applyDrop(subjectOf(fx, 0), 'Work', 'label'))).toBe(false);
        expect(fx.menuClicks).toEqual([]);
    });
});

describe('Quick settings open beside the menu', () => {
    // Gmail's Quick settings panel is a laid-out `[role="menu"]` holding only
    // buttons (measured 2026-12-03). Taken for the menu, the drop found no
    // item, or never saw the real menu close.
    function openQuickSettings(): void {
        const panel = document.createElement('div');
        panel.setAttribute('role', 'menu');
        panel.setAttribute('data-test-panel', '');
        panel.getBoundingClientRect = () => visibleRect(64, 1544, 320, 880);
        const button = document.createElement('div');
        button.setAttribute('role', 'button');
        button.getBoundingClientRect = () => visibleRect(80, 1544, 320, 40);
        panel.appendChild(button);
        document.body.appendChild(panel);
    }

    test('a label drop still lands', async () => {
        const fx = buildGmail(['Work']);
        openQuickSettings();
        expect(isApplied(await applyDrop(subjectOf(fx, 0), 'Work', 'label'))).toBe(true);
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Work']);
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'active', undefined);
    });

    test('a move from the inbox still lands', async () => {
        const fx = buildGmail(['Work']);
        openQuickSettings();
        expect(isApplied(await applyDrop(subjectOf(fx, 1, false, 0), 'Work', 'move'))).toBe(true);
        expect(fx.menuClicks).toEqual(['menuitem:Work']);
    });
});

describe('the drag itself', () => {
    let stop: () => void;
    const realGetComputedStyle = window.getComputedStyle;

    function addTab(value: string, type = 'label'): HTMLElement {
        let bar = document.querySelector('.gmail-tabs-bar');
        if (!bar) {
            bar = document.createElement('div');
            bar.className = 'gmail-tabs-bar';
            document.body.appendChild(bar);
        }
        const tab = document.createElement('div');
        tab.className = 'gmail-tab';
        tab.dataset.type = type;
        tab.dataset.value = value;
        const left = bar.children.length * 120;
        tab.getBoundingClientRect = () => visibleRect(50, left, 100, 30);
        bar.appendChild(tab);
        return tab;
    }

    function setGmailCursor(dragging: boolean | string): void {
        window.getComputedStyle = jest.fn((el: Element) => {
            const real = realGetComputedStyle(el);
            if (el === document.body)
                return {
                    ...real,
                    cursor:
                        typeof dragging === 'string' ? dragging : dragging ? 'url("closedhand.cur") 7 5, move' : 'auto',
                } as CSSStyleDeclaration;
            return real;
        });
    }

    const mouse = (type: string, x: number, y: number, target: EventTarget = window, buttons = 1): void => {
        target.dispatchEvent(
            new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons })
        );
    };

    afterEach(() => {
        stop?.();
        window.getComputedStyle = realGetComputedStyle;
        jest.useRealTimers();
    });

    test("lights a label tab under Gmail's drag and labels the dropped conversation", async () => {
        const fx = buildGmail(['Work']);
        const tab = addTab('Work');
        stop = installDropToTab();
        setGmailCursor(true);
        const subject = fx.rows[0].querySelector('span')!;
        mouse('mousedown', 300, 210, subject);
        mouse('mousemove', 200, 120);
        mouse('mousemove', 50, 60);
        expect(tab.classList.contains(DROP_TARGET_CLASS)).toBe(true);
        mouse('mouseup', 50, 60, window, 0);
        expect(tab.classList.contains(DROP_TARGET_CLASS)).toBe(false);
        await new Promise((r) => setTimeout(r, 800));
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Work']);
        // A drop that labelled mail counts towards the rating ask (1.11.0).
        expect(mockRecordSuccess).toHaveBeenCalledTimes(1);
    });

    test("Gmail's plain grabbing cursor counts as its drag too (measured 2026-12-07)", () => {
        buildGmail(['Work']);
        const tab = addTab('Work');
        stop = installDropToTab();
        setGmailCursor('grabbing');
        mouse('mousedown', 300, 210, document.querySelector('[role="main"] tr[role="row"] span')!);
        mouse('mousemove', 50, 60);
        expect(tab.classList.contains(DROP_TARGET_CLASS)).toBe(true);
        mouse('mouseup', 300, 210, window, 0);
    });

    test.each([
        ['url("closedhand.cur") 7 5, move', true],
        ['grabbing', true],
        ['-webkit-grabbing', true],
        ['auto', false],
        ['pointer', false],
        ['grab', false],
        ['', false],
    ])('isGmailDragCursor(%p) is %p', (cursor, want) => {
        expect(isGmailDragCursor(cursor)).toBe(want);
    });

    test("Gmail's drag box alone counts as its drag, for accounts on another cursor", () => {
        buildGmail(['Work']);
        const tab = addTab('Work');
        stop = installDropToTab();
        setGmailCursor(false);
        mouse('mousedown', 300, 210, document.querySelector('[role="main"] tr[role="row"] span')!);
        const box = document.createElement('div');
        box.className = 'lE';
        box.textContent = 'Move 1 conversation';
        box.getClientRects = () => [visibleRect(200, 300, 150, 30)] as unknown as DOMRectList;
        document.body.appendChild(box);
        mouse('mousemove', 50, 60);
        expect(tab.classList.contains(DROP_TARGET_CLASS)).toBe(true);
        mouse('mouseup', 300, 210, window, 0);
        box.remove();
    });

    test('a conversation carried onto a tab with no drag sign reports it in health, and does nothing', async () => {
        const fx = buildGmail(['Work']);
        addTab('Work');
        stop = installDropToTab();
        setGmailCursor(false);
        mockRecord.mockClear();
        mouse('mousedown', 300, 210, fx.rows[0].querySelector('span')!);
        mouse('mousemove', 50, 60);
        mouse('mouseup', 50, 60, window, 0);
        expect(mockRecord).toHaveBeenCalledWith('dropToTab', 'unavailable', 'no-drag-signal');
        await new Promise((r) => setTimeout(r, 400));
        expect(fx.menuClicks).toEqual([]);
    });

    test('a click on a conversation reports nothing', () => {
        const fx = buildGmail(['Work']);
        addTab('Work');
        stop = installDropToTab();
        setGmailCursor(false);
        mockRecord.mockClear();
        mouse('mousedown', 300, 210, fx.rows[0].querySelector('span')!);
        mouse('mouseup', 300, 210, window, 0);
        expect(mockRecord).not.toHaveBeenCalled();
    });

    test('a press Gmail did not turn into a drag labels nothing', async () => {
        const fx = buildGmail(['Work']);
        const tab = addTab('Work');
        stop = installDropToTab();
        setGmailCursor(false);
        mouse('mousedown', 300, 210, fx.rows[0].querySelector('span')!);
        mouse('mousemove', 50, 60);
        expect(tab.classList.contains(DROP_TARGET_CLASS)).toBe(false);
        mouse('mouseup', 50, 60, window, 0);
        await new Promise((r) => setTimeout(r, 800));
        expect(fx.menuClicks).toEqual([]);
        expect(mockRecordSuccess).not.toHaveBeenCalled();
    });

    const dragRowToTab = async (fx: ReturnType<typeof buildGmail>): Promise<void> => {
        setGmailCursor(true);
        mouse('mousedown', 300, 210, fx.rows[0].querySelector('span')!);
        mouse('mousemove', 50, 60);
        mouse('mouseup', 50, 60, window, 0);
        await new Promise((r) => setTimeout(r, 800));
    };

    test('set to move (1.12.0 default), a drop from the inbox uses "Move to"', async () => {
        window.location.hash = '#inbox';
        const fx = buildGmail(['Work']);
        addTab('Work');
        stop = installDropToTab(() => 'move');
        await dragRowToTab(fx);
        expect(fx.menuClicks).toEqual(['menuitem:Work']);
    });

    test('by default (1.12.1) a drop from the inbox ticks in "Labels", applies, then archives', async () => {
        window.location.hash = '#inbox';
        const fx = buildGmail(['Work']);
        addTab('Work');
        stop = installDropToTab();
        await dragRowToTab(fx);
        await waitUntil(() => fx.menuClicks.includes('archive:0'), 3000);
        expect(fx.menuClicks).toEqual(['tick:Work:all', 'apply', 'archive:0']);
    });

    test('set to only add the label, a drop from the inbox uses "Labels" and archives nothing', async () => {
        window.location.hash = '#inbox';
        const fx = buildGmail(['Work']);
        addTab('Work');
        stop = installDropToTab(() => 'label');
        await dragRowToTab(fx);
        expect(fx.menuClicks).toEqual(['menuitemcheckbox:Work']);
    });

    test('moving from a category tab labels, then archives', async () => {
        window.location.hash = '#category/promotions';
        const fx = buildGmail(['Work']);
        addTab('Work');
        stop = installDropToTab(() => 'move');
        await dragRowToTab(fx);
        expect(fx.menuClicks).toEqual(['menuitemcheckbox:Work', 'archive:0']);
    });

    test('a drop on the tab of the label being viewed changes nothing and says it is already there', async () => {
        window.location.hash = '#label/Work';
        const fx = buildGmail(['Work']);
        addTab('work');
        stop = installDropToTab();
        await dragRowToTab(fx);
        expect(fx.menuClicks).toEqual([]);
        expect(document.querySelector('.glt-drop-toast.glt-drop-toast-ok')).not.toBeNull();
    });

    test('a drop on a search tab labels nothing', async () => {
        const fx = buildGmail(['Work']);
        const search = addTab('#search/is%3Aunread', 'hash');
        stop = installDropToTab();
        setGmailCursor(true);
        mouse('mousedown', 300, 210, fx.rows[0].querySelector('span')!);
        mouse('mousemove', 50, 60);
        expect(search.classList.contains(DROP_TARGET_CLASS)).toBe(false);
        mouse('mouseup', 50, 60, window, 0);
        await new Promise((r) => setTimeout(r, 800));
        expect(fx.menuClicks).toEqual([]);
    });

    test('a press on the checkbox is never a drag', async () => {
        const fx = buildGmail(['Work']);
        addTab('Work');
        stop = installDropToTab();
        setGmailCursor(true);
        mouse('mousedown', 10, 210, fx.boxes[0]);
        mouse('mousemove', 50, 60);
        mouse('mouseup', 50, 60, window, 0);
        await new Promise((r) => setTimeout(r, 800));
        expect(fx.menuClicks).toEqual([]);
    });

    test('a drag from the snippet line of a split-pane conversation labels that conversation', async () => {
        const fx = buildGmail(['Work'], { splitPane: true });
        addTab('Work');
        stop = installDropToTab();
        setGmailCursor(true);
        const snippet = document.querySelector('.snippet')!;
        mouse('mousedown', 300, 230, snippet);
        mouse('mousemove', 50, 60);
        mouse('mouseup', 50, 60, window, 0);
        await new Promise((r) => setTimeout(r, 800));
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Work']);
    });

    test('a mousedown dispatched on the document itself is ignored', () => {
        buildGmail(['Work']);
        stop = installDropToTab();
        expect(() =>
            document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, buttons: 1 }))
        ).not.toThrow();
    });

    test('a second drop made while the first is applying waits its turn', async () => {
        const fx = buildGmail(['Work', 'Home']);
        addTab('Work');
        addTab('Home');
        stop = installDropToTab();
        setGmailCursor(true);
        mouse('mousedown', 300, 210, fx.rows[0].querySelector('span')!);
        mouse('mousemove', 50, 60);
        mouse('mouseup', 50, 60, window, 0);
        mouse('mousedown', 300, 240, fx.rows[1].querySelector('span')!);
        mouse('mousemove', 170, 60);
        mouse('mouseup', 170, 60, window, 0);
        await waitUntil(() => fx.labelsOnRow.get(fx.rows[1])!.length > 0, 9000);
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Work']);
        expect(fx.labelsOnRow.get(fx.rows[1])).toEqual(['Home']);
    });

    test('a drop shows a green notice naming the label, and it goes away on its own', async () => {
        const fx = buildGmail(['Work']);
        addTab('Work');
        stop = installDropToTab(() => 'label');
        setGmailCursor(true);
        mouse('mousedown', 300, 210, fx.rows[0].querySelector('span')!);
        mouse('mousemove', 50, 60);
        mouse('mouseup', 50, 60, window, 0);
        await new Promise((r) => setTimeout(r, 800));
        const toast = document.getElementById('glt-drop-toast')!;
        expect(toast.textContent).toBe('✓Added to Work');
        expect(toast.classList.contains('glt-drop-toast-ok')).toBe(true);
        expect(toast.getAttribute('role')).toBe('status');
        await new Promise((r) => setTimeout(r, 2400));
        expect(document.getElementById('glt-drop-toast')).toBeNull();
    });

    test('a drop on a label the conversation already has says so, and is not a success moment', async () => {
        const fx = buildGmail(['Work']);
        fx.labelsOnRow.get(fx.rows[0])!.push('Work');
        addTab('Work');
        stop = installDropToTab();
        setGmailCursor(true);
        mouse('mousedown', 300, 210, fx.rows[0].querySelector('span')!);
        mouse('mousemove', 50, 60);
        mouse('mouseup', 50, 60, window, 0);
        await new Promise((r) => setTimeout(r, 1500));
        expect(document.getElementById('glt-drop-toast')!.textContent).toBe('✓Already in Work');
        expect(document.querySelector('[role="menu"]')).toBeNull();
        expect(mockRecordSuccess).not.toHaveBeenCalled();
    });

    test("the extension's own presses on Gmail do not cancel a drag the user has already started", async () => {
        const fx = buildGmail(['Work', 'Home'], { rows: 2 });
        addTab('Work');
        addTab('Home');
        stop = installDropToTab();
        setGmailCursor(true);
        mouse('mousedown', 300, 210, fx.rows[0].querySelector('span')!);
        mouse('mousemove', 50, 60);
        mouse('mouseup', 50, 60, window, 0);
        // While the first drop is being applied, the user picks up the second conversation.
        await new Promise((r) => setTimeout(r, 320));
        mouse('mousedown', 300, 240, fx.rows[1].querySelector('span')!);
        mouse('mousemove', 170, 60);
        await new Promise((r) => setTimeout(r, 700));
        mouse('mousemove', 171, 60);
        mouse('mouseup', 171, 60, window, 0);
        // Polled, not a fixed wait: under a loaded parallel run each drop's settle takes longer.
        await waitUntil(() => fx.labelsOnRow.get(fx.rows[1])!.length > 0, 9000);
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Work']);
        expect(fx.labelsOnRow.get(fx.rows[1])).toEqual(['Home']);
    }, 15000);

    test('three quick drops are all applied, in order', async () => {
        const fx = buildGmail(['Work', 'Home', 'Bills'], { rows: 3 });
        addTab('Work');
        addTab('Home');
        addTab('Bills');
        stop = installDropToTab();
        setGmailCursor(true);
        const xs = [50, 170, 290];
        for (let i = 0; i < 3; i++) {
            mouse('mousedown', 300, 210 + i * 30, fx.rows[i].querySelector('span')!);
            mouse('mousemove', xs[i], 60);
            mouse('mouseup', xs[i], 60, window, 0);
        }
        await waitUntil(() => fx.labelsOnRow.get(fx.rows[2])!.length > 0, 12000);
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Work']);
        expect(fx.labelsOnRow.get(fx.rows[1])).toEqual(['Home']);
        expect(fx.labelsOnRow.get(fx.rows[2])).toEqual(['Bills']);
    }, 20000);

    test('standing down mid-drop: no notice afterwards, and a waiting drop never starts', async () => {
        const fx = buildGmail(['Work'], { rows: 1 });
        addTab('Work');
        stop = installDropToTab();
        setGmailCursor(true);
        mouse('mousedown', 300, 210, fx.rows[0].querySelector('span')!);
        mouse('mousemove', 50, 60);
        mouse('mouseup', 50, 60, window, 0);
        stop();
        await new Promise((r) => setTimeout(r, 1500));
        expect(fx.menuClicks).toEqual([]);
        expect(document.getElementById('glt-drop-toast')).toBeNull();
    });

    test('teardown removes the listeners', async () => {
        const fx = buildGmail(['Work']);
        const tab = addTab('Work');
        stop = installDropToTab();
        stop();
        setGmailCursor(true);
        mouse('mousedown', 300, 210, fx.rows[0].querySelector('span')!);
        mouse('mousemove', 50, 60);
        expect(tab.classList.contains(DROP_TARGET_CLASS)).toBe(false);
    });

    describe('in the one-line layout (1.12.3)', () => {
        /** A row 300px wide from x=0, holding a visible tab and one scrolled out of view at x=500. */
        function oneLine(): { visible: HTMLElement; hidden: HTMLElement; next: HTMLButtonElement } {
            const bar = document.createElement('div');
            bar.className = 'gmail-tabs-bar glt-layout-scroll';
            const strip = document.createElement('div');
            strip.className = 'glt-tab-strip';
            const make = (value: string, left: number): HTMLElement => {
                const tab = document.createElement('div');
                tab.className = 'gmail-tab';
                tab.dataset.type = 'label';
                tab.dataset.value = value;
                tab.getBoundingClientRect = () => visibleRect(50, left, 100, 30);
                strip.appendChild(tab);
                return tab;
            };
            const visible = make('Work', 20);
            const hidden = make('Hidden', 500);
            const prev = document.createElement('button');
            const next = document.createElement('button');
            next.getBoundingClientRect = () => visibleRect(50, 520, 32, 32);
            prev.getBoundingClientRect = () => visibleRect(50, 480, 32, 32);
            bar.append(strip, prev, next);
            document.body.appendChild(bar);
            Object.defineProperty(strip, 'clientWidth', { get: () => 300 });
            Object.defineProperty(strip, 'scrollWidth', { get: () => 900 });
            strip.getBoundingClientRect = () => visibleRect(45, 0, 300, 40);
            (strip as unknown as { scrollTo: unknown }).scrollTo = jest.fn();
            mountTabStrip({ bar, strip, prev, next });
            return { visible, hidden, next };
        }

        afterEach(() => resetTabStrip());

        test('a tab scrolled out of view under the arrows neither lights nor takes the drop', async () => {
            const fx = buildGmail(['Work', 'Hidden']);
            const { hidden } = oneLine();
            stop = installDropToTab();
            setGmailCursor(true);
            mouse('mousedown', 300, 210, fx.rows[0].querySelector('span')!);
            mouse('mousemove', 530, 60);
            expect(hidden.classList.contains(DROP_TARGET_CLASS)).toBe(false);
            mouse('mouseup', 530, 60, window, 0);
            await new Promise((r) => setTimeout(r, 800));
            expect(fx.labelsOnRow.get(fx.rows[0]) ?? []).toEqual([]);
        });

        test('a tab in view still takes the drop', async () => {
            const fx = buildGmail(['Work', 'Hidden']);
            const { visible } = oneLine();
            stop = installDropToTab();
            setGmailCursor(true);
            mouse('mousedown', 300, 210, fx.rows[0].querySelector('span')!);
            mouse('mousemove', 60, 60);
            expect(visible.classList.contains(DROP_TARGET_CLASS)).toBe(true);
            mouse('mouseup', 60, 60, window, 0);
            await new Promise((r) => setTimeout(r, 800));
            expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Work']);
        });

        test('held over ›, the row scrolls; the drop ends it', () => {
            jest.useFakeTimers();
            buildGmail(['Work']);
            const { next } = oneLine();
            stop = installDropToTab();
            setGmailCursor(true);
            mouse('mousedown', 300, 210, document.querySelector('[role="main"] tr[role="row"] span')!);
            mouse('mousemove', 530, 60);
            expect(next.classList.contains('glt-drag-hot')).toBe(true);
            mouse('mouseup', 530, 60, window, 0);
            expect(next.classList.contains('glt-drag-hot')).toBe(false);
        });
    });
});

describe('a drop that ends without the menu showing (1.11.0)', () => {
    test('a conversation that already has the label: the menu is closed by its own button', async () => {
        const fx = buildGmail(['Work']);
        fx.labelsOnRow.get(fx.rows[0])!.push('Work');
        expect(await applyDrop(subjectOf(fx, 0), 'Work', 'label')).toBe('already');
        expect(document.querySelector('[role="menu"]')).toBeNull();
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'active', undefined);
    });

    test('when the button does not close it, a mousedown outside does', async () => {
        const fx = buildGmail(['Work'], { ignoresToggle: true });
        fx.labelsOnRow.get(fx.rows[0])!.push('Work');
        expect(await applyDrop(subjectOf(fx, 0), 'Work', 'label')).toBe('already');
        expect(document.querySelector('[role="menu"]')).toBeNull();
    });

    test('a menu that will not close is a failure, recorded as menu-stuck', async () => {
        const fx = buildGmail(['Work'], { neverCloses: true });
        fx.labelsOnRow.get(fx.rows[0])!.push('Work');
        expect(await applyDrop(subjectOf(fx, 0), 'Work', 'label')).toBe('failed');
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'unavailable', 'menu-stuck');
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
    });

    test('a missing label closes the menu without Escape', async () => {
        const fx = buildGmail(['Other']);
        expect(await applyDrop(subjectOf(fx, 0), 'Work', 'label')).toBe('missing-label');
        expect(document.querySelector('[role="menu"]')).toBeNull();
    });

    test('a label named twice closes the menu and says so', async () => {
        const fx = buildGmail(['Work', 'Work']);
        expect(await applyDrop(subjectOf(fx, 0), 'Work', 'label')).toBe('duplicate-label');
        expect(document.querySelector('[role="menu"]')).toBeNull();
    });

    test.each([
        ['label', 'labelled'],
        ['move', 'moved'],
    ] as const)('a %s drop reports %s', async (mode, outcome) => {
        const fx = buildGmail(['Work']);
        expect(await applyDrop(subjectOf(fx, 0), 'Work', mode)).toBe(outcome);
    });

    test('an ambiguous selection and a redrawn list are told apart', async () => {
        const fx = buildGmail(['Work']);
        fx.boxes[1].click();
        expect(await applyDrop(subjectOf(fx, 0, false, 1), 'Work', 'label')).toBe('ambiguous-selection');
        const subject = subjectOf(fx, 0);
        window.location.hash = '#starred';
        expect(await applyDrop(subject, 'Work', 'label')).toBe('changed');
    });

    test("Gmail's menu is hidden while it is driven, and shown again afterwards", async () => {
        const fx = buildGmail(['Work']);
        let hiddenWhileOpen = false;
        const watch = new MutationObserver(() => {
            if (document.querySelector('[role="menu"]')) {
                hiddenWhileOpen = document.documentElement.classList.contains(DROPPING_CLASS);
            }
        });
        watch.observe(document.body, { childList: true });
        await applyDrop(subjectOf(fx, 0), 'Work', 'label');
        await new Promise((r) => setTimeout(r, 0));
        watch.disconnect();
        expect(hiddenWhileOpen).toBe(true);
        expect(document.documentElement.classList.contains(DROPPING_CLASS)).toBe(false);
    });

    test('the menu is hidden without touching the opacity Gmail animates to close it', () => {
        // Pinning opacity stopped Gmail's closing transition, and the menu came
        // back open and dead (measured 2026-12-04).
        const css = fs.readFileSync(path.join(__dirname, '../src/ui/toolbar.css'), 'utf8');
        const rule = css.match(/html\.glt-dropping[^{]*\{([^}]*)\}/);
        expect(rule).not.toBeNull();
        expect(rule![1]).toMatch(/filter:\s*opacity\(0\)/);
        expect(rule![1]).not.toMatch(/(^|[;\s])opacity\s*:/);
        expect(rule![1]).not.toMatch(/visibility|display/);
    });

    test('the menu is shown again after a failure too', async () => {
        const fx = buildGmail(['Work'], { neverCloses: true });
        fx.labelsOnRow.get(fx.rows[0])!.push('Work');
        await applyDrop(subjectOf(fx, 0), 'Work', 'label');
        expect(document.documentElement.classList.contains(DROPPING_CLASS)).toBe(false);
    });

    test('isApplied counts "already" as carrying the label', async () => {
        const fx = buildGmail(['Work']);
        fx.labelsOnRow.get(fx.rows[0])!.push('Work');
        expect(isApplied(await applyDrop(subjectOf(fx, 0), 'Work', 'label'))).toBe(true);
    });
});

describe('the 1.11.0 audit', () => {
    test('a menu that closes while it settles: nothing changes, the selection is put back, the reason recorded', async () => {
        const fx = buildGmail(['Work'], { onOpen: (menu) => setTimeout(() => menu.remove(), 20) });
        expect(await applyDrop(subjectOf(fx, 0), 'Work', 'label')).toBe('failed');
        expect(fx.menuClicks).toEqual([]);
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'unavailable', 'menu-closed');
    });

    test('a menu whose items carry no names is Gmail changing, not a missing label', async () => {
        const fx = buildGmail(['Work'], { noTitles: true });
        expect(await applyDrop(subjectOf(fx, 0), 'Work', 'label')).toBe('failed');
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'unavailable', 'no-items');
        expect(document.querySelector('[role="menu"]:not([data-test-panel])')).toBeNull();
    });

    test("another extension's menu, open before the press, is never taken for Gmail's", async () => {
        const fx = buildGmail(['Work']);
        const foreign = document.createElement('div');
        foreign.setAttribute('role', 'menu');
        foreign.setAttribute('data-test-foreign', '');
        foreign.getBoundingClientRect = () => visibleRect(300);
        const item = document.createElement('div');
        item.setAttribute('role', 'menuitem');
        item.setAttribute('title', 'Something else');
        item.getBoundingClientRect = () => visibleRect(310);
        foreign.appendChild(item);
        document.body.appendChild(foreign);
        expect(await applyDrop(subjectOf(fx, 0), 'Work', 'label')).toBe('labelled');
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Work']);
    });

    test('the hidden menu is not clickable either', () => {
        const css = fs.readFileSync(path.join(__dirname, '../src/ui/toolbar.css'), 'utf8');
        const rule = css.match(/html\.glt-dropping[^{]*\{([^}]*)\}/)!;
        expect(rule[1]).toMatch(/pointer-events:\s*none/);
    });
});

describe('every tab answers a drop (1.12.0, ADR-048 and ADR-049)', () => {
    let stop: (() => void) | undefined;
    const realGetComputedStyle = window.getComputedStyle;

    function addTab(value: string, type = 'label', name = value): HTMLElement {
        let bar = document.querySelector('.gmail-tabs-bar');
        if (!bar) {
            bar = document.createElement('div');
            bar.className = 'gmail-tabs-bar';
            document.body.appendChild(bar);
        }
        const tab = document.createElement('div');
        tab.className = 'gmail-tab';
        tab.dataset.type = type;
        tab.dataset.value = value;
        const label = document.createElement('span');
        label.className = 'tab-name';
        label.textContent = name;
        tab.appendChild(label);
        const left = bar.children.length * 120;
        tab.getBoundingClientRect = () => visibleRect(50, left, 100, 30);
        bar.appendChild(tab);
        return tab;
    }

    function setDragging(on: boolean): void {
        window.getComputedStyle = jest.fn((el: Element) => {
            const real = realGetComputedStyle(el);
            if (el === document.body) return { ...real, cursor: on ? 'grabbing' : 'auto' } as CSSStyleDeclaration;
            return real;
        });
    }

    const mouse = (type: string, x: number, y: number, target: EventTarget = window, buttons = 1): void => {
        target.dispatchEvent(
            new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons })
        );
    };

    /** Drag row 0 onto the tab at x, and wait for the drop to finish. */
    async function drop(fx: Fixture, x: number): Promise<void> {
        mouse('mousedown', 300, 210, fx.rows[0].querySelector('span')!);
        mouse('mousemove', x, 60);
        mouse('mouseup', x, 60, window, 0);
        await new Promise((r) => setTimeout(r, 900));
    }

    const notice = (): { text: string; kind: string } | null => {
        const el = document.getElementById('glt-drop-toast');
        if (!el) return null;
        const kind = ['ok', 'info', 'error'].find((k) => el.classList.contains(`glt-drop-toast-${k}`)) ?? '';
        return { text: el.querySelector('.glt-drop-toast-text')?.textContent ?? '', kind };
    };

    beforeEach(() => resetMissingLabelsForTests());
    afterEach(() => {
        stop?.();
        stop = undefined;
        window.getComputedStyle = realGetComputedStyle;
    });

    test.each([
        ['label', 'Work', { kind: 'label', label: 'Work' }],
        ['hash', '#inbox', { kind: 'inbox' }],
        ['label', 'INBOX', { kind: 'inbox' }],
        ['hash', '#starred', { kind: 'starred' }],
        ['hash', '#search/meeting', { kind: 'refused', name: 'Meetings' }],
        ['hash', '#sent', { kind: 'refused', name: 'Meetings' }],
        ['hash', '#category/promotions', { kind: 'refused', name: 'Meetings' }],
    ])('a %s tab %s takes the drop as %j', (type, value, want) => {
        document.body.innerHTML = '';
        expect(dropTargetFor(addTab(value, type, 'Meetings'))).toEqual(want);
    });

    test('a search tab is lit as refused under the drag, and the drop says why, in red', async () => {
        const fx = buildGmail(['Work']);
        const meetings = addTab('#search/filename%3Aics', 'hash', 'Meetings');
        stop = installDropToTab();
        setDragging(true);
        mouse('mousedown', 300, 210, fx.rows[0].querySelector('span')!);
        mouse('mousemove', 50, 60);
        expect(meetings.classList.contains(DROP_REFUSED_CLASS)).toBe(true);
        expect(meetings.classList.contains(DROP_TARGET_CLASS)).toBe(false);
        mouse('mouseup', 50, 60, window, 0);
        expect(meetings.classList.contains(DROP_REFUSED_CLASS)).toBe(false);
        expect(notice()).toEqual({
            text: "Nothing changed: emails can't be dropped on Meetings. Drop on a label tab.",
            kind: 'error',
        });
        await new Promise((r) => setTimeout(r, 500));
        expect(fx.menuClicks).toEqual([]);
    });

    test('a carry with no drag sign says so in red, as well as in health', () => {
        const fx = buildGmail(['Work']);
        addTab('Work');
        stop = installDropToTab();
        setDragging(false);
        mouse('mousedown', 300, 210, fx.rows[0].querySelector('span')!);
        mouse('mousemove', 50, 60);
        mouse('mouseup', 50, 60, window, 0);
        expect(notice()?.kind).toBe('error');
        expect(notice()?.text).toMatch(/Gmail didn't start a drag/);
    });

    test('Inbox, from a label view: "Move to", then the inbox item, never its hidden twin', async () => {
        window.location.hash = '#label/Work';
        const fx = buildGmail(['Work', 'Home']);
        addTab('#inbox', 'hash', 'Inbox');
        stop = installDropToTab();
        setDragging(true);
        await drop(fx, 50);
        expect(fx.menuClicks).toEqual(['menuitem:INBOX']);
        await new Promise((r) => setTimeout(r, 50));
        expect(notice()?.kind).toBe('ok');
        expect(notice()?.text).toBe('Moved to Inbox');
    });

    test("Inbox matches Gmail's own word for it, in Gmail's language", async () => {
        window.location.hash = '#label/Work';
        const fx = buildGmail(['Work'], { inboxItem: 'Boîte de réception' });
        addTab('#inbox', 'hash', 'Inbox');
        stop = installDropToTab();
        setDragging(true);
        await drop(fx, 50);
        expect(fx.menuClicks).toEqual(['menuitem:INBOX']);
    });

    test('Inbox, from a search: the toolbar\'s own "Move to Inbox", and the tick put back', async () => {
        window.location.hash = '#search/receipt';
        const fx = buildGmail(['Work'], { inboxButton: true });
        addTab('#inbox', 'hash', 'Inbox');
        stop = installDropToTab();
        setDragging(true);
        await drop(fx, 50);
        expect(fx.menuClicks).toEqual(['to-inbox:0']);
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
    });

    test.each(['#inbox', '#category/updates'])(
        'Inbox, dropped from %s: already there, nothing pressed',
        async (hash) => {
            window.location.hash = hash;
            const fx = buildGmail(['Work']);
            addTab('#inbox', 'hash', 'Inbox');
            stop = installDropToTab();
            setDragging(true);
            await drop(fx, 50);
            expect(fx.menuClicks).toEqual([]);
            expect(notice()).toEqual({ text: 'Already in Inbox', kind: 'ok' });
        }
    );

    test('Inbox ignores the "only add labels" setting: it goes through "Move to", and says so in green', async () => {
        window.location.hash = '#label/Work';
        const fx = buildGmail(['Work']);
        addTab('#inbox', 'hash', 'Inbox');
        stop = installDropToTab(() => 'label');
        setDragging(true);
        await drop(fx, 50);
        expect(fx.menuClicks).toEqual(['menuitem:INBOX']);
        await new Promise((r) => setTimeout(r, 50));
        expect(notice()).toEqual({ text: 'Moved to Inbox', kind: 'ok' });
    });

    test('Inbox for someone with no labels of their own: the untitled inbox item is still found', async () => {
        window.location.hash = '#label/Work';
        const fx = buildGmail([]);
        expect(await applyDropTo(subjectOf(fx, 0), { kind: 'inbox' }, 'move')).toBe('moved');
        expect(fx.menuClicks).toEqual(['menuitem:INBOX']);
    });

    test('Inbox with neither "Move to" nor "Move to Inbox" fails closed and blames the inbox control', async () => {
        window.location.hash = '#search/receipt';
        const fx = buildGmail(['Work'], { inboxButton: true });
        document.querySelector('[aria-label="Move to Inbox"]')!.remove();
        expect(await applyDropTo(subjectOf(fx, 0), { kind: 'inbox' }, 'move')).toBe('failed');
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'unavailable', 'no-inbox');
    });

    test('a quick flick released before any mousemove saw the drag still counts as a drop', async () => {
        const fx = buildGmail(['Work']);
        addTab('Work');
        stop = installDropToTab();
        setDragging(true);
        mouse('mousedown', 300, 210, fx.rows[0].querySelector('span')!);
        mouse('mouseup', 50, 60, window, 0);
        await new Promise((r) => setTimeout(r, 900));
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Work']);
    });

    test('Inbox with no inbox in "Move to" fails closed, in red, and records why', async () => {
        window.location.hash = '#label/Work';
        const fx = buildGmail(['Work'], { inboxItem: false });
        const subject = subjectOf(fx, 0);
        expect(await applyDropTo(subject, { kind: 'inbox' }, 'move')).toBe('failed');
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'unavailable', 'no-inbox');
    });

    test("Starred: the row's own star is pressed, with no menu", async () => {
        const fx = buildGmail(['Work']);
        addTab('#starred', 'hash', 'Starred');
        stop = installDropToTab();
        setDragging(true);
        await drop(fx, 50);
        expect(fx.menuClicks).toEqual(['star:0:on']);
        expect(notice()?.text).toBe('Starred');
        expect(mockRecordSuccess).toHaveBeenCalledTimes(1);
    });

    test('Starred, already starred: says so and presses nothing', async () => {
        const fx = buildGmail(['Work'], { starred: true });
        expect(await applyDropTo(subjectOf(fx, 0), { kind: 'starred' }, 'move')).toBe('already-starred');
        expect(fx.menuClicks).toEqual([]);
    });

    test('Starred, dragging a selection: every ticked row is starred', async () => {
        const fx = buildGmail(['Work'], { rows: 3 });
        fx.boxes[0].click();
        fx.boxes[2].click();
        expect(await applyDropTo(subjectOf(fx, 0, true, 1), { kind: 'starred' }, 'move')).toBe('starred');
        expect(fx.menuClicks.sort()).toEqual(['star:0:on', 'star:2:on']);
    });

    test('Starred, an unticked row dragged while others are ticked: ambiguous, nothing starred', async () => {
        const fx = buildGmail(['Work'], { rows: 2 });
        fx.boxes[1].click();
        expect(await applyDropTo(subjectOf(fx, 0, false, 1), { kind: 'starred' }, 'move')).toBe('ambiguous-selection');
        expect(fx.menuClicks).toEqual([]);
    });

    test('Starred with no star on the row fails closed and records why', async () => {
        const fx = buildGmail(['Work'], { noStar: true });
        expect(await applyDropTo(subjectOf(fx, 0), { kind: 'starred' }, 'move')).toBe('failed');
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'unavailable', 'no-star');
    });

    test('a label the menu lacks marks its tab missing; a later drop that finds it clears the mark', async () => {
        const fx = buildGmail(['Other']);
        expect(await applyDrop(subjectOf(fx, 0), 'Work', 'label')).toBe('missing-label');
        expect(isLabelMissing('work')).toBe(true);
        const again = buildGmail(['Work']);
        expect(isApplied(await applyDrop(subjectOf(again, 0), 'Work', 'label'))).toBe(true);
        expect(isLabelMissing('Work')).toBe(false);
    });

    test('a refused drop is decided without touching Gmail', async () => {
        const fx = buildGmail(['Work']);
        expect(await applyDropTo(subjectOf(fx, 0), { kind: 'refused', name: 'Sent' }, 'move')).toBe('not-a-label');
        expect(fx.menuClicks).toEqual([]);
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
    });
});

describe('a click while a drop drives Gmail (1.12.4, support report 2026-12-16)', () => {
    let stop: (() => void) | undefined;
    afterEach(() => {
        stop?.();
        stop = undefined;
    });

    /** The user's own press on the page, which closes Gmail's open menu. */
    const userPress = (): void => {
        document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
        document.body.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
    };

    test('a click that closes the menu is retried once, and the drop lands', async () => {
        let opens = 0;
        const fx = buildGmail(['Work'], {
            onOpen: () => {
                if (++opens === 1) setTimeout(userPress, 20);
            },
        });
        stop = installDropToTab();
        expect(await applyDrop(subjectOf(fx, 0), 'Work', 'label')).toBe('labelled');
        expect(opens).toBe(2);
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Work']);
        expect(mockRecord).not.toHaveBeenCalledWith('dropToTab', 'unavailable', expect.anything());
    });

    test('a replace drop cut short before "Apply" is retried, and lands', async () => {
        let opens = 0;
        const fx = buildGmail(['Work', 'Home'], {
            onOpen: () => {
                if (++opens === 1) setTimeout(userPress, 20);
            },
        });
        stop = installDropToTab();
        const outcome = await applyDrop(subjectOf(fx, 0), 'Work', 'replace', ['Home']);
        expect(isApplied(outcome)).toBe(true);
        expect(opens).toBe(2);
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Work']);
        expect(mockRecord).not.toHaveBeenCalledWith('dropToTab', 'unavailable', expect.anything());
    });

    test('cut short twice: nothing changed, the tick put back, and Gmail is not blamed', async () => {
        let opens = 0;
        const fx = buildGmail(['Work'], {
            onOpen: () => {
                opens++;
                setTimeout(userPress, 20);
            },
        });
        stop = installDropToTab();
        expect(await applyDrop(subjectOf(fx, 0), 'Work', 'label')).toBe('interrupted');
        expect(opens).toBe(2);
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual([]);
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
        expect(mockRecord).not.toHaveBeenCalledWith('dropToTab', 'unavailable', expect.anything());
    });

    test('a menu that closes with no click is still recorded as Gmail not answering', async () => {
        const fx = buildGmail(['Work'], { onOpen: (menu) => setTimeout(() => menu.remove(), 20) });
        stop = installDropToTab();
        expect(await applyDrop(subjectOf(fx, 0), 'Work', 'label')).toBe('failed');
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'unavailable', 'menu-closed');
    });

    test('a retry waits for a held press to be released before it drives Gmail again', async () => {
        let opens = 0;
        let releasedAt = 0;
        let secondOpenAt = 0;
        const fx = buildGmail(['Work'], {
            onOpen: () => {
                opens++;
                if (opens === 2) secondOpenAt = Date.now();
                if (opens !== 1) return;
                setTimeout(() => {
                    // Pressed and held: Gmail's menu closes on the press, not on the release.
                    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, buttons: 1 }));
                    setTimeout(() => {
                        releasedAt = Date.now();
                        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
                    }, 700);
                }, 20);
            },
        });
        stop = installDropToTab();
        expect(await applyDrop(subjectOf(fx, 0), 'Work', 'label')).toBe('labelled');
        expect(opens).toBe(2);
        expect(releasedAt).toBeGreaterThan(0);
        expect(secondOpenAt).toBeGreaterThanOrEqual(releasedAt);
    });

    test('a press that leaves the menu open still stops the drop before it chooses, and the retry lands once', async () => {
        let opens = 0;
        const fx = buildGmail(['Work'], {
            onOpen: (menu) => {
                // A press inside the menu: Gmail keeps it open, but the selection may have changed.
                if (++opens !== 1) return;
                setTimeout(() => {
                    menu.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
                    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
                }, 20);
            },
        });
        stop = installDropToTab();
        expect(await applyDrop(subjectOf(fx, 0), 'Work', 'label')).toBe('labelled');
        expect(opens).toBe(2);
        expect(fx.menuClicks.filter((c) => c.includes('Work'))).toHaveLength(1);
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Work']);
    });

    test('a drop never drives Gmail while the mouse button is still held, as in the next drag', async () => {
        let openedAt = 0;
        const fx = buildGmail(['Work'], {
            onOpen: () => {
                if (!openedAt) openedAt = Date.now();
            },
        });
        stop = installDropToTab();
        document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, buttons: 1 }));
        let releasedAt = 0;
        setTimeout(() => {
            releasedAt = Date.now();
            window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
        }, 500);
        expect(await applyDrop(subjectOf(fx, 0), 'Work', 'label')).toBe('labelled');
        expect(releasedAt).toBeGreaterThan(0);
        expect(openedAt).toBeGreaterThanOrEqual(releasedAt);
    });

    test('a row Gmail reused for another conversation is never unticked by the clean-up', async () => {
        const fx = buildGmail(['Work'], {
            onOpen: (menu) => {
                fx.rows[0].querySelector('[data-legacy-thread-id]')!.setAttribute('data-legacy-thread-id', 'thread-9');
                setTimeout(() => menu.remove(), 20);
            },
        });
        expect(await applyDrop(subjectOf(fx, 0), 'Work', 'label')).toBe('failed');
        // The tick now sits on another conversation's row; pressing it would act on that one.
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('true');
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual([]);
    });

    test('a tick left on another conversation is never labelled along with the dropped one', async () => {
        const fx = buildGmail(['Work']);
        fx.boxes[1].setAttribute('aria-checked', 'true');
        expect(await applyDrop(subjectOf(fx, 0), 'Work', 'label')).toBe('ambiguous-selection');
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual([]);
        expect(fx.labelsOnRow.get(fx.rows[1])).toEqual([]);
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
        expect(fx.menuClicks).toEqual([]);
    });
});
