# AGENTS.md

Agent behavior contract for the **Gmail Labels and Search Queries as Tabs** repository.
Read this before making any change. It encodes the non-obvious constraints that keep
the extension correct, private, and shippable to the Chrome Web Store.

Last updated: 2026-12-07T15:34:09+00:00 (1.12.0 in progress)

## What this project is

A Chrome Manifest V3 extension that injects a configurable tab bar into Gmail. Each tab
maps to a Gmail label, a search query, or a built-in hash view (Inbox, Sent). It also
generates Google Apps Script for per-tab automation and shows live unread counts, copied
from the count Gmail shows on the same view's row in its own sidebar (ADR-030).

Orientation reading order for a new agent:

1. [README.md](README.md) (what and how)
2. [ARCHITECTURE.md](ARCHITECTURE.md) and [CONTEXT_MAP.md](CONTEXT_MAP.md) (where things live)
3. [DOMAIN.md](DOMAIN.md) and [DATA_MODEL.md](DATA_MODEL.md) (concepts and storage schema)
4. [DECISIONS.md](DECISIONS.md) (why the code is shaped this way)
5. This file (how to work here safely)

## Hard constraints (never violate)

1. **No background network requests, and every outbound host is disclosed.** Unread counts
   come only from Gmail itself: the count on Gmail's own sidebar row first, then Gmail's Atom
   feed for a label the sidebar hides, and Gmail's XHR responses for views the sidebar does
   not list. No analytics, telemetry, or remote config, ever. Exactly three outbound paths
   exist, and none happens on its own: the relay in [worker/](worker/), reached from
   [src/modules/feedback.ts](src/modules/feedback.ts) when the user presses Send (from 1.11.0
   the relay posts it to the maintainer's Google Chat, emails it only if Chat fails, and keeps
   it 365 days in D1 with no network address, ADR-040; what Settings and the store say about
   that must stay true); the
   uninstall URL, a page on our own website that Chrome opens after the user has already
   removed the extension (ADR-014, ADR-031); and website icons for sender icons, fetched
   from `t0.gstatic.com` (then `www.google.com`) only while both sender icons and "Use
   website icons" are on (ADR-027). Since 1.12.0 both are on by default (ADR-045, the owner's
   decision): that default must stay disclosed everywhere the privacy story is told, one click
   must turn it off (Settings, the tour, the chip on the bar), and a user's "off" must never be
   switched back on. Any other request to a non `mail.google.com` origin is a blocking defect. The rating ask (ADR-032, ADR-042) is not a request:
   its state stays in `chrome.storage.local`, and the store page opens only when the user
   clicks "Rate it".
   Adding a host is not enough on its own: `test/repoConsistency.test.ts` fails the build
   unless every host named in [src/background.ts](src/background.ts) or
   [src/modules/senderIcons.ts](src/modules/senderIcons.ts) also appears in
   [SECURITY.md](SECURITY.md), the in-extension privacy page and
   [STORE_LISTING.md](STORE_LISTING.md). The uninstall URL shipped undisclosed for four
   versions, which is why this is a gate and not a habit. See ADR-012 and ADR-014.
   Pages and stylesheets count too: the options page loaded a font from
   `fonts.googleapis.com` on every open until 1.10.0, which no guard read. A guard now fails
   the build on any `<link>`, `<script>`, `<img>`, `url()` or `@import` pointing at another
   origin under `src/` (ADR-038).
2. **Escape user data for the language it lands in, not "for output".** Tab titles, label
   names, ids and imported config are user data, and this project writes them into four
   different languages: HTML, a JavaScript string literal, a JavaScript block comment, and
   the Gmail search grammar. Each needs its own escaper, and using the wrong one has
   already shipped twice. Use `textContent` or `escapeHtml` for markup;
   [src/modules/rules.ts](src/modules/rules.ts) has `escapeForScript` and
   `escapeForComment` and quotes every label it puts in a search.
   [test/htmlSinks.test.ts](test/htmlSinks.test.ts) fails the build on an unescaped
   interpolation into `innerHTML`; do not silence it by extending its allowlist with
   anything user-controlled.
