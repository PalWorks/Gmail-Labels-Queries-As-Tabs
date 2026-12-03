// SPDX-License-Identifier: AGPL-3.0-only
/**
 * gmailMenus.ts
 *
 * Which of Gmail's `[role="menu"]` elements are open menus.
 *
 * Visible is not enough. Gmail's Quick settings panel (the gear at the top
 * right) is itself a `[role="menu"]`: measured on 2026-12-03, it stays laid
 * out at 320 by 880 pixels for as long as the panel is open, and holds 17
 * buttons and no menu item. Taken at face value it is "the open menu", so
 * with the panel open the label menu got no "Show as Tabs" item (the panel
 * was picked and had nothing to copy) and a drop on a tab would have read
 * Gmail's menu as never closing.
 *
 * So an open menu is one that is laid out and holds at least one laid out
 * item of a menu-item role.
 */

const ITEM_SELECTOR = '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]';

function laidOut(el: Element): boolean {
    return el.getBoundingClientRect().height > 0;
}

/** Gmail's open menus, in document order. Panels that only call themselves a menu are left out. */
export function openGmailMenus(): HTMLElement[] {
    return Array.from(document.querySelectorAll<HTMLElement>('[role="menu"]')).filter(
        (menu) => laidOut(menu) && Array.from(menu.querySelectorAll(ITEM_SELECTOR)).some(laidOut)
    );
}
