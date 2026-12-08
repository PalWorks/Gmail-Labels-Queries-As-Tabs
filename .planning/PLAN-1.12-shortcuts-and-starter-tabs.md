# Plan: keyboard shortcuts, starter tabs and the drop setting (1.12.0)

Written 2026-12-04T10:45:00+00:00 for the owner's approval, after the competitor review (Table C2:
TabMail lists Alt+1 to 9 and starter packs, Inbox Zero Tabs lists Command-K and pre-built tabs).
Nothing here is built yet. 1.11.0 (cleanup setup, rating moment, feedback to Google Chat) ships
first; this is the release after it.

## 1. Keyboard shortcuts: Alt+Shift+1 to Alt+Shift+9

Changed 2026-12-07T04:26:30+00:00 by the owner: plain Alt+1 to 9 clashes with Chrome's own tab
switching on Linux (Alt+1 to 8 jumps to a browser tab there), so the shortcut takes Shift as
well. Chrome's published shortcut list (support.google.com/chrome/answer/157179, read
2026-12-07) has no Alt+Shift+digit shortcut on Windows, Linux or Mac; its Alt+Shift shortcuts
are letters (T, I, A, N).

**What the user gets.** In Gmail, Alt+Shift+1 opens the first tab on the bar, Alt+Shift+2 the
second, up to Alt+Shift+9 for the ninth. On a Mac the keys are Option+Shift. Each tab's tooltip
names its shortcut ("Clients, Alt+Shift+3"), so it is found without reading a manual.

**Design.**

| Decision | Choice | Why |
|---|---|---|
| Where the key is caught | One `keydown` listener on `document` in the content script, capture phase | Page-scoped, no permission, no `chrome.commands` (which allows only four suggested keys and needs the service worker awake) |
| Which key | `event.altKey` and `event.shiftKey` with `event.code` `Digit1` to `Digit9` (and `Numpad1` to `Numpad9`) | `event.key` on a Mac with Option is `¡`, `™` and so on; `code` is the physical key on every layout |
| When it is ignored | Focus in an input, textarea, `contenteditable` (compose, reply, search box, chat), or Ctrl or Meta also held | Alt+digit types characters in text fields on Windows and macOS; a shortcut must never eat what someone types |
| Tab number to tab | The Nth visible tab of the current account, in bar order, counting wrapped rows | Matches what the user sees |
| Off switch | A "Keyboard shortcuts" toggle in Settings, on by default | Someone whose other extension or keyboard layout uses Alt+digit can turn it off |
| Accessibility | `aria-keyshortcuts="Alt+Shift+3"` on each tab, and the tooltip | Screen readers announce it |
| Gmail's own shortcuts | Gmail uses single keys and Shift combinations, not Alt+Shift+digit, so no clash in Gmail itself | Checked in the live Gmail before building; to re-check in the 9226 browser with Hiver, Mixmax and ClickUp |

**Files.** A new module, shortcuts.ts in src/modules (listener, editable-target check, index
to tab); `src/modules/tabs.ts` (tooltip and `aria-keyshortcuts`); `src/utils/storage.ts` (a
`keyboardShortcuts` preference and its settings op, default true, migrated for existing users); `src/options.html` and `src/options.ts` (the toggle), `src/content.ts`
(install and dispose with the other modules).

**Tests.** Alt+Shift+1 to 9 open the right tab; ignored in every editable target and with any other
modifier; ignored when the toggle is off; a number past the last tab does nothing; the listener
is removed on stand-down; the tooltip and `aria-keyshortcuts` are present.

**Live checks (9226).** In Gmail with Hiver, Mixmax and ClickUp: each shortcut opens its tab;
typing Alt+Shift+digits in compose, the search box and Chat types as before.

**Effort.** About a day, tests included.

## 2. Starter tabs

Built 2026-12-07T05:20:00+00:00 on branch `feat/1.12.0`. Two departures from the text below,
both forced by the cleanup script's safety rules (AGENTS.md: every thread is checked for the
exact label before it is touched, so a rule cannot run on a search): only the Promotions
tidy-up tab, an inbox category tab, offers a rule (archive after 30 days); "Old unread" and
"Big emails" are tabs without one. And the starter step follows the first-run tour when it is
finished, as its own dialog, rather than being a slide inside the tour, because the same tour
also runs on the welcome page, where there is no Gmail sidebar to read labels from.

Revised 2026-12-04T13:47:47+00:00, after the owner found the first list (eight generic searches) flat. Research
behind it: what Superhuman, Shortwave and the most-shared Gmail "multiple inboxes" setups give
people first (sources at the end of this section).