3. **All settings writes go through `mutateSettings`.** Never read settings, change the
   object and save it: that is the read-modify-write that lost tabs before v1.5.0.
   Describe the change as a `SettingsOp`. New ops must be plain data (they cross a message
   boundary) and idempotent (a lost worker reply makes the caller apply them twice). See
   ADR-013 and [DATA_MODEL.md](DATA_MODEL.md).
4. **No colour literals outside the stylesheets.** Every contrast guard reads `.css`, so a
   hex value in a `.ts` template string is invisible to all of them, which is exactly how
   two failing colours shipped. Define a token in CSS and use it.
   [test/contrast.test.ts](test/contrast.test.ts) enforces this.
5. **No `console.log` in the production bundle.** esbuild is configured with
   `drop: ['console']`, and CI greps `dist/js` to enforce it. Do not rely on console
   output at runtime.
6. **No `@ts-ignore` / `@ts-expect-error`.** The project builds under `tsc --noEmit`
   with strict mode and zero errors. Fix types properly.
7. **Manifest and package versions must match.** `manifest.json` and `package.json`
   carry the same version string. Bump both together.
8. **Theme is browser-wide, not per-account.** It lives in `chrome.storage.local` under
   `globalTheme`. Do not move it back into per-account `chrome.storage.sync`. See
   [DECISIONS.md](DECISIONS.md) ADR-002.
9. **Do not commit build artifacts.** `dist/`, `extension.zip`, `dist.zip`, and
   `coverage/` are gitignored. Never force-add them.
10. **Ship only what the manifest declares.** `copy-assets` must name the files it copies
    rather than globbing a directory. Two promo tiles, 398 KB and 44% of the package,
    reached users for four versions because `src/icons/*.png` swept them up. CI fails if
    `dist/icons` holds a file the manifest does not declare.
