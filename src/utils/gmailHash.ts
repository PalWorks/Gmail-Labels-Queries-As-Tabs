// SPDX-License-Identifier: AGPL-3.0-only
/**
 * gmailHash.ts
 *
 * Reading the parts of a Gmail address hash (`#label/...`, `#search/...`),
 * and turning an `#advanced-search/...` link into the search it stands for.
 *
 * Gmail writes a space as `+` and escapes everything else, a literal `+`
 * included (`C++` is `C%2B%2B`). So `+` must become a space BEFORE the
 * escapes are decoded; decoding first turns `C%2B%2B` into `C++` and then
 * into `C  `. Several call sites did it in that wrong order, and several
 * let a malformed escape (`100%`) throw and take the caller down with it
 * (found by the 2026-11-26 audit). Every decode of a hash goes through here.
 */

/** One hash segment as Gmail writes it, decoded. Never throws. */
export function decodeGmailHashSegment(segment: string): string {
    const spaced = segment.replace(/\+/g, ' ');
    try {
        return decodeURIComponent(spaced);
    } catch {
        // A malformed escape is better shown as it is than not at all.
        return spaced;
    }
}

// ---------------------------------------------------------------------------
// Advanced search links
// ---------------------------------------------------------------------------

/**
 * Gmail's "Search" dropdown in the advanced search form, as the operator it
 * puts in the search box (measured 2026-12-03). A value not listed here, such
 * as a label, is not converted at all.
 */
const ADVANCED_SUBSETS: Readonly<Record<string, string>> = {
    all: '',
    inbox: 'in:inbox',
    starred: 'is:starred',
    sent: 'in:sent',
    drafts: 'in:drafts',
    chats: 'in:chats',
    spam: 'in:spam',
    trash: 'in:trash',
    unread: 'is:unread',
    read: 'is:read',
};

/** "Date within", as a rolling window. */
const ADVANCED_WITHIN: Readonly<Record<string, string>> = {
    '1d': '1d',
    '3d': '3d',
    '1w': '7d',
    '2w': '14d',
    '1m': '1m',
    '2m': '2m',
    '6m': '6m',
    '1y': '1y',
};

const ADVANCED_SIZE_UNITS: Readonly<Record<string, string>> = { s_smb: 'M', s_skb: 'K', s_sb: '' };
const ADVANCED_SIZE_OPERATORS: Readonly<Record<string, string>> = { s_sl: 'larger', s_ss: 'smaller' };
const ADVANCED_KEYS = new Set([
    'from',
    'to',
    'subject',
    'has',
    'hasnot',
    'subset',
    'within',
    'date',
    'size',
    'sizeoperator',
    'sizeunit',
    'attach',
]);

/**
 * The `#search/...` view an `#advanced-search/...` link stands for, or null to
 * leave the link as it is.
 *
 * A tab saved from Gmail's advanced search form keeps the form's address, and
 * opening that address opens the form again over the results (reported
 * 2026-12-02). Worse, Gmail misreads the form's own date: measured 2026-12-03,
 * `within=1m&date=2026/12/03` searched `after:2025/12/1 before:2026/2/2`, a
 * year early. So the tab opens the plain search the form would have run, built
 * the way Gmail writes it in the search box, with two deliberate differences.
 * The words of "Has the words" are always grouped in parentheses, which Gmail
 * does only around OR; the meaning is the same and an OR is never split. And
 * "within 1 month of <date>" becomes `newer_than:1m`, a window that moves with
 * today, because a tab is opened again and again and a window frozen on the
 * day it was saved would go stale. Gmail ignores "Date within" when no date is
 * given, and so does this.
 *
 * Anything this does not understand (an unknown key, a label in the Search
 * dropdown, a malformed size) returns null rather than a search that silently
 * means something else.
 */
export function advancedSearchToSearchHash(hash: string): string | null {
    const prefix = '#advanced-search/';
    if (!hash.startsWith(prefix)) return null;

    const params = new Map<string, string>();
    for (const pair of hash.slice(prefix.length).split('&')) {
        if (!pair) continue;
        const eq = pair.indexOf('=');
        const key = eq === -1 ? pair : pair.slice(0, eq);
        if (!ADVANCED_KEYS.has(key)) return null;
        params.set(key, eq === -1 ? '' : decodeGmailHashSegment(pair.slice(eq + 1)).trim());
    }
    const get = (key: string): string => params.get(key) ?? '';
    const group = (value: string): string => (/\s/.test(value) ? `(${value})` : value);

    const subset = ADVANCED_SUBSETS[get('subset') || 'all'];
    if (subset === undefined) return null;

    const parts: string[] = [];
    if (get('from')) parts.push(`from:${group(get('from'))}`);
    if (get('to')) parts.push(`to:${group(get('to'))}`);
    if (get('subject')) parts.push(`subject:${group(get('subject'))}`);
    if (subset) parts.push(subset);
    if (get('has')) parts.push(group(get('has')));
    if (get('hasnot')) parts.push(/\s/.test(get('hasnot')) ? `-{${get('hasnot')}}` : `-${get('hasnot')}`);
    if (get('attach') === 'true') parts.push('has:attachment');

    if (get('size')) {
        const operator = ADVANCED_SIZE_OPERATORS[get('sizeoperator') || 's_sl'];
        const unit = ADVANCED_SIZE_UNITS[get('sizeunit') || 's_smb'];
        if (operator === undefined || unit === undefined || !/^\d+(\.\d+)?$/.test(get('size'))) return null;
        parts.push(`${operator}:${get('size')}${unit}`);
    }

    if (get('date')) {
        const window = ADVANCED_WITHIN[get('within') || '1d'];
        if (window === undefined) return null;
        parts.push(`newer_than:${window}`);
    }

    if (parts.length === 0) return null;
    return `#search/${encodeURIComponent(parts.join(' ')).replace(/%20/g, '+')}`;
}

/**
 * The view an address shows, without the conversation or page opened in it:
 * `#label/Work/FMfcgz...` is the Work view, `#search/x/p2` is the search.
 * Pinning while a conversation was open saved that one conversation as the
 * tab (1.10.0 audit).
 */
export function viewOfHash(hash: string): string {
    return hash.replace(/\/(?:FMfcg[A-Za-z0-9_-]+|[0-9a-f]{16}|p\d+)$/, '');
}

/** Where a hash tab actually goes: its own address, or the search an advanced search link stands for. */
export function hashTabTarget(value: string): string {
    return advancedSearchToSearchHash(value) ?? value;
}
