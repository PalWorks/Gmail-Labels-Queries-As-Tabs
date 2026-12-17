# Plan: tab bar layouts when tabs do not fit (1.12.3)

Created: 2026-12-10T17:34:35+00:00
Updated: 2026-12-11T07:33:48+00:00

Owner approved the preview on 2026-12-10 (canvas "Tab bar overflow variants"). A user with many
tabs asked for the bar not to wrap onto a second row (2026-12-10); the owner had wanted the same.

## What ships

A new per-account preference, **When tabs don't fit** (Settings, Preferences card, beside Tab
colors), with three values:

**Table P1: The three layouts**

_Superseded 2026-12-10T20:56:39+00:00: the owner cut this to two, `wrap` (the pinned form) and
`scroll`. See "Cut to two layouts" below; the rest of this section describes the first build._

| Value | Name in Settings | What the bar does |
|---|---|---|
| `wrap` (default) | Wrap onto more rows | Today's bar, unchanged: tabs wrap, + and the gear follow the last tab |
| `pinned` | Wrap, keep + and settings in place | Tabs wrap in their own area; + and the gear sit at the right end of the first row |
| `scroll` | One line with arrows | One row that never grows; tabs scroll sideways; ‹ › arrows, + and the gear fixed on the right |

What `scroll` does, all from the approved preview and the owner's additions (Table V1, V3):

1. The arrows show only when the tabs overflow. With few tabs the bar looks as today.
2. The open tab is brought fully into view on load and whenever it changes.
3. Holding a dragged Gmail conversation over an arrow scrolls the bar, so a drop can reach any tab.
4. Trackpad swipe and Shift + mouse wheel scroll the tabs (the browser's own scrolling).
5. A dot on an arrow when a tab out of view that way has an unread count.
6. Click and drag the tabs sideways with the mouse; a drag never opens a tab.
7. A soft fade on an edge that has more tabs beyond it.
8. Arrows are circled, page one screenful (85 %), and grey out at either end.
9. "Move tab" mode always shows the bar wrapped (owner, Table V3 row 1, option A): reordering
   needs every tab on screen, and drag-to-scroll would fight the reorder drag.

## Design

### Storage (`src/utils/storage.ts`)

- `export type TabBarLayout = 'wrap' | 'pinned' | 'scroll'`.
- `Settings.tabBarLayout?: TabBarLayout`, default `'wrap'`; added to `PrefKey`, so it goes through
  `setPrefs` and `mutateSettings` (AGENTS constraint 3).
- Sanitised on read like `tabColorStyle`: anything else reads as `'wrap'`.
- Import is tabs and rules only, so nothing changes there (same as `tabColorStyle`).

### DOM (`src/modules/tabs.ts`)

One shape for every layout, so nothing else has two cases:

```
#gmail-labels-as-tabs-bar.gmail-tabs-bar[.glt-layout-pinned|.glt-layout-scroll][.glt-overflowing]
  div.glt-tab-strip            the tabs (display: contents in wrap, so wrap is unchanged)
  div.glt-scroll-nav           only in scroll: ‹ and › (real <button>s), each with a dot span
  div.gmail-tab-btn.save-view-btn
  div.gmail-tab-btn.manage-btn
  div.glt-bar-extras           the sender icons chip or the rating ask (display: contents in wrap)
  button.done-btn              move mode only
```

The effective layout is `wrap` while move mode is on. Everything that finds tabs already uses
descendant selectors (`.gmail-tabs-bar .gmail-tab`, `#gmail-labels-as-tabs-bar .tab-name`), so
the wrapper changes none of them; checked in dropToTab, dragdrop, senderIconsChip, ratingNudge,
theme, the canary and the store-asset scripts.

### CSS (`src/ui/toolbar.css`)

- wrap: `.glt-tab-strip` and `.glt-bar-extras` are `display: contents`.
- pinned: the bar aligns to the top; the strip is a wrapping flex area `flex: 1 1 0; min-width: 0`;
  + and the gear follow it on the first row; the extras take a row of their own.
- scroll: the strip is one non-wrapping row, `overflow-x: auto`, scrollbar hidden,
  `overscroll-behavior-x: contain` (a trackpad swipe at the end must not go Back in history),
  4 px padding with a matching negative margin so focus rings and drop outlines are not cut off;
  tabs `flex: none`; fades by `mask-image` on `.glt-fade-start` / `.glt-fade-end`; the arrows
  hidden unless the bar has `.glt-overflowing`; circled arrows with the tab border token; the
  unread dot in `--primary-btn-bg`; the extras on a row of their own.
- Colours only through existing tokens (AGENTS constraint 4). Reduced motion: no smooth scroll.

### Behaviour (`src/modules/tabStrip.ts`, new)

One controller for the scrolling strip, mounted by `renderTabs` and disposed on every re-render
and by `disposeTabs` (a copy that stands down). It owns:

- `update()`: overflow, ends, fades, disabled arrows, unread dots, arrow labels. Batched to one
  per frame; also run once synchronously at mount so the arrows do not flash in late.
- Triggers: the strip's `scroll`; a `ResizeObserver` on the strip and on each tab (unread counts
  and fonts that arrive late on a slow network widen tabs); a `MutationObserver` on the strip for
  count text changing.
