# Gmail Labels as Tabs: Repository Audit

> **Historical.** Added 2026-11-26T09:09:48+00:00. This file is the v1.2.1 audit with refresh
> notes up to v1.8.1, kept as a record. It does not describe 1.9.0. For the codebase as it
> is, read [ARCHITECTURE.md](ARCHITECTURE.md) and [CONTEXT_MAP.md](CONTEXT_MAP.md); for what
> the full pre-release audit of 1.9.0 found and fixed, read [CHANGELOG.md](CHANGELOG.md)
> under [1.9.0]; for the 1.10.0 master audit, CHANGELOG [1.10.0] and ADR-038 in
> [DECISIONS.md](DECISIONS.md).

> **Version Analyzed:** 1.2.1 (Manifest V3)
> **Stack:** TypeScript, esbuild, Chrome Extension APIs (no third-party library in the shipped bundle since InboxSDK was removed after v1.6.2; see section 7)
> **License:** MIT at the time of this audit; AGPL-3.0 plus a commercial licence from 1.9.0 (see COMMERCIAL-LICENSE.md)
>
> **Refresh note (v1.2.1):** `modals.ts` has been decomposed into `src/modules/modals/*`;
> `src/utils/` now holds `storage.ts`, `importExport.ts`, `selectors.ts`, and `tabListRenderer.ts`;
> ESLint (`.eslintrc.json`) and Prettier (`.prettierrc`) config files exist; the test suite is
> 21 files (365 tests). Theme is a browser-wide preference in `chrome.storage.local` (`globalTheme`),
> while per-account settings remain in `chrome.storage.sync`. Sections below have been corrected to match.
>
> **Post-plan polish (2026-07-07):** All Table A/B/C improvements shipped (see
> `.planning/IMPROVEMENTS-PLAN.md`). The shared tab-manager (`src/modules/tabManager.ts`) and
> encapsulated state accessors landed. The default theme is now `light`. The tab bar is fully
> keyboard and screen-reader accessible, modal close buttons and the unread toggle have accessible
> names, and options-page text meets WCAG AA contrast in both themes. Agent-oriented docs were added
> (AGENTS, CONTEXT_MAP, DOMAIN, DATA_MODEL, DECISIONS, TESTING, SECURITY, PLAYBOOK, CONTRIBUTING,
> CHANGELOG).

> **Refresh note (2026-09-30, v1.8.1):** the pre-submission master audit. Six reviews found
> about 60 code findings and 40 documentation corrections, none critical; every one was reproduced, fixed and tested, and the fixes are
> listed in CHANGELOG.md under 1.8.1 and recorded in ADR-029. The headline ones: two live
> copies of the content script left each other's listeners running; archive and mark-read
> rules never got past the newest 200 threads; three templates targeted labels that do not
> exist; a full sync item failed silently; the feedback relay stored the raw IP. Verified in
> a live, signed-in Gmail under normal, slow 3G and offline conditions and across two
> extension reloads with Gmail left open. 47 suites.
>
> **How to read this file.** The refresh notes above are current. Sections 1 to 11 below are
> the **v1.2.1 snapshot** this file began as, kept as a record: file lists, line counts, the
> CI steps and module shapes there describe 1.2.1, not today. For the codebase as it is, read
> [ARCHITECTURE.md](ARCHITECTURE.md) and [CONTEXT_MAP.md](CONTEXT_MAP.md).

> **Refresh note (2026-09-29, v1.8.0):** sender icons, rebuilt from the "Gmail Sender Icons"
> extension without its InboxSDK (ADR-027). `src/modules/senderIcons.ts` finds inbox rows by
> ARIA with a fallback behind every step, draws a lettered badge before any request, and
> fetches website icons only behind a second opt-in; `src/utils/domain.ts` reduces an address
> to the organisation's domain. The master audit for the phase found and fixed two defects in
> existing code: `health.ts` kept one write-suppression cache for every component and wrote a
> shared object by read-modify-write, so a second component would have thrashed the cache and
> could erase the first component's verdict. Each component now owns its own key. The canary
> gained the sender icons contract, a DEGRADED verdict, Google Chat alerts and selector
> refresh pull requests (ADR-028). Verified in live Gmail on Chrome and against a sanitised
> inbox in Chrome, Edge, Opera and Chromium. 44 suites, 965 tests.

