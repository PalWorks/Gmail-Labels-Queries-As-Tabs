# Chrome Web Store listing

Everything the Chrome Web Store Developer Dashboard asks for, in the order it asks for it,
written to be found and to be quoted. Copy each fenced block verbatim.

**Version this listing describes:** 1.12.2, live; description 1.4 pasted in the dashboard 2026-12-09. 1.12.3 and 1.12.4 change no listing text.
**Item ID:** `jemjnjlplglfoiipcjhoacneigdgfmde`
**Live listing:** https://chromewebstore.google.com/detail/gmail-labels-and-search-q/jemjnjlplglfoiipcjhoacneigdgfmde
**Last updated:** 2026-12-17T10:23:04+00:00 (1.12.4 live)

Three audiences read this listing, and the copy below is built for all three at once:

1. **People searching the store.** They see the title and the first 132 characters.
2. **Answer engines** (Google AI Overviews, Bing Copilot, Gemini) that lift a sentence to
   answer a question such as "does this extension read my email". They need short,
   self-contained, literally phrased answers.
3. **Generative engines** (ChatGPT, Perplexity, Claude) that recommend a tool by name when
   asked "best Chrome extension for Gmail labels". They need a consistent entity name,
   checkable numbers, and the same claims repeated on surfaces they can crawl.

Sections 1 to 5 are what you paste. Sections 6, 7 and 8 record why the words are the words,
so a future edit does not quietly undo the placement.

---

## 0. Field limits, at a glance

**Table T1: Fields, limits and what this document supplies**

| Dashboard field | Limit | Source of truth | This doc |
|---|---|---|---|
| Title / item name | 75 characters, ~45 shown before truncation | `manifest.json` `name`, not editable in the dashboard | 1.1 |
| Summary (short description) | 132 characters | Dashboard | 1.3 |
| Description (detailed) | 16,000 characters | Dashboard | 1.4 |
| Category | one primary | Dashboard | 1.5 |
| Language | one | Dashboard | 1.6 |
| Screenshots | 1280x800 or 640x400, 1 required, 5 allowed | Dashboard | 4 |
| Small promo tile | 440x280 | Dashboard | 4 |
| Marquee promo tile | 1400x560, featured placement only | Dashboard | 4 |
| YouTube video | one YouTube URL, no file upload | Dashboard, Store listing tab | `https://www.youtube.com/watch?v=D7nxxl-SSFU` (the dashboard takes only this form) ([store-assets/video/](store-assets/video/README.md)) |
| Single purpose | free text | Privacy tab | 2.1 |
| Permission justifications | one per permission, keep each under 1,000 characters | Privacy tab | 2.2 |
| Data usage disclosure | checkboxes plus three certifications | Privacy tab | 2.4 |
| Privacy policy URL | required once data is declared | Privacy tab | 2.5 |

The character counts under each block below are what the text actually uses, counted, not
estimated. The dashboard is the authority on the limits themselves; where a number above
is a limit Google can change without notice, re-check it at upload rather than trusting
this table. [Unverified] The 75 character title limit and the 1,000 character justification
guidance are from Google's published developer documentation as of writing, not from a
dashboard reading taken today.

---

## 1. Store listing tab

### 1.1 Title (item name)

```
Gmail Labels and Search Queries as Tabs
```

39 characters, so nothing truncates. It matches `manifest.json`, which is what the store
displays: **the title is not editable in the dashboard.** Changing it means shipping a new
package and passing review again.

Keep it. It already carries the three terms people type ("gmail", "labels", "tabs") and
the differentiator nobody else has in their title ("search queries"). Renaming a published
item also breaks inbound links that use the old slug and costs whatever ranking history
the name has accumulated.

Alternatives, if the name is ever revisited (each within 45 characters):

**Table L1: Title (item name)**

| Candidate | Characters | Trade-off |
|---|---|---|
| `Gmail Labels and Search Queries as Tabs` | 39 | Current. Best keyword coverage, no verb |
| `Gmail Tabs: Labels and Saved Searches` | 37 | Leads with the head term, loses "queries" |
| `Tab Bar for Gmail: Labels and Searches` | 38 | Clearest about the form, weakest on search volume |

### 1.2 Subtitle

**There is no subtitle field in the Chrome Web Store.** The summary in 1.3 is what renders
directly under the title in search results and at the top of the detail page, so it does
the subtitle's job and must read as one.

Where a real subtitle is needed, on the website hero and the promo tiles, use:

```
Your labels and saved searches, as tabs above the inbox
```

55 characters. Consistent wording across the store, the site and the tiles is a GEO signal
in itself: it lets a model match the three surfaces to one product.

### 1.3 Summary (short description, 132 characters max)

```
Turn Gmail labels and saved searches into a tab bar above your inbox. Unread counts, colors, cleanup rules. No tracking.
```

