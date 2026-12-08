// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * starterTabs.test.ts
 *
 * Starter tabs (1.12.0, plan section 2): the packs, the tidy-up layer, the
 * "not already on the bar" filter, the single-write op, and the chooser.
 */

jest.mock('../src/utils/storage', () => {
    const actual = jest.requireActual('../src/utils/storage');
    return { ...actual, mutateSettings: jest.fn() };
});

import { applyOp, mutateSettings, Settings, Tab } from '../src/utils/storage';
import {
    addStarterTabs,
    buildStarterAdditions,
    countStarterAdditions,
    isOnBar,
    searchValue,
    sortLabels,
    starterPacks,
    packTip,
    teamDomain,
    TIDY_ITEMS,
} from '../src/modules/starterTabs';
import { createStarterPicker, LABELS_SHOWN } from '../src/modules/starterPicker';
import { tabToRuleTarget } from '../src/modules/rules';

const mockMutate = mutateSettings as jest.MockedFunction<typeof mutateSettings>;

const base = (tabs: Tab[] = []): Settings => ({
    tabs,
    rules: [],
    theme: 'light',
    showUnreadCount: true,
    senderIcons: false,
    senderIconsFavicons: false,
    senderIconsDomain: true,
    senderIconsMailbox: 'initial',
    rev: 1,
});

let n = 0;
const ids = (): string => `id-${++n}`;

describe('searches', () => {
    test('a search becomes the tab value Gmail writes for it', () => {
        expect(searchValue('is:starred')).toBe('#search/is%3Astarred');
        expect(searchValue('in:sent newer_than:14d')).toBe('#search/in%3Asent+newer_than%3A14d');
    });
});

describe('teamDomain', () => {
    test.each([
        ['me@goldsecure.com.au', 'goldsecure.com.au'],
        ['me@mail.example.co.uk', 'example.co.uk'],
        ['me@gmail.com', null],
        ['me@outlook.com', null],
        ['not an address', null],
        [null, null],
    ])('%s -> %s', (email, domain) => {
        expect(teamDomain(email)).toBe(domain);
    });
});

