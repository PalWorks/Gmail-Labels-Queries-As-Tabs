// SPDX-License-Identifier: AGPL-3.0-only
/**
 * The one notice (src/modules/notice.ts), read the way a user sees it.
 *
 * A red notice carries its words at once; green and grey ones get them a frame
 * later (so screen readers announce them), so `shownNotice` waits that frame.
 */

export interface ShownNotice {
    text: string;
    kind: 'ok' | 'info' | 'error' | null;
}

export function noticeNow(): ShownNotice | null {
    const el = document.getElementById('glt-drop-toast');
    if (!el) return null;
    const kind = (['ok', 'info', 'error'] as const).find((k) => el.classList.contains(`glt-drop-toast-${k}`)) ?? null;
    return { text: el.querySelector('.glt-drop-toast-text')?.textContent ?? '', kind };
}

/** The notice after its words have arrived. Real timers only. */
export async function shownNotice(): Promise<ShownNotice | null> {
    await new Promise((r) => setTimeout(r, 40));
    return noticeNow();
}
