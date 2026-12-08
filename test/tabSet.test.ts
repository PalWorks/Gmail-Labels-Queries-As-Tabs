// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * tabSet.test.ts
 *
 * A tab set an AI assistant or a person writes (1.12.1, ADR-050): the format
 * is read strictly, never throws, names every problem, and only ever adds.
 */

import { EXAMPLE_TAB_SET, MAX_SET_TABS, parseTabSet, tabsToAdd, VIEWS } from '../src/modules/tabSet';
import { createTabSetForm } from '../src/modules/tabSetForm';
import { searchValue } from '../src/modules/starterTabs';
import { Tab } from '../src/utils/storage';

const set = (tabs: unknown[], extra: Record<string, unknown> = {}): string =>
    JSON.stringify({ gmailTabsSet: 1, tabs, ...extra });

describe('parseTabSet', () => {
    test('the published example reads cleanly', () => {
        const { tabs, problems } = parseTabSet(EXAMPLE_TAB_SET);
        expect(problems).toEqual([]);
        expect(tabs).toEqual([
            { title: 'Boss', type: 'hash', value: searchValue('from:boss@example.com is:unread'), color: 'red' },
            { title: 'Clients', type: 'label', value: 'Clients' },
            { title: 'Starred', type: 'hash', value: '#starred' },
        ]);
    });

    test('text wrapped in a ```json fence, as assistants write it, is read', () => {
        expect(parseTabSet('Here you go:\n```json\n' + set([{ view: 'inbox' }]) + '\n```').tabs).toHaveLength(1);
    });

    test('titles default sensibly: a nested label by its last part, a search by itself, a view by name', () => {
        const { tabs } = parseTabSet(
            set([{ label: 'Work/Clients' }, { search: 'is:starred' }, { view: '#category/promotions' }])
        );
        expect(tabs.map((t) => t.title)).toEqual(['Clients', 'is:starred', 'Promotions']);
    });

    test('colours by name, any case, grey as gray', () => {
        const { tabs, problems } = parseTabSet(
            set([
                { view: 'inbox', color: 'Grey' },
                { view: 'sent', color: 'BLUE' },
            ])
        );
        expect(tabs.map((t) => t.color)).toEqual(['gray', 'blue']);
        expect(problems).toEqual([]);
    });

    test.each([
        ['not JSON', 'make me some tabs', /not a tab set/],
        ['another version', JSON.stringify({ gmailTabsSet: 2, tabs: [{ view: 'inbox' }] }), /must be 1/],
        ['a backup file instead', JSON.stringify({ version: 1, tabs: [] }), /must be 1/],
        ['no tabs', set([]), /no tabs/],
        ['an array', '[1,2]', /not a tab set/],
    ])('%s is refused with a reason', (_name, text, reason) => {
        const r = parseTabSet(text);
        expect(r.tabs).toEqual([]);
        expect(r.problems.join(' ')).toMatch(reason);
    });

    test('one bad tab is named, and the good ones are kept', () => {
        const r = parseTabSet(
            set([
                { view: 'inbox' },
                { label: 'A', search: 'b' },
                { view: 'nowhere' },
                { title: 'x', color: 'chartreuse', label: 'Ok' },
                'nonsense',
            ])
        );
        expect(r.tabs.map((t) => t.value)).toEqual(['#inbox', 'Ok']);
        expect(r.tabs[1].color).toBeUndefined();
        expect(r.problems).toEqual([
            'Tab 2 needs exactly one of label, search or view.',
            'Tab 3: "nowhere" is not a Gmail view.',
            'Tab 4: "chartreuse" is not one of the tab colours, so none is used.',
            'Tab 5 is not a tab.',
        ]);
    });

    test('a repeat within the set is added once', () => {
        expect(parseTabSet(set([{ label: 'Work' }, { label: 'work' }])).tabs).toHaveLength(1);
    });

    test(`at most ${MAX_SET_TABS} tabs, and it says so`, () => {
        const many = Array.from({ length: MAX_SET_TABS + 5 }, (_, i) => ({ label: `L${i}` }));
        const r = parseTabSet(set(many));
        expect(r.tabs).toHaveLength(MAX_SET_TABS);
        expect(r.problems[0]).toMatch(`first ${MAX_SET_TABS}`);
    });

    test('a huge paste is refused before it is parsed', () => {
        expect(parseTabSet('x'.repeat(40 * 1024)).problems).toEqual(['That is too long to be a tab set.']);
    });

    test('control characters in names are made spaces, and empty names refused', () => {
        const r = parseTabSet(set([{ label: 'A\u0000B' }, { label: '   ' }]));
        expect(r.tabs[0].value).toBe('A B');
        expect(r.problems).toEqual(['Tab 2 has no label name.']);
    });

    test('a long title is cut, never refused', () => {
        const r = parseTabSet(set([{ search: 'x'.repeat(200) }]));
        expect(r.tabs[0].title.length).toBeLessThanOrEqual(60);
    });

    test('every view it accepts is one Gmail opens by address; Important as its search (1.12.1)', () => {
        for (const v of VIEWS) {
            const want = v === 'important' ? '#search/is%3Aimportant' : `#${v}`;
            expect(parseTabSet(set([{ view: v }])).tabs[0].value).toBe(want);
        }
        expect(parseTabSet(set([{ view: 'important' }])).tabs[0].title).toBe('Important');
    });

    test('empty text is no problem, just nothing yet', () => {
        expect(parseTabSet('   ')).toEqual({ tabs: [], problems: [] });
    });
});

