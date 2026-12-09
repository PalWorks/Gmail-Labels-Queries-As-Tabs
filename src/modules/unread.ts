// SPDX-License-Identifier: AGPL-3.0-only
/**
 * unread.ts
 *
 * Unread counts for Gmail Labels as Tabs (ADR-030).
 *
 * A badge copies the count on the same view's row in Gmail's own sidebar and
 * follows it as it changes. A user label with no sidebar row falls back to
 * the Atom feed. Live counts from the page-world interceptor
 * (xhrInterceptor.ts) are applied only to views the sidebar does not list.
 */

import { Tab } from '../utils/storage';
import { decodeGmailHashSegment } from '../utils/gmailHash';
import { TABS_BAR_ID } from './state';
import {
    UNREAD_COUNT_SELECTOR,
    LABEL_LINK_SELECTOR,
    SIDEBAR_ROW_SELECTOR,
    SIDEBAR_LINK_SELECTORS,
} from '../utils/selectors';

// ---------------------------------------------------------------------------
// Label Normalization
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// DOM Label Map
// ---------------------------------------------------------------------------

/**
 * Scrapes the Gmail sidebar to build a map of Label Name -> Internal ID.
 * Crucial because XHR updates use internal IDs (e.g. Label_4)
 * while tabs use display names.
 */
export function buildLabelMapFromDOM(): Map<string, string> {
    const map = new Map<string, string>();

    const labelLinks = document.querySelectorAll(LABEL_LINK_SELECTOR);

    labelLinks.forEach((link) => {
        const href = link.getAttribute('href');
        if (!href) return;

        const rawId = href.split('#label/')[1];
        if (!rawId) return;

        const id = decodeGmailHashSegment(rawId);

        let title = link.getAttribute('title');

        if (!title) {
            const childWithTitle = link.querySelector('[title]');
            if (childWithTitle) {
                title = childWithTitle.getAttribute('title');
            }
        }

        if (!title) {
            const ariaLabel = link.getAttribute('aria-label');
            if (ariaLabel) {
                title = ariaLabel.split(',')[0];
            }
        }

        if (title) {
            map.set(title.toLowerCase(), id);
            map.set(id.toLowerCase(), id);
        }
    });

    console.log('Gmail Tabs: Built DOM Label Map (Size: ' + map.size + ')');
    return map;
}

// ---------------------------------------------------------------------------
// Known-label tokens (for the XHR interceptor filter)
// ---------------------------------------------------------------------------

/**
 * Maps a system hash route to Gmail's internal label id used in sync
 * responses. No inbox: `^i` counts every category while Gmail shows Primary
 * alone, so the inbox badge always comes from the sidebar (ADR-030).
 */
const SYSTEM_HASH_TO_ID: Record<string, string> = {
    '#starred': '^t',
    '#drafts': '^r',
    '#sent': '^f',
    '#spam': '^s',
    '#trash': '^k',
    '#all': '^all',
};

/**
 * The id a live sync update names for the view a tab opens, or null when
 * none can: a search, or the inbox (see SYSTEM_HASH_TO_ID). One place, so the
 * filter the interceptor is told and the matching done on arrival agree.
 */
function liveUpdateId(type: string | undefined, value: string): string | null {
    if (type === 'label') return value;
    if (type !== 'hash') return null;
    if (SYSTEM_HASH_TO_ID[value]) return SYSTEM_HASH_TO_ID[value];
    if (value.startsWith('#label/')) return decodeGmailHashSegment(value.slice('#label/'.length));
    if (value.startsWith('#search/label:')) {
        const query = decodeGmailHashSegment(value.slice('#search/'.length));
        return query.startsWith('label:') ? query.slice('label:'.length) : null;
    }
    return null;
}

/**
 * Builds the set of label tokens the user's tabs could receive unread updates
 * for. The content script sends this to the page-world XHR interceptor so it can
 * ignore coincidental [string, number] tuples for labels the user does not track.
 * Includes DOM sidebar label names/ids to cover Gmail's internal id forms.
 */
export function computeKnownLabelTokens(tabs: Tab[]): string[] {
    const tokens = new Set<string>();
    const add = (s?: string | null) => {
        if (s) tokens.add(s);
    };

    for (const tab of tabs) add(liveUpdateId(tab.type, tab.value));

    try {
        const domMap = buildLabelMapFromDOM();
        for (const [name, id] of domMap.entries()) {
            add(name);
            add(id);
        }
    } catch {
        /* DOM not ready; tab-derived tokens are enough */
    }

    return Array.from(tokens);
}

