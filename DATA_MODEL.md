# DATA_MODEL.md

Storage schema and data shapes for **Gmail Labels and Search Queries as Tabs**. The
source of truth is [src/utils/storage.ts](src/utils/storage.ts); this file explains it.

Last updated: 2026-12-10T18:47:21+00:00 (v1.12.3)

## Storage areas

The extension uses two Chrome storage areas deliberately, plus one browser-local cache:

**Table D1: Storage areas and keys**

| Area | Holds | Why |
|------|-------|-----|
| `chrome.storage.sync` | Per-account settings, keyed `account_<email>` | Syncs a user's tabs and rules across their signed-in Chrome instances |
| `chrome.storage.local` | Global theme, key `globalTheme` | Browser-wide, per-window appearance; deliberately not device-synced so all accounts in one window match |
| `chrome.storage.local` | Last theme Gmail was seen in, key `detectedGmailTheme` | The options page and the toolbar menu have no Gmail DOM to sample, so they read what the content script saw. Only ever written from a real reading, never from a guess |
| `chrome.storage.local` | A pending first-run tour, key `pendingOnboarding` | Set on install, read and cleared by the first Gmail tab to finish initialising |
| `chrome.storage.local` | Whether the Gmail integrations are working, one key per component: `integrationHealth.tabBar`, `integrationHealth.labelMenu`, `integrationHealth.dropToTab`, `integrationHealth.senderIcons` | The options page has no Gmail DOM to test against, and the drift canary only ever sees one account in one A/B bucket. A Gmail tab records its verdict here; the options page shows it. Written only when the verdict changes, and never transmitted. Cleared when a new version is installed (1.12.3, ADR-054). Before v1.8.0 this was one shared object under `integrationHealth`, which is still read but no longer written |
| `chrome.storage.local` | The Gmail account last on screen, key `uninstallReplyAddress` | Put after `#` in the uninstall page's link so its optional reply field is filled in; kept so a restarted worker sets the same link. Written only from our own content script in a Gmail tab, never transmitted by the extension (ADR-039) |
| `chrome.storage.local` | What Gmail called its inbox rows and subject containers the last time sender icons found them by ARIA, key `senderIconsLearned` | A fresher fallback than the one a release shipped with, for the day an ARIA attribute goes missing. Two class tokens and a timestamp, written only on change, never transmitted. See ADR-028 |
| `chrome.storage.local` | The rating ask's progress, key `ratingNudge`: `{ firstSeen, tabClicks, done, snoozedUntil, shows, successes, momentAsked }` (the last two from 1.11.0, ADR-042) | Per device, never synced and never transmitted. A malformed record starts over rather than throws. Every Gmail tab follows changes to it, so "Don't ask again" in one tab ends the ask in all of them. See ADR-032 and [src/modules/ratingNudge.ts](src/modules/ratingNudge.ts) |
| `chrome.storage.local` | The sender icons chip's progress, key `senderIconsChip`: `{ visits, done }` (1.12.0, ADR-045) | Per device, never synced and never transmitted. Counts the Gmail page loads it has shown on (at most two); Got it, Turn off or the close cross sets `done` in every Gmail tab. See [src/modules/senderIconsChip.ts](src/modules/senderIconsChip.ts) |
| `chrome.storage.local` | Which definite breaks have been told in Gmail, key `healthNotified`: one reason per component, for example `{ labelMenu: 'no-model' }` (1.12.0, ADR-049) | Per device, never transmitted. A component's entry goes when it works again, so a later break is told again; all of it goes when a new version is installed (1.12.3, ADR-054). See [src/modules/healthNotice.ts](src/modules/healthNotice.ts) |
| `chrome.storage.local` | Whether the first drop's tip has been shown, key `dropTipShown` (a timestamp, 1.12.1, ADR-051) | Per device, never transmitted. Written before the tip shows, so later drops in any Gmail tab do not show it again. See [src/modules/dropTip.ts](src/modules/dropTip.ts) |
| `localStorage` (extension origin) | The theme this browser last painted, key `glt.resolvedTheme` | The only storage a page can read **without yielding**. See below |

Nothing about the user's tabs, labels or mail is kept anywhere else. The one server-side store
is the feedback relay's D1 table `feedback` ([worker/schema/feedback.sql](worker/schema/feedback.sql)):
a message the user chose to send, kept 365 days with no network address (ADR-040, from 1.11.0).
Exported config is a JSON blob the user downloads via the `downloads` permission.

### Why a `localStorage` cache exists at all

