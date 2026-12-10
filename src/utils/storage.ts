// SPDX-License-Identifier: AGPL-3.0-only
/**
 * storage.ts
 *
 * Typed access to the extension's settings, stored per Gmail account in
 * chrome.storage.sync under `account_<email>`.
 *
 * Concurrency
 * -----------
 * Every surface writes here: the options page, and the in-Gmail modals, drag
 * handlers and tab manager in *every open Gmail tab*. The old shape was a
 * read-modify-write against a single key with a shallow merge, so two writers
 * touching two unrelated tabs still clobbered each other.
 *
 * Writes now go through `mutateSettings`, which describes the change as a
 * serializable `SettingsOp` rather than a finished object, and applies it:
 *
 *   1. in the service worker, which is a single JavaScript context and keeps
 *      one promise chain per account — strictly serialized, no race; or
 *   2. locally with an optimistic `rev` check and bounded retry, when the
 *      worker cannot be reached.
 *
 * `applyOp` is pure and does the actual work in both cases, so the two paths
 * can never disagree. Ops are idempotent, which matters because a lost
 * worker response makes the caller fall back and apply the op a second time.
 *
 * What this does NOT fix: chrome.storage.sync replicates through Chrome Sync,
 * which resolves conflicts per key as last-writer-wins with no hook for us.
 * Two devices editing the same account offline will still lose one side. See
 * ADR-013.
 */

import { TabColor, normalizeTabColor, isPlainColorToken } from './colors';
import { ignoreChromeError } from '../modules/extensionContext';
import { tabBarLayoutOf, type TabBarLayout } from './tabBarLayout';

export interface Tab {
    id: string;
    title: string; // Display Name
    type: 'label' | 'hash'; // 'label' for legacy/simple, 'hash' for custom views
    value: string; // The label name or full hash string
    color?: TabColor; // Optional palette token; absent = default styling
}

/** The optional tab fields an `updateTab` op can take off. */
export type TabClearableKey = 'color';

// Legacy interface for migration
interface LegacyTabLabel {
    name: string;
    id: string;
    displayName?: string;
}

export type Theme = 'system' | 'light' | 'dark';

type SenderIconsMailbox = 'initial' | 'provider';

/**
 * What a drop on a label tab does. "replace" (1.12.1, the default): move it
 * there and take off the labels of the other tabs on the bar. "move" (1.12.0):
 * Gmail's own Move to, which keeps every other label. "label": only add it.
 */
export type DropAction = 'replace' | 'move' | 'label';

/** How a tab's colour shows on the bar (1.12.1): a dot before its name, or an outline round it. */
export type TabColorStyle = 'dot' | 'outline';

/** What the bar does when its tabs do not fit (1.12.3): see tabBarLayout.ts. */
export type { TabBarLayout };

/** The preferences `setPrefs` may change. Tabs and rules have ops of their own. */
export type PrefKey =
    | 'theme'
    | 'showUnreadCount'
    | 'senderIcons'
    | 'senderIconsFavicons'
    | 'senderIconsDomain'
    | 'senderIconsMailbox'
    | 'senderIconsChoice'
    | 'keyboardShortcuts'
    | 'dropAction'
    | 'dropActionChoice'
    | 'tabColorStyle'
    | 'tabBarLayout';

export type RuleAction = 'trash' | 'archive' | 'markRead' | 'moveToLabel';

export interface Rule {
    tabId: string; // Links to Tab.id
    action: RuleAction;
    daysOld: number; // Threshold in days
    enabled: boolean;
    targetLabel?: string; // Only for 'moveToLabel' action
}

/** The age range a rule accepts: a day, up to ten years. */
export const MIN_DAYS_OLD = 1;
export const MAX_DAYS_OLD = 3650;

/**
 * A rule's age as a whole number of days in range. The value goes straight
 * into a Gmail search (`older_than:<n>d`), where a fraction, a negative or a
 * NaN is at best ignored and at worst matches everything, so anything that is
 * not a finite number reads as `fallback` and the rest is rounded and clamped.
 */
export function clampDaysOld(value: unknown, fallback = 30): number {
    const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
    if (!Number.isFinite(n)) return fallback;
    return Math.min(MAX_DAYS_OLD, Math.max(MIN_DAYS_OLD, Math.round(n)));
}

export interface Settings {
    tabs: Tab[];
    rules: Rule[];
    // Legacy support for migration
    labels?: LegacyTabLabel[];
    theme: Theme;
    showUnreadCount: boolean;
    /** Sender icons in the inbox list. On by default from 1.12.0 (ADR-045, was ADR-027). */
    senderIcons: boolean;
    /**
     * Fetch website icons for sender icons: the one part of the feature that
     * makes a request (the sender's domain to Google's icon service). On by
     * default from 1.12.0 (ADR-045), still its own switch.
     */
    senderIconsFavicons: boolean;
    /** Show the sender's domain as text beside the icon. */
    senderIconsDomain: boolean;
    /** Mailbox-provider senders (gmail.com and the like): their initial, or the provider's icon. */
    senderIconsMailbox: SenderIconsMailbox;
    /**
     * True once the user has changed any sender icon setting in 1.12.0 or
     * later. Before that, a stored "off" cannot be told apart from the old
     * default, so `getSettings` decides (ADR-045). Set by `applyOp`, never by
     * callers directly.
     */
    senderIconsChoice?: boolean;
    /**
     * Alt+Shift+1 to 9 open the first nine tabs (1.12.0). On unless turned off.
     * Optional in the type because settings written before 1.12.0 lack it;
     * `getSettings` always fills it in.
     */
    keyboardShortcuts?: boolean;
    /**
     * What a drop on a label tab does (1.12.0). "replace" from 1.12.1 unless
     * chosen otherwise; optional for the same reason as `keyboardShortcuts`.
     */
    dropAction?: DropAction;
    /**
     * True once the user has picked a drop setting in Settings (1.12.1). Until
     * then the stored value is only an old default, and the current default
     * applies (see `resolveDropActionDefault`).
     */
    dropActionChoice?: boolean;
    /** How tab colours show on the bar (1.12.1). "outline" unless set to "dot" (owner, 2026-12-08). */
    tabColorStyle?: TabColorStyle;
    /** What the bar does when its tabs do not fit (1.12.3). "wrap" unless chosen otherwise. */
    tabBarLayout?: TabBarLayout;
    /**
     * Optimistic-concurrency token, bumped on every successful write. Absent in
     * anything written before v1.5, which reads as 0. Never set by callers:
     * `mutateSettings` owns it, and `applyOp` strips it from merge patches.
     */
    rev?: number;
}

