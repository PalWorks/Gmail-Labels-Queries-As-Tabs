# TESTING.md

Testing philosophy, commands, and thresholds for **Gmail Labels and Search Queries as Tabs**.

Last updated: 2026-12-17T03:57:10+00:00 (v1.12.3; 1.12.4 in progress)

## Philosophy

- Every source module has a mirrored spec under [test/](test/). Behavior is tested through
  public functions and rendered DOM, not private internals.
- Tests run in jsdom. Chrome APIs (`chrome.storage`, `chrome.runtime`, `chrome.tabs`) are
  mocked per suite. The dual-world `CustomEvent` channel and Gmail DOM are simulated.
- Prefer behavioral assertions over brittle implementation details (for example, assert
  that the bar is or is not injected, not that a specific timer count exists).
- When default behavior changes, update the assertions that encode the old default in the
  same change (for example the theme default lives in
  [test/storage.test.ts](test/storage.test.ts) and [test/welcome.test.ts](test/welcome.test.ts)).

## Commands

```
npm test                  # run all suites (jest)
npx jest <pattern>        # run a subset, e.g. npx jest storage
npx jest --coverage       # run with coverage and enforce thresholds
npx jest --runInBand      # run serially; CI does this as a second pass

# Contrast against rendered pixels, in a real Chrome (manual, see below)
NODE_PATH=$(npm root -g) node scripts/contrast-audit.mjs <extension-id> [port]
```

## Coverage thresholds

Enforced in [jest.config.js](jest.config.js):

**Table TS1: Coverage thresholds**

| Metric | Threshold |
|--------|-----------|
| Statements | 65 |
| Branches | 50 |
| Functions | 65 |
| Lines | 65 |

Current measured coverage sits above these. Do not let a change drop coverage below the
thresholds; add tests with new behavior.

## Suite shape

- 62 suites, 1774 tests as of 1.12.4 in progress (the feedback relay has its own 35, `cd worker && npm test`, which CI does not run: it only typechecks the worker).
- Unit suites cover: storage and migrations, the settings reducer and write path, tab
  rendering and keyboard/aria, unread counts copied from Gmail's sidebar with the Atom feed
  fallback, Gmail hash decoding, the rating ask, XHR interceptor validation, rules and
  Apps Script generation, the options page, the onboarding wizard and both of its hosts,
  the toolbar menu, modals, drag-and-drop, state accessors, import/export, the shared tab
  manager, tab colors, rule templates, in-product feedback, the color-contrast palette,
  sender icons (every fallback layer, website icons only on opt-in, slow and blocked
  networks) and the sender domain rules.
