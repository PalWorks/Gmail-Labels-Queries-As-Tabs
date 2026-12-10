// SPDX-License-Identifier: AGPL-3.0-only
/**
 * tabBarLayout.ts
 *
 * What the tab bar does when its tabs do not fit on one row (1.12.3, ADR-055):
 * wrap onto more rows (the default, the bar as it always was); wrap with + and
 * the gear kept at the right end of the first row; or one row that scrolls
 * sideways, with arrows. Kept apart from storage.ts, like dropAction.ts, so the
 * pages and the content script can read a layout where tests stand in for
 * storage.
 */

/** Every layout, in the order Settings lists them. */
export const TAB_BAR_LAYOUTS = ['wrap', 'pinned', 'scroll'] as const;
export type TabBarLayout = (typeof TAB_BAR_LAYOUTS)[number];

/** A stored or chosen layout read safely: anything that is not one of the three reads as "wrap". */
export function tabBarLayoutOf(value: unknown): TabBarLayout {
    return (TAB_BAR_LAYOUTS as readonly unknown[]).includes(value) ? (value as TabBarLayout) : 'wrap';
}