// Theme is a browser-wide (per-window, all-accounts) preference, stored in
// chrome.storage.local so it applies to every Gmail account in the profile
// and does NOT sync across devices. The per-account Settings.theme field is
// retained only for backward compatibility and one-time migration seeding.
const GLOBAL_THEME_KEY = 'globalTheme';

/** The settings whose change counts as a sender icon choice (ADR-045). */
const SENDER_ICON_KEYS = ['senderIcons', 'senderIconsFavicons', 'senderIconsDomain', 'senderIconsMailbox'] as const;

const DEFAULT_SETTINGS: Settings = {
    tabs: [
        {
            id: 'default-inbox',
            title: 'Inbox',
            type: 'hash',
            value: '#inbox',
        },
        {
            id: 'default-sent',
            title: 'Sent',
            type: 'hash',
            value: '#sent',
        },
    ],
    rules: [],
    theme: 'system',
    showUnreadCount: true,
    senderIcons: true,
    senderIconsFavicons: true,
    senderIconsDomain: true,
    senderIconsMailbox: 'initial',
    keyboardShortcuts: true,
    dropAction: 'replace',
    tabColorStyle: 'outline',
    tabBarLayout: 'wrap',
    rev: 0,
};

/**
 * Sender icon preferences are read from storage that can be hand-edited,
 * corrupt, or written by a future version. Anything that is not exactly a
 * boolean falls back to the default.
 */
function sanitizeSenderIconPrefs(settings: Settings): void {
    for (const key of ['senderIcons', 'senderIconsFavicons', 'senderIconsDomain'] as const) {
        if (typeof settings[key] !== 'boolean') settings[key] = DEFAULT_SETTINGS[key];
    }
    if (settings.senderIconsMailbox !== 'initial' && settings.senderIconsMailbox !== 'provider') {
        settings.senderIconsMailbox = DEFAULT_SETTINGS.senderIconsMailbox;
    }
    if (settings.senderIconsChoice !== true) delete settings.senderIconsChoice;
}

/**
 * Sender icons became on by default in 1.12.0 (owner, 2026-12-07, ADR-045):
 * on for everyone, except someone who had looked at the setting and kept it
 * off. Before 1.12.0 "off" was the default, so a stored `false` alone says
 * nothing. Any other sender icon setting changed from its old default (the
 * domain hidden, the provider's icon chosen, website icons turned on) shows
 * the card was explored, and that person's "off" is kept.
 *
 * Runs only while `senderIconsChoice` is unset, on what storage holds, so it
 * is pure and the same answer comes back on every read. The first write after
 * it stores the answer, since every write starts from `getSettings`.
 */
export function resolveSenderIconsDefault(stored: Partial<Settings> | undefined, settings: Settings): void {
    if (!stored || stored.senderIconsChoice === true) return;
    if (stored.senderIcons === true) return;
    if (stored.senderIcons === false) {
        const explored =
            stored.senderIconsDomain === false ||
            stored.senderIconsMailbox === 'provider' ||
            stored.senderIconsFavicons === true;
        if (explored) return;
    }
    settings.senderIcons = true;
    settings.senderIconsFavicons = true;
}

/** Anything but an explicit `false` reads as on: the shortcuts are on by default. */
function sanitizeShortcutPref(settings: Settings): void {
    if (typeof settings.keyboardShortcuts !== 'boolean')
        settings.keyboardShortcuts = DEFAULT_SETTINGS.keyboardShortcuts;
}

/** Anything that is not a known drop setting, tab colour style or bar layout reads as the default. */
function sanitizeDropAndBarPrefs(settings: Settings): void {
    if (settings.dropAction !== 'replace' && settings.dropAction !== 'move' && settings.dropAction !== 'label') {
        settings.dropAction = DEFAULT_SETTINGS.dropAction;
    }
    if (settings.dropActionChoice !== true) delete settings.dropActionChoice;
    if (settings.tabColorStyle !== 'dot' && settings.tabColorStyle !== 'outline') {
        settings.tabColorStyle = DEFAULT_SETTINGS.tabColorStyle;
    }
    settings.tabBarLayout = tabBarLayoutOf(settings.tabBarLayout);
}

/**
 * A drop moves the conversation off the other tabs by default from 1.12.1
 * (owner, 2026-12-08, after a user's conversations piled up on several tabs).
 * 1.12.0 stored "move" for everyone on their first write, chosen or not, so a
 * stored "move" alone says nothing; "label" was never a default, so it is a
 * choice and is kept. Once the user picks in Settings, `dropActionChoice`
 * marks it and nothing here runs again. Pure, like `resolveSenderIconsDefault`.
 */
export function resolveDropActionDefault(stored: Partial<Settings> | undefined, settings: Settings): void {
    if (!stored || stored.dropActionChoice === true) return;
    if (stored.dropAction === 'label') return;
    settings.dropAction = 'replace';
}

/**
 * Keep a tab's color only if it is a plain lowercase token. Storage is the
 * trust boundary: nothing that could become markup or a selector survives
 * a read.
 *
 * A token this version does not know is kept, not dropped. Every write
 * spreads the settings it read, so dropping unknown tokens meant a device on
 * an older version quietly erased colors a newer one had set (1.8.1 does
 * this to the four colors 1.9.0 added). Render paths draw only known
 * tokens (`isValidTabColor`), so an unknown one simply shows no color here.
 */
function sanitizeTabColor(tab: Tab): Tab {
    const color = normalizeTabColor(tab.color);
    if (color) return { ...tab, color };
    if (isPlainColorToken(tab.color)) return { ...tab };
    const cleaned = { ...tab };
    delete cleaned.color;
    return cleaned;
}

function getAccountKey(accountId: string): string {
    return `account_${accountId}`;
}

