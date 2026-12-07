// SPDX-License-Identifier: AGPL-3.0-only
/**
 * selectors.ts
 *
 * Centralized registry of Gmail-specific CSS selectors.
 * Keeping all DOM selectors in one file makes it easy to update
 * them when Gmail changes its class names.
 */

/**
 * Gmail's toolbar (Refresh, More, the page count). The tab bar goes directly
 * under the visible one.
 *
 * There used to be a second candidate, `.aeF > div:first-child`, tried when no
 * toolbar was visible. Measured 2026-12-03, that element is the whole mail
 * view (839px tall, holding `[role="main"]`), so a bar placed after it lands
 * below the message list, or off screen when the list fills the window. The
 * fast path in content.ts then kept it there, because the element still
 * matched this list, until the page was reloaded. A user reported both
 * symptoms on 2026-12-02. With no toolbar on screen the bar now waits for one.
 */
export const TOOLBAR_SELECTORS = ['.G-atb'];

/**
 * The count Gmail shows on a sidebar row (Inbox, Drafts, a label). It sits
 * beside the row's link, not inside it: measured 2026-11-26, a label row is
 * `.TO > .TN > .aio > (span > a) + .bsU`.
 */
export const UNREAD_COUNT_SELECTOR = '.bsU';

/** One row of Gmail's left sidebar, holding a link and, beside it, its count. */
export const SIDEBAR_ROW_SELECTOR = '.TO';

/**
 * Links in Gmail's left sidebar, system views and labels alike. The label list
 * is no longer inside `[role="navigation"]` (found 2026-11-22), so the row
 * container comes first and the navigation landmark is the fallback.
 */
export const SIDEBAR_LINK_SELECTORS = ['.aim a[href*="#"]', '[role="navigation"] a[href*="#"]'];

/** Main content area (used for dark mode background detection) */
export const MAIN_CONTENT_SELECTOR = '.nH';

/** Links pointing to Gmail label views */
export const LABEL_LINK_SELECTOR = 'a[href*="#label/"]';

/**
 * Sender icons: the fallbacks behind the ARIA anchors in senderIcons.ts.
 *
 * Neither is the first thing tried. Rows are found by `tr[role="row"]` inside
 * `[role="main"]` and the subject by the row's `[role="link"]`; these are what
 * Gmail called the same elements on 2026-09-29 (43 of 43 rows matched both
 * ways), kept for the day an ARIA attribute goes missing while the markup
 * stays. The drift canary checks both against the live page every day and
 * proposes a new value here when one stops matching.
 */
export const SENDER_ROW_FALLBACK = 'tr.zA';
export const SENDER_SUBJECT_FALLBACK = '.xT';

/**
 * Gmail's "Move to" and "Labels" toolbar buttons, used to apply a label when
 * conversations are dropped on a tab (ADR-037). The first selector is the
 * visual-element id Gmail logs for the button, the same in every language
 * (measured 2026-12-03: 56752 and 56747); the second is the English name,
 * a fallback that is recorded as degraded when it is the one that matched.
 */
export const MOVE_TO_BUTTON_SELECTORS = ['[role="button"][jslog^="56752;"]', '[role="button"][aria-label="Move to"]'];
export const LABELS_BUTTON_SELECTORS = ['[role="button"][jslog^="56747;"]', '[role="button"][aria-label="Labels"]'];
/**
 * Gmail's "Archive" toolbar button, pressed after the label when a drop from an
 * inbox category tab moves the conversation (1.12.0). Measured 2026-12-07: jslog 46743.
 */
/**
 * The box Gmail puts on <body> under the pointer while it carries conversations
 * ("Move 1 conversation"), present from press to release. Measured 2026-12-07.
 * A second sign of Gmail's drag beside the page cursor, since Gmail rolls its
 * changes out gradually and the two need not change together.
 */
export const DRAG_PROXY_SELECTORS = ['body > div.lE'];

export const ARCHIVE_BUTTON_SELECTORS = ['[role="button"][jslog^="46743;"]', '[role="button"][aria-label="Archive"]'];

/**
 * Gmail's list "Refresh" button, pressed when the tab already showing is
 * clicked again, as a click on the current label in Gmail's sidebar reloads
 * the list (1.12.1). Measured 2026-12-07: jslog 110081, in `.G-atb`.
 */
export const REFRESH_BUTTON_SELECTORS = ['[role="button"][jslog^="110081;"]', '[role="button"][aria-label="Refresh"]'];

/**
 * A drop on the Starred tab presses the row's own star (1.12.0, ADR-048).
 * Measured 2026-12-07: `span.T-KT[role=button]`, which carries `aXw` while not
 * starred and loses it when starred, whatever the language.
 */
export const ROW_STAR_SELECTOR = '.T-KT[role="button"]';
export const STAR_OFF_CLASS = 'aXw';

/**
 * Gmail's own sidebar link to the inbox, read for the inbox's name in the
 * user's language (a drop on the Inbox tab looks for that name in "Move to").
 */
export const INBOX_LINK_SELECTOR = '.aim a[href$="#inbox"], [role="navigation"] a[href$="#inbox"]';
