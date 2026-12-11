# CONTEXT_MAP.md

Where knowledge lives in this repository. Use this to decide which file to read for a
given question instead of scanning the whole tree.

Last updated: 2026-12-11T05:58:37+00:00 (v1.12.3)

## Documentation index

**Table M1: Which document answers which question**

| Question | Read |
|----------|------|
| What is this and how do I run it? | [README.md](README.md) |
| How is the system designed? | [ARCHITECTURE.md](ARCHITECTURE.md) |
| How should an agent behave here? | [AGENTS.md](AGENTS.md) ([CLAUDE.md](CLAUDE.md) points there) |
| What do the domain terms mean? | [DOMAIN.md](DOMAIN.md) |
| What is the storage schema? | [DATA_MODEL.md](DATA_MODEL.md) |
| Why is the code shaped this way? | [DECISIONS.md](DECISIONS.md) |
| How do I build, test, release, roll back? | [PLAYBOOK.md](PLAYBOOK.md) |
| How do I test and what are the thresholds? | [TESTING.md](TESTING.md) |
| What are the privacy and security rules? | [SECURITY.md](SECURITY.md) |
| How do I contribute? | [CONTRIBUTING.md](CONTRIBUTING.md) |
| What changed and when? | [CHANGELOG.md](CHANGELOG.md) |
| Deep repository audit and risk areas (historical; the 1.9.0 audit's fixes are in CHANGELOG) | [AUDIT.md](AUDIT.md) |
| Under what licence, and how to get a commercial one? | [LICENSE](LICENSE) (AGPL-3.0), [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md), and the contribution terms in [CONTRIBUTING.md](CONTRIBUTING.md) |
| How does the daily drift canary work, and which account does it measure? | [scripts/canary/README.md](scripts/canary/README.md) |
| How does the feedback relay work? | [worker/README.md](worker/README.md) |
| Why does a badge show Gmail's sidebar count? | [DECISIONS.md](DECISIONS.md) ADR-030 |
| Where is the marketing site and the published privacy policy? | Another repository: [PalWorks/Gmail-Labels-As-Tabs](https://github.com/PalWorks/Gmail-Labels-As-Tabs). See ADR-016 and [SECURITY.md](SECURITY.md) |
| What goes in the Web Store listing, and what is still to do? | [STORE_LISTING.md](STORE_LISTING.md) |
| Where do the store screenshots come from? | [store-assets/README.md](store-assets/README.md) |
| Where is the product video, and how is it recorded and uploaded? | [store-assets/video/README.md](store-assets/video/README.md) |
| What happened to InboxSDK? | [DECISIONS.md](DECISIONS.md) ADR-021, [AUDIT.md](AUDIT.md) section 7 |
| Why does the color palette look like this? | [test/contrast.test.ts](test/contrast.test.ts) |
| Why can I not put a hex value in a .ts file? | [test/contrast.test.ts](test/contrast.test.ts) |
| Why did my innerHTML change fail CI? | [test/htmlSinks.test.ts](test/htmlSinks.test.ts) |
| Why did my doc edit fail CI? | [test/repoConsistency.test.ts](test/repoConsistency.test.ts) |
| How are concurrent settings writes handled? | [test/settingsOps.test.ts](test/settingsOps.test.ts), ADR-013 |
| Is the generated Apps Script safe for odd label names? | [test/rulesProperty.test.ts](test/rulesProperty.test.ts) |
| V1.5 hardening plan and what was deliberately not done | [.planning/V1.5-HARDENING-PLAN.md](.planning/V1.5-HARDENING-PLAN.md) |
| Historical implementation plan | [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) |
| Post-review improvements plan | [.planning/IMPROVEMENTS-PLAN.md](.planning/IMPROVEMENTS-PLAN.md) |

## Source code map

**Table M2: Where each concern lives in the source**

| Concern | File |
|---------|------|
| Content-script entry, injection lifecycle, storage listeners | [src/content.ts](src/content.ts) |
| MAIN-world XHR interception for unread counts | [src/xhrInterceptor.ts](src/xhrInterceptor.ts) |
| Service worker: the single settings writer, install, update and re-enable adoption of open Gmail tabs, welcome page, downloads, options page, tour, uninstall URL | [src/background.ts](src/background.ts) |
| Options page logic (account selector, theme, rules, import/export; the saved note after each stored change, ADR-056) | [src/options.ts](src/options.ts) |
| Onboarding page logic | [src/welcome.ts](src/welcome.ts) |
| Onboarding copy and the miniature's data | [src/modules/onboarding/wizardContent.ts](src/modules/onboarding/wizardContent.ts) |
| The onboarding wizard: narration plus a working miniature | [src/modules/onboarding/wizardView.ts](src/modules/onboarding/wizardView.ts) |
| The tour as a modal over Gmail | [src/modules/onboarding/onboardingModal.ts](src/modules/onboarding/onboardingModal.ts) |
| The tour as a standalone page, for a browser with no Gmail open | [src/welcome.ts](src/welcome.ts) |
| The toolbar icon's menu | [src/popup.ts](src/popup.ts) |
| Message names shared between surfaces, so a name drags no implementation | [src/modules/messages.ts](src/modules/messages.ts) |
| Typed storage access + migrations + global theme; the one write path, with its per-account lock for local writes (ADR-013, ADR-053) | [src/utils/storage.ts](src/utils/storage.ts) |
| Export / import serialization | [src/utils/importExport.ts](src/utils/importExport.ts) |
| Gmail DOM selectors, including the two sender icon fallbacks the drift canary refreshes | [src/utils/selectors.ts](src/utils/selectors.ts) |
| Shared module state + accessors | [src/modules/state.ts](src/modules/state.ts) |
| Detecting that this content script was orphaned by an extension update | [src/modules/extensionContext.ts](src/modules/extensionContext.ts) |
| The "reload Gmail" notice every modal shows once orphaned, and the notice for a save that failed (settings full, or any other write error) | [src/modules/modals/contextNotice.ts](src/modules/modals/contextNotice.ts) |
| Shared modal dialog accessibility: role, focus trap, focus return, key isolation | [src/modules/modals/dialogA11y.ts](src/modules/modals/dialogA11y.ts) |
| How the copy of the content script already in a tab stands down when a newer copy arrives (the injection itself is `adoptOpenGmailTabs` in background.ts) | [src/modules/handover.ts](src/modules/handover.ts) |
| Tab bar rendering, dropdowns, keyboard/aria; the two layouts' parts (ADR-055) | [src/modules/tabs.ts](src/modules/tabs.ts) |
| The one-line layout's row: arrows, fades, unread dots, keeping the open tab in view, mouse drag, scrolling while a Gmail drag rests on an arrow, and where a drop may land (ADR-055) | [src/modules/tabStrip.ts](src/modules/tabStrip.ts) |
| What the bar does when tabs do not fit: the two layouts, read safely (ADR-055) | [src/utils/tabBarLayout.ts](src/utils/tabBarLayout.ts) |
| Unread counts: Gmail's own sidebar first, the Atom feed for labels it hides, read again after Gmail changes mail, only under the account's own path (ADR-030, ADR-052, ADR-053) | [src/modules/unread.ts](src/modules/unread.ts) |
| The rating ask at the end of the tab bar, after a week and 30 tab clicks, and once at the third successful moment (ADR-042) | [src/modules/ratingNudge.ts](src/modules/ratingNudge.ts) |
| "Sender icons are on" with Got it, Turn off and a close cross at the end of the tab bar, on the first two Gmail visits (ADR-045) | [src/modules/senderIconsChip.ts](src/modules/senderIconsChip.ts) |
| Decoding a Gmail hash segment (`+` before escapes, never throws), and opening an advanced search link as the search it ran (ADR-035) | [src/utils/gmailHash.ts](src/utils/gmailHash.ts) |
| Which `[role="menu"]` elements are open menus, leaving out Gmail's Quick settings panel (which calls itself a menu but holds no menu item) | [src/utils/gmailMenus.ts](src/utils/gmailMenus.ts) |
| The uninstall page's reply address: checking it is an address and putting it after `#` (ADR-039) | [src/utils/uninstallUrl.ts](src/utils/uninstallUrl.ts) |
| Apps Script generation from rules, and the `installDailyCleanup` / `removeDailyCleanup` functions that schedule it (ADR-041) | [src/modules/rules.ts](src/modules/rules.ts) |
| Shared add-tab parsing + managed list behavior | [src/modules/tabManager.ts](src/modules/tabManager.ts) |
| Drag-and-drop reordering | [src/modules/dragdrop.ts](src/modules/dragdrop.ts) |
| Theme resolution: Gmail's own theme, not the OS; the bar copying the colour Gmail paints behind it (ADR-036) | [src/modules/theme.ts](src/modules/theme.ts) |
| Why an extension page opens in the right colour on its first frame | [src/modules/themeMirror.ts](src/modules/themeMirror.ts) |
| Whether the Gmail integrations (tab bar, label menu item, drop on a tab, sender icons) are working, and how a user reports that they are not | [src/modules/health.ts](src/modules/health.ts) |
| How "Show as Tabs" gets into Gmail's own label menu without hardcoding a Gmail class | [src/modules/labelMenu.ts](src/modules/labelMenu.ts) |
| Conversations dropped on a tab: the label through Gmail's own menus, off the other tabs by default (ADR-037, ADR-051) | [src/modules/dropToTab.ts](src/modules/dropToTab.ts) |
| What a drop on a tab says: green done, grey nothing changed, red failed or refused (ADR-043, ADR-049) | [src/modules/dropToast.ts](src/modules/dropToast.ts) |
| The first drop's longer notice: what happened and how to change it, with an Open Settings button, once per device (ADR-051) | [src/modules/dropTip.ts](src/modules/dropTip.ts) |
| Which drop setting to act on, from any settings object (ADR-051) | [src/utils/dropAction.ts](src/utils/dropAction.ts) |
| The one notice every surface uses instead of a browser pop-up: green, grey or red, with a close cross and an optional action (ADR-049) | [src/modules/notice.ts](src/modules/notice.ts) |
| A definite break in Gmail said once in Gmail itself, with Copy diagnostics (ADR-049) | [src/modules/healthNotice.ts](src/modules/healthNotice.ts) |
| Label tabs a drop found missing in Gmail, marked on the bar until reload (ADR-049) | [src/modules/missingLabels.ts](src/modules/missingLabels.ts) |
| A tab set: the small text format an AI assistant or a person writes, read and checked, and the tabs it adds (ADR-050) | [src/modules/tabSet.ts](src/modules/tabSet.ts) |
| "Paste a tab set": paste, preview, Add; shared by Settings and Gmail (ADR-050) | [src/modules/tabSetForm.ts](src/modules/tabSetForm.ts) |
| The tab set form as a dialog over Gmail, opened from Configure tabs | [src/modules/modals/tabSetModal.ts](src/modules/modals/tabSetModal.ts) |
| Alt+Shift+1 to 9 opening the first nine tabs, and never while typing (1.12.0) | [src/modules/shortcuts.ts](src/modules/shortcuts.ts) |
| Starter tabs: the packs, the tidy-up tabs and what a choice adds (1.12.0) | [src/modules/starterTabs.ts](src/modules/starterTabs.ts) |
| The starter tabs chooser, drawn over Gmail and on the options page (1.12.0) | [src/modules/starterPicker.ts](src/modules/starterPicker.ts) |
| The starter tabs dialog over Gmail, with the user's own labels from the sidebar (1.12.0) | [src/modules/modals/starterModal.ts](src/modules/modals/starterModal.ts) |
| Sender icons in the inbox list: ARIA first, a fallback behind every step, opt-in website icons | [src/modules/senderIcons.ts](src/modules/senderIcons.ts) |
| From a sender's address to the organisation's domain (`email.mashreq.com` → `mashreq.com`) | [src/utils/domain.ts](src/utils/domain.ts) |
| The script that stamps that theme before any content is parsed | [src/themeBoot.ts](src/themeBoot.ts) |
| Tab color palette tokens and validation | [src/utils/colors.ts](src/utils/colors.ts) |
| Shared accessible color swatch picker | [src/modules/colorPicker.ts](src/modules/colorPicker.ts) |
| One-click automation rule presets (feature-flagged) | [src/modules/ruleTemplates.ts](src/modules/ruleTemplates.ts) |
| In-product feedback: validation, diagnostics, submit | [src/modules/feedback.ts](src/modules/feedback.ts) |
| Shared tab list rendering + HTML escaping | [src/utils/tabListRenderer.ts](src/utils/tabListRenderer.ts) |
| Modal dialogs: barrel export | [src/modules/modals/index.ts](src/modules/modals/index.ts) |
| Modal: in-Gmail settings overlay | [src/modules/modals/settingsModal.ts](src/modules/modals/settingsModal.ts) |
| Modal: edit a tab's title, value and colour | [src/modules/modals/editModal.ts](src/modules/modals/editModal.ts) |
| Modal: confirm removing a tab | [src/modules/modals/deleteModal.ts](src/modules/modals/deleteModal.ts) |
| Modal: pin the current Gmail view as a tab | [src/modules/modals/pinModal.ts](src/modules/modals/pinModal.ts) |
| Modal: import a config file | [src/modules/modals/importModal.ts](src/modules/modals/importModal.ts) |
| Modal: uninstall confirmation | [src/modules/modals/uninstallModal.ts](src/modules/modals/uninstallModal.ts) |
| In-Gmail toolbar + modal styles | [src/ui/toolbar.css](src/ui/toolbar.css) |
| Options page styles | [src/options.css](src/options.css) |
| Toolbar popup styles | [src/popup.css](src/popup.css) |
| The tour's styles, over Gmail and on the welcome page | [src/ui/onboarding.css](src/ui/onboarding.css) |
| Onboarding page styles | [src/welcome.css](src/welcome.css) |

## Build and CI map

**Table M3: Build, CI and tooling files**

| Concern | File |
|---------|------|
| esbuild build script (7 entry points) | [build.js](build.js) |
| npm scripts (build, watch, lint, test, package) | [package.json](package.json) |
| Jest config + coverage thresholds | [jest.config.js](jest.config.js) |
| TypeScript config | [tsconfig.json](tsconfig.json) |
| ESLint / Prettier config | [.eslintrc.json](.eslintrc.json), [.prettierrc](.prettierrc) |
| MV3 manifest | [manifest.json](manifest.json) |
| Feedback relay Worker (holds the keys) | [worker/](worker/) |
| Where a feedback message goes: Google Chat first, email fallback, kept 365 days in D1 (ADR-040) | [worker/src/deliver.ts](worker/src/deliver.ts), [worker/schema/feedback.sql](worker/schema/feedback.sql) |
| Rendered-pixel contrast audit (manual) | [scripts/contrast-audit.mjs](scripts/contrast-audit.mjs) |
| Every surface at twelve screen sizes, 360px to 3840px (manual, after any visual change, ADR-047) | [scripts/responsive-audit.mjs](scripts/responsive-audit.mjs), drawing Gmail's surfaces with [scripts/responsive/harness.ts](scripts/responsive/harness.ts) |
| The plan for the tab bar layouts, with its engineering review, the 1.12.3 pre-release review and what waits for 1.12.4 (ADR-055) | [.planning/PLAN-1.12.3-tab-bar-layouts.md](.planning/PLAN-1.12.3-tab-bar-layouts.md) |
| The plan for no silent dead ends (1.12.0) | [.planning/PLAN-1.12-no-silent-failures.md](.planning/PLAN-1.12-no-silent-failures.md) |
| Should agents get a CLI? The analysis, and the tab-set plan chosen instead (ADR-050) | [.planning/PLAN-1.12.1-agent-friendly-import.md](.planning/PLAN-1.12.1-agent-friendly-import.md) |
| Store screenshots and tiles, from the real extension | [scripts/store-assets/build.mjs](scripts/store-assets/build.mjs) |
| Product video recorder, and its title and end cards | [scripts/store-assets/record-video.mjs](scripts/store-assets/record-video.mjs), [scripts/store-assets/cards.html](scripts/store-assets/cards.html) |
| YouTube uploader for the product video: Studio in a signed-in Chrome (Unlisted), or the API | [scripts/store-assets/studio-upload.mjs](scripts/store-assets/studio-upload.mjs), [scripts/store-assets/youtube-upload.mjs](scripts/store-assets/youtube-upload.mjs) |
| Redraw the store screenshots and tiles from existing captures (a logo or wording change) | `node scripts/store-assets/build.mjs --compose-only` |
| The logo's sources | [store-assets/logo/](store-assets/logo/) |
| Draft upload to the Chrome Web Store (dry run unless `--confirm`; `--submit` is a separate run); credential file names come from `~/.config/gmail-labels-as-tabs/cws.json` | [scripts/cws-upload.mjs](scripts/cws-upload.mjs) |
| Daily Gmail drift canary, its alerts and account choice | [scripts/canary/](scripts/canary/README.md) |
| CI, manual dispatch only | [.github/workflows/](.github/workflows/) |
| Chrome i18n strings | [_locales/en/messages.json](_locales/en/messages.json) |

## Tests map

Each source module has a mirrored spec under [test/](test/) (for example
[src/modules/tabs.ts](src/modules/tabs.ts) is covered by
[test/tabs.test.ts](test/tabs.test.ts)). See [TESTING.md](TESTING.md).
