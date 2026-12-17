# Changelog

All notable changes to **Gmail Labels and Search Queries as Tabs** are documented here.
The format follows Keep a Changelog, and the project uses semantic versioning. Keep
`manifest.json` and `package.json` in sync with the version headings below.

## [Unreleased]

## [1.12.4] - 2026-12-17

_Updated 2026-12-17T05:27:22+00:00._

### Fixed

- **A click right after a drop no longer makes it fail** (ADR-057, support report 2026-12-16).
  For about a second after a drop the extension drives Gmail's Labels or Move to menu out of
  sight. Any click in that time closed the menu, and the drop gave up with "Nothing changed:
  Gmail didn't respond". Reproduced live in Gmail with 1.12.3: a click 450 or 600 ms after the
  drop failed it every time. A drop cut short by the user's own click is now tried once more
  after the mouse button is released (at most 3 s), and lands: with this fix, clicks 300, 450,
  600 and 800 ms after a drop all moved the email. If the retry is cut short too, a grey notice says "Nothing changed: a click
  interrupted the move to <tab>. Drop it again.", and nothing is recorded against Gmail in
  integration health.
- **A tick on another conversation is never labelled with the dropped one.** Before opening
  Gmail's menu, a drop now checks that the dropped conversation is the only one ticked (unless
  the user ticked it); otherwise it changes nothing and says other conversations are ticked.
  A tick a drop puts back is taken off the conversation's row as it is now, even when Gmail has
  redrawn that row, never on a row Gmail reused for another conversation, and a drag started
  meanwhile recognises the drop's own tick on a redrawn row. In live rapid-drop tests with
  1.12.3, a drop that said "Nothing changed" left its conversation moved anyway.
- **Quick drops one after another move the right emails.** A drop now waits while the mouse
  button is held (the next drag) before it drives Gmail, and any click during a drop stops it
  before it chooses the label. Live, a drop driven during the next drag had moved the dragged
  email instead of the dropped one, under a green "Moved".

### Changed

- **A failed drop offers Copy diagnostics** in its red notice, so a report says which step Gmail
  did not answer. The drop notice used to replace the health notice that carried the button.

## [1.12.3] - 2026-12-11

_Updated 2026-12-11T05:58:37+00:00._

### Added

- **What the bar does when tabs don't fit** (ADR-055). A new setting in Settings, Preferences,
  "When tabs don't fit", from a user with many tabs (2026-12-10) and the owner's own wish:
  - **Wrap the tabs**, the default: while the tabs fit, + and the gear follow the last tab as
    before; once they do not, the tabs wrap in their own area and + and the gear stay at the
    right end of the first row however many rows the tabs take. The sender icons chip and the
    rating ask, while they show, take a row of their own below the tabs.
  - **Horizontally scroll the tabs**: the bar never grows. Tabs scroll sideways behind circled ‹ and ›
    arrows, which page one screenful and grey out at either end; + and the gear stay fixed on
    the right. The arrows show only while the tabs do not fit, and a soft fade marks an edge
    with more tabs beyond it. The open tab is brought into view when it changes; a dot on an
    arrow says a tab out of view that way has unread mail; trackpad swipes, Shift + mouse
    wheel and clicking and dragging the tabs scroll the row (a drag never opens a tab);
    holding a dragged email over an arrow scrolls the row, so a drop can reach any tab, and a
    tab scrolled out of view never takes a drop. "Move tab" mode is always the plain wrapped bar of 1.12.2.
  - The row keeps its place when the bar is redrawn or Gmail moves it to another view, an
    open tab menu follows its tab along the row, and a touch swipe or a tab reached with the
    keyboard is not pulled back to the open tab. The one-line row works in right-to-left Gmail.
- **Settings says when a change is saved** (ADR-056, owner 2026-12-11). Each change on the
  Settings page shows a short green note at the bottom right once it is stored: "Settings
  saved", "Tab added", "Tab removed", "Order saved", "Color saved" or "Rule saved". A change
  that could not be saved is red, as before. Several changes in a row keep one note on screen.

### Fixed

- **A theme or tab colour that could not be saved now says so** in red, instead of nothing
  (ADR-056).
- **Picking the theme or tab colour already in force saves nothing and says nothing**, instead
  of a green note for a change that did not happen (ADR-056).
- **"Tab added" is said once the tab is stored**, and the field is cleared, even if the list
  cannot be read back; then a red note says "Your tab was added. Reload this page to see it."
- **On the one-line row, the next arrow press after a swipe or press pages from where the row
  is**, not from where an interrupted glide was heading (ADR-055).
- **An open tab menu whose tab scrolls out of view hands keyboard focus to the arrow on that
  side**, instead of pulling the row back to the tab (ADR-055).
- **Choosing "Move tab" from a tab's menu puts focus on Done**, not on a menu button that is
  no longer shown.
- **Settings no longer shows an old "Unavailable" after an update.** Each part of the Gmail
  integration keeps the last result it saw, and a result recorded by an older version stayed on
  Settings until that part happened to run again; a user still saw an error a version had
  already fixed (reported 2026-12-09). A new version now starts with a clean slate: each part
  shows "Not used yet" until it runs, and a break it finds is told again in Gmail (ADR-054).
  Reloading the same version, as in development, keeps what it saw.

## [1.12.2] - 2026-12-09

_Updated 2026-12-09T04:14:05+00:00._

### Fixed

- **Unread counts for labels Gmail's sidebar does not show keep up.** A label under a collapsed
  parent, under "More", or hidden from the label list is counted from Gmail's feed, which was
  read again only when something in Gmail's sidebar changed. Marking mail in such a label read or
  unread changes nothing there, so the count stayed as it was until Gmail was reloaded (reported
  by a user, 2026-12-08). Measured the same day: a feed read as the sidebar moved also came back
  one change behind. The count is now read again about 1.5 s after Gmail saves any change to
  mail, re-reads at least 5 s apart, and not at all while Gmail is idle. A feed answer from
  before Gmail's last change is never kept as fresh, and a fetch still on the wire from before
  it is not reused (ADR-052).
- **A sign-in page or a broken feed no longer shows as "0 unread".** A feed reply that is not
  the feed, or whose count is not a number, now keeps the last known count and backs off.
- **A live count is no longer guessed onto the wrong tab.** Gmail's own data names labels
  loosely, so "Work/2024" and "Work 2024" looked alike and one could show the other's count. A
  loose match is now taken only when one tab and one count share the name, and only an exact
  match can hold off the feed's next answer.
- **Counts are read only for the account the address names.** Gmail opened at an address
  without its account in it (`/mail/?authuser=…`) could have read the default account's feed.
  It now reads none there.
- **Two Gmail windows saving at the same moment take turns.** When the extension's background
  part is slow, each Gmail window saves on its own; it now waits for any other doing the same
  (up to 3 s) before writing, so neither undoes the other's change.
- **The export download takes only what Export sends**: a text body under a plain `.json`
  name, anything else refused with a reason.

## [1.12.1] - 2026-12-08

_Updated 2026-12-08T18:09:44+00:00._

### Added

