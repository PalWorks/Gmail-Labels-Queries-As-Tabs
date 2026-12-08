# SECURITY.md

Security and privacy policy for **Gmail Labels and Search Queries as Tabs**.

Last updated: 2026-12-08T18:09:44+00:00 (v1.12.1)

## Privacy promise

The extension makes **no background network requests**. It never sends browsing data,
analytics, or telemetry anywhere, and all settings stay in the user's browser storage. For
everything it does on its own, the only origin it touches is `mail.google.com`: unread
counts are copied from Gmail's own sidebar on the page, with Gmail's Atom feed and XHR
responses for the views the sidebar does not show (ADR-030).

One outbound call exists, and only when the user asks for it: pressing **Send feedback** on
the Support & Feedback page posts the message, an optional reply address (filled in with the account on show; the user
can clear it), and (if the box
stays ticked) the extension version, browser build and counts of tabs, rules and accounts.
Never label names, tab titles, contacts or mail. It goes to the relay in [worker/](worker/),
which holds the mail provider's API key precisely so the extension does not have to. The
relay runs on Cloudflare. From 1.11.0 it posts the message to the maintainer's Google Chat
space, and hands it to the email service Resend (to `support@palworks.ai`) only if Chat does
not answer. It keeps the message, with no IP address, in Cloudflare D1 (`palworks-feedback`)
for 365 days for release planning, then deletes it (ADR-040). To limit abuse it keeps a count of
messages per network for up to a day, under an HMAC of the IP address keyed by a secret,
never the address itself, and since 1.8.1 it no longer adds the sender's country to the
email. Since 2026-11-29 it also records one tally key per delivered message (product,
category and time, nothing about the sender or the message) for up to 400 days, for the
maintainer's dashboard of answered and unanswered feedback.

One further outbound request exists: **website icons for sender icons** (v1.8.0). Since
1.12.0 sender icons and **Use website icons** are both on by default (ADR-045); either can be
turned off in Settings, and the first Gmail visits offer a one-click "Turn off" on the bar.
With website icons on, the content script asks Google's favicon service for each sender's
icon, at `t0.gstatic.com`, or `www.google.com` (its `/s2/favicons` endpoint, which answers
by redirecting to another `gstatic.com` host) if that cannot be reached. What is sent is the
sender's domain alone, such as `mashreq.com`: never the address, the name, the subject or
anything in a message. The request carries no referrer, and each domain is asked once and
remembered for the session. `t0.gstatic.com` is tried first because it is a separate domain
from `google.com`, so the request does not carry the Google account cookies a request to
`www.google.com` would. See ADR-027.

One further outbound page exists, and only after you have already left: uninstalling opens
a one-question page on our own website, `palworks.github.io/Gmail-Labels-As-Tabs/uninstalled/`.
Chrome opens it in a new tab once the extension is removed. Nothing is sent from the
extension. The URL's query carries the extension version; from 1.10.0 the address of the
Gmail account last on screen follows `#`, which a browser never sends to the server, so the
page's optional reply field is filled in. The page strips it from the address bar before its
analytics load, and the field can be cleared. No settings and no identifier travel either way,
and only you decide whether to answer (ADR-039). An answer goes through the website's
own relay to the support mailbox. Until 1.9.0 this was a Tally form at `tally.so`. See
ADR-014 and ADR-031.

The rating ask (v1.9.0, ADR-032; the one-off ask at the third success, 1.11.0, ADR-042) sends
nothing. Its progress, a first-run time, a click count, a success count and the user's answers,
is kept in `chrome.storage.local` under `ratingNudge` on this
device only, and the Chrome Web Store reviews page opens only when the user clicks
"Rate it".
From 1.12.1, `dropTipShown` in `chrome.storage.local` is a timestamp saying the first drop's
note has been shown on this device; it is never transmitted.

v1.7.1 added a record of whether the "Show as Tabs" item is working, in
`chrome.storage.local`, since 1.8.0 one key per component (`integrationHealth.labelMenu`,
`integrationHealth.senderIcons`, and since 1.10.0 `integrationHealth.tabBar` and
`integrationHealth.dropToTab`). It is worth being explicit about what it
is not: it is written only when the verdict changes, it is read by the options page and,
from 1.12.0, by a Gmail tab that tells a definite break once (ADR-049), it holds a status, a
reason and a timestamp, and **it is never transmitted**. The options page, and that notice in
Gmail, can copy a short diagnostic to the clipboard when you press the button; where it goes
after that is entirely your decision, and the string carries no address, label name or tab
title. See ADR-023.

The disclosure is enforced rather than promised: `test/repoConsistency.test.ts` fails the
build if the service worker, or the sender icons module, names an outbound host that is
missing from this file, the in-extension privacy page or [STORE_LISTING.md](STORE_LISTING.md).