120 characters. Structure is deliberate: the head phrase first ("Gmail labels", "tab
bar"), the three features that differentiate next, and the objection-killer last, because
"does it read my mail" is what loses installs in this category.

Alternates, both within the limit, if you want to test:

```
Your Gmail labels and saved searches as one-click tabs above the inbox, with live unread counts, colors and cleanup rules.
```

122 characters. Reads better, drops "No tracking".

```
Gmail labels and searches as tabs above your inbox: one click per view, live unread counts, tab colors, no tracking at all.
```

123 characters. Keeps both, slightly less natural.

### 1.4 Description (detailed, 16,000 characters max)

About 7,800 characters (7,796 counted, each emoji as one; 1.12.1 text, 2026-12-08); the dashboard may count some emoji as
two, which still leaves about half the 16,000 allowed. Plain text: the store renders no
markdown, so the structure is made of characters. Each section opens with a heavy rule
(`━`) above and below an emoji heading, each feature starts with its own emoji, and each
question starts with 🔹.

The emoji stay out of the sentences on purpose. Answer engines lift a sentence, and the
answers under QUESTIONS PEOPLE ASK must still read as clean text when quoted without the
line above them (section 7).

```
Gmail Labels and Search Queries as Tabs puts your Gmail labels and saved searches in a tab bar across the top of Gmail, so every view you use all day is one click away instead of a scan down the sidebar.

Add any label as a tab. Add any Gmail search as a tab too, so "invoices from last quarter" or "is:unread from:boss" becomes a permanent button rather than a query you retype. Gmail's own views work as well, such as #starred and #sent.

✅ Free and open source   ✅ Never reads your mail   ✅ No analytics   ✅ No account needed

▶️ Watch the 95 second demo: https://youtu.be/D7nxxl-SSFU

━━━━━━━━━━━━━━━━━━━━
✨ WHAT YOU GET
━━━━━━━━━━━━━━━━━━━━

📑 Tabs for labels, saved searches and Gmail views, in a bar above your inbox
🚀 Starter tabs: a useful bar in one click, from your busiest labels and ready-made packs (Focus, Work, Life admin, Catch up)
⌨️ Alt+Shift+1 to 9 (Option+Shift on a Mac) open your first nine tabs
➕ Add a label straight from Gmail: its own three-dot menu now offers "Show as Tabs"
🏷️ Sender icons: a small chip in each inbox row showing which organisation the mail is from
🔢 Live unread counts on every tab, the same numbers Gmail shows in its sidebar
🎨 Twelve tab colors, as an outline round the tab, so the views that matter stand out
↕️ Drag to reorder, across as many rows as you need
📥 Drag emails onto a tab: a label tab moves them there and off your other tabs, Inbox brings them back, Starred stars them
🔁 Click the tab you're on to bring in new mail
🤖 Ask an AI assistant for a tab set and paste it into Settings; it only ever adds
🔄 Your tabs sync to every Chrome you sign into
👤 Multi-account: each Gmail account keeps its own tabs, colors, order and rules
🌓 Auto, Light and Dark themes, where Auto follows Gmail's own theme and not your desktop
🗑️ Cleanup rules with one-click starter templates: clear Promotions after 30 days, archive newsletters after 14, mark Social read after 7
💾 Export and import your whole configuration as a JSON file
🎓 A one-minute guided tour, reopenable any time from the toolbar menu
💬 Clear messages: every action says what happened, in green, grey or red, never a pop-up
♿ Full keyboard navigation and screen reader labels throughout

━━━━━━━━━━━━━━━━━━━━
⚙️ HOW IT WORKS
━━━━━━━━━━━━━━━━━━━━

The extension runs only on mail.google.com. It reads your label list and your unread counts from the Gmail page you already have open, draws the tab bar under Gmail's toolbar, and saves your setup in Chrome's own storage. There is no account to create, no sign-in, and no server holding your settings.

━━━━━━━━━━━━━━━━━━━━
🧹 CLEANUP THAT RUNS IN YOUR OWN ACCOUNT
━━━━━━━━━━━━━━━━━━━━

Cleanup rules never run on our side. The extension writes a Google Apps Script that you paste into a new Apps Script project in your own Google account; press Run once and it schedules itself to run every night. You can read every line before you run it, and one function in the same editor stops it. Mail is moved to Trash, where Gmail keeps it for 30 days. Nothing is deleted permanently.

━━━━━━━━━━━━━━━━━━━━
🔒 PRIVACY
━━━━━━━━━━━━━━━━━━━━

No analytics. No tracking. Your tabs and settings stay in Chrome's own storage.

Only two things leave your browser. Feedback you choose to send. And, for sender icons, each sender's domain (such as example.com) to Google's icon service at t0.gstatic.com or www.google.com. Never an address, a name or anything in a message. Turn website icons off in Settings.

Uninstalling opens a one-question page on our website. Answering is optional.

🛡️ Three permissions, one use each. Storage saves your tabs. Downloads writes the backup file when you press Export. Scripting starts the extension in a Gmail tab you already had open, so installing or updating it does not make you reload Gmail by hand. All three work only on mail.google.com.

━━━━━━━━━━━━━━━━━━━━
❓ QUESTIONS PEOPLE ASK
━━━━━━━━━━━━━━━━━━━━

🔹 Does it read my email?
No. It reads your label names and unread counts from the Gmail page in your browser. Message content is never read, stored or sent anywhere.

🔹 Does it work with multiple Gmail accounts?
Yes. Each account, identified by its address, keeps its own tabs, colors, order and rules, and switching accounts switches the bar.

🔹 Do my tabs follow me to another computer?
Yes. They sync through Chrome's own sync, the same mechanism as your bookmarks, so signing into Chrome elsewhere brings them with you.

🔹 Can I add custom tabs to Gmail?
Yes, with this extension. Gmail on its own offers only a fixed set of five category tabs (Primary, Promotions, Social, Updates and Forums). The extension adds a bar above the inbox where any label or any search can be a tab, alongside the categories rather than instead of them.

🔹 Can I pin a search, not just a label?
Yes. Any Gmail search works, for example is:unread from:boss or has:attachment older_than:30d, and becomes a tab you click like any other.

🔹 How do I pin a Gmail search as a tab?
Run the search in Gmail as usual, for example from:accounts@ has:attachment newer_than:30d, then press the + button at the end of the tab bar. The search becomes a tab with its unread count, and clicking it runs the search again live. To rename it or give it a colour, open the tab's menu and choose Edit tab.

🔹 Can I add a label without opening settings?
Yes. Click the three dots beside any label in Gmail's sidebar and the menu ends with "Show as Tabs", or "Remove from Tabs" if it is already there. Sublabels work the same way.

🔹 Does it work with Gmail dark mode?
Yes. Auto, Light and Dark are all supported, and Auto (the default) follows Gmail's own theme, so a light Gmail on a dark desktop still gets a light tab bar.

🔹 Does it slow Gmail down?
No. It draws one small bar on a page you have already loaded. The only thing it fetches is small website icons for sender icons.

🔹 Can it show who an email is from at a glance?
Yes. Each inbox row gets a small chip naming the sender's organisation, such as mashreq.com, with its icon. Mail from gmail.com and similar shows the sender's initial. Turn it off in Settings.

🔹 Is it free?
Yes. Free, no account, no upsell, and open source under the GNU AGPL 3.0.

🔹 Does it work with Google Workspace accounts?
Yes. Workspace Gmail runs on mail.google.com like personal Gmail, so the extension works the same way, unless your organisation's administrator blocks Chrome extensions. Each Workspace and personal account keeps its own tabs.

🔹 Does it work in Edge, Brave or Firefox?
It is built on Manifest V3 and published for Chrome. It is tested in Chrome, Microsoft Edge, Opera and Chromium, and other Chromium browsers that install from the Chrome Web Store, such as Brave, can run it. Firefox and Safari cannot.

🔹 What happens to my tabs if I uninstall it?
Chrome removes the extension's storage with it, so your tabs, colours and rules go too. Export them to a JSON file from Settings first if you might come back, and import the file after reinstalling.

🔹 How do I get my tabs back if something goes wrong?
Export your configuration to a JSON file from Settings at any time, and import it back into a fresh profile or a new machine.

━━━━━━━━━━━━━━━━━━━━
👥 WHO IT IS FOR
━━━━━━━━━━━━━━━━━━━━

Anyone whose Gmail has more than a handful of labels: support and shared inboxes, freelancers juggling clients, anyone running several Gmail accounts in one browser, and people who live in saved searches.

━━━━━━━━━━━━━━━━━━━━
💻 OPEN SOURCE
━━━━━━━━━━━━━━━━━━━━

The full source is public and auditable, with more than a thousand automated tests covering storage, rendering, accessibility and the cleanup script generator.

🌐 Website: https://palworks.github.io/Gmail-Labels-As-Tabs/
🔒 Privacy policy: https://palworks.github.io/Gmail-Labels-As-Tabs/privacy/
✉️ Support: support@palworks.ai
```

**What the browser line rests on.** On 2026-09-29 the 1.8.0 build was loaded unpacked into
Chrome 154, Microsoft Edge 154, Opera 152 and Chromium 151 and driven against a sanitised
copy of a real Gmail inbox, served at the Gmail address: the tab bar and sender icons drew
in all four, with website icons allowed, blocked, delayed and off. Against a live, signed-in
Gmail only Chrome was run, because no other browser on the test machine was signed in.
Brave was not installed and is named only as a Chromium browser that installs from the
store; if you are not willing to support it when someone writes in, cut the name.

### 1.5 Category

**Primary:** Workflow & Planning

Note the store groups categories: Workflow & Planning sits under the Productivity group,
so "Productivity" is not a second category to select. There is one category field.

### 1.6 Language

English (United States)

---

## 2. Privacy tab

### 2.1 Single purpose

```
This extension adds a tab bar to Gmail that lets the user open their own Gmail labels and
saved searches in one click, configure optional cleanup rules for those labels, and, if
they choose, see at a glance in the inbox list which organisation each email is from.
```

### 2.2 Permission justifications

Each block answers the reviewer's actual question, which is not "what does this permission
do" but "what does this extension do with it".

**`storage`**

```
Stores the user's tab configuration: which labels and searches are tabs, their order,
their colors, their cleanup rules, their display preferences (including whether sender
icons are on), and the theme preference. Stored per Gmail account in chrome.storage.sync
so the same tabs appear on every Chrome the user signs into. No browsing data, message
content or contacts are stored.
```

**`downloads`**

```
Used only by the "Export settings" button in Settings, which saves the user's own tab and
rule configuration as a JSON file so they can back it up or move it to another profile.
The extension never downloads anything the user did not click to export.
```

**`management`: removed in 1.10.0.** The "Uninstall extension" button calls
`chrome.management.uninstallSelf()`, which Chrome documents as needing no permission, so the
install prompt no longer says the extension can manage apps and extensions.

**`scripting`**

```
Used only to start this extension's own content script in a Gmail tab that was already
open. Chrome injects content scripts into pages loaded after an install or an update, but
not into pages already open, so without this the user has to reload Gmail by hand before
the tab bar appears. The alternative, reloading their Gmail tab for them, throws away an
open compose window and their place in the page at a moment they did not choose. It
injects one file, this extension's own content script, into mail.google.com only, and
never any code from anywhere else.
```

**Host permission `https://mail.google.com/*`**

```
The extension's entire function is inside Gmail, so it must run on Gmail's own pages to
inject the tab bar, read the user's label list, copy unread counts from Gmail's own sidebar
(with Gmail's Atom feed and its own network responses for views the sidebar does not show),
and mark each inbox row with its sender's organisation (sender icons, on by default, can be
turned off). It requests no other host permission. Website icons for sender icons are
ordinary image loads from Google's icon service and need no permission.
```

**Remote code**

```
No. All code is bundled in the extension package. Nothing is fetched or evaluated at
runtime.
```

### 2.3 Outbound hosts, for the reviewer

Four hosts appear in the source. Naming them here, unprompted, is cheaper than answering a
rejection.

**Table T8: Outbound hosts**

| Host | When it is reached | What it carries |
|---|---|---|
| `gmail-tabs-feedback.sunmooncal.workers.dev` | Only when the user presses Send feedback | The message, an optional reply address, and optional version and counts |
| `palworks.github.io` | Only after uninstall, opened by Chrome, not by the extension | The extension version in the query; the Gmail address after `#` (never sent to the server), to fill in the optional reply field (ADR-039) |
| `t0.gstatic.com` | While sender icons and "Use website icons" are on: both on by default from 1.12.0 (ADR-045), each can be turned off | The domain of a sender shown in the inbox, such as `example.com`, as an image request with no referrer |
| `www.google.com` (`/s2/favicons`) | As above, only when `t0.gstatic.com` could not be reached | The same domain, the same way |

`https://mail.google.com/*` is the host permission, not an outbound call of our own.

### 2.4 Data usage disclosures

Tick exactly these, and no others.

**Table T5: What to declare**

| Data type | Collected? | What to say |
|---|---|---|
| Personally identifiable information | **Yes** | Only if the user sends the feedback form or the uninstall page with an email address in it, so we can reply. Both fields start with the user's Gmail address and can be cleared (ADR-039) |
| Health information | No | |
| Financial and payment information | No | |
| Authentication information | No | |
| Personal communications | **Yes** | Message content is never read, stored or transmitted. With sender icons and website icons on (the default from 1.12.0), the domain part of each visible sender's address is sent to Google's icon service to fetch that organisation's icon. Declared here because a sender's domain comes from the email's header |
| Location | No | |
| Web history | No | |
| User activity | No | No analytics, no clickstream, no telemetry |
| Website content | No | The extension reads Gmail's DOM to find labels and counts, but nothing leaves the browser |

Certifications to tick:

- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

**Important:** these answers changed in 1.4.0, when the feedback form shipped. Earlier
versions transmitted nothing at all. They are unchanged in 1.5.0, 1.6.0, 1.6.1 and 1.6.2,
none of which add a permission or a new outbound path. The in-product feedback form is the reason
"Personally identifiable information" is Yes. If the form is ever removed, the answer goes
back to No.

**1.8.0 changes one answer**, and only for users who opt in twice: "Personal communications"
becomes Yes because of website icons for sender icons (ADR-027). The feature is off by
default, the icons are a second switch, and what leaves is the sender's domain, for one
purpose the user can see on screen. That use is within the single purpose above and within
the Limited Use certifications. If you would rather keep the answer No, remove the website
icons switch before submitting; the lettered badges make no request.

**1.12.0 keeps that answer Yes and changes its condition**: sender icons and website icons
are on by default (ADR-045). Same data (the sender's domain), same purpose, still one click
to turn off in Settings or from the chip on the tab bar.

The uninstall URL (our own `palworks.github.io/Gmail-Labels-As-Tabs/uninstalled/`, ADR-014 and ADR-031; `tally.so` until 1.8.1) does not change any answer above. Chrome navigates
to it after removal. From 1.10.0 the link carries the Gmail address after `#` to fill in the
page's optional reply field (ADR-039); it is sent only if the user presses Send, which is the
"Personally identifiable information" answer above. It is listed because a reviewer will see
`chrome.runtime.setUninstallURL` in the service worker and is entitled to an explanation
without having to ask.

### 2.5 Privacy policy URL

```
https://palworks.github.io/Gmail-Labels-As-Tabs/privacy/
```

This page states the storage model, both outbound paths in full, all three permissions (four until 1.10.0, which dropped `management`), the
Apps Script boundary, and separately that the marketing site itself runs Google Analytics
and Microsoft Clarity while the extension runs neither.

#### Why this URL and not the other one

Two GitHub Pages sites answered for this product until 2026-09-21. The website was split
out into `PalWorks/Gmail-Labels-As-Tabs` on 2026-03-03, but the `website/` folder left
behind kept deploying a second copy at `palworks.github.io/Gmail-Labels-Queries-As-Tabs`.
Two privacy policies existed and drifted: the listing named one, the extension's help
button linked to the other, and the policy that was correct was on the copy nobody pointed
at.

The duplicate is gone. `website/` and its deploy workflow were deleted from this repository
and Pages was disabled on it, so exactly one privacy policy exists. Guards in
`test/repoConsistency.test.ts` fail the build if anything here names the retired site, if
the help link stops matching a real route, or if a `website/` folder reappears.

---

## 3. Contact and links

**Table L2: Contact and links**

| Field | Value |
|---|---|
| Homepage URL | `https://palworks.github.io/Gmail-Labels-As-Tabs/` |
| Support URL | `https://palworks.github.io/Gmail-Labels-As-Tabs/contact/` |
| Support email | `support@palworks.ai` |

The site is prerendered, one real page per address: `/`, `/gmail-custom-tabs/`,
`/gmail-search-operators/`, `/about/`, `/changelog/`, `/privacy/`, `/terms/` and
`/contact/`. The contact page is a form that reaches `support@palworks.ai` through the
website's own relay, which is why the extension's Help button points there. The old hash
addresses (`#/privacy`, `#/contact`) still redirect. Checked on the deployed site on
2026-09-30.

---

## 4. Graphic assets

_Updated 2026-12-07T16:30:19+00:00._

All generated from the real extension by `scripts/store-assets/build.mjs`. For 1.12.0 every
capture in `store-assets/raw/` was taken again from the 1.12.0 build (2026-12-07): the bar with
sender icons on by default, the numbered options pages and the shorter privacy text, and
screenshot 2's subhead no longer says the chip is off until turned on. The video stays the one
recorded from 1.11.0; the tour, starter tabs and the new drops wait for the next recording. Files are in
[store-assets/](store-assets/). The store takes at most five screenshots.

**Table T6: Asset inventory**

| Asset | Size | File | Required? |
|---|---|---|---|
| Small promo tile | 440x280 | `store-assets/promo-small-440x280.png` | Yes |
| Marquee promo tile | 1400x560 | `store-assets/promo-marquee-1400x560.png` | Featured placement only |
| Screenshot 1 | 1280x800 | `store-assets/screenshot-1-tabs-in-gmail.png` | At least one required |
| Screenshot 2 | 1280x800 | `store-assets/screenshot-2-sender-icons.png` | |
| Screenshot 3 | 1280x800 | `store-assets/screenshot-3-label-menu.png` | |
| Screenshot 4 | 1280x800 | `store-assets/screenshot-4-cleanup-rules.png` | |
| Screenshot 5 | 1280x800 | `store-assets/screenshot-5-privacy.png` | |
| YouTube video | 1:35, 1080p | `https://youtu.be/D7nxxl-SSFU` (re-recorded 2026-12-04 from 1.11.0), from `store-assets/video/` | No, but it is the only moving asset |

**The store has no caption field for screenshots.** Whatever the image has to say must be
in the image, which is why the generator draws a headline and a subhead onto every one.
Those strings, in upload order, are:

**Table T7: Screenshot captions**

| # | Headline | Subhead |
|---|---|---|
| 1 | Your Gmail labels and searches, as tabs. | Every view you use all day, one click away, with live unread counts. |
| 2 | See who every email is from. | A chip names the sender's organisation, on from the start. Turn it off in Settings. |
| 3 | Add any label from Gmail's own menu. | Its three-dot menu now ends with Show as Tabs. Sublabels work too. |
| 4 | Cleanup that runs in your own account. | Starter templates write a Google Apps Script you can read, schedule and stop. |
| 5 | No analytics. No account. No tracking. | Message content is never read, stored or sent. The whole policy is inside the extension. |

**Shot on 2026-11-22 against the 1.8.1 build**, the version the store serves. They replace
the six stills of 2026-09-22 (colours, cleanup, dark mode, privacy, tour), none of which
showed the two features 1.7 and 1.8 lead with: "Show as Tabs" in Gmail's label menu and
sender icons. The inbox rows and sidebar label names are invented, swapped into the real
Gmail page for the shot only; the generator refuses a shot if any row or visible label
still holds anything else, and if anything but the sidebar and our menu covers the label
column (store-assets/README.md).

**Uploaded with the 1.9.0 submission, not on their own.** Changing listing images on a
published item sends the listing back to review, so they waited for a version submission.
1.9.0 changes nothing they show except the inbox count, which now matches Gmail's.

---

## 5. Release notes for 1.12.4 (live since 2026-12-17)

Written 2026-12-17T05:27:43+00:00. 1.12.3 is live; its notes follow below.

```
Fixed: a click right after dropping an email on a tab no longer makes the drop fail with "Gmail didn't respond". The drop is tried once more and lands; if a second click interrupts it too, it says so and asks you to drop again.

Fixed: dropping several emails one after another always moves the email you dropped, and never one that is ticked or being dragged.

Changed: when a drop does fail, its red note has a Copy diagnostics button, so a report can say which step went wrong.
```

No new permission and no new host.

### Release notes for 1.12.3 (live 2026-12-11 to 2026-12-17)

Written 2026-12-10T04:07:50+00:00, layouts added 2026-12-10T18:47:21+00:00, saved notes added 2026-12-11T05:58:37+00:00. 1.12.2 is live; its notes follow below.

```
New: choose what the tab bar does when your tabs don't fit (Settings, "When tabs don't fit"): wrap the tabs, with + and settings kept on the first row, or scroll them on one line with arrows that never grows. On one line the open tab stays in view, a dot on an arrow flags unread mail out of view, and holding a dragged email over an arrow scrolls to any tab.

New: Settings shows a short green note when a change is saved, and says in red when one could not be.

Fixed: after an update, Settings no longer shows an old "Unavailable" message recorded by an earlier version. Each part shows "Not used yet" until it runs again.
```

No new permission and no new host.

### Release notes for 1.12.2 (live since 2026-12-10)

Written 2026-12-09T04:16:32+00:00. 1.12.1 is live; its notes follow below.

```
Fixed: unread counts for labels that Gmail's left-hand menu does not show (under a collapsed parent or under "More") now update right after you read, unread or move mail, without reloading Gmail.

Fixed: a count can no longer show on the wrong tab when two labels have look-alike names, and two Gmail windows saving a change at the same moment no longer undo each other.
```

No new permission and no new host.

### Release notes for 1.12.1 (live since 2026-12-09)

Written 2026-12-08T18:10:24+00:00.

```
New: dropping an email on a tab now removes it from your other tabs, so it shows in one place. Settings can keep it on your other tabs, or only add the label. The first drop says so.

New: tab colors show as an outline around the tab, so a colored tab takes no extra room. The dot is one setting away.

New: ask an AI assistant (Claude, ChatGPT, Gemini) for a tab set and paste it into Settings. You see the tabs first, and it only ever adds.

New: click the tab you are on to bring in new mail, as Gmail's own sidebar does.

Fixed: a tab's color can be removed again; sender icon settings grey out while sender icons are off; the Focus starter set's Starred tab takes drops.
```

No new permission and no new host, so the privacy tab and data usage answers stay as they are.

### Release notes for 1.12.0 (live since 2026-12-08)

Written 2026-12-07T16:30:19+00:00.

```
New: Alt+Shift+1 to 9 (Option+Shift on a Mac) open your first nine tabs. Turn them off in Settings.

New: starter tabs. A useful bar in one click, from your busiest labels, a ready-made pack (Focus, Work, Life admin, Catch up) and tidy-up tabs.

New: drop an email on the Inbox tab to bring it back, or on Starred to star it. Dropping on a label tab now moves the email there; choose "only add the label" in Settings if you prefer. Tabs that can't take a drop, such as searches, say so.

New: sender icons are on for everyone, showing who each email is from. A small note on the bar lets you keep them or turn them off in one click.

Improved: every action now says what happened, in green, grey or red, instead of browser pop-ups or silence.

Improved: Settings reads in numbered order and sits in two columns on wide screens; Configure tabs is shorter, with one theme button; Auto, which follows Gmail's own theme, is the default. Every page is tested on screens from phones to 4K.
```

**Sender icons and website icons are on by default** (ADR-045), so the "Personal
communications" tick in section 2.4 stays, now for every user rather than only those who
opted in. No new permission and no new host.

### Release notes for 1.11.0 (live since 2026-12-05)

```
Improved: dropping an email on a tab now just works. A green note confirms "Added to" the
label and fades away, and Gmail's Label menu no longer appears or stays open.

Changed: cleanup rules are quicker to start. After you copy the script, paste it into a new
Apps Script project and press Run: it schedules itself to run once a day. No more setting up
a trigger by hand, and the guide walks you through Google's access screen.

Changed: feedback you send from Settings now reaches us faster, and we keep it for a year so
we can plan fixes from it. Your network address is never kept.

New: after you have used drag-to-tab or added a few tabs, the bar asks once whether you would
like to rate the extension. You can say Not now or Don't ask again.

New: a fresh icon, and many small fixes from a full review before this release.
```

**No new permission, no new host the extension calls, and no new data usage tick.** The feedback
relay's address is unchanged; what it does with a message is in section 2.4's existing
"Personally identifiable information" answer, now kept for a year.

### Release notes for 1.10.0 (live since 2026-12-04)

Pasted for the 1.10.0 submission (2026-12-03); 1.10.0 went live 2026-12-04. 1.9.0's notes follow below.

```
New: drag emails onto a tab to label them. Drop conversations on any label tab and they get
that label, just like dropping them on the label in Gmail's sidebar, with Gmail's own Undo.

Fixed: the tab bar stays at the top of your inbox. In some Gmail layouts it could end up
below your emails, or out of sight, until the page was reloaded.

Fixed: a tab saved from Gmail's advanced search now opens your search directly, instead of
opening the search form again. A "within 1 month" date range now always means the last
month, so the results no longer shift between visits.

Changed: the tab bar now takes the colour Gmail uses behind it, so in dark mode it matches
Gmail's own dark theme instead of showing a slightly different grey, and over a photo theme
it lets Gmail's own card show through.

Changed: one fewer permission. The extension no longer asks to manage your apps and
extensions; the uninstall button in Settings works without it.

Changed: the reply email field in Settings feedback, and on the page that asks why you
removed the extension, is now filled in with your Gmail address. It is still optional:
clear it if you would rather not hear back.

Fixed: "Show as Tabs" now appears in a label's menu even while Gmail's Quick settings panel
is open.

Fixed: many smaller things found in a full review before this release, including a font the
settings page loaded from Google (it now uses your system font), tabs for labels whose
names contain "http", badges for hidden labels that stopped updating, and keyboard focus
and colour contrast in the dialogs.
```

**One permission fewer (`management`), no new host and no new data usage tick.** In the
dashboard's Privacy tab, delete the `management` justification; Chrome will not ask existing
users for anything, because removing a permission never prompts. "Personally identifiable
information" stays ticked, as it has been since 1.4.0; its reason now also covers the
uninstall page's reply field (section 2.4, ADR-039).

### Release notes for 1.9.0

Pasted for the 1.9.0 submission. 1.8.1 was live at the time.

```
Fixed: unread counts on your tabs now match the numbers Gmail shows in its own sidebar,
and follow them as they change. The inbox showed every category's unread mail when Gmail
shows Primary only, and labels inside other labels, or with spaces in their names, often
showed nothing. Counts also work now when Gmail is in a language other than English.

Fixed: opening Settings from a Gmail account now opens them on that account, so if you use
several accounts you see the tabs and rules of the one you came from.

New: four more tab colours, brown, gray, indigo and lime.

New: after you have used the tabs for a while, the tab bar asks once whether you would
like to rate the extension. Not now puts it away for a month; Don't ask again ends it.

Changed: when you remove the extension, the page that asks why is now on our own website,
and your answer reaches us without passing through anyone else.
```

**No new permission and no new data usage answer.** The uninstall page's host changed from
`tally.so` to our own `palworks.github.io` (sections 2.3 and 2.4).

### Release notes for 1.8.1, kept for the record

It covered everything since 1.6.2: 1.7.0 through 1.8.0 were each built and never
submitted.

```
New: sender icons, off until you turn them on in Settings. Each row in your inbox gets a
small chip saying which organisation the mail is from, such as mashreq.com, with a coloured
letter. Turn on "Load website icons" as well and the organisation's own icon replaces the
letter. Mail from gmail.com, outlook.com and other mailbox providers shows the sender's
initial rather than the provider's logo, unless you choose otherwise. Changes apply at
once, without reloading Gmail.

Website icons are the only part that asks anything of the network, and only if you turn
them on: the sender's domain, and nothing else, goes to Google's icon service.

New: add a label to your tab bar from Gmail itself. Click the three dots beside any label
in Gmail's sidebar and the menu now ends with "Show as Tabs", or "Remove from Tabs" if it
already has a tab. Sublabels work too.

New: the settings page tells you whether the parts that reach into Gmail are working for
you, under Gmail integration. Nothing is sent anywhere.

Fixed: a Gmail tab you already had open gets the tab bar without a reload when you install
or update, and only the tab you are looking at is highlighted.

Fixed: the Promotions, Social and Updates cleanup templates now act on Gmail's own
categories. Archive and mark-as-read rules keep making progress on large mailboxes, and a
script you generate always uses the numbers you just typed. Regenerate your script to get
these fixes.

Fixed: a full settings store, a slow connection and switching the extension off and on
again no longer leave the tab bar silently stuck.
```

**This release adds no permission beyond 1.7.4's `scripting`** (see the justification
above), but it changes one data usage answer: see section 2.4. Paste the new single purpose
statement and the new storage and host justifications from section 2 with it.

### Release notes for 1.7.4, kept for the record

```
New: add a label to your tab bar from Gmail itself. Click the three dots beside any label
in Gmail's sidebar and the menu now ends with "Show as Tabs". If that label already has a
tab, it says "Remove from Tabs" instead. It works on sublabels too, and adds that label
by itself, exactly as Gmail shows it.

A sublabel's tab is named after the part you see in Gmail, so "Banking/ADCB Bank" becomes
"ADCB Bank", unless you already have a tab with that name, in which case it uses the full
path. Either way you can rename it.

New: the settings page now tells you whether that menu item is working for you, under
Gmail integration. Gmail sometimes tries different layouts with different people, and this
is how you can tell, and tell us. Nothing is sent anywhere: there is a button that copies
a short note to your clipboard if you want to send one yourself.

Fixed: installing or updating the extension used to leave any Gmail tab you already had
open without a tab bar until you reloaded it. It now starts itself in those tabs, so the
bar appears where you are, and your open compose window and your place in the page stay
where they were.

Fixed: opening a sublabel used to highlight its parent's tab as well, so the bar showed two
current views at once. Only the tab you are actually looking at is highlighted now.
```

**This release adds one permission, `scripting`**, and the justification block in section 3
covers it. It is what lets the extension start itself in a Gmail tab that is already open,
instead of reloading that tab or leaving it without a tab bar. It changes no data flow, adds
no outbound request and reaches no host other than mail.google.com. The only thing stored
that was not stored in 1.6.2 is local and diagnostic: whether the label menu item worked the
last time it was tried.

Neither 1.7.0 nor 1.7.1 was submitted. 1.7.0 was caught by a real mouse doing nothing at
all, because Gmail takes its menu apart on mouse down and the item was bound to click.
1.7.1 worked but did not light up under the pointer the way Gmail's own items do, which
1.7.2 fixed. 1.7.2 was ready but held while 1.6.2 was in review, and 1.7.3 supersedes it.

### Release notes for 1.6.2, kept for the record

It covers 1.6.1 as well, which was never submitted.

```
Fixed: no more black flash. The tab bar used to appear over Gmail as a dark strip for a
moment before settling into your theme, and the settings page opened black before turning
light. Both were the extension painting a colour before it knew which one you wanted. It
now shows nothing rather than a guess, and the settings page opens in the theme you last
used.

Fixed: "System" means Gmail's theme, not your computer's. If your desktop is dark and your
Gmail is light, the tab bar, the tour, the toolbar menu and the settings page now all
follow Gmail. Your desktop is used only when no Gmail tab has reported a theme yet.

New in this release, if you have not seen it: a one-minute tour that shows what the
extension does instead of describing it. It opens over Gmail, and each step demonstrates
the tab bar right there in the panel. The last step is the theme picker, and your real tab
bar changes behind the panel as you choose. Reopen it any time from the toolbar icon, or
from Settings.

New: a menu behind the toolbar icon, with Configure tabs, Show me around, All settings and
Help & support. Clicking the icon used to do nothing at all unless you were on Gmail.
```

1.6.2 adds no permission, changes no data flow, and adds no outbound request. The one new
thing it stores is a single word, `light` or `dark`, in the browser's own local storage,
so an extension page can open in the right colour on its first frame.

The 1.6.1 notes, kept for the record since that version was never submitted:

```
Fixed: the theme chooser followed your computer instead of Gmail. If your desktop was dark
and your Gmail was light, choosing "System" gave you a dark tour and a dark toolbar menu
over a light inbox. What matters is the inbox the tab bar sits in, so "System" now means
Gmail's own theme everywhere, and falls back to your desktop only when no Gmail tab has
reported one. The same mistake was found and fixed in three other places, including a
dark flash on the tab bar itself while Gmail was still loading.
```

The 1.6.0 notes, still worth pasting if the two ship together:

```
New: a one-minute tour that shows what the extension does instead of describing it. It
opens over Gmail, and each step demonstrates the tab bar right there in the panel: labels
moving up out of the sidebar, a search being saved as a tab, unread counts filling in,
colors, dragging to reorder, and the cleanup script a rule generates. The last step is the
theme picker, and your real tab bar changes behind the panel as you choose.

New: a menu behind the toolbar icon, with Configure tabs, Show me around, All settings, and
Help & support. Clicking the icon used to do nothing at all unless you were on Gmail.

New: you can reopen the tour whenever you like, from that menu or from the Settings page.
It used to appear once, on install, and never again.
```

If 1.5.0's notes have not yet been published to the store, they are in
[CHANGELOG.md](CHANGELOG.md); the automation fix in that release matters to anyone with an
existing Apps Script, because their script keeps the old query until they regenerate it.

---

## 6. SEO: being found inside the store, and by Google

Two different indexes, two different jobs.

**Inside the Chrome Web Store.** The store indexes the title, the summary and the detailed
description. There is no keyword field, so every term has to live in prose. Ranking is also
weighted by installs, ratings and recency of update, which copy cannot fix; what copy can
do is match the query.

**On Google.** The store listing page itself ranks in web search for long-tail queries. The
title tag is the item name, and the meta description is drawn from the summary. This is the
second reason the summary must read as a standalone sentence rather than a feature list.

**Table T2: Target terms and where each is covered**

| Term | Intent | Where it appears now |
|---|---|---|
| gmail labels as tabs | Head, exact product | Title, summary, first sentence |
| gmail tabs extension | Head | Summary, first sentence |
| gmail tab bar | Head | Summary, HOW IT WORKS |
| gmail label manager | Adjacent | "Add any label as a tab" |
| gmail saved search shortcut | Differentiator | Second paragraph, FAQ "Can I pin a search" |
| gmail unread count extension | Feature | Bullet, HOW IT WORKS |
| gmail multiple accounts extension | Feature | Bullet, FAQ, WHO IT IS FOR |
| gmail dark mode extension | Feature | Bullet, FAQ |
| gmail inbox cleanup / auto archive gmail | Adjacent job | CLEANUP section, bullet |
| gmail extension no tracking / privacy | Objection | Summary, PRIVACY section, FAQ |
| gmail productivity extension | Broad | WHO IT IS FOR |

Placement rules that a future edit must not break:

- The first 132 characters carry the two head terms. That string is the summary, the search
  result snippet and the Google meta description at once.
- The first sentence of the description names the product in full, then says what it does.
  Both answer engines and the store snippet take from the top.
- Every feature term appears in at least two places: a bullet, which is scannable, and a
  sentence, which is quotable. A bullet alone is rarely extracted as an answer.

---

## 7. AEO: being the answer

Answer engines lift a sentence, not a page. The QUESTIONS PEOPLE ASK block exists so the
sentence they lift is one we wrote. Three rules make a block extractable: the question is
phrased the way a person types it, the answer opens with Yes or No, and the answer stands
alone without the question above it.

**Table T3: Question to answer map**

| Question a person asks | Answer block that covers it | Opens with |
|---|---|---|
| Does this Gmail extension read my email? | "Does it read my email?" | No |
| Does it work with multiple Gmail accounts? | Same wording | Yes |
| Do settings sync between computers? | "Do my tabs follow me to another computer?" | Yes |
| Can I save a Gmail search as a shortcut? | "Can I pin a search, not just a label?" | Yes |
| Does it support Gmail dark mode? | "Does it work with Gmail dark mode?" | Yes |
| Will it slow Gmail down? | "Does it slow Gmail down?" | No |
| Is it free? | Same wording | Yes |
| Does it work in Edge or Firefox? | "Does it work in Edge, Brave or Firefox?" | Neither, deliberately: the honest answer is conditional |
| How do I back up my tabs? | "How do I get my tabs back if something goes wrong?" | Direct instruction |

The privacy answers are first on purpose. "Does it read my email" is the single most asked
question about any Gmail extension, and an engine that cannot find our answer will
synthesise one from the permission list, which reads far worse than the truth.

The same questions should appear, worded identically, on the website as an FAQ with
`FAQPage` structured data. Identical wording across two surfaces is what lets an engine
treat them as corroborating rather than as two different products.

---

## 8. GEO: being recommended by name

A generative engine asked "what is the best Chrome extension for organising Gmail labels"
answers from what it can find, corroborate and cite. Four things make that possible.

**1. One entity name, everywhere.** "Gmail Labels and Search Queries as Tabs" is the name
in the manifest, the store, the website title, the GitHub repository description and the
first sentence of the description. Both READMEs and the website's structured data used to
say "Gmail Labels & Queries as Tabs" or "Gmail Labels as Tabs"; all three now carry the
full name, with "Gmail Labels as Tabs" kept as an `alternateName` so the short form people
actually type still resolves to the same entity. The repository directory is still
`Gmail-Labels-Queries-As-Tabs`, which is a URL rather than a name and is not worth
breaking inbound links over.

**2. Checkable numbers.** Models reproduce specifics far more readily than adjectives: more
than twelve hundred automated tests, three permissions, no request the user did not ask for, 30 days in Trash, five starter
templates, 1,280 by 800 screenshots. Every number in the listing is true and verifiable
from the public repository, which is the point: a number that survives checking gets
repeated.

**3. Corroboration off the store.** A single source is a claim. The same claim on the
store, the website, the GitHub README and a public changelog is a fact, as far as a
retrieval system is concerned.

**Table T4: Surfaces and their state** (updated 2026-11-26T09:09:48+00:00)

Corrected on 2026-09-22 by reading the website repository rather than assuming. An earlier
draft of this table said the site had no `FAQPage` and no `SoftwareApplication` markup. It
had both, and had done for months.

**Table L3: GEO: being recommended by name**

| Surface | State |
|---|---|
| Store listing | Ready for 1.11.0. Paste section 1.4 (changed: the cleanup paragraph, the feedback line, no source link) and section 5's notes; upload the redrawn screenshots and tiles; set the video |
| Extension README | Done. Heading carries the full product name |
| Website homepage | Done. Design A, with the extension's own tour under "Take the tour" (vendored by the website's `sync-wizard.mjs`) and the demo video under "Watch it" |
| Website FAQ | Done. 15 questions for 1.6.2, two more that appear when `LIVE_VERSION` reaches 1.7.0 and 1.8.0, feeding `FAQPage` |
| Website guides | Done. `/gmail-custom-tabs/` compares every way to get tabs in Gmail; `/gmail-search-operators/` lists every operator, checked against Google's own list |
| Structured data | Done. See point 4 below |
| `llms.txt`, `llms-full.txt` | Done, generated at build. See the caveat below |
| `robots.txt` | Present, and names the AI crawlers explicitly. See the caveat below |
| Website `/changelog/` | Generated from the website's `content/releases.ts`, gated by `LIVE_VERSION`. Keep adding each release |
| YouTube | Done. `https://youtu.be/D7nxxl-SSFU` on the palworks-ai channel (public since 2026-12-04; the 1.8.0 cut `PtjGAnSIG5o` stays up), linking back to the store, the site and both guides |
| Third-party mentions (blogs, Reddit, alternative-to directories) | None known. The largest gap, and the slowest to close |