/**
 * The chrome.storage.sync key an account's settings live under. Exported so a
 * page can tell its own account's `onChanged` events from another's.
 */
export function accountStorageKey(accountId: string): string {
    return getAccountKey(accountId);
}

/**
 * Helper to safely check for runtime errors (like context invalidation)
 */
function checkRuntimeError(reject: (reason?: any) => void): boolean {
    if (chrome.runtime.lastError) {
        const msg = chrome.runtime.lastError.message;
        console.warn('Gmail Tabs: Storage Error:', msg);
        if (msg && msg.includes('Extension context invalidated')) {
            console.error('Gmail Tabs: Extension context invalidated. Please refresh the page.');
            // Rejecting might still cause unhandled promise rejections in some chains,
            // but it's better than a hard crash.
            // Alternatively, we could resolve with default values to keep the UI alive but non-functional.
            // Let's reject so the caller knows something went wrong.
            reject(new Error('Extension context invalidated'));
        } else {
            reject(new Error(msg));
        }
        return true;
    }
    return false;
}

/**
 * Retrieves the current settings for a specific account.
 */
export async function getSettings(accountId: string): Promise<Settings> {
    return new Promise((resolve, reject) => {
        const key = getAccountKey(accountId);
        try {
            chrome.storage.sync.get([key], (items) => {
                if (checkRuntimeError(reject)) return;
                const stored = items[key];
                // Deep-clone defaults to avoid shared reference mutation
                // (e.g., pushing to rules[] would mutate DEFAULT_SETTINGS)
                const defaults: Settings = {
                    tabs: [...DEFAULT_SETTINGS.tabs.map((t) => ({ ...t }))],
                    rules: [...DEFAULT_SETTINGS.rules.map((r) => ({ ...r }))],
                    theme: DEFAULT_SETTINGS.theme,
                    showUnreadCount: DEFAULT_SETTINGS.showUnreadCount,
                    senderIcons: DEFAULT_SETTINGS.senderIcons,
                    senderIconsFavicons: DEFAULT_SETTINGS.senderIconsFavicons,
                    senderIconsDomain: DEFAULT_SETTINGS.senderIconsDomain,
                    senderIconsMailbox: DEFAULT_SETTINGS.senderIconsMailbox,
                    rev: 0,
                };
                const settings = { ...defaults, ...stored } as Settings;
                // Storage can be corrupt, hand-edited or written by a future
                // version. Everything downstream assumes these are arrays, and
                // a non-array here would throw inside a render path.
                // The whole callback is guarded: a throw here used to happen
                // outside the try below, so the promise never settled and every
                // surface waiting on this account hung (1.10.0 audit).
                try {
                    if (!Array.isArray(settings.tabs)) settings.tabs = defaults.tabs;
                    if (!Array.isArray(settings.rules)) settings.rules = [];
                    // An entry that is not a tab (null, a string, no id or
                    // value) cannot be drawn, opened or edited, so it is left
                    // out rather than allowed to throw in every render path.
                    settings.tabs = settings.tabs.filter(
                        (t): t is Tab =>
                            !!t &&
                            typeof t === 'object' &&
                            typeof (t as Tab).id === 'string' &&
                            typeof (t as Tab).value === 'string'
                    );
                    settings.rules = settings.rules.filter(
                        (r): r is Rule => !!r && typeof r === 'object' && typeof (r as Rule).tabId === 'string'
                    );
                    if (typeof settings.rev !== 'number' || !Number.isFinite(settings.rev)) settings.rev = 0;
                    // Storage is the trust boundary for colors: anything that is
                    // that is not a plain lowercase token is dropped here, so no
                    // render path ever has to reason about a junk token.
                    settings.tabs = settings.tabs
                        .map((t) => (typeof t.title === 'string' ? t : { ...t, title: t.value }))
                        .map(sanitizeTabColor);
                    sanitizeSenderIconPrefs(settings);
                    resolveSenderIconsDefault(stored, settings);
                    sanitizeShortcutPref(settings);
                    sanitizeDropAndBarPrefs(settings);
                    resolveDropActionDefault(stored, settings);
                    resolve(settings);
                } catch (e) {
                    reject(e);
                }
            });
        } catch (e) {
            // Catch synchronous errors (e.g. context invalidated before call)
            console.warn('Gmail Tabs: Storage call failed', e);
            reject(e);
        }
    });
}

// ---------------------------------------------------------------------------
// Mutation ops
// ---------------------------------------------------------------------------

/**
 * A change to an account's settings, described as data so it can cross a
 * `chrome.runtime.sendMessage` boundary into the service worker.
 *
 * Every op must be idempotent. When the worker applies an op but its response
 * is lost, the caller falls back and applies the same op locally; applying it
 * twice has to be indistinguishable from applying it once.
 */
export type SettingsOp =
    | { kind: 'merge'; patch: Partial<Settings> }
    | { kind: 'addTab'; tab: Tab }
    | { kind: 'removeTab'; tabId: string }
    | { kind: 'updateTab'; tabId: string; updates: Partial<Tab>; clear?: TabClearableKey[] }
    | { kind: 'reorderTabs'; order: string[] }
    | { kind: 'setPrefs'; prefs: Partial<Pick<Settings, PrefKey>> }
    | { kind: 'addRule'; rule: Rule }
    | { kind: 'upsertRule'; rule: Rule }
    | { kind: 'updateRule'; tabId: string; updates: Partial<Rule> }
    | { kind: 'patchRule'; tabId: string; updates: Partial<Rule>; defaults: Rule }
    | { kind: 'removeRule'; tabId: string }
    | { kind: 'applyTemplate'; tab: Tab; rule: Rule }
    | { kind: 'addTabs'; tabs: Tab[]; rules: Rule[] };

/**
 * Apply an op to a settings object, returning a new one. Pure: never mutates
 * its input, never touches chrome APIs, and returns the *same reference* when
 * the op changes nothing so callers can skip a pointless write.
 */