> **Refresh note (2026-09-22, v1.6.2):** onboarding was rebuilt as a tour that
> demonstrates rather than describes, running over Gmail and reachable four ways
> (ADR-018); a toolbar menu replaced an icon that did nothing outside Gmail; and two
> classes of theme defect were closed. First, every surface now resolves 'system'
> through Gmail's own rendered theme rather than the desktop's, with a guard that says
> so (ADR-019) — the wizard added a day earlier had asked the OS, and an audit found
> three more places doing the same, none of them reported. Second, nothing paints a
> theme it is still guessing at (ADR-020): the tab bar carries no background until the
> theme is known, and extension pages open in the theme the browser last painted,
> stamped synchronously before any content is parsed. Both of the second pair were
> reported as a black flash, and neither could have been caught by any assertion about a
> final state, because every final state was already correct. 39 suites, 844 tests.
>
> The website in the sibling repository now runs this extension's own tour, vendored
> rather than re-created, and its FAQ and structured data were aligned with the store
> listing. The store assets were regenerated, which found a seventh defect nobody had
> reported: the screenshot about tab colours had never contained a colour picker.

> **Refresh note (2026-09-21, v1.5.0):** a hardening pass. Settings writes are now
> serialized through the service worker as `SettingsOp` values rather than
> read-modify-saved (ADR-013); the uninstall URL is kept and its disclosure is now a build gate (ADR-014); the theme settling ladder stays fixed by decision (ADR-015); and the duplicate marketing site was deleted so only one privacy policy exists (ADR-016). Fixed on this date: an
> unquoted label in the generated Gmail search that could trash mail outside the label; a
> second Apps Script comment breakout via the account id in the script header; a stored XSS
> reachable from an imported backup via an unescaped tab id; an unrecognised mutation op
> that could erase an account; a failed unread fetch being cached as the number zero; a
> theme gap when Gmail's background arrives by stylesheet; and two remaining WCAG AA
> failures. Four guard suites were added so each class of defect fails CI rather than
> review: `htmlSinks`, the colour-literal half of `contrast`, `repoConsistency` and
> `rulesProperty`. 35 suites, 701 tests.
>
> Also on this date, and the most productive single finding of the pass: four separately
> reported bugs turned out to be one. A promise rejected, no handler existed, and the
> only trace was a console line in a tab nobody had open — the options page that would
> not open from Gmail, the theme click that did nothing, the Uninstall that removed its
> dialog and uninstalled nothing. Enabling
> `@typescript-eslint/no-floating-promises` and `no-misused-promises` as type-aware
> errors over `src/` found **25 more** in one pass, several of them user-reachable. The
> rules are now a build gate, guarded against being downgraded to a warning (ADR-017).
> Note what this says about the tests: the suite covering the broken options-page link
> passed throughout, because it mocked the call that was failing.
>
> **Closed after v1.6.2:** `@inboxsdk/core` was ~1.03 MB of the 1.09 MB content script and
> **neither of its two features ever ran in a shipped build**. `InboxSDK.load()` never
> settled, because it waited on a page world that needs the `scripting` permission the
> extension did not declare until 1.7.3 (and declares now only for its own content script), and it never rejected either, so the failure was silent apart from one console
> error per Gmail load. Both features were already covered by code we own. It has been
> removed: the content script is now 72.2 KB and every behaviour is unchanged. See ADR-021,
> section 7, and the execution record in
> [.planning/V1.5-HARDENING-PLAN.md](.planning/V1.5-HARDENING-PLAN.md).

> **Refresh note (2026-09-24, v1.7.4):** the tab bar marked two tabs current at once when
> a sublabel was open, because Gmail writes a nested label as one path and the match was a
> substring test. The rule is now the most specific tab wins: a label tab matches what is
> nested under it, so an open thread keeps its tab lit, but only the longest matching path
> stays active. See ADR-026.

> **Refresh note (2026-09-24, v1.7.3):** a Gmail tab that was already open when the
> extension is installed or updated no longer has to be reloaded by hand. The worker starts
> the content script in it with `chrome.scripting.executeScript`, which is the one new
> permission in this release, and a new module, `src/modules/handover.ts`, hands the page
> over between the orphaned copy and the new one. Installing no longer reloads the user's
> Gmail either; the reload survives only as the fallback for a tab that cannot be injected
> into. Two things were measured rather than assumed: a usable Gmail tab reports
> `status: "loading"` forever, and `onInstalled` fires with `reason: "update"` for the
> chrome://extensions Reload button as well as for a shipped update. See ADR-025.