**The caveat on both crawler files.** This is a GitHub Pages *project* site, so they serve
at `/Gmail-Labels-As-Tabs/robots.txt` and `/Gmail-Labels-As-Tabs/llms.txt`. Both
conventions put those files at the origin root, `palworks.github.io/`, which belongs to the
account and does not exist. So they document intent rather than enforce it. That costs
nothing in this direction: a missing `robots.txt` means everything is allowed, and allowed
is what we want. It would matter if we ever needed to *block* a crawler, which would then
require either a custom domain or a root Pages repository.

**4. Machine-readable identity.** The website generates it, from one set of content
modules, so the site, its structured data and its `llms.txt` cannot disagree. Rebuilt on
2026-09-29 and extended on 2026-09-30:

**Table L4: GEO: being recommended by name**

| What | Where it comes from in the website repository | What it carries |
|---|---|---|
| JSON-LD, one linked graph per page | `content/schema.ts` | Organization, WebSite, SoftwareApplication (the live version, `LIVE_VERSION` in `content/site.ts`, never a version still in review), SoftwareSourceCode for this repository, FAQPage, HowTo, TechArticle for both guides, the releases as an ItemList, and a VideoObject whose chapters are Clips |
| `llms.txt` and `llms-full.txt` | the website repository's `prerender.mjs` | The facts, the live features, features not yet in the store marked as such, the FAQ, the video chapters, and every page as plain text |
| `sitemap.xml` | The same script | Every page, the video, and its poster |

