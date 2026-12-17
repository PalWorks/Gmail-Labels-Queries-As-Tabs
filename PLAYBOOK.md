# PLAYBOOK.md

Operational procedures for **Gmail Labels and Search Queries as Tabs**. Step-by-step
recipes for building, testing, releasing, rolling back, and troubleshooting.

Last updated: 2026-12-17T03:39:52+00:00 (v1.12.3; 1.12.4 in progress)

## Local setup

```
npm install
npm run build
```

Then load the unpacked extension in Chrome:

1. Open `chrome://extensions`.
2. Enable Developer mode (top right).
3. Click Load unpacked and select the `dist/` folder.
4. Open `https://mail.google.com`. A Gmail tab you already had open gets the tab bar too,
   without a reload: the worker starts the content script in it (ADR-025).

Use `npm run watch` to rebuild on change; click the reload icon on the extension card in
`chrome://extensions` after each rebuild. Since 1.7.3 that reload is enough on its own:
it fires `onInstalled` with `reason: 'update'`, and the worker re-injects into the Gmail
tabs you have open, so they do not need reloading by hand.

## Verification gate (run before any commit or release)

```
npx tsc --noEmit          # 0 errors
npx jest                  # all suites pass
npx jest --runInBand      # passes serially too
npx jest --coverage       # meets thresholds
npm run lint              # 0 errors
npm run build             # succeeds; then confirm no console.log in dist/js
```

Confirm `manifest.json` and `package.json` carry the same version.

## Implement a feature

1. Branch off `main`.
2. Read [AGENTS.md](AGENTS.md) and the relevant entries in [DECISIONS.md](DECISIONS.md).
3. Make the change; reuse [src/modules/tabManager.ts](src/modules/tabManager.ts) and the
   state accessors rather than duplicating logic.
4. Add or update the mirrored test under [test/](test/).
5. Update docs: [CHANGELOG.md](CHANGELOG.md) always, plus README/DATA_MODEL/DECISIONS as
   applicable.
6. Run the verification gate.
7. Commit with a Conventional Commit message and open a PR.

## Cut a release

1. Decide the new version. Bump it in **both** `manifest.json` and `package.json`.
2. Move the Unreleased notes in [CHANGELOG.md](CHANGELOG.md) under the new version and date.
3. Run the full verification gate.
4. Build the store package:
   ```
   npm run package        # produces extension.zip from a clean build
   ```
   It fails if the zip's `manifest.json` carries a version other than `package.json`'s, so a
   stale zip left at the repository root cannot be uploaded by mistake (1.10.0).
5. Re-read [STORE_LISTING.md](STORE_LISTING.md) and update the release notes, the version
   line and the pre-submission checklist. If permissions or outbound requests changed, the
   data-usage answers in the dashboard must change with them.
