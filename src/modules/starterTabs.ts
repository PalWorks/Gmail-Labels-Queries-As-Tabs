// SPDX-License-Identifier: AGPL-3.0-only
/**
 * starterTabs.ts
 *
 * One click to a useful bar (1.12.0, plan section 2, approved by the owner
 * from a preview on 2026-12-07). Three layers, best first:
 *
 *  1. the user's own labels, busiest first (read from Gmail's sidebar by the
 *     Gmail surface; the options page has no sidebar and skips this layer);
 *  2. one pack for how they use email: Focus, Work, Life admin or Catch up
 *     (the fourth added 2026-12-07, owner);
 *  3. tidy-up tabs, one of which can carry a cleanup rule.
 *
 * Every starter tab is an ordinary label, search or category tab, renamed,
 * coloured, reordered or removed like any other. Nothing new is stored.
 *
 * Only a tab a rule can run on (a label or an inbox category, `tabToRuleTarget`)
 * is offered a rule. A rule on a search would break the cleanup script's
 * promise to check every thread for the exact label before touching it
 * (AGENTS.md, rules.ts), so the search tabs here never carry one.
 *
 * This module is data and pure functions, so the website and tests can read
 * the same searches the extension offers. The account's domain is worked out
 * here, in the browser, and never leaves it.
 */

import { Rule, RuleAction, Tab, mutateSettings, Settings } from '../utils/storage';
import { hostOf, isMailboxProvider, registrableDomain } from '../utils/domain';

/** A tab a layer offers, before it has an id. */
export interface StarterTab {
    title: string;
    type: Tab['type'];
    value: string;
}

export interface StarterPack {
    id: 'focus' | 'work' | 'life' | 'catchup';
    name: string;
    blurb: string;
    tabs: StarterTab[];
}

export interface TidyItem {
    id: 'big' | 'old-unread' | 'promotions';
    tab: StarterTab;
    /** What the tab finds, shown under its name. */
    shows: string;
    /** One sentence on what ticking it does, for the tooltip. */
    tip: string;
    /** A cleanup rule offered beside it, only where a rule can run. */
    rule?: { action: RuleAction; daysOld: number; text: string };
}

/** A Gmail search as the tab value Gmail itself writes for it. */
export function searchValue(query: string): string {
    return `#search/${encodeURIComponent(query).replace(/%20/g, '+')}`;
}

function search(title: string, query: string): StarterTab {
    return { title, type: 'hash', value: searchValue(query) };
}

/**
 * The organisation domain of the signed-in address, for "My team", or null for
 * gmail.com, outlook.com and every other mailbox provider, where "everyone on
 * my domain" means everyone on Gmail.
 */
export function teamDomain(email: string | null | undefined): string | null {
    const host = hostOf(email);
    if (!host) return null;
    const domain = registrableDomain(host);
    return isMailboxProvider(domain) ? null : domain;
}

/** The four packs, with "My team" filled in only for an organisation address. */
export function starterPacks(email: string | null | undefined): StarterPack[] {
    const domain = teamDomain(email);
    return [
        {
            id: 'focus',
            name: 'Focus',
            blurb: 'Mail from people, not robots.',
            tabs: [
                search('People, unread', 'is:unread in:inbox -category:(promotions OR social OR updates OR forums)'),
                search('Important', 'is:important is:unread'),
                // Gmail's own Starred view, not the is:starred search: the
                // same mail, and a drop on it stars (1.12.1; a search tab
                // refuses drops, ADR-048).
                { title: 'Starred', type: 'hash', value: '#starred' },
            ],
        },
        {
            id: 'work',
            name: 'Work',
            blurb: 'Your team, meetings and files.',
            tabs: [
                ...(domain ? [search('My team', `from:@${domain}`)] : []),
                search('Meetings', 'filename:ics newer_than:30d'),
                search('Files', 'has:attachment newer_than:30d'),
                search('Sent, last 2 weeks', 'in:sent newer_than:14d'),
            ],
        },
        {
            id: 'life',
            name: 'Life admin',
            blurb: 'Bills, trips and parcels. Best in English.',
            tabs: [
                search('Receipts and bills', 'subject:(receipt OR invoice OR order OR payment) newer_than:1y'),
                search(
                    'Travel',
                    'subject:(flight OR booking OR reservation OR itinerary OR "boarding pass") newer_than:6m'
                ),
                search('Deliveries', 'subject:(shipped OR delivery OR delivered OR tracking) newer_than:30d'),
                search('Newsletters', 'unsubscribe -category:primary newer_than:30d'),
            ],
        },
        {
            id: 'catchup',
            name: 'Catch up',
            blurb: 'Back from a break.',
            tabs: [
                search('Unread this week', 'is:unread newer_than:7d'),
                search('To me, unread', 'to:me is:unread'),
                search('Snoozed', 'in:snoozed'),
            ],
        },
    ];
}