`LIVE_VERSION` in the website's `content/site.ts` decides which version every surface
describes as available, so one change moves a release's features and FAQ answers from
"coming" to "available" everywhere at once. It was bumped to 1.8.1 on 2026-11-22, once 1.8.1
was live, to 1.9.0 on 2026-11-26 ahead of store approval, and to 1.10.0 when it went live on
2026-12-04. It moves to 1.11.0 only when the store approves it.

A note on crawler policy, which is a decision rather than a task: allowing `GPTBot`,
`PerplexityBot`, `ClaudeBot` and `Google-Extended` in the website's `robots.txt` is what
makes the site quotable by those systems. Blocking them protects nothing here, because
every claim on the site is public marketing copy, and costs the citation.

---

## 9. Measuring whether any of this worked

**Table T9: What to watch, and where** (renumbered 2026-11-26T09:09:48+00:00; T7 is the screenshot captions)

| Signal | Where | Cadence |
|---|---|---|
| Impressions and installs | CWS Developer Dashboard, Stats tab | Weekly for a month after publishing |
| Install conversion rate | Same, impressions against installs | Weekly. A summary rewrite moves this first |
| Queries reaching the listing | Google Search Console, if the website is verified. The store page itself is not yours to instrument | Monthly |
| Named recommendation | Ask ChatGPT, Perplexity, Gemini and Claude "best Chrome extension for Gmail labels as tabs" and record whether the product is named | Monthly, same wording each time so the answers are comparable |
| Uninstall reasons | The website's `/uninstalled/` page, by email to support (Tally before 1.9.0) | As they arrive |