11. **The marketing site is not in this repository.** It is
    [PalWorks/Gmail-Labels-As-Tabs](https://github.com/PalWorks/Gmail-Labels-As-Tabs), and
    it serves the privacy policy the Chrome Web Store listing links to. Do not re-create a
    `website/` folder here: one existed, deployed a second copy of the site, and the two
    privacy policies drifted until the published one contradicted the shipped extension.
    A guard fails the build if the folder reappears or if anything here links to the
    retired address. See ADR-016.
12. **Every workflow is manually dispatched.** No `push:`, `pull_request:` or `schedule:`
    trigger, in either repository, so Actions minutes are spent deliberately. A guard
    enforces it. The practical consequence: merging changes nothing until you run
    `gh workflow run ci.yml --ref main`, and editing the privacy policy changes nothing a
    visitor sees until you run that repository's deploy.

13. **Never drop a promise.** `@typescript-eslint/no-floating-promises` and
    `no-misused-promises` are errors over `src/`, and a guard asserts they stay errors.
    Every user-visible bug fixed in 1.5.0 was one dropped rejection, reported months
    apart as four unrelated defects. For a `chrome.*` call that is genuinely
    fire-and-forget, say so at the call site with `catchChromeError` (log it) or
    `ignoreChromeError` (do not), both from
    [src/modules/extensionContext.ts](src/modules/extensionContext.ts); a bare `void` is
    only for a function that already reports its own failure, and needs a comment saying
    which. A `try`/`catch` around a `chrome.*` call is **not** enough: MV3 rejects, it
    does not throw, so the catch never fires. See ADR-017.

14. **An orphaned tab must say so, not fail quietly.** Any in-Gmail control that reaches
    `chrome.*` checks `isExtensionContextAlive()` first, and treats a rejection matching
    `isContextInvalidatedError()` by rendering
    [contextNotice.ts](src/modules/modals/contextNotice.ts). Anything else is a real bug
    and is logged as one: telling someone to reload when reloading will not help is worse
    than saying nothing.

15. **'system' means Gmail's theme, never the OS.** Gmail's theme is an account setting,
    so a dark desktop says nothing about the inbox the tab bar must blend into. In a
    content script use `resolveSystemTheme()`; on an extension page read
    `detectedGmailTheme` from `chrome.storage.local` and fall back to
    `prefers-color-scheme` only when it is absent. A guard fails any `src/` module that
    reads the media query without naming a Gmail source. See ADR-019.

16. **Never paint a theme you are guessing at.** A surface that sits on top of Gmail draws
    no background until the theme is known: `.gmail-tabs-bar` is transparent by default,
    and a guessed 'system' resolution keeps it transparent by marking `<body>` with
    `theme-unresolved`. A surface that *is* the page opens in the theme this browser last
    painted, stamped synchronously by [src/themeBoot.ts](src/themeBoot.ts) before any
    content is parsed; with nothing cached it opens light, because that is what
    `getGlobalTheme()` returns when nothing is stored, not because the OS said so. Any
    guessed state must have something that ends it. See ADR-020.

17. **Read Gmail's class names, never write them.** Gmail's classes are obfuscated and
    change when Gmail ships a build. They are identical for every installation, so a
    hardcoded one is not wrong for some users: it is right until the day it is wrong for
    all of them. Find the element by ARIA role or data attribute and clone one of Gmail's
    own nodes to inherit its styling, as [src/modules/labelMenu.ts](src/modules/labelMenu.ts)
    does. The seven that remain live in [src/utils/selectors.ts](src/utils/selectors.ts) and
    a guard fails the build if one appears anywhere else in `src/`. Two of them,
    `SENDER_ROW_FALLBACK` and `SENDER_SUBJECT_FALLBACK`, are fallbacks behind ARIA anchors,
    and the drift canary opens a pull request to refresh either one when it stops matching;
    keep them as single quoted string constants so that refresh can find them. See ADR-022
    and ADR-028. `SIDEBAR_ROW_SELECTOR` (`.TO`) and `UNREAD_COUNT_SELECTOR` (`.bsU`) are
    what the unread badges copy (ADR-030); the canary's U1 check watches them.

18. **An integration with Gmail's UI fails closed and says so.** If the structure it needs
    is not there, add nothing: Gmail is left exactly as it was, with no half-drawn item and
    no guess. Record why in [src/modules/health.ts](src/modules/health.ts), because the
    drift canary only ever sees one account in one A/B bucket and the options page's
    integration row is how everybody else can tell us. Recording is local and is never
    transmitted. A fallback that held is recorded as `degraded`, not `active`: it is the
    warning that arrives while there is still time. Each component writes its own key
    (`healthKeyFor`), never a shared object. See ADR-023 and ADR-027.
19. **Nothing a user does ends in silence, and nothing speaks through a pop-up.** Every
    action that does nothing says why; every failure says so, in the user's terms, through
    [src/modules/notice.ts](src/modules/notice.ts): green done, grey nothing changed for a
    reason, red failed or refused. No `alert()` in `src/` (a guard in
    [test/repoConsistency.test.ts](test/repoConsistency.test.ts) fails the build on one);
    `confirm()` only before something that cannot be undone. Messages are one short line
    (no explaining internals). A definite break in Gmail is told in Gmail once, through
    [src/modules/healthNotice.ts](src/modules/healthNotice.ts). See ADR-048 and ADR-049.

## Coding conventions

- TypeScript, ES2022, strict. Four-space indentation, single quotes, semicolons
  (Prettier configured in `.prettierrc` and applied with `npm run format` over src/ and test/;
  ESLint via `.eslintrc.json`. CI does not check formatting, so run it before committing).
- Match the surrounding code's comment density and naming. Modules carry a top-of-file
  block comment describing their responsibility.
- Circular dependencies between the content script and its modules are resolved with the
  **callback-injection pattern** (`setRenderCallback`, `setModalCallbacks`). Keep using
  it; do not introduce a framework or a DI container.
- Shared state lives in [src/modules/state.ts](src/modules/state.ts) behind typed
  accessors (`getAppSettings`, `setAppSettings`, `setAppTabs`, `getUserEmail`,
  `setUserEmail`, `resetState`). Never mutate settings objects in place from outside;
  route writes through the accessors.
- Add-tab parsing and the managed tab list are shared through
  [src/modules/tabManager.ts](src/modules/tabManager.ts). Do not re-implement that logic
  in the options page or the in-Gmail modal; reuse it.
- Decode a Gmail address fragment (`#label/...`, `#search/...`) only with
  `decodeGmailHashSegment` from [src/utils/gmailHash.ts](src/utils/gmailHash.ts). It turns
  `+` into a space before decoding escapes, so `C++` survives, and it never throws on a stray
  `%`. Several call sites once did this their own way, and got it wrong.
- Button labels and headings in the UI are in sentence case ("Export settings", "Add tab",
  "Send feedback"). Match it in new UI and in any document that quotes a label.
- Every source file carries `SPDX-License-Identifier: AGPL-3.0-only` at the top (after a
  jest docblock where the file needs one). Keep it in any file you add. See
  [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

## Required checks before you finish (the verification gate)

Run all of these and confirm they pass. Do not report a task complete until they do.

```
npx tsc --noEmit          # 0 errors
npx jest                  # all suites pass
npx jest --runInBand      # passes serially too; both flakes this suite has had
                          # only appeared when timing shifted
npx jest --coverage       # meets thresholds in jest.config.js
npm run lint              # 0 errors (warnings tolerated). Type-aware over src/, so it
                          # is slower than it used to be and catches dropped promises
npm run build             # succeeds; then confirm no console.log in dist/js
(cd worker && npm test && npm run typecheck)   # the feedback relay; CI only typechecks it
```

After any visual change, also run the layout half of the tests (ADR-047). jsdom has no layout,
so this is the only check that sees a page scroll sideways, a dialog outgrow the window or a
control too small to hit, at twelve sizes from a 360px phone to a 3840px monitor:

```
npm run build
CHROMIUM_PATH=<a Chromium that loads extensions headless> \
  NODE_PATH=$(npm root -g) node scripts/responsive-audit.mjs   # every pair must pass
```

A new surface (a page, a dialog, something on the bar) is added to its `SURFACES` list in the
same change.

Four of the suites are guards rather than unit tests, and a failure from them is a
statement about the repository, not about a function:

**Table A1: Guard suites**

| Suite | Fails when |
|---|---|
| [test/htmlSinks.test.ts](test/htmlSinks.test.ts) | An unescaped value reaches `innerHTML` |
| [test/contrast.test.ts](test/contrast.test.ts) | A palette value drops below AA, or a colour appears outside a stylesheet |
| [test/repoConsistency.test.ts](test/repoConsistency.test.ts) | An extension page or stylesheet loads anything from another origin (a web font did, until 1.10.0); a document contradicts the code, names a path that does not exist, omits a module, or a CSS rule outlives its component; an outbound host goes undisclosed; live documents disagree on the test count; anything links to the retired Pages site; a `website/` folder reappears; a workflow gains an automatic trigger; a module outside the selector registry hardcodes a Gmail class; the content script asks for a resource that is not web-accessible; an `alert()` appears in `src/` |
| [test/rulesProperty.test.ts](test/rulesProperty.test.ts) | Generated Apps Script mis-escapes any of 1,000 hostile inputs |

Four more exercise the drift canary's tooling as real processes, with stubs where a real
call would reach the outside: [test/canaryAccounts.test.ts](test/canaryAccounts.test.ts)
(which account is measured, and that the address is never printed),
[test/canaryNotify.test.ts](test/canaryNotify.test.ts) (the
Google Chat alert, against a local server), [test/canaryRun.test.ts](test/canaryRun.test.ts)
(the escalation in `run-canary.sh`, in a sandbox with stub `gh` and `notify-send`) and
[test/canaryPropose.test.ts](test/canaryPropose.test.ts) (what a selector proposal may
write). None of them can post a real message or open a real issue.

Two further gates live in CI rather than jest, because they need the built artefact or the
network: `dist/icons` may hold only icons the manifest declares, and the **published**
privacy policy must still name every outbound host and permission this build has.

Then verify `manifest.json` and `package.json` versions match. See
[TESTING.md](TESTING.md) and [PLAYBOOK.md](PLAYBOOK.md) for details.

## Change protocol

- Work on a branch, never commit directly to `main` unless the user explicitly asks.
- Keep commits scoped and descriptive (Conventional Commits style is used in history:
  `feat:`, `fix:`, `docs:`, `chore:`).
- When behavior changes, update the relevant docs in the same change:
  [CHANGELOG.md](CHANGELOG.md) always, plus [README.md](README.md),
  [DATA_MODEL.md](DATA_MODEL.md), or [DECISIONS.md](DECISIONS.md) as applicable.
- When you add a test surface, keep coverage at or above the configured thresholds.

## Restricted / high-caution areas

- [src/xhrInterceptor.ts](src/xhrInterceptor.ts): runs in Gmail's MAIN world. Bugs here
  can corrupt unread counts or leak into the page. Changes need regression tests for
  false-positive label/count matching.
- [src/content.ts](src/content.ts): injection lifecycle and storage listeners. Guard
  against unbounded timers; injection retries are single-flight and bounded.
- [src/modules/rules.ts](src/modules/rules.ts): generates Google Apps Script that runs
  under the user's own Google account, unattended, with destructive actions. Generated code
  must remain safe (delete means Trash, never permanent delete), every label must stay
  quoted in the search, the per-run cap must stay, and every thread must keep being checked
  for the exact label before it is touched. Since 1.11.0 the script schedules itself:
  `installDailyCleanup` must stay its first function, keep the account check (without case),
  replace its trigger rather than add one, and clean nothing when it is run. Changes here need
  [test/rulesProperty.test.ts](test/rulesProperty.test.ts) to stay green.
- [src/utils/storage.ts](src/utils/storage.ts): the single write path for everything the
  user configures. `applyOp` must stay pure, total (an unknown op throws, never returns
  `undefined`) and idempotent.
- [src/modules/senderIcons.ts](src/modules/senderIcons.ts): runs on every inbox redraw and is
  the one content-script module that makes a request. Keep every step's fallback ending in
  "draw nothing", keep the badge drawn before any network wait, and keep the icon fetch
  behind `prefs.favicons`. A scan must be idempotent: a second scan with nothing changed must
  touch no DOM, or its own insertions feed the observer in a loop.
- `scripts/canary/`: runs unattended from a systemd timer. `propose-selectors.mjs` writes into
  the selector registry and opens pull requests; it must stay limited to the two sender
  fallbacks, work only in a throwaway worktree, and never merge. `notify.mjs` handles a
  credential (the Google Chat webhook) and must never print it. The canary names its
  account only by position ("account 1 of 2") and records whether labels exist, never how
  many, because `fingerprint.json` is committed to this public repository.
- `scripts/cws-upload.mjs`: reads the Chrome Web Store credentials from `~/.secrets`, under
  file names listed in `~/.config/gmail-labels-as-tabs/cws.json`. Never write those names,
  or any personal address, into a file in this repository.
- [src/background.ts](src/background.ts): the only serialization point for settings writes.
  Do not return `true` from the message listener for a message you do not answer; that holds
  the sender's channel open and a promise-form `sendMessage` never settles.
