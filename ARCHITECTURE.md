# Gmail Labels & Queries as Tabs: Complete Repository Analysis

Last updated: 2026-12-17T03:57:10+00:00 (v1.12.3; 1.12.4 in progress)

## 1. High-Level Overview

**Domain:** Browser Productivity Extension (Chrome Web Store)
**Purpose:** Injects a user-configurable tab bar directly into the Gmail web interface, allowing users to create one-click shortcuts to Gmail labels, search queries, and custom hash views.

**Primary Use Case:** Power Gmail users who rely on labels and saved searches can navigate between views without digging through the sidebar. Tabs are persistent, reorderable via drag-and-drop, and synced across devices via `chrome.storage.sync`.

**Key Differentiators:**
- No background network requests (privacy-first); the only outbound calls are the feedback
  message a user chooses to send and, if the user turns them on, website icons for sender
  icons (ADR-027). Chrome also opens a one-question page on our website after an uninstall
  (ADR-031), which is a navigation, not a request from the extension
- Multi-account support (per-email settings)
- Unread counts that match Gmail's: each badge copies the count on Gmail's own sidebar row
  (ADR-030)
- Full theme support (System / Light / Dark)
- Export/Import for configuration portability

---

## 2. Directory Structure

```
Gmail-Labels-As-Tabs/
├── manifest.json              # Chrome Extension MV3 manifest (entry point for Chrome)
├── package.json               # Node dependencies & scripts
├── tsconfig.json              # TypeScript compiler config (ES2022, strict)
├── build.js                   # esbuild bundler config (7 entry points)
├── jest.config.js             # Test config (ts-jest, jsdom) + coverage thresholds
│
├── src/                       # ★ ALL EXTENSION SOURCE CODE
│   ├── content.ts             # Orchestrator: injection lifecycle, listeners, wiring, stand-down
│   ├── background.ts          # Service worker: the settings write queue, downloads, install/update/enable adoption, tour
│   ├── xhrInterceptor.ts      # MAIN world script (XHR monkey-patch for unread counts)
│   ├── options.ts/.html/.css  # Options page: settings, rules, privacy, feedback
│   ├── welcome.ts/.html/.css  # Onboarding page
│   ├── popup.ts/.html/.css    # The toolbar icon's menu
│   ├── themeBoot.ts           # ★ Stamps the theme before a page paints anything
│   ├── modules/               # ★ Feature modules, one concern each
│   │   ├── tabs.ts            # Tab bar rendering, dropdowns, keyboard and aria; the two layouts (ADR-055)
│   │   ├── tabStrip.ts        # The one-line layout's row: arrows, fades, dots, reveal, drags (ADR-055)
│   │   ├── unread.ts          # Unread counts: Gmail's sidebar, then the Atom feed
│   │   ├── ratingNudge.ts     # The rating ask at the end of the tab bar (ADR-032), and once at the third success (ADR-042)
│   │   ├── senderIcons.ts     # ★ Sender chips in the inbox list: ARIA first, fallback behind every step
│   │   ├── dragdrop.ts        # Drag-and-drop reordering, bar and modal
│   │   ├── tabManager.ts      # Shared add-tab parsing + managed list behavior
│   │   ├── rules.ts           # Apps Script generation from rules; the script schedules itself (ADR-041)
│   │   ├── ruleTemplates.ts   # One-click rule presets, behind a feature flag
│   │   ├── colorPicker.ts     # Shared accessible color swatch control
│   │   ├── feedback.ts        # In-product feedback: validation, diagnostics, submit
│   │   ├── theme.ts           # Theme resolution from Gmail's own rendered theme
│   │   ├── themeMirror.ts    # ★ The last painted theme, readable without yielding
│   │   ├── state.ts           # Encapsulated module state behind accessors
│   │   ├── extensionContext.ts # ★ Is this content script still attached to the extension?
│   │   ├── messages.ts        # Message names, in a leaf so they drag no code
│   │   ├── labelMenu.ts       # "Show as Tabs" in Gmail's own label menu
│   │   ├── dropToTab.ts       # Conversations dropped on a tab: label, Inbox, Starred or refused (ADR-037, ADR-048)
│   │   ├── dropToast.ts       # What a drop says: green done, grey or red why not; red offers Copy diagnostics (ADR-043, ADR-057)
│   │   ├── dropTip.ts         # The first drop's longer notice, once per device (ADR-051)
│   │   ├── notice.ts          # The one notice every surface uses; no browser pop-ups (ADR-049); Settings says each save (ADR-056)
│   │   ├── healthNotice.ts    # A definite break told once in Gmail, with Copy diagnostics (ADR-049)
│   │   ├── missingLabels.ts   # Label tabs a drop found missing, marked until reload (ADR-049)
│   │   ├── senderIconsChip.ts # "Sender icons are on" on the bar, first two visits (ADR-045)
│   │   ├── tabSet.ts          # A tab set an AI assistant writes, read strictly; only adds (ADR-050)
│   │   ├── tabSetForm.ts      # Paste a tab set: preview and Add, in Settings and over Gmail (ADR-050)
│   │   ├── shortcuts.ts       # Alt+Shift+1 to 9 open the first nine tabs (1.12.0)
│   │   ├── starterTabs.ts     # Starter tabs: packs, tidy-up tabs, what a choice adds (1.12.0)
│   │   ├── starterPicker.ts   # The starter tabs chooser, shared by Gmail and the options page (1.12.0)
│   │   ├── health.ts          # Per-component integration health, for the options page
│   │   ├── handover.ts        # A second copy of the content script arriving, the first standing down
│   │   ├── onboarding/        # ★ The tour: one wizard, two hosts
│   │   │   ├── wizardContent.ts   # Copy as data, so none of it can reach innerHTML
│   │   │   ├── wizardView.ts      # Narration + a working miniature of the bar
│   │   │   └── onboardingModal.ts # …as a modal over Gmail
│   │   └── modals/            # One file per dialog (edit, delete, pin, import, starter tabs, …)
│   │       ├── contextNotice.ts # The orphaned notice, and the notice for a failed save
│   │       └── dialogA11y.ts  # Dialog role, focus trap, focus return, key isolation
│   ├── utils/
│   │   ├── storage.ts         # ★ chrome.storage wrapper (multi-account) + migrations
│   │   ├── importExport.ts    # Export / import serialization and validation
│   │   ├── tabListRenderer.ts # Shared tab-row rendering for bar and options
│   │   ├── colors.ts          # Tab color palette tokens and validation
│   │   ├── tabBarLayout.ts    # The two bar layouts, read safely (ADR-055)
│   │   ├── domain.ts          # Sender address to organisation domain
│   │   ├── gmailHash.ts       # Decodes a Gmail address fragment; never throws
│   │   ├── gmailMenus.ts      # Which [role="menu"] elements are Gmail's open menus
│   │   ├── uninstallUrl.ts    # The uninstall page address, the reply address after #
│   │   └── selectors.ts       # Gmail DOM selectors, in one place
│   ├── ui/
│   │   ├── toolbar.css        # ★ In-Gmail design system (CSS custom properties)
│   │   └── onboarding.css     # The tour, over Gmail and on the welcome page
│   ├── icons/                 # Extension icons (16/32/48/128 png)
│
├── test/                      # 52 suites: one per module, four repo-wide guards, four for the canary tooling
│   └── helpers/contrast.ts    # WCAG math + CSS token reader for the palette test
│
├── worker/                    # Cloudflare Worker: feedback relay (Google Chat, email fallback, D1 for a year; holds the keys)
├── scripts/                   # Tooling: rendered-pixel contrast audit, and the daily drift canary
│                              #   (Google Chat alerts, selector refresh pull requests; ADR-028),
│                              #   store asset and video generators (build.mjs --compose-only
│                              #   redraws from raw/ captures), the YouTube Studio and API uploaders,
│                              #   and cws-upload.mjs (a draft upload to the Chrome Web Store)
├── store-assets/              # Store tiles, screenshots and the product video; never shipped
├── _locales/                  # i18n (internationalization) strings
├── dist/                      # Build output (loaded into Chrome)
└── .github/workflows/         # CI only, manual dispatch (the website is another repo)
```

