// SPDX-License-Identifier: AGPL-3.0-only
/**
 * uninstallUrl.ts
 *
 * The page Chrome opens after the extension is removed, and the reply address
 * it carries so that page's optional email field is already filled in
 * (owner's decision, 2026-12-03).
 *
 * The address goes after `#`, never in the query: a browser does not send the
 * part after `#` to the server, so it never reaches GitHub Pages' logs. The
 * page reads it and strips it from the address bar before its analytics
 * script loads (website repo, index.html). It is the Gmail account the user
 * last had on screen, and the field stays optional: the user can clear it.
 */

/** Where the last-seen account is kept, so a restarted worker sets the same URL. */
export const UNINSTALL_ADDRESS_KEY = 'uninstallReplyAddress';

/** A plausible email address, short enough to be one. Anything else is not sent. */
export function isReplyAddress(value: unknown): value is string {
    return typeof value === 'string' && value.length <= 254 && /^[^\s@#&?/]+@[^\s@#&?/]+\.[^\s@#&?/]+$/.test(value);
}

/**
 * The uninstall page, with the reply address after `#` when there is one.
 * The page itself is named in background.ts, where the outbound-host
 * disclosure test looks for it.
 */
export function withReplyAddress(pageUrl: string, address?: string | null): string {
    return isReplyAddress(address) ? `${pageUrl}#e=${encodeURIComponent(address)}` : pageUrl;
}