The AI recommendation check is the only honest way to measure GEO today, and it is noisy.
Record the date, the exact prompt and the answer; a trend over five months is worth
something, a single reading is worth nothing.

---

## 10. Pre-submission checklist

### For 1.12.4

- [x] From a support report (2026-12-16): drops failed after a click (ADR-057). Reproduced live on 1.12.3 in a
      test Gmail account; fixed; gstack review with a Codex outside voice (edge-case and structured passes),
      whose findings and one found live (a drop driven during the next drag moved the dragged email) are
      fixed, each with a test that fails without it.
- [x] Live on the fixed build in the test account: clicks 300, 450, 600 and 800 ms after a drop all moved
      the email; six rapid pairs of drops moved both emails with true notices.
- [x] `manifest.json`, `package.json` and `package-lock.json` read 1.12.4; verification gate below.
- [x] No new permission or host; the privacy policy needs no change.
- [x] Verification gate: tsc clean; 1774 tests pass in parallel, serially and with coverage; lint 0 errors;
      no `console.log` in the build. Package scanned for keys and source maps: none.
- [x] Uploaded and submitted (2026-12-17T05:33:02+00:00): `node scripts/cws-upload.mjs --confirm`, then `--submit`;
      state PENDING_REVIEW. The `v1.12.4` tag is on the release commit.