> **Refresh note (2026-09-23, v1.7.2):** the label-menu item now lights up under the
> pointer and under the keyboard the way Gmail's own items do. It did not in 1.7.1, and the
> reason is a class of defect worth recording: Gmail highlights from its own `jsaction`
> handler, not from a `:hover` rule, and the clone strips that wiring on purpose, so the
> item worked perfectly and looked dead. No unit test could have seen it, because jsdom
> computes no styles, and the canary asserted structure rather than appearance. The class is
> learned from Gmail at runtime rather than written into the source, which keeps ADR-022
> intact, with a translucent wash as the fallback (ADR-024). The canary gained a sixth
> check, `HOVER`. Found by the first person to use it, which is its own lesson.

> **Refresh note (2026-09-23, v1.7.1):** `@inboxsdk/core` is gone (ADR-021), so the content
> script is 76.9 KB as of 1.7.3 and contains no third-party code. Two modules are new:
> `src/modules/labelMenu.ts`, which adds "Show as Tabs" to Gmail's own label menu while
> hardcoding none of Gmail's class names (ADR-022), and `src/modules/health.ts`, which
> records locally whether that works and is never transmitted (ADR-023). A drift canary in
> `scripts/canary/` opens a real Gmail label menu daily and checks the structure the feature
> depends on. The suite is 39 files, 844 tests.

> **Refresh note (2026-09-21, v1.4.0):** since v1.2.1 the tree gained `src/utils/colors.ts`,
> `src/modules/colorPicker.ts`, `src/modules/ruleTemplates.ts` and `src/modules/feedback.ts`,
> plus `worker/` (the feedback relay, the only server-side component) and `scripts/`
> (a manual contrast audit). ADR-008 is amended by ADR-012: the extension makes no
> background requests, with one user-initiated exception. The master audit on this date
> fixed: an Apps Script comment breakout via an imported tab title, an unbounded Atom-feed
> fetch that could freeze a label's unread count for the life of the page, a registration
> race on first Gmail load, a theme-detection gap on very slow paints, 33 WCAG AA text
> failures on the options page, and five dead CSS rules.

## 1. High Level Overview

**Gmail Labels as Tabs** is a Chrome Extension that injects a configurable tab bar directly into Gmail's web interface. Each tab maps to a Gmail label or a built-in view (Inbox, Sent, Drafts, etc.), giving users one-click navigation between their most-used labels. The extension also supports **automation rules** that generate Google Apps Script for email cleanup (trash, archive, mark-read, move-to-label) and **real-time unread count badges** via XHR interception of Gmail's internal API.

**Primary use case:** Power Gmail users who rely heavily on labels and want browser-tab-style navigation without leaving Gmail.

**Domain:** Email productivity tooling, Chrome Extension ecosystem, Gmail DOM integration.

## 2. Directory Structure

```
gmail-labels-as-tabs/
├── .github/workflows/       # One pipeline, manual dispatch only
│   └── ci.yml               # Test, build, verify, package, check the published privacy policy
├── _locales/en/             # Chrome i18n (extension description string)
├── dist/                    # Production build output (gitignored)
├── src/                     # All extension source code
│   ├── background.ts        # Service worker entry point
│   ├── content.ts           # Main content script coordinator
│   ├── xhrInterceptor.ts    # Page-world XHR interceptor for unread counts
│   ├── options.ts           # Options page entry point (standalone HTML page)
│   ├── options.html          # Options page markup
│   ├── options.css           # Options page styles
│   ├── welcome.ts           # Onboarding page logic
│   ├── welcome.html          # Onboarding page markup
│   ├── welcome.css           # Onboarding page styles
│   ├── modules/             # Feature modules (content script domain)
│   │   ├── state.ts         # Shared mutable state singleton + constants
│   │   ├── theme.ts         # Theme detection + CSS class switching
│   │   ├── tabs.ts          # Tab bar rendering, navigation, dropdowns
│   │   ├── unread.ts        # Unread count (Atom feed + DOM scraping + XHR)
│   │   ├── dragdrop.ts      # Drag-and-drop (tab bar + modal list reordering)
│   │   ├── rules.ts         # Google Apps Script code generator
│   │   └── modals/          # One file per dialog + index barrel
│   │       ├── index.ts     # Barrel export + render callback wiring
│   │       ├── pinModal.ts  # Add/pin new tab
│   │       ├── editModal.ts # Edit tab title/value
│   │       ├── deleteModal.ts   # Delete confirmation
│   │       ├── importModal.ts   # Import + exportSettings
│   │       ├── settingsModal.ts # Settings overlay
│   │       └── uninstallModal.ts # Uninstall flow
│   ├── utils/
│   │   ├── storage.ts       # chrome.storage.sync (per-account) + storage.local (theme)
│   │   ├── importExport.ts  # Export payload, validation, download trigger
│   │   ├── selectors.ts     # Gmail DOM selector constants
│   │   └── tabListRenderer.ts   # Shared tab-list rendering + escapeHtml
│   ├── ui/
│   │   └── toolbar.css      # Tab bar + modal styles injected into Gmail
├── test/                    # Unit tests (20 files, mirrors src/)
│   ├── content.test.ts, tabs.test.ts, unread.test.ts, dragdrop.test.ts, theme.test.ts,
│   ├── storage.test.ts, importExport.test.ts, tabListRenderer.test.ts, state.test.ts,
│   ├── rules.test.ts, options.test.ts, settingsModal.test.ts, welcome.test.ts,
│   ├── background.test.ts, xhrInterceptor.test.ts
│   └── modals/              # pin, edit, delete, import, uninstall modal tests
├── build.js                 # esbuild configuration (5 entry points)
├── manifest.json            # Chrome Extension Manifest V3
├── package.json             # NPM scripts + dev dependencies
├── tsconfig.json            # TypeScript compiler configuration
├── jest.config.js           # Jest test runner configuration
└── generate_icons.py        # (removed in 1.8.1: it overwrote the real icons)
```

