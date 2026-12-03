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
 */

const mockRecord = jest.fn();
jest.mock('../src/modules/health', () => ({
    recordIntegrationHealth: (...args: unknown[]) => mockRecord(...args),
}));

import {
    applyLabelThroughGmail,
    installDropToTab,
    labelForTab,
    modeForView,
    DROP_TARGET_CLASS,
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
function buildGmail(labels: string[], opts: { jslog?: boolean; rows?: number } = {}): Fixture {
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
        td.append(box, subject);
        tr.appendChild(td);
        tr.getBoundingClientRect = () => visibleRect(200 + i * 30, 0, 1000, 28);
        tbody.appendChild(tr);
        fx.rows.push(tr);
        fx.boxes.push(box);
        fx.labelsOnRow.set(tr, []);
    }

    const openMenu = (role: 'menuitem' | 'menuitemcheckbox'): void => {
        document.querySelectorAll('[role="menu"]').forEach((m) => m.remove());
        const menu = document.createElement('div');
        menu.setAttribute('role', 'menu');
        menu.getBoundingClientRect = () => visibleRect(100);
        for (const name of labels) {
            const item = document.createElement('div');
            item.setAttribute('role', role);
            item.setAttribute('title', name);
            item.textContent = name;
            item.getBoundingClientRect = () => visibleRect(120);
            const ticked = fx.rows.filter((r, i) => fx.boxes[i].getAttribute('aria-checked') === 'true');
            if (role === 'menuitemcheckbox') {
                item.setAttribute(
                    'aria-checked',
                    ticked.every((r) => fx.labelsOnRow.get(r)!.includes(name)) ? 'true' : 'false'
                );
            }
            item.addEventListener('click', () => {
                fx.menuClicks.push(`${role}:${name}`);
                for (const r of ticked) fx.labelsOnRow.get(r)!.push(name);
                menu.remove();
            });
            menu.appendChild(item);
        }
        document.addEventListener('keydown', function esc(e) {
            if (e.key === 'Escape') {
                menu.remove();
                document.removeEventListener('keydown', esc);
            }
        });
        document.body.appendChild(menu);
    };

    const button = (jslog: string, name: string, role: 'menuitem' | 'menuitemcheckbox'): void => {
        const b = document.createElement('div');
        b.setAttribute('role', 'button');
        b.setAttribute('aria-label', name);
        if (opts.jslog !== false) b.setAttribute('jslog', `${jslog}; u014N:xr6bB`);
        b.getBoundingClientRect = () => (anyTicked() ? visibleRect(60) : visibleRect(0, 0, 0, 0));
        b.addEventListener('click', () => openMenu(role));
        document.body.appendChild(b);
    };
    button('56752', 'Move to', 'menuitem');
    button('56747', 'Labels', 'menuitemcheckbox');
    return fx;
}

beforeEach(() => {
    mockRecord.mockReset();
});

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

describe('modeForView', () => {
    test.each([
        ['#inbox', 'move'],
        ['#inbox/FMfcgzQbgClcJBgG', 'move'],
        ['#category/updates', 'label'],
        ['#category/promotions', 'label'],
        ['#search/is%3Aunread', 'label'],
        ['#label/Work', 'label'],
        ['#starred', 'label'],
        ['#inboxes', 'label'],
    ])('%s uses %s', (hash, mode) => {
        expect(modeForView(hash)).toBe(mode);
    });
});

describe('applyLabelThroughGmail', () => {
    test('labels an unselected conversation, then leaves it unselected as it was', async () => {
        const fx = buildGmail(['Bills/Finance', 'Work']);
        const ok = await applyLabelThroughGmail(fx.rows[0], 'Bills/Finance', 'label', { rowChecked: false, others: 0 });
        expect(ok).toBe(true);
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Bills/Finance']);
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'active', undefined);
    });

    test('moves through "Move to" from the inbox', async () => {
        const fx = buildGmail(['Work']);
        await applyLabelThroughGmail(fx.rows[1], 'Work', 'move', { rowChecked: false, others: 0 });
        expect(fx.menuClicks).toEqual(['menuitem:Work']);
    });

    test('a selected conversation keeps its selection', async () => {
        const fx = buildGmail(['Work']);
        fx.boxes[0].click();
        await applyLabelThroughGmail(fx.rows[0], 'Work', 'label', { rowChecked: true, others: 0 });
        expect(fx.labelsOnRow.get(fx.rows[0])).toEqual(['Work']);
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('true');
    });

    test('does nothing when another conversation is selected and the dragged one is not', async () => {
        const fx = buildGmail(['Work']);
        fx.boxes[1].click();
        const ok = await applyLabelThroughGmail(fx.rows[0], 'Work', 'label', { rowChecked: false, others: 1 });
        expect(ok).toBe(false);
        expect(fx.menuClicks).toEqual([]);
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
        expect(fx.boxes[1].getAttribute('aria-checked')).toBe('true');
    });

    test('a label the conversation already has is left alone', async () => {
        const fx = buildGmail(['Work']);
        fx.labelsOnRow.get(fx.rows[0])!.push('Work');
        const ok = await applyLabelThroughGmail(fx.rows[0], 'Work', 'label', { rowChecked: false, others: 0 });
        expect(ok).toBe(true);
        expect(fx.menuClicks).toEqual([]);
        expect(document.querySelector('[role="menu"]')).toBeNull();
    });

    test('never guesses between two labels Gmail shows under the same name', async () => {
        const fx = buildGmail(['Work', 'Work']);
        const ok = await applyLabelThroughGmail(fx.rows[0], 'Work', 'label', { rowChecked: false, others: 0 });
        expect(ok).toBe(false);
        expect(fx.menuClicks).toEqual([]);
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'unavailable', 'no-model');
    });

    test('a label missing from the menu changes nothing and says so', async () => {
        const fx = buildGmail(['Other']);
        const ok = await applyLabelThroughGmail(fx.rows[0], 'Work', 'move', { rowChecked: false, others: 0 });
        expect(ok).toBe(false);
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'unavailable', 'no-model');
    });

    test('finding the button only by its English name is recorded as degraded', async () => {
        const fx = buildGmail(['Work'], { jslog: false });
        const ok = await applyLabelThroughGmail(fx.rows[0], 'Work', 'label', { rowChecked: false, others: 0 });
        expect(ok).toBe(true);
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'degraded', 'fallback-button');
    });

    test('no button at all: the selection is put back and the reason recorded', async () => {
        const fx = buildGmail(['Work']);
        document.querySelectorAll('[role="button"]').forEach((b) => b.remove());
        const ok = await applyLabelThroughGmail(fx.rows[0], 'Work', 'label', { rowChecked: false, others: 0 });
        expect(ok).toBe(false);
        expect(fx.boxes[0].getAttribute('aria-checked')).toBe('false');
        expect(mockRecord).toHaveBeenLastCalledWith('dropToTab', 'unavailable', 'no-menu');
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

    function setGmailCursor(dragging: boolean): void {
        window.getComputedStyle = jest.fn((el: Element) => {
            const real = realGetComputedStyle(el);
            if (el === document.body)
                return {
                    ...real,
                    cursor: dragging ? 'url("closedhand.cur") 7 5, move' : 'auto',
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
});