Any other request to a non `mail.google.com` origin, and any request the user did not
explicitly trigger, is a blocking defect. See [DECISIONS.md](DECISIONS.md) ADR-008 as
amended by ADR-012, ADR-014 and ADR-027.

## Permissions and why each is needed

**Table S1: Permissions**

| Permission | Purpose |
|------------|---------|
| `storage` | Persist per-account tabs, rules and preferences (including the sender icon settings), the global theme, whether the Gmail integrations are currently working, the Gmail class names sender icons last saw working, the progress of the rating ask and the sender icons chip, and which breaks have been told in Gmail |
| _(no permission)_ | The extension's own pages also write one value to `localStorage`: the theme they last painted, so the next page opens in it rather than flashing. It holds the string `light` or `dark` and nothing else, never leaves the browser, and needs no permission because a page may always write its own origin's storage |
| `downloads` | Let the user export their configuration as a JSON file |
| `scripting` | Start this extension's own content script in a Gmail tab that was already open when the extension was installed or updated, or re-enabled. Its own script and its two stylesheets, into `mail.google.com` only. See ADR-025 |
| `host_permissions: https://mail.google.com/*` | Inject the tab bar and read unread state in Gmail |

No `<all_urls>` and no broad host access. `scripting` is scoped by the host permission
above, so it can reach `mail.google.com` and nothing else, and what it injects is this
extension's own content script: never code fetched from anywhere, which is what the Web
Store's remote-code rule is about.

Until 1.7.3 the extension declared no `scripting` permission at all, and that is why
InboxSDK's page world was never injected and neither of its two features ever ran in a
shipped build. The library was removed after v1.6.2 and the content script contains no
third-party code; declaring `scripting` for our own script does not bring any of that
back. See the row in [ARCHITECTURE.md](ARCHITECTURE.md) section 10.

## Where the published privacy policy lives