export function applyOp(current: Settings, op: SettingsOp): Settings {
    switch (op.kind) {
        case 'merge': {
            const patch = { ...op.patch };
            // `rev` belongs to the write layer. Callers routinely pass a whole
            // Settings object they read earlier, which carries a stale rev.
            delete patch.rev;
            return { ...current, ...patch };
        }

        case 'addTab': {
            // Dedupe on id as well as value: id makes a repeated application a
            // no-op, value preserves the long-standing "no two tabs for the
            // same label" rule.
            if (current.tabs.some((t) => t.id === op.tab.id || t.value === op.tab.value)) return current;
            return { ...current, tabs: [...current.tabs, op.tab] };
        }

        case 'removeTab': {
            if (!current.tabs.some((t) => t.id === op.tabId)) return current;
            return {
                ...current,
                tabs: current.tabs.filter((t) => t.id !== op.tabId),
                // A rule without its tab can never run again — rules are keyed
                // by tab id and ids are UUIDs, so nothing will ever reclaim it.
                // Leaving it behind orphans the row in sync storage forever.
                rules: current.rules.filter((r) => r.tabId !== op.tabId),
            };
        }

        case 'updateTab': {
            if (!current.tabs.some((t) => t.id === op.tabId)) return current;
            return {
                ...current,
                tabs: current.tabs.map((t) => {
                    if (t.id !== op.tabId) return t;
                    const next: Tab = { ...t, ...op.updates, id: t.id };
                    for (const key of op.clear ?? []) if (key === 'color') delete next.color;
                    return next;
                }),
            };
        }

        case 'reorderTabs': {
            const remaining = new Map(current.tabs.map((t) => [t.id, t]));
            const ordered: Tab[] = [];
            for (const id of op.order) {
                const tab = remaining.get(id);
                if (!tab) continue; // Deleted since the caller rendered its list.
                ordered.push(tab);
                remaining.delete(id);
            }
            // Tabs the caller never knew about keep their relative order and go
            // last. Ordering by id instead of writing the caller's array is the
            // whole point: a stale list can no longer delete a tab it
            // never saw.
            for (const tab of current.tabs) {
                if (remaining.has(tab.id)) ordered.push(tab);
            }
            return { ...current, tabs: ordered };
        }

        case 'setPrefs': {
            const next = { ...current, ...op.prefs };
            // Any sender icon change is the user's own choice from here on (ADR-045).
            if (SENDER_ICON_KEYS.some((k) => k in op.prefs)) next.senderIconsChoice = true;
            // Picking a drop setting is a choice too, kept over later defaults (1.12.1).
            if ('dropAction' in op.prefs) next.dropActionChoice = true;
            return next;
        }

        case 'addRule': {
            if (current.rules.some((r) => r.tabId === op.rule.tabId)) return current;
            return { ...current, rules: [...current.rules, op.rule] };
        }

        case 'upsertRule': {
            const exists = current.rules.some((r) => r.tabId === op.rule.tabId);
            return {
                ...current,
                rules: exists
                    ? current.rules.map((r) => (r.tabId === op.rule.tabId ? { ...r, ...op.rule } : r))
                    : [...current.rules, op.rule],
            };
        }

        case 'updateRule': {
            if (!current.rules.some((r) => r.tabId === op.tabId)) return current;
            return {
                ...current,
                rules: current.rules.map((r) => (r.tabId === op.tabId ? { ...r, ...op.updates, tabId: r.tabId } : r)),
            };
        }

        case 'patchRule': {
            // Carries only the fields the user changed. Sending a whole rule
            // built from a read made before the write was queued is the lost
            // update this op replaces: two debounced edits to one rule (days,
            // then target label) each wrote the other's field back as it was.
            const existing = current.rules.find((r) => r.tabId === op.tabId);
            if (!existing) {
                const created: Rule = { ...op.defaults, ...op.updates, tabId: op.tabId };
                return { ...current, rules: [...current.rules, created] };
            }
            const merged: Rule = { ...existing, ...op.updates, tabId: existing.tabId };
            const keys = new Set([...Object.keys(existing), ...Object.keys(merged)]) as Set<keyof Rule>;
            if ([...keys].every((k) => existing[k] === merged[k])) return current;
            return { ...current, rules: current.rules.map((r) => (r === existing ? merged : r)) };
        }

        case 'removeRule': {
            if (!current.rules.some((r) => r.tabId === op.tabId)) return current;
            return { ...current, rules: current.rules.filter((r) => r.tabId !== op.tabId) };
        }

        case 'applyTemplate': {
            // The caller resolves which tab a template targets (that needs the
            // label grammar, which lives in rules.ts and must not be imported
            // here). Match on id first so a resolved existing tab is reused,
            // then on value so a repeated application cannot create a twin.
            const existing =
                current.tabs.find((t) => t.id === op.tab.id) ?? current.tabs.find((t) => t.value === op.tab.value);
            const tab = existing ?? op.tab;
            const tabs = existing ? current.tabs : [...current.tabs, op.tab];
            const rule: Rule = { ...op.rule, tabId: tab.id };
            const hasRule = current.rules.some((r) => r.tabId === tab.id);
            return {
                ...current,
                tabs,
                // Replace wholesale rather than merge: applying a template
                // resets the tab's rule, so a stale `targetLabel` from a prior
                // 'moveToLabel' rule must not linger on a different action.
                rules: hasRule ? current.rules.map((r) => (r.tabId === tab.id ? rule : r)) : [...current.rules, rule],
            };
        }

        case 'addTabs': {
            // Starter tabs (1.12.0): several tabs, and the rules that ride on
            // them, in one write. A tab whose value is already on the bar is
            // skipped (compared without case, as the starter list does), and
            // so is its rule; a tab that already has a rule keeps it.
            const seen = new Set(current.tabs.map((t) => t.value.trim().toLowerCase()));
            const added: Tab[] = [];
            for (const tab of op.tabs) {
                const key = tab.value.trim().toLowerCase();
                if (seen.has(key) || current.tabs.some((t) => t.id === tab.id)) continue;
                seen.add(key);
                added.push(tab);
            }
            const addedIds = new Set(added.map((t) => t.id));
            const rules = op.rules.filter(
                (r) => addedIds.has(r.tabId) && !current.rules.some((existing) => existing.tabId === r.tabId)
            );
            if (added.length === 0 && rules.length === 0) return current;
            return { ...current, tabs: [...current.tabs, ...added], rules: [...current.rules, ...rules] };
        }

        default: {
            // Unreachable for a well-typed caller, but an op crosses a message
            // boundary: a build mismatch between a Gmail tab and a just-updated
            // service worker can deliver a kind this version has never heard
            // of. Falling off the switch would return undefined, and
            // `{ ...undefined }` would write an empty object over the account's
            // tabs and rules. Fail loudly instead.
            const unknown: never = op;
            throw new Error(`Unknown settings op: ${JSON.stringify(unknown)}`);
        }
    }
}