- `revealActive()`: scrolls only the strip (never `scrollIntoView`, which can scroll Gmail) so the
  open tab sits fully in view with room for the fade. Instant at mount; smooth when the open tab
  changes. Until the user scrolls the strip themselves, a late resize re-reveals it.
- Arrows: click pages by 85 % of the visible width.
- Mouse drag: from a press on the strip, after 5 px of travel, scroll with the pointer; the click
  that follows a drag is swallowed in the capture phase and the swallow is cleared on the next
  task so it can never eat a later click. Mouse only; off in move mode and when nothing overflows.
- Gmail drag over an arrow (`scrollStripDuringDrag(x, y)`, called from dropToTab's mousemove while
  Gmail is dragging): after 300 ms over an enabled arrow, page, then every 600 ms; stops when the
  pointer leaves, the arrow disables, or the drag ends (`stopStripDragScroll()` from dropToTab's
  reset).
- `pointInStripView(tab, x)`: false for a tab whose part under the pointer is scrolled out of
  view. dropToTab's `tabAt` uses it; without it a drop on an arrow, + or the gear would land on a
  hidden tab that lies under them geometrically.

`tabStrip.ts` imports nothing from tabs or dropToTab, so no import cycle.

### Settings page (`src/options.html`, `src/options.ts`)

A select `#pref-tab-layout` under Tab colors, saved with `savePreferences`, redrawn by
`renderPreferences`, part of `settingsFingerprint`. Gmail redraws the bar through the existing
storage listener in content.ts.

## Tests

- storage: default, sanitise, `setPrefs` round trip.
- tabs: the DOM shape in each layout, move mode forcing wrap, the arrows' accessible names.
- tabStrip: overflow and ends, dots, arrow paging, reveal, drag-to-scroll with the click swallow,
  the Gmail-drag auto scroll and its stop, `pointInStripView`, disposal removing every listener
  and observer. jsdom has no layout, so geometry is stubbed per test.
- dropToTab: a drop over an arrow does not land on a hidden tab; reset stops the auto scroll.
- options: the select saves and redraws.
- repoConsistency already demands docs mention every module and CSS rule has its component.
- Responsive audit: two new surfaces, `gmail-bar-pinned` and `gmail-bar-scroll`, at all twelve
  widths.