The policy the Chrome Web Store listing links to is
<https://palworks.github.io/Gmail-Labels-As-Tabs/privacy/>, served from
[PalWorks/Gmail-Labels-As-Tabs](https://github.com/PalWorks/Gmail-Labels-As-Tabs), a
separate repository that deploys only on manual dispatch.

That separation has already failed once. A duplicate copy of the site lived in this
repository and deployed too, so two policies existed and drifted apart until the published
one claimed the extension transmits nothing, months after the feedback relay shipped. The
duplicate was deleted in v1.5.0 (ADR-016), and CI now fetches the live page and fails if it
omits any outbound host, any permission the manifest declares, or the analytics the site
itself runs. Treat that page as part of the release, not as marketing.

## Threat model and mitigations

- **XSS via user data.** Tab titles, label names, **tab ids** and imported configuration are
  user-controlled. All such strings must be inserted with `textContent` or `escapeHtml`,
  never via raw `innerHTML` interpolation, and
  [test/htmlSinks.test.ts](test/htmlSinks.test.ts) walks the AST and fails the build
  otherwise. An id is not exempt because it looks like a UUID: until v1.5.0 a tab id from an
  imported backup went unescaped into a `data-tab-id` attribute in the options page, which
  is an extension page with `chrome.*` access. Imported ids outside `[A-Za-z0-9_-]` are now
  replaced with fresh UUIDs at the boundary and the rules referencing them are repointed.
- **MAIN-world injection surface.** [src/xhrInterceptor.ts](src/xhrInterceptor.ts) runs in
  Gmail's page context. It only reads responses and posts sanitized results back over a
  `CustomEvent` channel; it must not expose extension internals or accept commands from
  the page. Label and count parsing is validated (bounded integer counts, rejection of
  id/date-looking keys, filtering against the set of known rendered labels). Because any
  script on the page can dispatch the same event, the content script checks every count
  again on arrival (since 1.9.0): a label must be a short non-empty string and a count a
  bounded non-negative integer, or the entry is dropped.
- **Malformed Gmail addresses.** A label or search name read from Gmail's address can hold a
  `+` or a stray `%`. Every fragment is decoded by `decodeGmailHashSegment`
  ([src/utils/gmailHash.ts](src/utils/gmailHash.ts)), which cannot throw, so one bad pinned
  view cannot stop the badges of every later tab (found by the 1.9.0 audit).
- **Generated Apps Script safety.** [src/modules/rules.ts](src/modules/rules.ts) emits code
  the user runs under their own Google account, unattended, with destructive actions. Four
  separate protections, each for something that has gone wrong:

  | Protection | Guards against |
  |---|---|
  | `trash` uses Gmail Trash, recoverable for 30 days; never permanent deletion | Irreversible loss |
  | `escapeForScript` for string literals, `escapeForComment` for block comments, applied per context | A `*/` in a tab title or an account id ending the comment and injecting live top-level code. Both have happened |
  | Every label is quoted in the search | `label:Old Stuff` being read as `label:Old AND Stuff`, trashing mail that was never in the label. An ordinary multi-word label was enough |
  | 200 threads per rule per run, and each thread re-checked for the exact label name before it is touched | A rule matching far more than intended running to completion |
  | `installDailyCleanup` and `autoCleanup` both refuse to run as any account but the one the script was made for (compared without case), and the schedule is replaced, never added to (1.11.0) | A script pasted into another account's project cleaning that account; a second trigger running every rule twice a day |
  | Only the four known actions and a clamped age reach the script; a move with no target, or onto its own label, is left out (1.11.0 audit) | A corrupt or future stored rule breaking or injecting into the script; a move that strips a label from 200 threads a day |

  [test/rulesProperty.test.ts](test/rulesProperty.test.ts) drives 1,000 generated hostile
  inputs through the generator, evaluates each result, and fails on a parse error, a lossy
  round trip, an unquoted label, or any canary global being set.
- **Markup in sender data.** Sender icons read the `email`, `name` and
  `data-hovercard-id` attributes of Gmail's rows, which carry text the sender chose. They
  are written only through `textContent`, the address is validated as a hostname before it
  is used, and a class name learned from the page is put in a selector only if it is a
  plain token (`[A-Za-z_][A-Za-z0-9_-]*`). The drift canary's selector proposals are held
  to the same shape before anything is written to the registry.
- **No secrets.** The extension holds no API keys, OAuth tokens, or credentials. The only
  server-side state is the feedback relay's: rate-limit counters, a delivery tally, and, from
  1.11.0, the messages users chose to send, kept 365 days in D1 with no network address
  (ADR-040). The relay's own secrets live in Cloudflare, never in the extension.

## Secrets handling

There are no secrets in this repository. Do not add API keys, tokens, or `.env` values.
`.env` is gitignored as a safety net only.

The one credential the tooling uses, the Google Chat webhook the drift canary alerts
through, lives outside the repository in `~/.config/gmail-labels-as-tabs/alerts.env`
(created mode 600 by `scripts/canary/install-canary.sh --alerts`). `notify.mjs` never prints
it, accepts only a `chat.googleapis.com` URL, and its tests run with an empty `HOME` so a
real one on the machine can never be read by a test. See ADR-028.

The Chrome Web Store upload script, [scripts/cws-upload.mjs](scripts/cws-upload.mjs), reads
its OAuth client, refresh token and publisher id from files in `~/.secrets`, and never
prints them. Which files those are is named in `~/.config/gmail-labels-as-tabs/cws.json`,
outside the repository, because the file names carry the developer account's address and
this repository is public. The drift canary is held to the same rule: it names its account
by position, never by address, and records whether labels exist, never how many.

## Build integrity

The production bundle drops all `console` calls (`drop: ['console']`) and CI verifies no
`console.log` remains in `dist/js`. This avoids leaking internal state at runtime.

## Reporting a vulnerability

Use the **Support & Feedback** page inside the extension, or write to
<support@palworks.ai>, to report a security concern privately. Do not open a public issue
with exploit details.

## Build integrity: what ships

The package contains only what the manifest declares. Two promo tiles reached users for
four versions because the copy step globbed a directory; CI now fails if `dist/icons` holds
a file `manifest.json` does not name. Anything that is not loaded by a page or named by the
manifest does not belong in the zip: it is bytes every user downloads and a reviewer has to
account for.

## Found by the 1.10.0 audit

Added 2026-12-03T09:30:26+00:00.

- **The options page loaded a web font from Google** (`fonts.googleapis.com`,
  `fonts.gstatic.com`) on every open, a request nobody turned on and none of these documents
  disclosed. Removed in 1.10.0; the page uses the system font. `test/repoConsistency.test.ts`
  now fails the build if any extension page or stylesheet loads anything from another origin,
  because the outbound-host guard read only the two scripts that make requests.
- **The `management` permission is gone.** `chrome.management.uninstallSelf()`, the only call
  that used it, needs no permission. The install prompt no longer says the extension can
  manage apps and extensions.
- **A script in the Gmail page can send this extension's page events** (`gmailTabs:standDown`,
  `gmailTabs:rerender`, `gmailTabs:tourHandover`, `gmailTabs:interceptorReady`). The worst it can
  do is hide the tab bar until Gmail is reloaded, or reopen the tour; it cannot read settings,
  write them or reach the network, because none of those paths carry data the content script
  acts on beyond a signal. Accepted: Gmail's own scripts and any other extension's injected
  scripts already run with full control of that page, and a shared secret would have to live
  where the old and new copies of the content script can both read it, which the page can too.
- **Settings stored on the page's side are not trusted to be well formed.** A malformed tab or
  rule entry is now dropped when settings are read, instead of hanging every surface that
  waited on that account.