// ---------------------------------------------------------------------------
// Write path
// ---------------------------------------------------------------------------

/** Message action the service worker answers with a serialized mutation. */
export const MUTATE_SETTINGS_ACTION = 'MUTATE_SETTINGS';

interface MutateSettingsMessage {
    action: typeof MUTATE_SETTINGS_ACTION;
    accountId: string;
    op: SettingsOp;
}

export type MutateSettingsResponse = { ok: true; settings: Settings } | { ok: false; error: string };

/**
 * A worker that is alive always answers in single-digit milliseconds. This only
 * exists because a service worker from a previous extension version can hold
 * the message channel open and never reply, which would otherwise hang a save
 * forever.
 */
const WORKER_RESPONSE_TIMEOUT_MS = 5_000;

/** How many times the local fallback re-reads and retries before giving up. */
const LOCAL_MUTATE_ATTEMPTS = 3;

function writeSettingsObject(accountId: string, settings: Settings): Promise<void> {
    const key = getAccountKey(accountId);
    return new Promise((resolve, reject) => {
        try {
            chrome.storage.sync.set({ [key]: settings }, () => {
                if (checkRuntimeError(reject)) return;
                resolve();
            });
        } catch (e) {
            reject(e);
        }
    });
}

/**
 * Apply an op in this context, guarding with the `rev` token.
 *
 * This is the fallback path, and it is honest about what it is: re-reading
 * immediately before writing narrows the window to a single microtask, it does
 * not close it. chrome.storage exposes no compare-and-swap. The service-worker
 * path is what actually removes the race; this runs when the worker cannot be
 * reached, and inside the worker itself where the queue already serializes.
 */
/**
 * Run a local settings write under one lock per account, where the browser
 * offers the Web Locks API: every Gmail tab (they share the Gmail origin) and
 * every extension page and the worker (they share the extension's) then take
 * turns. The rev check below cannot do that on its own, as its read, check and
 * write are three steps; when the worker is slow every Gmail tab falls back to
 * this path at once (pre-release review, 2026-12-09). A Gmail tab and the
 * worker are on different origins, so they still meet only at the rev check.
 * Without the API, the rev check is all there is, as before.
 */
async function withSettingsLock<T>(accountId: string, run: () => Promise<T>): Promise<T> {
    const locks = (globalThis.navigator as Navigator | undefined)?.locks;
    if (!locks || typeof locks.request !== 'function') return run();
    // Never wait on the lock for ever: a page script on Gmail's origin could
    // hold a lock of the same name. After SETTINGS_LOCK_WAIT_MS the write goes
    // ahead with only the rev check, as it did before the lock.
    let signal: AbortSignal | undefined;
    try {
        signal = AbortSignal.timeout(SETTINGS_LOCK_WAIT_MS);
    } catch {
        signal = undefined;
    }
    try {
        return (await locks.request(`glt-settings:${accountId}`, signal ? { signal } : {}, run)) as T;
    } catch (e) {
        if (signal?.aborted) return run();
        throw e;
    }
}

/** The most a local write waits for its turn before going ahead unlocked. */
const SETTINGS_LOCK_WAIT_MS = 3_000;

export async function mutateLocally(accountId: string, op: SettingsOp): Promise<Settings> {
    return withSettingsLock(accountId, () => mutateLocallyUnlocked(accountId, op));
}

async function mutateLocallyUnlocked(accountId: string, op: SettingsOp): Promise<Settings> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < LOCAL_MUTATE_ATTEMPTS; attempt++) {
        const current = await getSettings(accountId);
        const baseRev = current.rev ?? 0;
        const next = applyOp(current, op);

        // Belt and braces around the same hazard applyOp's default case
        // guards: nothing may write a value that is not a settings object.
        if (!next || !Array.isArray(next.tabs) || !Array.isArray(next.rules)) {
            throw new Error(`Refusing to write malformed settings for op "${(op as { kind?: string }).kind}"`);
        }

        // applyOp returns its input unchanged when the op is a no-op (adding a
        // tab that already exists, removing one that is gone). Writing anyway
        // would burn a sync write and wake every other tab's storage listener.
        if (next === current) return current;

        const verify = await getSettings(accountId);
        if ((verify.rev ?? 0) !== baseRev) {
            lastError = new Error('Settings changed while saving');
            continue;
        }

        const written: Settings = { ...next, rev: baseRev + 1 };
        await writeSettingsObject(accountId, written);
        return written;
    }

    throw lastError ?? new Error('Could not save settings');
}

/** True when this context has a service worker it could message. */
function canReachServiceWorker(): boolean {
    try {
        // No `window` means we already are the worker. Messaging ourselves
        // would deadlock on our own listener.
        if (typeof window === 'undefined') return false;
        return typeof chrome?.runtime?.sendMessage === 'function';
    } catch {
        return false;
    }
}

async function mutateViaServiceWorker(accountId: string, op: SettingsOp): Promise<Settings | null> {
    if (!canReachServiceWorker()) return null;

    let pending: unknown;
    try {
        const message: MutateSettingsMessage = { action: MUTATE_SETTINGS_ACTION, accountId, op };
        pending = chrome.runtime.sendMessage(message);
    } catch {
        // Extension context invalidated mid-navigation, or no worker at all.
        return null;
    }

    // Callers that stub sendMessage (and Chrome's callback form) return
    // something that is not a promise. Nothing to await: use the local path.
    if (!pending || typeof (pending as Promise<unknown>).then !== 'function') return null;

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        const response = (await Promise.race([
            pending as Promise<MutateSettingsResponse | undefined>,
            new Promise<undefined>((resolve) => {
                timer = setTimeout(() => resolve(undefined), WORKER_RESPONSE_TIMEOUT_MS);
            }),
        ])) as MutateSettingsResponse | undefined;

        if (response && response.ok) return response.settings;
    } catch {
        // No listener registered, or the worker threw. Fall through.
    } finally {
        if (timer !== undefined) clearTimeout(timer);
    }

    return null;
}