- [x] Approved and published (seen 2026-12-17T10:02:12+00:00): the store API reports PUBLISHED, 1.12.4 at 100%.
- [x] On approval (2026-12-17T10:02:12+00:00): website `LIVE_VERSION` 1.12.4 with its release entry deployed (8580dcf, run
      50026664136; live changelog page and llms.txt read back).
- [x] The user who reported it told by email (2026-12-17T10:23:04+00:00, Resend 01a28386, delivered): cause, fix, how to update
      now, and the new Copy diagnostics button.

### For 1.12.3

- [x] `manifest.json`, `package.json` and `package-lock.json` read 1.12.3; the whole suite passes in parallel,
      serially and with coverage; lint has no errors; no `console.log` in the build (2026-12-10).
- [x] Live in the 9222 browser: an old "Unavailable" record cleared when the unpacked build went
      from 1.12.2 to 1.12.3, and the running parts recorded afresh (2026-12-10).
- [x] No new permission or host.
- [x] Tab bar layouts (ADR-055), 2026-12-10T18:47:21+00:00: tests, lint and build pass; the responsive audit passes
      240 of 240 pairs and the wrap layout's screenshots match 1.12.2's; live in the 9222
      browser on the owner's account with 15 tabs (settings backed up and restored): arrows,
      the unread dot, the open tab revealed on navigation and after Gmail moved the bar, a
      mouse drag that opened nothing, a plain click that did, a real Gmail drag held over ›
      scrolling the row with no hidden tab lit, the arrows hiding on a wider window, and a
      slow network (400 ms, 1.5 Mbps) settling correctly.
- [x] Layouts cut to two (owner, 2026-12-10T20:56:39+00:00): "Wrap the tabs" is the pinned form, the
      default; "Horizontally scroll the tabs" as before. The whole suite passes serially with coverage, the
      responsive audit passes 228 of 228 pairs, and live in the 9222 browser + and the gear sit on the
      first row once tabs wrap and follow the last tab while they fit.
- [x] Full re-review of the final branch (2026-12-10T21:30:55+00:00): seven specialists, a red team, Claude and Codex
      adversarial passes; ten fixes, each with a test; the responsive audit 240 of 240; live in
      the 9222 browser, settings restored exactly.
- [x] Second full pass (2026-12-10T22:08:07+00:00): seven specialists, Claude adversarial, Codex adversarial and Codex
      structured review; nine more fixes, each with a test or audit check that failed first (arrow
      flicker at a few pixels over, right-to-left Gmail, a right-click or blur leaving a press behind,
      a page swipe counted as a row scroll, focus on a hidden arrow, drops in the fading edge, a menu
      over a hidden row, a redraw while hidden, any redraw closing the tab menu); the responsive audit
      252 of 252; live in the 9222 browser, settings restored exactly.
- [x] Third full pass (2026-12-10T22:50:45+00:00), the review's cap of three editing passes: specialists, red team, Claude
      and Codex adversarial, Codex structured (gate pass). Eight more fixes with tests, plus one found
      in the live test: a tab opened just before Gmail moved the bar was not brought into view (the
      place to come back to was taken before the scroll landed). The suite (then 1744) serially with coverage;
      the responsive audit 252 of 252; live in the 9222 browser, settings restored exactly.
- [x] Merged to `main` and pushed (owner, 2026-12-11, Table D3 option B), review record not converged.
- [x] Settings says when a change is saved (2026-12-11T05:12:42+00:00, ADR-056): the suite (then 1756) passes; the
      responsive audit 264 of 264 with the new green notice surface; live in the 9222 browser at
      360 and 1400 px, settings restored exactly.
- [x] Pre-release review (2026-12-11, commit bda8555): seven specialists, red team, Claude adversarial and
      Codex adversarial completed; 8 fixes, each with a test, among them arrow paging after a swipe or press, menu
      focus when its tab scrolls out and after "Move tab", no note for a theme or colour already in force,
      "Tab added" said once stored; review record not converged after one editing pass. The suite (then 1762) passed;
      the responsive audit 264 of 264. Deferred to 1.12.4: a Gmail tab that records integration health
      between an update and the worker clearing old health can show "Not used yet" until it reloads.
- [x] Uploaded and submitted (2026-12-11T06:00:18+00:00): `node scripts/cws-upload.mjs --confirm`, then `--submit`; state PENDING_REVIEW. Package scanned for keys and source maps first: none; outbound hosts unchanged. The `v1.12.3` tag moved to the release commit.
- [x] Approved and published (2026-12-11T07:24:40+00:00): the store API reports PUBLISHED, 1.12.3 at 100%.
- [x] On approval (2026-12-11T07:30:31+00:00): website `LIVE_VERSION` 1.12.3 with its release entry, many-tabs feature and FAQ deployed (ba58850, run 48736457648, live page and llms.txt read back); David Shalev told by email (Resend 01a26402).