- Since 1.12.3: a new version clears old integration health before the Gmail tabs are reached, a reload of the same version keeps it, in [background](test/background.test.ts). The tab bar layouts (ADR-055): the one-line row's overflow, ends, fades, unread dots, paging, reduced motion, revealing the open tab (not on every Gmail redraw, not after the user's own touch, wheel, keyboard or drag scroll), keeping its place across redraws and moves, the arrows hiding again on a wider window, the mouse drag and its swallowed click (never a later one, ended by a move with the button up), the scroll while a Gmail drag rests on an arrow and everything that stops it, and disposal of every frame, timer, observer and listener, in [tabStrip](test/tabStrip.test.ts) (jsdom has no layout: widths and positions are stubbed); the DOM of each layout, move mode drawn wrapped and an open tab menu following its tab, in [tabs](test/tabs.test.ts); no drop on a tab scrolled out of view, and a drag over an arrow that ends with the drop, in [dropToTab](test/dropToTab.test.ts); the stored layout read safely in [storage](test/storage.test.ts) and [settingsOps](test/settingsOps.test.ts); the Settings select, and its choices matching the layouts there are, in [options](test/options.test.ts). The wrap layout's screenshots match 1.12.2's byte for byte at all twelve sizes. Settings saved notes (ADR-056): each stored change said once, in its own words, only after the write resolves, a failed one red and never green, a theme or colour already in force storing and saying nothing, and "Tab added" said and the field cleared even when the list cannot be read back, in [options](test/options.test.ts), [tabManager](test/tabManager.test.ts) and [dragdrop](test/dragdrop.test.ts). From the pre-release review: a swipe or press after an arrow press pages from where the row is, in [tabStrip](test/tabStrip.test.ts); a menu with focus whose tab scrolls out hands focus to the arrow on that side, and "Move tab" puts focus on Done, in [tabs](test/tabs.test.ts).
- Since 1.12.2: feed counts read again after Gmail changes mail (a fetch from before the change neither reused nor kept, one fetch per label queued at most, a sign-in page or bad count not read as 0) in [unread](test/unread.test.ts); the settle, the 10 s cap with its quiet follow-up and the 5 s gap in [content](test/content.test.ts); the signal in [xhrInterceptorHook](test/xhrInterceptorHook.test.ts); the export download refusing anything but a .json text in [background](test/background.test.ts); no loose count guessed between look-alike names and the feed only under an account path in [unread](test/unread.test.ts); local writes under the per-account lock, which never waits for ever, in [settingsOps](test/settingsOps.test.ts).
- Since 1.12.1: clicking the tab already showing presses Gmail's Refresh, in [tabs](test/tabs.test.ts); tab sets in [tabSet](test/tabSet.test.ts) and [tabSetModal](test/tabSetModal.test.ts); the layout audit gains Paste a tab set over Gmail and in Settings; the "replace" drop (tick boxes, Apply, a redrawn row, several conversations in Gmail's "some" state, no tick box, no Apply) and `labelsToTakeOff` in [dropToTab](test/dropToTab.test.ts); the first-drop tip in [dropTip](test/dropTip.test.ts); every tick read back before Apply, Apply drawn late and our own menu item never taken for it in [dropToTab](test/dropToTab.test.ts); a press inside an open menu never read as a sidebar label in [labelMenu](test/labelMenu.test.ts); the Important view as its search in [tabSet](test/tabSet.test.ts); the canary's D4 (live only); clearing a colour across the worker's JSON boundary and the drop default in [settingsOps](test/settingsOps.test.ts) and [storage](test/storage.test.ts).
- Since 1.12.0: [notice](test/notice.test.ts) (the one notice: kinds, cross, action, held
  while read; from 1.12.3 the same words again keep it in place), [healthNotice](test/healthNotice.test.ts) (which breaks are told in Gmail, once
  per problem), [senderIconsChip](test/senderIconsChip.test.ts), [shortcuts](test/shortcuts.test.ts)
  (including a number with no tab), drops on Inbox, Starred and refused tabs in
  [dropToTab](test/dropToTab.test.ts), the sender icons default and its migration in
  [storage](test/storage.test.ts), starter packs and tooltips in
  [starterTabs](test/starterTabs.test.ts), card numbers and the starter accordion in
  [options](test/options.test.ts), the theme cycle in [settingsModal](test/settingsModal.test.ts),
  and a guard in [repoConsistency](test/repoConsistency.test.ts) that fails on any `alert()`
  in `src/`. The layout half is [scripts/responsive-audit.mjs](scripts/responsive-audit.mjs),
  below.
- Since 1.11.0: [dropToast](test/dropToast.test.ts) (the notice after a drop), the drop's
  menu handling in [dropToTab](test/dropToTab.test.ts) (a fixture whose menu ignores a scripted
  Escape, as Gmail's does; a menu that closes while it settles; queued drops; standing down
  mid-drop), the one-off ask at the third success and serialised writes in
  [ratingNudge](test/ratingNudge.test.ts), the self-scheduling script's functions and setup
  notes in [rules](test/rules.test.ts), label names in any script in
  [unread](test/unread.test.ts) and [xhrInterceptor](test/xhrInterceptor.test.ts), and the
  relay's Chat, email, D1 and daily-cap paths in `worker/test/deliver.test.ts`.
- Since 1.8.1: [rulesRuntime](test/rulesRuntime.test.ts) runs the generated Apps Script
  against a fake `GmailApp` that refuses batches over 100 threads, so rule progress, batching
  and the time guard are tested as behaviour rather than as text;
  [xhrInterceptorHook](test/xhrInterceptorHook.test.ts) loads the real page-world script
  several times into one page and counts what one response produces;
  [dialogA11y](test/modals/dialogA11y.test.ts) holds the shared dialog focus trap; and the
  content script suite runs two copies in one page, including a tour handed between them.