/**
 * The single write entry point. Prefers the service worker, which serializes
 * every writer in the profile onto one queue per account; falls back to an
 * optimistic local write when the worker is unreachable.
 *
 * Returns the settings as written, including the new `rev`, so a caller can
 * recognise its own change when `chrome.storage.onChanged` fires.
 */
export async function mutateSettings(accountId: string, op: SettingsOp): Promise<Settings> {
    // An empty id would write to the key `account_`, which then shows up in
    // getAllAccounts() as a nameless account nobody can select or remove.
    if (!accountId) throw new Error('mutateSettings called without an account id');

    const viaWorker = await mutateViaServiceWorker(accountId, op);
    if (viaWorker) return viaWorker;
    return mutateLocally(accountId, op);
}

/** The sentence shown when a write fails because the account's sync quota is used up. */
export const QUOTA_WRITE_FAILURE_MESSAGE =
    'Settings are full: Chrome sync allows about 8 KB per account. Remove some tabs or rules.';

/**
 * The sentence shown when Chrome sync's total store (about 100 KB, shared by
 * every account on this browser profile) is full, rather than one account.
 * Removing tabs from the current account may not be enough (1.10.0 audit).
 */
const TOTAL_QUOTA_WRITE_FAILURE_MESSAGE =
    'Settings are full: Chrome sync is out of room across all your Gmail accounts. Remove tabs or rules, or remove an account you no longer use from Settings.';

/** The sentence shown for any other failed write. */
export const GENERIC_WRITE_FAILURE_MESSAGE = 'Could not save that change. Try again, or reload the page.';

/**
 * Turn a failed settings write into a sentence a user can act on.
 *
 * chrome.storage.sync caps each item at about 8 KB, and an account's settings
 * are one item, so a long list of tabs and rules eventually fails with
 * `QUOTA_BYTES_PER_ITEM` (or `QUOTA_BYTES` for the whole store). "Please try
 * again" is the wrong advice for that one: trying again fails the same way
 * until something is removed. Exported so every surface that writes settings
 * says the same thing.
 */
export function describeWriteFailure(error: unknown): string {
    if (!isQuotaError(error)) return GENERIC_WRITE_FAILURE_MESSAGE;
    const message = error instanceof Error ? error.message : String(error);
    return /QUOTA_BYTES_PER_ITEM/.test(message) ? QUOTA_WRITE_FAILURE_MESSAGE : TOTAL_QUOTA_WRITE_FAILURE_MESSAGE;
}

/** True when a failed write was chrome.storage.sync refusing it for size. */
export function isQuotaError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
    return /QUOTA_BYTES/.test(message);
}

/**
 * Serializes mutations per account within a single context. The service worker
 * uses this so that concurrent messages from different Gmail tabs are applied
 * one after another against a freshly read value.
 */
export function createMutationQueue(): (accountId: string, op: SettingsOp) => Promise<Settings> {
    const chains = new Map<string, Promise<unknown>>();

    return (accountId, op) => {
        const previous = chains.get(accountId) ?? Promise.resolve();
        // Run after the previous mutation whether it resolved or rejected: one
        // caller's failure must not strand everyone behind it.
        const next = previous.then(
            () => mutateLocally(accountId, op),
            () => mutateLocally(accountId, op)
        );
        // Park a non-rejecting handle so the chain never surfaces an unhandled
        // rejection, while the caller still receives the real error.
        chains.set(
            accountId,
            next.catch(() => undefined)
        );
        return next;
    };
}

// ---------------------------------------------------------------------------
// Account registration
// ---------------------------------------------------------------------------

// One registration attempt per account per page: init paths can fire more than
// once (retries, SPA navigation) and there is no point racing ourselves.
const registrationsInFlight = new Map<string, Promise<void>>();

/**
 * Make sure this account exists in storage.
 *
 * Reading settings returns defaults without writing anything, so an account
 * the user never customised was invisible to `getAllAccounts()` — the options
 * page said "No accounts found" for someone who had been using the extension
 * happily for weeks. Registering on first Gmail load fixes that; it writes the
 * defaults once and is a no-op afterwards.
 */
export async function ensureAccountRegistered(accountId: string): Promise<void> {
    const inFlight = registrationsInFlight.get(accountId);
    if (inFlight) return inFlight;

    const run = (async () => {
        try {
            const key = getAccountKey(accountId);
            if (await accountExists(key)) return;
            // The write itself is serialized by mutateSettings, so a second
            // Gmail tab starting at the same instant cannot lose anything: the
            // worst case is writing the same defaults twice.
            await mutateSettings(accountId, { kind: 'merge', patch: {} });
        } catch (e) {
            // Best effort only. This is a convenience for the options page, so
            // a failed write (quota, context invalidated) must never abort
            // Gmail initialisation: the bar matters more than the listing.
            console.warn('Gmail Tabs: Could not register account', accountId, e);
        }
    })().finally(() => {
        registrationsInFlight.delete(accountId);
    });

    registrationsInFlight.set(accountId, run);
    return run;
}

/** True when this account already has a stored settings object. */
async function accountExists(key: string): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
        try {
            chrome.storage.sync.get([key], (items) => {
                resolve(!chrome.runtime.lastError && items[key] !== undefined);
            });
        } catch {
            resolve(true); // Storage unavailable: do not write blindly.
        }
    });
}

/**
 * Retrieves all stored accounts (keys starting with account_).
 */
export async function getAllAccounts(): Promise<string[]> {
    return new Promise((resolve, reject) => {
        try {
            chrome.storage.sync.get(null, (items) => {
                if (checkRuntimeError(reject)) return;
                const accounts = Object.keys(items)
                    .filter((k) => k.startsWith('account_'))
                    .map((k) => k.replace('account_', ''));
                resolve(accounts);
            });
        } catch (e) {
            reject(e);
        }
    });
}

// ---------------------------------------------------------------------------
// Public mutators
// ---------------------------------------------------------------------------