### For 1.12.2

- [x] `manifest.json`, `package.json` and `package-lock.json` read 1.12.2; the whole suite passes in parallel,
      serially and with coverage; lint has no errors; no `console.log` in the build (2026-12-09).
- [x] Full review (/gstack-review): five specialists, a red team, a Claude adversarial pass with a
      codebase sweep, four outside reads by a second model; every finding fixed or decided (ADR-052,
      ADR-053). Hidden-label counts checked live in the 9222 browser, quick read and unread toggles too.
- [x] No new permission or host: privacy tab, data usage and the website privacy policy unchanged.
- [x] Description 1.4 pasted in the dashboard draft and read back after a reload (7,832 characters); uploaded
      (`--confirm`, SUCCEEDED) and submitted (`--submit`): PENDING_REVIEW, read back at 2026-12-09T04:23:34+00:00.
- [x] Approved and live (seen 2026-12-10): website `LIVE_VERSION` 1.12.2 deployed (82331380, run 48468372221,
      live changelog read back).
- [x] David Shalev told (2026-12-10): 1.12.2 live; asked what Gmail itself shows next to his TONIGHT label, and for Copy diagnostics if anything still looks wrong.

### For 1.12.1

- [x] `manifest.json`, `package.json` and `package-lock.json` read 1.12.1; the whole suite as submitted passes in parallel,
      serially and with coverage; lint has no errors; no `console.log` in the build; the layout
      audit passes every pair; the drift canary passes, D4 included (2026-12-08).
- [x] Master audit of the phase (an independent review plus live runs in the 9222 browser, on a
      slow network too): drops from the inbox, a category, a label view and a search, several
      conversations at once, Starred and refused tabs, the first-drop note and its Open Settings,
      clearing a color, the outline, greyed sender icon rows (2026-12-08).
- [x] No new permission or host: privacy tab, data usage and the website privacy policy unchanged.
- [x] Screenshots and video unchanged (1.12.0's).
- [x] Uploaded with `cws-upload.mjs --confirm` (SUCCEEDED) and submitted with `--submit`:
      PENDING_REVIEW, read back at 2026-12-08T18:21:13+00:00.
- [x] Description 1.4 pasted with the 1.12.2 submission (2026-12-09).
- [x] On approval: website `LIVE_VERSION` 1.12.1 with its release entry and feature text, deployed
      (website 73efb8c, run 48228204329, live changelog read back 2026-12-09); David Shalev told
      (2026-12-09).

### For 1.12.0

- [x] `manifest.json`, `package.json` and `package-lock.json` read 1.12.0; the whole suite as submitted passes in parallel,
      serially and with coverage; lint has no errors; no `console.log` in the build; the worker's
      35 pass; the layout audit passes 180 of 180 (2026-12-07).
- [x] Live in the 9226 browser: shortcuts, starter tabs, the drop setting, drops on label, Inbox,
      Starred and refused tabs, the sender icons chip and tour switch, notices (2026-12-07).
- [x] Screenshots and tiles regenerated from the 1.12.0 build.
- [x] Website privacy policy and terms (shorter, sender icons on by default from 1.12.0)
      deployed before the submission, since the build changes when a domain is sent (website
      f5a48c5, deploy run 47868091889, read back live 2026-12-07T16:40:00+00:00).
- [x] Description 1.4, the five new screenshots (localised and global sets) and both promo tiles
      saved in the dashboard draft and read back after a reload; data usage unchanged (personal
      information and personal communications); uploaded and submitted: PENDING_REVIEW, read
      with `node scripts/cws-upload.mjs` at 2026-12-07T16:43:21+00:00. Video unchanged (1.11.0).
- [x] On approval: website `LIVE_VERSION` 1.12.0, its FAQ and feature text (release/1.12.0
      branch of the website repository), deployed.

### For 1.11.0

- [x] `manifest.json` and `package.json` both read 1.11.0; the full suite passes, serially too
      (the whole 1.11.0 suite); the worker's tests pass (35) (2026-12-04, after the pre-release audit).
- [x] The drift canary passes against live Gmail with the 1.11.0 build (2026-12-04, all 18 checks).
- [x] A slow connection (400 ms, 50 kB/s, no cache) in the 9226 browser with Hiver, Mixmax and
      ClickUp: one bar, under the toolbar, no extension errors (2026-12-04).
- [x] In a real Apps Script project (2026-12-04, the owner's account, a harmless test rule, in a
      headless copy of the 9226 profile): pasted over the `myFunction` stub with select-all,
      saved, and `installDailyCleanup` was already the selected function; Run, Review
      permissions, Allow, and the log said Done; Run again said the earlier schedule was
      replaced; `removeDailyCleanup` said Stopped. The project was then removed. Its access
      grant stays listed in the account's third-party access until removed there.
- [x] The rating ask at the third success, live in the 9226 browser, then its state restored
      (2026-12-04).
- [x] A drop on a tab, live (2026-12-04, again after the audit in a headless copy of the 9226
      profile): the menu hidden throughout and closed after; "Added to" on a new label,
      "Already in" on one it had, "Moved to" from the inbox; state restored, test mail deleted.
- [x] Uploaded as a draft and submitted (2026-12-04, UTC); approved and live, 1.11.0 at 100%, read
      with `node scripts/cws-upload.mjs` at 2026-12-05T10:29:10+00:00.
- [x] Store listing draft saved in the dashboard (2026-12-04, not submitted): section 1.4 pasted again (the cleanup paragraph,
      the feedback line, and no source code line), the new screenshots and promo tiles (new
      logo, store icon included, both the global and the English screenshot sets), "Global promo
      video" set to `https://www.youtube.com/watch?v=D7nxxl-SSFU` (the dashboard refuses the
      `youtu.be` form with a bare "Error saving item"), and "Support URL" set to the website's contact page,
      `https://palworks.github.io/Gmail-Labels-As-Tabs/contact/`, instead of the GitHub issues
      page, which also led straight to the repository.
- [x] On approval: the website's `LIVE_VERSION` 1.11.0, its new logo, the new video and the
      privacy page's feedback section, deployed and read back from the live pages (2026-12-05T10:29:10+00:00).
- [x] **On approval, in this order (done 2026-12-05T10:29:10+00:00):** (1) the website's privacy page, section 4a, says feedback
      goes to Google Chat (email as fallback) and is kept for a year (website repository,
      `pages/Privacy.tsx`), deployed; (2) `cd worker && npx wrangler secret put GCHAT_WEBHOOK_URL`
      (from `~/.config/gmail-labels-as-tabs/alerts.env`, piped, never printed) and
      `npx wrangler deploy`; (3) one test message, its D1 row and dashboard counter key deleted.

### For 1.10.0

- [x] `manifest.json` and `package.json` both read 1.10.0; the full suite (then 1262 cases) passes, serially too;
      coverage thresholds met; lint has no errors; the build has no `console.log`; the
      package step checks the zip's version.
- [x] The drift canary passes against live Gmail with the 1.10.0 build, B1 included
      (2026-12-03).
- [x] Advanced search links checked against live Gmail: the converted searches run as plain
      searches with no form open (2026-12-03, ADR-035).
- [x] 1.9.0 approved and live: PUBLISHED at 100%, nothing in review, read with
      `node scripts/cws-upload.mjs` at 2026-12-03T04:49:55+00:00.
- [x] The bar's colour checked against live Gmail in the light theme (it took Gmail's white).
- [x] The bar's colour seen against Gmail's Dark theme, live, with Hiver installed: it takes
      `rgb(44, 44, 44)`, seamless with Gmail's toolbar; also followed a Gmail theme switch
      while the page stayed open (2026-12-03T05:54:26+00:00).
- [x] End to end in the owner's browser on 2026-12-03: bar placement across ten views plus a
      thread and back, no bar movement while idle; an advanced search pinned, added on the
      options page, and stored by 1.9.0, each opening the plain search; test tabs removed
      through the tab menu and the settings left as they were.
- [x] Full live regression on the 1.10.0 build (2026-12-03T07:50:07+00:00) in the owner's browser with Hiver
      (signed in), Mixmax and ClickUp: bar placement across nine Gmail views, Hiver's three
      own views, a thread and back, one bar and no movement while idle; the options page shows
      "Drop on a tab: Working"; an advanced search pinned and opened; tabs reordered in move
      mode; drops from a search, Primary and Updates, repeat and refused drops; Gmail theme
      previews Default, Dark and two photo themes. Test messages and tabs removed, settings
      and Gmail's theme as they were.
