// SPDX-License-Identifier: AGPL-3.0-only
/**
 * tabSet.ts
 *
 * A tab set: a short list of tabs, written as text by a person or an AI
 * assistant, that the extension adds to the bar (1.12.1, ADR-050). It is the
 * agent-friendly alternative to a command-line tool: an agent writes the text,
 * the user pastes it into Settings or Configure tabs, sees what it adds, and
 * presses Add. Nothing to install, no new permission.
 *
 * The format is a public contract (documented on the website and in its
 * llms.txt), so it stays small and stable:
 *
 *   {
 *     "gmailTabsSet": 1,
 *     "tabs": [
 *       { "title": "Boss", "search": "from:boss is:unread", "color": "red" },
 *       { "title": "Clients", "label": "Clients" },
 *       { "view": "starred" }
 *     ]
 *   }
 *
 * Each tab has exactly one of `label` (a Gmail label's name), `search` (a
 * Gmail search, as typed in Gmail's search box) or `view` (one of VIEWS), an
 * optional `title` and an optional `color` from the twelve tab colours. Rules
 * are deliberately not part of it: a cleanup rule is a separate, considered
 * step in Automation rules.
 *
 * A set only ever adds. Tabs already on the bar are skipped, and nothing else
 * is touched, unlike a backup import, which replaces everything. Every string
 * here is user data and reaches the page only through textContent.
 */

import { Tab } from '../utils/storage';
import { TabColor, isValidTabColor } from '../utils/colors';
import { isOnBar, searchValue } from './starterTabs';

/** The format's version. A set with any other value is refused, not guessed at. */
export const TAB_SET_VERSION = 1;
/** Most tabs one set may add; Chrome's sync storage holds about 8 KB per account. */
export const MAX_SET_TABS = 30;
/** Most characters of pasted text read; a set is far smaller than this. */
export const MAX_SET_CHARS = 32 * 1024;
const MAX_TITLE = 60;
const MAX_VALUE = 500;

/** Gmail's own views a tab may open, by the name the address uses. */
export const VIEWS: readonly string[] = [
    'inbox',
    'starred',
    'snoozed',
    'important',
    'sent',
    'scheduled',
    'drafts',
    'all',
    'spam',
    'trash',
    'category/social',
    'category/updates',
    'category/forums',
    'category/promotions',
];

/**
 * Views whose address is not `#` and the name. Gmail's Important view did not
 * open as `#important` (nor as `#imp`) on an account that hides it (measured
 * 2026-12-08), so it opens as the search for the same mail, which works on
 * every account.
 */
const VIEW_ADDRESS: Readonly<Record<string, string>> = {
    important: '#search/is%3Aimportant',
};

/** Friendly names for views, for a tab with no title of its own. */
const VIEW_TITLES: Readonly<Record<string, string>> = {
    inbox: 'Inbox',
    starred: 'Starred',
    snoozed: 'Snoozed',
    important: 'Important',
    sent: 'Sent',
    scheduled: 'Scheduled',
    drafts: 'Drafts',
    all: 'All Mail',
    spam: 'Spam',
    trash: 'Bin',
    'category/social': 'Social',
    'category/updates': 'Updates',
    'category/forums': 'Forums',
    'category/promotions': 'Promotions',
};

/** A tab a set will add, before it has an id. */
export interface SetTab {
    title: string;
    type: Tab['type'];
    value: string;
    color?: TabColor;
}

export interface ParsedTabSet {
    /** The tabs the set describes, in its order, repeats within the set removed. */
    tabs: SetTab[];
    /** One short line per problem, in the user's terms. Empty when the whole set is good. */
    problems: string[];
}

/** Agents often wrap what they write in a ```json fence; take what is inside. */
function unfence(text: string): string {
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    return (fenced ? fenced[1] : text).trim();
}

function cleanString(value: unknown, max: number): string | null {
    if (typeof value !== 'string') return null;
    // Control characters become spaces: a name with a line break or a NUL in it
    // is pasted junk, not a label. By code point, which the lint rule allows.
    const s = Array.from(value, (c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? ' ' : c))
        .join('')
        .trim();
    return s && s.length <= max ? s : null;
}

/** A pasted value, short enough to quote back in a message. */
function quote(value: unknown): string {
    const s = String(value);
    return s.length > 40 ? s.slice(0, 39) + '…' : s;
}

/** "Red", "grey" and the like, to a palette token, or undefined. */
function colorOf(value: unknown): TabColor | undefined | 'bad' {
    if (value === undefined || value === null || value === '') return undefined;
    if (typeof value !== 'string') return 'bad';
    const v = value.trim().toLowerCase();
    const token = v === 'grey' ? 'gray' : v;
    return isValidTabColor(token) ? token : 'bad';
}