/**
 * Shallow-merges a patch into an account's settings.
 *
 * Prefer a specific op: a shallow merge replaces `tabs` and `rules` wholesale,
 * so passing a whole object read a while ago still discards anything another
 * surface changed in the meantime. This exists for genuine whole-object writes
 * (import, legacy migration) and for preferences.
 */
export async function saveSettings(accountId: string, newSettings: Partial<Settings>): Promise<Settings> {
    try {
        return await mutateSettings(accountId, { kind: 'merge', patch: newSettings });
    } catch (e) {
        console.warn('Gmail Tabs: Save settings failed', e);
        throw e;
    }
}

/**
 * Adds a new tab to the list for a specific account. Duplicate values are
 * ignored, as they always were.
 */
export async function addTab(
    accountId: string,
    title: string,
    value: string,
    type: 'label' | 'hash' = 'label'
): Promise<Settings> {
    const tab: Tab = {
        // Generated here rather than in the reducer so `applyOp` stays pure and
        // so re-applying a lost op is a no-op instead of a duplicate row.
        id: crypto.randomUUID(),
        title: title.trim(),
        value: value.trim(),
        type,
    };
    return mutateSettings(accountId, { kind: 'addTab', tab });
}

/**
 * Removes a tab by ID, along with the rule that pointed at it.
 */
export async function removeTab(accountId: string, tabId: string): Promise<Settings> {
    return mutateSettings(accountId, { kind: 'removeTab', tabId });
}

/**
 * Updates an existing tab for a specific account.
 */
export async function updateTab(accountId: string, tabId: string, updates: Partial<Tab>): Promise<Settings> {
    // An op crosses a message boundary as JSON, which drops a field set to
    // undefined: "no colour" arrived as no change at all, so a colour could
    // never be taken off a tab (reported 2026-12-08). A cleared field travels
    // by name instead.
    const kept: Partial<Tab> = {};
    const clear: TabClearableKey[] = [];
    for (const [key, value] of Object.entries(updates) as [keyof Tab, unknown][]) {
        if (value !== undefined) (kept as Record<string, unknown>)[key] = value;
        else if (key === 'color') clear.push(key);
    }
    return mutateSettings(accountId, { kind: 'updateTab', tabId, updates: kept, ...(clear.length ? { clear } : {}) });
}

/**
 * Reorders tabs to match `newTabs`.
 *
 * Only the ids are sent. Callers build this array from what they have rendered,
 * which can be minutes out of date — the options page renders five tabs, a
 * Gmail tab adds a sixth, and a drag in the options page used to write the
 * five-tab array straight over the top. Ordering by id reorders what actually
 * exists and appends anything the caller had not seen.
 */
export async function updateTabOrder(accountId: string, newTabs: Tab[]): Promise<Settings> {
    return mutateSettings(accountId, { kind: 'reorderTabs', order: newTabs.map((t) => t.id) });
}

/** Updates the account-level preferences that are not tabs or rules. */
export async function savePreferences(accountId: string, prefs: Partial<Pick<Settings, PrefKey>>): Promise<Settings> {
    return mutateSettings(accountId, { kind: 'setPrefs', prefs });
}

// ---------------------------------------------------------------------------
// Rule CRUD
// ---------------------------------------------------------------------------

/**
 * Changes only the given fields of a tab's rule, creating the rule from
 * `defaults` first if the tab has none. The fields are merged into whatever
 * storage holds when the op is applied, not into a copy the caller read
 * earlier, so two edits to different fields of one rule both survive.
 */
export async function patchRule(
    accountId: string,
    tabId: string,
    updates: Partial<Rule>,
    defaults: Rule
): Promise<Settings> {
    return mutateSettings(accountId, { kind: 'patchRule', tabId, updates, defaults: { ...defaults, tabId } });
}

// ---------------------------------------------------------------------------
// Global Theme (per-window, all accounts — chrome.storage.local)
// ---------------------------------------------------------------------------

/**
 * Reads the browser-wide theme preference. Falls back to 'system' (Auto: match Gmail, ADR-046) if unset
 * or unavailable. This value is shared by every Gmail account in the profile.
 */
export async function getGlobalTheme(): Promise<Theme> {
    return new Promise((resolve) => {
        try {
            chrome.storage.local.get([GLOBAL_THEME_KEY], (items) => {
                if (chrome.runtime.lastError) {
                    resolve('system');
                    return;
                }
                const t = items[GLOBAL_THEME_KEY];
                resolve(t === 'light' || t === 'dark' || t === 'system' ? t : 'system');
            });
        } catch {
            resolve('system');
        }
    });
}

/**
 * Persists the browser-wide theme preference. Because it lives in
 * chrome.storage.local, every Gmail tab's storage listener fires and
 * re-applies the theme, keeping all accounts in sync within the window.
 */
export async function setGlobalTheme(theme: Theme): Promise<void> {
    return new Promise((resolve, reject) => {
        try {
            chrome.storage.local.set({ [GLOBAL_THEME_KEY]: theme }, () => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                    return;
                }
                resolve();
            });
        } catch (e) {
            reject(e);
        }
    });
}

/** The storage key used for the global theme (exported for listener checks). */
export const GLOBAL_THEME_STORAGE_KEY = GLOBAL_THEME_KEY;

// ---------------------------------------------------------------------------
// Pending onboarding tour (chrome.storage.local)
// ---------------------------------------------------------------------------

/** Set on install; consumed by the first Gmail tab that sees it. */
const PENDING_ONBOARDING_KEY = 'pendingOnboarding';

/**
 * Flag the tour to run in the next Gmail tab that initialises.
 *
 * The service worker cannot simply message an open Gmail tab on install: that
 * tab is still running no content script at all until it reloads, so the
 * message goes nowhere. It reloads those tabs and leaves this behind instead,
 * and the freshly injected script picks it up.
 */
export async function setPendingOnboarding(value: boolean): Promise<void> {
    return new Promise((resolve, reject) => {
        try {
            chrome.storage.local.set({ [PENDING_ONBOARDING_KEY]: value }, () => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                    return;
                }
                resolve();
            });
        } catch (e) {
            reject(e);
        }
    });
}

