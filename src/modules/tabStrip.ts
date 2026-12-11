// SPDX-License-Identifier: AGPL-3.0-only
/**
 * tabStrip.ts
 *
 * The tab bar's one-line layout (1.12.3, ADR-055): the tabs sit in one row that
 * never grows, and scroll sideways inside it. This module owns that row once
 * tabs.ts has drawn it: whether it overflows, the arrows (‹ ›) that page through
 * it and grey out at either end, the fade on an edge with more tabs beyond it,
 * the dot on an arrow when a tab out of view that way has unread mail, keeping
 * the open tab in view, dragging the row sideways with the mouse, and scrolling
 * it while a Gmail conversation is held over an arrow, so a drop can reach any
 * tab.
 *
 * One controller per render. `renderTabs` rebuilds the bar on every settings
 * change, so the controller it mounted is disposed first: every frame, timer,
 * observer and window listener it holds goes with it, and a callback that was
 * already queued finds it disposed and does nothing. Where the row had been
 * scrolled to is kept across renders while the open tab stays the same.
 *
 * Only the row itself is ever scrolled, never with `scrollIntoView`, which can
 * also scroll Gmail's own page.
 *
 * Imports nothing from tabs.ts or dropToTab.ts, which both call into it.
 */

/** The element that holds the tabs, in every layout. */
export const STRIP_CLASS = 'glt-tab-strip';
/** On the bar while its tabs do not fit in the row, which shows the arrows. */
export const OVERFLOW_CLASS = 'glt-overflowing';
/** On the row while there are tabs beyond its start or its end: the fades. */
const FADE_START_CLASS = 'glt-fade-start';
const FADE_END_CLASS = 'glt-fade-end';
/** On an arrow while a tab out of view that way has an unread count. */
const UNREAD_CLASS = 'has-unread';
/** On an arrow while a Gmail drag is held over it. */
const DRAG_HOT_CLASS = 'glt-drag-hot';
/** On the row while the mouse is dragging it. */
const GRABBING_CLASS = 'glt-grabbing';

/** How much of the visible row one arrow press moves: a screenful, less a little context. */
const PAGE_FRACTION = 0.85;
/** Room kept beside a tab brought into view, clear of the 28px fade. */
const REVEAL_MARGIN_PX = 32;
/** How far in from a fading edge the fade runs (toolbar.css, 28px): a drop there would land on a tab that can barely be seen. */
const FADE_PX = 28;
/** How far the mouse moves with the button down before a press becomes a drag. */
const DRAG_START_PX = 5;
/** How long a Gmail drag rests on an arrow before the row moves, then how often it moves again. */
const DRAG_HOVER_DELAY_MS = 300;
const DRAG_HOVER_REPEAT_MS = 600;

export interface StripParts {
    bar: HTMLElement;
    strip: HTMLElement;
    prev: HTMLButtonElement;
    next: HTMLButtonElement;
    /** Called after every update, when the tabs may have moved: an open tab menu follows. */
    onUpdate?: () => void;
}

/** Where the row was, kept from one render to the next. */
interface Memory {
    left: number;
    activeId: string | null;
    userScrolled: boolean;
}

const LABELS = {
    prev: ['Earlier tabs', 'Earlier tabs, some with unread mail'],
    next: ['More tabs', 'More tabs, some with unread mail'],
} as const;