- Since 1.9.0: [unread](test/unread.test.ts) builds Gmail's sidebar as measured on
  2026-11-26 (a `.TO` row with the count beside the link) and asserts a badge copies it,
  including under constant sidebar churn; [gmailHash](test/gmailHash.test.ts) pins the one
  decoder and that every caller uses it; [ratingNudge](test/ratingNudge.test.ts) covers when
  the ask is due and that an answer in one Gmail tab reaches the others.
- Four suites run the drift canary's tooling as real processes:
  [canaryAccounts](test/canaryAccounts.test.ts) checks which account is measured and that
  the address is never printed,
  [canaryNotify](test/canaryNotify.test.ts) posts Google Chat alerts to a local server,
  [canaryRun](test/canaryRun.test.ts) runs `run-canary.sh` in a sandbox with a fake canary
  and stub `gh` and `notify-send`, and [canaryPropose](test/canaryPropose.test.ts) holds the
  selector refresh to its whitelist. They run with an empty `HOME`, so a real webhook on the
  machine can never be reached from a test.
- The onboarding wizard is covered once, in
  [test/onboarding/wizardView.test.ts](test/onboarding/wizardView.test.ts), because both
  surfaces mount the same module. The two host suites
  ([onboardingModal](test/onboarding/onboardingModal.test.ts) and
  [welcome](test/welcome.test.ts)) cover only what differs: how a theme is persisted and
  what finishing does.

### Guards, which are not unit tests

Four suites assert things about the repository rather than about a function. A failure is a
statement about the codebase, and the fix is usually in the code they point at, not in the
test.

**Table T1: Guard suites and why each exists**

| Suite | Fails when | Why it exists |
|---|---|---|
| [test/htmlSinks.test.ts](test/htmlSinks.test.ts) | An unescaped value is interpolated into `innerHTML` anywhere in `src/` | 22 sites were reviewed by eye and pronounced fine; one was a stored XSS reachable from an imported backup |
| [test/contrast.test.ts](test/contrast.test.ts) | A palette token drops below AA, or any colour literal appears in a `.ts` or `.html` file | Two failing colours shipped inside TypeScript template strings, invisible to guards that only read `.css` |
| [test/repoConsistency.test.ts](test/repoConsistency.test.ts) | A live document contradicts the code, names a path that does not exist, omits a module from CONTEXT_MAP, or a CSS rule outlives its component | Five documents once claimed a network behaviour the code had not had for months, including the rule an agent reads first |
| (same suite) | an extension page or stylesheet under `src/` loads anything from another origin (`<link>`, `<script>`, `<img>`, `url()`, `@import`) | The options page loaded a web font from `fonts.googleapis.com` on every open until 1.10.0, and the host guard below only read the two scripts that make requests |
| (same suite) | an outbound host in `background.ts` or `senderIcons.ts` is missing from SECURITY.md, the privacy page or STORE_LISTING | The uninstall URL opened a third-party form for four versions, disclosed nowhere. Sender icons made the content script a second place that can name a host |
| (same suite) | live documents (AUDIT, ARCHITECTURE, TESTING, README, STORE_LISTING) disagree on the test count | Four of them stated four different totals inside one release, each correct when written |
| (same suite) | anything links to the Pages site retired in v1.5.0, the shipped Help link names a route that does not exist, the listing names the wrong site, or a `website/` folder reappears | Two sites served two privacy policies, and the one the listing named was the stale one. See ADR-016 |
| (same suite) | a workflow gains a `push:`, `pull_request:` or `schedule:` trigger | Actions run on manual dispatch only, in both repositories |
| (same suite) | a module reads `prefers-color-scheme` without consulting Gmail's own theme | 'system' means Gmail's theme, not the OS. The 1.6.0 wizard asked the OS and rendered dark over a light Gmail. Twenty theme assertions existed; every one set an explicit Light or Dark, so none could have caught it. See ADR-019 |
| (same suite) | an extension page loads `themeBoot.js` late, or not at all, or the options page markup loses its default theme class | The same script deferred, at the foot of the page, or folded into the page's own bundle fixes nothing and looks identical in review. Its whole value is its position. See ADR-020 |
| (same suite) | a module outside `src/utils/selectors.ts` hardcodes one of Gmail's obfuscated class names | `labelMenu.ts` finds Gmail's menu by ARIA role and clones an item to inherit whatever Gmail calls it that day. That design erodes silently: one `J-N` pasted into a selector at 11pm makes the bug go away and leaves no diff that looks wrong. See ADR-022 |
| [test/rulesProperty.test.ts](test/rulesProperty.test.ts) | Generated Apps Script mis-escapes any of 1,000 generated hostile inputs | Two comment-breakout bugs, the second found by this test on its sixth case |
| (same suite) | the floating-promise lint rules are removed, downgraded to a warning, or lose their type information | A rule that reports nothing looks exactly like a rule that is absent. `npm run lint` tolerates warnings, so "warn" would have retired the guard silently. See ADR-017 |