Every `chrome.storage` read is asynchronous, so an extension page has a window between
"HTML parsed" and "storage answered" in which it must paint something. Until v1.6.2 it
painted its stylesheet's default, which for the options page is a dark theme: the page
opened black, drew its elements, then turned light. A user reported it as a flash, and it
was, but the flash was the only symptom: every final state was correct.

`localStorage` is synchronous, so [src/themeBoot.ts](src/themeBoot.ts) can read it and
stamp the theme before any content is parsed. It holds a resolved `light` or `dark`, never
`system`, and it is written by every extension page that settles on a theme
([src/modules/themeMirror.ts](src/modules/themeMirror.ts)).

Three properties worth knowing:

- **It is a cache, not a source of truth.** `chrome.storage.local` still decides, a few
  milliseconds later, and overwrites it.
- **It is per-profile and never synced**, which is correct: it describes what this browser
  last painted, not what the user prefers.
- **The Gmail content script cannot write it.** Gmail is a different origin. Change the
  theme from the in-Gmail modal and the next options page load may open in the old theme
  for one frame before correcting. A stale cache costs a frame; it never costs a wrong
  final state.

### Why integration health is stored at all

The label-menu item depends on structure Gmail owns and changes, and Gmail runs
experiments: a layout present for us can be absent for a slice of users. Nothing run
locally will ever show that, so the extension records whether its last attempt worked and
the options page shows it, with a button that copies a short diagnostic string.

Three properties hold it in place:

- **Nothing is transmitted.** Not on a schedule, not on a trigger. The user copies a string
  and decides where it goes. The listing's "nothing leaves the browser" is worth more than
  the convenience of an automatic report.
- **It is written only on change.** The menu decides its fate on every open, which is far
  too often to touch storage. A repeat of the stored verdict is dropped in
  [src/modules/health.ts](src/modules/health.ts) before any chrome call.
- **It carries nothing identifying.** No address, no label names, no tab titles. See
  [test/health.test.ts](test/health.test.ts), which asserts it.

```ts
// One key per component, each written with a single set and no read first,
// so two components recording at once cannot erase each other (ADR-023, as amended).
'integrationHealth.tabBar' = ComponentHealth      // since 1.10.0
'integrationHealth.labelMenu' = ComponentHealth
'integrationHealth.dropToTab' = ComponentHealth   // since 1.10.0
'integrationHealth.senderIcons' = ComponentHealth

interface ComponentHealth {
  status: 'active' | 'degraded' | 'unavailable' | 'not-attempted',
  reason?:
    // label menu
    | 'no-account' | 'no-label-name' | 'no-menu' | 'no-model' | 'clone-mismatch'
    // sender icons: degraded, a fallback held
    | 'fallback-rows' | 'fallback-anchor' | 'fallback-sender' | 'favicon-unreachable'
    // sender icons: unavailable
    | 'no-sender' | 'no-anchor'
    // tab bar (1.10.0): no Gmail toolbar to sit under; settings unreadable;
    // degraded while another extension keeps moving it
    | 'no-toolbar' | 'no-settings' | 'contended'
    // drop on a tab (1.10.0): found Gmail's button only by its English name
    // (degraded); could not tick the row; Gmail's menu did not close
    | 'fallback-button' | 'no-checkbox' | 'menu-stuck'
    // any component: its own settings write failed (usually a full sync item)
    | 'write-failed',
  at: number   // epoch ms
}

senderIconsLearned = { row?: string, subject?: string, at: number }  // plain class tokens only
```

`degraded` means working, but only because a fallback held. The options page words it as
working, and says what it is working around.

## Types

### Tab

```ts
interface Tab {
  id: string;                 // stable unique id
  title: string;              // display name shown on the tab
  type: 'label' | 'hash';     // navigation kind
  value: string;              // label name (type 'label') or raw hash (type 'hash'); an #advanced-search/ link is stored as the #search/ it ran when it can be (ADR-035)
  color?: TabColor;           // optional palette token; absent = default styling
}

type TabColor =
  | 'red' | 'orange' | 'yellow' | 'green'
  | 'teal' | 'blue' | 'purple' | 'pink'
  | 'brown' | 'gray' | 'indigo' | 'lime';   // the last four since 1.9.0
```

`color` stores a named palette **token**, never a raw hex value, so the rendered
color is owned by CSS and stays theme-safe and accessible in light and dark. It is
always decorative (never the sole indicator of a tab). Absent means default styling.
A color name this version does not know is kept, not dropped, as long as it is a plain
lowercase word (`isPlainColorToken`): on read in `getSettings` and on import alike. Anything
else is dropped (default styling) rather than rejected. Render paths draw only known tokens,
so an unknown name shows as no color. Before 1.9.0 an older version erased a color a newer
one had set the next time it wrote (1.8.1 does this to the four colors 1.9.0 added).
See [src/utils/colors.ts](src/utils/colors.ts) and [src/utils/storage.ts](src/utils/storage.ts).