/** The tooltip for a pack: what pressing it adds. */
export function packTip(pack: StarterPack): string {
    const names = pack.tabs.map((t) => t.title).join(', ');
    const n = pack.tabs.length;
    return `Adds ${n} ${n === 1 ? 'tab' : 'tabs'}: ${names}. Rename or remove any later.`;
}

/** The tidy-up layer. */
export const TIDY_ITEMS: readonly TidyItem[] = [
    {
        id: 'big',
        tab: search('Big emails', 'larger:10M'),
        shows: 'larger:10M',
        tip: 'Emails over 10 MB, to free up space.',
    },
    {
        id: 'old-unread',
        tab: search('Old unread', 'is:unread older_than:3m'),
        shows: 'is:unread older_than:3m',
        tip: 'Unread mail older than 3 months.',
    },
    {
        id: 'promotions',
        tab: { title: 'Promotions', type: 'hash', value: '#category/promotions' },
        shows: 'category:promotions',
        tip: 'Your Promotions in one tab. The rule archives them after 30 days.',
        rule: { action: 'archive', daysOld: 30, text: 'Also archive after 30 days' },
    },
];

/** A label in Gmail's sidebar, with the unread count Gmail shows for it (0 when none). */
export interface SidebarLabel {
    name: string;
    count: number;
}

/** Busiest first, then by name, so the list is stable between openings. */
export function sortLabels(labels: SidebarLabel[]): SidebarLabel[] {
    return [...labels].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** True when the bar already has a tab for this value, compared without case. */
export function isOnBar(tabs: readonly Tab[], value: string): boolean {
    const wanted = value.trim().toLowerCase();
    return tabs.some((t) => t.value.trim().toLowerCase() === wanted);
}

/** What the user picked. */
export interface StarterChoice {
    labels: string[];
    pack: StarterPack['id'] | null;
    tidy: { id: TidyItem['id']; withRule: boolean }[];
}

/**
 * The tabs and rules a choice adds, leaving out anything already on the bar
 * and any repeat within the choice. A rule is kept only for a tab it rides on.
 */
export function buildStarterAdditions(
    choice: StarterChoice,
    current: readonly Tab[],
    email: string | null | undefined,
    newId: () => string = () => crypto.randomUUID()
): { tabs: Tab[]; rules: Rule[] } {
    const tabs: Tab[] = [];
    const rules: Rule[] = [];
    const add = (t: StarterTab): Tab | null => {
        if (isOnBar(current, t.value) || isOnBar(tabs, t.value)) return null;
        const tab: Tab = { id: newId(), title: t.title, type: t.type, value: t.value };
        tabs.push(tab);
        return tab;
    };

    for (const name of choice.labels) add({ title: name.split('/').pop() || name, type: 'label', value: name });
    const pack = starterPacks(email).find((p) => p.id === choice.pack);
    pack?.tabs.forEach(add);
    for (const pick of choice.tidy) {
        const item = TIDY_ITEMS.find((t) => t.id === pick.id);
        if (!item) continue;
        const tab = add(item.tab);
        if (tab && pick.withRule && item.rule) {
            rules.push({ tabId: tab.id, action: item.rule.action, daysOld: item.rule.daysOld, enabled: true });
        }
    }
    return { tabs, rules };
}

/** How many tabs a choice would add, for the button ("Add 5 tabs"). */
export function countStarterAdditions(
    choice: StarterChoice,
    current: readonly Tab[],
    email: string | null | undefined
): number {
    return buildStarterAdditions(choice, current, email, () => 'count').tabs.length;
}

/** Save a choice in one write. Resolves with the account's settings after it. */
export async function addStarterTabs(
    accountId: string,
    choice: StarterChoice,
    current: readonly Tab[]
): Promise<{ settings: Settings; added: number }> {
    const { tabs, rules } = buildStarterAdditions(choice, current, accountId);
    const settings = await mutateSettings(accountId, { kind: 'addTabs', tabs, rules });
    return { settings, added: tabs.length };
}