Each guard is mutation tested: it contains a case proving it still rejects what it is
supposed to reject. A guard that cannot fail is worse than no guard, because it reads like
coverage.

### What no guard here can see

Both theme fixes in 1.6.2 were about a *frame*, not a value. Every final state was already
correct, so no assertion about the end of a render could have caught either one, and the
tests below would all have passed on the broken build.

They were verified by sampling the computed background on every animation frame through a
real load, before and after, in the configuration that was reported:

**Table TS2: What no guard here can see**

| Surface | Before | After |
|---|---|---|
| Tab bar over Gmail, dark desktop, light Gmail | `rgb(32, 33, 36)` for 318ms, no tabs on screen | transparent throughout, 0 dark frames |
| Options page, first load | `rgb(26, 26, 46)` for 166ms with the cards already drawn | correct theme on the first frame, 0 dark frames |
| Options page, a user who chose Dark | n/a | dark at +59ms, 0 light-flash frames |

That measurement is not in the suite. It needs a real browser, a real Gmail and a
frame-accurate sampler, and it is recorded here so the next person does not have to
invent it. The unit tests cover the mechanism the fix introduced: that a guess is marked,
dropped when a real reading arrives, committed when none ever does, and never published as
though it came from Gmail.

### The bug a dispatched event can never find

v1.7.1 added an item to Gmail's own label menu. Every unit test passed, and so did a
scripted check in a real Gmail that opened the menu, found the item and clicked it. For a
real user it did nothing at all.

Gmail tears its menu down on **mousedown**, not on click. A real mouse produces
pointerdown, mousedown, mouseup, click, and by the time the button comes back up Gmail has
replaced what is under the cursor, so the click lands on a Gmail element instead. Measured
through Chrome's own input pipeline, the event trace on our item read:

```
item:pointerdown   doc:mousedown   item:mousedown   doc:click on pp
```

`item:click` never appears. A dispatched `new MouseEvent('click')` goes wherever it is
aimed, including at a node the browser would never have given a click to, which is why
every test agreed with the broken build.

The item now activates on `mousedown`, which is what Gmail's own items do, and
[test/labelMenu.test.ts](test/labelMenu.test.ts) asserts that mousedown alone is enough,
that a mousedown and a click together act once, and that a rebuilt item can act again.

The lesson generalises: **when testing something embedded in another application's UI,
drive it through the browser's input pipeline at least once.** `page.mouse.click(x, y)`
found this in one run; nothing else would have.

What that check cannot be made into is a routine one. Gmail reveals a label's three-dot
trigger only on hover, and headless Chrome raises that hover unreliably: across seven
attempts the trigger became clickable in three. Two of those three completed the whole
sequence, a real mouse press adding the tab within 500ms. The other four never got as far
as opening Gmail's menu.

So the real-mouse check is a **deliberate, occasional** one, run when the way the item is
activated changes, and the daily canary covers the rest by dispatching events. If the
activation event is ever changed again, run it. The script is not committed because it is
throwaway scaffolding; what it proved is above, and the unit tests in
[test/labelMenu.test.ts](test/labelMenu.test.ts) encode the conclusion.