- [x] Master audit of the whole codebase (2026-12-03, ADR-038) and its fixes, then a live
      regression on the audited build in the owner's browser with Hiver, Mixmax and ClickUp:
      the options page made no outside request, `uninstallSelf` is available without the
      `management` permission, all four health rows read Working after use, "Show as Tabs"
      appears in a sidebar label's menu and not in Gmail's toolbar "Labels" menu, placement
      across Gmail and Hiver views, a view tab lit inside an opened conversation, a drop on a
      tab typed in another case, a drop from the inbox (moved, with Gmail's Undo). Slow-network
      reloads at 400 ms and 2.5 s latency: the bar appeared within 2 s of Gmail's main view.
      Drift canary PASS, B1 and D1 included. Test messages, tabs and settings restored.
- [x] "Show as Tabs" with Gmail's Quick settings open, and a drop with it open, checked live
      after the owner's manual test found the first (2026-12-03).
- [x] Reply address filled in (ADR-039): the options page form checked live; the uninstall
      page reads the address after `#`, strips it before the Google tag, and fills the
      field (website repository, deployed before this upload).
- [x] Privacy tab: no `management` justification left (the dashboard dropped it with the
      new package); data usage ticks match section 2.4. Description: section 1.4 pasted and
      saved, read back after a reload (2026-12-03T12:41:08+00:00).
- [x] 1.10.0 approved: PUBLISHED at 100%, nothing in review, read with
      `node scripts/cws-upload.mjs` at 2026-12-04T09:38:57+00:00.
- [x] After approval: the website's privacy page lists three permissions (with a note that
      1.9.0 and earlier also had `management`) and covers 1.10.0; `LIVE_VERSION` 1.10.0; a
      1.10.0 changelog entry and the drag-to-tab feature; "Twelve colours" still current.
      Deployed (website commit 5c8d20a, run 47307917508) and read back live (2026-12-04T09:38:57+00:00).
- [x] Uploaded as a draft through the API from `main` at tag `v1.10.0`, and submitted:
      PENDING_REVIEW, 1.10.0 at 100%, read back at 2026-12-03T12:41:08+00:00.
- [x] Separate from the store: the feedback relay redeployed so messages keep their line
      breaks (`cd worker && npx wrangler deploy`, version 534ad15a, 2026-12-03T12:47:52+00:00; 17 worker tests pass).
- [x] After approval: replied to the user who reported both bugs on 2026-12-02, threaded
      under their last message, through Resend from support@ (2026-12-04T09:38:57+00:00). Note posted on GitHub
      issue #2 asking the Sortd user to retry on 1.10.0.

### For 1.9.0, verified on 2026-11-26

- [x] `manifest.json` and `package.json` both read 1.9.0; the full suite (then 1150 cases)
      passes after the audit fixes; lint has no errors.
- [x] Badges checked against Gmail in a live session: 35 of 35 matched, and a sidebar count
      change reached the badge (ADR-030).
- [x] The uninstall page answered end to end from a headless browser at 360 px, and the
      email reached the support mailbox (ADR-031).
- [x] The website's privacy policy covers 1.9.0 (the uninstall page) and is deployed.
- [x] Uploaded as a draft through the API, the listing description, both screenshot sets
      (localised and global) and both promo tiles replaced in the dashboard, privacy tab
      checked (no mention of Tally), and submitted: PENDING_REVIEW on 2026-11-26.
- [x] Full pre-release audit of the repository on 2026-11-26; every finding fixed (CHANGELOG
      [1.9.0], "Found by a full audit").
- [x] Resubmitted 1.9.0 with the audit fixes: the first submission's review cancelled in the
      dashboard, the zip rebuilt from a clean tree, uploaded as a draft, the description
      re-pasted ("Edit tab"), and submitted; PENDING_REVIEW at 2026-11-26T09:24:29+00:00, confirmed still in review at 2026-11-26T09:53:28+00:00.
- [x] The website describes 1.9.0: `LIVE_VERSION` is 1.9.0 in its `content/site.ts` and
      `content/features.ts` says "Twelve colours" (read from the website repository on
      2026-11-26), deployed and live.
- [ ] After approval: confirm 1.9.0 is live with `node scripts/cws-upload.mjs`, and post the
      update on GitHub issue #2.

### For 1.8.1, verified on 2026-09-30

- [x] `manifest.json` and `package.json` both read 1.8.1 (CI checks parity), the full suite passes,
      and the GitHub CI run on `main` passes
- [x] The website's privacy policy covers 1.8.1: sender icons, both icon hosts, `scripting`,
      the feedback relay (hashed network counter, Resend), the contact form and the
      homepage video. Deployed and read back from the live `/privacy/` page
- [x] The feedback relay is redeployed with the hashed counter and the Resend timeout, and a
      real message was delivered through it
- [x] Checked in a live, signed-in Gmail in Chrome 154: the extension reloaded twice with
      Gmail left open (the open tab was taken over each time, one bar, no errors), normal,
      slow 3G and offline loads, and the settings dialog's focus and Escape
- [x] 1.8.0 was uploaded as a draft on 2026-09-30 and never submitted; 1.8.1 replaces it
- [x] Dashboard, Store listing tab, checked against the public listing page on 2026-11-22:
      the summary and description match 1.3 and 1.4 except the test count (965 then; 1.4
      now says "more than a thousand", so it no longer goes stale each release) and the
      source code line, and the YouTube video is set. Paste 1.4 again with the next
      submission
- [x] Dashboard, Privacy tab: the listing links the privacy policy at
      `https://palworks.github.io/Gmail-Labels-As-Tabs/privacy/`. The justifications are
      not public; 1.8.1 passed review with the `scripting` permission they cover
- [x] Upload the zip as a draft (`node scripts/cws-upload.mjs --confirm`), then submit it
      for review from the dashboard or with `node scripts/cws-upload.mjs --submit`, only
      after the two items above
- [x] 1.8.1 found published at 100% through the Chrome Web Store API on 2026-11-22; the
      approval date is not recorded here
- [x] After approval: `LIVE_VERSION` bumped to 1.8.1 in the website's `content/site.ts` and
      the site deployed, 2026-11-22T16:44:31+00:00; the live homepage and `llms.txt` read 1.8.1
- [x] Screenshots showing sender icons and the label menu, in an inbox of demo data: shot on
      2026-11-22 (section 4), to be uploaded with the next submission

### For 1.7.4, verified on 2026-09-24 against `main` at the 1.7.4 release commit

- [x] `npm run package` produces the zip from a clean `main`
- [x] `manifest.json` and `package.json` both read 1.7.4 (CI checks parity)
- [x] Privacy policy page covers the storage model, both outbound paths, all five
      permissions including the host, the Apps Script boundary, and the site's own
      analytics. The in-extension page (Settings -> Privacy) lists `scripting` as of 1.7.3;
      the website's own policy page needs the same line before this is submitted
- [x] Privacy policy URL points at the site this repository deploys, not the retired one.
      Guarded by `test/repoConsistency.test.ts`
- [x] Public changelog updated through 1.7.4
- [ ] **Permissions changed in 1.7.3, and 1.7.4 ships that change**: storage, downloads, management, **scripting**,
      `https://mail.google.com/*`. `scripting` adds no new user-facing warning on top of
      the host permission already granted, so Chrome does not disable the extension for
      existing users, but the justification in section 3 must be pasted into the dashboard
      with this submission
- [x] The tab bar marks exactly one tab current, verified in a real signed-in Gmail with a
      parent tab, a child tab and a same-prefix decoy (1.7.4, ADR-026)
- [x] The uninstall URL is a bare form link carrying no identifying parameter (asserted in
      `test/background.test.ts`; its disclosure is asserted in `test/repoConsistency.test.ts`)
- [x] Data usage answers reviewed: unchanged from 1.4.0. `scripting` injects this
      extension's own content script and nothing else, so the remote-code answer is
      unchanged
- [x] All six screenshots are 1280x800 and contain only demo data
      (Inbox, Clients, Invoices, Newsletters, Unread from team)
- [x] Support URL points at `/contact/`, a prerendered page on the deployed site (the old `#/contact` redirects to it)
- [x] 1.7.2 adds no permission, no outbound host and no new data flow, so the published
      privacy policy needs no edit and CI's published-policy step passes without a deploy
- [x] The one new stored value, `integrationHealth` in `chrome.storage.local`, is disclosed
      in SECURITY.md and DATA_MODEL.md, is written only on change, and is never transmitted
- [x] The label-menu item verified end to end in a real Gmail: it appears styled like its
      neighbours, adds a nested label as a tab named after its leaf, closes the menu, and
      offers to remove it on reopening
- [x] Screenshots still current: 1.7.0 adds a menu item inside Gmail's own menu and one row
      on the options page, neither of which appears in any of the six shots
- [x] Superseded before submission: 1.7.4 was never uploaded, and 1.8.0 carries its changes

The website is in its own repository (`PalWorks/Gmail-Labels-As-Tabs`), which nothing in
this build can verify and which deploys only when
`gh workflow run deploy.yml --repo PalWorks/Gmail-Labels-As-Tabs --ref main` is run and the
page has been checked. Section 8 records what it carries.

A note for next time: the website deploys **manually**, in both repositories. A change to
the privacy policy is not live, and must not be described as live, until
`gh workflow run deploy.yml --repo PalWorks/Gmail-Labels-As-Tabs --ref main` has run.