/**
 * Read a tab set from pasted text. Never throws: what cannot be used is named
 * in `problems`, and the good tabs are still returned, so one bad line does
 * not throw the rest away.
 */
export function parseTabSet(text: string): ParsedTabSet {
    const problems: string[] = [];
    if (text.length > MAX_SET_CHARS) return { tabs: [], problems: ['That is too long to be a tab set.'] };
    const body = unfence(text);
    if (!body) return { tabs: [], problems: [] };

    let data: unknown;
    try {
        data = JSON.parse(body);
    } catch {
        return { tabs: [], problems: ['That is not a tab set. It should start with {"gmailTabsSet": 1.'] };
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return { tabs: [], problems: ['That is not a tab set. It should start with {"gmailTabsSet": 1.'] };
    }
    const set = data as Record<string, unknown>;
    if (set.gmailTabsSet !== TAB_SET_VERSION) {
        return { tabs: [], problems: ['That is not a tab set this version can read ("gmailTabsSet" must be 1).'] };
    }
    if (!Array.isArray(set.tabs) || set.tabs.length === 0) {
        return { tabs: [], problems: ['The set has no tabs.'] };
    }
    if (set.tabs.length > MAX_SET_TABS) {
        problems.push(`Only the first ${MAX_SET_TABS} tabs are read.`);
    }

    const tabs: SetTab[] = [];
    set.tabs.slice(0, MAX_SET_TABS).forEach((raw, i) => {
        const n = i + 1;
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
            problems.push(`Tab ${n} is not a tab.`);
            return;
        }
        const t = raw as Record<string, unknown>;
        const kinds = ['label', 'search', 'view'].filter((k) => t[k] !== undefined);
        if (kinds.length !== 1) {
            problems.push(`Tab ${n} needs exactly one of label, search or view.`);
            return;
        }
        let tab: SetTab | null = null;
        if (kinds[0] === 'label') {
            const label = cleanString(t.label, MAX_VALUE);
            if (!label) problems.push(`Tab ${n} has no label name.`);
            else tab = { title: label.split('/').pop() || label, type: 'label', value: label };
        } else if (kinds[0] === 'search') {
            const search = cleanString(t.search, MAX_VALUE);
            if (!search) problems.push(`Tab ${n} has no search.`);
            else tab = { title: search, type: 'hash', value: searchValue(search) };
        } else {
            const view = typeof t.view === 'string' ? t.view.trim().toLowerCase().replace(/^#/, '') : '';
            if (!VIEWS.includes(view)) problems.push(`Tab ${n}: "${quote(t.view)}" is not a Gmail view.`);
            else tab = { title: VIEW_TITLES[view] ?? view, type: 'hash', value: VIEW_ADDRESS[view] ?? `#${view}` };
        }
        if (!tab) return;
        if (t.title !== undefined) {
            const title = cleanString(t.title, MAX_TITLE);
            if (title) tab.title = title;
            else
                problems.push(
                    `Tab ${n}: the title is empty or longer than ${MAX_TITLE} characters, so a default is used.`
                );
        }
        if (tab.title.length > MAX_TITLE) tab.title = tab.title.slice(0, MAX_TITLE - 1).trimEnd() + '…';
        const color = colorOf(t.color);
        if (color === 'bad')
            problems.push(`Tab ${n}: "${quote(t.color)}" is not one of the tab colours, so none is used.`);
        else if (color) tab.color = color;
        if (isOnBar(tabs as Tab[], tab.value)) return;
        tabs.push(tab);
    });
    return { tabs, problems };
}

/** The tabs a set would add to this bar: those not on it already, with fresh ids. */
export function tabsToAdd(
    set: readonly SetTab[],
    current: readonly Tab[],
    newId: () => string = () => crypto.randomUUID()
): Tab[] {
    return set
        .filter((t) => !isOnBar(current, t.value))
        .map((t) => {
            const tab: Tab = { id: newId(), title: t.title, type: t.type, value: t.value };
            if (t.color) tab.color = t.color;
            return tab;
        });
}

/** An example set, for the help text and the website. */
export const EXAMPLE_TAB_SET = `{
  "gmailTabsSet": 1,
  "tabs": [
    { "title": "Boss", "search": "from:boss@example.com is:unread", "color": "red" },
    { "title": "Clients", "label": "Clients" },
    { "view": "starred" }
  ]
}`;