- Live test in the 9226 Chrome (owner's settings backed up and restored): each layout, a real
  Gmail drag over an arrow, a slow network profile.

## Docs

CHANGELOG (1.12.3 Added), DECISIONS (new ADR-055), DATA_MODEL (the new key), DOMAIN (layout
terms), README (feature list), ARCHITECTURE and CONTEXT_MAP (tabStrip.ts), TESTING (counts,
surfaces), STORE_LISTING release notes, options guide if it lists preferences.

## Risks and answers

**Table P2: Risks**

| Risk | Answer |
|---|---|
| A drop on an arrow labels a hidden tab | `pointInStripView` in `tabAt`, with a test |
| A drag-to-scroll ends in opening a tab | Capture-phase click swallow, cleared next task |
| Listeners and observers pile up across re-renders | One controller, disposed before every render and on stand-down; a test counts them |
| Late widths on a slow network leave the arrows wrong | ResizeObserver per tab plus the MutationObserver |
| A trackpad swipe at the end goes Back | `overscroll-behavior-x: contain` |
| Smooth scrolling for people who asked for less motion | `prefers-reduced-motion` gives instant scrolls |
| Wrap users see any change | wrap uses `display: contents`; the responsive audit's bar surface and the live test confirm |

## Status (2026-12-10T18:47:21+00:00)

Built on branch `feat/1.12.3-tab-bar-layouts`, as planned, with these changes from review and the
live run:

- `TAB_BAR_LAYOUTS` and `tabBarLayoutOf` live in `src/utils/tabBarLayout.ts`, beside
  `dropAction.ts`, so the pages read a layout where tests stand in for storage.
- The one-line bar is a grid (`minmax(0, max-content)` for the row), not a flex row: a row as
  wide as its tabs broke onto a line of its own under `flex-wrap`.
- The row keeps its place across redraws even when the open tab changes (a tab click redraws
  the bar), and after Gmail moves or briefly removes the bar.
- From the `/review` pass: the reveal measures nothing on a Gmail redraw with the same tab
  open; a touch swipe or a keyboard step to a hidden tab is not pulled back; a mouse drag ends
  on a move with the button up; an open tab menu follows its tab and stays on screen; the
  arrows hide again once the window is wide enough without them; arrows get a 40px tap on
  touch screens; the saved place survives "Move tab" mode.
- Verified: 62 suites and 1715 tests, coverage, lint, build, worker; the responsive audit 240 of
  240, with the wrap screenshots byte-identical to main's; live on the owner's Gmail (see
  STORE_LISTING.md, "For 1.12.3").

### Cut to two layouts (2026-12-10T20:56:39+00:00)

The owner simplified the choice to "Wrap the tabs" and "Horizontally scroll the tabs", wrap
meaning the pinned form. `pinned` is gone from `TAB_BAR_LAYOUTS` (a stored one reads as
`wrap`); the wrap layout is now a grid like the one-line layout (`minmax(0, max-content)`
first track), so + and the gear follow the last tab while the tabs fit and stay on the first
row once they wrap; "Move tab" mode sets no layout class and draws the plain 1.12.2 bar. The
`gmail-bar-pinned` audit surface is gone, as the default bar now covers it. Verified: 1714 tests
serially with coverage, lint, build, the responsive audit 228 of 228, and live in the 9222
browser at 900, 1400, 1920 and 3200 px.

### Full re-review of the final branch (2026-12-10T21:30:55+00:00)

`/gstack-review` again over the whole branch: seven specialists, a red team, a Claude adversarial
pass and a Codex adversarial pass that completed this time (Codex was given 45 minutes; the
9-minute default had cut it off). Fixed, each with a test that failed first:

- a native touch swipe now counts as the user's own scroll (the browser cancels the pointer before
  the swipe's scroll events, so the open tab was pulled back on the next resize);
- a mouse press on a tab half under the fade no longer moves the row before the release, which
  could stop the click reaching the tab;
- a plain vertical wheel over the row no longer stops the open tab being kept in view;
- paging to an end with the keyboard hands focus to the other arrow instead of dropping it;
- the window losing focus ends a drag of the row;
- a bar Gmail hides for a moment keeps its place, and gets it back when shown, also across a redraw;
- a tab menu left open for a tab a redraw removed closes, in both layouts;
- the menu's position reads before it writes, one layout per scroll frame;
- wrapping, a first tab wider than the room beside + and the gear shrinks with an ellipsis instead
  of running under them (new audit surface `gmail-bar-long-tab`, which fails without the fix);
- the layout select's save-failure path is tested.

Verified: 1725 tests serially with coverage, lint, build, the responsive audit 240 of 240, and live
in the 9222 browser (one line across Gmail view changes, settings backed up and restored exactly).

### Second full pass (2026-12-10T22:08:07+00:00)

Same reviewers again, plus the Codex structured review (P1: arrow flicker). Fixed, each with a
test or audit check that failed first: the arrows flickered when the tabs overflowed by 2 to 9px
(the hidden arrows keep their grid gap, so only their own width counts); right-to-left Gmail
(the row and arrows run left to right; new audit surface `gmail-bar-scroll-rtl`); a right-click
or the window losing focus left a press behind that stopped keyboard reveal; a page swipe or
pinch starting on the row counted as the user scrolling it; focus stayed on a hidden arrow when
the tabs came to fit (now the open tab); a drop in a fading edge counted; an open tab menu stayed
over a hidden row; a redraw while hidden lost the place; any redraw now closes the tab menu, whose
button it replaces. Live: with reduced motion emulated, opening Sent moved the row to it at once;
without it the hidden 9222 window drew no frames for the smooth scroll, as recorded before.
Verified: 1735 tests serially with coverage, lint, build, the responsive audit 252 of 252.

### Third full pass (2026-12-10T22:50:45+00:00)

All reviewers again, red team included. Codex structured: gate pass (P2: in right-to-left Gmail
the bar is mirrored, tabs on the right and + and the gear on the left, kept as the expected
right-to-left order; P3: a trailing blank line, fixed). Fixed, each with a test that failed first:
the open tab was not revealed when it changed while the row was hidden (now retried once it
shows); a frame put an old place back over a newly revealed tab (place first, then reveal);
dispose ignored a hide seen since the last update; a cancelled touch left a stale mark that turned
the next reveal into a user scroll; a mostly vertical trackpad scroll counted as moving the row; a
second arrow press during a smooth scroll paged from where the row was, not where it was heading;
a redraw mid-drag let the release click open a tab; a tab menu closed by the bar while it had
keyboard focus dropped focus to the page (now back to the tab's menu button); the drop glow was
clipped in the one-line row (10px room, layout byte-identical). The live test found one more: a
tab revealed just before Gmail moved and redrew the bar lost that place (the scroll target is now
the place to come back to). Verified: 1744 tests serially with coverage, lint, build, the
responsive audit 252 of 252, live in the 9222 browser with reduced motion emulated (Sent, then
Inbox, brought into view after paging away).

Not changed, for the owner: Settings export carries tabs, rules and theme only, so the layout,
like every other preference, is not in a backup file.

### Pre-release review (2026-12-11, commit bda8555)

After ADR-056 (Settings says when a change is saved) joined the release: seven specialists, a
red team, Claude adversarial and Codex adversarial, all completed. 8 fixes, each with a test:
after a swipe or press the next arrow pages from where the row is, not where an interrupted
glide was heading; an open tab menu with keyboard focus whose tab scrolls out of view hands
focus to the arrow on that side instead of pulling the row back; "Move tab" chosen from the
menu puts focus on Done; the theme or tab colour already in force saves nothing and shows
nothing; "Tab added" is said once the tab is stored and the field is cleared even if the list
cannot be read back (then red: "Your tab was added. Reload this page to see it."). The review
record did not converge after one editing pass. Verified: 62 suites, 1762 tests; the
responsive audit 264 of 264.

Status: live on the Chrome Web Store, 1.12.3 at 100% (checked 2026-12-11T07:24:40+00:00).

### Deferred to 1.12.4, then to 1.12.5

Updated 2026-12-17T05:27:43+00:00: 1.12.4 shipped as the interrupted-drop fix alone (owner, Table D5 option B); the items
below wait for 1.12.5.

- Done 2026-12-16T20:36:05+00:00, not from this list: a click during a drop no longer fails it, and a drop never labels
  another ticked conversation (support report 2026-12-16, ADR-057, CHANGELOG Unreleased).
- Closed out 2026-12-17T10:23:04+00:00: 1.12.4 (the fix above alone) live on the Chrome Web Store and the website, the
  reporting user told. Everything else on this list waits for 1.12.5.
- A Gmail tab that records integration health in the moment between an update and the worker
  clearing old health (ADR-054) can show "Not used yet" until that Gmail tab reloads.
- Right-to-left Gmail shows the one-line row left to right. By design (ADR-055); recorded so
  1.12.4 can decide whether to mirror it.
- Low, from the pre-release review, not fixed: switching the layout from scroll to wrap mid mouse
  drag can let the release click open a tab (`resetTabStrip` clears the swallowed click); a
  preference saved while the options page switches account assigns the old account's settings
  (an existing pattern, not new in 1.12.3).
- Candidate feature: Undo on the green "Tab removed" note (owner's idea list, 2026-12-11).
- Closed out 2026-12-11T07:33:48+00:00: 1.12.3 live on the Chrome Web Store, website deployed at 1.12.3, David Shalev
  told (awaiting his feedback and a screenshot of the odd layout he sees now and then).

## Engineering review (2026-12-10T17:55:00+00:00)

Run by `/plan-eng-review` with an outside voice (Codex). The owner asked for no interruptions,
so every choice below was decided by the reviewer on the recommended option and is recorded
here; none is a scope change from the approved preview.

### Scope challenge

Scope accepted as is. Nothing in the repo already scrolls a row of tabs; the one existing
mechanism to reuse is the bar's own rendering (`renderTabs`) and the drop detector
(`dropToTab.ts`). New moving parts: one module (`tabStrip.ts`), one preference, one select.

### Architecture

Shape A (chosen): a controller module `tabStrip.ts` owns everything about the scrolling strip
(observers, scroll position, arrows, drags) behind six functions; tabs.ts mounts it, dropToTab
asks it two questions. Shape B (rejected): pure CSS, one scrolling bar with `position: sticky`
controls. Fewer lines, but it cannot do the unread dots, the drag-over-arrow scroll or the
reveal, and sticky controls inside a masked scroller fade with the tabs. A hides more behaviour
behind a smaller surface.

Findings and decisions:

**Table R1: Review findings**

| # | Severity, confidence | Where | Finding | Decision |
|---|---|---|---|---|
| A1 | CRITICAL 9/10 | dropToTab.ts:282 `tabAt` | Geometry hit-test finds tabs scrolled out of view under the arrows, + or gear | Accepted: `pointInStripView`, test |
| A2 | INFO 8/10 | content.ts:285, 400, 549, 737 | `renderTabs` runs on every settings change; a rebuilt strip starts at scrollLeft 0, throwing away where the user had scrolled | Accepted: the controller keeps the scroll position across renders while the open tab is unchanged |
| A3 | INFO 8/10 | Plan "CSS" | `flex: 1 1 0` on the strip parks + and the gear at the far right even when the tabs fit, so the bar would not "look as today" | Accepted: strip `flex: 0 1 auto; min-width: 0` |
| A4 | INFO 7/10 | Plan storage, options | The three layout names would be listed in the type, the sanitiser and the options page by hand (red flag 8) | Accepted: one exported `TAB_BAR_LAYOUTS` list; sanitiser and options page read it |
| A5 | INFO 8/10 (Codex 1) | content.ts:608 | Navigation calls only `updateActiveTab()` | Accepted: `updateActiveTab()` calls the strip's reveal |
| A6 | INFO 7/10 (Codex 2) | dropToTab.ts:1090 | A Gmail drag that ends outside the window never sends mouseup here | Accepted: the auto scroll also stops on window blur, on the pointer leaving the document, on the page being hidden, and when the arrow it is pressing greys out |
| A7 | INFO 7/10 (Codex 4) | tabs.ts:156 | Arrow keys and Tab can focus a tab hidden under the fade | Accepted: focus inside the strip reveals the focused tab |
| A8 | INFO 7/10 (Codex 9) | tabs.ts:196 | A frame or timer queued before a re-render could touch the old strip | Accepted: one controller per render with a disposed flag checked in every callback; dispose cancels frames, timers, observers and window listeners |
| A9 | INFO 6/10 (Codex 5) | Plan "One line" | The sender icons chip and the rating ask need room | Accepted as designed: while one of them shows, it takes a second row of its own; the tabs row still never wraps |

Rejected: Codex 3 (+ and the gear are outside the strip, so a drag cannot swallow their clicks;
a drag that starts on a tab's own menu chevron should not open the menu); Codex 8 (the controller
runs only in the scroll layout, which has no `display: contents`).

### Code quality

No shared-code extraction: `navigateToTab`-style helpers stay in tabs.ts. Colours only through
tokens. `getSettings` builds a defaults object (storage.ts:337) without `tabColorStyle`; the
sanitiser fills it, and the new key follows the same path, with a test for a missing and a
malformed value (Codex 10).

### Tests

Every behaviour in "What ships" has a jest test with stubbed geometry; what jsdom cannot see
(flex sizing, clipping, `display: contents`, real hit areas) is covered by the responsive audit's
two new surfaces and the live run in Chrome (Codex 11).

### Performance

Per frame at most one `update()`: one read of `scrollLeft`/`scrollWidth`/`clientWidth` and one
`offsetLeft`/`offsetWidth` per tab (tens of tabs), class writes only when a value changes. One
ResizeObserver and one MutationObserver per render, disconnected on the next. No network.

### Failure modes

**Table R2: Failure modes**

| Path | Realistic failure | Handled by |
|---|---|---|
| Drop while scrolled | Drop lands on a hidden tab | A1 |
| Slow network | Counts and fonts widen tabs after the first measure | ResizeObserver per tab; reveal again until the user scrolls |
| Stand-down | Old copy's timers keep scrolling | A8, `disposeTabs` |
| Gmail drag leaves the window | Auto scroll runs on | A6 |

0 critical gaps left open.

### NOT in scope

The in-Gmail settings dialog (Tab colors is not there either); a vertical wheel scrolling the
tabs; right-to-left layouts (the bar is not mirrored today).

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | not run | |
| Outside Review | codex exec (read-only) | Independent 2nd opinion | 1 | completed | 11 findings, 8 accepted, 2 rejected, 1 already planned |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | ISSUES OPEN (all 9 accepted into the build) | 9 issues, 0 critical gaps |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | not run (owner approved the preview) | |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | not run | |

- **OUTSIDE COVERAGE:** Codex, plan phase, completed, 11 findings.
- **VERDICT:** eng review done; every finding is accepted work, none unresolved. Ready to implement.

NO UNRESOLVED DECISIONS