### The thing a unit test cannot see: what the page looks like

v1.7.1's item worked and looked wrong. It did not light up under the pointer, because
Gmail highlights from its own `jsaction` handler rather than from a `:hover` rule, and the
clone strips that wiring on purpose. No unit test could have caught it: jsdom lays nothing
out, computes no styles and fires no hover, and the canary asserted structure, not
appearance.

What caught it was a person using it. What confirmed the cause was a stylesheet sweep in a
live Gmail: every `:hover` selector in the page, tested against the item with `matches()`,
and not one matched.

The fix is tested from both ends. [test/labelMenu.test.ts](test/labelMenu.test.ts) plants a
handler that adds a class of the test's own invention, and asserts our item takes it on,
gives it back, and leaves Gmail's element exactly as found, including when the planted
handler never un-highlights. It also asserts the wash appears when nothing can be learned,
light or dark according to the menu's own background, and that an implausible handler
adding six classes is not copied at all. The canary asserts the live version of the same
thing, through `HOVER`.

The lesson generalises: **structure passing is not the same as looking right.** A check
that an element exists says nothing about whether it reacts.

### What Chrome says, which no mock will tell you

1.7.3 makes the worker start the content script in Gmail tabs that were already open. The
unit tests cover the decisions: ping before injecting, inject the stylesheets too, reload
only when injection fails, leave a discarded tab alone, let one unreachable tab not stop
the rest. Every one of them passed against a first version that did nothing at all in a
real browser.

It skipped any tab whose `status` was `'loading'`, on the reasoning that such a tab is
about to receive the manifest's own copy anyway. **A Gmail tab that has been open and
usable for minutes reports `status: 'loading'`**, because Gmail holds a request open for
its live updates. The rule therefore skipped every Gmail tab there was. The test double
answered whatever the test told it to, so the suite had no opinion.

Three facts were measured in a headless Chrome against a real signed-in Gmail on
2026-09-24, and each one changed the code or the documentation:

**Table TS3: What Chrome says, which no mock will tell you**

| Question | What Chrome actually does |
|---|---|
| What is a loaded Gmail tab's `status`? | `'loading'`, indefinitely |
| Does the chrome://extensions Reload button fire `onInstalled`? | Yes, with `reason: 'update'` and `previousVersion` equal to the version being installed |
| Does injection avoid a page reload? | Yes. A sentinel set on `window` before the install was still there after it, and again after an update |
| What does upgrading from 1.7.2, whose copy cannot stand down, leave behind? | One tab bar, populated, and one "Show as Tabs" item. The orphaned copy only re-adds an empty bar if the live one is removed, which happens only if it is removed deliberately |

The proof scripts are throwaway scaffolding and are not committed, for the same reason the
real-mouse check is not. What they established is written above and encoded in
[test/background.test.ts](test/background.test.ts),
[test/handover.test.ts](test/handover.test.ts) and
[test/content.test.ts](test/content.test.ts). **If the sweep's rules for which tabs to
touch change again, measure them against a real Gmail before trusting the suite.**

### Sender icons in real browsers

jsdom loads no image and lays nothing out, so the unit suite proves the decisions and
nothing about the page. Two runs, on 2026-09-29, proved the page.

**Live Gmail, Chrome 154**, the build loaded unpacked into a copy of a signed-in profile:
43 of 43 inbox rows drew a chip in the ARIA anchor, rows kept their 28px height, 23 real
icons and 20 badges (mailbox providers in the default style), a real mouse click on a chip
opened its thread, the open thread showed no chip, and all 43 were back on returning.

Gmail replaces the subject cells of its top rows on its own every so often, with nothing
happening on screen. Traced over 30 seconds: Gmail removed ten cells and the chips were
back in the same millisecond, and **0 of 1,801 animation frames** had a row without its
chip. That is because the observer rescans inside its own callback, which runs before the
browser paints. The first version rescanned from a timer, and the same trace put the chips
back 16ms later, a frame late; `test/senderIcons.test.ts` now pins the pre-paint path. The chip that goes back is the same node Gmail discarded, not a rebuilt one, so its icon is already decoded and cannot paint blank for a frame (InboxSDK does the same; it was the one part of its approach worth copying). The drift canary's S1 to S4 and W1 to W3 assert the same
against the same inbox every day.