// ---------------------------------------------------------------------------
// XHR Unread Update Handler
// ---------------------------------------------------------------------------

/**
 * Process incoming unread count updates from the XHR interceptor.
 * Matches updates to visible tab elements and updates their badges.
 */
export function handleUnreadUpdates(updates: { label: string; count: number }[]): void {
    console.log('Gmail Tabs: Received unread updates', updates);

    const updateMap = new Map<string, number>();
    updates.forEach((u) => updateMap.set(u.label, u.count));
    // Names that came with more than one count in this batch: never matched loosely.
    const conflicting = new Set(
        updates.filter((u) => updates.some((v) => v.label === u.label && v.count !== u.count)).map((u) => u.label)
    );

    const domLabelMap = buildLabelMapFromDOM();
    const sidebar = sidebarLinkIndex();

    // Every script's letters and digits, so "Работа" is not '' (1.11.0 audit).
    const normalize = (str: string) => str.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

    const bar = document.getElementById(TABS_BAR_ID);
    if (!bar) return;

    const tabs = bar.querySelectorAll('.gmail-tab');
    // How many tabs on the bar share each loose name. A loose match is only
    // taken when the name is one tab's and one count's: "Work/2024" and
    // "Work 2024" both read "work2024", and guessing between them put one
    // label's count on the other (pre-release review, 2026-12-09).
    const looseNames = new Map<string, number>();
    tabs.forEach((t) => {
        const el = t as HTMLElement;
        const id = el.dataset.value ? liveUpdateId(el.dataset.type, el.dataset.value) : null;
        const key = id ? normalize(id) : '';
        if (key) looseNames.set(key, (looseNames.get(key) ?? 0) + 1);
    });
    tabs.forEach((t) => {
        const tabEl = t as HTMLElement;
        const tabValue = tabEl.dataset.value;
        const tabType = tabEl.dataset.type;

        if (!tabValue) return;

        // Gmail's own sidebar is the count the user compares a badge with, and
        // it is read directly (refreshCountsFromSidebar). A sync tuple for the
        // same view can mean something else: `^i` is every unread message in
        // the inbox, all categories, while Gmail shows Primary only (measured
        // 2026-11-26: 446 against Gmail's 9).
        if (
            findSidebarLink(
                { id: '', title: '', type: tabType === 'label' ? 'label' : 'hash', value: tabValue },
                sidebar
            )
        ) {
            return;
        }

        const labelId = liveUpdateId(tabType, tabValue) ?? '';

        let resolvedId = labelId;
        if (domLabelMap.has(labelId.toLowerCase())) {
            resolvedId = domLabelMap.get(labelId.toLowerCase()) || labelId;
        }

        let count = updateMap.get(resolvedId);
        const exact = count !== undefined;
        if (count === undefined && resolvedId && !resolvedId.startsWith('^')) {
            const normalizedTarget = normalize(resolvedId);
            const own = (looseNames.get(normalize(labelId)) ?? 0) <= 1;
            const found = normalizedTarget
                ? Array.from(updateMap.entries()).filter(([key]) => normalize(key) === normalizedTarget)
                : [];
            if (own && found.length === 1 && !conflicting.has(found[0][0])) count = found[0][1];
        }

        if (count !== undefined) {
            const countSpan = tabEl.querySelector('.unread-count');
            if (countSpan) {
                countSpan.textContent = count > 0 ? count.toString() : '';
            }
            // Only an exact match outranks the feed: a loose one shows, but the
            // feed's next answer is allowed to correct it.
            if (exact) recordLiveCount(tabType, tabValue, count);
        }
    });
}

/**
 * Store a live XHR count in the feed cache, so the next redraw shows it.
 *
 * Writing only the badge was not enough: renderTabs() rebuilds every badge
 * from the feed cache, and inside the 30 s TTL that cache still held the
 * older feed count, so a live update was reverted by the next redraw.
 */
function recordLiveCount(tabType: string | undefined, tabValue: string, count: number): void {
    if (tabType !== 'label' && tabType !== 'hash') return;
    const feedLabel = resolveFeedLabel({ id: '', title: '', type: tabType, value: tabValue });
    if (feedLabel === null) return;
    const now = Date.now();
    feedCache.set(feedLabel, { count, ts: now, failures: 0, started: now });
    lastLiveUpdate.set(feedLabel, now);
}

