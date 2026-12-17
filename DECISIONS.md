# DECISIONS.md

Architecture Decision Records (ADRs). Each entry captures a durable choice, its context,
and its consequences so agents do not undo deliberate decisions.

Last updated: 2026-12-17T03:57:10+00:00 (1.12.4 in progress)

## ADR-001: Dual-world architecture for unread counts

**Decision.** Run a content script in the isolated world and inject a separate script into
Gmail's MAIN world ([src/xhrInterceptor.ts](src/xhrInterceptor.ts)) to observe Gmail's own
XHR responses. The two communicate via `CustomEvent` on `document`.

**Context.** Isolated-world content scripts cannot see the page's `XMLHttpRequest`
traffic. Gmail's unread numbers are most reliable from its own API responses.

**Consequences.** More moving parts and a cross-world message channel to maintain. The
interceptor is `web_accessible` in the manifest. Changes to it need false-positive
regression tests.

## ADR-002: Theme stored browser-wide in chrome.storage.local

**Decision.** Persist the theme once per browser profile in `chrome.storage.local` under
`globalTheme`, not per account in `chrome.storage.sync`.

**Context.** Users with many Gmail accounts open in one window expect a single theme to
apply everywhere at once. Per-account theme in synced storage caused each account to differ
and did not propagate live.

**Consequences.** Theme is not device-synced (accepted tradeoff for per-window
consistency). A `storage.local` change event fans the theme out to every open Gmail tab.
`Settings.theme` is kept only for migration seeding. See [DATA_MODEL.md](DATA_MODEL.md).

## ADR-003: Default theme is light (superseded by ADR-046)

**Decision.** When no theme is stored, default to `light` (previously `system`).

**Context.** A predictable, high-contrast default reads better for most users than
following the OS, and it makes the first-run appearance deterministic.

**Consequences.** Existing users keep whatever value migration already seeded; only fresh
installs see the new default. `system` remains a selectable option.

## ADR-004: Callback-injection to break circular dependencies

**Decision.** Modules that the content script both imports and must call back into receive
their callbacks via setters (`setRenderCallback`, `setModalCallbacks`) rather than
importing the content script.

**Context.** Rendering and modal code need to trigger re-renders, but importing back into
`content.ts` would create import cycles.

**Consequences.** A small amount of wiring at startup. No framework or DI container is
introduced, and cycles are avoided. Keep this pattern for new cross-module calls.

## ADR-005: Encapsulated module state behind accessors

**Decision.** Shared runtime state lives in [src/modules/state.ts](src/modules/state.ts)
as module-private fields exposed only through typed accessors
(`getAppSettings`, `setAppSettings`, `setAppTabs`, `getUserEmail`, `setUserEmail`,
`resetState`).

**Context.** Direct mutation of a shared settings object from many modules made state
changes hard to trace and easy to corrupt.

**Consequences.** All writes are funneled and guarded. Do not reach around the accessors.

## ADR-006: Shared tab-manager for add-tab and list behavior

**Decision.** The options page and the in-Gmail settings modal share add-tab parsing and
managed-list rendering through [src/modules/tabManager.ts](src/modules/tabManager.ts),
sharing behavior rather than markup.

**Context.** The two surfaces had duplicated, drifting add/edit/reorder logic.

**Consequences.** One source of truth for tab input behavior; fixes apply to both
surfaces. Net code reduction.

## ADR-007: Bounded, single-flight injection and cached unread fetches

**Decision.** Tab-bar injection uses a single-flight guard with bounded retries; unread
fetches are coalesced and cached per label with a short TTL (about 30 seconds).

**Context.** Gmail re-renders aggressively. Naive retrying produced unbounded timers and
duplicate network reads.

**Consequences.** At most one in-flight fetch per label per TTL window and no runaway
timers. See [src/content.ts](src/content.ts) and [src/modules/unread.ts](src/modules/unread.ts).

## ADR-008: Zero external network requests

**Decision.** The extension never contacts any origin other than `mail.google.com`.

**Context.** Privacy is a core product promise and a Chrome Web Store trust factor.

**Consequences.** No analytics or remote config is possible. Unread data must come from
Gmail's feed, XHR, or DOM only. This is a hard constraint, see [SECURITY.md](SECURITY.md).

**Amended by ADR-012, ADR-014 and ADR-027.** Three exceptions exist and none happens on
its own: feedback the user types and submits; the uninstall page Chrome opens after the
extension has already been removed; and, from v1.8.0, website icons for sender icons, fetched
only after the user has turned on both the feature and, separately, the icons themselves. Nothing is sent in the background, ever. Both hosts
must be disclosed in SECURITY.md, the in-extension privacy page and STORE_LISTING.md, or
the build fails.

## ADR-009: esbuild with console dropped, TypeScript strict

**Decision.** Bundle five entry points with esbuild, minified, with `drop: ['console']`;
build under `tsc --noEmit` strict with zero errors and no `@ts-ignore`.

**Context.** Small, fast, dependency-light build suited to a browser extension; clean
production bundle; strong type safety.

**Consequences.** No runtime console output in production; CI enforces both. See
[PLAYBOOK.md](PLAYBOOK.md) and [TESTING.md](TESTING.md).

## ADR-010: Tab colors are named palette tokens, not raw hex

**Decision.** `Tab.color` stores one of a fixed set of named tokens
([src/utils/colors.ts](src/utils/colors.ts)); the actual color is supplied by CSS per
token, not stored. No free-form hex input.

**Context.** Arbitrary user hex breaks theme safety and accessibility (unreadable accents
in one theme, uncontrollable contrast) and is unvalidatable on import. A small enum keeps
stored data validatable, keeps color decorative (accent dot + active underline, never the
sole cue), and lets each theme render an appropriate shade.

**Consequences.** Adding a color means editing the palette in one util + its CSS token
map (mirrored in [toolbar.css](src/ui/toolbar.css) and [options.css](src/options.css)).
Imported unknown tokens fall back to default rather than erroring.

## ADR-011: Rule-template library behind a single feature flag

**Decision.** The one-click starter-preset feature lives entirely in
[src/modules/ruleTemplates.ts](src/modules/ruleTemplates.ts) and is gated by the
`RULE_TEMPLATES_ENABLED` constant. `applyRuleTemplate` ensures the label tab exists and
upserts its enabled rule in a single atomic `saveSettings`.

**Context.** The feature was requested with an explicit "make it easy to toggle OFF later"
constraint. Isolating definitions, apply logic, and the flag in one module means flipping
the flag removes all UI with no other code change, and the module can be deleted wholesale.

**Consequences.** The options page renders the templates gallery only when the flag is on.
Applying is atomic, so a tab is never created without its rule.

## ADR-012: In-product feedback via a relay, the one exception to ADR-008

**Amended by ADR-040 (1.11.0).** The relay now posts each message to the maintainer's Google
Chat space first, emails it through Resend only if Chat does not answer, and keeps it in
Cloudflare D1, with no network address, for 365 days. What the extension sends is unchanged.

**Decision.** The options page carries a feedback form that POSTs to a small Cloudflare
Worker ([worker/](worker/)), which sends one email via Resend. This is the only origin the
extension contacts besides `mail.google.com`, and it is contacted only when the user presses
Send.

**Context.** Feedback previously required leaving the extension for an external form, and
most people did not. Calling the mail provider straight from the extension is not an option:
a published CRX is a zip anyone can unpack, so an API key inside it is a public key that
would let a stranger send mail as our domain. A relay holds the key instead.

**Consequences.** The "zero external network requests" claim becomes "no telemetry, and no
request at all unless you submit feedback", which the Privacy page now states in those
terms. The Chrome Web Store data disclosure must declare that a message, an optional email
address, and diagnostics (included unless the user unticks them) are transmitted. Diagnostics are counts, the extension
version and the browser build only: never label names, tab titles, addresses or mail
content. The relay validates hard, rate limits per network, and stores no message (since
1.8.1 its counter is named by a keyed hash of the IP, not the IP; see ADR-029). If the Worker is
ever taken down, the form degrades to an error message and the `mailto:` fallback beneath
it still works.

## ADR-013: Serialize settings writes through the service worker

**Decision.** A change to an account's settings is described as a serializable `SettingsOp`
and applied by the service worker, which keeps one promise chain per account. When the
worker cannot be reached the same op is applied in the calling context, guarded by a `rev`
token and a bounded retry. `applyOp` is pure and does the work on both paths.

**Context.** Every surface writes: the options page, and the modals, drag handlers and tab
manager inside *every open Gmail tab*. Each did a read-modify-write against one storage key
and merged shallowly, so `tabs` and `rules` were replaced wholesale and two writers touching
unrelated tabs still clobbered each other.

The worst case needed no timing skill at all. The options page listened only for theme
changes, so its in-memory settings went stale the moment anything changed elsewhere and
stayed stale; meanwhile the reorder paths built a tab array from the rendered DOM and wrote
it whole. Open the options page with five tabs, add a sixth in Gmail, drag to reorder in the
options page, and the sixth is gone.

Three approaches were considered. A `rev` counter with read-verify-write narrows the window
to a microtask but never closes it, because `chrome.storage` has no compare-and-swap. Web
Locks cannot span the two contexts that matter: a content script's lock scope is the page's
origin, an extension page's is `chrome-extension://`. The service worker is a single
JavaScript context, so a per-account promise chain serializes every writer in the profile by
construction, with no lock and no window.

**Consequences.** Ops must be plain data and must be idempotent, because a lost worker reply
makes the caller fall back and apply the same op a second time. `reorderTabs` carries ids
rather than tab objects, which is what makes a stale drag safe rather than merely unlikely.

`applyOp` throws on an op kind it does not recognise. Without that it returned `undefined`
and the write path spread it over the account, erasing every tab and rule. A Gmail tab
running an older build against a just-updated worker reaches that path, so it is real.

This does not fix cross-device conflicts. Chrome Sync resolves per key as last-writer-wins
and gives us no hook. Shrinking the conflict unit would mean one key per tab, trading a
data-loss risk for a 120-writes-per-minute quota risk; not done, and recorded in
[DATA_MODEL.md](DATA_MODEL.md) rather than pretended away.

## ADR-014: Keep the uninstall URL, and make its disclosure a build gate

**Decision.** `chrome.runtime.setUninstallURL` stays, pointing at the Tally feedback form.
Its host is disclosed in SECURITY.md, on the in-extension privacy page, in STORE_LISTING.md
and in the Web Store data declaration, and a test fails the build if any of those omits an
outbound host the service worker names.

**Context.** During v1.5.0 this was removed on privacy grounds: it pointed at a third party
and was disclosed in no document, no privacy page and no store declaration. That reasoning
was half right. The undisclosed part was the defect; the URL itself is not, and uninstall is
the single moment the in-product feedback form cannot reach, because the extension is gone
by then. Losing that signal loses the only evidence of why people leave.

So the fix is disclosure, not deletion. Three things make the disclosure real rather than a
promise. The link is a bare form URL, so no address, settings or identifier travels with it,
and a test asserts that. The extension sends nothing itself: Chrome navigates the user, and
they decide whether to answer. And the disclosure is enforced by
`test/repoConsistency.test.ts`, which reads every `http(s)` host in `src/background.ts` and
fails if it is absent from any of the three documents, with a mutation test proving the
detector works. That is what stops it going quiet again, which is the failure that actually
happened.

**Consequences.** The product now has two outbound origins to explain instead of one: our
own relay, contacted only on Send, and the Tally form, opened by Chrome only after removal.
The Web Store answers do not change, because we collect and transfer nothing, but a reviewer
who greps the service worker will find the call, so the listing explains it unprompted.

The residual objection stands and is recorded: the form is hosted by a company we have no
relationship with, and moving it to our own domain would remove the third party entirely.
That is a follow-up, not a blocker, and it is the right shape for the next release.

## ADR-015: The theme settling ladder always runs all five steps

**Decision.** `SETTLE_DELAYS_MS` in [src/modules/theme.ts](src/modules/theme.ts) stays a
fixed ladder of five re-checks at 250ms, 750ms, 2s, 5s and 10s. It does not stop early.

**Context.** The v1.5.0 plan proposed cancelling the remaining timers once two consecutive
detections agreed. The appeal is tidiness, not performance: each step is one `matchMedia`
read and a class comparison, which is unmeasurable against a Gmail page load.

Against that, the whole reason the ladder exists is that Gmail's real background can arrive
very late. Two early detections agreeing proves only that Gmail had not repainted yet, which
is exactly the case where the 5s and 10s steps are the ones that do the work. Stopping early
would trade real robustness on a slow connection for an imaginary saving, and it would fail
in precisely the conditions that are hardest to reproduce and to report.

**Consequences.** A `system`-mode tab performs five cheap checks in its first ten seconds,
whether or not it needs them. The ladder is not the only source of truth in any case: the
attribute observer, the `<head>` stylesheet observer, `load` and `visibilitychange` all feed
the same `check()`, and `check()` is idempotent, so a redundant step costs a comparison and
nothing else. Recorded as a decision rather than an omission, and cross-referenced from the
constant so the next reader does not re-propose it.

## ADR-016: One marketing site, in its own repository, with the policy checked from CI