### Folder Responsibilities

| Folder | Responsibility |
|---|---|
| `src/modules/` | Feature-sliced modules for the content script. Each handles one concern (tabs, modals, theme, etc.). |
| `src/utils/` | Shared infrastructure. Currently only `storage.ts` for chrome.storage.sync management. |
| `src/ui/` | CSS files injected into Gmail. `toolbar.css` styles the tab bar and all modal overlays. |
| `test/` | Unit tests using Jest + ts-jest + jsdom. Tests storage CRUD and script generation. |
| _(removed in 1.5.0)_ | The landing page lived here as `website/` and also deployed to Pages, duplicating the separate site. Deleted; the site is [PalWorks/Gmail-Labels-As-Tabs](https://github.com/PalWorks/Gmail-Labels-As-Tabs). |
| `.github/workflows/` | One pipeline, `ci.yml`, manual dispatch only: test, build, verify, package, and fetch the published privacy policy to check it still describes this code. |

## 3. Entry Points and Execution Flow

The extension has **five esbuild entry points** defined in `build.js`:

| Entry Point | Role | Runs In |
|---|---|---|
| `src/content.ts` | Main coordinator; injects tab bar into Gmail | Content script (isolated world) |
| `src/background.ts` | Service worker; handles downloads, uninstall, install hooks | Background (service worker) |
| `src/xhrInterceptor.ts` | Intercepts Gmail XHR for unread counts | Page world (MAIN world) |
| `src/options.ts` | Options page UI | Standalone HTML page |
| `src/welcome.ts` | Onboarding page | Standalone HTML page |

### Content Script Execution Flow (Primary)

```
Browser loads mail.google.com
        │
        ▼
manifest.json injects content.ts + toolbar.css at document_end
        │
        ▼
content.ts::init()
   ├─── injectPageWorld()            ← Injects xhrInterceptor.js into MAIN world
   ├─── initializeFromDOM()          ← Extracts user email from DOM (polling fallback)
   ├─── attemptInjection()          ← Finds Gmail toolbar, inserts tab bar after it
   ├─── startObserver()             ← MutationObserver to re-inject if Gmail re-renders
   ├─── addEventListener(popstate)  ← Track URL changes for active tab highlighting
   ├─── storage.onChanged           ← Reactive settings reload on any storage change
   ├─── runtime.onMessage           ← Handle TOGGLE_SETTINGS from background click
   └─── gmailTabs:unreadUpdate      ← Custom events from xhrInterceptor
```

### Module Wiring Pattern

Circular dependency between `tabs.ts` and `modals.ts` is resolved via **callback injection**:

```
content.ts
    │
    ├──► setRenderCallback(renderTabs)      → modals.ts gets renderTabs
    ├──► setModalCallbacks({...})           → tabs.ts gets modal openers
    └──► document.addEventListener(rerender) → dragdrop triggers re-render
```

### Background Service Worker Flow

```
background.ts
    ├─── onMessage: DOWNLOAD_FILE             ← Exports settings as JSON file
    ├─── onMessage: UNINSTALL_SELF            ← Triggers chrome.management.uninstallSelf
    ├─── action.onClicked                     ← Extension icon click → TOGGLE_SETTINGS
    └─── onInstalled (install)                ← Opens welcome page + reloads Gmail tabs
```

### XHR Interceptor Flow (Page World)

```
xhrInterceptor.ts (injected into Gmail's MAIN world)
    ├─── Monkey-patches XMLHttpRequest.open/send
    ├─── Filters for /sync/ and /mail/u/X/ URLs
    ├─── Parses response (strips anti-hijacking prefix)
    ├─── Recursively finds [labelId, unreadCount] tuples
    └─── Dispatches CustomEvent('gmailTabs:unreadUpdate') → content script
```

## 4. Architectural Patterns

### 4.1 Module-Based Content Script Architecture

The content script uses a **feature-sliced module pattern** rather than classes. Each module in `src/modules/` owns one vertical concern:

- **state.ts:** Global mutable singleton (`AppState`) imported by all modules. Acts as a simple shared state store (no event bus, no immutability).
- **theme.ts:** Pure functions for Gmail dark mode detection and CSS class toggling.
- **tabs.ts:** Imperative DOM construction for the tab bar. Re-renders by clearing `innerHTML` and rebuilding.
- **unread.ts:** Three-strategy unread count resolution (Atom feed > DOM scraping > XHR updates).
- **modules/modals/:** Six modal types, one file per dialog plus an `index.ts` barrel, all constructed via imperative DOM APIs.
- **dragdrop.ts:** HTML5 Drag and Drop API handlers for both the tab bar and the settings modal list.
- **rules.ts:** Pure function that generates Google Apps Script source code from user rules. No side effects.

### 4.2 Dual-World Architecture

The extension operates across two JavaScript execution environments:

- **Isolated World (Content Script):** `content.ts` and all modules. Has access to `chrome.*` APIs but cannot access Gmail's JavaScript globals.
- **MAIN World (Page Script):** `xhrInterceptor.ts`. Can intercept Gmail's XHR calls but has no `chrome.*` access. Communication flows one-way via `CustomEvent` dispatched on `document`.

### 4.3 Multi-Account Storage

Settings are keyed by Gmail email address (`account_{email}`), enabling per-account tab configurations. Legacy global storage is migrated on first detection of a new account.

### 4.4 Reactive Settings

Storage changes trigger a listener in `content.ts` that reloads settings and re-renders the tab bar. This enables the Options page (a separate context) to update the Gmail UI in real time.

## 5. Core Modules and Relationships

```
                    ┌──────────────────────┐
                    │     content.ts       │
                    │   (Coordinator)      │
                    └─────────┬────────────┘
          ┌───────────┬───────┼──────────┬─────────────┐
          ▼           ▼       ▼          ▼             ▼
    ┌──────────┐ ┌────────┐ ┌────────┐ ┌───────────┐ ┌──────────┐
    │ tabs.ts  │ │modals │ │theme  │ │ unread.ts │ │dragdrop │
    │          │ │.ts     │ │.ts     │ │           │ │.ts       │
    └────┬─────┘ └───┬────┘ └────────┘ └──────┬────┘ └────┬─────┘
         │           │                         │           │
         └───────────┴─────────┬───────────────┘           │
                               ▼                           │
                        ┌─────────────┐                    │
                        │  state.ts   │◄───────────────────┘
                        │ (Singleton) │
                        └──────┬──────┘
                               ▼
                        ┌─────────────┐
                        │ storage.ts  │
                        │ (Persistence│
                        │  Layer)     │
                        └─────────────┘
```

### Module Size and Complexity

| Module | Lines | Complexity Notes |
|---|---|---|
| `modules/modals/*` | ~900 total | Split across 7 files (one per dialog + `index.ts`). Settings modal (~350 lines) is the largest. |
| `content.ts` | 333 | Coordinator with initialization, observer, and event wiring. |
| `storage.ts` | 331 | Multi-account CRUD with legacy migration. Well-structured. |
| `unread.ts` | 323 | Three unread strategies with label normalization and fuzzy matching. |
| `tabs.ts` | 312 | Tab rendering with drag events, dropdowns, and active tab detection. |
| `dragdrop.ts` | 360 | Dual drag-and-drop systems (tab bar + modal list). |
| `options.ts` | 657 | Full options page with routing, theme controls, drag-and-drop, and script generation. |
| `rules.ts` | 233 | Pure code generation. Cleanest module. |
| `xhrInterceptor.ts` | 177 | XHR monkey-patching with heuristic label detection. |
| `theme.ts` | 104 | Multi-strategy dark mode detection. |
| `state.ts` | 32 | Minimal shared state definition. |
| `welcome.ts` | 72 | Onboarding page logic. |

## 6. Configuration Management

### Chrome Storage (`chrome.storage.sync`)

All user settings are persisted via `chrome.storage.sync` with a multi-account key scheme:

```typescript
// Per-account settings — chrome.storage.sync
`account_{email}` → {
    tabs: Tab[],           // Array of {id, title, type, value}
    rules: Rule[],         // Array of {tabId, action, daysOld, enabled, targetLabel?}
    theme: 'system'|'light'|'dark', // retained for migration; live theme is global (below)
    showUnreadCount: boolean
}

// Browser-wide theme — chrome.storage.local (shared by all accounts, not device-synced)
`globalTheme` → 'system' | 'light' | 'dark'
```

**Defaults:** Two tabs (Inbox, Sent), system theme, unread counts enabled, no rules.

**Migration:** `migrateLegacySettingsIfNeeded()` converts pre-multi-account global keys (`tabs`, `labels`) into the account-scoped format. `migrateThemeToGlobalIfNeeded()` seeds the browser-wide `globalTheme` once from the legacy sync `theme` key (set by older welcome pages) or, failing that, from the account's per-account theme.

### Manifest Permissions

| Permission | Used For |
|---|---|
| `storage` | Persisting user settings across sessions |
| `downloads` | Exporting settings as JSON file |
| `management` | Self-uninstall capability |
| `scripting` | Starting the content script in a Gmail tab that was already open (ADR-025) |
| `host_permissions: mail.google.com` | Content script injection + Atom feed access |

### Build Configuration

- **esbuild** (`build.js`): Bundles 5 TypeScript entry points into `dist/js/`. Production builds are minified with `console.*` calls dropped.
- **TypeScript** (`tsconfig.json`): ES2022 target, strict mode, Node module resolution.
- **Copy assets** (`package.json`): CSS, HTML, icons, locales, and manifest are copied to `dist/` after bundling.

### Constants and IDs

| Constant | Location | Purpose |
|---|---|---|
| `TABS_BAR_ID` | `state.ts` | DOM ID for the injected tab bar |
| `MODAL_ID` | `state.ts` | DOM ID for modal overlays |
| `TOOLBAR_SELECTORS` | `state.ts` | CSS selectors for Gmail's toolbar (injection target) |
| `FEEDBACK_URL` | `background.ts` | Tally.so form URL for uninstall feedback |

## 7. Dependency Structure

### Internal Module Dependency Graph

```
content.ts ──► state, theme, unread, tabs, modals, storage
tabs.ts ──► storage, state, unread, dragdrop
modals.ts ──► storage, state, theme, dragdrop
unread.ts ──► storage, state
dragdrop.ts ──► storage, state
rules.ts ──► storage (types only)
options.ts ──► storage, rules
theme.ts ──► (no internal deps)
state.ts ──► storage (types only)
```

### External Dependencies (devDependencies only)

| Library | Version | Purpose |
|---|---|---|
| `esbuild` | ^0.27.0 | Fast TypeScript bundler. Replaces webpack/rollup. |
| `typescript` | ^5.3.3 | TypeScript compiler. |
| `jest` | ^29.7.0 | Test runner. |
| `ts-jest` | ^29.1.2 | TypeScript transformer for Jest. |
| `jest-environment-jsdom` | ^30.2.0 | Browser-like DOM environment for tests. |
| `jsdom` | ^27.2.0 | JSDOM for DOM simulation in tests. |
| `@types/chrome` | ^0.0.260 | Type definitions for Chrome Extension APIs. |
| `eslint` | ^8.57.0 | Linting (configured but no `.eslintrc` found). |
| `prettier` | ^3.2.5 | Code formatting (configured but no `.prettierrc` found). |

**Key architectural note:** All dependencies are `devDependencies`, and since the removal of
`@inboxsdk/core` after v1.6.2 the production bundle contains only the extension's own code.
There are zero runtime NPM dependencies and no third-party code in `dist/js/`.

### InboxSDK Usage (removed after v1.6.2)

The library is gone. This section is kept because the reasoning is the reason, and because
the same failure mode can return with any library that needs a page world.

InboxSDK was *intended* for two purposes, and achieved neither:

1. **Email detection:** `sdk.User.getEmailAddress()` as a fallback when DOM extraction fails.
2. **Route tracking:** `sdk.Router.handleAllRoutes()` to detect Gmail navigation changes.

**Neither has ever run in a shipped build.** `InboxSDK.load()` returns `driver.onready`,
which chains off `injectScript()`, which resolves only once `pageWorld.js` sets
`data-inboxsdk-user-email-address` on `<head>`. Injecting `pageWorld.js` requires the
`scripting` permission, which the extension did not declare while the SDK was in the build,
so the SDK's own background handler answered `false`, nothing was injected, and the promise
never settled. (1.7.3 declares `scripting`, for this extension's own content script. The
SDK was removed after v1.6.2 and is not coming back.) It does not
reject either, so the `catch` in `loadInboxSDK()` has never fired: the only symptom is one
console error per Gmail load.

Verified live on 2026-09-21 in a signed-in Gmail tab: `data-inboxsdk-script-injected` is
`"true"`, `data-inboxsdk-user-email-address` is `null`, `window.__InboxSDKImpLoader` is
`undefined`, and the console carries "Couldn't inject pageWorld.js".

The extension worked regardless, because `initializeFromDOM()` and the DOM poller detect the
account and the body `MutationObserver` plus `popstate` track routes. The cost was ~1.03 MB
of the 1.09 MB content script. `test/content.test.ts` mocked `load()` to resolve, so the
green tests around the fallback described our glue, not production behaviour; that test now
exercises the poller instead, which is what actually recovers a late address.

**Removed after v1.6.2** (ADR-021): the import, the `APP_ID` constant, `loadInboxSDK()`, the
service worker's background import, the `pageWorld.js` copy step and its
`web_accessible_resources` entry, and the dev dependency. The content script went from
1,103,251 bytes to 72,159, a 93.5% reduction, with every test green.

## 8. Testing Strategy

### Framework: Jest + ts-jest + jsdom

```
jest.config.js
├── preset: ts-jest          # Compile TS on the fly
├── testEnvironment: jsdom   # Browser-like DOM
└── moduleNameMapper: @/ → src/  # Path aliases
```

### Test Coverage

| Test File | Lines | What It Tests |
|---|---|---|
| `test/storage.test.ts` | 413 | Multi-account CRUD (addTab, removeTab, updateTab, updateTabOrder), getAllAccounts, legacy migration, import schema validation, Rule CRUD (add, update, remove, duplicate prevention) |
| `test/rules.test.ts` | 218 | Apps Script generation for all 4 action types, Sheet logging, edge cases (no matching tab, disabled rules), special character escaping, script structural validity |
| `test/xhrInterceptor.test.ts` | 169 | XHR interception, Gmail JSON parsing, label validation, custom event dispatch |

### Testing Approach

- **chrome.storage.sync** is fully mocked with an in-memory `Record<string, any>` store.
- **crypto.randomUUID** is polyfilled for the test environment.
- Tests focus on **business logic** (storage operations, script generation) rather than DOM rendering.
- **No integration tests** for content script injection or Gmail DOM interaction.
- **No E2E tests** for the full extension lifecycle.

### CI Pipeline (`ci.yml`)

1. Checkout
2. Node.js 20 setup with npm cache
3. `npm ci` (clean install)
4. `npm test` (Jest)
5. `npm run build` (esbuild + asset copy)
6. Verify zero `console.log` in production bundle
7. Upload `dist/` as artifact (7-day retention)

## 9. Extension Points

### Adding a New Tab Type

Currently supports `'label'` and `'hash'` types. To add a new type (e.g., `'search'`):

1. Add the type to `Tab.type` union in `storage.ts`
2. Handle navigation in `tabs.ts::renderTabs()` click handler
3. Handle active tab detection in `tabs.ts::updateActiveTab()`
4. Handle unread count resolution in `unread.ts` (both `handleUnreadUpdates` and `updateUnreadCount`)
5. Update the Pin Modal in `modals.ts::showPinModal()` for detection UI

### Adding a New Rule Action

Currently supports `'trash' | 'archive' | 'markRead' | 'moveToLabel'`. To add a new action:

1. Add the action to `RuleAction` union in `storage.ts`
2. Add a case in `rules.ts::buildActionSwitch()`
3. Add UI handling in `options.ts::handleRuleChange()` and `renderRulesList()`
4. Add a test case in `test/rules.test.ts`

### Adding a New Modal Dialog

Follow the pattern in `modals.ts`:

1. Create a `showXxxModal()` function with DOM construction
2. Add keyboard dismiss handler (`onKeyDown` with Escape)
3. Add close cleanup function
4. Export from `modals.ts` and wire through `content.ts` if needed by `tabs.ts`

### Adding CSS Themes

The theme system uses CSS classes `force-dark` and `force-light` on `document.body`:

1. Define new theme values in `toolbar.css` under the appropriate class
2. Update `ThemeMode` type in `theme.ts`
3. Update theme button rendering in both `modals.ts` and `options.ts`

## 10. Technical Debt and Risk Areas

### High Priority

| Issue | Location | Impact |
|---|---|---|
| **~~modals.ts is a 919-line monolith~~ (RESOLVED v1.2.x)** | `src/modules/modals/*` | Split into one file per dialog plus an `index.ts` barrel; each modal is independently testable. |
| **Content script / tab rendering test coverage** | `test/content.test.ts`, `test/tabs.test.ts` | Content-script init, injection, and tab rendering now have unit tests; DOM-injection edge cases and observer behavior remain lighter than the pure-logic modules. |
| **XHR interceptor uses heuristics** | `src/xhrInterceptor.ts` | Gmail's internal protocol format is undocumented and changes without notice. The label-count detection relies on array pattern matching (`[string, number]`) with limited filtering. False positives are possible. |

### Medium Priority

| Issue | Location | Impact |
|---|---|---|
| **options.ts mirrors functionality from modals.ts** | `src/options.ts` (657 lines) | Tab list rendering, drag-and-drop, and import/export logic are duplicated between the options page and the Gmail overlay modals. Changes must be made in two places. |
| **Global mutable state** | `src/modules/state.ts` | The `AppState` singleton is mutated from multiple modules with no access control. Any module can set `currentSettings` to `null`, causing NPEs in other modules. |
| **~~No ESLint or Prettier config files~~ (RESOLVED)** | Root directory | `.eslintrc.json` and `.prettierrc` now exist; `npm run lint` runs clean with only warnings. |
| **Gmail DOM selectors are brittle** | `TOOLBAR_SELECTORS`, various querySelector calls | Gmail uses obfuscated class names (`.G-atb`, `.aeF`, `.nH`, `.bsU`, `.aj1`, `.wT`) that can change at any Gmail update. |

### Low Priority

| Issue | Location | Impact |
|---|---|---|
| **@ts-ignore comments** | `src/xhrInterceptor.ts` (lines 48, 51, 59, 77) | XHR prototype patching requires type overrides. Acceptable for this pattern but could be improved with a typed wrapper. |
| **Experimental code is archived in-repo** | (removed in v1.5.0) | 313 lines of commented-out Label Menu Integration lived in an experimental folder. Deleted; the history is in Git where it belongs. |
| **No source maps in production** | `build.js` (`sourcemap: false`) | Debugging production issues requires correlating minified code manually. |

## 11. 90-Second Mental Model

**What is it?** A Chrome extension that adds a tab bar to Gmail for one-click label navigation, with unread badges and email automation rules.

**How does it work?** Three scripts run simultaneously:

1. **Content script** (`content.ts`) coordinates everything. It finds Gmail's toolbar via CSS selectors, injects a tab bar element after it, and uses a MutationObserver to survive Gmail's SPA re-renders. User settings (tabs, theme, rules) are stored per-account in `chrome.storage.sync` and reloaded reactively on any change.

2. **Page world script** (`xhrInterceptor.ts`) monkey-patches `XMLHttpRequest` inside Gmail's own JavaScript context to intercept `/sync/` responses, parse label unread counts from Gmail's obfuscated JSON protocol, and dispatch them back to the content script via `CustomEvent`.

3. **Service worker** (`background.ts`) handles the extension icon click (toggles settings), opens the welcome page on install, and provides `chrome.downloads` API access for settings export.

**Where do I look?**

- **Tab bar UI:** `tabs.ts` (rendering) + `toolbar.css` (styling)
- **All popups/dialogs:** `modals.ts` (the big one)
- **Settings persistence:** `storage.ts` (the API layer)
- **Unread counts:** `unread.ts` (3 strategies) + `xhrInterceptor.ts` (XHR source)
- **Email rules automation:** `rules.ts` (script generator) + `options.ts` (UI)
- **Theme switching:** `theme.ts` (detection logic) + `toolbar.css` (CSS variables)

**How do I build and test?**

```bash
npm install          # Install dev dependencies
npm test             # Run Jest tests (storage + rules)
npm run build        # esbuild bundle + copy assets → dist/
npm run package      # build + zip → extension.zip
```

**Key architectural constraint:** The content script and page world script cannot share variables. They communicate one-way via `CustomEvent` on the `document` object. All `chrome.*` API access must happen in the content script or service worker, never in the page world script.