describe('tabsToAdd', () => {
    test('skips what is on the bar, compared without case, and gives fresh ids', () => {
        const current: Tab[] = [{ id: '1', title: 'Work', type: 'label', value: 'work' }];
        let n = 0;
        const added = tabsToAdd(
            parseTabSet(set([{ label: 'Work' }, { view: 'inbox', color: 'red' }])).tabs,
            current,
            () => `id${++n}`
        );
        expect(added).toEqual([{ id: 'id1', title: 'Inbox', type: 'hash', value: '#inbox', color: 'red' }]);
    });
});

describe('the form', () => {
    function open(current: Tab[] = []) {
        const onAdd = jest.fn().mockResolvedValue(undefined);
        const onCancel = jest.fn();
        const form = createTabSetForm({ currentTabs: () => current, onAdd, onCancel });
        document.body.replaceChildren(form.element);
        const type = (text: string) => {
            form.input.value = text;
            form.input.dispatchEvent(new Event('input'));
        };
        const add = form.element.querySelector<HTMLButtonElement>('.glt-tabset-add')!;
        return { form, type, add, onAdd, onCancel };
    }

    test('nothing to add until a good set is pasted', () => {
        const { add } = open();
        expect(add.disabled).toBe(true);
        expect(add.textContent).toBe('Add tabs');
    });

    test('a pasted set is previewed, counted, and Add sends exactly those tabs', async () => {
        const { type, add, onAdd, form } = open([{ id: 'x', title: 'Inbox', type: 'hash', value: '#inbox' }]);
        type(set([{ view: 'inbox' }, { label: 'Clients', color: 'green' }, { search: 'is:unread' }]));
        const items = Array.from(form.element.querySelectorAll('.glt-tabset-tab')).map((li) => li.textContent);
        expect(items).toEqual(['Clientslabel', 'is:unreadsearch']);
        expect(form.element.querySelector('.glt-tabset-note')!.textContent).toBe('1 is already on your bar.');
        expect(add.textContent).toBe('Add 2 tabs');
        add.click();
        await new Promise((r) => setTimeout(r, 0));
        expect(onAdd).toHaveBeenCalledWith([
            expect.objectContaining({ title: 'Clients', value: 'Clients', color: 'green' }),
            expect.objectContaining({ title: 'is:unread', type: 'hash' }),
        ]);
    });

    test('problems are listed, as text', () => {
        const { type, form } = open();
        type(set([{ view: '<img src=x onerror=alert(1)>' }]));
        const problems = form.element.querySelector('.glt-tabset-problems')!;
        expect(problems.querySelector('img')).toBeNull();
        expect(problems.textContent).toContain('<img');
    });

    test('a failed save keeps the text and says so', async () => {
        const { type, add, onAdd, form } = open();
        onAdd.mockRejectedValueOnce(new Error('Settings are full'));
        type(set([{ label: 'Clients' }]));
        add.click();
        await new Promise((r) => setTimeout(r, 0));
        await new Promise((r) => setTimeout(r, 0));
        const error = form.element.querySelector<HTMLElement>('.glt-tabset-error')!;
        expect(error.hidden).toBe(false);
        expect(error.textContent).toBe('Nothing was added: Settings are full');
        expect(form.input.value).toContain('Clients');
        expect(add.disabled).toBe(false);
    });

    test('Cancel cancels', () => {
        const { form, onCancel } = open();
        form.element.querySelector<HTMLButtonElement>('.glt-tabset-cancel')!.click();
        expect(onCancel).toHaveBeenCalled();
    });

    test('the text box has a name and suggests the format', () => {
        const { form } = open();
        expect(form.input.getAttribute('aria-label')).toBe('Tab set');
        expect(form.input.placeholder).toContain('gmailTabsSet');
    });
});