- **A drop moves the conversation off your other tabs** (ADR-051). A new drop setting, now the
  default: "Move it there, remove it from other tabs". It adds the tab's label and takes off the labels
  of the other label tabs on the bar and of the label you dragged it from, and from the inbox it
  also archives, as a move does. Other labels are never touched. Asked for by a user whose conversations piled up on several
  tabs. The 1.12.0 choices remain ("Move it there, keep it on other tabs" and "Add the label,
  keep it where it is"); anyone who chose "Add the label" keeps it. Done through Gmail's own
  "Labels" menu: its tick boxes, then its "Apply". Every tick is read back before "Apply", so a
  tick Gmail did not take changes nothing and says so. Gmail's Undo after a drop from the inbox
  puts it back in the inbox; the label change stays (measured 2026-12-08).
- **The first drop says what happened and how to change it**, in a longer green notice with an
  Open Settings button, once per device: "Moved to Work and removed from your other tabs. To
  keep it on them too, change this in Settings."
- **Tab colors as an outline, now the default** (ADR-051). A colored tab gets an outline in its
  color instead of a dot before its name, so it is no wider than a plain one, for a bar with many
  tabs. Settings, Preferences, Tab colors brings the dot back.
- **Paste a tab set** (ADR-050). Ask an AI assistant (Claude, ChatGPT, Gemini) for a Gmail
  Labels as Tabs tab set, paste what it writes into Settings, Your tabs, Paste a tab set (or
  Configure tabs over Gmail), see the tabs it will add, and press Add. A tab set only ever adds;
  tabs already on the bar are skipped. The format, `{"gmailTabsSet": 1, "tabs": [...]}`, takes a
  label, a search or a Gmail view per tab, with an optional title and colour, and is published
  on the website's guide and in its llms.txt. Chosen instead of a command-line tool, which would
  have needed a helper installed outside the store and a new permission.

### Fixed

- **"Show as Tabs" no longer appears in Gmail's "Labels" menu.** Ticking a box in the toolbar's
  "Labels" menu read as opening a sidebar label's menu, so our "Show as Tabs" (or "Remove from
  Tabs") item was added there, for some sidebar label.
- **A tab set's "important" view opens.** Gmail did not open `#important`; it now opens the
  search for the same mail, `is:important`.
- **A tab's color can be taken off again.** Choosing Default (no color) changed nothing, on the
  options page and over Gmail, because the change crossed to the background worker as JSON,
  which drops a field set to nothing. A cleared field now travels by name (reported by a user,
  2026-12-08).
- **The Focus starter set's Starred tab takes drops.** It was the `is:starred` search, a search
  tab, so a drop on it was refused. It is now Gmail's own Starred view: the same mail, and a drop
  stars it. Starred tabs added before stay as they were.
- **Sender icon settings grey out while sender icons are off.** They were already disabled, but
  looked the same, so they seemed to do nothing.
- **Clicking the tab you're already on reloads the list**, as clicking the current label in
  Gmail's sidebar does. It used to do nothing, because the address was already the same, so
  anyone waiting for new mail reloaded the page (from a store review, 2026-12-07). The tab now
  presses Gmail's own Refresh; if Gmail shows none, a grey note says the tab is already
  showing. Inside a conversation the tab still goes back to the list. Measured the same day:
  returning to a search tab already shows new mail, so search results do not go stale. The
  drift canary watches the Refresh button (R1).
- **The drift canary no longer reports DEGRADED for a healthy Gmail.** Check D3 looked for
  "Inbox" in "Move to" while showing the inbox, where Gmail never offers it. It now reads that
  from a label view, where a drop on an Inbox tab comes from, and accepts the toolbar's "Move to
  Inbox" button too, as the drop itself does.

## [1.12.0] - 2026-12-07

_Updated 2026-12-07T16:30:19+00:00._

### Added

- **Nothing you do ends in silence** (ADR-049). One notice, bottom right, everywhere: green
  when done, grey when nothing changed for a reason, red when something failed or can't be done.
  Red ones have a close cross and stay while you point at them. Every browser pop-up the
  extension used (about 25, in Gmail and in Settings) is now this notice, and a test keeps
  pop-ups out. A shortcut number with no tab says so, and so does the first shortcut pressed
  while shortcuts are off. Starter tabs say when everything picked is already on your bar. If
  part of the extension stops working in your Gmail, a red notice says so once, with "Copy
  diagnostics", instead of only the Gmail integration card knowing.

- **Drop an email on Inbox or Starred** (ADR-048). Inbox puts it back in your inbox (from a
  label, it keeps the label); Starred stars it, or every ticked email when you drag a
  selection. A tab that can't take a drop (a search such as Meetings, Sent, a category) shows a
  "not allowed" look while you drag over it and says why when you drop. A drop Gmail didn't
  start says so too. A label tab whose label no longer exists in Gmail gets a warning dot.

- **Starter tabs: a useful bar in one click.** After the first-run tour, and from "Add starter
  tabs" in Manage tabs and in Settings, a chooser offers three layers: your own Gmail labels,
  busiest first (over Gmail only); one pack for how you use email (Focus, Work, Life admin or
  Catch up, which adds Unread this week, To me unread and Snoozed;
  Work's "My team" tab searches your company domain, worked out in your browser and never on
  gmail.com or other public addresses); and tidy-up tabs (Big emails, Old unread, Promotions),
  where Promotions can also get a rule that archives it after 30 days. Nothing is ticked for
  you, tabs already on your bar are left out, and everything is added in one save. Every starter
  tab is an ordinary tab you can rename, recolour or remove.

- **A drop on a tab now moves the email there, wherever you drag it from** (ADR-044). From an
  inbox tab such as Promotions or Updates it gets the label and leaves the inbox; from a label
  tab it leaves that label for the new one, so it no longer collects every label it passed
  through. A new setting, "When you drop an email on a tab", switches back to only adding the
  label. Dropping an email on the tab you are already viewing says "Already in" and changes
  nothing.

- **Settings reads in order, and is shorter.** Every card on every page has a bold number in a
  filled circle beside its title, 1, 2, 3 in the order to read them, so the eye knows where to
  start and a card can be named when asking about it. Settings now has seven cards: the tour,
  starter tabs, Your tabs (adding a tab now sits above the list), sender icons, Preferences
  (with the theme as its first row), Gmail integration, and Data & sync (Export, Import and
  Uninstall in one row, each with a tooltip). From 1200px wide the cards sit in two columns,
  read down the first and then the second; very wide screens centre a wider page. "Add starter
  tabs" is an accordion with a large plus that turns into a minus. Each pack lifts and shows a
  tooltip naming every tab it adds; each tidy-up tab has a tooltip too. Text across Settings,
  Automation rules, the guide, Privacy, Support, Logs, the starter tabs chooser and the tour is
  cut to the point.

- **Sender icons are on for everyone** (ADR-045). New installs get sender icons with website
  icons. Existing users get them too, unless they had explored the setting and kept it off. On
  the first two Gmail visits a chip at the end of the tab bar says "Sender icons are on" with
  Got it, Turn off and a close cross; any of them ends it. The tour has a new slide, "See who each email is
  from", where icons pop onto the miniature's rows, with an on/off switch when it runs in
  Gmail. Privacy, the store listing and the privacy policy say so, briefly.

- **A shorter Configure tabs dialog.** The three theme buttons become one button in the header
  that steps Auto, Light and Dark (it turns as it changes). Full settings opens from a wrench.
  "Add" sits beside the input, "Add starter tabs" is one row with a plus, the tab list scrolls
  on its own, and Export, Import and Uninstall share one row with icons and tooltips. Every
  dialog now fits inside the window: the body scrolls and the header and footer stay put. The
  tour's theme choice now lists Auto first, as everywhere else.

- **Auto is the default theme** (ADR-046). With no theme chosen, the tab bar and pages follow
  Gmail's own theme. Anyone who already picked one keeps it.

- **Every screen size is tested** (ADR-047). A new layout audit,
  `scripts/responsive-audit.mjs`, renders every page and dialog at twelve sizes from a 360px
  phone to a 3840px monitor and fails on sideways scrolling, overlaps, oversized dialogs and
  controls too small to hit. Its first run enlarged the account picker, selects, inputs, the
  tour's buttons, the dialogs' close buttons and the tab list's buttons, and stopped a tab row
  pushing a phone-width page sideways.

- **A shorter feedback form.** "Send feedback" now sits on the same line as "Include
  diagnostics" (full width below it on a phone), and the two paragraphs explaining the
  diagnostics and how messages are relayed are gone. The Privacy section still says what is
  sent and kept.

- **The first-run tour shows the newest features.** A new slide, "Drop an email on a tab to
  file it", plays the drop in the miniature: an email is carried onto the Clients tab, only that
  tab lights up, the email leaves the inbox, the counts change and Gmail's "Moved to Clients"
  note appears. The first slide now mentions Alt+Shift+1 to 9. With the sender icons slide the tour
  has eight steps instead of six. Leaving the counts slide early no longer leaves its numbers part-way on later slides.

- **Dragging an email onto a tab works again, and the tab it will land on stands out.** Gmail
  changed the cursor it shows while carrying an email (from its own cursor image to the plain
  "grabbing" hand), and the extension took that to mean no drag was happening, so no tab lit up
  and a drop did nothing. Because Gmail rolls changes out to accounts gradually, both cursors
  now count, and so does a second, separate sign: the "Move 1 conversation" box Gmail shows
  while dragging. Any one of them is enough. If a drag ever shows none of them, the health panel
  in Settings says so, and the drift canary has a new check (D2) that drags a row for real and
  reports which signs Gmail shows. Only the tab under the pointer is highlighted,
  now with a tinted fill and a lift as well as the outline.

- **Keyboard shortcuts: Alt+Shift+1 to Alt+Shift+9 open the first nine tabs** (Option+Shift on
  a Mac). Shift is part of it because plain Alt+digit is Chrome's own tab switching on Linux.
  Ignored while typing (compose, reply, the search box, chat) and when Ctrl or Meta is held.
  Each tab's tooltip names its shortcut, and screen readers get it through
  `aria-keyshortcuts`. On by default; a "Keyboard shortcuts" switch in Settings turns them off.

## [1.11.0] - 2026-12-04

_Updated 2026-12-04T17:39:15+00:00._

### Added

- **A drop on a tab ends with a short green notice, and never with Gmail's menu on screen**
  (owner's decision, 2026-12-04, after a user's screenshot of Gmail's "Label as" menu left
  open). Gmail's menu is no longer shown while a drop drives it; when the drop has labelled or
  moved the mail, "Added to Clients" (or "Moved to", or "Already in") slides in at the bottom
  right and fades after about two seconds, beside Gmail's own confirmation with its Undo. When
  nothing changed it says why in grey: other conversations ticked, the list redrawn, a label
  renamed or named twice, or Gmail not answering. ADR-043.

- **A rating ask at the third successful moment** (owner's decision, 2026-12-04). Once, when
  someone has had three successes (a drop on a tab that labelled mail, or a tab added from
  inside Gmail with "Show as Tabs" or "Save current view as tab"), the bar asks whether they
  would like to rate the extension. It sits outside the regular ask's three showings: its "Not
  now" ends only this ask and puts the regular one away for 30 days without counting, and it
  never appears within a week of a "Not now" on the regular ask. "Rate it" and "Don't ask
  again" end both. ADR-042.

### Changed

- **A new logo** (owner's choice, 2026-12-04, option C of three): a white envelope with tabs
  along its top and an unread dot, on the same blue. A bolder version is used at 16 and 32
  pixels, where the tabs would otherwise blur. Sources in `store-assets/logo/`; the store
  screenshots, promo tiles and video cards are redrawn with it (`build.mjs --compose-only`
  redraws them without a new capture). Before choosing it, the old icon's white centre, lost to
  a background remover, was filled in again (2026-12-04T16:10:58+00:00).
- **Cleanup rules start in three steps instead of five** (owner's decision, 2026-12-04, option
  D). The generated script schedules itself: `installDailyCleanup` is its first function, so
  pressing Run in the Apps Script editor sets the daily run (3 to 4 am in the project's time
  zone) after checking the account; running it again replaces the schedule, and
  `removeDailyCleanup` stops it. The guide opens a new project at script.new, walks through
  Google's "hasn't verified this app" screen, and once the script is copied a panel puts the
  next step in front of the user. No sign-in, no new permission, no cost. ADR-041.
- **Feedback goes to Google Chat, and is kept for a year** (owner's decision, 2026-12-04). The
  relay posts each message to the maintainer's Chat space, emails it through Resend only if
  Chat does not answer, and keeps it in Cloudflare D1 with no IP address for 365 days for
  release planning. Settings, SECURITY.md and README say so. The relay change is deployed when
  1.11.0 is live, because 1.10.0's Settings page says the relay keeps no message. ADR-040.

### Fixed

- **Gmail's "Label as" menu could stay open, and stop responding, after a drop on a tab**
  (reported by a user, 2026-12-04). Two causes, both measured in live Gmail. Gmail finishes
  placing a menu a frame after opening it, and that late step put back a menu the drop had
  already closed: the label was applied, then the menu reappeared. The drop now lets the menu
  settle before choosing, and checks it stayed closed. And a menu closed without choosing
  anything (the conversation already had the label, or the label was missing) was closed with
  an Escape that Gmail ignores, because its search box has focus; it is now closed with Gmail's
  own Labels button, or a click outside it. ADR-043.
- **A strict pre-release audit, and its fixes** (2026-12-04T17:39:15+00:00).
  - Drop on a tab: Gmail's hidden menu takes no clicks, so a click meant for the bar can never
    choose a label under it; a menu that closes while it settles ends the drop cleanly and puts
    the selection back (`menu-closed`); the extension's own presses no longer cancel a drag the
    user has already started, nor count its own tick as the user's selection; up to five drops
    wait their turn instead of one; a menu open before the press, ours or another extension's,
    is never taken for Gmail's; a menu whose items carry no names is recorded as Gmail changing
    (`no-items`) rather than a missing label; standing down cancels a drop under way. The notice
    is announced by screen readers.
  - Unread counts: a label named in a non-Latin script (Работа, 仕事) or with accents is matched
    by its own letters; before, such names all reduced to nothing and could borrow another
    view's count.
  - The rating ask: its writes run one after another, so two successes at once both count;
    after an answer, keyboard focus lands on the first tab; in a tab cut off by an update, an
    answer says it could not be kept.
  - The generated cleanup script: its closing notes still described the old hand-made
    trigger, which could have set the cleanup up twice; they now match. The account check
    ignores case. A rule with an unknown action, or a move with no target or onto its own
    label, is left out, and Settings says why beside the rule; ages are clamped before they
    reach the script. Run again, the script now says it replaced the earlier schedule instead
    of logging "Stopped" before "Done" (seen in a real Apps Script project, 2026-12-04), and
    the guide matches the consent screens Google shows today.
  - Settings: Export includes a rule edit made a moment before; the panel after copying says
    to select what is already in the new project and names the account Apps Script must be
    open in; the feedback box cannot be typed into while it sends, so a success never wipes
    new text; the account list notices one account replaced by another; focus stays put when
    a rule's action changes; "All settings" brings an identical Settings tab forward instead
    of opening another.
  - The relay: Chat gets 4 seconds and email 5, inside the extension's 12, so a message that
    arrives is never reported as a timeout; the daily ceiling is also counted in D1, which
    stays right under a flood from many locations.
  - Dialogs and listeners left behind by a copy of the extension that stood down are removed;
    exports nothing imported are no longer exported; the welcome page shows the logo.
- **The options guide's sub-steps** read at body size, and their bold words are not mistaken
  for step titles.
- **A flaky service worker test.** Each test loads a fresh copy of the worker, whose re-enable
  check waits a second; on a slow run an earlier copy's check fired inside a later test. Each
  copy's timers are now cleared when its test ends.

### Store and media

- The demo video is re-recorded from 1.11.0, with a drop-on-tab scene and the three-step
  cleanup setup: https://youtu.be/D7nxxl-SSFU (public 2026-12-04). New scripts:
  `studio-upload.mjs` uploads through YouTube Studio, and `build.mjs --compose-only` redraws
  the store screenshots and tiles without a new capture.
- The store description no longer links the source repository (owner's decision,
  2026-12-04); the source stays public and the listing still says it is open source.

## Relay change, 2026-11-29 (no extension release)

- **The feedback worker counts delivered messages for the maintainer's ops dashboard** (2026-11-29T20:18:18+00:00). After a message is sent, it writes one key to the shared `palworks-feedback-log` KV namespace (binding `FEEDBACK_LOG`) naming the product (`gmail-tabs`), the category and the time; never the message, the reply address or the diagnostics. Best-effort, after the reply through `waitUntil`; keys expire after 400 days. Failed sends and honeypot hits are not counted. The extension is unchanged.

## [1.10.0] - 2026-12-03

_Updated 2026-12-03T12:24:37+00:00._

### Added

- **Drop conversations on a label tab to label them** (requested 2026-12-02). Drag one or
  more conversations from the list onto a tab for a label and they get it, exactly as a drop
  on the label in Gmail's sidebar would do: from the inbox itself they move there; elsewhere,
  the inbox's category tabs included, the label is added and they stay where they are. It works through Gmail's own "Move to" and "Labels" menus, found the same
  way in every language, so Gmail shows its own confirmation and Undo. A tab lights up while
  it can take the drop; search tabs and Gmail's own views do not. When the drop is ambiguous
  (an unselected conversation dragged while others are selected, or two labels with the same
  name) nothing changes. A new row on the options page says whether it is working, and the
  drift canary checks Gmail's menus every day (D1). ADR-037.
- **The reply address is filled in for you** (owner request, 2026-12-03). The optional
  email field on the Support & Feedback page starts with the Gmail account the settings
  belong to, and follows an account switch. The page Chrome opens after an uninstall does the
  same: its link carries the address of the Gmail account last on screen after `#`, which a
  browser never sends to the server, and the page removes it from the address bar before its
  analytics load. Both stay optional: clear the field to send without one, and an address you
  typed or cleared is never replaced. ADR-039.

### Fixed

- **"Show as Tabs" with Quick settings open** (found in the owner's manual test,
  2026-12-03). With Gmail's Quick settings panel open, a label's menu had no "Show as Tabs"
  item: the panel also calls itself a menu, sits later in the page, and was taken for the
  menu that had just opened. A drop on a tab had the same flaw. Only a menu that holds menu
  items now counts as open.

- **The tab bar stays under Gmail's toolbar** (reported 2026-12-02 with a screen recording
  and a screenshot). The bar could end up below the message list, or out of sight, and stay
  there until the page was reloaded. It had been placed after a fallback element that turned
  out to be the whole mail view, not a toolbar, and a shortcut then kept it there. The bar
  now goes only under Gmail's toolbar for the view on screen, and waits for one when there
  is none. The drift canary checks this every day (B1). ADR-034.
- **A tab saved from Gmail's advanced search opens the search, not the form** (same report).
  Such a tab reopened Gmail's search form over its results, and Gmail misread the form's own
  date, so the results drifted between visits. The tab now opens the search the form ran,
  for tabs saved before this version too. "Date within 1 month" becomes "newer than 1 month",
  a window that moves with today. ADR-035.
- **Photo themes** (found in live testing). Over a Gmail photo theme the 'System' setting
  read the theme as dark, from the grey Gmail paints behind the photo, and drew a dark bar on
  Gmail's light card. The theme is now read from the colour Gmail writes its own text in, and
  over a photo the bar lets Gmail's card show through. ADR-036.
- **The bar follows a change of Gmail theme within seconds**, including one Gmail makes by
  rewriting a stylesheet in place, which went unnoticed before.
- **Labels and headings are in sentence case throughout** ("Configure tabs", "Pin current
  view", "Remove tab"), as the project's own convention asks. "Show as Tabs" in Gmail's label
  menu keeps its name, which the store listing and website use for the feature.
- **The feedback relay keeps line breaks in a message**, so numbered steps in a bug report
  arrive as written (relay code; takes effect once the relay is redeployed).

- **Found by a master audit before release** (2026-12-03: four specialist reviews of the whole
  codebase, a live run with Hiver, Mixmax and ClickUp installed, and slow-network reloads), and
  fixed:
  - The options page loaded a web font from Google on every open, a request nobody had turned
    on. It uses the system font now, and the build fails if any page or stylesheet loads from
    another origin.
  - Dropping on a tab: a conversation in the split reading pane, dragged by its second line,
    is now found; nothing happens if the list was redrawn, the row now shows a different
    conversation, or the view changed in the meantime; only Gmail's list toolbar is used, and
    two matching buttons are refused; a tab typed in another case reaches its label; a second
    drop made while the first is being applied waits its turn; and a label renamed since the
    tab was made is no longer reported as a Gmail fault.
  - Gmail's own "Labels" and "More" menus were taken for a label's menu, which could add
    "Show as Tabs" there and record the label menu as broken. Seen live; fixed.
  - The tab bar now reports its own health on the options page, backs off instead of fighting
    another extension that keeps moving it, keeps a view tab lit while a conversation from it
    is open, and lights a label tab whatever the case it was typed in.
  - Badges for labels Gmail hides from its sidebar are counted again when mail moves, and get
    another chance after a first count that timed out on a slow link.
  - If loading settings fails for a moment, the tab bar tries again instead of staying empty,
    and it no longer draws before its theme is known.
  - A copy of the extension replaced by an update no longer redraws the bar from a leftover
    listener.
  - Labels containing "http" (`http-errors`) were stored as broken links; addresses outside
    Gmail are now refused with a reason, and a pasted advanced search gets a readable title.
  - Settings with a malformed tab entry no longer hang every page that reads them.
  - Dark-theme red text, the selected theme button in dark, and the options page's red text in
    light now meet WCAG AA; toggles and selects show keyboard focus; the drop line in the
    options tab list shows where the tab will land; row buttons have spoken names and keep
    focus after a change; the tour keeps focus when Back disappears.
  - Styles injected into Gmail no longer reach other extensions' elements that share common
    class names such as `.primary-btn`.
  - Export reports a blocked download, import explains when no account is open yet, uninstall
    ignores a double click, an all-space title is refused, pinning while a conversation is open
    pins the view, and a quick click in Settings is not undone by a slow first read.
  - A full Chrome sync store across all accounts has its own message, separate from one full
    account.

### Removed

- **The `management` permission.** The "Uninstall extension" button uses
  `chrome.management.uninstallSelf()`, which needs no permission, so the install prompt no
  longer says the extension can manage your apps and extensions.

### Changed

- **The tab bar takes the colour Gmail paints behind it** (requested 2026-12-01: dark mode
  did not match Gmail's own dark theme). The bar's background was a fixed grey per theme,
  #202124 in dark, which is not the colour of Gmail's dark surfaces. It now copies the colour
  of the surface it sits on, but only when every text colour on the bar still reaches WCAG AA
  against it. Gmail's Dark theme is a translucent grey over near-black, so the layers are
  blended into the one colour you see; over a background image, or a surface of the opposite
  lightness, the bar keeps its fixed colour. Checked live against Gmail's Default and Dark
  themes. ADR-036.

## [1.9.0] - 2026-11-26

_Updated 2026-11-26T09:09:48+00:00._

### Fixed

- **Unread badges show the number Gmail shows** (issue #1 and the owner's own report). A
  badge now copies the count on the same view's row in Gmail's sidebar, and follows it as it
  changes. Measured on a 32-label account before the fix: the inbox badge read 446 against
  Gmail's 9, because it counted every category while Gmail shows Primary; and every nested
  or spaced label read 0 from the Atom feed, because the feed names `Parent/Child Name` as
  `Parent-Child-Name`. After: 35 of 35 badges matched. The count is read as a number rather
  than from English text, so it works in every language. Labels Gmail hides from the sidebar
  still get a count from the feed, under the right name. ADR-030.
- **Settings open on the Gmail account you opened them from** (reported 2026-10-20 by a user
  with a Workspace mailbox and a gmail.com one). The options page always showed the first
  account stored. The Gmail settings dialog and the toolbar menu now say which account they
  came from, and the page opens on it.
- **Found by a full audit of the repository before release** (2026-11-26, seven specialist
  reviewers and an adversarial pass), and fixed:
  - Opening Settings from the toolbar menu did not open on the current account after all:
    the account rode on the wrong reply. It is now on the reply the menu reads, with a test
    that fails without it.
  - A label with a `+` in its name (`C++`) was read back as `C  ` in four places, and a
    stray `%` in a pinned view's address could throw and stop the badges of every later tab.
    Every Gmail address fragment is now decoded by one function that cannot throw.
  - A page script could send the badges a count that was not a number. Counts from the page
    are now checked on arrival as well as at the source.
  - Dragging a tab while another window changed the list could move the wrong tab or empty
    the bar. A drop now follows the tab by its id, and is dropped if the tab is gone.
  - A tab color set by a newer version was erased when an older one wrote. Unknown plain
    color names are now kept (and drawn as no color), on read and on import, so the next new
    color survives.
  - "Don't ask again" in one Gmail tab did not reach the others, and a "Not now" there could
    undo it. The rating ask now follows the other tabs.
  - On Settings, switching accounts now updates the address, so a reload stays on the
    account; two quick switches can no longer land on the wrong one; and the page commits
    to the new account only once its settings have loaded, so a failed load leaves it on
    the account it was showing instead of editing one account under another's name.
  - The Settings and welcome pages scrolled sideways on a 360px phone. The account chip now
    sits in the page there, every button is at least 40px tall, keyboard focus is visible
    on every control, and the empty-account text meets contrast in the light theme.
  - In Gmail, tab borders follow the dark theme, a very long tab name is shortened with the
    full name on hover, the rating ask drops its question on a narrow window, and the
    import and delete dialogs fit a small screen.
  - The account lookup no longer writes Gmail's page title, often a mail subject, to the
    console every second while Gmail loads, and the tab bar stops measuring every toolbar on
    every Gmail change once it is in place.
  - The badges follow Gmail's sidebar at least once a second even while it changes
    constantly, and read it once per refresh instead of once per tab.
  - Button labels are in sentence case ("Export settings", "Send feedback").

### Added

- **Four more tab colours**: brown, gray, indigo and lime, twelve in all (asked for
  2026-10-29).
- **A rating ask, once the tabs are part of someone's day.** After a week and 30 tab clicks,
  the bar ends with "Finding these tabs useful?" and three plain buttons: Rate it, Not now
  (30 days, at most three times), Don't ask again. It asks for a rating, never a particular
  one. The options page's rating card no longer asks for five stars. ADR-032.

### Changed

- **The uninstall page is our own.** Removing the extension now opens a one-question page on
  the website instead of a Tally form, and the answer reaches the support mailbox without
  passing through a third party. The address carries the version and nothing else. ADR-031.
- Development: esbuild 0.28.2 (clears a low-severity advisory in its development server,
  which this project does not use), and the other development tools to their latest
  in-range versions.
- **Licence: AGPL-3.0 plus a commercial licence, from 1.9.0.** `LICENSE` is the unmodified
  GNU AGPL 3.0, `COMMERCIAL-LICENSE.md` says when a commercial licence is needed and how to
  ask, `CONTRIBUTING.md` states the terms a contribution is accepted on, and source files
  carry `SPDX-License-Identifier: AGPL-3.0-only`. Versions up to 1.8.1 were MIT, and copies
  of them keep it.

### Repository and tooling

#### Fixed

- **The feedback relay refuses an oversized body before reading it**, by its declared size,
  answers `411` to a body that declares no length, and measures the body in bytes.
- **Public files carry no personal address or mailbox counts.** The Web Store upload script
  reads its credential file names from `~/.config/gmail-labels-as-tabs/cws.json`, and the
  canary records and prints whether labels exist, not how many.

- **The drift canary measures the account it is told to, not whichever is first.** From
  2026-10-29 it reported "a Gmail contract broke" every night, and Gmail had changed
  nothing: a Google account with no user labels had been added to the first Chrome profile
  it copies, so `/mail/u/0` opened a mailbox with no label menu and C1 to HOVER failed in a
  cascade. The extension passed every check against the intended account throughout.
  - `CANARY_ACCOUNT` (in `alerts.env`, or `--account`) names one or more accounts in order
    of preference. Gmail is opened with `authuser`, so the account's `/u/N` index no longer
    matters, and a run that lands on a different mailbox is SKIPPED, not judged.
  - A mailbox with no user labels is passed over while another profile or account remains.
    If nothing else gives a verdict, it is judged after all, so a Gmail change that hides
    every label still reports as a FAIL.
  - The account is never printed: output names it by position ("account 1 of 2"), Gmail
    URLs and navigation errors have the address replaced, and `run-canary.sh` removes any
    email address from text bound for a GitHub issue.
- **The canary no longer leaves profile copies behind.** Now and then a Chrome helper
  process wrote its caches back after a run deleted its profile copy (181 MB each, no
  cookies). Each run now deletes `glt-canary-*` folders older than six hours.

#### Changed

- **The drift canary watches the count the badges copy.** A new weak check, U1: the inbox
  count sits in a `.TO` row as `.bsU` beside the link, and the extension's inbox badge
  equals it. A miss is DEGRADED, not FAIL, because the badge still has fallbacks. The count
  is never printed or recorded; the fingerprint keeps only whether U1 held.
- **Store screenshots show 1.8.1.** `scripts/store-assets/build.mjs` is rebuilt around demo
  data: it runs the real extension in a throwaway headless copy of a signed-in profile,
  swaps invented senders, subjects and label names into the real Gmail page for the shot,
  and refuses any shot that still holds anything else. The five screenshots are now the
  tab bar, sender icons, "Show as Tabs" in Gmail's label menu, cleanup rules and privacy;
  colours, dark mode and the tour make way, since the store takes five.

## [1.8.1] - 2026-09-30

> 1.8.0 was uploaded to the Chrome Web Store as a draft and never submitted. This is 1.8.0
> plus every fix from the pre-submission audit of the same day: six reviews (lifecycle,
> storage, Gmail DOM, extension pages and rules, tooling and cross-repo consistency, dead
> code and docs), each finding verified before it was fixed and tested.

### Fixed

- **Cleanup rules.**
  - The Promotions, Social and Updates starter templates made label tabs and searched
    `label:"Promotions"`, which matches nothing unless you made such a label. They now make
    `#category/...` tabs whose rules search `category:promotions` (and so on), and the rule
    list accepts category tabs. Tabs made from the old templates are left alone.
  - Archive and Mark read rules searched mail they had already handled, so on a large
    mailbox they re-processed the same newest 200 threads every run and never reached the
    older ones. Archive now adds `in:inbox` and Mark read adds `is:unread`.
  - Every batch call goes to Gmail in chunks of 100 threads, its limit, and a run stops
    starting new work after five minutes, inside Apps Script's six, still writing its
    summary and log.
  - Generate script built the script from edits not yet saved, so a threshold typed a
    moment before could be missing from it. It now saves pending edits first.
  - Two rule edits in quick succession could overwrite each other. A rule edit now sends
    only what changed (`patchRule`), and the days field is a whole number from 1 to 3650.
- **Two copies of the content script in one tab.** A Gmail tab still loading at install
  got the manifest's copy and the worker's. The copy that stands down now removes its
  message, storage and theme listeners and stops its account polling, so Configure in the
  popup no longer opens and closes the settings in one click, and a first-run tour it had
  opened is handed to the copy that stays. The page-world interceptor wraps XHR once,
  however many times it is injected, so a tab left open across updates no longer parses
  every Gmail response once per update.
- **Slow and interrupted connections.**
  - Account detection stopped after a minute; it now carries on every five seconds.
  - A live unread count from Gmail could be reverted to the older feed count by the next
    redraw.
  - A stalled website icon request kept running after its timeout, so the four-at-a-time
    limit did not hold on the network.
  - After its settling ladder, the bar could return to "theme unresolved" and stay
    transparent.
- **Re-enabling the extension** left every open Gmail tab with a dead bar until reloaded.
  The worker now reaches those tabs once per session.
- **A full settings store** (Chrome sync allows about 8 KB per account) made adding a tab
  fail silently in Gmail. Every failed save now shows a notice saying what happened.
- **Import** keeps only known fields, renumbers duplicate tab ids, drops rules for tabs the
  backup does not have, caps text and file size, and matches the account address in any
  case. The backup taken before uninstalling now includes rules and the theme, and the
  uninstall stops if that backup did not download.
- **Pinned `#label/` views** asked the unread feed for a doubly encoded label, and lost
  their highlight inside a thread. A label with `%` in its name broke the sidebar
  fallback for every tab.
- **Dropping text, a link or a file on a tab** threw an error. Tabs now accept only their
  own drags.
- **Finishing the welcome tour reloaded Gmail**, losing an open draft. It now asks the
  worker to reach the tab, and reloads only if that fails.
- **Accessibility.** Every dialog has dialog semantics, keeps focus inside, returns it on
  close, and keeps its key presses away from Gmail's shortcuts. The theme buttons say
  which one is on.

### Changed

- **The feedback relay** names a network in its rate-limit counter by a keyed hash rather
  than its IP address, no longer adds the sender's country to the email, gives up on the
  email service after eight seconds, and has a burst limit and a daily cap. The privacy
  pages, in the extension and on the website, now say what the relay does, including
  Cloudflare and Resend, and that diagnostics are included unless unticked.
- **Tooling.** The upload script refuses a dirty tree or a stale zip; the YouTube uploader
  and the website's live contact check are dry runs unless told otherwise; the drift
  canary alerts after seven skipped runs and counts build failures; the store-asset
  generator removes its demo account afterwards; CI type-checks and checks every bundle and
  every shipped file.
- Removed: `generate_icons.py`, which overwrote the real icons with plain squares, and two
  unused mockup images.

## [1.8.0] - 2026-09-30

> 1.7.4 was built, tagged and never submitted. This carries it, and everything since 1.6.2.

### Added

- **Sender icons, off until you turn them on.** A chip at the start of each inbox row
  names the organisation the mail is from (`alerts@email.mashreq.com` shows as
  `mashreq.com`, `billing@icici.bank.in` as `icici.bank.in`), with a coloured letter.
  Turn on **Load website icons** as well and the organisation's own icon replaces the
  letter once it has loaded. Mail from `gmail.com`, `outlook.com` and other mailbox
  providers shows the sender's initial rather than thirty copies of the provider's logo;
  the provider's icon is an option. Settings apply at once, without reloading Gmail.
  Controls are on the options page under Sender icons.

  Rebuilt from the "Gmail Sender Icons" extension without its InboxSDK, which finds rows by
  the same obfuscated class names, injects a page script, and by default reports errors
  and usage to its vendor (ADR-027). Here every step has a fallback: rows by ARIA role,
  then a class learned from the page, then a shipped fallback; the sender by `email`, then
  `data-hovercard-id`; placement in the row's link, then two further fallbacks. A fallback
  that held is shown as "Working, on a fallback" on the options page.

  Website icons are the only part of the extension that makes a request on its own
  initiative, and only after both switches are on: the domain alone goes to
  `t0.gstatic.com`, or `www.google.com` if that cannot be reached, with no referrer, once
  per domain. The badge is always drawn first; at most four icon requests run at once,
  each with an eight second timeout, and five unreachable hosts in a row pause fetching
  for ten minutes, so a slow or blocking network changes nothing on screen.

  Verified in a live Gmail in Chrome 154 (43 of 43 rows, rows keep their height, a click
  on a chip opens its thread), and against a sanitised inbox in Chrome 154, Edge 154,
  Opera 152 and Chromium 151 with icons allowed, blocked, delayed and off.
- **The drift canary alerts Google Chat, and refreshes what it can.** A webhook in
  `~/.config/gmail-labels-as-tabs/alerts.env` (`install-canary.sh --alerts`) receives the
  same escalations as the desktop and GitHub, one thread per kind of break, with the
  recovery announced where the break was. A new verdict, DEGRADED (exit 5), reports a
  fallback doing the work, or a shipped fallback that has stopped matching. When a sender
  fallback rots while ARIA still works, the canary writes the value Gmail uses today, and
  `propose-selectors.mjs` opens a pull request with it, tested, never merged (ADR-028).
- **A product video, and the tooling to make and publish the next one.**
  `scripts/store-assets/record-video.mjs` records the extension in a real, signed-in Gmail
  from a throwaway copy of the Chrome profile, with inbox content blurred before the first
  frame; the result is on YouTube as https://youtu.be/PtjGAnSIG5o and on the website's
  homepage. `scripts/store-assets/youtube-upload.mjs` uploads through the YouTube Data API,
  and `scripts/cws-upload.mjs` puts the packaged zip into the Chrome Web Store as a draft,
  and submits it for review only when asked.

### Changed

- **The Help button opens the website's real contact page**, `/contact/`. The site now
  serves every page as real HTML at its own address; the old `#/contact` form still
  redirects there, so versions already installed keep working. The store listing's
  privacy, support and changelog links move to the same real addresses.
- **Sender icons survive Gmail redrawing a row without flicker.** When Gmail replaces a
  row's cell, the chip it discarded is put back rather than rebuilt, so its icon does not
  reload; a chip that no longer matches the settings is still rebuilt.

### Fixed

- **Integration health could lose a verdict.** `health.ts` kept one write-suppression
  cache for every component and wrote one shared object by reading it, changing one entry
  and writing it back. With a single component that was harmless; with two, alternating
  verdicts defeated the suppression and a verdict recorded at the same moment as another
  could erase it. Each component now owns its own key, written with a single `set`, and
  the old shared key is still read so an upgrade does not blank the row.

## [1.7.4] - 2026-09-24

> 1.7.3 was tagged and never submitted. This supersedes it, and carries
> everything since 1.6.2.

### Fixed

- **Opening a sublabel no longer lights its parent's tab as well.** Reported
  with a screenshot: selecting "Delete/OnlineOrderNotifications" left both that
  tab and the "Delete" tab highlighted, so the bar showed two current views.

  Gmail writes a nested label as one encoded path (`#label/Delete%2FOnline...`),
  which makes a parent's name a prefix of every child's, and the match was a
  substring test. It could not have been an exact test either: an open thread
  reads `#label/Work/FMfcgzQb...`, and the tab for Work should stay lit while
  the thread is being read.

  So the rule is now **the most specific tab wins**. A label tab still matches
  anything nested under it, and among the tabs that match, only the longest
  path stays active. A parent keeps the highlight only while the open sublabel
  has no tab of its own, which is the one case where "you are inside Delete" is
  the most specific thing the bar can say.

  Nesting is matched on the path separator, so a tab for "Delete" no longer
  reacts to "Deleted Items" either, and the label path is decoded once rather
  than compared against a guessed encoding.

  Verified in a real signed-in Gmail with a parent tab, a child tab and a
  same-prefix decoy: exactly one tab is active for the parent, for each child,
  and for the inbox.

## [1.7.3] - 2026-09-24

> 1.7.2 was built and tagged but held while 1.6.2 was in review. It is
> superseded by this release. Everything in 1.7.0 through 1.7.2 ships here.

### Fixed

- **A Gmail tab that was already open now gets the tab bar without being
  reloaded.** Chrome runs a content script in pages loaded *after* an install
  or an update, and in no page that was already open. So the first Gmail tab a
  new user had open sat there without a tab bar, and every background update
  left every open Gmail tab running an orphaned copy whose buttons could no
  longer reach storage. The fix is `chrome.scripting.executeScript`: the worker
  starts the content script in those tabs itself, and injects the stylesheets
  with it, so the bar arrives styled.

  Measured on 2026-09-24 against a real signed-in Gmail: a tab open before the
  extension existed had no bar, and 4 seconds after the install it had a
  populated one, with a sentinel on `window` still intact, which is the proof
  the page was never reloaded.

  **The reload is not gone, it is the fallback.** A tab that cannot be injected
  into is reloaded rather than left without a tab bar.

- **Installing no longer reloads your Gmail at all.** It used to, deliberately,
  because a reload was the only way to get the content script in there. A
  reload throws away an open compose window and your place in the page, at a
  moment Chrome chose rather than you.

### Added

- **`scripting` permission**, which is what makes the above possible. It injects
  one file, this extension's own content script, into `mail.google.com` and
  nowhere else. It adds no new permission warning on top of the Gmail host
  permission already granted, so Chrome does not disable the extension for
  existing users on update.

- **A handover protocol between two copies of the content script**
  ([src/modules/handover.ts](src/modules/handover.ts)). An update leaves the old
  copy running in the page, orphaned: its `chrome.*` calls throw but its
  observer still fires and its tab bar is still on screen, clickable and dead.
  The arriving copy announces itself with a DOM event, which an orphaned script
  can still hear when it can no longer receive a message, and the old copy
  disconnects its observer, drops its label-menu hook and clears its own DOM.
  See ADR-025.

### Measured, and worth writing down

- A fully loaded, perfectly usable Gmail tab reports `status: "loading"` to
  `chrome.tabs.query`, because Gmail holds a request open for live updates. A
  first version of this sweep skipped loading tabs to avoid a double injection
  and so skipped every Gmail tab there was. It was caught by the live proof, not
  by the unit tests, which had no opinion about what Chrome reports.
- `chrome.runtime.onInstalled` fires with `reason: "update"` both for a real
  update and when the Reload button at `chrome://extensions` reloads an unpacked
  copy, with `previousVersion` equal to the version being installed. One code
  path therefore fixes both the shipped update and the development loop.
- Upgrading from 1.7.2, whose copy predates the handover and cannot stand down,
  was measured end to end: one tab bar, populated, page not reloaded, and
  exactly one "Show as Tabs" item in Gmail's menu, not two.

## [1.7.2] - 2026-09-23

> 1.7.1 was tagged and never submitted. It is superseded by this release, which
> adds the one thing a user noticed the moment they used it: the item did not
> light up under the pointer.

### Fixed

- **The menu item now highlights under the pointer and under the keyboard,**
  exactly as Gmail's own items do. It did not before, and the reason is worth
  recording: Gmail does not highlight with a `:hover` rule. It adds a class
  from its own `jsaction` handler, which is precisely the wiring the clone
  strips, so the item inherited the look of a row at rest and nothing else.
  Measured against a live inbox on 2026-09-23: a hovered item goes from one
  class to two and its background from transparent to `rgb(238, 238, 238)`,
  while no stylesheet in the page carries a `:hover` selector that matches it.

  The class is **learned at runtime, not written down**, which keeps ADR-022's
  rule intact: hover one of Gmail's own items for the length of one event-loop
  turn, see which class appears, put that item back exactly as it was, and use
  what was learned on ours. If nothing can be learned, the item paints a
  translucent wash instead, dark on a light menu and light on a dark one, read
  from whatever the menu itself is painted. See ADR-024.

  The drift canary now watches this too, as a sixth check.

## [1.7.1] - 2026-09-23

> 1.7.0 was tagged and never submitted. Driving Chrome's real input pipeline
> found that the menu item did nothing at all for an actual mouse, because Gmail
> takes its menu apart on mouse **down** and the item was bound to `click`.
> Everything below describes what 1.7.1 actually does; the tag is left in place
> as the record of a version that was caught before it shipped.

### Added

- **"Show as Tabs" in Gmail's own label menu.** Click the three dots beside any
  label in Gmail's sidebar and the menu now ends with "Show as Tabs", or
  "Remove from Tabs" if that label already has one. It works on sublabels the
  same way, and adds that label only: a tab for "Banking/ADCB Bank" shows what
  Gmail shows for that label, nothing more.

  A sublabel's tab is named after its leaf ("ADCB Bank"), because the bar is
  horizontal and width is the scarce resource, unless another tab already reads
  that, in which case it uses the full path, which is never ambiguous. Either
  way it can be renamed afterwards.

  The item hardcodes **no Gmail class name**. It finds Gmail's menu by its ARIA
  role, clones an ordinary item from it and changes the text, so it inherits
  Gmail's styling and a Gmail rename is not an event. See ADR-022.

  Verified end to end in a real Gmail on 2026-09-23: the item appears styled
  like its neighbours, adds `Banking/ADCB Bank` as a tab named "ADCB Bank",
  closes the menu, and on reopening offers to remove it again.

- **A row on the options page saying whether it is working.** Under Gmail
  integration: "Working", or which check gave up. Nothing is transmitted; there
  is a button that copies a short diagnostic if you want to send one. It exists
  because Gmail runs experiments, so a layout present for us can be absent for
  some users, and nothing we run locally would ever show that. See ADR-023.

- **A daily drift canary** (`scripts/canary/`), for the developer rather than
  the user. It opens a real Gmail label menu in a throwaway profile and checks
  the structure the feature depends on, escalating on the second consecutive
  failure. See [scripts/canary/README.md](scripts/canary/README.md).

### Changed

- The item activates on mouse **down**, because that is when Gmail takes its own
  menu apart. Bound to `click` it did nothing at all for a real user while every
  test and every scripted browser check passed, since a dispatched click goes
  wherever it is aimed. Found by driving Chrome's real input pipeline.
- The extension now waits up to ten seconds for Gmail to open a menu before
  giving up, because Gmail was measured taking 2.3 and 4.1 seconds on a cold
  profile. The first draft waited 1.5 seconds, which would have meant no item
  at all on a slow machine, and would have looked exactly like the feature not
  existing.

### Removed

- **InboxSDK, all 1.03 MB of it.** It was bundled to do two things, detect the
  signed-in address and notice Gmail route changes, and it did neither in any
  shipped build. `InboxSDK.load()` waits on a page world that is injected only
  with the `scripting` permission this extension has never declared, so the
  promise never settled. It never rejected either, which is why the failure was
  invisible apart from one console error per Gmail load.

  Both jobs were already done by code we own: the address by
  `extractEmailFromDOM()` and the one-second poller, routes by the body
  `MutationObserver` and `popstate`.

  Gone with it: the `APP_ID` constant, `loadInboxSDK()`, the service worker's
  background import, the `pageWorld.js` copy step and its
  `web_accessible_resources` entry, and the dev dependency. The content script
  falls from **1,103,251 bytes to 72,159**, a 93.5% reduction, and
  `dist/pageWorld.js` (583,907 bytes) is no longer shipped at all. Nothing a
  user can see changes. See ADR-021.

  One test changed meaning rather than disappearing. `content.test.ts` asserted
  that the SDK supplied the address when the DOM had none, and passed only
  because the mock resolved where production never did. It now drives the
  poller instead, which is the path that actually recovers a late address.

## [1.6.2] - 2026-09-22

### Fixed

- **A black bar appeared over Gmail for a moment before the real theme
  arrived.** Reported from a dark desktop reading a light Gmail: a black slab
  appears, settles to white, and only then fills with tabs.

  The bar is drawn before the theme is known, twice over. Injection and
  theming are independent, so `attemptInjection()` inserts the bar as soon as
  it finds a place to put it, which can be a third of a second before the
  stored theme has been read and a class put on `<body>`. And in "System" mode
  the theme can be applied and still be a guess, because Gmail paints its own
  background late and there is nothing to sample until it does. Both windows
  were painted from the `prefers-color-scheme` defaults, which on a dark
  desktop are black.

  The fix is not a faster guess. The bar now carries a background only when
  the theme is actually known; until then it has none, so what shows through
  is the Gmail already on screen, and the real colour fades in over 250ms when
  it arrives. The tabs keep their own colours throughout, so nothing is
  invisible except the slab behind them.

  Measured frame by frame under the reported configuration, with the desktop
  set to dark and Gmail light: before, `rgb(32, 33, 36)` for 318ms with no
  tabs on screen; after, transparent throughout the same window and not one
  dark frame.

  The state cannot get stuck: the settle ladder commits the guess if Gmail's
  background is never readable, because a bar that stays invisible looks broken
  where a bar of the wrong colour merely looks wrong.

- **The options page did the same thing, in its own way.** A black page, then
  the elements, then the real theme. Two causes, both of them the page
  painting before it knew anything: `options.css` uses dark as its base theme,
  so the stylesheet's own default is a dark page; and the theme lives in
  `chrome.storage.local`, which cannot be read without yielding, so there is
  always a window between "HTML parsed" and "storage answered".

  Extension pages now carry a synchronous boot script as the first thing
  inside `<body>`, which stamps the theme this browser last painted before any
  content is parsed. The last painted theme is kept in `localStorage`, the
  only storage a page can read without yielding, shared across the options
  page, the toolbar menu and the welcome page. A first-ever load has nothing
  to read and opens light, which is not a guess about the user: it is the
  value `getGlobalTheme()` returns when nothing is stored.

  Measured on the options page: before, `rgb(26, 26, 46)` for 166ms with the
  cards already on screen; after, the correct theme on the first frame, and a
  user who has chosen Dark opens dark rather than flashing light on the way.

  The cache is only ever a first frame. `chrome.storage` still decides, a few
  milliseconds later, and corrects it if the theme was changed from inside
  Gmail, which lives on another origin and cannot write this cache.

- **A guessed theme was published to the extension's other pages as though it
  were Gmail's.** `detectedGmailTheme` is how the toolbar menu and the welcome
  page learn what Gmail looks like when they have no Gmail DOM of their own.
  It was being written with the desktop's preference whenever Gmail could not
  be read, which is precisely the case those pages needed to be told about.
  Only real readings are published now; an absent key already means "fall back
  to the OS".

### Store listing and assets

Nothing in this section ships inside the package; it is what goes to the Web
Store alongside it.

- **A sixth screenshot: the tour, open over a real inbox**, with the real tab
  bar in frame above the panel. Captured from the running product by sending
  the content script the same `SHOW_ONBOARDING` message the toolbar menu
  sends, so it cannot drift from what a slide actually looks like.
- **All six screenshots re-shot** against this build, so the options page they
  show carries the tour entry point added in 1.6.0.
- **The colour screenshot had never had a colour picker in it.** The palette
  opens beside its row, low in the tab list, and the fixed crop cut it off, so
  the one asset about colour showed the Theme and Add Tab cards instead. The
  capture now centres the row before clicking and throws if the palette is
  outside the frame. A generated asset nobody looks at twice can be wrong for
  as long as nothing checks it.
- **The listing is rewritten for how it is read now**: a questions block whose
  answers open with Yes or No and stand alone, because answer engines lift a
  sentence rather than a page, and a record of which search term sits where so
  a later edit does not quietly undo the placement. See STORE_LISTING.md.
- The listing claimed the website had no `/contact` route and pointed its
  Support URL at the homepage. The route exists, is deployed, and is what the
  extension's own help button already opens.
- `scripts/store-assets/build.mjs` documents how to shoot from a throwaway
  copy of a signed-in profile, headless, rather than taking over the browser
  somebody is using, and that Chrome 137 and later ignore `--load-extension`.

### The website

- **The marketing site now runs this extension's own tour**, vendored from
  this repository rather than re-created, so a visitor who plays it and then
  installs sees exactly what they were shown.
- Its FAQ matches the listing's questions word for word, and its `FAQPage`
  markup moved from the React component into the served HTML, where a crawler
  that does not execute JavaScript can actually read it.
- `SoftwareApplication` markup now names the shipping product and version,
  and `llms.txt` was added.

## [1.6.1] - 2026-09-22

### Fixed

- **The theme chooser followed your operating system instead of Gmail.** With a
  dark desktop and a light Gmail, picking "System" turned the onboarding tour
  dark over a light inbox. Gmail's theme is an account setting, so the desktop
  says nothing about the inbox the tab bar has to blend into, the extension has
  always resolved "System" from Gmail's own rendered theme, and the wizard added
  in 1.6.0 was the one place that asked the OS instead.
- **The same mistake in three more places**, found by auditing rather than
  reported: the welcome page handed "System" to a CSS media query; the toolbar
  menu followed the OS while everything else followed Gmail; and the tab bar was
  drawn one frame before its theme was applied, so a dark desktop flashed a dark
  bar over a light Gmail.
- A guard now fails any module that reads `prefers-color-scheme` without also
  consulting Gmail's theme, and each surface has a test for the configuration
  where the two disagree. Twenty theme assertions existed before this; every one
  set an explicit Light or Dark, so none of them could have caught it. See
  ADR-019.

## [1.6.0] - 2026-09-22

Onboarding, rebuilt. The old welcome page listed three things the extension
does; this one shows them.

### Added

- **A tour that demonstrates rather than describes.** Six slides, each pairing a
  sentence with a working miniature of the tab bar directly above it: labels
  rising out of the sidebar, a search being saved as a tab, unread counts
  filling in, a tab being dragged, the Apps Script a cleanup rule generates, and
  a theme chooser. An earlier draft animated the real Gmail page behind a dimmed
  scrim, which asked the reader to look in one place and watch in another, and
  then dimmed the half they were meant to watch. See ADR-018.
- **It runs over Gmail.** The tour opens as a modal on the Gmail page whenever
  there is one, which buys something the old page could not: picking a theme on
  the last slide retints the user's real tab bar, behind the panel, as they
  choose. The standalone page is now the fallback for a browser with no Gmail
  open, and it mounts the same wizard rather than a second copy of the copy.
- **Four ways in, not one.** The tour was previously reachable exactly once, on
  install, so anyone who dismissed it had no route back. It is now also in the
  toolbar menu, on the options page under Settings, and reachable by message.
- **A menu behind the toolbar icon.** Configure tabs, Show me around, All
  settings, Help & support. Outside Gmail, "Configure tabs" says it will open
  Gmail first rather than silently doing nothing, which is what clicking the
  icon did anywhere but Gmail before.
- **Contrast cover for the wizard's palette.** It carries its own tokens so it
  can render in two hosts, and nothing else reads them, so nothing else would
  have noticed them drifting. Both themes are now checked.

### Changed

- **Clicking the toolbar icon opens the menu instead of toggling the settings
  modal.** That costs the most common action one extra click, which is why
  "Configure tabs" is the first and largest entry. It buys a home for the tour
  and for help, and it makes the icon do something useful on a non-Gmail tab.
- **The welcome page is now a thin host.** Its three step-cards and its own
  theme radios are gone; everything explanatory lives in the shared wizard.

### Fixed

- **A theme chosen before the wizard finished reading storage was silently
  reverted.** The initial read resolves while the wizard is already
  interactive, and its result overwrote the user's choice a moment later, the
  value saved, the wrong card pressed. Found by a test, not by a person.
- **First-run onboarding no longer races the content script.** On install the
  worker cannot message an open Gmail tab, because that tab is running no
  content script until it reloads. It leaves a flag that the freshly injected
  script consumes, and the flag is cleared as it is read, so the tour opens in
  one tab rather than in all four of someone's Gmail tabs.

## [1.5.0] - 2026-09-21

Mostly a hardening release: correctness, safety, and the guards that stop each defect
coming back. One small addition, in the modal people actually use.

### Added

- **A way to reach the full settings page from the in-Gmail modal's header.** Configure
  Tabs only offers what fits in an overlay; automation rules, the privacy page, the user
  guide and logs live on the options page. The route there existed, as a "Manage all
  accounts" link in the footer, but it sat below the fold of a tall modal and read as an
  account control rather than a way out to everything the modal does not show. There is
  now an icon in the header, beside the close button, labelled and tooltipped for what it
  actually does ([src/modules/modals/settingsModal.ts](src/modules/modals/settingsModal.ts)).

### Fixed

- **"Manage all accounts" never worked.** From v1.2.1 until now, the link in the settings
  modal's footer did nothing at all: it called
  `window.open(chrome.runtime.getURL('options.html'))` from the content script, and Chrome
  refuses that with `ERR_BLOCKED_BY_CLIENT`, because the navigation's initiator is
  `mail.google.com` and `options.html` is not in `web_accessible_resources`. Every test
  mocked `window.open`, so the suite proved only that the right URL was computed. Both
  routes to the options page now ask the service worker, which has no such restriction and
  focuses an already-open options tab instead of piling up duplicates. `options.html` was
  deliberately **not** added to `web_accessible_resources`: that would fix the symptom by
  letting any script on the Gmail page reach the settings UI.
- **An extension update silently killed the settings modal in every open Gmail tab.**
  Chrome does not reload a page when it updates the extension running in it, so the content
  script keeps running, the modal still opens and every button still clicks, while each
  `chrome.*` call throws "Extension context invalidated." Nothing saved and nothing said.
  Gmail tabs stay open for days, so this happens in the wild, not only in development. The
  modal now detects an orphaned script and offers the only thing that helps: a short
  explanation, a reminder that tabs, rules and settings are untouched, and a Reload button
  ([src/modules/extensionContext.ts](src/modules/extensionContext.ts)).
  The check runs when the modal opens, which covers coming back to a tab left open
  overnight, and again on every action inside it, which covers the update landing while the
  modal is already on screen. Before that second guard, clicking Dark in an orphaned modal
  changed nothing and said nothing. A failure that is *not* a dead context is logged rather
  than dressed up as one: telling someone to reload when reloading will not help is worse
  than saying nothing.
- **Twenty-five more dropped promises, found by turning the compiler on the problem.**
  The four silent failures above are one bug wearing four coats: a promise rejected, no
  handler existed, and the only trace was a console line in a tab nobody had open.
  Enabling `@typescript-eslint/no-floating-promises` and `no-misused-promises` as
  type-aware errors over `src/` found twenty-five more, in the service worker, the
  options page, the welcome page, the content script, the tab bar and two modals. The
  ones a user could hit:
  - **Uninstall, in an orphaned tab, removed its own dialog and uninstalled nothing**:
    indistinguishable from an uninstall that worked. It now checks first, leaves the
    dialog up, and shows the same reload notice as the settings modal.
  - **Delete and reorder in the managed tab list reported nothing when the write
    failed.** The row stayed exactly where it was, which reads as a broken button. Both
    are `async` handlers assigned to a callback the renderer types as `() => void`, so
    nothing was ever going to await them. They now report: the reload notice in Gmail, a
    message on the options page.
  - **The service worker answered `ok: true` for an options page that never opened.** The
    handler's `try`/`catch` could not see the failure, because MV3 rejects rather than
    throws. It is asynchronous now and reports what actually happened.
  - **A failed theme write on the welcome page left the radio button showing a choice
    that had not been saved.**
  - `chrome.storage` cleanup in two places sat inside a `try`/`catch` whose comment
    claimed to handle a dead context, and never could, for the same reason.

  Fire-and-forget calls now say so at the call site through `catchChromeError` or
  `ignoreChromeError`. A guard asserts the lint rules stay enabled, type-aware, and set
  to `error` rather than `warn`: `npm run lint` tolerates warnings, so a downgrade would
  have retired the check without failing anything. See ADR-017.
- **The help control in the modal footer was a `<div>`**, so it was unreachable by keyboard
  and announced as nothing: its icon is an `<svg>` with no text and its only description
  was a `title` attribute. It is a `<button>` with an `aria-label` now, as is the new header
  icon, and both hide their glyph from the accessibility tree. A test asserts that every
  icon-only control in this modal is a focusable, labelled button, so the next one cannot
  ship as a div.

- **Automation rules could act on the wrong mail.** The generated Apps Script put the label
  into the Gmail search unquoted, so a label named `Old Stuff` produced a query Gmail reads
  as `label:Old AND Stuff` and matched threads that were never in the label. With a trash
  rule that deletes the wrong mail, unattended, and no unusual input was needed. The label is
  now quoted, each rule is capped at 200 threads per run, and every thread is checked for the
  exact label name before anything touches it ([src/modules/rules.ts](src/modules/rules.ts)).
- **A second script-injection path.** The account id was escaped for a JavaScript string and
  then dropped into the block comment in the generated script's header, which needs a
  different escaper. A close-comment sequence in that value ended the comment and turned what
  followed into live top-level code in a script the user runs under their own Google account.
  Found by the new property test, not by review.
- **Settings could be lost when two surfaces wrote at once.** Every write was a
  read-modify-write against one storage key with a shallow merge, so two writers touching
  unrelated tabs still clobbered each other. The worst case needed no timing skill: the
  options page rendered five tabs, a Gmail tab added a sixth, and a drag in the options page
  wrote the five-tab array straight over the top. See ADR-013.
- **An unrecognised mutation could erase an account.** Uncovered while testing the above.
  See ADR-013.
- **Stored XSS via an imported backup.** A tab id went unescaped into a `data-tab-id`
  attribute in the options page, and import validation checked that an id was a non-empty
  string but never what was in it. Fixed at the sink and at the boundary: unsafe ids are
  replaced with fresh UUIDs and the rules that referenced them are repointed, so a legacy
  export still restores ([src/utils/importExport.ts](src/utils/importExport.ts)).
- **A failed unread fetch looked like an empty label.** Failure was stored as the number 0 and
  served for the full 30s cache window, which blocked the retry that would have corrected it.
  Failures are now tracked separately, keep the last known count on screen, and back off from
  5s to a 5 minute ceiling ([src/modules/unread.ts](src/modules/unread.ts)).
- **Deleting a tab left its rule behind** in sync storage forever, unreachable because rules
  are keyed by a tab id that is never reused.
- **Two colours failed WCAG AA.** The rules table header (3.72 to 4.25:1 across all four
  surface and theme combinations) and the in-Gmail modal help icon (2.66:1 in dark mode,
  below even the non-text threshold). Both were hex values inside TypeScript template
  strings, where neither contrast guard could see them.
- **The theme could stay wrong on a slow connection.** The watcher observed class and style
  attributes, but Gmail's background usually arrives via a stylesheet, which changes no
  attribute. It now also watches for stylesheets and re-checks when a background tab is shown
  ([src/modules/theme.ts](src/modules/theme.ts)).
- Neither the service worker nor the content script returns `true` for messages it does not
  answer, which used to hold the sender's message channel open so a promise-form
  `sendMessage` never settled.

### Changed

- **All settings writes are serialized.** A change is now described as a `SettingsOp` and
  applied in the service worker, which is a single JavaScript context running one promise
  chain per account. When the worker cannot be reached, the write falls back to an optimistic
  `rev`-checked retry in the calling context. See ADR-013 and
  [DATA_MODEL.md](DATA_MODEL.md).
- **The options page follows changes made in Gmail.** It previously listened only for theme
  changes, so its state went stale the moment anything changed elsewhere and stayed stale.
  It now reloads on its own account's changes, skips its own writes, restores focus and caret
  afterwards, and defers a redraw while a drag is in progress.
- Unread feed fetches are capped at four at a time, so a tab bar with many labels on a slow
  link no longer competes with Gmail's own requests.
- Rule fields that accept free text coalesce their writes over 250ms and flush when the page
  is hidden.

### Disclosed

- **The uninstall URL.** Uninstalling opens a third-party feedback form, and until now that
  was disclosed nowhere: not in SECURITY.md, not on the privacy page, not in the store
  listing, and not in the Web Store data declaration. It is kept, because uninstall is the
  one moment the in-product form cannot reach, and it is now stated in all four places. The
  link carries no address, no settings and no identifier. A guard fails the build if the
  service worker names an outbound host that any of those documents omits. See ADR-014.

### Added (tests and guards)

- Property tests for the Apps Script generator: 1,000 generated inputs drawn from an alphabet
  of everything that has ever broken one of its four output languages, each evaluated and
  checked for parse failure, lossless round trip, a single quoted label term, and three
  canary globals ([test/rulesProperty.test.ts](test/rulesProperty.test.ts)).
- A guard that walks the TypeScript AST and fails on any unescaped interpolation into
  `innerHTML` ([test/htmlSinks.test.ts](test/htmlSinks.test.ts)).
- A guard that fails on any colour literal in `.ts` or `.html`, because both previous
  contrast guards only read `.css` ([test/contrast.test.ts](test/contrast.test.ts)).
- Guards against documentation drift and dead CSS: no live document may repeat the network
  claim the feedback relay retired, every repo path named in a document must resolve, every
  module must appear in CONTEXT_MAP, and no stylesheet may style a class the code never uses
  ([test/repoConsistency.test.ts](test/repoConsistency.test.ts)).
- Concurrency tests covering the reducer, the queue under ten interleaved writers, and every
  service-worker fallback path ([test/settingsOps.test.ts](test/settingsOps.test.ts)).
- CI now runs the suite a second time serially. Both intermittent failures this suite has had
  appeared only when timing shifted, so one green run was never evidence of a stable suite.
- A guard that fails the build if the service worker names an outbound host that is missing
  from SECURITY.md, the in-extension privacy page or STORE_LISTING.md. The uninstall URL went
  four versions undisclosed; a promise not to repeat that is worth less than a failing test
  ([test/repoConsistency.test.ts](test/repoConsistency.test.ts)).
- A guard that fails when anything bundled into the content script names a
  `chrome.runtime.getURL` resource that is not in `web_accessible_resources`. Chrome blocks
  those navigations silently, which is how the options-page link stayed broken for three
  releases ([test/repoConsistency.test.ts](test/repoConsistency.test.ts)).
- A guard that fails when live documents disagree about how many tests there are. Four of them
  stated four different totals within this release, each correct when written.
- Guards on the marketing-site links: nothing here may link to the retired Pages address,
  the extension's help button must name a route that exists, the listing must name the live
  site, and a `website/` folder may not reappear in this repository.

### Changed (documentation)

- Every live document was swept against the shipped code on 2026-09-21. Corrections worth
  naming, because each was a statement a reader would have acted on: ARCHITECTURE said the
  extension sets no uninstall URL; AUDIT said the uninstall URL was gone; AGENTS rule 1
  said there was exactly one permitted outbound call; PLAYBOOK said pushes and PRs run CI
  and the website deploys from here; three documents still described a `deploy_website.yml`
  and a `website/` folder that no longer exist; DOMAIN and PROJECT described InboxSDK as a
  fallback rather than as inert; and the worker README called its relay the only origin the
  extension contacts.
- AGENTS gains three hard constraints: ship only what the manifest declares, do not
  re-create a `website/` folder, and every workflow is manually dispatched.
- PLAYBOOK's release procedure gains a numbered step to update and **deploy** the published
  privacy policy in the other repository before uploading anything, and its guard-failure
  table now covers all eight failure modes.

### Changed (the marketing site moved out, and one link had to move with it)

- **The duplicate website is gone.** The site was split into
  [PalWorks/Gmail-Labels-As-Tabs](https://github.com/PalWorks/Gmail-Labels-As-Tabs) in
  March 2026, but the `website/` folder left behind here kept deploying a second copy to
  GitHub Pages. Two privacy policies existed and drifted: the store listing named one, the
  extension's own help button linked to the other, and the one that was correct for 1.5.0
  was on the copy nobody pointed at. The folder and its deploy workflow are deleted and
  Pages is disabled on this repository, so exactly one policy exists.
- **The in-Gmail Help button pointed at the site being retired**, and would have started
  404ing for every installed user. It now opens
  `https://palworks.github.io/Gmail-Labels-As-Tabs/#/contact`, which is a real route; the
  old link used `#/#contact`, which is not one and silently fell back to the homepage.
- **CI now fetches the published privacy policy** and fails if it does not name every
  outbound host the extension can reach, every permission the manifest asks for, or the
  analytics the site itself runs, or if the site bundle contains an API key. The policy
  lives in another repository and deploys by hand, so nothing else can keep it honest.
- Both repositories now build only on manual dispatch. A guard fails the build if a
  `push:` trigger reappears in any workflow here.

### Changed (website and store assets)

- The public privacy policy was rewritten. It had not been touched since before the feedback
  form shipped: it claimed nothing was ever transmitted, listed two of the four permissions,
  and mentioned neither the feedback relay nor the uninstall page. It now states the storage
  model, both outbound paths in full, every permission, the Apps Script boundary, and the
  fact that the marketing site itself uses analytics while the extension does not
  (now in [PalWorks/Gmail-Labels-As-Tabs](https://github.com/PalWorks/Gmail-Labels-As-Tabs)).
- The public changelog covered v1.0.0 only. It now runs through 1.5.0
  (same repository).
- Store screenshots regenerated against the shipping build, and the privacy caption no longer
  says nothing leaves the browser unless you press Send Feedback, which stopped being true
  the moment the uninstall URL came back.

### Removed (package)

- **Two promo tiles that were shipping inside the extension.** `Marquee Promo Tile.png` and
  `Small Promo Tile.png` sat in `src/icons/`, which `copy-assets` copied wholesale, so every
  user downloaded 398 KB of store graphics the manifest never names and no page loads. They
  are also the superseded AI mockups that `store-assets/README.md` records as replaced. The
  package drops from 898,996 to about 500,100 bytes, 44% smaller, with no change to behaviour. A
  new CI step fails the build if `dist/icons/` gains a file the manifest does not declare.

## [1.4.0] - 2026-09-21

### Added

- In-product feedback form on the Support & Feedback page. Pick a category, write a message, add
  an optional reply address, and send without leaving the extension. Diagnostics (extension
  version, browser build, and tab/rule/account counts) are opt-in via a ticked checkbox and
  never include label names, tab titles, addresses or mail content
  ([src/modules/feedback.ts](src/modules/feedback.ts)).
- Feedback relay Worker under [worker/](worker/): a small Cloudflare Worker that holds the
  Resend API key and sends one email per submission. It validates hard, rate limits to 5
  messages per IP per hour, carries a honeypot field, and stores nothing. Deployed to
  `gmail-tabs-feedback.sunmooncal.workers.dev`.

### Changed

- The Privacy page no longer claims "zero external network requests" in the absolute. It now
  states that there are no background requests at all, and describes the single user-initiated
  exception in plain terms (ADR-008 amended by ADR-012 in [DECISIONS.md](DECISIONS.md)).
- "Get in Touch" is now "Support & Feedback", and the section carries the form itself instead
  of a link out to the external support form; a
  `mailto:` fallback remains beneath it.

## [1.3.0] - 2026-07-09

### Added

- Custom tab colors. Assign an optional color to any tab from a fixed, theme-safe palette
  (red, orange, yellow, green, teal, blue, purple, pink). Colors render as a leading dot on
  the in-Gmail bar plus an active-state underline, and as a swatch on the options page and
  in-Gmail tab lists. Available from both the in-Gmail Edit Tab modal and the options page
  tab rows. Color is decorative only (never the sole indicator) and stored as a named token
  ([src/utils/colors.ts](src/utils/colors.ts)), so it stays accessible in light and dark.
- Automation rule starter templates. A gallery of one-click presets (Clean Promotions, Tidy
  Newsletters, Quiet Social, Archive Receipts, Clear Updates) on the Automation Rules page;
  applying one creates the matching label tab (if missing) and an enabled rule in a single
  atomic save. The whole feature is behind a single `RULE_TEMPLATES_ENABLED` flag
  ([src/modules/ruleTemplates.ts](src/modules/ruleTemplates.ts)).

### Changed

- Export/import now round-trips `Tab.color`; unknown color tokens are stripped on import
  and fall back to default rather than failing the import.
- Theme "System" now follows **Gmail's own theme**, not the OS setting. Gmail's theme is an
  account preference, so a dark desktop with a light Gmail used to render the tab bar dark
  against a light inbox. Detection reads Gmail's painted background, re-checks while the
  page settles, and tracks a Gmail theme switch without a reload
  ([src/modules/theme.ts](src/modules/theme.ts)). The OS media query is now only a last
  resort, used when Gmail's background cannot be read yet.
- The options page mirrors the theme Gmail last reported when the preference is "System",
  instead of consulting the OS, and applies it before account data loads so it no longer
  flashes the wrong mode.

### Fixed

- The options page sidebar showed a hardcoded version (`v1.2.1`) that never tracked
  releases; it now reads the version from the manifest.
- Tab colors are sanitized where they are read from storage, so an unknown token can no
  longer reach a render path. Previously such a token became a dead CSS class, was
  interpolated unescaped into the options-page markup, and left the color picker with
  nothing selected, which stranded keyboard focus on the trigger button.

## [1.2.1] - 2026-07-07

### Added

- Browser-wide theme propagation. Theme is now a single per-window preference in
  `chrome.storage.local` (`globalTheme`), so changing it in any account, the options page,
  or onboarding updates every open Gmail tab live.
- Export and import now include automation rules and the theme, not just tabs.
- Full keyboard and screen-reader support for the tab bar (roles, `tabindex`,
  `aria-label`, `aria-current`, `aria-expanded`, arrow-key navigation, Enter/Space
  activation, Escape to close menus and exit move mode).
- Shared tab-manager module ([src/modules/tabManager.ts](src/modules/tabManager.ts)) so
  the options page and the in-Gmail modal use one source of truth for add-tab parsing and
  list behavior.
- Agent-oriented documentation set: AGENTS, CONTEXT_MAP, DOMAIN, DATA_MODEL, DECISIONS,
  TESTING, SECURITY, PLAYBOOK, CONTRIBUTING, and this CHANGELOG.

### Changed

- Default theme is now `light` (previously `system`) for fresh installs. Existing users
  keep their migrated preference; `system` remains selectable.
- Replaced the Manage Tabs pencil icon with a standard settings gear icon.
- Automation rules are limited to tabs that map to a real Gmail label (hash-only tabs are
  skipped, since Apps Script operates on labels).
- Hardened the XHR interceptor against false-positive label/count matches (bounded integer
  counts, rejection of id/date-like keys, filtering against known rendered labels).
- Bounded, single-flight tab-bar injection retries and cached, coalesced unread fetches
  (about a 30 second TTL per label).
- Encapsulated shared runtime state behind typed accessors in
  [src/modules/state.ts](src/modules/state.ts).
- Raised Jest coverage thresholds and expanded the suite to 365 tests across 21 suites.
- Improved dark and light theme text contrast on the options page (muted, empty-state,
  version, and secondary hint text now meet WCAG AA).
- Added accessible names to modal close buttons and the unread-count toggle; marked
  decorative icons `aria-hidden`.

### Fixed

- Theme changes not propagating across multiple Gmail accounts in one window.
- Unread counts for hash-view tabs.
- Documentation corrected to match the modular architecture and dual storage areas.

## [1.2.0] - 2026

### Changed

- Version bump; Chrome Web Store listing URL corrected across the README and options page.
- CI hardening: added `export {}` to all test files to prevent TS2451 redeclaration errors.
- README rewritten with full architecture, modular structure, and expanded test coverage.
- Replaced the placeholder Get in Touch section with a support form link and a 5-star
  rating call to action.

## [1.1.0] - 2025

### Changed

- Modular architecture refactor, theme fixes, CI pipeline, and a production-ready README.
- Decomposed the modal monolith into `src/modules/modals/*`.

## [1.0.0] - 2025

### Added

- Initial release: configurable tab bar injected into Gmail, per-account tabs, unread
  counts, drag-and-drop reordering, automation rules with Google Apps Script generation,
  onboarding page, and data export.

[1.2.1]: https://github.com/PalWorks/Gmail-Labels-Queries-As-Tabs/releases
[1.2.0]: https://github.com/PalWorks/Gmail-Labels-Queries-As-Tabs/releases
[1.1.0]: https://github.com/PalWorks/Gmail-Labels-Queries-As-Tabs/releases
[1.0.0]: https://github.com/PalWorks/Gmail-Labels-Queries-As-Tabs/releases