**Decision.** The marketing site lives only in
[PalWorks/Gmail-Labels-As-Tabs](https://github.com/PalWorks/Gmail-Labels-As-Tabs). The
`website/` folder and its deploy workflow are deleted from this repository and GitHub Pages
is disabled here. CI fetches the published privacy policy and fails if it stops describing
this code.

**Context.** The site was split out into its own repository on 2026-03-03, but the folder
left behind here kept its Pages workflow, so two sites served the same product from
`palworks.github.io/Gmail-Labels-As-Tabs` and `palworks.github.io/Gmail-Labels-Queries-As-Tabs`.

That is not untidiness, it is a compliance failure waiting to be noticed. Two privacy
policies existed. The Web Store listing named one, the extension's own Help button linked
to the other, and the policy that was correct for 1.5.0 was on the copy nobody pointed at,
while the one a reviewer would read still claimed the extension transmits nothing, months
after the feedback relay shipped. Preparing the 1.5.0 submission, the first attempt at a
fix updated the wrong copy, which is the clearest possible evidence that a human cannot be
expected to keep two of these straight.

Keeping the site separate was chosen over merging it back. The separate repository is
strictly ahead: SEO metadata, `robots.txt`, `sitemap.xml`, Search Console verification and
a `/contact` route, none of which exist in the copy here. It also keeps marketing edits out
of the Actions context that builds a security-sensitive artefact, and lets the site change
without touching a repository under store review.

Merging would have bought one real thing, which is a policy that cannot drift from the
code. That is bought here instead by a CI step that fetches the **published** page and
asserts it names every outbound host the extension can reach, every permission the manifest
declares, and the analytics the site itself runs, and that the bundle carries no API key.
Checking the deployed page is stronger than co-location, because what a reviewer reads is
the deployed page and not a file in a tree.

**Consequences.** The extension's own Help link had to move: it pointed at the site being
retired and would have 404'd for every installed user. It then opened `#/contact`, a real
route, rather than the `#/#contact` it used, which was not one. Since the site was
prerendered to real paths (1.8.0), it opens `/contact/`; the hash link still redirects.

CI depends on an external site being reachable. That is deliberate. If the privacy policy
cannot be produced, the release should not proceed.

The website deploys only on manual dispatch, so a change to the policy is not live until
someone runs it. That is stated in that repository's README beside the policy itself, and
in [PLAYBOOK.md](PLAYBOOK.md) as a numbered step in cutting a release, because "edited but
not deployed" is a worse state than "never edited".

## ADR-017: Unhandled promise rejections are a build failure

**Decision.** Enable `@typescript-eslint/no-floating-promises` and `no-misused-promises`
as **errors** over `src/`, with type-aware linting turned on for that override in
[.eslintrc.json](.eslintrc.json). Every `chrome.*` call that is genuinely
fire-and-forget states so at the call site through `catchChromeError` or
`ignoreChromeError` in [src/modules/extensionContext.ts](src/modules/extensionContext.ts).

**Context.** Four user-visible bugs were fixed in the run-up to 1.5.0. They read as four
unrelated defects and were found weeks apart by a person clicking things:

**Table DT1: ADR-017: Unhandled promise rejections are a build failure**

| Symptom | Actual cause |
|---|---|
| "Manage all accounts" did nothing, since v1.2.1 | A blocked navigation whose rejection nobody held |
| A theme click in an old tab did nothing | A rejected storage write in an orphaned context |
| Uninstall closed its dialog and did not uninstall | `sendMessage` into a dead context, promise dropped |
| The options page never opened from Gmail | The same, one layer down |

They are one bug. A promise rejected, no handler existed, and the only trace was a console
entry in a tab nobody had open. The common repair, add a `.catch` where the bug was
reported, fixes the instance and leaves the class, which is why the same defect kept
arriving wearing different clothes.

Turning the rule on found **25 more** in a single pass, across the service worker, the
options page, the welcome page, the content script and two modals. That ratio is the
argument: manual review had caught four in four months, and the compiler caught
twenty-five in one command.

`no-misused-promises` is included because three of the twenty-five were not floating at
all. They were `async` functions assigned to a callback the renderer types as
`() => void`: delete and reorder in the managed tab list, where a rejected storage write
left the row on screen with nothing said.

**Consequences.** Linting `src/` now needs type information, so `npm run lint` is slower.
That cost is paid once per run and bounded; the alternative was paying it per release in
user-reported silent failures.

A rule that reports nothing is indistinguishable from a rule that is absent, so
[test/repoConsistency.test.ts](test/repoConsistency.test.ts) asserts the override still
exists, still carries `parserOptions.project`, and is still set to `error` rather than
`warn`: `npm run lint` is gated on zero **errors** and tolerates warnings, so a
downgrade would have retired the guard without failing anything.

Three call sites are marked `void` with a comment, not given a handler, because the
function already reports its own failure to the user: `loadInboxSDK`, `loadSettings` and
`applyTemplate`. `void` here means "audited", not "ignored".

The linter cannot see two shapes, so they were fixed by hand and are called out in the
code: an `async` callback passed to `setInterval` (the account poller in
[src/content.ts](src/content.ts)), which has nowhere to reject to, and a `.then()` chain
whose rejection is handled by its eventual caller rather than in place.

## ADR-018: Onboarding demonstrates inside the panel, over Gmail

**Decision.** One wizard module
([src/modules/onboarding/wizardView.ts](src/modules/onboarding/wizardView.ts))
renders both onboarding surfaces. It carries a working miniature of the tab bar
*inside* the panel, above the narration. It is shown as a modal over Gmail
whenever a Gmail tab exists, and as the standalone welcome page when none does.
The toolbar icon gains a popup menu so the tour has somewhere to live after
install.

**Context.** The old welcome page was a separate tab listing three things the
extension does, in prose, next to three numbered cards. It made two bets that
both lost: that a new user reads, and that they will still remember in Gmail
what they read on another tab.

The first attempt at fixing it animated the real Gmail page **behind** a dimmed
modal, so the wizard narrated while the product demonstrated. On paper that is
the strongest possible demo. In practice it splits attention across two places
and then dims the half the reader is meant to watch, so whether the point lands
depends on whether they happen to be looking at the right moment. The product
owner spotted it immediately on the first preview. Moving the demonstration
inside the panel is the correction: it sits a few lines under the sentence
describing it, at full contrast, and there is nowhere else to look.

Every slide also carries a caption naming what the miniature is doing. That is
not decoration. It is the fallback for every case where motion does not land:
the reader skipped ahead, the tab was in the background, or
`prefers-reduced-motion` switched the animation off entirely. Motion may
reinforce a message; it may never be the only thing carrying one.

**Over Gmail** rather than in a tab, because it buys one thing a separate page
cannot: choosing a theme on the last slide retints the user's real tab bar while
they watch, since the write goes through `setGlobalTheme` and every open Gmail
tab already listens on that key. The standalone page survives as the fallback,
and mounts the same wizard, a second copy of the copy, the choreography and the
chooser would have drifted within a release.

**Consequences.** The toolbar icon now opens a menu instead of toggling the
settings modal. That costs the most common action one extra click, which is why
Configure tabs is first and largest. It buys a home for the tour, for help, and
for an icon that does something useful on a non-Gmail tab; previously clicking
it anywhere but Gmail did nothing at all.

`chrome.action.onClicked` never fires once `default_popup` is set, so that
listener was deleted rather than left as code that cannot run.

On install the worker cannot message an open Gmail tab: until it reloads, that
tab is running no content script and the message reaches nothing. It sets a flag
in `chrome.storage.local` and reloads those tabs, which is what makes the tab
bar appear at all, and the freshly injected script consumes the flag. The flag
is cleared as it is read, so the tour opens in one tab rather than in every
Gmail tab the user has open.

The wizard declares its own colour tokens rather than inheriting toolbar.css,
because the welcome page never loads toolbar.css and a wizard that looked right
in only one of its two homes would be worse than no sharing at all. That
independence is why it needed its own contrast test: nothing else reads those
tokens, so nothing else would notice them drifting.

Onboarding copy is structured data, not HTML strings, so every segment renders
through `textContent`. No onboarding copy can reach `innerHTML`, which keeps the
whole feature outside the blast radius of
[test/htmlSinks.test.ts](test/htmlSinks.test.ts) rather than inside it with an
exemption.

Message names moved to [src/modules/messages.ts](src/modules/messages.ts), a
leaf module with no imports. `OPEN_OPTIONS_PAGE_ACTION` had lived in
`settingsModal.ts`; importing it into the popup would have pulled the settings
modal, the tab manager and the import and uninstall modals into a page that
renders four buttons. A message name is a contract between two bundles, and
keeping it in a leaf is what stops the contract dragging an implementation with
it. The popup bundle is 1 KB.

## ADR-019: Every surface resolves 'system' through Gmail, and a guard says so

**Decision.** No module may decide what 'system' means by asking
`prefers-color-scheme` alone. Each surface resolves it from Gmail's own theme
and falls back to the OS only when Gmail's theme is unknown:

**Table DT2: ADR-019: Every surface resolves 'system' through Gmail, and a guard says so**

| Surface | How it learns Gmail's theme |
|---|---|
| Tab bar and in-Gmail modals | `resolveSystemTheme()`: samples the live Gmail DOM |
| Onboarding wizard | Asks its host, which is one of the two below |
| Options page, welcome page, toolbar menu | `detectedGmailTheme` in `chrome.storage.local`, published by any content script |

[test/repoConsistency.test.ts](test/repoConsistency.test.ts) fails any `src/`
module that reads `prefers-color-scheme` without also naming a Gmail theme
source.

**Context.** The rule itself is not new. It is stated at the top of
[src/modules/theme.ts](src/modules/theme.ts) and is the reason that module
exists: Gmail's theme is an account setting, so a user on a dark desktop can be
reading a light Gmail, and matching the OS there makes the tab bar stand out
instead of blending in, the one thing it must not do.

The onboarding wizard shipped in 1.6.0 broke it in a single line. It called
`window.matchMedia('(prefers-color-scheme: dark)')` directly, so on the
reporter's machine, dark desktop, light Gmail, 'system' selected, it rendered
itself dark over a light inbox, inside a modal sitting on that inbox.

Nothing caught it, and the reason is worth recording. There were twenty theme
assertions across the suite, and every one of them set an explicit 'light' or
'dark'. Not one exercised 'system' on a machine where the two sources disagree,
which is the only configuration in which the bug is visible. A hundred tests of
the two easy cases say nothing about the third.

**Consequences.** `WizardHost.resolveSystem()` is **required**, not optional.
Making it optional with an OS default would have reintroduced the bug for the
next host by silence; requiring it meant the compiler named both existing hosts
the moment the interface changed.

The wizard re-resolves on every slide change rather than caching the value from
when it opened. Gmail paints its real background well after injection and the
user can switch Gmail's theme without reloading, so a value read once is a
value that can be wrong a second later. See ADR-015.

Three further places were corrected in the same pass, all the same mistake:

- The welcome page removed `data-theme` for 'system' and let welcome.css's
  `prefers-color-scheme` block decide, which is the OS. It now stamps the
  resolved value, and that block is the pre-JavaScript default only.
- The toolbar menu followed the OS. It is browser chrome, so that looked
  defensible, but a dark menu hanging off an otherwise light extension is the
  mismatch the theme setting exists to prevent.
- `finalizeInit` rendered the tab bar *before* applying the theme, so until
  `force-light` landed the bar fell back to toolbar.css's own media query, a
  one-frame dark flash for exactly this user.

The guard strips comments before scanning. Its first version failed on the
comment in `content.ts` that explains the fix above, which mentions
`prefers-color-scheme` by name: the same self-matching mistake the dead-CSS
probe made in 1.5.0.

What the guard does **not** prove is that Gmail is consulted *first*. A file
could name both and still get the order wrong. Ordering is covered by unit
tests per surface instead, each asserting the reporter's configuration: OS dark,
Gmail light, 'system' selected, result light.


## ADR-020: An unknown theme is drawn as nothing, and a page opens in what it last painted

**Date:** 2026-09-22
**Status:** Accepted
**Context:** v1.6.2

Two reports, a day apart, of the same shape. The tab bar appeared over Gmail as
a black slab, settled to the real theme, and only then filled with tabs. The
options page opened black, drew its elements, and then turned light.

Neither was a wrong final state. Both were a surface painting a colour before
it had any right to one, and then contradicting itself in front of the user.

There are three windows where that can happen, and they have different causes:

1. **Injection runs ahead of theming.** `attemptInjection()` inserts the tab bar
   the moment it finds somewhere to put it; `finalizeInit()` reads the stored
   theme on its own schedule. Measured on a real Gmail load: 318ms with no
   theme class on `<body>` at all.
2. **'System' can be applied and still be a guess.** Gmail paints its own
   background late, so `detectGmailTheme()` returns null at first and the only
   answer available is the OS preference, which ADR-019 exists because it is
   so often wrong.
3. **Every `chrome.storage` read yields.** An extension page must paint
   something between "HTML parsed" and "storage answered", and painted its
   stylesheet's default. For the options page, whose base tokens are dark, that
   default is a black page.

### Decision

**Where the surface sits on top of something else, draw nothing.** The tab bar
has a background only when the theme is known: transparent before that, so what
shows through is the Gmail already on screen, with a 250ms fade when the real
colour arrives. A guessed 'system' resolution is marked `theme-unresolved` and
keeps the bar transparent even though a class has been applied.

**Where the surface is the whole page, open in what this browser last painted.**
`localStorage` is the only storage a page can read without yielding, so
[src/themeBoot.ts](src/themeBoot.ts) reads a cached resolved theme and stamps it
as the first thing inside `<body>`, before any content is parsed.

**With nothing cached, open light.** Not the OS. `getGlobalTheme()` returns
`light` when nothing is stored, so light is what the extension is actually set
to; asking `prefers-color-scheme` there would be ADR-019's bug in the one place
that has no chance to correct itself before the user sees it.

### Consequences

Transparency cannot get stuck. `watchGmailTheme` tracks whether Gmail's
background was ever readable and commits the guess when the settle ladder runs
out, because a bar that stays invisible looks broken where a bar of the wrong
colour merely looks wrong.

The cache can go stale in exactly one way: the theme changed from the in-Gmail
modal, which is another origin and cannot write it. One frame, then corrected.

A guessed theme is no longer published as `detectedGmailTheme`. That key is how
the toolbar menu and the welcome page learn what Gmail looks like when they
have no Gmail DOM of their own, and they were being handed the desktop's
preference labelled as Gmail's, in exactly the case they needed telling about.
An absent key already meant "fall back to the OS".

### Alternatives considered

**Paint the guess faster.** A synchronous `chrome.storage` read does not exist,
and a faster wrong colour is still a wrong colour.

**Hide the page until themed** (`visibility: hidden` until a class lands). It
trades a flash for a blank page, and a blank page that never resolves is a
worse failure than a wrong colour. Rejected for the same reason the ladder
commits its guess.

**Invert the options page stylesheet so light is the base.** It would fix the
common case and break the dark one, and it means rewriting every
`body.theme-light` override in an 1,100-line file to no benefit a cache does not
already give.

### What is guarded

The position of the boot script, not its presence: the same script deferred, at
the foot of the page, or folded into the page's own bundle fixes nothing and
looks identical in review. `test/repoConsistency.test.ts` fails if it is not the
first thing inside `<body>` on any extension page, and the check is mutation
tested against a page that loads it late.

What no guard can prove is the absence of a flash, which is a frame rather than
a value. That was verified by sampling the computed background on every
animation frame, before and after, in the reported configuration: 4 dark frames
before and 0 after on the tab bar, 2 and 0 on the options page.

## ADR-021: No third-party library runs inside the user's mailbox

**Date:** 2026-09-23
**Status:** Accepted
**Context:** after v1.6.2

`@inboxsdk/core` was 1.03 MB of a 1.09 MB content script and had never executed
a single line of its own API in a shipped build. Its page world is injected
only with the `scripting` permission, which this extension does not declare, so
`InboxSDK.load()` never settled and never rejected. That combination is the
worst one available: no feature, no error, no way to notice.

The question deferred for four releases was whether we would eventually want it.
Two pieces of evidence closed it.

First, an inventory of what a real user of the SDK gets. A competitor's shipped
build calls `ButterBar`, `Widgets.showModalView`, `Router.handleAllRoutes`,
`Router.goto`, `Toolbars.addToolbarButtonForApp` and `User.getEmailAddress`.
Every one of those except ButterBar we already do by hand, tested, in code we
own.

Second, and decisive: **InboxSDK does not solve Gmail's obfuscated class names.
It hardcodes them.** `inboxsdk.js` in `node_modules` carries `.dw .nH > .nH >
.no`, `T-I J-J5-Ji ztGYyc T-I-atl L3` and `pM aRw` as literal strings. What the
megabyte buys is not a technique, it is someone else maintaining a selector list
and shipping updates when Gmail changes. Verified separately that Gmail's class
names are identical across installations and vary only by Gmail build, so that
list is a maintenance contract, not a capability.

### Decision

Remove it, and treat "no third-party code in the content script" as a property
worth keeping rather than an accident.

### Consequences

- The content script is 72,159 bytes. `dist/pageWorld.js`, 583,907 bytes, is no
  longer built or shipped.
- `api.inboxsdk.com/api/v2/errors` and `register.inboxsdk.com` are no longer
  present in any shipped file. They were never contacted, verified over a
  25-second Gmail load, but their presence in a package whose listing says
  nothing leaves the browser was a disclosure risk we no longer carry.
- We own the Gmail DOM coupling outright. That is the real cost, and it is the
  reason the next piece of work is a drift canary rather than a feature.
- If Gmail notifications ever become worth having, the answer is our own strip,
  not a megabyte of someone else's.

## ADR-022: Read Gmail's class names, never write them

**Date:** 2026-09-23
**Status:** Accepted
**Context:** v1.7.1

Adding an item to Gmail's own label menu means depending on Gmail's markup,
which is obfuscated and changes when Gmail ships a build.

The first thing established was what actually varies. Gmail's class names are
**not** randomised per installation: on 2026-09-23, two independent Chrome
installations with different `--user-data-dir` values and different Chrome patch
builds produced byte-identical strings (`J-M J-M-ayU aka`, `J-N`, `J-N-Jz`,
`J-Kh`, `pM aj0`) and identical element counts. A competitor's shipped bundle
hardcodes the same strings, unchanged between its May and July 2026 builds, and
one of its selectors has since rotted for everybody at once.

So the risk is not that a hardcoded selector is wrong for some users. It is that
it is right until the day it is wrong for all of them.

### Decision

`src/modules/labelMenu.ts` hardcodes no Gmail class name. It finds the menu by
`[role="menu"]`, finds an ordinary item by `[role="menuitem"]` without
`aria-haspopup`, clones that item and replaces its text. The clone inherits
whatever Gmail calls it that day. The label name comes from
`[data-label-name]`, with `data-tooltip` and a `#label/` href as fallbacks.

`src/utils/selectors.ts` keeps the five class names the tab bar still needs, in
one place, deliberately.

A guard in `test/repoConsistency.test.ts` enforces the split: an obfuscated-looking
class in a selector anywhere else in `src/` fails the build.

### Consequences

- A Gmail rename is not an event for this feature.
- The item is styled by Gmail, so it cannot drift away from the menu around it.
  We ship no CSS for it at all.
- The guard is the load-bearing part. This design erodes silently: one `J-N`
  pasted into a selector at 11pm makes a bug go away and leaves no diff that
  looks wrong.
- What we still depend on is structural, and is watched daily by the canary in
  ADR-023: ARIA roles on the menu and its items, and a readable label name.

## ADR-023: Watch the drift, and let the users we cannot see report it

**Date:** 2026-09-23
**Status:** Accepted
**Context:** v1.7.1

ADR-022 removes the class-name risk but not the structural one. Two things were
built before the feature, deliberately, because both are useful even if the
feature is cancelled.

**A drift canary** (`scripts/canary/`) clones the signed-in profile's cookies,
runs headless Chrome on a private port, loads the built extension through CDP
`Extensions.loadUnpacked`, opens a real label menu and asserts the contract. It
runs daily as a systemd user timer and escalates on the **second** consecutive
failure, with a desktop notification and a deduplicated GitHub issue.

Three of its design choices came from being wrong first:

- **SKIPPED is not FAIL.** A canary that cries wolf when a cookie expires is
  ignored inside a fortnight.
- **A failing run never overwrites `fingerprint.json`.** The first version did,
  destroying the baseline needed to diagnose the failure it had just reported.
- **It clicks once and waits, rather than retrying quickly.** Measured: a loop
  clicking every 2.3 seconds for 152 seconds never opened the menu, while a
  single click with a 12-second window opened it in 4.1 seconds on the same
  profile. The second click lands while Gmail is still opening the menu and
  cancels it.

**A local health signal** covers what the canary cannot: one account, one Gmail
build, one A/B bucket, one machine that has to be on. The content script records
whether its last attempt worked; the options page shows one row and a button
that copies a short diagnostic. Nothing is transmitted, on any schedule or
trigger, and the diagnostic carries no address, label name or tab title.

### Consequences

- No new permission and no new outbound host, so the published privacy policy
  and the store listing's data-usage answers are unchanged.
- The canary's git history becomes the dataset nobody had: how often this
  actually drifts. `fingerprint.json` is rewritten only when something it
  records moves.
- It is coupled to one developer machine being switched on. That is accepted:
  the alternative is Gmail credentials in CI, which is not acceptable.

**Amended by ADR-027 and ADR-028 (v1.8.0).** Health gained a second component
(`senderIcons`) and a `degraded` status, and each component now owns its own
`chrome.storage.local` key (`integrationHealth.<component>`), written with one
`set` and no read. The shared object this ADR introduced was read-modify-write,
which loses one component's verdict the first time two components record at
once. The old key is still read so an upgrade does not blank the row. The canary
gained the sender icons contract and alerts that reach Google Chat.

## ADR-024: The highlight under the pointer is learned, not written down

**Date:** 2026-09-23
**Status:** Accepted
**Context:** v1.7.2

The first user of the "Show as Tabs" item noticed within a minute what no test
had: every item in Gmail's menu lights up grey under the pointer, and ours sat
there dead.

The cause is more interesting than the symptom. Gmail does not highlight with a
`:hover` rule. Measured against a live inbox on 2026-09-23, a hovered item goes
from `class="J-N"` to `class="J-N J-N-JT"` and its background from transparent
to `rgb(238, 238, 238)`, and a sweep of every stylesheet in the page found **no
`:hover` selector that matches the item at all**. The highlight is added by
Gmail's own `jsaction` handler. ADR-022's clone strips that wiring on purpose,
so it inherits the look of a row at rest and nothing else.

Writing `J-N-JT` into the source would fix it in one line and break the rule the
whole feature rests on.

### Decision

Ask Gmail rather than assume. At the moment the item is built, hover one of
Gmail's own ordinary items with a synthetic `mouseover`, read which class
appeared, hover out, and restore that element's `class` attribute to exactly
what it was. All of it happens inside a single turn of the event loop, between
building the clone and showing it, so nothing is ever painted highlighted. What
was learned is then applied to our item on `mouseenter` and `focus`, and removed
on `mouseleave` and `blur`, because Gmail will never clear a class on an element
it does not know exists.

Two guards on what is copied:

- **At most four classes.** More than that is not a highlight, it is some other
  handler doing something not understood, and imitating it blind is how an
  extension starts looking like a Gmail bug.
- **A wash if nothing is learned.** A translucent overlay over the menu's own
  background, dark on light and light on dark, decided by the luminance of the
  first ancestor that actually paints. A menu that inherits its background
  reports `rgba(0, 0, 0, 0)`, and reading that as black would put a dark wash on
  a light Gmail: invisible, which is worse than no highlight at all.

### Consequences

- Still no Gmail class name in our source, so the `repoConsistency` guard that
  enforces ADR-022 stays green and a Gmail rename remains a non-event.
- Verified through Chrome's real input pipeline, not a dispatched event: our
  item goes `J-N` to `J-N J-N-JT` with background `rgb(238, 238, 238)` under a
  real pointer, and back to rest on leave, while Gmail's own item is untouched.
- The canary gained a sixth check, `HOVER`, which asserts our item reacts and
  records what Gmail's own highlight currently is. A move from class to
  stylesheet would show in the fingerprint diff without failing anything,
  because the wash covers that case.
- The wash's two colour literals live in a `.ts` file, which the contrast guard
  forbids by default. They are allowlisted with the reason, because no
  stylesheet of ours reaches a node inside Gmail's menu and there is no
  foreground of ours for them to contrast against.

## ADR-025: The tab that was already open is injected into, not reloaded

**Date:** 2026-09-24
**Status:** Accepted
**Context:** v1.7.3

Chrome runs a content script in pages loaded **after** an extension is
installed or updated, and in no page that was already open. Two consequences,
both reported by a user:

- The Gmail tab a new user has open while installing sits there without a tab
  bar until they reload it.
- Every extension update, including the ones Chrome performs in the background
  at a moment nobody chose, leaves every open Gmail tab running an orphaned
  copy: its DOM is still on screen and clickable, and its every `chrome.*` call
  throws.

Until now the install hook answered this by reloading the user's Gmail tabs.
That works, and it costs the user an open compose window, the thread they were
reading and their place in it.

### Decision

The worker reaches those tabs itself. On `onInstalled` for `install` **and**
`update`, it queries every Gmail tab, sends each one a `PING`, and where nothing
answers injects `css/toolbar.css`, `css/onboarding.css` and `js/content.js` with
`chrome.scripting`. This costs one permission, `scripting`, which injects this
extension's own content script into `mail.google.com` and nothing else.

**The reload survives as the fallback**, not the plan: a tab that cannot be
injected into is reloaded rather than left without a tab bar.

Answering the ping at all is the answer. An orphaned script cannot answer,
because its context is gone and the send rejects, which reads as "not there" and
is exactly right.

A discarded tab is left alone: it will load the content script itself when the
user comes back to it, and waking it spends their data to change nothing they
can see. `tab.status` is deliberately **not** consulted, for a reason that had to
be measured: a fully loaded, fully usable Gmail tab reports `status: 'loading'`
indefinitely, because Gmail holds a request open for its live updates. A first
version skipped loading tabs to avoid double injection and so skipped every
Gmail tab there was.

### The handover, because two copies in one page is the normal case

An update leaves the old copy running. Two copies fighting over the same DOM
would leave the user unable to tell which tab bar is live, so
[src/modules/handover.ts](src/modules/handover.ts) defines the exchange: the
arriving copy announces itself on a `document` event, clears the page furniture
the previous copy left, and registers to stand down in turn. The copy already
there disconnects its observer, drops its label-menu hook and removes its own
DOM.

The announcement is a **DOM event, not a `chrome.*` message**, because an
orphaned script can no longer receive a message but can still hear an event: it
costs nothing it has lost. It is dispatched **before** the arriving copy
registers its own listener, so a copy cannot shut itself down on arrival.

### Consequences

- Installing no longer reloads anyone's Gmail. The tab bar simply appears.
- One version's worth of imperfection was unavoidable and was measured rather
  than assumed: a 1.7.2 copy predates this protocol and cannot stand down.
  Upgrading 1.7.2 to 1.7.3 against a real signed-in Gmail left one tab bar,
  populated, the page not reloaded, and exactly one "Show as Tabs" item in
  Gmail's menu. The orphaned copy re-adds an empty bar only if the live bar is
  removed, which happens only if something removes it deliberately. It is gone
  the moment that tab is reloaded.
- The development loop is fixed by the same code: measured on 2026-09-24, the
  Reload button at `chrome://extensions` fires `onInstalled` with
  `reason: 'update'` and `previousVersion` equal to the version being installed.
- Two lists of file paths now describe one thing, the manifest's and the
  worker's. `test/repoConsistency.test.ts` fails if they drift, because the
  failure mode is silent: the injection succeeds and the bar comes up unstyled.
- The published privacy policy stated that the extension has no `scripting`
  permission. That sentence has to change before this ships, and the CI step
  that fetches the live policy now reads the permission list from
  `manifest.json` rather than a hardcoded copy.

## ADR-026: The most specific tab wins

**Date:** 2026-09-24
**Status:** Accepted
**Context:** v1.7.4

Gmail addresses a nested label as one encoded path: `Delete/OnlineOrderNotifications`
is `#label/Delete%2FOnlineOrderNotifications`. Two consequences pull in
opposite directions.

A tab cannot match its label exactly, because opening a thread inside a label
reads `#label/Work/FMfcgzQbgClc...`, and the tab for Work should stay lit while
that thread is being read.

A tab cannot match by substring either, which is what it did until now: every
parent is a prefix of its children, so opening a sublabel lit the parent's tab
as well, and the bar showed two current views at once. Reported with a
screenshot on 2026-09-24.

### Decision

A label tab matches its own label **and anything nested under it**, on the path
separator rather than on a bare prefix, so "Delete" does not match "Deleted
Items". Among the tabs that match, **only the longest one stays active**.

The child's path is longer than its parent's, so a sublabel with a tab takes
the highlight alone. A parent keeps it only while the open sublabel has no tab
of its own, which is the one case where "you are inside Delete" is the most
specific thing the bar can say. An open thread adds a segment that belongs to
no tab, so the label it was opened from keeps the highlight, which is the
behaviour the old substring test was really there for.

### Consequences

- The label path is decoded once and compared as text, rather than compared
  against a re-encoded guess at what Gmail would have written. A malformed
  escape sequence falls back to the raw string instead of throwing and taking
  the highlight with it.
- Nine tests in [test/tabs.test.ts](test/tabs.test.ts) pin the rule, including
  the same-prefix decoy and the open-thread case, because the obvious
  "simplification" back to an exact match would silently unlight a tab whenever
  a thread is open.

## ADR-027: Sender icons, built on ARIA with a fallback behind every step

**Date:** 2026-09-29
**Status:** Accepted
**Context:** v1.8.0

A user asked for what the "Gmail Sender Icons" extension (Digital Inspiration,
v4.0) does: a chip in each inbox row naming the sender's organisation, with its
icon. That extension is sixty lines of its own on top of InboxSDK 2.1.62, a
snapshot built on 2024-07-19. Reading InboxSDK's source settled whether to reuse
it, and the answer is ADR-021's again, with two findings of its own:

- InboxSDK finds rows by `.bGI.nH` → `[gh=tl]` → `div.Cp` → `tbody`, and places
  its label in `td.a4W div.xS div.xT`, styled with Gmail's own label classes. It
  is the same obfuscated markup a hand-written module would use. What it adds is
  lifecycle plumbing: a MutationObserver per row that re-adds the label when
  Gmail re-renders it.
- Called as that extension calls it, `InboxSDK.load(2, key)` defaults to
  `globalErrorLogging: true` and `eventTracking: true`: error reports with
  censored HTML go to `api.inboxsdk.com/api/v2/errors`, and usage events with a
  hashed user email go to the same host. The whole feature also waits on a page
  world script injected through the service worker, so a worker that is slow to
  answer leaves every row without a label and no error anyone sees.

Measured on 2026-09-29 against a live inbox of 43 rows: every row is
`tr[role="row"]` with an id, every row carries its sender in an `email`
attribute and an identical `data-hovercard-id`, and every row's
`[role="link"]` wraps the subject container. Gmail's CSP has no `img-src`
directive. Both of Google's favicon endpoints return a 16px placeholder for a
domain with no icon when 32px is asked for.

### Decision

Build it in `src/modules/senderIcons.ts`, in the content script alone, with no
page world and no service worker round trip, and give every step a fallback
that ends in drawing nothing:

- **Rows:** `tr[role="row"][id]` in `[role="main"]`, then the class Gmail used
  for those rows the last time ARIA worked (learned at runtime, kept in
  `chrome.storage.local`), then `SENDER_ROW_FALLBACK` in the registry.
- **Sender:** the `email` attribute, then `data-hovercard-id`. The first
  participant who is not the user names the thread.
- **Placement:** the first child of the row's `[role="link"]`, then the learned
  subject class, then `SENDER_SUBJECT_FALLBACK`, then the sender's own cell.
- **Icon:** a lettered badge, drawn at once without any request. Only if the
  user turned on website icons, a favicon for the host, then for the
  registrable domain, from `t0.gstatic.com` (which carries no Google account
  cookies) and then `www.google.com/s2`. It replaces the badge only after it has
  loaded and proved larger than the placeholder.
- **Re-rendering:** one observer on the list rather than one per row, which
  rescans inside its own callback so a chip is back before the browser paints.
  The chip put back is the node Gmail discarded, kept per row, so its icon is
  already decoded. That reuse is InboxSDK's idea, and the one part of its
  approach copied.

Off by default. Website icons are a second, separate opt-in, because they are
the only part that makes a request; what is sent is the domain, never the
address, name or subject, with no referrer, once per domain. Mailbox providers
(`gmail.com`, `outlook.com`) show the sender's initial by default rather than
the provider's icon on every personal row; the provider style is an option.
The chip is ours, styled from `toolbar.css` tokens rather than Gmail's label
classes, and every badge colour holds white text at AA.

### Consequences

- A third outbound path, disclosed wherever the other two are, and gated by the
  same test: `test/repoConsistency.test.ts` now checks the hosts named in
  `senderIcons.ts` as well as the service worker's. No new permission.
- A fallback that held is recorded as `degraded` in `health.ts`, and the canary
  checks the same chain daily (ADR-028), so a Gmail change shows up while the
  feature still works rather than after it stops.
- Slow or blocked networks cost nothing visible: at most four icon requests in
  flight, eight seconds each, and five unreachable hosts in a row pause fetching
  for ten minutes. Verified in Chrome 154, Edge 154, Opera 152 and Chromium 151,
  with icons allowed, blocked, delayed five seconds, off, and the feature off.
- The registry grows from five class names to seven. Both new ones are
  fallbacks, not the primary path, and the canary proposes a replacement for
  either when it stops matching.
- Split reading pane and Multiple Inboxes have not been measured live. The
  module handles the split pane's continuation rows the way InboxSDK does, and
  fails closed on any structure it does not recognise.

## ADR-028: Alerts that reach a person, and fallbacks that refresh themselves

**Date:** 2026-09-29
**Status:** Accepted
**Context:** v1.8.0

The drift canary (ADR-023) told its owner through a desktop notification and a
GitHub issue: one only seen at the machine, and one only seen when someone
looks. The request was to be pinged in Google Chat when something breaks, and
for the weak links in the code to be kept current without waiting to notice.

### Decision

**Alerts.** `scripts/canary/notify.mjs` posts to a Google Chat incoming webhook.
The webhook is a credential, so it lives in
`~/.config/gmail-labels-as-tabs/alerts.env` (mode 600, created by
`install-canary.sh --alerts`) and never in the repository, and it is never
printed. Only a `chat.googleapis.com/v1/spaces/...` URL is accepted. Delivery is
three attempts of ten seconds; a 4xx other than 429 is not retried. Each kind of
break has its own thread, and a recovery is announced in the thread of what
broke. `run-canary.sh` keeps deciding when: the second consecutive failure, then
weekly.

**A verdict between PASS and FAIL.** The canary exits 5, `DEGRADED`, when the
feature works but a fallback is doing the work, or a shipped fallback has stopped
matching and would not hold next time, or a favicon provider has stopped
answering. It escalates like a failure but is worded as a warning and opens no
issue.

**Refresh.** Weak links are refreshed at two levels.

- In every user's browser, while the ARIA path works, the sender icons module
  records what Gmail calls the same elements today, and tries that before the
  value this release shipped with.
- On the canary's machine, when a shipped fallback stops matching while the
  ARIA path still finds the elements, the right new value is known exactly. The
  canary writes it to `selector-proposal.json`, and `propose-selectors.mjs`
  applies it to `src/utils/selectors.ts` in a throwaway git worktree, runs the
  tests that exercise it, and opens a pull request. It never merges, it opens at
  most one pull request per value, and it may change only the two sender
  fallbacks, each only to a plain class selector.

### Consequences

- The label menu has nothing to refresh: it hardcodes no class name (ADR-022).
  Only the sender fallbacks are refreshable, because they are the only Gmail
  values written into the source that a canary can re-derive with certainty.
- Nothing about this reaches users on its own. A refreshed selector ships in a
  release like any other change; the in-browser learning is what bridges the gap.
- Alerts depend on one machine being on, as the canary does. The in-product
  health row remains how users on other Gmail builds can tell us.
- The escalation logic is tested end to end in a sandbox
  (`test/canaryRun.test.ts`) with stub `gh` and `notify-send`, so a change to it
  cannot open a real issue or post a real message from a test run.

## ADR-029: What the pre-submission audit of 1.8.0 changed, and why

**Status:** Accepted, 2026-09-30, in 1.8.1

### Context

Before 1.8.0 was submitted, six reviews read the codebase against itself: the
lifecycle and messaging layer, storage, everything that touches Gmail's page, the
extension's own pages and the generated Apps Script, the tooling and the two
repositories' agreement, and dead code against the documents. Each finding was
reproduced before it was fixed, and each fix came with a test that failed first.
The decisions below are the ones a later change could quietly undo.

### Decisions

- **A copy that stands down takes everything it registered with it.** Two live
  copies of one version share `chrome.runtime`, which happens whenever a Gmail tab
  is still loading at install. `content.ts` keeps a disposer for every listener on
  a shared object (the extension's events, `document`, `window`, the theme
  watchers) and runs them all in `standDown`. A first-run tour the leaving copy
  consumed is handed on by a `gmailTabs:tourHandover` event, deferred a turn
  because the arriving copy clears the page right after. This extends ADR-025.
- **The page-world interceptor wraps XHR once per page, not once per injection.**
  The first copy wraps; each later one swaps in its own parser through a hook on
  `window`. Wrapping again stacked the parsers, one per update the tab outlived.
- **A worker start that no lifecycle event explains is an enable.** Enabling fires
  neither `onInstalled` nor `onStartup`, so the worker adopts the open Gmail tabs
  once per session, remembered in `chrome.storage.session`, which Chrome clears on
  disable. Adoption pings first, so a live tab is left alone.
- **Cleanup rules search what is still to do.** Archive adds `in:inbox`, Mark read
  adds `is:unread`, batch calls go 100 threads at a time, and a run stops starting
  work after five minutes. Rules may belong to Gmail category tabs
  (`#category/<name>`, searched `category:<name>`), which is what the Promotions,
  Social and Updates templates always meant.
- **A rule edit is a delta.** `patchRule` carries only the changed fields, applied
  inside the op queue, so two quick edits cannot write each other back.
- **Every failed save is visible.** Production builds drop the console, so a
  failure that is only logged is a failure nobody sees. `describeWriteFailure` names
  a full sync item plainly; Gmail shows it through `reportSettingsWriteFailure`.
- **The feedback relay names a network by an HMAC of its IP**, keyed by the
  `IP_HASH_SECRET` Worker secret, and no longer adds the sender's country. It gives
  up on Resend after eight seconds, inside the extension's own twelve, so a slow
  provider no longer invites a duplicate send.

### Consequences

- Users with rules must regenerate their Apps Script to get the rule fixes; the
  release notes say so. Tabs made from the old category templates are left alone.
- The relay fails closed with a 500 if `IP_HASH_SECRET` is missing, so a redeploy
  to a fresh account must set it first.

## ADR-030: A badge shows the number Gmail shows

**Decision.** A tab's unread badge copies the count on the same view's row in Gmail's own
sidebar, digit for digit, and shows nothing when that row shows nothing
([src/modules/unread.ts](src/modules/unread.ts), `findSidebarLink` and `readSidebarCount`).
A `MutationObserver` on the sidebar (`watchSidebarCounts`) re-reads the badges whenever Gmail
changes a count. Only a user label with no sidebar row (hidden, or under a collapsed parent)
falls back to the Atom feed, under the name the feed uses: every `/` and space becomes `-`.
The sync-protocol tuple for the inbox (`^i`) is never put on the inbox tab.

**Context.** The owner had long seen badges that disagreed with Gmail, and issue #1
(2026-01-15) reported the same. Measured on 2026-11-26 against a 32-label account:

- The inbox badge read 446 while Gmail showed 9. `^i` and `feed/atom/` both count every
  unread message in the inbox across all categories; Gmail's sidebar shows Primary only
  when categories are on (`^sq_ig_i_personal`, 9).
- Every nested or spaced label read 0 from the feed: `feed/atom/Parent%2FChild%20Name`
  answers 0, the same answer as for a label that does not exist, while
  `feed/atom/Parent-Child-Name` matched the sidebar on every label. Some of those were then
  rescued by the old DOM fallback, which only worked in English because it parsed the
  aria-label ("6 unread") and looked for the count inside the link, where Gmail no longer
  puts it.

After the change, 35 of 35 badges matched Gmail on the same account, and a count changed in
the sidebar reached the badge within the observer's 250 ms settle.

**Consequences.** The badge follows the user's inbox type, categories and language for
free, because Gmail has already applied them. It depends on one more Gmail class,
`SIDEBAR_ROW_SELECTOR` (`.TO`), kept in [src/utils/selectors.ts](src/utils/selectors.ts)
with the rest; if it changes, `readSidebarCount` still finds a count inside the link or in
the aria-label. Searches still show no count: Gmail does not count them, and there is no
feed for a search. The XHR interceptor (ADR-001) stays for the views Gmail's sidebar does not
list, and no longer overrides any that it does.

## ADR-031: The uninstall page moves to our own website

**Decision.** `chrome.runtime.setUninstallURL` points at
`https://palworks.github.io/Gmail-Labels-As-Tabs/uninstalled/?v=<version>`, a page on the
website with one required question (why) and three optional fields. It posts to the
website's existing relay (`gmail-tabs-contact.palworks.ai`, new route `POST /v1/uninstall`),
with the same challenge, honeypot and rate limits as the contact form, and the answer is
emailed to the support mailbox. The page is `noindex` and in no sitemap.

**Context.** ADR-014 recorded the residual objection to the Tally form: a third party we have
no relationship with saw every answer, and moving the form to our own domain was the
follow-up. The relay already existed and was already disclosed.

**Consequences.** One fewer third party in the privacy story. The page address carries the
version, so an answer can be tied to a release, and nothing else. Answers arrive in the same
inbox as feedback, subject `[Gmail Tabs uninstall] <reason>`. Answers given to Tally before
1.9.0 stay in Tally.

## ADR-032: A rating ask, once the tabs are part of someone's day

**Extended by ADR-042 (1.11.0):** a one-off ask at the third successful moment, outside the
three showings below.

**Decision.** After seven days and 30 tab clicks on a device, the tab bar ends with one line:
"Finding these tabs useful?", with "Rate it", "Not now" and "Don't ask again"
([src/modules/ratingNudge.ts](src/modules/ratingNudge.ts)). "Rate it" opens the store's
reviews page and ends it; "Not now" waits 30 days, at most three times. State is in
`chrome.storage.local`.

**Context.** 570 users and five ratings. The only rating ask was a card on the options page,
which few people open, and it asked for "a 5-star review".

**Consequences.** It asks for a rating, never a particular one, and is not conditional on
anything the user says: the Chrome Web Store forbids steering ratings, and the options-page
card's wording changed to match. It never shows during the tour or while moving tabs, and
nothing about it leaves the browser.

## ADR-033: Three calls from the 1.9.0 audit, left as they are on purpose

Decided by the owner on 2026-11-26, after the full pre-release audit.

**Table A33: Accepted findings**

| Finding | Decision | Why |
|---|---|---|
| The developer account's address is in older commits of this public repository (the Chrome Web Store upload script named its credential files after it) | Leave the history as it is. The script now reads those names from `~/.config/gmail-labels-as-tabs/cws.json`, outside the repository | Only an address was exposed, never a credential. Rewriting history would break the two forks, every clone and the release tags |
| The feedback relay's rate-limit counters in Workers KV are read, then written, so parallel requests can slip past a cap | Keep them as best-effort counters | The per-network burst limit and both daily caps still bound the worst case. A Durable Object would make them exact, at the cost of a new component, which this traffic does not justify yet |
| A dashboard of unanswered feedback across PalWorks products | Build it in the ops dashboard repository after 1.9.0 is approved, from `HANDOVER-feedback-inbox.md` there | It belongs to that repository, not this one |

**Consequences.** Revisit the counters if the relay ever sees abuse, and do not put a personal address
or a credential file name in this repository again (AGENTS.md says so).


## ADR-034: The tab bar goes only under Gmail's toolbar, and never anywhere else

Decided 2026-12-03, after a user reported on 2026-12-02, with a screen recording and a
screenshot, that the bar sat below the message list, or vanished, until the page was reloaded.

**Context.** The bar went after the first visible element matching `TOOLBAR_SELECTORS`:
`.G-atb` (Gmail's toolbar), then `.aeF > div:first-child` as a fallback. Measured against live
Gmail on 2026-12-03, the fallback is not a toolbar at all: it is the whole mail view, 839px
tall, with `[role="main"]` inside it. A bar placed after it lands below the list, or off
screen when the list fills the window. And the shortcut at the top of `attemptInjection`,
which skips the search when the bar's neighbour still matches the list, accepted that spot
for as long as the page lived. Moving the bar there by hand reproduced both symptoms, and the
bar stayed there through navigating away and back.

**Decision.**

- `TOOLBAR_SELECTORS` is `.G-atb` alone. With no toolbar on screen the bar waits for one: the
  retry and the observer already do that, and an absent bar for a moment is better than a bar
  in the wrong place for the rest of the session (AGENTS.md constraint 18).
- A toolbar inside `[role="main"]` is preferred, because Gmail keeps the toolbars of other
  views it has opened.
- The drift canary gained B1: the bar is the next sibling of the visible inbox toolbar,
  inside `[role="main"]`, touching it, and still so after a search and back.

**Consequences.** If Gmail ever drops `.G-atb`, the bar disappears rather than drifting, and B1
fails the next morning. That is the intended trade.

## ADR-035: A tab saved from Gmail's advanced search opens as the search it ran

Decided 2026-12-03, from the same report: the user's DEALS tab opened Gmail's advanced search
form over the results, and its date range moved between visits.

**Context.** A tab pinned from the advanced search form keeps the form's address,
`#advanced-search/...`, and opening that address opens the form. Gmail also misreads the date
the form writes into it: measured 2026-12-03, `within=1m&date=2026/12/03` searched
`after:2025/12/1 before:2026/2/2`, a year early, and `within=1w&date=2026/11/15` searched
around 2026-01-01.

**Decision.** `advancedSearchToSearchHash` in `src/utils/gmailHash.ts` turns such a link into
the `#search/...` view it stands for, built as Gmail writes the same search in its search box
(checked field by field against live Gmail). It runs when a tab is added, when the current
view is pinned, and when an existing tab is clicked, so tabs saved before 1.10.0 are fixed
without a settings migration. Two differences from Gmail are deliberate: the words of "Has the
words" are always grouped in parentheses, and "Date within X of a date" becomes
`newer_than:X`, a window that moves with today, because a tab is opened again and again and a
window frozen on the day it was saved goes stale. A link with anything the function does not
understand, such as a label chosen in the form's Search dropdown, is left exactly as it was.

**Consequences.** A user who really wanted a fixed window around a past date gets a rolling
one; they can still pin a search with explicit `after:` and `before:`.

## ADR-036: The bar copies Gmail's surface colour, when its text still reads on it

Decided 2026-12-03, after a user wrote on 2026-12-01 that the dark mode "is not the same
color as the dark mode theme google has built-in".

**Context.** In each theme the bar painted a fixed token, `--gmail-tabs-bg` (#202124 in dark,
#fff in light). Gmail's own surfaces are not those colours in every theme, so the bar read as
a slab of a slightly different grey above Gmail's list.

**Decision.** `matchBarToGmailSurface` in `src/modules/theme.ts` walks up from the bar to the
first ancestor Gmail paints and sets that colour as an inline `--gmail-tabs-bg` on the bar
alone. It runs when the bar is placed or moved and whenever the theme is applied. It keeps the
token, by setting nothing, when:

- the theme is still a guess (ADR-020: never paint a guess);
- an ancestor has a background image, so the colour behind the bar is not one colour. A
  translucent layer is blended over the layers beneath it, down to the first opaque one:
  Gmail's own Dark theme paints `rgba(51, 51, 51, 0.8)` over `rgb(17, 17, 17)`, which the eye
  sees as `rgb(44, 44, 44)`, and the first build of this decision, which treated a translucent
  layer like an image, kept #202124 there, the very mismatch that was reported;
- any text colour that sits on the bar (`--gmail-tab-text`, `--gmail-add-btn-text`) would
  fall below WCAG AA, 4.5:1, against the sampled colour. This is also what keeps a dark
  theme chosen over a light Gmail on the dark token.

The colour is sampled again when Gmail's own theme changes, also when the user picked the
bar's theme, because Gmail's surface moves either way.

**Consequences.** The contrast guard in `test/contrast.test.ts` cannot see a sampled colour,
so the runtime check stands in for it, against the same tokens. Checked live on 2026-12-03
with Hiver installed alongside: Gmail Default (the bar took white), Gmail Dark (the bar took
`rgb(44, 44, 44)` and is seamless with Gmail's toolbar), switching Gmail between the two while
the page stayed open, and each of the extension's three theme settings.

**Amended 2026-12-03, photo themes.** Live, a Gmail photo theme paints `<body>` rgb(68, 68, 68)
and lays the photo in a layer of its own, beside the bar's ancestors rather than among them,
under a translucent card (rgba(255, 255, 255, 0.8)) with dark text. Two changes follow:

- `detectGmailTheme` reads the colour Gmail writes its text in first (a message row, then the
  toolbar): rgb(32, 33, 36) in Default and light photo themes, rgba(255, 255, 255, 0.7) in
  Dark. The background passes remain as the fallback when no text can be read.
- The bar samples the stack of elements under its right end (`elementsFromPoint`), skipping
  anything drawn above it such as a dialog's scrim, and falls back to its ancestors when it is
  off screen. Over a picture it goes transparent, so Gmail's card shows through, only when the
  card hides at least 60% of the photo, our text still reaches AA on the card over a mid-grey
  photo, and Gmail's text says the same theme as the bar is in. Otherwise the token stays.

Gmail repaints a theme in stages and can change one by rewriting a stylesheet in place, so the
watcher also observes `<style>` text and `<link>` attributes, and samples again 150 ms to 4 s
after a change. Checked live on 2026-12-03 by previewing Default, Dark and two photo themes in
Gmail's theme picker and cancelling, which changes nothing on the account.

## ADR-037: Conversations dropped on a label tab get the label, through Gmail's own menus

Decided 2026-12-03, from the uninstall survey of 2026-12-02 ("it lacked dragging emails onto
a tab") and the owner's go-ahead the same day. The spike is
`.planning/SPIKE-drag-emails-to-tabs.md`.

**Context.** Gmail's row drag is not HTML5 drag and drop: rows are `draggable="false"`, Gmail
runs the drag from mouse events, shows its own cursor image on `<body>` while it carries
conversations, and takes the `mouseup`. A capture-phase listener on `window` still sees it.
The extension has no Gmail API and may not add a host (AGENTS.md constraint 1). Live, untrusted
(dispatched) events tick a row and drive Gmail's "Labels" and "Move to" menus, which apply the
label at once and show Gmail's own confirmation with Undo.

**Decision.** `src/modules/dropToTab.ts`:

- A drag is Gmail's drag: a press on a row (not its checkbox), at least 6 px of movement, and
  Gmail's cursor image on `<body>`. Movement Gmail did not turn into a drag labels nothing.
- Only a tab for a user label takes a drop: a `label` tab, or a pinned `#label/` view. Search
  tabs, system views and categories do not. A droppable tab is outlined while the drag is over
  it, found by geometry, because Gmail's proxy is what sits under the pointer at the drop.
- The label is applied 300 ms after the drop, once Gmail has finished its own drop on nothing:
  from the inbox itself through "Move to", as a drop on Gmail's sidebar does there;
  anywhere else, the inbox's category tabs included, through "Labels". The buttons are found by the visual-element id Gmail
  logs for them (`jslog` 56752 and 56747), the same in every language, with the English
  `aria-label` as a fallback recorded as degraded. The menu item is the one whose `title` is
  the label's full name.
- It fails closed: an unselected conversation dragged while others are selected (the
  selection is read at mousedown, because Gmail ticks the dragged row during its drag), a
  missing button or menu, or a label that is missing or appears twice in the menu changes
  nothing and puts the selection back. Each outcome is recorded under the new `dropToTab`
  health component and shown on the options page.
- The drift canary's D1 ticks one inbox row, opens both menus, counts the labels listed by
  title, closes them and unticks the row. It never chooses a label.

**Consequences.** From an inbox category tab Gmail's own "Move to" takes the conversation out
of that category rather than out of the inbox (measured: it then showed in Primary). The first
build kept that; the owner chose on 2026-12-03 to add the label there instead, which is the
predictable result of dropping on a tab, and that is what ships ("Conversation added to
'GastroDoxs'", the conversation staying in Updates, checked live). Checked live on
2026-12-03 with Hiver, Mixmax and ClickUp installed, on throwaway messages mailed to the test
account and deleted afterwards: a drop from a search, from Primary and from Updates; a repeat
drop on a label the conversation already has; drops on a search tab and on the Inbox tab; an
unselected row dragged while another was selected; and a press on the star dragged to a tab.
Gmail does not start its drag on the first attempt after the page loads (measured three times
in a row: no drag cursor on the first try, a drag on the second and third), so neither Gmail's
sidebar nor a tab takes that first drop; that is Gmail's behaviour, and nothing is changed.

## ADR-038: What the 1.10.0 master audit fixed, and what it left as it is on purpose

Decided 2026-12-03, before the 1.10.0 submission. Four specialist reviews (Gmail page runtime;
in-Gmail features and dialogs; extension pages, storage and the relay; styles, markup,
packaging and dead code), each verified against the code, then a live run in the owner's
browser with Hiver, Mixmax and ClickUp signed in, slow-network reloads (400 ms and 2.5 s of
latency), and the drift canary. Everything fixed is listed in CHANGELOG [1.10.0], "Found by a
master audit".

**Decisions that change how the code is shaped.**

- **Styles injected into Gmail are scoped with zero added specificity.** Every generic class
  rule in `toolbar.css` (`.modal-content`, `.primary-btn`, `.form-group` and the rest) is now
  prefixed with `:where(.gmail-tabs-modal, .glt-ob-scrim)`. `:where` adds no specificity, so
  the existing order of our own rules still decides between them; `:is` would have raised
  every scoped rule above the overrides written after it.
- **The page-world filter treats an empty label set as an answer**, and asks for the set when
  it starts (`gmailTabs:interceptorReady`), because the content script's one broadcast could
  reach nobody.
- **A failed first load retries** after 2, 5, 15 and 60 seconds, and records
  `tabBar: unavailable / no-settings` if it never succeeds; it never retries in an orphaned
  copy or one that has stood down.
- **A tug of war over the bar's place backs off**: more than six moves in three seconds and
  the bar stays where it is for 30 seconds, recorded as `tabBar: degraded / contended`.
- **One wording for a failed write**, in `storage.ts`, with a separate sentence for the
  whole sync store being full, which removing tabs from one account may not fix.

**Left as they are, on purpose.**

**Table DT3: ADR-038: What the 1.10.0 master audit fixed, and what it left as it is on purpose**

| Finding | Why it stays |
|---|---|
| The CSS custom properties in `toolbar.css` (`--modal-bg`, `--primary-btn-bg` and so on) have generic names | Ours are set on `body.force-light` and `body.force-dark`, which outrank a `:root` value another extension might set; renaming them touches every stylesheet and the contrast guard for no observed conflict |
| A page script can send this extension's page events | See SECURITY.md, "Found by the 1.10.0 audit": the page is not a trust boundary we can defend from inside it |
| The legacy, pre-per-account migration can run in two tabs at once | Only an upgrade from before 1.2 with two Gmail accounts open at the same moment can trigger it, and the cost is one account receiving the other's old tabs, which it can remove |
| The `downloads` permission could be replaced by a Blob download | It powers the export and the multi-account backup before uninstall, both working; the change is worth doing with its own testing, not in a release candidate |
| The rating ask reads, then writes its record | The window is one storage round trip, and the worst case is the ask appearing once more after "Don't ask again" in another tab |
| Drop on a tab from Gmail's split reading pane was not run live | Gmail's reading-pane setting could not be switched by automation without risking the account's settings; the logic follows the split-pane structure `senderIcons.ts` measured, and a unit test covers a drag from the second line |
| The relay's line-break fix waits for a redeploy | The relay is deployed separately; the extension does not depend on it |

## ADR-039: The reply address is filled in for the user, on the feedback form and the uninstall page

Decided 2026-12-03 by the owner, after a manual test of 1.10.0 (Table P1, option A).
Recorded 2026-12-03T12:24:37+00:00.

**Context.** Both places that ask for a reply address, the feedback form on the options page
and the one-question page Chrome opens after an uninstall, started empty. The owner asked for
both to start with the user's Gmail address, optional and clearable. The feedback form is a
page of the extension and knows the account. The uninstall page is on the website and knows
nothing, so the address has to travel in the link Chrome opens, which since ADR-014 carried
the version and nothing else, and the website runs Google Analytics, which records page
addresses.

**Decision.**

- **Feedback form:** filled with the account the settings page shows, following an account
  switch, never replacing an address the user typed or cleared.
- **Uninstall page:** the content script tells the worker which account is on screen when it
  finds it and whenever the tab comes back into view. The worker accepts this only from its
  own content script in a `mail.google.com` tab, only for something shaped like an address,
  keeps it in `chrome.storage.local` under `uninstallReplyAddress`, and sets the uninstall
  link to `.../uninstalled/?v=<version>#e=<address>`.
- **After `#`, never in the query.** A browser does not send the fragment to the server, so
  the address never reaches the host's logs.
- **Stripped before analytics.** The website's first script, ahead of the Google tag, reads
  the fragment on `/uninstalled/` only, keeps the address in memory for the form, and
  replaces the address bar without it, so the Google tag never sees it.
- **Still the user's choice.** The field is visible, optional and clearable; nothing is sent
  unless the user presses Send. The page says the field was filled in from the extension.

**Consequences.** The query string still carries the version alone. The address stays in
the browser's own history entry for the uninstall tab until it is stripped, which happens
before anything else runs. With several Gmail accounts the page offers the one last on
screen. Store disclosure: "Personally identifiable information" was already Yes for the
feedback form; its wording now covers the uninstall page, and SECURITY.md, the in-extension
privacy page, STORE_LISTING.md and the website's privacy page say what the link carries.

## ADR-040: Feedback goes to Google Chat first, email as the fallback, and is kept for a year

Decided 2026-12-04 by the owner ("instead of email, and store the feedback somewhere safely, so
that we can use it when working on the next release"). Recorded 2026-12-04T10:43:38+00:00.

**Decision.** Both form relays (this repository's `worker/` for in-product feedback, and the
website's relay for the uninstall survey) deliver through `deliver.ts`, the same file in both:
Google Chat incoming webhook first (secret `GCHAT_WEBHOOK_URL`, only a
`https://chat.googleapis.com/v1/spaces/` URL accepted, one thread per kind, every `<` replaced so
a message cannot mention anyone); Resend email only when Chat is not configured or does not
answer; and one row in Cloudflare D1 (`palworks-feedback`, free plan) whatever happened, with
how it was delivered and no IP address. Rows older than 365 days are deleted on each new
submission. The sender sees success when any one of the three worked. The website's contact
form is unchanged (email only, attachments).

**Why D1.** Free, queryable when planning a release, and on the account that already runs both
relays. Chat history alone is not a place to plan from, and email is what the owner asked to
move away from.

**Rollout.** The uninstall survey switched on 2026-12-04 with the website's privacy page. The
in-product feedback relay switches when 1.11.0 is approved: 1.10.0's Settings page says the
relay keeps no message, and the shipped wording must stay true.

## ADR-041: Cleanup scripts schedule themselves (option D), and no Google sign-in

Decided 2026-12-04 by the owner, choosing option D of four (simplify setup without a Google sign-in, at no cost). Recorded 2026-12-04T10:43:38+00:00.

**Context.** Setting up cleanup took five steps, two of them where people stop: adding a
time-driven trigger by hand, and Google's "hasn't verified this app" screen.

**Rejected.** A Google sign-in that creates the script through the Apps Script API: Google
verification of the scope, a new `identity` permission, and the user still has to switch on the
Apps Script API and press Run once, so it saves one paste. Doing the cleanup from the extension
through the Gmail API, or from a server: Gmail's modify scopes are restricted and need a paid
yearly security assessment, which breaks the owner's no-cost rule.

**Decision.** `installDailyCleanup()` is the generated script's first function, so the editor's
Run button runs it: it checks the account, removes any earlier `autoCleanup` trigger and adds one
daily trigger at `DAILY_RUN_HOUR` (3). `removeDailyCleanup()` stops it. The guide links to
script.new and explains the unverified-app screen. Nothing is cleaned when the schedule is set.

## ADR-042: A one-off rating ask at the third successful moment

Decided 2026-12-04 by the owner, in review of the rating ask ("add the successful moment nudge too, but don't
include that ask under this three count ... ask on the third successful moment"). Recorded 2026-12-04T10:43:38+00:00.

**Decision.** `ratingNudge` counts successes (a drop that labelled mail, a tab added through
"Show as Tabs" or "Save current view as tab") in `successes`, and asks once at the third,
whatever the days and clicks of ADR-032. The answer is kept in `momentAsked`. Its "Not now" does
not add to `shows` and snoozes the regular ask for its usual 30 days, so the bar never asks twice
in a row; it does not appear within 7 days of a regular "Not now". "Rate it" and "Don't ask
again" end both. Records from 1.10.0 read with `successes: 0`.

## ADR-043: A drop on a tab shows its result, never Gmail's menu

Decided 2026-12-04 by the owner, in reply to a user's screenshot ("once an email is dragged into a label, instead
of showing that pop-up, we just show a pop-over from the sides in green color, that fades in a
second or two"), after a user sent a screenshot of Gmail's "Label as" menu left open after a
drop. Recorded 2026-12-04T13:44:18+00:00.

**Context.** A drop works through Gmail's own menus (ADR-037): tick the conversation, open
"Labels" or "Move to", choose the label. The menu was meant to flash and close. Measured in live
Gmail on 2026-12-04, it could stay open, unresponsive, for two reasons. Gmail finishes placing a
menu it has just opened a frame or so later, and that late write undoes a close made before it:
an item pressed within about 50 ms applied the label, the menu closed, and 50 ms later it was back.
And when the drop closed the menu without choosing (the label was already there, or missing), it
sent an Escape, which Gmail ignores because focus is in the menu's search box.

**Decision.**

1. While a drop drives Gmail, the menu is not shown: a class on `<html>` (`glt-dropping`) hides
   menus that hold menu items with `filter: opacity(0)`. Never with the `opacity` property:
   Gmail closes a menu by fading its opacity and sets `display: none` only on `transitionend`,
   so pinning opacity left the menu open and dead once the class went (measured). The class is
   removed in a `finally`.
2. The menu is given two animation frames and 150 ms to settle before an item is pressed, and
   is checked again the same way after it closes, before the selection is put back.
3. A menu is closed without choosing by pressing its own toolbar button again, then, if it is
   still open, a mousedown outside it. Both close it in live Gmail; Escape does not.
4. The result is a short notice at the bottom right (`dropToast.ts`), clear of Gmail's own
   confirmation at the bottom left, which keeps its Undo: green "Added to", "Moved to" or
   "Already in", gone after 1.8 s; grey, held 5 s, when nothing changed, saying why in words a
   user can act on. It never takes focus or a click and is announced politely.
5. Only a drop that labelled or moved mail counts as a success moment for the rating ask
   (ADR-042); "Already in" does not.

**Rejected.** Replacing Gmail's own confirmation and Undo with ours: ours could not undo, and
Gmail's Undo is the safety net the owner asked for in ADR-037. Applying the label any other way:
there is none without an API or a new host (AGENTS.md constraint 1).

**Consequences.** A drop takes about 0.3 s longer, the settle time. The hidden menu still exists
and still has focus while it is driven; a key pressed in that half second goes to Gmail's menu
search box. The toast colours are tokens in toolbar.css, held at 4.5:1 by contrast.test.ts.


## ADR-044: A drop moves the conversation by default, with a setting to only add the label

Decided 2026-12-07 by the owner, from two emails by one user (2026-12-05: an email dragged from
label to label kept every old label; 2026-12-07: "the emails stay in the inbox"). Recorded
2026-12-07T04:47:59+00:00. Plan: `.planning/PLAN-1.12-shortcuts-and-starter-tabs.md` section 3.

**Context.** ADR-037 moved a conversation only when it was dropped from the inbox itself;
from an inbox category tab, a label view or a search it only added the label. Measured live on
2026-12-07 in the 9226 browser, with throwaway mail: Gmail's "Move to" used from a label view
takes off the label being viewed and puts on the new one, and nothing else; in a category tab,
"Labels" then Gmail's Archive button (`jslog` 46743) leaves the label on and takes INBOX off.

**Decision.** A per-account preference, `dropAction`, `'move'` (default, for existing users
too) or `'label'`, shown on the options page as "When you drop an email on a tab". `modeForView`
in `src/modules/dropToTab.ts` maps view and setting to a mode:

| View | Move it there | Add the label |
|---|---|---|
| The inbox (`#inbox`) | "Move to" | "Labels" |
| An inbox category tab (`#category/…`) | "Labels", then Archive | "Labels" |
| A label view (`#label/…`) | "Move to" | "Labels" |
| A search, Starred, Sent and the rest | "Labels" | "Labels" |

A drop on the tab of the label being viewed changes nothing and says "Already in". If Archive
cannot be found after the label is on, the label stays, nothing is archived, the notice says
"Added to", and the `dropToTab` health row reads degraded with reason `no-archive`.

**Rejected.** Changing the default only for new installs: the owner chose one behaviour for
everyone, announced in the release notes. Removing the old label by unticking it in the
"Labels" menu: two menu passes where Gmail's own "Move to" does it in one.

**Consequences.** People who relied on a drop only adding the label get a move until they
change the setting. A drop from a category tab presses one more Gmail button, so it depends on
one more measured id; the canary's D1 now also looks for `46743` beside 56752 and 56747.

## ADR-045: Sender icons and website icons are on by default

Decided 2026-12-07 by the owner (Tables H1 to H3 in that session: "Option B" twice). Recorded
2026-12-07T13:22:35+00:00. Supersedes the "off by default" part of ADR-027.

**Context.** Sender icons were off until turned on, and website icons were a second, separate
opt-in. Few people found the card, so few saw the feature. The only request it makes is the
sender's domain to Google's icon service, which the owner judged acceptable to make by default
as long as it is disclosed and one click turns it off.

**Decision.** `senderIcons` and `senderIconsFavicons` default to `true`. For settings saved
before 1.12.0, a stored `false` cannot be told apart from the old default, so `getSettings`
(`resolveSenderIconsDefault` in `src/utils/storage.ts`) keeps "off" only where the card was
clearly explored: the domain hidden, the provider's icon chosen, or website icons turned on.
Everyone else reads as on. From 1.12.0 any sender icon change sets `senderIconsChoice: true`
in `applyOp`, and from then the stored values are final. Someone who turned icons on but left
website icons off keeps website icons off.

To make "off" one click away, a chip at the end of the tab bar says "Sender icons are on" with
Got it, Turn off and a close cross (`src/modules/senderIconsChip.ts`), on the first two Gmail page loads after
the change and only while no choice has been made; any of them ends it; the cross changes no setting. The tour gains a
sender icons slide, with a switch when it runs over Gmail.

**Rejected.** Letters on, website icons still opt-in (the earlier recommendation): plainer
icons, and the owner preferred the full feature on. Switching everyone on regardless: would
undo a deliberate "off".

**Consequences.** AGENTS.md hard constraint 1, SECURITY.md, the store listing and its privacy
answers, the in-extension privacy page and the website's privacy policy now say website icons
are on by default and can be turned off. Someone who opened the card and left it off without
changing anything else is switched on; the chip lets them turn it off again. Sender icons now
meet Gmail drift for every user, which the health panel and the canary already watch.

## ADR-046: The theme defaults to Auto, and the Gmail dialog cycles it from one button

Decided 2026-12-07 by the owner ("improve our default theme detection"). Recorded
2026-12-07T13:22:35+00:00. Supersedes ADR-003.

**Context.** ADR-003 made Light the default because Auto then followed the operating system,
which often disagreed with Gmail. Since 1.6.1 Auto follows Gmail's own rendered theme
(`detectGmailTheme`, which reads Gmail's text colour first, so photo themes work).

**Decision.** With no theme stored, the theme is `system`, shown as "Auto". Existing users keep
the theme they have. In Configure tabs the three theme buttons become one header button that
steps Auto, Light, Dark; its label and tooltip say which is on.

**Consequences.** New installs match Gmail from the first frame Gmail can be read. A first
extension page opened before any Gmail tab paints light, as before (`themeBoot.ts`).

## ADR-047: Every surface is checked at every screen size

Decided 2026-12-07 by the owner: "always do a responsive design that will cater to all sizes.
Please write tests for the same too." Recorded 2026-12-07T13:22:35+00:00.

**Decision.** `scripts/responsive-audit.mjs` renders each surface (the options page's six
sections, Settings with starter tabs open, the welcome page, and over a blank page Configure
tabs, starter tabs, the tour, its sender icons slide and the tab bar with the chip) at twelve
sizes from 360x740 to 3840x2160, and fails on sideways scrolling, anything off screen, cards
overlapping, a dialog bigger than the window, card numbers out of order, Settings not in two
columns from 1200px, and controls under 24px (40px at 768px and below, except Gmail's own
dense bar). It is part of the verification gate for any visual change.

**Rejected.** Layout assertions in Jest: jsdom has no layout. A screenshot diff: catches
change, not breakage, and would fail on every intended redesign.

**Consequences.** Needs a global Playwright and a Chromium that loads extensions headless
(`CHROMIUM_PATH`), like the other audits. Its first run found and fixed small controls across
the options page, the tour and the dialogs, and a tab row that pushed a 360px page sideways.

## ADR-048: The Inbox and Starred tabs take drops; every other tab refuses them out loud

Decided 2026-12-07 by the owner (Table R1, "Option B"), after a drop on a starter tab (a saved
search) did nothing and said nothing. Recorded 2026-12-07T15:34:09+00:00. Extends ADR-037.

**Measured first, live, 2026-12-07.** Gmail's "Move to" menu lists the inbox in the inbox, a
category tab and a label view: an item with no `title` (labels carry one) whose words are the
inbox's name, beside a hidden twin. A search and Sent have no "Move to" but a toolbar button
"Move to Inbox" with no `jslog`. From a label view, "Move to" then the inbox adds the inbox and
keeps the label. A row's star is `span.T-KT[role=button]`, which carries `aXw` while not
starred and takes a dispatched press.

**Decision.** `dropTargetFor` in `src/modules/dropToTab.ts` gives each tab one of four answers:
a label tab labels or moves (unchanged); the Inbox tab puts the conversation back in the inbox
through "Move to" (the visible untitled item matching the sidebar's own word for the inbox, so a
Gmail in another language works) or, where there is none, the toolbar's "Move to Inbox"; the
Starred tab presses the row's star, every ticked row's when a selection was dragged; any other
tab is refused. A refused tab is lit dashed and greyed while dragged over, and the drop says
why in red. Dropping on Inbox from the inbox or a category says "Already in Inbox"; on Starred,
an already starred row says so. The drop setting does not apply to Inbox, since Gmail keeps the
labels anyway.

**Rejected.** Option A, refusing Inbox and Starred too: honest but less useful. Moving into
categories, Sent or Important: no single Gmail control does what a user would expect, and each
would be one more measured id to keep.

**Consequences.** Two more Gmail details to watch, so the drift canary gains D3 (the row's star
button, and the inbox listed once in "Move to"); new health reasons `no-star` and `no-inbox`.
The inbox's word is read from Gmail's sidebar; if Gmail stops showing it there, the English
word is tried and a drop on Inbox fails closed, in red.

## ADR-049: No silent dead ends, and no browser pop-ups

Decided 2026-12-07 by the owner (Table R2, all six steps). Recorded 2026-12-07T15:34:09+00:00.
Plan: `.planning/PLAN-1.12-no-silent-failures.md`.

**Context.** Several actions ended in nothing: a drop on a tab that takes none, a carry Gmail
did not turn into a drag, a shortcut number with no tab, a starter pick already on the bar, a
part of the extension breaking in Gmail (visible only on the options page). Elsewhere failures
spoke through about 25 browser `alert()` pop-ups, and the drop notice, the write-failure
notice and the feedback form each had their own style. Nothing was red.

**Decision.**
1. One notice, `src/modules/notice.ts`, for every surface: green with a tick when done, grey
   when nothing changed for a reason that is not a fault, red when something failed or cannot
   be done. Red is an alert, stays longest, has a close cross, and can carry one action. A
   pointer or focus on it holds it. One at a time. The same element and classes on the options
   page; the bottom-centre write-failure notice is gone.
2. Drops: ADR-048, and a carry with none of Gmail's drag signs now says so as well.
3. Shortcuts: a number with no tab says "No tab 8. You have 6 tabs."; with shortcuts off, the
   first press on a page says they are off. The key is still left alone.
4. Starter tabs: a pick whose tabs are all on the bar says "Already on your bar." beside the
   greyed Add.
5. Health in Gmail (`src/modules/healthNotice.ts`): the first time a definite break is recorded
   (tab settings unreadable; Show as Tabs cannot be built; sender icons find no senders or no
   place in inbox rows), one red notice with "Copy diagnostics", once per problem until the part
   works again, remembered per device under `healthNotified`. Left out on purpose: a menu slow to
   open, a page with no toolbar, drops (they speak for themselves) and failed writes (they have
   their own notice).
6. No `alert()` anywhere in `src/`; `test/repoConsistency.test.ts` fails the build on one.
   `confirm()` stays where it asks before something that cannot be undone.

A label a drop finds missing in Gmail marks its tab with a warning dot and a tooltip until
reload (`src/modules/missingLabels.ts`). It cannot be found earlier: measured 2026-12-07, Gmail
shows a missing label exactly as an empty one, and its Atom feed answers the same for both.

**Consequences.** Every message stays one short line (the owner's rule against over-explaining).
The layout audit renders the red notice at all twelve sizes, on Gmail and on the options page.
Copy diagnostics writes to the clipboard from Gmail only when pressed; nothing leaves the
browser.

## ADR-050: No CLI for agents; a tab set an agent can write instead

Decided 2026-12-07 by the owner (Table C3, "Option B"). Recorded 2026-12-07T17:23:18+00:00.
Analysis and plan: `.planning/PLAN-1.12.1-agent-friendly-import.md`.

**Context.** Would a command-line tool let AI agents such as Claude or Codex use the
extension? Everything the extension knows lives inside Chrome, so a CLI needs Chrome's native
messaging: a helper installed outside the store, a new `nativeMessaging` permission, access
control against other local programs, and two more things to ship. Of the use cases, the one
with real value (an agent setting up someone's tabs, or a team's) does not need any of that,
and reading mail is better done by agents through Gmail itself.

**Decision.** No CLI and no MCP server for now. Instead, a published tab-set format an agent
can write, which Settings and Configure tabs add (never replace) after showing what they will
add; optionally a website link that does the same. No new permission or host.

**Consequences.** Agents can set up tabs today with nothing installed. The format becomes a
public contract to keep stable (`gmailTabsSet: 1`). Revisit a CLI or MCP server only when teams
or several users ask for automation.

**Built** 2026-12-07T17:35:36+00:00 for 1.12.1: `src/modules/tabSet.ts` (the format),
`src/modules/tabSetForm.ts` (paste, preview, Add, in Settings and in `modals/tabSetModal.ts`
over Gmail), through the existing `addTabs` op. The optional website link is not built. The
format is documented on the website (guide and llms.txt, website branch `release/1.12.1`).

## ADR-051: A drop moves the conversation off the other tabs by default; star drops stay out

Decided 2026-12-08 by the owner (Table D2), after a user wrote that moving an email from one tab
to another left it on both. Recorded 2026-12-08T16:52:01+00:00.

**Measured first, live, 2026-12-08.** In Gmail's "Labels" menu, pressing an item applies that
one label and closes the menu; pressing the item's tick box (its one empty element) only ticks
or unticks it, and Gmail then shows an "Apply" item in place of "Create new" and "Manage
labels". With several conversations ticked, a label some of them carry reads
`aria-checked="true"` exactly as one all of them carry (only a Gmail class tells them apart),
and its box goes some, all, none, some; one all carry goes all, none, all. "Apply" redraws each
ticked row as a new element, still ticked. A row's star says only "Starred", whichever of
Gmail's twelve stars it shows; which one is only in a Gmail class.

**Decision.**
1. A third drop setting, `replace`, the default: "Labels", tick the target, untick the labels
   of the other label tabs on the bar and of the label view the drop came from (as Gmail's own
   Move to takes that one off), read every tick back, press "Apply", then Gmail's Archive from
   the inbox or an inbox category (`labelsToTakeOff`, `replaceInMenu` in
   `src/modules/dropToTab.ts`). No other label comes off: a label kept for something else is
   never touched. A tick that does not read back as set closes the menu without "Apply"
   (`tick-mismatch`), so labels never come off without the new one going on. "Apply" is found as the one menu item that was not shown before
   anything was ticked, so it works in any language. Without a tick box or an "Apply" nothing
   is applied, the menu is closed, and the drop says so in red (`no-tick-box`, `no-apply`).
2. The default applies to everyone who has not picked in Settings: 1.12.0 stored "move" for
   everyone on their first write, chosen or not, so a stored "move" alone says nothing; "label"
   was never a default and is kept. Picking in Settings sets `dropActionChoice`, after which
   nothing overrides it (`resolveDropActionDefault`).
3. The first drop that labels or moves shows a longer green notice saying what happened and
   how to change it, with an Open Settings button (`src/modules/dropTip.ts`), once per device (`dropTipShown` in
   `chrome.storage.local`).
4. Tab colors show as an outline instead of a dot (`tabColorStyle`), at the same user's
   request; the outline is the default for everyone (owner, 2026-12-08), and Settings brings
   the dot back. Clearing a color sends the field by name (`clear` on the `updateTab` op), because
   an op crosses to the worker as JSON, which drops `undefined`.

**Rejected.** Taking off every user label, not only those with a tab: it would quietly strip
labels people keep for other reasons, and there is no undo outside Gmail's own. Dropping on a
search for one of Gmail's special stars (`has:green-check` and the like): a drop would have to
press the star up to twelve times, a write each, while reading which star is showing from Gmail
class names (twelve more for the selector registry, AGENTS.md constraint 17), and could never
reach a star not in the user's "In use" list. Not reliable enough to ship; the Starred tab keeps
working with the plain star.

**Consequences.** One more Gmail detail to watch (the "Labels" menu's tick box and "Apply"),
watched by the drift canary's D4 and caught by the health row and the red notice if it changes.
Gmail's Undo after a drop from the inbox reverses only the archive (measured 2026-12-08); the
label change stays, as it would after the same two steps by hand. While devices sync across
1.12.0 and 1.12.1, a 1.12.0 device reads a stored `replace` as `move` and may write that back;
accepted, as it ends when every device has updated. A user who wants 1.12.0's behaviour
chooses "Move it there, keep it on other tabs".

## ADR-052: Feed counts are read again when Gmail saves a change to mail

Decided 2026-12-09 by the owner ("Measure point 2 fix now"), after a user wrote that a label's
count only rose after reloading Gmail. Recorded 2026-12-09T03:16:41+00:00. Extends ADR-030.

**Measured first, live, 2026-12-08 and 2026-12-09.** In an account with a label that has no
row in Gmail's sidebar (it sits under "More"): marking mail in that label read or unread left
its badge unchanged for over a minute, because nothing in the sidebar changed and the feed is
only read again on a sidebar change. When another label's row did change, the feed was read
0.1 s before Gmail's own save request (`POST /sync/.../i/s`) and came back one change behind.
Every change to mail went through a `/sync/` request; with Gmail idle there were none in two
minutes.

**Decision.** The page-world interceptor signals `gmailTabs:mailActivity`, with nothing in it,
on every Gmail sync response it already reads. The content script waits until Gmail has been
quiet for 1.5 s (10 s at most under constant traffic, then once more when it goes quiet), with
re-reads at least 5 s apart however the signal arrives. Each re-read marks stale every feed
count from a fetch that went on the wire at or before Gmail's last change
(`markFeedCountsStale`), so it is fetched again; a fetch still on the wire from before then is
not reused, and its late answer is shown but not kept as fresh. A fetch's start is taken when
it leaves the four-at-a-time queue, so at most one fetch per label waits behind one on the
wire. The signal is sent from the parser the newest copy of the interceptor installs, so a
Gmail tab kept open across an update gets it too. Found necessary by the pre-release review
(four reviewers, two of them outside this session): a 3 s minimum age, the first design, left
the count one change behind in exactly the case it was meant to fix.

**Rejected.** A timer that re-reads every feed every minute: it would request while Gmail is
idle and still lag by up to a minute. Reading the count from Gmail's sync responses: their
label tuples are undocumented and do not reliably carry these labels.

**Consequences.** No new host; the feed is on `mail.google.com`, as before, and nothing is
requested while Gmail is idle. A busy Gmail, or a page script sending the signal on purpose,
costs at most one feed request per label every 5 s, within the existing cap of four at a time;
a script on the Gmail page could fetch the same feeds itself, so the signal gives it nothing.

## ADR-053: Three fixes from the 1.12.2 pre-release review of the whole codebase

Decided 2026-12-09 by the owner (D1: "Fix all three first"). Recorded 2026-12-09T04:16:32+00:00. Extends ADR-013 and
ADR-030.

**Context.** A full review (five specialist reviewers, a red team, an adversarial reader that
also swept the codebase, and three outside reads by a second model) found three problems in
code older than 1.12.2.

**Decision.**
1. A live count from Gmail's sync data is put on a tab by a loose name match (punctuation and
   case ignored) only when one tab on the bar and one count share that loose name, and that
   name did not come with two different counts. Only an exact match is written to the feed
   cache, where it holds off the feed's next answer (`handleUnreadUpdates`).
2. The Atom feed is read only under a path that names its account, `/mail/u/N/` or
   `/mail/b/<id>/u/N/` (`feedBasePath`); elsewhere no feed count is read, rather than the
   default account's.
3. A local settings write (`mutateLocally`, the fallback when the worker does not answer within
   5 s) runs under a Web Lock named for the account, so Gmail tabs take turns, as do extension
   pages and the worker. It waits at most 3 s for the lock, then writes with only the rev check,
   so a script holding the lock cannot stop it.

**Consequences.** A Gmail tab and the worker are on different origins and still meet only at
the rev check, as before; the common case, every write going through the worker's queue, is
unchanged. A label whose loose name collides with another tab's gets its count from Gmail's
sidebar or the feed, not from sync data.

## ADR-054: A new version forgets the integration health an older one recorded

Decided 2026-12-10 by the owner (Table N2, Option A), after a user's Settings still said "Label
menu item: Unavailable" from a bug 1.12.1 had fixed. Recorded 2026-12-10T04:07:50+00:00. Amends ADR-023 and ADR-049.

**Decision.** When Chrome updates the extension to a different version (`onInstalled` with
reason `update` and a `previousVersion` other than the manifest's), the worker removes every
stored verdict (`integrationHealth` and `integrationHealth.<component>`) and the record of breaks
already told in Gmail (`healthNotified`), before it reaches the open Gmail tabs
(`clearIntegrationHealth` in `src/modules/health.ts`). The copies it starts there record afresh.
A reload of the same version, which Chrome reports the same way, clears nothing.

**Consequences.** After an update Settings says "Not used yet" for a part until it runs; most
run on the next Gmail page load. A break that survives the update is told in Gmail once more.

## ADR-055: What the tab bar does when its tabs do not fit

Decided 2026-12-10 by the owner, from a preview of both layouts with the owner's additions
(Table V1, V3). Recorded 2026-12-10T18:47:21+00:00; cut to two choices 2026-12-10T20:56:39+00:00 (below).

**Context.** The bar wraps onto more rows when its tabs do not fit, and + and the gear follow
the last tab, so they move with every tab added. A user with a second set of labels asked for
the bar not to grow (2026-12-10); the owner had wanted the same.

**Decision.** A per-account preference `tabBarLayout`, offered in Settings beside Tab colors
as "Wrap the tabs" or "Horizontally scroll the tabs":

- `wrap`, the default: while the tabs fit, + and the gear follow the last tab as before; once
  they do not, the tabs wrap in their own area and + and the gear stay at the right end of the
  first row.
- `scroll`: one row that scrolls sideways, with arrows.

The first build offered three: plain wrapping as in 1.12.2, wrapping with + and the gear kept
in place (`pinned`), and one line. The owner cut it to two on 2026-12-10T20:56:39+00:00, with wrapping meaning
the pinned form: fewer choices for users, and the pinned form is the better wrap. A stored
`pinned` from a test build reads as `wrap`, which is the same thing.

- **One DOM shape for both.** The tabs always sit in `.glt-tab-strip` and the sender icons chip
  or rating ask in `.glt-bar-extras`. "Move tab" mode sets no layout class, and there both are
  `display: contents`, so that bar is the plain one of 1.12.2. Everything that finds tabs
  already used descendant selectors.
- **Both layouts make the bar a grid whose first track is `minmax(0, max-content)`**, so +
  follows the last tab while the tabs fit and the tabs' area shrinks once they do not. A flex
  row with wrapping could not do both: an area as wide as its tabs breaks onto a line of its
  own.
- **One controller per drawing** (`src/modules/tabStrip.ts`) owns overflow, arrows, fades,
  unread dots, revealing the open tab, the mouse drag and the scroll while a Gmail drag rests on
  an arrow. `renderTabs` disposes it before every redraw; every frame, timer, observer and
  window listener goes with it, and a callback already queued finds it disposed. It never uses
  `scrollIntoView`, which can scroll Gmail's own page.
- **A drop counts only inside the row's visible part** (`pointInStripView` in `tabAt`): a tab
  scrolled out of view keeps its box under the arrows, + and the gear.
- **"Move tab" mode is always wrapped** (owner, Table V3 row 1, option A): reordering needs
  every tab on screen, and a drag to scroll would fight the reorder drag.
- **Only the mouse drags the row.** Touch and pen scroll it natively; a drag starts after 5 px,
  and the click it ends in is swallowed once, never a later one.
- **The row keeps its place.** The bar is redrawn on many storage changes (a tab click is one:
  the rating ask counts clicks), and Gmail moves it to another view, which resets a scroll
  position. The controller carries the position across redraws and puts it back after a move.
  `updateActiveTab` runs on every Gmail redraw, up to ten a second, so with the same tab open
  the reveal measures nothing.

**Consequences.** Every user sees + and the gear stay on the first row once their tabs wrap;
while the tabs fit, the bar is laid out as before. In both layouts the sender icons chip and
the rating ask take a row of their own while they show. The
in-Gmail settings dialog does not offer the setting, as it does not offer Tab colors. Smooth
scrolling follows the browser's frames, so in a hidden or throttled window an arrow press
completes when the window next draws (seen in the live test, 2026-12-10).

Added 2026-12-10T22:08:07+00:00, from the second full review: the one-line row and its arrows run left to right even
in right-to-left Gmail (Hebrew, Arabic), where a row's scroll positions run negative; tab names
keep their own direction. Any redraw closes an open tab menu, since it replaces the menu's
button. A drop in a fading edge does not count.

Added 2026-12-11T05:58:37+00:00, from the pre-release review: an arrow press after a swipe or a
press pages from where the row is, not from where an interrupted glide was heading. An open tab
menu with keyboard focus whose tab scrolls out of view closes and hands focus to the arrow on
that side, instead of pulling the row back to the tab. Choosing "Move tab" from the menu puts
focus on Done.

## ADR-056: Settings says when a change is saved

Decided 2026-12-11 by the owner. Recorded 2026-12-11T05:12:42+00:00.

**Context.** On the options page a change to a preference, a tab, a colour, the order or a rule
was stored with nothing said. Most of these show only in Gmail, so the page gave no sign the
change had taken. Failures were already red (ADR-049); success was silent.

**Decision.**
1. Every change the options page stores says so in the green notice of ADR-049, once the write
   has resolved, never before: "Settings saved" for preferences and the theme, "Tab added",
   "Tab removed", "Order saved" (arrows and drag), "Color saved", "Rule saved". A failure stays
   red with what to do; it is never followed by green.
2. The same green or grey words again while they show keep the notice in place and start its
   time again, so several changes in a row do not slide a new notice in each time. Red always
   comes in fresh.
3. A theme or a tab colour that fails to store now says so in red; both used to fail with
   nothing on screen. A failed theme leaves the page on the theme in force.
4. Not in Gmail's settings dialog: there each change redraws the bar or the page in view, which
   already says it.

**Consequences.** No new strings beyond the six above, no new colours, the notice keeps its place
at the bottom right. The tab manager and the dialog's drag handler take an optional `onSaved`
that only the options page passes.

Added 2026-12-11T05:58:37+00:00, from the pre-release review: picking the theme or tab colour
already in force stores nothing and says nothing. "Tab added" is said once the tab is stored,
and the field is cleared, even if the list cannot be read back afterwards; then red says "Your
tab was added. Reload this page to see it."

## ADR-057: A drop cut short by the user's own click is retried once, not blamed on Gmail

Decided 2026-12-16T20:35:54+00:00 by the owner (Table D3, options A, C and D). Support report from a user,
2026-12-16: "Nothing changed: Gmail didn't respond" several times in a row.

**Context.** A drop drives Gmail's menu for about a second after the mouse is released (ADR-037):
the wait for Gmail's own drop, the tick, the menu opening, the settle. Gmail closes an open menu
on any mousedown outside it. Measured live on 2026-12-17 in Chrome 158 with 1.12.3: a click 450 or
600 ms after the release closed the hidden menu, and the drop failed with reason `menu-closed`.
Nothing was applied, but the notice blamed Gmail and health recorded a break. From the code, a
press at another step ends the same way under `no-menu`, `no-checkbox`, `no-tick-box`,
`tick-mismatch` or `no-apply`. In quick successive
drops, a drop that said "Nothing changed" left its conversation moved anyway. [Inference from
the code] its tick, put back on an element Gmail had since redrawn, stayed on the new row, and the
next drop's menu acted on both.

**Decision.**
1. The content script counts the user's own presses (never its own synthetic ones). When a drop
   loses Gmail's menu before anything was applied and a press happened since the drop began, the
   outcome is `interrupted`, not `failed`, and nothing is recorded in health.
2. An interrupted drop is retried once, after the mouse button is released (tracked from the
   user's own mousedown and mouseup, at most 3 s) and Gmail's own drop time (300 ms) has passed. A second interruption ends in a grey notice asking for the drop
   again. Steps after Gmail's "Apply" or a pressed menu item are never retried.
3. Unless the user ticked the dragged conversation, it must be the only ticked row before Gmail's
   menu is opened; otherwise the drop is refused as an ambiguous selection.
4. A tick is put back on the conversation's current row, found by thread id, when Gmail has
   redrawn the row, and never on an element that now shows another conversation; a drag
   started meanwhile recognises the drop's own tick by thread id.
5. The red notice of a failed drop carries "Copy diagnostics".
6. A drop never drives Gmail while the user holds a mouse button: it waits for the release (at
   most 3 s), then Gmail's 300 ms. And a press at any moment of the drive stops it at the last
   step before anything changes (choosing the item, "Apply", "Move to Inbox"), with the menu
   closed unchosen; after the label is on, Archive is not pressed and the notice says "Added".

**Consequences.** A click during a drop costs about a second more instead of a failed drop.
Health keeps meaning "Gmail did not behave as measured". A drag started while a drop is still
driving Gmail's menu can still be taken by Gmail as a click that closes that menu ("Gmail didn't
start a drag"), as before; that needs three drags inside about a second.

Reviewed 2026-12-17T03:39:52+00:00 (gstack review with an outside voice): the retry first waited only for a row
drag to end, so a held click elsewhere could overlap it, and the clean-up could untick a row
Gmail had reused for another conversation. Both fixed, each with a test that fails without it.
Live, on the reviewed build, a second drag started 50 ms after a drop showed the worst case:
the first drop's menu, driven while the second drag was held, moved the dragged conversation
and not the dropped one, under a green "Moved". Item 6 fixes it, with two tests that fail
without it; six rapid pairs then moved both conversations, each with a true notice.