// ---------------------------------------------------------------------------
// Atom Feed + DOM Scraping
// ---------------------------------------------------------------------------

/**
 * Resolve which Atom feed label a tab maps to, for when Gmail's sidebar does
 * not show the label (hidden, or under a collapsed parent).
 *
 * Only user labels. Returns null for everything else: searches have no feed,
 * and the system views are always in the sidebar. The inbox in particular has
 * no feed that means what Gmail shows: `feed/atom/` counts every category,
 * while the sidebar shows Primary alone when categories are on.
 */
export function resolveFeedLabel(tab: Tab): string | null {
    if (tab.type === 'label') {
        const lower = tab.value.toLowerCase();
        return lower === 'inbox' || lower === 'sent' ? null : tab.value;
    }
    if (tab.type === 'hash' && tab.value.startsWith('#label/')) return decodeLabelHash(tab.value);
    return null;
}

/**
 * The name Gmail's Atom feed knows a label by: every `/` and space becomes
 * `-`. Measured 2026-11-26 on 32 labels: `feed/atom/Parent-Child-Name` matched
 * the sidebar's count every time, and `feed/atom/Parent%2FChild%20Name` read 0
 * every time, which is also what the feed answers for a label that does not
 * exist. Before this, every nested or spaced label read as zero.
 */
export function feedNameForLabel(label: string): string {
    return label.replace(/[/\s]/g, '-');
}

/**
 * The label name inside a `#label/...` hash, decoded.
 *
 * A pinned hash tab stores the address bar as Gmail wrote it, so the name is
 * already encoded (`My+Label`, `Parent%2FChild`). The feed URL encodes it
 * again, and without decoding first that produced `My%2BLabel` and
 * `Parent%252FChild`, feeds for labels that do not exist.
 */
function decodeLabelHash(hash: string): string {
    return decodeGmailHashSegment(hash.slice('#label/'.length));
}

// ---------------------------------------------------------------------------
// Atom feed cache (TTL, backoff, coalescing, concurrency cap)
// ---------------------------------------------------------------------------
//
// renderTabs() runs frequently (storage changes, re-render events), and each
// run asks every tab for its count. Without caching that is one network fetch
// per tab per render, so counts are cached per label for a short TTL and
// concurrent identical requests are coalesced into one fetch.
//
// Failure is tracked separately from the answer. A failed fetch used to be
// stored as the number 0 and served for the full 30s TTL, which is
// indistinguishable from "this label really has no unread mail" and blocked
// the retry that would have corrected it. Now a failure keeps the last count
// we actually know, backs the next attempt off, and lets the caller tell
// "zero" from "no idea".

const FEED_CACHE_TTL_MS = 30_000;

/** First retry delay after a failure; doubles per consecutive failure. */
const FEED_FAILURE_BACKOFF_MS = 5_000;
/** Ceiling on that backoff, so a broken network is polled once every 5 min. */
const FEED_FAILURE_BACKOFF_MAX_MS = 300_000;

/**
 * Feeds in flight at once. A tab bar with many labels, on a slow link, would
 * otherwise open one connection per label simultaneously and compete with
 * Gmail's own requests for the same connection pool.
 */
const MAX_CONCURRENT_FEED_FETCHES = 4;

interface FeedCacheEntry {
    /** Last count we actually fetched, or null if we have never succeeded. */
    count: number | null;
    /** When this entry was last written, success or failure. */
    ts: number;
    /** Consecutive failures since the last success. 0 means the count is fresh. */
    failures: number;
    /** When the fetch that wrote it started; a live count counts as starting when it arrived. */
    started?: number;
}

const feedCache = new Map<string, FeedCacheEntry>();

/**
 * When a live XHR count last arrived for each feed label. A feed fetch that
 * started before that moment is older news than the badge, so its answer is
 * not allowed to overwrite it.
 */
const lastLiveUpdate = new Map<string, number>();
const inFlightFeeds = new Map<string, Promise<number | null>>();
/** When each in-flight feed fetch started, to tell one begun before Gmail's last change. */
const inFlightStarted = new Map<string, number>();
/**
 * When Gmail last saved a change to mail, as far as feed counts are concerned
 * (markFeedCountsStale). A feed answer from a fetch that started before this is
 * older news than Gmail has: it is shown, but never kept as fresh.
 */