### Rule

```ts
type RuleAction = 'trash' | 'archive' | 'markRead' | 'moveToLabel';

// A rule belongs to a label tab, or (since 1.8.1) to a Gmail category tab: a hash tab
// whose value is #category/promotions, social, updates or forums. A category rule
// searches category:<name> and skips the per-thread label check.
interface Rule {
  tabId: string;              // links to Tab.id
  action: RuleAction;
  daysOld: number;            // a whole number of days, 1 to 3650 (clamped in the UI and on import)
  enabled: boolean;
  targetLabel?: string;       // required only when action is 'moveToLabel'
}
```

### Settings (per account)

```ts
interface Settings {
  tabs: Tab[];
  rules: Rule[];
  labels?: LegacyTabLabel[];  // legacy, retained only for migration
  theme: Theme;               // retained for migration seeding, see note below
  showUnreadCount: boolean;
  senderIcons: boolean;           // v1.8.0: chips in the inbox list; on by default from 1.12.0
  senderIconsFavicons: boolean;   // v1.8.0: fetch website icons; on by default from 1.12.0
  senderIconsDomain: boolean;     // v1.8.0: show the domain beside the icon
  senderIconsMailbox: 'initial' | 'provider'; // v1.8.0: gmail.com and the like
  senderIconsChoice?: true;       // 1.12.0: set by applyOp on any sender icon change (ADR-045)
  keyboardShortcuts?: boolean;    // 1.12.0: Alt+Shift+1 to 9; on unless false
  dropAction?: 'replace' | 'move' | 'label'; // 1.12.1: 'replace' unless chosen (ADR-051)
  dropActionChoice?: true;        // 1.12.1: set by applyOp when the drop setting is picked
  tabColorStyle?: 'dot' | 'outline'; // 1.12.1: how tab colors show on the bar; 'outline' unless 'dot'
  tabBarLayout?: 'wrap' | 'pinned' | 'scroll'; // 1.12.3: when tabs don't fit (ADR-055); 'wrap' unless one of the others
  rev?: number;               // optimistic-concurrency token, see below
}

type Theme = 'system' | 'light' | 'dark';
```