### Responsibility Summary

**Table A1: Responsibility Summary**

| Folder/File | Responsibility |
|---|---|
| `src/content.ts` | Orchestrator: bootstraps the content script, owns the injection lifecycle and storage listeners, delegates everything else to modules |
| `src/modules/` | Feature modules, one concern per file. Nothing here reaches into another module's state; shared state goes through `state.ts` |
| `src/utils/` | Utilities that depend on no feature module (storage imports only `modules/extensionContext`): storage, import/export, rendering, colors, selectors |
| `src/background.ts` | Service worker: file downloads, install and update hooks (including starting the content script in Gmail tabs that were already open), uninstall URL, and picking which surface the onboarding tour opens on |
| `src/xhrInterceptor.ts` | MAIN world injection: intercepts Gmail's XHR responses to extract real-time unread label counts |
| `src/ui/toolbar.css` | Visual layer for the in-Gmail surface: design system with light/dark theming via custom properties |
| `src/themeBoot.ts` | Loaded synchronously as the first thing inside `<body>` on every extension page, so the page opens in the right colour instead of correcting itself in front of the user. See ADR-020 |
| `worker/` | The one server-side piece: relays user-submitted feedback to Google Chat, with email as the fallback, and keeps it 365 days in D1 (ADR-040), so no API key ships in the extension |
| _(none)_ | The marketing site is a separate repository: [PalWorks/Gmail-Labels-As-Tabs](https://github.com/PalWorks/Gmail-Labels-As-Tabs) |

---

## 3. Entry Points & Execution Flow

### Architecture Diagram

```
┌──────────────────────────────────────────────────────────┐
│                     CHROME BROWSER                        │
│                                                          │
│  ┌─────────────────┐     ┌────────────────────────────┐  │
│  │  Service Worker  │     │      Gmail Page (DOM)       │  │
│  │  background.ts   │     │                            │  │
│  │                 │     │  ┌─────────────────────┐   │  │
│  │  • onInstall    │────▶│  │  ISOLATED WORLD      │   │  │
│  │  • MUTATE queue │     │  │  content.ts           │   │  │
│  │  • DOWNLOAD_FILE│◀───│  │                       │   │  │
│  │  • UNINSTALL    │     │  │  • init()             │   │  │
│  └─────────────────┘     │  │  • renderTabs()       │   │  │
│                          │  │  • Settings Modals    │   │  │
│                          │  │  • Drag & Drop        │   │  │
│  ┌─────────────────┐     │  │  • Active Tab         │   │  │
│  │ chrome.storage   │◀──▶│  └──────────┬────────────┘   │  │
│  │ .sync            │     │             │                │  │
│  └─────────────────┘     │  ┌──────────▼────────────┐   │  │
│                          │  │  MAIN WORLD            │   │  │
│                          │  │  xhrInterceptor.ts     │   │  │
│                          │  │                        │   │  │
│                          │  │  • Monkey-patches XHR  │   │  │
│                          │  │  • Parses Gmail JSON   │   │  │
│                          │  │  • CustomEvent dispatch │   │  │
│                          │  └────────────────────────┘   │  │
│                          └────────────────────────────────┘  │
└──────────────────────────────────────────────────────────┘
```

### Step-by-Step Execution Flow

1. **Chrome loads the extension** → reads `manifest.json`
2. **Service worker** (`background.ts`) boots:
   - Sets `onInstalled`: on an install with no Gmail tab open it opens `welcome.html`;
     otherwise, and on every update, it pings each open Gmail tab and injects the content
     script where nothing answers (a reload only if injection fails). A worker started by
     no install, update or browser start is an enable, and does the same once a session
   - Sets the uninstall URL, the website's `/uninstalled/` page (ADR-031)
   - The toolbar icon opens `popup.html`, whose Configure button sends `TOGGLE_SETTINGS`
     to the active Gmail tab
3. **User opens Gmail** → Chrome injects `content.ts` (ISOLATED world) + `toolbar.css`
4. **`content.ts` → `init()`**:
   - **Immediately** injects `xhrInterceptor.js` into MAIN world (for XHR access)
   - **Starts DOM-based email extraction** (polls `document.title`, `aria-label`)
   - **On the first address found** → calls `finalizeInit(email)`:
     - Migrates legacy settings if needed
     - Loads settings from `chrome.storage.sync`
     - **Applies the theme, then** calls `renderTabs()`. That order is the fix
       from 1.6.1: rendering first left the bar on toolbar.css's own media
       query for a frame, which on a dark desktop is a dark bar over a light
       Gmail
     - Note that `attemptInjection()` can have inserted the bar before any of
       this, so the bar carries no background until a theme class exists. See
       ADR-020
5. **Tab bar injection**: Finds the visible `.G-atb` toolbar, preferring the one inside `[role="main"]` → inserts tab bar `afterend`. With no toolbar on screen it waits; there is no other anchor (ADR-034)
6. **`MutationObserver`** watches for Gmail's DOM changes → re-injects if bar goes missing, and moves it back under the toolbar if it is anywhere else
7. **Unread counts** (ADR-030):
   - **Primary:** the count on the same view's row in Gmail's own sidebar, re-read by a
     `MutationObserver` whenever Gmail changes it
   - **Fallback:** for a user label with no sidebar row, the Atom feed
     (`/feed/atom/{Parent-Child-Name}`: `/` and spaces become `-`)
   - **XHR interceptor:** `gmailTabs:unreadUpdate` events, applied only to views the
     sidebar does not list
8. **User interactions**: Click→navigate (via `window.location.hash`), dropdown menus, modals (Pin/Edit/Delete/Settings), drag-and-drop reordering

---

## 4. Architectural Patterns

**Table A2: Architectural Patterns**

| Pattern | Where | Description |
|---|---|---|
| **Dual-World Injection** | `content.ts` + `xhrInterceptor.ts` | Content script runs in ISOLATED world (can't see Gmail's XHR). Solution: inject a script tag into MAIN world that monkey-patches `XMLHttpRequest` and communicates back via `CustomEvent` |
| **Event-Driven Communication** | Cross-world | MAIN→ISOLATED: `CustomEvent('gmailTabs:unreadUpdate')`. Content↔Background: `chrome.runtime.sendMessage` |
| **Optimistic UI** | Drag-and-drop | UI updates immediately on drop, storage write happens asynchronously |
| **Per-Account Namespacing** | `storage.ts` | Settings keyed by `account_{email}` in `chrome.storage.sync`, enabling multi-account support |
| **CSS Custom Properties** | `toolbar.css` | Full theming via CSS variables with `prefers-color-scheme` media query + force-override classes |
| **Strategy Pattern (implicit)** | Unread counts | Gmail's sidebar count, then the Atom feed for hidden labels; XHR only for views the sidebar lacks |

---

## 5. Core Modules & Relationships

### `content.ts`: The Orchestrator

Since v1.2.0 this is a thin coordinator, not a monolith. It owns only what must be
owned centrally:

**Table A3: content.ts: The Orchestrator**

| Responsibility | Key Functions |
|---|---|
| **Initialization** | `init()`, `initializeFromDOM()`, `finalizeInit()`, `installLabelMenuItem()` |
| **Injection lifecycle** | `attemptInjection()`, bounded retries, `MutationObserver` fallback |
| **Account registration** | `ensureAccountRegistered()` so the options page sees the account |
| **Cross-surface listeners** | `chrome.storage.onChanged` (account-scoped), `popstate`, theme watcher |

Everything else lives in `src/modules/`: rendering in `tabs.ts`, counts in `unread.ts`,
reordering in `dragdrop.ts`, dialogs in `modals/`, theme resolution in `theme.ts`.

The bar has one DOM shape in both layouts and in "Move tab" mode (ADR-055): the tabs in `.glt-tab-strip`, then,
in the one-line layout only, the arrows, then + and the gear, then `.glt-bar-extras` for the
sender icons chip or the rating ask. `tabs.ts` draws it; in the one-line layout `tabStrip.ts`
manages the row until the next redraw disposes it:

```
renderTabs ──► dispose old row ──► draw strip, arrows, + , gear, extras
     │                                         │
     └─► updateActiveTab (marks the open tab) ─┴─► mountTabStrip (one-line only)
                                                     │  scroll / resize / count text
                                                     ▼
Gmail redraw ─► updateActiveTab ─► revealActiveTab   update(): arrows, fades, dots
Gmail drag   ─► dropToTab.onMouseMove ─► scrollStripDuringDrag (rest on an arrow)
               dropToTab.tabAt ─► pointInStripView (no drop on a hidden tab)
```

One lifecycle fact shapes every surface below it: Chrome does **not** reload a page when
it updates the extension running in it. The content script keeps running, its DOM stays
on screen and its buttons stay clickable, while every `chrome.*` call fails. Nothing can
repair that from inside, so the rule is to notice and say so:
[extensionContext.ts](src/modules/extensionContext.ts) detects it and
[modals/contextNotice.ts](src/modules/modals/contextNotice.ts) is the single message
every modal shows when it happens. See ADR-017.

### `storage.ts`: Data Layer and the only write path

Reads are ordinary:

- `getSettings(accountId)`: per-account settings with defaults, arrays and colours
  normalised on the way out, because storage is the trust boundary
- `getAllAccounts()`: enumerates stored account keys
- `migrateLegacySettingsIfNeeded`: one-time migration from the v0 global format

Writes are not. Since v1.5.0 a change is **described, not performed**:

```
caller → SettingsOp ─┬─ service worker → per-account promise chain → applyOp → set
                     └─ (worker unreachable) → local rev-checked retry → applyOp → set
```

`applyOp(current, op)` is pure, total and idempotent, and is the only code that decides
what a change means, so the two paths cannot disagree. `mutateSettings` picks the path.
`addTab`, `removeTab`, `updateTab`, `updateTabOrder`, `savePreferences`, `addRule`,
`upsertRule`, `updateRule` and `removeRule` are thin wrappers that build an op, and each
returns the settings as written, including the new `rev`, so a caller can recognise its own
change when `chrome.storage.onChanged` fires.

Why the service worker rather than a lock: it is a single JavaScript context, so a promise
chain per account serializes every writer in the profile by construction. Web Locks cannot
help, because a content script's lock scope is `mail.google.com` and an extension page's is
`chrome-extension://`. See ADR-013 and [DATA_MODEL.md](DATA_MODEL.md).

### `xhrInterceptor.ts`: passive listener (about 240 lines)

Runs in Gmail's **MAIN world** (same JS context as Gmail):

- Monkey-patches `XMLHttpRequest.prototype.open/send`
- Filters for `/sync/` and `/mail/u/` URLs
- Parses Gmail's anti-hijacking JSON format (`)]}'` prefix)
- Recursively searches response arrays for `[labelId, count]` tuples
- Dispatches results as `CustomEvent` back to the content script, which checks each count
  again on arrival, since any script on the page can dispatch that event
- Since 1.9.0 its counts reach a badge only for a view Gmail's sidebar does not list
  (ADR-030)

### `background.ts`: Service Worker

Handles privileged Chrome APIs, and is the serialization point for settings:

- `MUTATE_SETTINGS`: applies a `SettingsOp` on a per-account promise chain. This is the
  single writer for everything the user configures.
- `chrome.downloads.download()` for config export
- `chrome.management.uninstallSelf()` for clean uninstall
- `chrome.runtime.onInstalled` for onboarding, and for reaching the Gmail tabs Chrome does
  not reach itself: on an install or an update it pings every open Gmail tab and, where
  nothing answers, injects the content script and its stylesheets with
  `chrome.scripting`. A tab that cannot be injected into is reloaded instead, which is the
  fallback rather than the plan. See ADR-025
- `ADOPT_GMAIL_TABS`, from the welcome page, runs the same adoption on request

It sets an **uninstall URL**, pointing at the one-question page on the website
(`/uninstalled/`, since 1.9.0; a Tally form before), because uninstall is the one moment
the in-product feedback form cannot reach. The query carries the version; the account last
on screen, reported by the content script (`SET_UNINSTALL_ADDRESS`), follows `#` so the
page's reply field is filled in (ADR-039). Its host must appear in SECURITY.md, the in-extension privacy page and STORE_LISTING.md
or `test/repoConsistency.test.ts` fails the build. See ADR-014 and ADR-031.

The message listener returns `true` only for the messages it answers asynchronously:
`MUTATE_SETTINGS`, `OPEN_OPTIONS_PAGE`, `START_TOUR`, `ADOPT_GMAIL_TABS` and `DOWNLOAD_FILE`.
Returning `true` for anything else holds the sender's channel open forever, so a
promise-form `sendMessage` never settles, which is how a stale worker can hang a caller.

---

## 6. Configuration Management

**Table A4: Configuration Management**

| What | Where | Format |
|---|---|---|
| Per-account settings | `chrome.storage.sync` | Key: `account_{email}`, Value: `Settings` object |
| Default settings | [storage.ts](src/utils/storage.ts) | Hardcoded `DEFAULT_SETTINGS` constant |
| Theme | Browser-wide in `chrome.storage.local` under `globalTheme` (default `light`); `Settings.theme` kept only for migration seeding | `'system' \| 'light' \| 'dark'` |
| Uninstall feedback URL | [background.ts](src/background.ts) | `UNINSTALL_FEEDBACK_URL`, the website's `/uninstalled/` page |
| i18n | `_locales/en/` | Chrome i18n message format |

> **No `.env` or secrets** are used by the extension itself. All config is user-controlled via `chrome.storage.sync`.

---

## 7. Dependency Structure

### Internal Module Graph

```
content.ts ──imports──▶ storage.ts
content.ts ──imports──▶ modules/labelMenu.ts ──imports──▶ modules/health.ts
content.ts ──imports──▶ modules/dropToTab.ts ──imports──▶ modules/health.ts, modules/dropToast.ts, modules/dropTip.ts, modules/missingLabels.ts, utils/selectors.ts, utils/gmailHash.ts
content.ts ──imports──▶ modules/healthNotice.ts ──imports──▶ modules/health.ts, modules/notice.ts
modules/dropToast.ts, modals/contextNotice.ts, options.ts ──import──▶ modules/notice.ts
modules/dropToast.ts ──imports──▶ modules/healthNotice.ts (copyDiagnostics, 1.12.4)
content.ts ──imports──▶ modules/senderIcons.ts ──imports──▶ modules/health.ts, utils/domain.ts, utils/selectors.ts
xhrInterceptor.ts ──(standalone, no imports)──
welcome.ts ──(standalone, uses chrome.* APIs)──
```

### External Dependencies

**Table A5: External Dependencies**

| Package | Purpose | Why |
|---|---|---|
| `esbuild` | Build tool | Fast TypeScript bundling (7 entry points → `dist/js/`) |
| `typescript` | Language | Strict-mode TypeScript compilation |
| `jest` + `ts-jest` + `jest-environment-jsdom` | Testing | Unit tests with JSDOM for browser APIs |
| `eslint` + `prettier` | Code quality | Linting and formatting |
| `@types/chrome` | Type definitions | TypeScript types for Chrome Extension APIs |

> [!NOTE]
> The extension has **zero dependencies of any kind in the shipped bundle**. Every package
> above is a `devDependency`; `dist/js/*.js` is this repository's own code and nothing else.
> The last third-party library in the bundle, `@inboxsdk/core`, was removed after v1.6.2.
> See ADR-021.

---

## 8. Testing Strategy

### Current State

**Table AR1: Test layers**

| Layer | Where | What it covers |
|---|---|---|
| Unit suites | `test/*.test.ts`, one per module | 62 suites, 1774 tests: storage and migrations, the settings reducer and write path, tab rendering with keyboard and aria, unread counts copied from Gmail's sidebar with the feed fallback, Gmail hash decoding, the rating ask, XHR parsing, rules and Apps Script generation and escaping, options page, onboarding, modals, drag-and-drop, state accessors, import/export, tab manager, colors, rule templates, feedback, sender icons and their domain rules, and the drift canary's alerting, escalation and selector refresh |
| Concurrency | [test/settingsOps.test.ts](test/settingsOps.test.ts) | The reducer's purity and idempotency, serialization under ten interleaved writers, every service-worker fallback path, and the stale-reorder reproduction |
| Escaping | [test/rulesProperty.test.ts](test/rulesProperty.test.ts) | 1,000 generated hostile inputs through the Apps Script generator, each evaluated and checked for parse failure, lossy round trip, unquoted labels and canary globals |
| Markup sinks | [test/htmlSinks.test.ts](test/htmlSinks.test.ts) | Walks the AST and fails on any unescaped interpolation into `innerHTML` |
| Palette guard | [test/contrast.test.ts](test/contrast.test.ts) | Reads the CSS tokens and fails if any text color drops below WCAG AA, if a retired low-contrast value returns, if helper text fades with opacity, or if any colour literal appears in a `.ts` or `.html` file |
| Repo consistency | [test/repoConsistency.test.ts](test/repoConsistency.test.ts) | Documentation claims, path references, CONTEXT_MAP coverage, dead CSS, outbound host disclosure, one test count across documents, Gmail class names only in the selector registry, no `alert()` in `src/` |
| Every screen size | [scripts/responsive-audit.mjs](scripts/responsive-audit.mjs) | Manual, after any visual change: every surface at twelve sizes from 360px to 3840px (ADR-047) |
| Rendered pixels | [scripts/contrast-audit.mjs](scripts/contrast-audit.mjs) | Manual: measures real composited output in Chrome, which token math cannot see |

### Framework

- **Jest** with `ts-jest` preset and `jsdom` test environment
- Path alias: `@/` → `src/`
- Chrome APIs mocked manually (`global.chrome = {...}`)
- Coverage thresholds enforced in [jest.config.js](jest.config.js): 65% statements, 50% branches, 65% functions, 65% lines

### The gate that is not a test

`npm run lint` is type-aware over `src/` and treats `no-floating-promises` and
`no-misused-promises` as errors. It is part of the testing strategy because it catches
what no unit test here caught: a promise whose rejection nobody holds, which renders as
a control that does nothing and says nothing. Every user-visible bug fixed in 1.5.0 was
one; enabling the rules found twenty-five more. The tests covering the broken
options-page link *passed*, because they mocked the call that was failing. See ADR-017.

### Known gaps

> [!NOTE]
> - No end-to-end or visual regression tests in `npm test`. The browser-driven checks are the
>   contrast script and the drift canary, which runs daily against a real Gmail, plus the
>   cross-browser run recorded in TESTING.md, which is run by hand.
> - CI runs on manual dispatch only (`gh workflow run ci.yml`), by product-owner decision, so
>   a push does not verify itself.


## 9. Extension Points & Safe Modification Guide

### Adding a New Tab Type (e.g., "category" tabs)
1. Extend `Tab.type` union in [storage.ts](src/utils/storage.ts) to add new type
2. Add navigation logic in `renderTabs()` click handler ([tabs.ts](src/modules/tabs.ts))
3. Add active-tab matching in `updateActiveTab()` ([tabs.ts](src/modules/tabs.ts))
4. Add unread count logic in `updateUnreadCount()` ([unread.ts](src/modules/unread.ts))

### Adding a New Theme
1. Add CSS custom property overrides in `toolbar.css` under a new `body.force-{name}` selector
2. Extend `Settings.theme` type in `storage.ts`
3. Add button in `createSettingsModal()` theme selector ([settingsModal.ts](src/modules/modals/settingsModal.ts))
4. Give the tab bar its background under that selector too. `.gmail-tabs-bar` is
   transparent by default on purpose: a surface with no theme paints nothing
   rather than guessing. See ADR-020
5. If the new theme resolves to something other than light or dark, extend
   `MirroredTheme` in `themeMirror.ts`, or pages will open in the wrong one

### Adding New Settings
1. Add field to `Settings` interface in `storage.ts`
2. Update `DEFAULT_SETTINGS`
3. Add UI control in `createSettingsModal()` in [settingsModal.ts](src/modules/modals/settingsModal.ts)

### Adding External API Integration
1. Add permission to `manifest.json`
2. Implement in `background.ts` (privileged context)
3. Use `chrome.runtime.sendMessage` bridge from `content.ts`

### Website Changes
The marketing site is not in this repository. It lives in [PalWorks/Gmail-Labels-As-Tabs](https://github.com/PalWorks/Gmail-Labels-As-Tabs) and deploys manually: `gh workflow run deploy.yml --repo PalWorks/Gmail-Labels-As-Tabs --ref main`. It is prerendered to real paths (`/privacy/`, `/contact/` and the rest; old `#/` links redirect), and its contact form posts to its own Cloudflare Worker, not to `worker/` here. A duplicate copy used to sit here as `website/` and served a second, drifting privacy policy; it was deleted in v1.5.0 and Pages disabled on this repository.

---

## 10. Technical Debt & Risk Areas

### 🔴 Critical

**Table A6: 🔴 Critical**

| Issue | Impact | Location |
|---|---|---|
| **XHR heuristic fragility** | Gmail's internal JSON format is undocumented and changes without notice | `xhrInterceptor.ts` |
| **Cross-device sync conflicts** | `chrome.storage.sync` replicates through Chrome Sync, which resolves per key as last-writer-wins with no hook for us. Two devices editing one account offline still lose a side. Writes *within* a profile are serialized as of v1.5.0 (ADR-013); this is what is left | `src/utils/storage.ts` |

### 🟡 Moderate

**Table AR2: Moderate risks**

| Issue | Impact | Location |
|---|---|---|
| **Gmail theme detection is heuristic** | Reads painted background colors; a Gmail redesign could defeat it, falling back to the OS preference. Since 1.6.2 that fallback is marked rather than painted, so a wrong guess shows as no background rather than the wrong one, and is committed only once the settle ladder gives up. Since 1.10.0 the bar also copies the colour Gmail paints behind it, only where every text colour on it still reaches AA (ADR-036) | `src/modules/theme.ts` |
| **The first-frame theme is a cache, and one writer cannot reach it** | `localStorage` is per-origin, so the Gmail content script cannot update it. Change the theme in the in-Gmail modal and the next extension page can open in the previous theme for one frame. Costs a frame, never a final state | `src/modules/themeMirror.ts` |
| **Hardcoded selectors** | `.G-atb`, `.nH`, the sidebar's `.TO`, `.aim` and `.bsU` that unread badges copy from (ADR-030), and the sender icon fallbacks `tr.zA` and `.xT`, are Gmail's obfuscated class names and can change. They are confined to `src/utils/selectors.ts` by a guard. `labelMenu.ts` uses none of them: it finds elements by ARIA role and clones one to inherit Gmail's own classes. `senderIcons.ts` uses its two only after ARIA fails. See ADR-022 | `src/utils/selectors.ts` |
| **The label menu depends on structure Gmail owns** | ARIA roles on Gmail's menu and a readable label name. If either goes, the item does not appear and Gmail is untouched, which is the designed behaviour rather than a fault. Watched daily by `scripts/canary/`, and reported per user by the options page's integration row. See ADR-023 | `src/modules/labelMenu.ts` |
| **Sender icons depend on structure Gmail owns** | `tr[role="row"]` rows, an `email` attribute on the sender, and a `[role="link"]` around the subject. Each has a fallback (a class learned at runtime, the two registry fallbacks, `data-hovercard-id`, the sender's own cell), a fallback that held is recorded as `degraded`, and the canary checks the chain daily and proposes a new fallback value when one rots. Website icons come from an undocumented Google endpoint, so a second provider stands behind it and the badge is always drawn first. See ADR-027 and ADR-028 | `src/modules/senderIcons.ts` |
| **The tab bar has one anchor** | Since ADR-034 the bar goes only under Gmail's visible `.G-atb` toolbar. If Gmail renames it, the bar does not appear (rather than drifting below the list), the options page's "Tab bar" row says `no-toolbar`, and the canary's B1 fails the next morning. Another extension that keeps moving its own element into the same spot makes the bar back off for 30 s and say `contended` (ADR-038) | `src/content.ts` |
| **Page events can be sent by any script in the Gmail page** | `gmailTabs:standDown` and the other page events carry no secret, so a page script could hide the bar until reload. Accepted and documented in SECURITY.md (ADR-038) | `src/modules/handover.ts`, `src/content.ts` |
| **Drop on a tab depends on Gmail's menus** | Gmail's "Move to" and "Labels" buttons, found by the `jslog` ids Gmail logs for them, and menus that list labels by `title`; for Inbox, the untitled "Move to" item matching the sidebar's word for the inbox, or the toolbar's "Move to Inbox"; for Starred, the row's star (`aXw` while off). Driven with dispatched events, which Gmail answers today. If any of it goes, nothing changes, the drop says so in red and the options page row says why. Watched daily by the canary's D1 and D3. See ADR-037 and ADR-048 | `src/modules/dropToTab.ts` |
| **The item's highlight depends on Gmail's own handler** | Gmail lights up a hovered item by adding a class from `jsaction`, not by a `:hover` rule, so the class is learned at runtime and applied to our item. If it cannot be learned, the item paints a translucent wash read from the menu's own background instead, so it always reacts. See ADR-024 | `src/modules/labelMenu.ts` |
| **An orphaned copy of the content script keeps running after an update** | Chrome leaves it in the page with its `chrome.*` calls dead. The new copy announces itself on a DOM event and the old one stands down, but a copy from before 1.7.3 cannot hear that announcement. Measured on the real 1.7.2 upgrade: one tab bar, populated, and one menu item, not two. It is gone the moment that tab is reloaded. See ADR-025 | `src/modules/handover.ts` |
| **No error boundary** | If init throws, the bar does not appear. Since 1.12.0 it says so in a red notice, and settings that cannot be read are told once through healthNotice.ts (ADR-049) | `src/content.ts` |

### 🟢 Low

**Table AR3: Low risks**

| Issue | Impact |
|---|---|
| The marketing site is a separate repository | Build and deploy are independent, and the privacy policy it serves cannot be kept in step by this build. A CI step fetches the published policy instead |
| Formatting is not checked in CI | `npm run format` keeps src/ and test/ Prettier-clean (clean on 2026-12-04); CI runs lint, not Prettier, so formatting holds only if it is run before a commit |

---

## 11. Build & Development Workflow

```bash
# Install
npm install

# Development (watches TypeScript, rebuilds on change)
npm run watch
# Note: Static assets need manual copy via:
npm run copy-assets

# Production build → dist/
npm run build

# Package for Chrome Web Store
npm run package  # → extension.zip

# Run tests
npm test

# Load in Chrome
# chrome://extensions → Developer Mode → Load Unpacked → select dist/
```

### Build Pipeline (build.js)

```
src/content.ts        ──┐
src/background.ts     ──┤
src/xhrInterceptor.ts ──┤ esbuild (bundle, minify, ES2020)
src/options.ts        ──┤──────────────────────────────▶  dist/js/*.js
src/welcome.ts        ──┤
src/popup.ts          ──┤
src/themeBoot.ts      ──┘
                      
copy-assets: manifest.json, CSS, HTML, icons, _locales  ▶  dist/
```

---

## 90-Second Mental Model

**What is it?** A Chrome MV3 extension that adds a customizable tab bar to Gmail for quick label/search navigation.

**Three execution contexts:**
1. **Service Worker** (`background.ts`): Serialises every settings write, handles install, update and enable, file downloads, and the tour
2. **Isolated World** (`content.ts`): The orchestrator: it wires the modules in `src/modules/` that render tabs, run the modals, drag and drop, and draw sender icons
3. **Main World** (`xhrInterceptor.ts`): Silently patches Gmail's XHR to sniff unread counts from internal API responses, then fires a `CustomEvent` back to the content script

**Data flow:** Settings live in `chrome.storage.sync` keyed per-email (`account_{email}`). The `storage.ts` module provides a typed CRUD API. Changes trigger real-time re-renders via `chrome.storage.onChanged` listener.

**How tabs work:** Each tab is `{ id, title, type, value, color? }`. Clicking a tab sets `window.location.hash` (e.g., `#label/Work`, `#search/from:boss`). The active tab is highlighted by matching the current hash.

**Unread counts:** A badge copies the count on the same view's row in Gmail's own sidebar, so it matches what the user sees in any language (ADR-030). A label the sidebar hides falls back to the Atom feed. The XHR interceptor monkey-patches `XMLHttpRequest` in Gmail's page context, parses Gmail's proprietary JSON, and ferries `[label, count]` tuples back via `CustomEvent`; since 1.9.0 those apply only to views the sidebar does not list.

**Where to start contributing:** Read `storage.ts` first (the data layer), then `content.ts`'s `init()` flow, which is short and delegates to `src/modules/`. Each module has a mirrored test file, so the test is usually the fastest way to understand one.