let feedsStaleSince = 0;

let activeFeedFetches = 0;
const feedFetchWaiters: Array<() => void> = [];

/**
 * Gmail saved a change to mail at `since` (1.12.2, ADR-052): every count taken
 * from the feed by a fetch that started before then may be out of date, so the
 * next read fetches it again instead of serving the 30 s cache, and a fetch
 * still on the wire from before then is not reused. Measured 2026-12-08: marking
 * mail in a label read or unread changes nothing in Gmail's sidebar when that
 * label has no row there, and a feed read as the sidebar moved came back one
 * change behind, as Gmail had not saved it yet. How often this runs is the
 * caller's to limit (content.ts waits for Gmail to go quiet); a label backing
 * off after failures keeps its backoff.
 */
export function markFeedCountsStale(since: number = Date.now()): void {
    feedsStaleSince = Math.max(feedsStaleSince, since);
    for (const entry of feedCache.values()) {
        if (entry.failures === 0 && (entry.started ?? entry.ts) <= since) entry.ts = 0;
    }
}

/**
 * Clears the Atom feed cache. Test-only reset hook: nothing in `src/` calls
 * it, and tests need it because the cache is module state that outlives
 * each case.
 */
export function clearUnreadCountCache(): void {
    feedCache.clear();
    lastLiveUpdate.clear();
    inFlightFeeds.clear();
    inFlightStarted.clear();
    feedsStaleSince = 0;
    activeFeedFetches = 0;
    // Resolve rather than drop: a waiter whose promise is thrown away never
    // resumes, so its fetch would hang for the life of the page.
    feedFetchWaiters.splice(0).forEach((resume) => resume());
}

// A stalled connection must not hold the in-flight slot open: without this,
// one hung request froze that label's count until the page was reloaded,
// because the coalescing entry is only cleared when the promise settles.
const FEED_FETCH_TIMEOUT_MS = 10_000;

function acquireFeedSlot(): Promise<void> {
    if (activeFeedFetches < MAX_CONCURRENT_FEED_FETCHES) {
        activeFeedFetches++;
        return Promise.resolve();
    }
    return new Promise<void>((resolve) => feedFetchWaiters.push(resolve));
}

function releaseFeedSlot(): void {
    const next = feedFetchWaiters.shift();
    // Hand the slot straight over rather than decrementing and re-incrementing.
    if (next) {
        next();
        return;
    }
    activeFeedFetches = Math.max(0, activeFeedFetches - 1);
}

/** How long to wait before retrying a label that has failed `failures` times. */
function backoffFor(failures: number): number {
    if (failures <= 0) return 0;
    const delay = FEED_FAILURE_BACKOFF_MS * 2 ** (failures - 1);
    return Math.min(delay, FEED_FAILURE_BACKOFF_MAX_MS);
}

/**
 * The account's own path the feed lives under, `/mail/u/N/` (or a delegated
 * mailbox's `/mail/b/<id>/u/N/`), taken from the page's address. Anything else
 * (Gmail opened as `/mail/?authuser=…`, say) names no account in its path, and
 * a feed read under it would be the default account's: null, so no count is
 * guessed (pre-release review, 2026-12-09).
 */
export function feedBasePath(pathname: string): string | null {
    const m = /^(\/mail\/(?:b\/[^/]+\/)?u\/\d+\/)/.exec(pathname);
    return m ? m[1] : null;
}

/**
 * Fetch and parse the Atom feed for a label.
 *
 * Returns the count on success, or null when we could not find out. Null is
 * not zero: the caller falls back to scraping the DOM, and the cache keeps
 * whatever count it already had rather than blanking the badge.
 */