**What it means.** One click gives a new user a useful bar instead of an empty one. Every
starter tab is an ordinary label or search tab: renamed, coloured, reordered or removed like any
other. Nothing new is stored.

**What the research says.** The tabs people keep are about *people and jobs*, not about mail
types: Superhuman's defaults are Important, VIP, Team, News and Calendar, and its executive
template adds Needs my decision and Team updates; the popular Gmail setups are "Unread from
people", "Waiting on reply", "VIPs or clients" and "Receipts". A list of eight generic searches
reads like a manual. So the offer is built in three layers, best first.

**Layer 1: your own labels (shown first).** The labels the user already has, busiest first, one
click each, with "Add all". Nothing beats the user's own system, and it costs one read of
Gmail's sidebar, which the bar already does for unread counts. TabMail lists this as "label
import". Hidden when the user has no labels.

**Layer 2: a pack for how you use email.** One choice, three packs, nothing pre-ticked:

| Pack | Tabs (name: search) | Why these |
|---|---|---|
| **Focus** (everyone) | People, unread: `is:unread in:inbox -category:(promotions OR social OR updates OR forums)`; Important: `is:important is:unread`; Starred: `is:starred` (from 1.12.1, Gmail's own Starred view, `#starred`, so drops star) | The Superhuman "Important / Other" idea, in plain Gmail search: mail from humans, not robots |
| **Work** | My team: `from:@yourcompany.com` (the domain read from the signed-in account; not offered on gmail.com and other public domains); Meetings: `filename:ics newer_than:30d`; Files: `has:attachment newer_than:30d`; Sent, last 2 weeks: `in:sent newer_than:14d` | Team and Calendar are Superhuman defaults; the team tab is the one no generic list can give, and it is filled in for the user |
| **Life admin** | Receipts and bills: `subject:(receipt OR invoice OR order OR payment) newer_than:1y`; Travel: `subject:(flight OR booking OR reservation OR itinerary OR "boarding pass") newer_than:6m`; Deliveries: `subject:(shipped OR delivery OR delivered OR tracking) newer_than:30d`; Newsletters: `unsubscribe -category:primary newer_than:30d` | Shortwave's default bundles are travel, purchases, finance and newsletters |

**Layer 3: tidy-up tabs, paired with cleanup rules.** Big emails: `larger:10M`; Old unread:
`is:unread older_than:3m`; Old promotions: `category:promotions older_than:30d`. Each one offers
the matching cleanup rule in the same click ("archive promotions older than 30 days"), which no
competitor has and which makes the cleanup feature discoverable.

**Honest limits.** Gmail search cannot see "nobody has replied", so there is no true "waiting
on reply" tab; "Sent, last 2 weeks" is the nearest plain search, and it is named for what it
is. Subject keywords in Life admin are English; outside English they match less, so that pack
says so. `category:` and `is:` work in every language.

**Where it appears.**

1. **The first-run tour**, as an optional step: Layer 1, then the three packs. Skip is one click;
   nothing is ticked for the user.
2. **Settings, Tabs section**: "Add starter tabs", the same three layers, showing only tabs not
   already on the bar (compared without case).
3. **The bar's own "Manage tabs" dialog**, the same list.

**Design notes.** The packs live in one data file, starterTabs.ts in src/modules, so the website's
operators page and llms.txt can quote the same searches. The team domain is computed in the
content script from the signed-in account and never leaves the browser; a public-mail domain
list (gmail.com, outlook.com, yahoo.com, icloud.com and the like) keeps the tab from becoming
"everyone on Gmail".

**Files.** The new starterTabs.ts (packs, public-domain list, "not already added" filter, team
search builder), `src/modules/onboarding/wizardContent.ts` and `wizardView.ts` (the optional
step), `src/options.html` and `src/options.ts`, `src/modules/tabManager.ts`, the cleanup-rule
pairing in the rules form, and tests for each.

**Effort.** About two days, tests and the tour step included (half a day more than the flat
list, for the labels layer and the rule pairing).

**Sources.** [Superhuman: Default Split Inbox](https://help.superhuman.com/hc/en-us/articles/38458392810643-Default-Split-Inbox),
[Superhuman: Executives](https://help.superhuman.com/hc/en-us/articles/47718700548621-Executives),
[Shortwave review (XDA)](https://www.xda-developers.com/replaced-gmail-with-an-email-app-that-finally-makes-inbox-zero-feel-realistic/),
[Gmail multiple inboxes setups](https://aiemaily.com/blog/gmail-multiple-inboxes-setup),
[Android Police: multiple inboxes like Superhuman](https://www.androidpolice.com/set-up-gmails-multiple-inboxes-auto-filter-promos-feels-like-free-superhuman/),
[cmdk.email: tabs across the top](https://cmdk.email/post/gmail-split-inbox-tabs/),
[TabMail listing](https://chromewebstore.google.com/detail/tabmail/gccbaemahdbndlkbcclaompnfnaanjld).

## 3. A drop moves the email, or only adds the label: a setting

Added 2026-12-07T04:11:05+00:00, from two emails by one user (2026-12-05 and 2026-12-07). Built
2026-12-07T04:47:59+00:00 on branch `feat/1.12.0` (ADR-044); measured and tested live in the 9226
browser from Promotions and from a nested label tab.

**What users report.** After a drop, the email keeps every label it had, so an email dragged
from one label tab to another and then a third carried all three; the user asked for a choice
between keeping the old label and replacing it. His second email says drops stopped working
because "all the emails stay in the inbox".

**What 1.11.0 does today** (ADR-037, `modeForView` in `src/modules/dropToTab.ts`). From the
inbox itself (`#inbox`, which is the Primary tab when categories are on), a drop uses Gmail's
"Move to": the label is added and the email leaves the inbox. Measured live on 2026-12-07 in the
9226 browser: notice "Moved to UAE/UAE Company Establishment", and the message's labels afterwards
were the label, IMPORTANT and CATEGORY_PERSONAL, without INBOX. Everywhere else (the Promotions,
Updates, Social and Forums tabs, a label view, a search) a drop only adds the label, so the email
stays where it was. From a category tab that reads as "nothing happened".

**What the user gets.** One choice in Settings, "When I drop an email on a tab":

| Choice | From the inbox (any category tab) | From a label tab | From a search or other view |
|---|---|---|---|
| Move it there (proposed default) | Label added, email leaves the inbox | Label added, the label of the tab it came from removed | Label added (there is no "from" to remove) |
| Add the label, keep it where it is | Label added, email stays in the inbox | Label added, old label kept | Label added |

The green notice names what happened ("Moved to Deals", "Added to Deals"), as it does now.

**Design.**

| Decision | Choice | Why |
|---|---|---|
| Inbox category tabs, move | "Labels" to add the label, then Gmail's own Archive button | Gmail's "Move to" inside a category tab moves the email between categories (measured 2026-12-03), so it cannot be used there |
| Label view, move | Gmail's "Move to" from that view | Gmail's sidebar drop does the same there. To measure live before building: that "Move to" removes the current label and adds the new one, and nothing else |
| Nested labels | The "from" label is the one the tab stands for, never its parent | A drop must not strip a parent label the user did not drag from |
| Fails closed | A missing Archive or "Move to" button changes nothing and records `dropToTab` health, as now | AGENTS.md constraint 18 |
| Undo | Gmail's own Undo, as now | Gmail shows it for both "Move to" and Archive |
| Existing users | Keep today's behaviour by default for them? See decision 4 | Changing what a drop does without notice surprises people who rely on it |

**Files.** `src/modules/dropToTab.ts` (mode from the setting and the view; the archive step;
the label-view move), `src/utils/selectors.ts` (Archive button by its `jslog` id, English
`aria-label` fallback), `src/utils/storage.ts` (a `dropAction` preference, `'move' | 'label'`),
`src/options.html` and `src/options.ts` (the choice), `src/modules/dropToast.ts` (wording), and
tests for each view and each choice.

**Live checks (9226).** With throwaway mail only: a drop from Primary, from Promotions, from a
label tab and from a nested label tab, under each choice; Undo after each; Hiver, Mixmax and
ClickUp loaded.

**Effort.** About a day, tests and live checks included.

## 4. Release

All three in one release, 1.12.0, with a short store note ("Alt+Shift+1 to 9 jump to your tabs; one-click
starter tabs; choose whether a drop moves the email") and the website's switching page updated from "Not yet" to "Yes". No new
permission and no new outbound request, so no change to the store's privacy answers.

## 5. Decisions for the owner

Answered by the owner on 2026-12-07T04:26:30+00:00.

| # | Question | Answer |
|---|---|---|
| 1 | Shortcuts on by default, with a Settings toggle? | Yes, as Alt+Shift+1 to 9 (plain Alt+digit clashes with Chrome on Linux) |
| 2 | Starter tabs as three layers: your own labels, then one of three packs (Focus, Work, Life admin), then tidy-up tabs paired with cleanup rules? | Yes, approved from the preview on 2026-12-07T04:38:33+00:00 |
| 3 | Starter step in the first-run tour, nothing pre-ticked? | Yes |
| 4 | Drop setting default: "Move it there" for everyone, or only for new installs? | Move for everyone, announced in the release notes |