function reducedMotion(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function hasUnread(tab: HTMLElement): boolean {
    return (tab.querySelector('.unread-count')?.textContent ?? '').trim() !== '';
}

function within(el: HTMLElement, x: number, y: number): boolean {
    const r = el.getBoundingClientRect();
    return r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

class StripController {
    readonly strip: HTMLElement;
    private readonly bar: HTMLElement;
    private readonly prev: HTMLButtonElement;
    private readonly next: HTMLButtonElement;
    private readonly onUpdate: (() => void) | undefined;

    private disposed = false;
    private cancelFrame: (() => void) | null = null;
    private pendingReveal = false;
    private readonly cleanups: (() => void)[] = [];

    private overflowing = false;
    /** The scroll position the last update saw (a moved bar loses its own). */
    private lastLeft = 0;
    /** Where the bar sat in Gmail's page at the last look: Gmail moving it resets the row. */
    private place: [Element | null, Element | null];
    /** Seen out of the page, or hidden, since the last look: put back even in the same place. */
    private detached = false;
    /** A finger or pen is on the row: a scroll now is the user's own. */
    private touching = false;
    /** Any pointer is pressed on the row: the focus that press gives a tab must not move the row under it. */
    private pressing = false;
    /** Where the row was when the browser took a finger over: a scroll away from it is the user's own swipe. */
    private panFrom: number | null = null;
    /** The open tab last brought into view. */
    private revealedId: string | null = null;
    /** True once the user has moved the row since the open tab was last brought into view. */
    private userScrolled = false;

    private endMouseDrag: (() => void) | null = null;
    /** Where a smooth scroll is heading, so a second arrow press pages on from there. */
    private target: number | null = null;
    private hover: { dir: 1 | -1; button: HTMLButtonElement; timer: ReturnType<typeof setTimeout> } | null = null;

    constructor(parts: StripParts, memory: Memory | null) {
        this.bar = parts.bar;
        this.strip = parts.strip;
        this.prev = parts.prev;
        this.next = parts.next;
        this.onUpdate = parts.onUpdate;
        this.place = this.where();

        this.listen(
            this.strip,
            'scroll',
            () => {
                if (this.touching) this.userScrolled = true;
                else if (this.panFrom !== null && Math.abs(this.strip.scrollLeft - this.panFrom) > 1) {
                    this.userScrolled = true;
                    this.panFrom = null;
                }
                this.schedule(false);
            },
            { passive: true }
        );
        // Named from the start, before the first measure: a hidden bar has none.
        this.label(this.prev, LABELS.prev, false);
        this.label(this.next, LABELS.next, false);
        this.listen(this.prev, 'click', () => this.page(-1));
        this.listen(this.next, 'click', () => this.page(1));
        this.listen(this.strip, 'pointerdown', (e) => this.onPointerDown(e as PointerEvent));
        // Capture phase, so the click a drag ends in never reaches the tab.
        this.listen(this.strip, 'click', (e) => this.onClickCapture(e), { capture: true });
        // A trackpad swipe or Shift + wheel moving the row is the user's own
        // scroll; a plain wheel scrolls Gmail's page, not the row.
        this.listen(
            this.strip,
            'wheel',
            (e) => {
                const w = e as WheelEvent;
                if (Math.abs(w.deltaX) > Math.abs(w.deltaY) || w.shiftKey) {
                    this.userScrolled = true;
                    // The user has taken over from an arrow's glide; the next
                    // arrow pages from where the row is, not where it was going.
                    this.target = null;
                }
            },
            { passive: true }
        );
        // A tab reached with the keyboard is brought out from under the fade.
        // Reaching another tab counts as the user's own scroll, or the next
        // Gmail redraw would pull the row back to the open tab and hide it.
        // Not the focus a press gives: moving the row under the pointer would
        // land the release elsewhere, and the tab would not open.
        this.listen(this.strip, 'focusin', (e) => {
            if (this.pressing) return;
            const tab = e.target instanceof Element ? e.target.closest<HTMLElement>('.gmail-tab') : null;
            if (!tab) return;
            if (this.reveal(tab, false) && tab !== this.activeTab()) this.userScrolled = true;
        });
        // The browser cancels a finger's pointer as it takes over to pan the
        // row: that is the user's own scroll, and its scroll events come after.
        this.listen(
            window,
            'pointercancel',
            () => {
                // Only a scroll that follows makes it the user's: a page swipe
                // or a pinch that starts on the row cancels too.
                if (this.touching) this.panFrom = this.strip.scrollLeft;
                this.touching = false;
                this.pressing = false;
            },
            { capture: true }
        );
        this.listen(
            window,
            'pointerup',
            () => {
                this.touching = false;
                this.pressing = false;
            },
            { capture: true }
        );
        // A Gmail drag that leaves the window or the page never sends its
        // mouseup here, so these end the scrolling it started, and a drag of
        // the row's own.
        const stop = (): void => {
            this.stopHover();
            this.endMouseDrag?.();
            this.pressing = false;
            this.touching = false;
        };
        this.listen(window, 'blur', stop);
        // A right-click's menu takes the release.
        this.listen(this.strip, 'contextmenu', () => {
            this.pressing = false;
        });
        this.listen(document.documentElement, 'mouseleave', stop);
        this.listen(document, 'visibilitychange', () => {
            if (document.hidden) stop();
        });

        // Tabs widen after the first measure when unread counts or fonts arrive
        // late (a slow network): watch the row and every tab in it.
        if (typeof ResizeObserver === 'function') {
            const ro = new ResizeObserver(() => this.schedule(!this.userScrolled));
            ro.observe(this.strip);
            this.tabs().forEach((tab) => ro.observe(tab));
            this.cleanups.push(() => ro.disconnect());
        }
        // An unread count changing is a text change inside a tab: the dots.
        if (typeof MutationObserver === 'function') {
            const mo = new MutationObserver(() => this.schedule(false));
            mo.observe(this.strip, { childList: true, characterData: true, subtree: true });
            this.cleanups.push(() => mo.disconnect());
        }

        // Back where it was: the bar is redrawn for many reasons, a tab click
        // among them (the rating ask counts clicks in storage). Then the open
        // tab, at once, if it is a different one and not in view from there.
        const active = this.activeTab();
        const activeId = active?.dataset.tabId ?? null;
        if (memory) this.strip.scrollLeft = memory.left;
        this.lastLeft = this.strip.scrollLeft;
        // Drawn while hidden, the row takes no scroll position: keep the one
        // to come back to, and put it back when the row shows.
        if (memory && this.strip.clientWidth === 0) {
            this.lastLeft = memory.left;
            this.detached = true;
        }
        if (memory && memory.activeId === activeId) {
            this.revealedId = activeId;
            this.userScrolled = memory.userScrolled;
        } else {
            this.revealActive(false);
        }
        this.update();
    }

    private listen(
        target: EventTarget,
        type: string,
        handler: (e: Event) => void,
        options?: AddEventListenerOptions
    ): void {
        target.addEventListener(type, handler, options);
        this.cleanups.push(() => target.removeEventListener(type, handler, options));
    }

    private tabs(): HTMLElement[] {
        return Array.from(this.strip.querySelectorAll<HTMLElement>('.gmail-tab'));
    }

    private activeTab(): HTMLElement | null {
        return this.strip.querySelector<HTMLElement>('.gmail-tab.active');
    }

    private where(): [Element | null, Element | null] {
        return [this.bar.parentElement, this.bar.previousElementSibling];
    }

    /**
     * Gmail moves the bar when the view changes (content.ts re-inserts it
     * beside the new view's toolbar), and a moved element starts again at
     * scroll position 0. Put the row back where it was.
     */
    private followMove(): boolean {
        // Out of the page for a moment: nothing to measure, and nothing to forget.
        if (!this.bar.isConnected) {
            this.detached = true;
            return false;
        }
        const now = this.where();
        if (!this.detached && now[0] === this.place[0] && now[1] === this.place[1]) return false;
        this.detached = false;
        this.place = now;
        if (this.strip.scrollLeft <= 1 && this.lastLeft > 1) {
            this.panFrom = null;
            this.strip.scrollLeft = this.lastLeft;
        }
        return true;
    }

    /** One update per frame, however many things asked for one. */
    private schedule(reveal: boolean): void {
        if (this.disposed) return;
        if (reveal) this.pendingReveal = true;
        if (this.cancelFrame) return;
        const run = (): void => {
            this.cancelFrame = null;
            if (this.disposed) return;
            const doReveal = this.pendingReveal;
            this.pendingReveal = false;
            // Back from a move or a hide first, so the place put back cannot
            // land over the tab brought into view below.
            this.followMove();
            // A late resize (a count or a font arriving) can push the open tab
            // out again: bring it back until the user has moved the row.
            const active = doReveal && !this.userScrolled ? this.activeTab() : null;
            if (active) this.reveal(active, false);
            this.update();
        };
        if (typeof requestAnimationFrame === 'function') {
            const id = requestAnimationFrame(run);
            this.cancelFrame = () => cancelAnimationFrame(id);
        } else {
            const id = setTimeout(run, 16);
            this.cancelFrame = () => clearTimeout(id);
        }
    }

    /** Overflow, the ends, the fades, the arrows and their dots, from what the row shows now. */
    update(): void {
        if (this.disposed) return;
        this.followMove();
        if (!this.bar.isConnected) return;
        const s = this.strip;
        // Hidden (Gmail hides a view before it moves the bar): nothing to
        // measure, and its 0 must not replace the place to come back to.
        if (s.clientWidth === 0) {
            this.detached = true;
            // An open tab menu has nothing to stand under: let it close.
            this.onUpdate?.();
            return;
        }
        // Every read first, then every write, so the frame lays out once.
        const max = s.scrollWidth - s.clientWidth;
        const left = s.scrollLeft;
        // The arrows take room from the row while they show. Hide them only
        // when the tabs would fit in that room too, or once shown they would
        // never go again after the window widens. Only their own width: their
        // grid column and its gap stay while they are hidden, and counting the
        // gap too would hide and show them every frame at a few pixels over.
        const nav = this.prev.parentElement;
        const spare = this.overflowing && nav ? nav.offsetWidth : 0;
        const overflowing = max - spare > 1;
        const atStart = !overflowing || left <= 1;
        const atEnd = !overflowing || left >= max - 1;
        // A tab counts as out of view on a side when its middle is past that edge.
        let unreadBefore = false;
        let unreadAfter = false;
        if (overflowing) {
            for (const tab of this.tabs()) {
                if (!hasUnread(tab)) continue;
                const middle = tab.offsetLeft + tab.offsetWidth / 2;
                if (middle < left) unreadBefore = true;
                else if (middle > left + s.clientWidth) unreadAfter = true;
            }
        }

        this.overflowing = overflowing;
        this.lastLeft = left;
        if (this.target !== null && Math.abs(left - this.target) <= 1) this.target = null;
        this.bar.classList.toggle(OVERFLOW_CLASS, overflowing);
        s.classList.toggle(FADE_START_CLASS, !atStart);
        s.classList.toggle(FADE_END_CLASS, !atEnd);
        // A focused arrow that greys out would drop focus to the page: hand it
        // to the other arrow, which works at that end.
        // When the tabs come to fit, both arrows go: hand it to the open tab.
        const focused = document.activeElement;
        if (this.prev.disabled !== atStart) this.prev.disabled = atStart;
        if (this.next.disabled !== atEnd) this.next.disabled = atEnd;
        if (focused === this.next || focused === this.prev) {
            if (!overflowing) {
                const target = (this.activeTab() ?? this.tabs()[0])?.querySelector<HTMLElement>('.tab-name');
                target?.focus({ preventScroll: true });
            } else if (focused === this.next && atEnd) this.prev.focus({ preventScroll: true });
            else if (focused === this.prev && atStart) this.next.focus({ preventScroll: true });
        }
        this.label(this.prev, LABELS.prev, unreadBefore && !atStart);
        this.label(this.next, LABELS.next, unreadAfter && !atEnd);

        if (this.hover && this.hover.button.disabled) this.stopHover();
        this.onUpdate?.();
    }

    private label(button: HTMLButtonElement, words: readonly [string, string], unread: boolean): void {
        button.classList.toggle(UNREAD_CLASS, unread);
        const text = words[unread ? 1 : 0];
        if (button.getAttribute('aria-label') !== text) {
            button.setAttribute('aria-label', text);
            button.title = text;
        }
    }

    private scrollTo(left: number, smooth: boolean): void {
        const s = this.strip;
        const to = Math.max(0, Math.min(left, s.scrollWidth - s.clientWidth));
        const glide = smooth && !reducedMotion();
        this.target = glide ? to : null;
        // The row's own scroll, never a swipe of the user's: a cancelled touch
        // with no scroll after it must not claim this one.
        this.panFrom = null;
        // Where the row is going is the place to come back to: Gmail can move
        // or redraw the bar before the next update records it.
        this.lastLeft = to;
        if (typeof s.scrollTo === 'function') {
            s.scrollTo({ left: to, behavior: glide ? 'smooth' : 'auto' });
        } else {
            s.scrollLeft = to;
        }
    }

    /**
     * Scroll the row, and only the row, so this tab sits fully in view clear of
     * the fades. True when it had to scroll.
     */
    private reveal(tab: HTMLElement, smooth: boolean): boolean {
        const s = this.strip;
        if (s.scrollWidth - s.clientWidth <= 1) return false;
        const start = tab.offsetLeft;
        const end = start + tab.offsetWidth;
        if (start - REVEAL_MARGIN_PX < s.scrollLeft) {
            this.scrollTo(start - REVEAL_MARGIN_PX, smooth);
            return true;
        }
        if (end + REVEAL_MARGIN_PX > s.scrollLeft + s.clientWidth) {
            this.scrollTo(end + REVEAL_MARGIN_PX - s.clientWidth, smooth);
            return true;
        }
        return false;
    }

    /**
     * Bring the open tab into view when it is a different tab from last time.
     * Called on every Gmail redraw (content.ts, up to ten a second), so with
     * the same tab open it measures nothing unless Gmail has moved the bar.
     */
    revealActive(smooth: boolean): void {
        if (this.disposed) return;
        const moved = this.followMove();
        const active = this.activeTab();
        const id = active?.dataset.tabId ?? null;
        if (id === this.revealedId) {
            if (moved) this.schedule(false);
            return;
        }
        // Hidden: nothing can be measured. Not marked done, so the next Gmail
        // redraw with the row shown brings the tab in.
        if (this.strip.clientWidth === 0) {
            this.schedule(false);
            return;
        }
        this.revealedId = id;
        this.userScrolled = false;
        this.panFrom = null;
        if (active) this.reveal(active, smooth);
        this.schedule(false);
    }

    page(dir: 1 | -1): void {
        if (this.disposed) return;
        this.userScrolled = true;
        this.panFrom = null;
        const from = this.target ?? this.strip.scrollLeft;
        this.scrollTo(from + dir * this.strip.clientWidth * PAGE_FRACTION, true);
    }

    private onPointerDown(e: PointerEvent): void {
        this.panFrom = null;
        // A press on the row takes over from an arrow's glide.
        this.target = null;
        // The focus a primary press gives must not move the row under it.
        if (e.button === 0) this.pressing = true;
        // Touch and pen scroll the row natively; a scroll while one is down is the user's own.
        if (e.pointerType !== 'mouse') {
            this.touching = true;
            return;
        }
        if (e.button !== 0 || !this.overflowing) return;
        // Reordering is a drag of its own; move mode is always drawn wrapped,
        // so this is only a guard.
        if (this.bar.classList.contains('move-mode')) return;
        this.endMouseDrag?.();
        const s = this.strip;
        const startX = e.clientX;
        const startLeft = s.scrollLeft;
        let moved = false;
        const move = (ev: Event): void => {
            // The release went somewhere else (a dialog, another window): stop.
            if (((ev as PointerEvent).buttons & 1) === 0) {
                end();
                return;
            }
            const dx = (ev as PointerEvent).clientX - startX;
            if (!moved) {
                if (Math.abs(dx) < DRAG_START_PX) return;
                moved = true;
                this.userScrolled = true;
                s.classList.add(GRABBING_CLASS);
            }
            s.scrollLeft = startLeft - dx;
        };
        const end = (): void => {
            window.removeEventListener('pointermove', move, true);
            window.removeEventListener('pointerup', end, true);
            window.removeEventListener('pointercancel', end, true);
            this.endMouseDrag = null;
            s.classList.remove(GRABBING_CLASS);
            if (moved) {
                // The click this release makes comes before the next task: swallow
                // that one, and never a later one. Kept outside the controller,
                // so a redraw mid-drag still swallows it on the new row.
                swallowClick = true;
                setTimeout(() => {
                    swallowClick = false;
                }, 0);
            }
        };
        window.addEventListener('pointermove', move, true);
        window.addEventListener('pointerup', end, true);
        window.addEventListener('pointercancel', end, true);
        this.endMouseDrag = end;
    }

    private onClickCapture(e: Event): void {
        if (!swallowClick) return;
        swallowClick = false;
        e.preventDefault();
        e.stopPropagation();
    }

    /** A Gmail drag is at this point: rest on an arrow and the row pages that way. */
    dragAt(x: number, y: number): void {
        if (this.disposed) return;
        let dir: 1 | -1 | 0 = 0;
        if (this.overflowing) {
            if (!this.prev.disabled && within(this.prev, x, y)) dir = -1;
            else if (!this.next.disabled && within(this.next, x, y)) dir = 1;
        }
        if (dir === 0) {
            this.stopHover();
            return;
        }
        if (this.hover?.dir === dir) return;
        this.stopHover();
        const button = dir < 0 ? this.prev : this.next;
        button.classList.add(DRAG_HOT_CLASS);
        const tick = (): void => {
            if (this.disposed || !this.hover) return;
            this.page(dir as 1 | -1);
            this.hover.timer = setTimeout(tick, DRAG_HOVER_REPEAT_MS);
        };
        this.hover = { dir, button, timer: setTimeout(tick, DRAG_HOVER_DELAY_MS) };
    }

    stopHover(): void {
        if (!this.hover) return;
        clearTimeout(this.hover.timer);
        this.hover.button.classList.remove(DRAG_HOT_CLASS);
        this.hover = null;
    }

    dispose(): Memory {
        // A bar Gmail has just moved, or has hidden, reads 0 until the next
        // update puts it back.
        const unsettled =
            this.detached || this.where().some((el, i) => el !== this.place[i]) || this.strip.clientWidth === 0;
        const memory: Memory = {
            left: unsettled && this.strip.scrollLeft <= 1 ? this.lastLeft : this.strip.scrollLeft,
            activeId: this.revealedId,
            userScrolled: this.userScrolled,
        };
        this.endMouseDrag?.();
        this.disposed = true;
        this.cancelFrame?.();
        this.cancelFrame = null;
        this.stopHover();
        this.cleanups.forEach((undo) => undo());
        this.cleanups.length = 0;
        this.bar.classList.remove(OVERFLOW_CLASS);
        return memory;
    }
}

let current: StripController | null = null;
let memory: Memory | null = null;
/** The click a mouse drag of the row ends in, swallowed once on whichever row is drawn then. */
let swallowClick = false;

/**
 * Start managing a freshly drawn one-line row. Call after the open tab is
 * marked, so it can be brought into view.
 */
export function mountTabStrip(parts: StripParts): void {
    disposeTabStrip();
    current = new StripController(parts, memory);
}

/** Stop managing the row: before every redraw, and when this copy stands down. */
export function disposeTabStrip(): void {
    if (!current) return;
    memory = current.dispose();
    current = null;
}

/** Stop, and forget where the row was: for a copy that stands down. */
export function resetTabStrip(): void {
    disposeTabStrip();
    memory = null;
    swallowClick = false;
}

/** The open tab changed (or Gmail moved the bar): bring it into view. */
export function revealActiveTab(): void {
    current?.revealActive(true);
}

/** Called on every mousemove of a Gmail drag, with the pointer's position. */
export function scrollStripDuringDrag(x: number, y: number): void {
    current?.dragAt(x, y);
}

/** The Gmail drag ended, whichever way. */
export function stopStripDragScroll(): void {
    current?.stopHover();
}

/**
 * False when this tab lies in the one-line row and the point is outside the
 * row's visible part: the tab is scrolled out of view there, under an arrow,
 * + or the gear, and must not take a drop.
 */
export function pointInStripView(tab: Element, x: number): boolean {
    if (!current || !current.strip.contains(tab)) return true;
    const s = current.strip;
    const r = s.getBoundingClientRect();
    const left = r.left + (s.classList.contains(FADE_START_CLASS) ? FADE_PX : 0);
    const right = r.right - (s.classList.contains(FADE_END_CLASS) ? FADE_PX : 0);
    return x >= left && x <= right;
}