async function fetchFeedCount(labelForFeed: string, onWire: (at: number) => void = () => {}): Promise<number | null> {
    // Queue before starting the clock, so a request waiting its turn does not
    // spend its own timeout budget sitting in the queue.
    await acquireFeedSlot();
    // What the answer can know dates from here, not from when it was queued.
    onWire(Date.now());

    // The slot is released in this outer finally, not alongside the timer:
    // anything that throws between acquiring and entering the inner try would
    // otherwise leak a slot, and four leaks stop unread counts entirely.
    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), FEED_FETCH_TIMEOUT_MS);

        try {
            const base = feedBasePath(location.pathname);
            // Not an address that names its account: a feed read here could be another account's.
            if (!base) return null;
            const encodedLabel = labelForFeed ? encodeURIComponent(feedNameForLabel(labelForFeed)) : '';
            const feedUrl = `${location.origin}${base}feed/atom/${encodedLabel}`;

            const response = await fetch(feedUrl, { signal: controller.signal });
            if (!response.ok) return null;

            const text = await response.text();
            const xmlDoc = new DOMParser().parseFromString(text, 'text/xml');
            // A sign-in or account page answers 200 with HTML: that is not "0 unread".
            if (xmlDoc.querySelector('parsererror') || xmlDoc.documentElement?.nodeName !== 'feed') return null;
            const fullcount = xmlDoc.querySelector('fullcount');
            if (fullcount) {
                // A count that is not a number is not "0 unread": unknown, so the last count stays.
                const text = (fullcount.textContent ?? '').trim();
                return /^\d+$/.test(text) ? parseInt(text, 10) : null;
            }
            // A well-formed feed with no <fullcount> genuinely means zero unread.
            return 0;
        } catch (e) {
            console.warn('Gmail Tabs: Failed to fetch atom feed for', labelForFeed, e);
            return null;
        } finally {
            clearTimeout(timeout);
        }
    } finally {
        releaseFeedSlot();
    }
}

/**
 * Cached, coalesced, backed-off accessor for a label's feed count.
 *
 * Returns null when the count is genuinely unknown: never fetched, or failing
 * and we have no earlier answer to fall back on.
 */
async function getCachedFeedCount(labelForFeed: string): Promise<number | null> {
    const cached = feedCache.get(labelForFeed);
    const age = cached ? Date.now() - cached.ts : Infinity;

    if (cached) {
        if (cached.failures === 0 && age < FEED_CACHE_TTL_MS) return cached.count;
        // Still inside the backoff window: serve the last known count rather
        // than hammering an endpoint that is not answering.
        if (cached.failures > 0 && age < backoffFor(cached.failures)) return cached.count;
    }

    // A fetch is shared unless it went on the wire before Gmail's last change.
    // One still queued has not, so it is shared: at most one fetch per label
    // waits behind another, however often Gmail changes mail.
    const existing = inFlightFeeds.get(labelForFeed);
    const existingStarted = inFlightStarted.get(labelForFeed);
    if (existing && (existingStarted === undefined || existingStarted > feedsStaleSince)) return existing;

    let fetchStarted = Infinity;
    const promise = fetchFeedCount(labelForFeed, (at) => {
        fetchStarted = at;
        if (inFlightFeeds.get(labelForFeed) === promise) inFlightStarted.set(labelForFeed, at);
    })
        .then((count) => {
            const previous = feedCache.get(labelForFeed);
            // A later fetch for this label has already answered: it is newer.
            if (previous && (previous.started ?? 0) > fetchStarted) return previous.count;
            // A live count landed while this fetch was on the wire: it is
            // newer than whatever the feed says, so keep it.
            if ((lastLiveUpdate.get(labelForFeed) ?? -Infinity) >= fetchStarted) {
                return previous?.count ?? count;
            }
            if (count === null) {
                feedCache.set(labelForFeed, {
                    // Keep the last good number so the badge does not blink to
                    // nothing over one dropped request.
                    count: previous?.count ?? null,
                    ts: Date.now(),
                    failures: (previous?.failures ?? 0) + 1,
                });
                return previous?.count ?? null;
            }
            // Begun before Gmail's last change: shown, but read again next time.
            const stale = fetchStarted <= feedsStaleSince;
            feedCache.set(labelForFeed, { count, ts: stale ? 0 : Date.now(), failures: 0, started: fetchStarted });
            return count;
        })
        .finally(() => {
            if (inFlightFeeds.get(labelForFeed) === promise) {
                inFlightFeeds.delete(labelForFeed);
                inFlightStarted.delete(labelForFeed);
            }
        });

    inFlightFeeds.set(labelForFeed, promise);
    inFlightStarted.delete(labelForFeed);
    return promise;
}

/**
 * Update the unread count for one tab.
 *
 * Gmail's own sidebar first: when the view has a row there, the badge shows
 * exactly what that row shows, nothing when it shows nothing. That is the
 * number the user compares the badge with, and it already follows their inbox
 * type, categories and language. Only a label with no row (hidden from the
 * label list, or under a collapsed parent) falls back to the Atom feed.
 */