**Four Chromium browsers**, against a sanitised copy of that inbox (every address, name and
subject replaced) served at the real Gmail address with Playwright's request routing, so
each browser runs the content script exactly as it would on Gmail:

**Table TS4: Sender icons in real browsers**

| Browser | Icons allowed | Icons blocked | Icons delayed 5s | Badges only | Feature off |
|---|---|---|---|---|---|
| Chrome 154 | 43 chips, 27 icons, 9 requests | 43 badges, health `degraded/favicon-unreachable` | badges at 2s, icons after | 0 requests | 0 chips, 0 requests |
| Edge 154 | same | same | same | same | same |
| Opera 152 | same | same | same | same | same |
| Chromium 151 | same | same | same | same | same |

No request carried a referrer, the tab bar drew in every run, and no page error was raised.
Edge and Opera were not run against a live Gmail, because neither was signed in on the test
machine. Brave was not installed. The harness is throwaway scaffolding, like the other
real-browser proofs here; what it established is encoded in
[test/senderIcons.test.ts](test/senderIcons.test.ts) and asserted daily by the canary.

### Two gates that cannot live in jest

**Table TS5: Two gates that cannot live in jest**

| Gate | Fails when | Why it is in CI |
|---|---|---|
| `Verify dist/icons contains only icons the manifest declares` | The build copies a file into `dist/icons` that `manifest.json` never names | It needs the built artefact. Two promo tiles, 398 KB and 44% of the package, shipped to users this way because `copy-assets` globbed `src/icons/*.png` |
| `Verify the published privacy policy matches what the code does` | The live policy omits an outbound host, a declared permission or the site's own analytics, or the site bundle contains an API key. The permission list is read from `manifest.json` as of 1.7.3, so adding a permission fails this step until the published policy names it. It cannot tell a mention from a denial: the live policy said the extension had *no* `scripting` permission, which a word match reads as present | It needs the network, and the page lives in another repository that deploys by hand. It went four versions stale. See ADR-016 |

The second one couples a green build to an external site being up. That is the intended
trade: an extension whose declared privacy policy cannot be produced should not ship.

### The gate that is not a test at all

`npm run lint` is type-aware over `src/` and treats
`@typescript-eslint/no-floating-promises` and `no-misused-promises` as errors. It is
listed here because it catches a class of defect no unit test in this repository ever
did: a promise whose rejection nobody holds, which produces a control that does nothing
and says nothing.

Every user-visible bug fixed in 1.5.0 was an instance. Turning the rules on found
twenty-five more in one pass. Writing a test per instance would not have helped; the
tests that existed for the broken options-page link passed, because they mocked the call
that was failing. See ADR-017.

### Concurrency

[test/settingsOps.test.ts](test/settingsOps.test.ts) uses
[test/helpers/storageMock.ts](test/helpers/storageMock.ts), a `chrome.storage` double with
a controllable delay. The default mock elsewhere calls its callback synchronously, which
makes every read-modify-write atomic by accident and hides the races entirely. One test
deliberately demonstrates the old lost-update behaviour so the fix has something to be
measured against.

## Color contrast

Two layers, because neither alone is enough:

1. [test/contrast.test.ts](test/contrast.test.ts) runs in `npm test`. It reads the palette
   tokens straight out of `options.css`, `toolbar.css` and `welcome.css` and fails if any
   text token drops below 4.5:1 against the surfaces it is used on, if the primary button
   gradient stops carrying white at both ends, if a retired low-contrast hex reappears as a
   `color:`, or if helper text goes back to fading with `opacity`.
2. [scripts/contrast-audit.mjs](scripts/contrast-audit.mjs) measures *rendered pixels* in a
   real Chrome, which the unit test cannot: composited opacity, inherited colors and
   stacked translucent surfaces. Run it after any visual change. It needs a Chrome started
   with `--remote-debugging-port`, the unpacked `dist/` loaded, and a global Playwright.

