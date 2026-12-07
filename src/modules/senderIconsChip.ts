// SPDX-License-Identifier: AGPL-3.0-only
/**
 * senderIconsChip.ts
 *
 * "Sender icons are on", with Got it, Turn off and a close cross, at the end of the tab bar
 * (1.12.0, owner's decision 2026-12-07, ADR-045). Sender icons became on by
 * default; this is where someone who would rather not have them says so in
 * one click, without hunting through Settings.
 *
 * When: on the first SENDER_CHIP_MAX_VISITS Gmail page loads after sender
 * icons came on by default, and only while they are on and the user has not
 * made a sender icon choice anywhere (Settings, the tour, here). Either
 * button ends it for good.
 *
 * State lives in chrome.storage.local, on this device only. Nothing leaves
 * the browser.
 */

import { Settings } from '../utils/storage';
import { isExtensionContextAlive } from './extensionContext';
import { reportSettingsWriteFailure } from './modals/contextNotice';

export const SENDER_CHIP_STORAGE_KEY = 'senderIconsChip';
/** How many Gmail page loads it is shown on before it stops asking. */
export const SENDER_CHIP_MAX_VISITS = 2;

export interface SenderChipState {
    /** Page loads it has been shown on. */
    visits: number;
    /** Answered (Got it or Turn off) or closed with the cross. */
    done: boolean;
}

export function freshChipState(): SenderChipState {
    return { visits: 0, done: false };
}

/** Accept only a well-formed record; anything else starts over rather than throw. */
export function parseChipState(raw: unknown): SenderChipState {
    if (!raw || typeof raw !== 'object') return freshChipState();
    const r = raw as Record<string, unknown>;
    const visits = typeof r.visits === 'number' && Number.isFinite(r.visits) && r.visits >= 0 ? r.visits : 0;
    return { visits, done: r.done === true };
}

/** Whether these settings are ones the chip is about: icons on, by default, never chosen. */
export function chipApplies(settings: Settings | null): boolean {
    return !!settings && settings.senderIcons === true && settings.senderIconsChoice !== true;
}

/** Whether this page load should start showing the chip. Pure. */
export function startsShowing(state: SenderChipState, settings: Settings | null): boolean {
    return !state.done && state.visits < SENDER_CHIP_MAX_VISITS && chipApplies(settings);
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

let cached: SenderChipState | null = null;
/** Decided once per page load, on the first render with settings. */
let thisLoad: 'undecided' | 'show' | 'hide' = 'undecided';
let onChange: (() => void) | null = null;
let listening = false;

function storageAvailable(): boolean {
    try {
        return typeof chrome !== 'undefined' && !!chrome.storage?.local && !!chrome.runtime?.id;
    } catch {
        return false;
    }
}

async function read(): Promise<SenderChipState> {
    if (!storageAvailable()) return cached ?? freshChipState();
    try {
        const items = await chrome.storage.local.get(SENDER_CHIP_STORAGE_KEY);
        return parseChipState(items?.[SENDER_CHIP_STORAGE_KEY]);
    } catch {
        return cached ?? freshChipState();
    }
}

let queue: Promise<void> = Promise.resolve();
function update(change: (s: SenderChipState) => SenderChipState): Promise<void> {
    const run = queue.then(async () => {
        const next = change(await read());
        cached = next;
        if (!storageAvailable()) return;
        try {
            await chrome.storage.local.set({ [SENDER_CHIP_STORAGE_KEY]: next });
        } catch {
            /* a lost write only means asking once more than planned */
        }
    });
    queue = run.catch(() => undefined);
    return run;
}

/** Load the state once and remember how to redraw the bar. Safe to call more than once. */
export async function initSenderIconsChip(redraw: () => void): Promise<void> {
    onChange = redraw;
    cached = await read();
    if (!listening && storageAvailable() && chrome.storage.onChanged) {
        listening = true;
        // An answer in one Gmail tab takes the chip away in all of them.
        chrome.storage.onChanged.addListener((changes, area) => {
            if (area !== 'local' || !(SENDER_CHIP_STORAGE_KEY in changes)) return;
            const wasDone = cached?.done;
            cached = parseChipState(changes[SENDER_CHIP_STORAGE_KEY].newValue);
            if (cached.done && !wasDone) onChange?.();
        });
    }
    redraw();
}

/**
 * True when the bar should show the chip now. Synchronous, for renderTabs.
 * The first call with settings decides this page load, and counts it.
 */
export function senderIconsChipDue(settings: Settings | null): boolean {
    if (!cached || !settings) return false;
    if (thisLoad === 'undecided') {
        thisLoad = startsShowing(cached, settings) ? 'show' : 'hide';
        if (thisLoad === 'show') void update((s) => ({ ...s, visits: s.visits + 1 }));
    }
    return thisLoad === 'show' && !cached.done && chipApplies(settings);
}

/** Test-only reset of module state. */
export function resetSenderIconsChipForTests(): void {
    cached = null;
    thisLoad = 'undecided';
    onChange = null;
    listening = false;
    queue = Promise.resolve();
}

// ---------------------------------------------------------------------------
// The element
// ---------------------------------------------------------------------------

export interface SenderChipActions {
    /** Save the answer to this account's settings. */
    save(prefs: Pick<Settings, 'senderIcons'>): Promise<void>;
    /** Say what happened, briefly. */
    notify(message: string, ok: boolean): void;
}

/**
 * End the chip. With `prefs`, the answer is saved first (Got it, Turn off);
 * without, the cross only puts the chip away and changes no setting.
 * Only Turn off says anything: the other two change nothing on screen.
 */
async function answer(prefs: { senderIcons: boolean } | null, actions: SenderChipActions): Promise<void> {
    if (!isExtensionContextAlive()) {
        reportSettingsWriteFailure(new Error('Extension context invalidated.'));
        return;
    }
    const hadFocus = document.activeElement?.closest('.sender-chip') != null;
    if (prefs) {
        try {
            await actions.save(prefs);
        } catch (e) {
            reportSettingsWriteFailure(e);
            return;
        }
    }
    await update((s) => ({ ...s, done: true }));
    if (prefs && !prefs.senderIcons) actions.notify('Sender icons off. Turn them on in Settings.', true);
    onChange?.();
    if (hadFocus && (!document.activeElement || document.activeElement === document.body)) {
        document.querySelector<HTMLElement>('#gmail-labels-as-tabs-bar .tab-name')?.focus();
    }
}

/** The chip, as it sits at the end of the bar: two plain-text buttons and a close cross. */
export function createSenderIconsChip(actions: SenderChipActions): HTMLElement {
    const box = document.createElement('div');
    box.className = 'sender-chip';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Sender icons');

    const text = document.createElement('span');
    text.className = 'sender-chip-text';
    text.textContent = 'Sender icons are on';

    const keep = document.createElement('button');
    keep.type = 'button';
    keep.className = 'sender-chip-keep';
    keep.textContent = 'Got it';
    keep.addEventListener('click', (e) => {
        e.stopPropagation();
        void answer({ senderIcons: true }, actions);
    });

    const off = document.createElement('button');
    off.type = 'button';
    off.className = 'sender-chip-off';
    off.textContent = 'Turn off';
    off.addEventListener('click', (e) => {
        e.stopPropagation();
        void answer({ senderIcons: false }, actions);
    });

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'sender-chip-close';
    close.textContent = '×';
    close.title = 'Close';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', (e) => {
        e.stopPropagation();
        void answer(null, actions);
    });

    box.append(text, keep, off, close);
    return box;
}