export async function updateUnreadCount(tab: Tab, tabEl: HTMLElement): Promise<void> {
    const countSpan = tabEl.querySelector('.unread-count');
    if (!countSpan) return;

    const link = findSidebarLink(tab);
    if (link) {
        countSpan.textContent = readSidebarCount(link);
        return;
    }

    const labelForFeed = resolveFeedLabel(tab);
    if (labelForFeed === null) {
        countSpan.textContent = '';
        return;
    }
    const count = await getCachedFeedCount(labelForFeed);
    // The sidebar may have arrived while the feed was on the wire.
    const lateLink = findSidebarLink(tab);
    if (lateLink) {
        countSpan.textContent = readSidebarCount(lateLink);
        return;
    }
    countSpan.textContent = count !== null && count > 0 ? count.toString() : '';
}

// ---------------------------------------------------------------------------
// Gmail's sidebar
// ---------------------------------------------------------------------------

/** A hash fragment as Gmail writes it, decoded: `label/Work+Stuff` is `label/Work Stuff`. */
function decodeViewFragment(fragment: string): string {
    return decodeGmailHashSegment(fragment);
}

/**
 * The view a tab opens, in the form a sidebar link's hash takes once decoded
 * and lower-cased: `inbox`, `drafts`, `category/updates`, `label/work/clients`.
 * Null for a search, which Gmail's sidebar never counts.
 */
export function sidebarViewKey(tab: Tab): string | null {
    if (tab.type === 'label') {
        const lower = tab.value.toLowerCase();
        return lower === 'inbox' || lower === 'sent' ? lower : `label/${lower}`;
    }
    if (!tab.value.startsWith('#') || tab.value.startsWith('#search/')) return null;
    return decodeViewFragment(tab.value.slice(1)).toLowerCase();
}

/**
 * Every sidebar link, by the view key its hash decodes to. The first link
 * for a key wins, in selector order, as a single lookup would find it.
 */
function sidebarLinkIndex(): Map<string, HTMLAnchorElement> {
    const index = new Map<string, HTMLAnchorElement>();
    for (const selector of SIDEBAR_LINK_SELECTORS) {
        for (const link of document.querySelectorAll<HTMLAnchorElement>(selector)) {
            const href = link.getAttribute('href') || '';
            const hash = href.indexOf('#');
            if (hash < 0) continue;
            const key = decodeViewFragment(href.slice(hash + 1)).toLowerCase();
            if (!index.has(key)) index.set(key, link);
        }
    }
    return index;
}

/**
 * The sidebar link for the view a tab opens, or null when Gmail shows none.
 * Pass an index from sidebarLinkIndex() when looking up many tabs at once.
 */
export function findSidebarLink(tab: Tab, index?: Map<string, HTMLAnchorElement>): HTMLAnchorElement | null {
    const key = sidebarViewKey(tab);
    if (!key) return null;
    return (index ?? sidebarLinkIndex()).get(key) ?? null;
}