The token test is the guardrail; the browser script is the proof. A palette change should
pass both before it ships.

## Every screen size (ADR-047)

jsdom has no layout, so nothing in `npm test` can see a page scroll sideways or a dialog grow
past the window. [scripts/responsive-audit.mjs](scripts/responsive-audit.mjs) is that half
of the suite. It loads the built extension in a headless Chromium and renders every surface
at twelve sizes, 360x740, 390x844, 412x915, 768x1024, 1024x768, 1280x720, 1366x768,
1440x900, 1536x864, 1920x1080, 2560x1440 and 3840x2160:

- the options page, each of its six sections, Settings with starter tabs open, its red
  notice and its green saved note (`options-notice-green`, 1.12.3);
- the welcome page;
- over a blank page, drawn by [scripts/responsive/harness.ts](scripts/responsive/harness.ts)
  with an in-memory `chrome.*`: Configure tabs, starter tabs, the tour, the tour's sender
  icons slide, the red notice with an action, and the tab bar with the sender icons chip, in
  in both layouts (`gmail-bar-with-chip`, wrapping, and `gmail-bar-scroll`, 1.12.3, with the
  last tab open, so the row has to bring it into view), and `gmail-bar-long-tab`, wrapping with a
  very long first tab, which fails if that tab runs under + and the gear, and `gmail-bar-scroll-rtl`,
  the one-line bar in right-to-left Gmail, which fails if the arrows do not page the row.

**Table TS6: What the responsive audit fails on**

| Check | Rule |
|---|---|
| Sideways scroll | The page is never wider than the window |
| Off screen | No visible element runs past either edge, unless it sits in something that scrolls or clips on purpose, or is `aria-hidden` |
| Targets | Every control at least 24px; at 768px and below, 40px (a checkbox counts with its label, a tab's name with its tab). Gmail's own bar is held to 24px |
| Cards | No two cards overlap; the card numbers in the section showing run 1, 2, 3 |
| Dialogs | Configure tabs, starter tabs, the tour and the notice fit inside the window; starter tabs keeps its own width |
| Settings | Two columns side by side from 1200px, one column below |

```
npm run build
CHROMIUM_PATH=~/.cache/ms-playwright/chromium-<n>/chrome-linux64/chrome \
  NODE_PATH=$(npm root -g) node scripts/responsive-audit.mjs [--shots <dir>] [--only <surface>]
```

`--shots` saves a full-page screenshot of every pair, for a look by eye. Run it after any
visual change; a new surface joins `SURFACES` in the same change.

## Writing a new test

1. Create or extend the mirrored `test/<module>.test.ts`.
2. Start the file with `export {};` to avoid TS2451 redeclaration errors across the shared
   test scope (this convention is already applied repo-wide).
3. Mock only the Chrome APIs the module touches. Reset mocks in `beforeEach`.
4. Assert observable behavior. Wait in turns, never in milliseconds: use `flush()` from
   [test/helpers/async.ts](test/helpers/async.ts) rather than a fixed sleep. Fixed sleeps
   caused the one long-standing flake in this suite, because under coverage instrumentation
   or on a loaded machine the chain is not finished when the timer fires.
5. Under `jest.useFakeTimers()`, use `microtasks()` instead of `flush()`. `flush` goes
   through `setTimeout`, which fake timers replace, so awaiting it inside a fake-timer test
   hangs forever.

## CI

[.github/workflows/ci.yml](.github/workflows/ci.yml) is **manual trigger only**
(`gh workflow run ci.yml --ref <branch>`). It runs the suite with coverage, runs it a
**second time serially**, lints, typechecks the feedback worker, builds, verifies there is
no `console.log` in `dist/js`, packages and size-checks the zip, checks manifest and package
versions match, checks for `@ts-ignore`, verifies the `dist/` structure, and uploads the
artifacts.

The second serial run is not redundant. Both intermittent failures this suite has ever had
appeared only when timing shifted, and neither reproduced on a normal parallel run, so one
green run was never evidence of a stable suite.

Keep the local verification gate (see [AGENTS.md](AGENTS.md)) green so CI stays green.