6. **Update the published privacy policy, in the other repository, and deploy it**, before
   uploading anything. It is at `pages/Privacy.tsx` in
   [PalWorks/Gmail-Labels-As-Tabs](https://github.com/PalWorks/Gmail-Labels-As-Tabs), it
   deploys only on manual dispatch, and CI's last step will fail if it does not name every
   outbound host and permission this build has. That page went four versions stale because
   it lives somewhere else; assume it is stale until you have read it.
7. Upload `extension.zip` to the Chrome Web Store as a draft:
   ```
   node scripts/cws-upload.mjs              # dry run: checks the zip and the store, sends nothing
   node scripts/cws-upload.mjs --confirm    # uploads the zip as a draft
   ```
   It uses the Chrome Web Store API v2 with the credentials in `~/.secrets`, under the file
   names listed in `~/.config/gmail-labels-as-tabs/cws.json` (`client`, `refreshToken`,
   `publisherId`); without that file it stops before doing anything. It refuses
   while another version is in review, when the tree has uncommitted changes, when the zip
   is older than the last commit (run `npm run package` again), and when `--confirm` and
   `--submit` are given together. The listing text, privacy tab, data usage answers
   and the YouTube video link are dashboard-only, so fix them there next. Then submit, in
   the dashboard or with `node scripts/cws-upload.mjs --submit`. Uploading never submits.
8. Tag the release in git and push the tag.
9. Dispatch CI on `main` (`gh workflow run ci.yml --ref main`). It is manual-trigger only,
   so nothing runs on the merge itself.
10. **When the store approves it**, set `LIVE_VERSION` in the website's `content/site.ts`
    and dispatch its deploy. Features, FAQ answers and changelog entries written ahead for
    the new version stay hidden on the site until then.
11. **Relay changes deploy after approval, never before**, when the live version's Settings
    page would otherwise say something untrue. For 1.11.0: the privacy page's feedback section
    first, then `cd worker && npx wrangler secret put GCHAT_WEBHOOK_URL` (piped from
    `~/.config/gmail-labels-as-tabs/alerts.env`, never printed) and `npx wrangler deploy`,
    then one test message, whose D1 row and dashboard counter key are deleted afterwards.

### Store assets and the demo video

- A logo or wording change needs no new capture: `node scripts/store-assets/build.mjs
  --compose-only` redraws the framed screenshots and promo tiles from `store-assets/raw/`.
- The video: `node scripts/store-assets/record-video.mjs --profile <dir> --account <address>`
  in an account with the demo mail the drop scene needs (store-assets/video/README.md), check
  every second of it for personal content, then `node scripts/store-assets/studio-upload.mjs`
  uploads it Unlisted through YouTube Studio in the debuggable Chrome signed in to the channel.
  Make it public in Studio, and put the link in the dashboard's "Global promo video".

## Roll back a release

- **Code:** revert the offending commits on `main` and cut a new patch release with an
  incremented version (the Chrome Web Store does not allow re-uploading an old version
  number). Never re-use a shipped version string.
- **Store:** if a bad build is live, upload a corrected higher-versioned package. Users
  auto-update; there is no per-user rollback.

## When a guard suite fails

Four suites assert things about the repository rather than about a function. Read the
failure message before changing the test: each one names the file and line, and the fix is
almost always in the code or the document it points at.

**Table P1: Guard failures and their usual fix**

| Failure | Usual fix |
|---|---|
| `htmlSinks` | Wrap the value in `escapeHtml`. Do not add user data to its allowlist |
| `contrast` colour literal | Move the value into a CSS token |
| `repoConsistency` claim | Correct the document; if the code genuinely changed, relax the claim and say so in an ADR |
| `repoConsistency` path | Fix the link, or the file moved and the doc did not follow |
| `repoConsistency` CONTEXT_MAP | Add the new module to the source map |
| `repoConsistency` dead CSS | Delete the rule |
| `repoConsistency` undisclosed host | The service worker or `senderIcons.ts` names an outbound host that SECURITY.md, the privacy page or STORE_LISTING does not. Disclose it, or remove the host |
| `repoConsistency` test count | Live documents (AUDIT, ARCHITECTURE, TESTING, README, STORE_LISTING) disagree on the total. Set them all to what `npm test` prints |
| `repoConsistency` retired site link | Something links to the Pages site deleted in v1.5.0. Use `https://palworks.github.io/Gmail-Labels-As-Tabs/` |
| `repoConsistency` `website/` exists | The duplicate marketing site came back. It belongs in the other repository |
| `repoConsistency` workflow trigger | A `push:` or `pull_request:` trigger reappeared. Actions here are manual only |
| `repoConsistency` theme boot position | An extension page loads `themeBoot.js` late or not at all, or the options page markup lost `class="theme-light"`. The script must be the first thing inside `<body>`; anywhere later and the page has already painted |
| CI: `dist/icons` undeclared | `copy-assets` swept up a file the manifest does not name. Two promo tiles shipped to users that way |
| CI: published privacy policy | The live page no longer describes this code. Fix the page in the other repository and dispatch its deploy |
| `rulesProperty` | The escaping is wrong for one of the generator's four output languages. The failure prints the seed case |
| `repoConsistency` Gmail class | A module outside `src/utils/selectors.ts` hardcoded one of Gmail's obfuscated names. Find the element by role or attribute instead, as `labelMenu.ts` does, or put the selector in the registry with a reason |

## When the drift canary fails, or says DEGRADED

The canary watches the structure Gmail must keep for the "Show as Tabs" item and for
sender icons to work. It runs daily as a systemd user timer and escalates on the
**second** consecutive failure, to the desktop, a GitHub issue and, once a webhook is
configured, Google Chat. See [scripts/canary/README.md](scripts/canary/README.md).

Set `CANARY_ACCOUNT` in `~/.config/gmail-labels-as-tabs/alerts.env` to the account, or
accounts in order of preference, it should measure. Each needs user labels. Without it the
canary measures whichever account is `/u/0` in each profile, which is how a label-less
account produced three weeks of false FAILs from 2026-10-29.

To get Google Chat alerts on a machine that runs the canary:

```
scripts/canary/install-canary.sh --alerts      # creates ~/.config/gmail-labels-as-tabs/alerts.env, mode 600
# paste the space's incoming webhook URL into GCHAT_WEBHOOK_URL in that file
scripts/canary/install-canary.sh --test-alert  # sends one test message
```

```
scripts/canary/install-canary.sh --status     # when it last ran, and what it said
tail -40 scripts/canary/canary.log            # the last few runs in full
NODE_PATH=$(npm root -g) node scripts/canary/gmail-drift-canary.mjs   # run it now
```

**Table P2: Canary failures**

| Check | What Gmail changed | What to do |
|---|---|---|
| C1 | Label rows no longer expose a name through `data-label-name`, `data-tooltip` or a `#label/` href | Add a fourth reader in `resolveLabelName`. Until then the item does not appear, which is correct behaviour, not a bug |
| C2 | Clicking a label's trigger no longer opens exactly one `[role="menu"]` | Check whether Gmail was merely slow first: the log prints how long it took. If the structure really changed, the feature disables itself and users see Gmail unchanged |
| C3 | The menu no longer holds an ordinary `[role="menuitem"]` | There is nothing to clone. Do not substitute a hand-built item: it will look foreign and will drift |
| C4 | A clone no longer renders like the item it came from | Gmail styles items by something other than the class. Investigate before shipping anything |
| OURS | Our item is missing although C1 to C4 all passed | This one is ours, not Gmail's. Start at `installLabelMenuItem()` in `content.ts` |
| HOVER | Our item no longer lights up under the pointer | Check what the run recorded for Gmail's own highlight class. If Gmail stopped adding one, the wash should have taken over, so the fault is in `discoverHoverClasses` or `fallbackHighlight` in `labelMenu.ts`, not in Gmail |
| S1 | Inbox rows are no longer `tr[role="row"]` with an id | Sender icons fall back to the learned class, then `SENDER_ROW_FALLBACK`, and record `degraded`. If S1 fails, check W1 in the same run: if the fallback still matches, users are fine for now; find the new ARIA shape and add it as the primary |
| S2 | Rows no longer carry the sender in an `email` attribute | `data-hovercard-id` is the fallback. If both are gone, the feature draws nothing, correctly. Find where the address went before adding a reader for it |
| S3 | A row's `[role="link"]` no longer has a first child for the chip | Placement falls back to the subject class, then the sender's cell. Look at the row's markup in the log before moving the primary |
| S4 | Our chips are missing, or rows changed height, while S1 to S3 held | This one is ours. Start at `scanNow()` in `senderIcons.ts`; a height change means `toolbar.css`'s chip rules no longer fit Gmail's row |
| B1 | The tab bar is no longer the next sibling of the visible inbox toolbar (`.G-atb`) in `[role="main"]`, before or after a search and back | Users see the bar below the list or not at all. Find where Gmail moved its toolbar; the anchor is `findVisibleToolbar` in `content.ts` (ADR-034) |
| D1 | With a row ticked, Gmail's "Move to" and "Labels" buttons no longer carry `jslog` 56752 and 56747, or their menus no longer name labels in `title` | A drop on a tab cannot apply a label (FAIL), or works only in English through the fallback names (DEGRADED). See `MOVE_TO_BUTTON_SELECTORS` and `LABELS_BUTTON_SELECTORS` in `selectors.ts` and ADR-037; a menu with no titled items is also recorded on the options page as `no-items` |
| R1 | Gmail's list Refresh button no longer carries `jslog` 110081 | Clicking the tab already showing finds it only by its English name (DEGRADED), or says "Already showing" instead of reloading. See `REFRESH_BUTTON_SELECTORS` in `selectors.ts` |
| D2 | Pressing a row and carrying it shows neither Gmail's drag cursor (its image, or `grabbing`) nor its "Move 1 conversation" box (`body > div.lE`) | Drops stop everywhere: each one now says "Gmail didn't start a drag" in red and records `no-drag-signal`. One sign alone is DEGRADED. See `gmailIsDragging` in `dropToTab.ts` and `DRAG_PROXY_SELECTORS` |
| D4 | A "Labels" menu item no longer has a single empty tick box, pressing it does not tick, or no single "Apply" appears | Every default drop (replace, ADR-051) fails closed in red (`no-tick-box`, `tick-mismatch`, `no-apply`); "Move it there, keep it on other tabs" in Settings still works. Measure the menu live (memory: how the replace drop drives Gmail) and update `boxOf` / `replaceInMenu` in `dropToTab.ts` |
| D3 | The ticked row has no star button (`.T-KT[role=button]`), or, in a label view, neither a single "Move to Inbox" toolbar button nor a single untitled inbox item in "Move to" by the sidebar's word for it | Drops on Starred or Inbox fail closed, in red, and record `no-star` or `no-inbox` (DEGRADED: label drops still work). See `ROW_STAR_SELECTOR`, `STAR_OFF_CLASS` and `INBOX_LINK_SELECTOR` in `selectors.ts` and ADR-048 |

**DEGRADED** (exit 5) is not a failure: everything works, but a fallback is doing the work,
or would not hold next time.

**Table P3: Canary degradations**

| Check | What it means | What to do |
|---|---|---|
| W1, W2 | A sender fallback in `src/utils/selectors.ts` no longer matches the elements ARIA found | Nothing by hand, usually: the canary wrote `selector-proposal.json` and, with `GLT_CANARY_AUTO_PR=1`, opened a pull request with the value Gmail uses today. Review the diff and merge it; it ships with the next release |
| W3 | A favicon provider no longer answers with a real icon | If only the first fails, the second is carrying it. If both fail, users with website icons on see badges, and the options page says so. Check whether Google changed the endpoint before changing `FAVICON_PROVIDERS` in `senderIcons.ts` |
| U1 | The inbox count is no longer a `.bsU` beside the link in a `.TO` sidebar row, or our inbox badge no longer equals it | Badges still read a count from inside the link or from its aria-label, so users may be fine. Find what Gmail calls the row and the count today, and update `SIDEBAR_ROW_SELECTOR` or `UNREAD_COUNT_SELECTOR` in `src/utils/selectors.ts`; see `readSidebarCount` in `unread.ts` and ADR-030 |

Two verdicts are not failures. **SKIPPED** means the canary could not reach a
signed-in Gmail and learned nothing. A **note** that Gmail took longer to open
the menu than the extension waits means our item was correctly absent.

## Troubleshooting (production symptoms)

**Table P4: Symptoms, causes and where to look**

| Symptom | Likely cause | Where to look |
|---------|--------------|---------------|
| Tab bar does not appear | Gmail's toolbar (`.G-atb`, the only anchor since ADR-034) is not on screen, or settings could not be read | The options page's "Tab bar" row says which (`no-toolbar`, `no-settings`). Then [src/content.ts](src/content.ts), [src/utils/selectors.ts](src/utils/selectors.ts), and the canary's B1 |
| Tab bar flickers or stays in an odd place next to another extension's strip | Another extension keeps moving its own element under Gmail's toolbar; the bar backs off for 30 s after six moves in three seconds | "Tab bar: Working: another extension keeps moving the tab bar" on the options page; [src/content.ts](src/content.ts) (`contendedForPlace`) |
| Dropping a conversation on a tab does nothing | Since 1.12.0 a drop always says why. If no notice appears at all, it was Gmail's first drag after the page loaded (Gmail does not start that one; nothing was carried). Otherwise read the notice: a refused tab (only labels, Inbox and Starred take a drop), another conversation ticked, a missing label (the tab now has a warning dot), or Gmail's menus changed | The notice; the options page's "Drop on a tab" row; the canary's D1 to D4; [src/modules/dropToTab.ts](src/modules/dropToTab.ts) |
| A red notice in Gmail says part of the extension is not working | A definite break was recorded once (healthNotice.ts): settings unreadable, Show as Tabs not buildable, or sender icons finding no senders. It is told again only after the part has worked in between | Its Copy diagnostics, the options page's Gmail integration card, the canary; `healthNotified` in `chrome.storage.local` holds what was told |
| "Nothing changed: Gmail didn't respond" after a drop, again and again (support report 2026-12-16) | Up to 1.12.3, a click within about a second of the drop closed Gmail's hidden menu (`menu-closed`). From 1.12.4 that drop is retried and a repeat says "a click interrupted the move" in grey. If the red notice still comes, the step Gmail did not answer is in the notice's Copy diagnostics | ADR-057; [src/modules/dropToTab.ts](src/modules/dropToTab.ts) (`applyDropTo`, `interrupted`) |
| A drop leaves Gmail's "Label as" menu on screen, or the drop notice never comes | The menu was closed before Gmail finished placing it, or by an Escape Gmail ignores (both fixed in 1.11.0, ADR-043); `menu-closed` or `menu-stuck` on the options page | [src/modules/dropToTab.ts](src/modules/dropToTab.ts) (`settle`, `closeMenu`), [src/modules/dropToast.ts](src/modules/dropToast.ts), the `glt-dropping` rule in [src/ui/toolbar.css](src/ui/toolbar.css) |
| Feedback sent but not arriving | From 1.11.0 the relay posts to Google Chat; the `GCHAT_WEBHOOK_URL` secret is missing or wrong (email is then the fallback), or both channels failed and only the D1 row has it | The D1 row's `delivered` column (`npx wrangler d1 execute palworks-feedback --remote ...`, see [worker/README.md](worker/README.md)) |
| Unread counts missing or different from Gmail's | Gmail's sidebar markup changed (`.TO` row, `.bsU` count; the canary's U1 says so), the label is hidden from the sidebar and its feed name is wrong, or a live XHR count was applied to a view the sidebar lists | [src/modules/unread.ts](src/modules/unread.ts) (`findSidebarLink`, `readSidebarCount`, `feedNameForLabel`), [src/utils/selectors.ts](src/utils/selectors.ts), [src/xhrInterceptor.ts](src/xhrInterceptor.ts) |
| Settings open on the wrong account | The `?account=` in the options page address names an account not stored here, so it falls back to the first | [src/options.ts](src/options.ts) (`requestedAccount`), [src/background.ts](src/background.ts) (`openOptionsPage`) |
| Theme not propagating across accounts | `storage.local` change listener not firing | [src/content.ts](src/content.ts), [src/utils/storage.ts](src/utils/storage.ts) |
| Rules missing for a tab | Tab has no resolvable Gmail label (hash tab) | [src/modules/rules.ts](src/modules/rules.ts) |
| Build ships console output | esbuild `drop` not applied | [build.js](build.js) |
| "Show as Tabs" missing from a label menu | Gmail did not open a menu within the wait, or gave nothing to clone | The options page says which, under Gmail integration. Then [src/modules/labelMenu.ts](src/modules/labelMenu.ts) |
| Sender icons missing | The feature is off (it is off by default), or Gmail's rows changed | The options page's Gmail integration row says which, including "working, on a fallback". Then [src/modules/senderIcons.ts](src/modules/senderIcons.ts) |
| Sender icons show letters but never logos | "Load website icons" is off, or the browser or another extension blocks Google's icon host | The integration row reads "Working, without website icons" when every host failed; fetching pauses for ten minutes after five failures in a row |

## CI

**Nothing runs automatically.** [.github/workflows/ci.yml](.github/workflows/) is
`workflow_dispatch` only, so a push and a merge run nothing; dispatch it yourself:

```
gh workflow run ci.yml --ref main -f ref_note="why this run"
```

It runs the suite twice (parallel, then serially to catch order and timing flakes), lints,
typechecks the worker, builds, and then checks the artefact: no `console.log` in
`dist/js`, version parity, no `@ts-ignore`, the required files present, no file in
`dist/icons` the manifest does not declare, and the zip under 5MB. Its last step fetches
the **published privacy policy** and fails if it no longer describes this code.

The marketing site is a different repository and also deploys by hand:

```
gh workflow run deploy.yml --repo PalWorks/Gmail-Labels-As-Tabs --ref main -f ref_note="why this deploy"
```

A change to the privacy policy is not live, and must not be described as live, until that
has run.