/** Digits with the separators a locale may group them with: `9`, `1,234`, `1.234`. */
const DISPLAYED_COUNT = /^[\p{Nd}][\p{Nd}.,'\u00a0\u202f ]*$/u;

/**
 * The count Gmail shows on a sidebar row, as Gmail writes it, or '' when it
 * shows none. The visible number is read before the aria-label, because the
 * aria-label's wording ("9 unread") is in the user's language and the number
 * is not.
 */
export function readSidebarCount(link: Element): string {
    const row = link.closest(SIDEBAR_ROW_SELECTOR);
    if (row) {
        for (const el of row.querySelectorAll(UNREAD_COUNT_SELECTOR)) {
            // A parent label's row can hold its children's rows; their counts
            // are theirs, not the parent's.
            if (el.closest(SIDEBAR_ROW_SELECTOR) !== row) continue;
            const text = (el.textContent || '').trim();
            return DISPLAYED_COUNT.test(text) ? text : '';
        }
    }
    const inner = link.querySelector(UNREAD_COUNT_SELECTOR);
    if (inner) {
        const text = (inner.textContent || '').trim();
        return DISPLAYED_COUNT.test(text) ? text : '';
    }
    const match = (link.getAttribute('aria-label') || '').match(/(\d[\d,.]*)\s+unread/i);
    return match ? match[1] : '';
}

/**
 * Re-read every badge whose view has a sidebar row. Called whenever Gmail
 * changes a count in the sidebar, so a badge follows Gmail as it changes.
 */
export function refreshCountsFromSidebar(): void {
    const bar = document.getElementById(TABS_BAR_ID);
    if (!bar) return;
    // One pass over the sidebar for all tabs, not one per tab.
    const index = sidebarLinkIndex();
    bar.querySelectorAll<HTMLElement>('.gmail-tab').forEach((tabEl) => {
        const countSpan = tabEl.querySelector('.unread-count');
        const value = tabEl.dataset.value;
        if (!countSpan || !value) return;
        const tab: Tab = { id: '', title: '', type: tabEl.dataset.type === 'label' ? 'label' : 'hash', value };
        const link = findSidebarLink(tab, index);
        if (!link) {
            // Only a label counted from the feed: any other view's badge is
            // filled elsewhere (live counts) and must be left as it is.
            if (resolveFeedLabel(tab) === null) return;
            // A label Gmail hides from its sidebar is counted from the feed,
            // which nothing else refreshes after the first render. A change
            // in the sidebar means mail moved, so ask again; the feed cache
            // and backoff keep this to one request per label per 30 s, and a
            // first fetch that timed out on a slow link gets another chance.
            // Found by the 1.10.0 audit.
            updateUnreadCount(tab, tabEl).catch((e) => {
                console.warn('Gmail Tabs: could not refresh the unread count for', value, e);
            });
            return;
        }
        const text = readSidebarCount(link);
        if (countSpan.textContent !== text) countSpan.textContent = text;
    });
}

/** The smallest element holding every sidebar link, or null before Gmail has drawn them. */
function findSidebarRoot(): Element | null {
    const links: Element[] = [];
    for (const selector of SIDEBAR_LINK_SELECTORS) links.push(...document.querySelectorAll(selector));
    if (links.length === 0) return null;
    let root: Element | null = links[0].parentElement;
    while (root && !links.every((l) => root!.contains(l))) root = root.parentElement;
    // A count sits beside its link, so the root must hold whole rows.
    const row = root?.closest(SIDEBAR_ROW_SELECTOR);
    return row ? (row.parentElement ?? row) : root;
}

const SIDEBAR_SETTLE_MS = 250;
/** Under constant churn the settle never ends; refresh at least this often. */
const SIDEBAR_MAX_WAIT_MS = 1000;
const SIDEBAR_FIND_RETRY_MS = 2000;

/**
 * Watch Gmail's sidebar and call `onChange` (debounced) when anything in it
 * changes, and once as soon as it is first found. Gmail redraws the sidebar
 * now and then, so a root that leaves the page is found again. Returns a
 * function that stops watching.
 */
export function watchSidebarCounts(onChange: () => void): () => void {
    let observer: MutationObserver | null = null;
    let observed: Element | null = null;
    let settle: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;

    let pendingSince: number | null = null;
    const run = () => {
        if (settle) clearTimeout(settle);
        settle = null;
        pendingSince = null;
        if (!stopped) onChange();
    };
    const fire = () => {
        const now = Date.now();
        if (pendingSince === null) pendingSince = now;
        if (now - pendingSince >= SIDEBAR_MAX_WAIT_MS) {
            run();
            return;
        }
        if (settle) clearTimeout(settle);
        settle = setTimeout(run, SIDEBAR_SETTLE_MS);
    };

    const attach = () => {
        if (stopped) return;
        // Gmail draws its system rows before its label list, so a root found
        // early can be too small to hold a label drawn later. Widen it when a
        // sidebar link turns up outside it (1.10.0 audit).
        if (observed && observed.isConnected) {
            const outside = SIDEBAR_LINK_SELECTORS.some((sel) =>
                Array.from(document.querySelectorAll(sel)).some((link) => !observed!.contains(link))
            );
            if (!outside) return;
        }
        observer?.disconnect();
        observed = findSidebarRoot();
        if (!observed) return;
        observer = new MutationObserver(fire);
        observer.observe(observed, { subtree: true, childList: true, characterData: true });
        fire();
    };

    attach();
    const finder = setInterval(attach, SIDEBAR_FIND_RETRY_MS);
    return () => {
        stopped = true;
        clearInterval(finder);
        if (settle) clearTimeout(settle);
        observer?.disconnect();
    };
}