/**
 * Read the flag and clear it in the same breath.
 *
 * Clearing on read is what stops the tour opening in all four of someone's
 * Gmail tabs at once. It is not atomic across tabs, but the write lands well
 * before a second tab finishes loading Gmail, and showing it twice is a far
 * smaller failure than never clearing it.
 *
 * Never rejects: onboarding must not be able to break start-up.
 */
export async function takePendingOnboarding(): Promise<boolean> {
    return new Promise((resolve) => {
        try {
            chrome.storage.local.get([PENDING_ONBOARDING_KEY], (items) => {
                if (chrome.runtime.lastError || !items || items[PENDING_ONBOARDING_KEY] !== true) {
                    resolve(false);
                    return;
                }
                try {
                    chrome.storage.local.remove(PENDING_ONBOARDING_KEY, () => {
                        void chrome.runtime.lastError; // best-effort clear
                        resolve(true);
                    });
                } catch {
                    resolve(true);
                }
            });
        } catch {
            resolve(false);
        }
    });
}

/**
 * Seeds the global theme once, on first run after the per-account → global
 * migration. Priority: existing global value (no-op) > legacy sync 'theme'
 * key (from old welcome page) > the account's own per-account theme.
 * The legacy sync 'theme' key is cleaned up if consumed.
 */
export async function migrateThemeToGlobalIfNeeded(accountId: string): Promise<void> {
    const alreadySet = await new Promise<boolean>((resolve) => {
        try {
            chrome.storage.local.get([GLOBAL_THEME_KEY], (items) => {
                // An unreadable store answers "already set": seeding over a
                // value we could not read would be the worse mistake.
                if (chrome.runtime.lastError || !items) {
                    resolve(true);
                    return;
                }
                resolve(items[GLOBAL_THEME_KEY] !== undefined);
            });
        } catch {
            resolve(false);
        }
    });
    if (alreadySet) return;

    // Legacy welcome-page theme lived under a global sync 'theme' key.
    const legacyTheme = await new Promise<Theme | null>((resolve) => {
        try {
            chrome.storage.sync.get(['theme'], (items) => {
                if (chrome.runtime.lastError || !items) {
                    resolve(null);
                    return;
                }
                const t = items.theme;
                resolve(t === 'light' || t === 'dark' || t === 'system' ? t : null);
            });
        } catch {
            resolve(null);
        }
    });

    if (legacyTheme) {
        await setGlobalTheme(legacyTheme);
        try {
            // Rejects rather than throws when the context has gone, so the
            // catch below never saw it. The stale key is harmless either way.
            ignoreChromeError(chrome.storage.sync.remove('theme'));
        } catch {
            /* best-effort cleanup */
        }
        return;
    }

    // Otherwise seed from the current account's per-account theme.
    try {
        const settings = await getSettings(accountId);
        await setGlobalTheme(settings.theme);
    } catch {
        await setGlobalTheme('system');
    }
}

// ---------------------------------------------------------------------------
// Legacy Migration
// ---------------------------------------------------------------------------

/**
 * Helper to migrate legacy global settings to a specific account.
 * Should be called once when an account is first detected if no settings exist for it.
 */
export async function migrateLegacySettingsIfNeeded(accountId: string): Promise<void> {
    const key = getAccountKey(accountId);

    // Check if account settings already exist. Every callback here resolves,
    // whatever storage says: a lastError leaves `items` undefined, and reading
    // a property of it threw inside the callback, where nothing could catch
    // it, so the promise never settled and whoever awaited it hung.
    const exists = await new Promise<boolean>((resolve) => {
        try {
            chrome.storage.sync.get(key, (items) => {
                // Unreadable counts as "exists": migrating over settings we
                // could not see would be the worse mistake.
                if (chrome.runtime.lastError || !items) {
                    resolve(true);
                    return;
                }
                resolve(!!items[key]);
            });
        } catch {
            resolve(true);
        }
    });

    if (exists) return;

    // Check for legacy top-level settings
    await new Promise<void>((resolve, reject) => {
        try {
            chrome.storage.sync.get(['tabs', 'labels', 'theme', 'showUnreadCount'], async (items) => {
                if (chrome.runtime.lastError || !items) {
                    resolve();
                    return;
                }
                try {
                    // If we have legacy data (tabs or labels)
                    if (items.tabs || items.labels) {
                        console.log(`Migrating legacy settings to account: ${accountId}`);

                        let tabs: Tab[] = items.tabs || [];

                        // Handle very old 'labels' format migration if needed
                        if (items.labels && (!tabs || tabs.length === 0)) {
                            tabs = (items.labels as LegacyTabLabel[]).map((l) => ({
                                id: l.id,
                                title: l.displayName || l.name,
                                type: 'label',
                                value: l.name,
                            }));
                        }

                        const newSettings: Settings = {
                            tabs: tabs,
                            rules: [],
                            theme: items.theme || 'light',
                            showUnreadCount: items.showUnreadCount !== undefined ? items.showUnreadCount : true,
                            senderIcons: DEFAULT_SETTINGS.senderIcons,
                            senderIconsFavicons: DEFAULT_SETTINGS.senderIconsFavicons,
                            senderIconsDomain: DEFAULT_SETTINGS.senderIconsDomain,
                            senderIconsMailbox: DEFAULT_SETTINGS.senderIconsMailbox,
                        };

                        await saveSettings(accountId, newSettings);

                        // The legacy keys belong to whichever account migrated
                        // first. Left behind, every account signed in later
                        // found them too and inherited the first one's tabs.
                        // `theme` stays: migrateThemeToGlobalIfNeeded consumes
                        // and removes it. Best effort: the account is already
                        // saved, and a leftover key costs one more migration
                        // at worst.
                        await removeLegacyKeys(['tabs', 'labels', 'showUnreadCount']);
                    }
                    resolve();
                } catch (e) {
                    reject(e);
                }
            });
        } catch (e) {
            reject(e);
        }
    });
}

/** Remove top-level sync keys, resolving whatever happens. */
function removeLegacyKeys(keys: string[]): Promise<void> {
    return new Promise((resolve) => {
        try {
            chrome.storage.sync.remove(keys, () => {
                void chrome.runtime.lastError; // best-effort cleanup
                resolve();
            });
        } catch {
            resolve();
        }
    });
}