The four sender icon fields are sanitised on every read in `getSettings`: anything that is
not exactly a boolean (or one of the two mailbox styles) reads as the default, on for both
switches since 1.12.0. While `senderIconsChoice` is unset, `resolveSenderIconsDefault` reads
a stored `senderIcons: false` as on unless the card was clearly explored (domain hidden,
provider's icon chosen, or website icons on), because before 1.12.0 "off" was simply the
default (ADR-045). The first write stores the answer. Any `setPrefs` that touches a sender
icon field sets `senderIconsChoice`, and from then the stored values are final. They are not part of export or import,
the same as `showUnreadCount`.

### Default settings

New accounts start with two `hash` tabs (Inbox `#inbox`, Sent `#sent`), no rules,
`showUnreadCount: true`, `theme: 'system'` (Auto, ADR-046), sender icons on (`senderIcons:
true`, `senderIconsFavicons: true`, `senderIconsDomain: true`, `senderIconsMailbox:
'initial'`) and `rev: 0`.

### rev

`rev` is bumped by one on every successful write. It is absent in anything written before
v1.5.0, which reads as `0`, so no migration is needed.

Nothing outside the write path may set it. `applyOp` strips `rev` from a merge patch,
because callers routinely pass back a whole `Settings` object they read earlier and that
object carries a stale value.

Two things use it:

- the local write path, to notice that the stored value changed between reading and writing.
  From 1.12.2 that path also runs under a Web Lock per account (`glt-settings:<account>`, waited
  for at most 3 s), so Gmail tabs falling back together take turns (ADR-053);
- the options page, to tell its own write apart from one made in a Gmail tab when
  `chrome.storage.onChanged` fires, so it does not redraw for its own changes.

## Writing: ops, not objects

A change is described as data rather than applied to an object and saved:

```ts
type SettingsOp =
  | { kind: 'merge'; patch: Partial<Settings> }
  | { kind: 'addTab'; tab: Tab }
  | { kind: 'removeTab'; tabId: string }
  | { kind: 'updateTab'; tabId: string; updates: Partial<Tab>; clear?: 'color'[] }  // clear: fields to take off (1.12.1), since JSON drops undefined
  | { kind: 'reorderTabs'; order: string[] }
  | { kind: 'setPrefs'; prefs: Partial<Pick<Settings, PrefKey>> }  // theme, showUnreadCount, senderIcons*, keyboardShortcuts, dropAction (sets dropActionChoice), tabColorStyle, tabBarLayout
  | { kind: 'addRule'; rule: Rule }
  | { kind: 'upsertRule'; rule: Rule }
  | { kind: 'updateRule'; tabId: string; updates: Partial<Rule> }
  | { kind: 'patchRule'; tabId: string; updates: Partial<Rule>; defaults: Rule }  // only the changed fields; creates from defaults if absent
  | { kind: 'removeRule'; tabId: string }
  | { kind: 'applyTemplate'; tab: Tab; rule: Rule }
  | { kind: 'addTabs'; tabs: Tab[]; rules: Rule[] };  // starter tabs and tab sets: adds only, skips what is on the bar
```

`applyOp(current, op)` is pure: it never mutates its input, never touches a chrome API, and
returns the *same reference* when the op changes nothing so the caller can skip a write.
An op it does not recognise throws rather than returning `undefined`, because
`{ ...undefined }` would write an empty object over the account.

Two rules govern new ops:

1. **Serializable.** An op crosses `chrome.runtime.sendMessage` into the service worker, so
   it must be plain data. Generate ids in the caller, not in the reducer.
2. **Idempotent.** If the worker applies an op and its reply is lost, the caller falls back
   and applies the same op again. Applying it twice must be indistinguishable from once.
   This is why `addTab` dedupes on id as well as value.

`reorderTabs` carries ids rather than tab objects on purpose. Callers build the order from
what they have rendered, which can be minutes out of date; ordering by id reorders what
actually exists and appends anything the caller never saw, instead of writing a stale array
over the top. See ADR-013.

## Theme storage note

Theme is browser-wide and lives in `chrome.storage.local` under `globalTheme`. The
per-account `Settings.theme` field is retained only so that the one-time migration can
seed the global value from a user's previous per-account choice. Read and write the
global theme through `getGlobalTheme()` and `setGlobalTheme()`, never by reading
`Settings.theme` directly. Default when unset is `light`.

That default is load-bearing elsewhere: it is why a page with no cached theme opens light
rather than asking the operating system. Light is what the extension is set to when
nothing is stored, so it is an answer rather than a guess. See ADR-020.

## Migrations

Implemented in [src/utils/storage.ts](src/utils/storage.ts):

- `migrateLegacySettingsIfNeeded(accountId)`: promotes very old top-level `tabs` / `labels`
  keys into an `account_<email>` record on first detection, then removes the top-level
  `tabs`, `labels` and `showUnreadCount` keys so no later account inherits them (`theme` is
  left for the theme migration). A failed read resolves rather than hanging start-up.
- `migrateThemeToGlobalIfNeeded(accountId)`: seeds `globalTheme` once. Priority order is
  an existing global value (no-op), then a legacy sync `theme` key (consumed and removed),
  then the account's own `Settings.theme`, else the `light` default.

## Export / import

[src/utils/importExport.ts](src/utils/importExport.ts) serializes tabs, rules, and the
theme into a portable JSON structure and restores them. Imported strings are user data and
must be validated and HTML-escaped on render. See [SECURITY.md](SECURITY.md).

Import rebuilds every tab and rule from its known fields only, gives duplicate tab ids new
ids, drops exact duplicate tabs and rules for tabs the file does not contain, treats a file
with no rules as no rules, clamps `daysOld` to 1 to 3650, caps text fields at 500
characters and files at 256 KB (`MAX_IMPORT_BYTES`), and matches the account address in
any case.

## Storage limits

`chrome.storage.sync` caps at roughly 100 KB total, about 8 KB per item, 512 items, and 120
write operations per minute. One account is one item, so the 8 KB per-item ceiling is the
binding one. Tabs and rules are small text records, but the ceiling is reachable: about 60
plain tabs, or about 30 tabs that each carry a rule. Past it every write fails with
`QUOTA_BYTES_PER_ITEM`; `describeWriteFailure()` in storage.ts turns that into a sentence,
and every surface shows it (in Gmail through `reportSettingsWriteFailure`). Keep new
per-account fields compact.

The write-operations ceiling is why rule fields that accept free text coalesce their writes,
and why `applyOp` returns its input unchanged for a no-op so nothing is written at all.

## What concurrency control does not cover

`chrome.storage.sync` replicates through Chrome Sync, which resolves conflicts per key as
last-writer-wins and offers no hook for us. Serializing writes removes every race *within a
browser profile*; two devices editing the same account while offline will still lose one
side's edit on reconvergence. Shrinking that blast radius would mean one key per tab, which
trades a data-loss risk for a write-quota risk. Not done. See ADR-013.
