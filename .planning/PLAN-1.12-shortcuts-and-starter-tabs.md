# Plan: keyboard shortcuts and starter tabs (1.12.0)

Written 2026-12-04T10:45:00+00:00 for the owner's approval, after the competitor review (Table C2:
TabMail lists Alt+1 to 9 and starter packs, Inbox Zero Tabs lists Command-K and pre-built tabs).
Nothing here is built yet. 1.11.0 (cleanup setup, rating moment, feedback to Google Chat) ships
first; this is the release after it.

## 1. Keyboard shortcuts: Alt+1 to Alt+9

**What the user gets.** In Gmail, Alt+1 opens the first tab on the bar, Alt+2 the second, up to
Alt+9 for the ninth. On a Mac the key is Option. Each tab's tooltip names its shortcut
("Clients, Alt+3"), so it is found without reading a manual.

**Design.**

| Decision | Choice | Why |
|---|---|---|
| Where the key is caught | One `keydown` listener on `document` in the content script, capture phase | Page-scoped, no permission, no `chrome.commands` (which allows only four suggested keys and needs the service worker awake) |
| Which key | `event.altKey` with `event.code` `Digit1` to `Digit9` (and `Numpad1` to `Numpad9`) | `event.key` on a Mac with Option is `¡`, `™` and so on; `code` is the physical key on every layout |
| When it is ignored | Focus in an input, textarea, `contenteditable` (compose, reply, search box, chat), or Ctrl, Shift or Meta also held | Alt+digit types characters in text fields on Windows and macOS; a shortcut must never eat what someone types |
| Tab number to tab | The Nth visible tab of the current account, in bar order, counting wrapped rows | Matches what the user sees |
| Off switch | A "Keyboard shortcuts" toggle in Settings, on by default | Someone whose other extension or keyboard layout uses Alt+digit can turn it off |
| Accessibility | `aria-keyshortcuts="Alt+3"` on each tab, and the tooltip | Screen readers announce it |
| Gmail's own shortcuts | Gmail uses single keys and Shift combinations, not Alt+digit, so no clash in Gmail itself | Checked in the live Gmail before building; to re-check in the 9226 browser with Hiver, Mixmax and ClickUp |

**Files.** `src/modules/shortcuts.ts` (new: listener, editable-target check, index to tab),
`src/modules/tabs.ts` (tooltip and `aria-keyshortcuts`), `src/utils/storage.ts` and
`src/utils/settingsOps.ts` (a `keyboardShortcuts` preference, default true, migrated for
existing users), `src/options.html` and `src/options.ts` (the toggle), `src/content.ts`
(install and dispose with the other modules).

**Tests.** Alt+1 to 9 open the right tab; ignored in every editable target and with any other
modifier; ignored when the toggle is off; a number past the last tab does nothing; the listener
is removed on stand-down; the tooltip and `aria-keyshortcuts` are present.

**Live checks (9226).** In Gmail with Hiver, Mixmax and ClickUp: each shortcut opens its tab;
typing Alt+digits in compose, the search box and Chat types as before.

**Effort.** About a day, tests included.

## 2. Starter tabs

**What it means.** A short menu of ready-made tabs a user can add with one click, so a new user
has a useful bar in seconds instead of facing an empty one. Each is an ordinary search tab: after
adding, it can be renamed, coloured, reordered or removed like any other. Nothing new is stored.

**The proposed set** (every one a plain Gmail search that works in every account and language):

| Starter tab | Search | For |
|---|---|---|
| Unread | `is:unread in:inbox` | What is new |
| Needs a reply | `in:inbox is:important -from:me older_than:2d` | Important mail sitting unanswered |
| Starred | `is:starred` | Already a Gmail view; here it gains a count |
| Attachments | `has:attachment newer_than:30d` | Files from the last month |
| Receipts | `subject:(receipt OR invoice OR order) newer_than:1y` | Purchases and bills |
| Newsletters | `unsubscribe -category:primary newer_than:30d` | Mailing lists |
| Snoozed | `in:snoozed` | What comes back later |
| Sent, waiting | `in:sent newer_than:7d` | What you sent this week |

**Where it appears.**

1. **The first-run tour**, as an optional step: tick the ones you want, or skip. The default is
   nothing ticked: the user chooses, nothing appears they did not pick.
2. **Settings, Tabs section**: an "Add a starter tab" list under the add box, showing only those
   not already on the bar.
3. **The bar's own "Manage tabs" dialog**, the same list.

**Design notes.** A starter whose search is already a tab is hidden, compared without case. The
searches live in one data file (`src/modules/starterTabs.ts`), so the website's operators page and
llms.txt can quote the same list. "Needs a reply" depends on Gmail's importance markers, which
some users turn off; its tooltip says so.

**Files.** `src/modules/starterTabs.ts` (new: the list and "not already added" filter),
`src/modules/onboarding/wizardContent.ts` and `wizardView.ts` (the optional step),
`src/options.html` and `src/options.ts`, `src/modules/tabManager.ts`, and tests for each.

**Effort.** About a day and a half, tests and the tour step included.

## 3. Release

Both in one release, 1.12.0, with a short store note ("Alt+1 to 9 jump to your tabs; one-click
starter tabs") and the website's switching page updated from "Not yet" to "Yes". No new
permission and no new outbound request, so no change to the store's privacy answers.

## 4. Decisions for the owner

| # | Question | Recommendation |
|---|---|---|
| 1 | Shortcuts on by default, with a Settings toggle? | Yes |
| 2 | The eight starter tabs above, or a shorter list? | The eight; trim after feedback |
| 3 | Starter step in the first-run tour, nothing pre-ticked? | Yes |