describe('packs', () => {
    test('four packs, nothing more (Catch up added 2026-12-07)', () => {
        expect(starterPacks('a@gmail.com').map((p) => p.id)).toEqual(['focus', 'work', 'life', 'catchup']);
    });

    test('each pack has a tooltip naming every tab it adds', () => {
        for (const p of starterPacks('a@acme.com')) {
            const tip = packTip(p);
            expect(tip).toContain(`Adds ${p.tabs.length} tabs`);
            for (const t of p.tabs) expect(tip).toContain(t.title);
        }
    });

    test('every tidy-up item has a tooltip', () => {
        for (const item of TIDY_ITEMS) expect(item.tip.length).toBeGreaterThan(10);
    });

    test('"My team" only for an organisation address, filled in with its domain', () => {
        const work = (email: string) => starterPacks(email).find((p) => p.id === 'work')!;
        expect(work('a@gmail.com').tabs.map((t) => t.title)).not.toContain('My team');
        const team = work('a@acme.com').tabs.find((t) => t.title === 'My team')!;
        expect(team.value).toBe(searchValue('from:@acme.com'));
    });

    test("every pack tab is a search tab, except Focus's Starred, which is Gmail's own view", () => {
        for (const p of starterPacks('a@acme.com'))
            for (const t of p.tabs) expect(t.value).toMatch(t.title === 'Starred' ? /^#starred$/ : /^#search\//);
    });
});

describe('tidy-up layer', () => {
    test('a rule is offered only on a tab a rule can run on', () => {
        for (const item of TIDY_ITEMS) {
            const target = tabToRuleTarget({ id: 'x', ...item.tab });
            if (item.rule) expect(target).not.toBeNull();
            else expect(target).toBeNull();
        }
    });
});

describe('sortLabels and isOnBar', () => {
    test('busiest first, then by name', () => {
        expect(
            sortLabels([
                { name: 'b', count: 1 },
                { name: 'a', count: 1 },
                { name: 'c', count: 9 },
            ]).map((l) => l.name)
        ).toEqual(['c', 'a', 'b']);
    });

    test('compared without case', () => {
        expect(isOnBar([{ id: '1', title: 'W', type: 'label', value: 'Work' }], ' work ')).toBe(true);
        expect(isOnBar([], 'Work')).toBe(false);
    });
});

describe('the Focus pack', () => {
    test("its Starred tab is Gmail's own Starred view, so a drop on it stars (1.12.1)", () => {
        const focus = starterPacks('a@gmail.com').find((p) => p.id === 'focus')!;
        expect(focus.tabs.find((t) => t.title === 'Starred')).toEqual({
            title: 'Starred',
            type: 'hash',
            value: '#starred',
        });
    });
});

describe('buildStarterAdditions', () => {
    test('labels, a pack and tidy tabs, skipping what is on the bar and repeats', () => {
        const current: Tab[] = [{ id: 'x', title: 'Starred', type: 'hash', value: '#starred' }];
        const { tabs, rules } = buildStarterAdditions(
            {
                labels: ['Clients', 'Bills/Finance'],
                pack: 'focus',
                tidy: [
                    { id: 'big', withRule: false },
                    { id: 'promotions', withRule: true },
                ],
            },
            current,
            'a@gmail.com',
            ids
        );
        expect(tabs.map((t) => t.title)).toEqual([
            'Clients',
            'Finance',
            'People, unread',
            'Important',
            'Big emails',
            'Promotions',
        ]);
        expect(tabs[1]).toMatchObject({ type: 'label', value: 'Bills/Finance' });
        const promotions = tabs.find((t) => t.title === 'Promotions')!;
        expect(rules).toEqual([{ tabId: promotions.id, action: 'archive', daysOld: 30, enabled: true }]);
    });

    test('no rule when the user did not tick it, or when the tab is already there', () => {
        const none = buildStarterAdditions(
            { labels: [], pack: null, tidy: [{ id: 'promotions', withRule: false }] },
            [],
            null,
            ids
        );
        expect(none.rules).toEqual([]);
        const there = buildStarterAdditions(
            { labels: [], pack: null, tidy: [{ id: 'promotions', withRule: true }] },
            [{ id: 'p', title: 'P', type: 'hash', value: '#category/promotions' }],
            null,
            ids
        );
        expect(there).toEqual({ tabs: [], rules: [] });
    });

    test('counts what would be added', () => {
        expect(countStarterAdditions({ labels: [], pack: 'life', tidy: [] }, [], null)).toBe(4);
        expect(countStarterAdditions({ labels: [], pack: null, tidy: [] }, [], null)).toBe(0);
    });
});

describe('the addTabs op', () => {
    const t = (id: string, value: string): Tab => ({ id, title: value, type: 'label', value });

    test('adds new tabs and their rules in one go', () => {
        const next = applyOp(base([t('a', 'A')]), {
            kind: 'addTabs',
            tabs: [t('b', 'B'), t('c', 'C')],
            rules: [{ tabId: 'c', action: 'archive', daysOld: 30, enabled: true }],
        });
        expect(next.tabs.map((x) => x.id)).toEqual(['a', 'b', 'c']);
        expect(next.rules).toHaveLength(1);
    });

    test('skips a tab already on the bar (any case), with its rule, and never doubles one', () => {
        const current = base([t('a', 'Work')]);
        const next = applyOp(current, {
            kind: 'addTabs',
            tabs: [t('b', 'work'), t('c', 'New'), t('d', 'new')],
            rules: [{ tabId: 'b', action: 'trash', daysOld: 1, enabled: true }],
        });
        expect(next.tabs.map((x) => x.id)).toEqual(['a', 'c']);
        expect(next.rules).toEqual([]);
    });

    test('nothing to add returns the same object, so nothing is written', () => {
        const current = base([t('a', 'Work')]);
        expect(applyOp(current, { kind: 'addTabs', tabs: [t('b', 'Work')], rules: [] })).toBe(current);
    });

    test('addStarterTabs sends one op', async () => {
        mockMutate.mockResolvedValue(base());
        const out = await addStarterTabs('me@acme.com', { labels: ['X'], pack: null, tidy: [] }, []);
        expect(mockMutate).toHaveBeenCalledTimes(1);
        expect(mockMutate.mock.calls[0][1]).toMatchObject({ kind: 'addTabs' });
        expect(out.added).toBe(1);
    });
});

describe('the chooser', () => {
    const labels = (k: number) => Array.from({ length: k }, (_, i) => ({ name: `L${i}`, count: k - i }));

    function open(opts: Partial<Parameters<typeof createStarterPicker>[0]> = {}) {
        const onAdd = jest.fn(async () => {});
        const onSkip = jest.fn();
        const picker = createStarterPicker({
            labels: [],
            email: 'me@acme.com',
            currentTabs: () => [],
            onAdd,
            onSkip,
            ...opts,
        });
        document.body.replaceChildren(picker.element);
        const add = picker.element.querySelector<HTMLButtonElement>('.glt-starter-add')!;
        return { picker, onAdd, onSkip, add, root: picker.element };
    }

    test('nothing is picked at first, so Add is off', () => {
        const { add, picker } = open({ labels: labels(3) });
        expect(add.disabled).toBe(true);
        expect(picker.choice()).toEqual({ labels: [], pack: null, tidy: [] });
    });

    test('a pick whose tabs are all on the bar already says so beside the greyed Add (1.12.0)', () => {
        const focus = starterPacks('me@acme.com').find((p) => p.id === 'focus')!;
        const onBar = focus.tabs.map((t, i) => ({ id: `t${i}`, ...t }));
        const { add, root } = open({ currentTabs: () => onBar });
        const note = root.querySelector<HTMLElement>('.glt-starter-allthere')!;
        expect(note.hidden).toBe(true);
        root.querySelector<HTMLButtonElement>('.glt-starter-pack')!.click();
        expect(add.disabled).toBe(true);
        expect(note.hidden).toBe(false);
        expect(note.textContent).toBe('Already on your bar.');
        expect(note.getAttribute('role')).toBe('status');
    });

    test('with nothing picked, the note stays hidden: there is nothing to explain', () => {
        const { root } = open();
        expect(root.querySelector<HTMLElement>('.glt-starter-allthere')!.hidden).toBe(true);
    });

    test('no labels: the labels layer is not shown', () => {
        const { root } = open();
        expect(root.querySelector('.glt-starter-chip')).toBeNull();
    });

    test('a label chip toggles, with a tick, and the button counts', () => {
        const { root, add, picker } = open({ labels: labels(2) });
        const chip = root.querySelector<HTMLButtonElement>('.glt-starter-chip')!;
        chip.click();
        expect(chip.getAttribute('aria-pressed')).toBe('true');
        expect(chip.textContent).toContain('✓');
        expect(add.textContent).toBe('Add 1 tab');
        expect(picker.choice().labels).toEqual(['L0']);
        chip.click();
        expect(add.disabled).toBe(true);
    });

    test('only the first labels show until asked, and "Add all" takes every one', () => {
        const { root, add } = open({ labels: labels(LABELS_SHOWN + 3) });
        const chips = Array.from(root.querySelectorAll<HTMLElement>('.glt-starter-chip'));
        expect(chips.filter((c) => !c.hidden)).toHaveLength(LABELS_SHOWN);
        const all = Array.from(root.querySelectorAll<HTMLButtonElement>('.glt-starter-link')).find((b) =>
            b.textContent!.startsWith('Add all')
        )!;
        all.click();
        expect(add.textContent).toBe(`Add ${LABELS_SHOWN + 3} tabs`);
        expect(chips.every((c) => !c.hidden)).toBe(true);
        expect(all.textContent).toBe('Clear');
        all.click();
        expect(add.disabled).toBe(true);
    });

    test('one pack at a time; pressing it again clears it', () => {
        const { root, picker } = open();
        const [focus, work] = Array.from(root.querySelectorAll<HTMLButtonElement>('.glt-starter-pack'));
        focus.click();
        work.click();
        expect(picker.choice().pack).toBe('work');
        expect(focus.getAttribute('aria-pressed')).toBe('false');
        work.click();
        expect(picker.choice().pack).toBeNull();
    });

    test('the cleanup rule can be ticked only with its tab, and goes with it', () => {
        const { root, picker } = open();
        const row = root.querySelector('#glt-starter-tidy-promotions')!.closest('.glt-starter-tidy')!;
        const [box, rule] = Array.from(row.querySelectorAll<HTMLInputElement>('input'));
        expect(rule.disabled).toBe(true);
        box.click();
        expect(rule.disabled).toBe(false);
        rule.click();
        expect(picker.choice().tidy).toEqual([{ id: 'promotions', withRule: true }]);
        box.click();
        expect(rule.checked).toBe(false);
        expect(picker.choice().tidy).toEqual([]);
    });

    test('a tidy tab already on the bar is not offered', () => {
        const { root } = open({
            currentTabs: () => [{ id: 'p', title: 'P', type: 'hash', value: '#category/promotions' }],
        });
        expect(root.querySelector('#glt-starter-tidy-promotions')).toBeNull();
    });

    test('"My team" note names the domain; none on gmail.com', () => {
        expect(open().root.textContent).toContain('@acme.com');
        expect(open({ email: 'me@gmail.com' }).root.textContent).not.toContain('My team');
    });

    test('Add hands over the choice; a failure says so and keeps the choice', async () => {
        const onAdd = jest.fn(async () => {
            throw new Error('storage is full');
        });
        const { root, add, picker } = open({ onAdd });
        root.querySelector<HTMLButtonElement>('.glt-starter-pack')!.click();
        add.click();
        expect(add.textContent).toBe('Adding…');
        await new Promise((r) => setTimeout(r, 0));
        expect(onAdd).toHaveBeenCalledWith(picker.choice());
        const error = root.querySelector<HTMLElement>('.glt-starter-error')!;
        expect(error.hidden).toBe(false);
        expect(error.textContent).toContain('storage is full');
        expect(picker.choice().pack).toBe('focus');
        expect(add.disabled).toBe(false);
    });

    test('Skip', () => {
        const { root, onSkip } = open();
        root.querySelector<HTMLButtonElement>('.glt-starter-skip')!.click();
        expect(onSkip).toHaveBeenCalled();
    });

    test('label names only ever reach text, never markup', () => {
        const { root } = open({ labels: [{ name: '<img src=x onerror=alert(1)>', count: 1 }] });
        expect(root.querySelector('img')).toBeNull();
        expect(root.textContent).toContain('<img src=x onerror=alert(1)>');
    });
});
