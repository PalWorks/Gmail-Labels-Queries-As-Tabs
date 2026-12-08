// SPDX-License-Identifier: AGPL-3.0-only
/**
 * dropAction.ts
 *
 * The drop setting to act on, read from whatever settings object a surface
 * holds (1.12.1). Anything unknown is the default, "replace". Kept apart from
 * storage.ts so the pages and the content script can use it where tests
 * stand in for storage.
 */

import type { DropAction, Settings } from './storage';

export function dropActionOf(settings: Pick<Settings, 'dropAction'> | null | undefined): DropAction {
    const a = settings?.dropAction;
    return a === 'move' || a === 'label' ? a : 'replace';
}
