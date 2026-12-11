// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * tabStrip.test.ts
 *
 * The one-line layout's row (1.12.3, ADR-055): overflow and the arrows, the
 * fades, the unread dots, paging, keeping the open tab in view, dragging the
 * row with the mouse, scrolling while a Gmail drag rests on an arrow, the
 * drop hit-test, and disposal. jsdom has no layout, so every width and
 * position here is stubbed; the responsive audit and the live run see the
 * real thing.
 */

import {
    disposeTabStrip,
    mountTabStrip,
    pointInStripView,
    resetTabStrip,
    revealActiveTab,
    scrollStripDuringDrag,
    stopStripDragScroll,
    STRIP_CLASS,
    OVERFLOW_CLASS,
} from '../src/modules/tabStrip';

/** Every tab is 100px wide with an 8px gap, from 4px in (the row's padding). */
const TAB_W = 100;
const GAP = 8;

interface Rig {
    bar: HTMLElement;
    strip: HTMLElement;
    prev: HTMLButtonElement;
    next: HTMLButtonElement;
    tabs: HTMLElement[];
    view: { width: number; left: number };
    scrollTo: jest.Mock;
}

function rig(count: number, viewWidth: number, opts: { active?: number; unread?: number[] } = {}): Rig {
    document.body.innerHTML = '';
    const bar = document.createElement('div');
    bar.className = 'gmail-tabs-bar glt-layout-scroll';
    const strip = document.createElement('div');
    strip.className = STRIP_CLASS;
    const tabs: HTMLElement[] = [];
    for (let i = 0; i < count; i++) {
        const tab = document.createElement('div');
        tab.className = 'gmail-tab';
        tab.dataset.tabId = `t${i}`;
        if (opts.active === i) tab.classList.add('active');
        const name = document.createElement('span');
        name.className = 'tab-name';
        name.tabIndex = 0;
        name.textContent = `Tab ${i}`;
        const count2 = document.createElement('span');
        count2.className = 'unread-count';
        count2.textContent = opts.unread?.includes(i) ? '3' : '';
        tab.append(name, count2);
        Object.defineProperty(tab, 'offsetLeft', { get: () => 4 + i * (TAB_W + GAP), configurable: true });
        Object.defineProperty(tab, 'offsetWidth', { get: () => TAB_W });
        strip.appendChild(tab);
        tabs.push(tab);
    }
    const prev = document.createElement('button');
    const next = document.createElement('button');
    bar.append(strip, prev, next);
    document.body.appendChild(bar);

    const view = { width: viewWidth, left: 0 };
    const content = 8 + count * TAB_W + Math.max(0, count - 1) * GAP;
    Object.defineProperty(strip, 'clientWidth', { get: () => view.width });
    Object.defineProperty(strip, 'scrollWidth', { get: () => Math.max(content, view.width) });
    Object.defineProperty(strip, 'scrollLeft', {
        configurable: true,
        get: () => view.left,
        set: (v: number) => {
            view.left = Math.max(0, Math.min(v, Math.max(content, view.width) - view.width));
        },
    });
    const scrollTo = jest.fn((o: { left: number }) => {
        strip.scrollLeft = o.left;
    });
    (strip as unknown as { scrollTo: unknown }).scrollTo = scrollTo;
    // The row sits from x=10 to x=10+width on screen; the arrows after it.
    strip.getBoundingClientRect = () => ({ left: 10, right: 10 + view.width, top: 0, bottom: 40 }) as DOMRect;
    prev.getBoundingClientRect = () =>
        ({ left: 20 + view.width, right: 52 + view.width, top: 4, bottom: 36, width: 32 }) as DOMRect;
    next.getBoundingClientRect = () =>
        ({ left: 56 + view.width, right: 88 + view.width, top: 4, bottom: 36, width: 32 }) as DOMRect;
    return { bar, strip, prev, next, tabs, view, scrollTo };
}

function mount(r: Rig): void {
    mountTabStrip({ bar: r.bar, strip: r.strip, prev: r.prev, next: r.next });
}

/** Let the batched update run. */
function frame(): void {
    jest.advanceTimersByTime(20);
}

beforeEach(() => {
    jest.useFakeTimers();
});

afterEach(() => {
    resetTabStrip();
    jest.useRealTimers();
});

describe('overflow, ends and fades', () => {
    test('tabs that fit: no arrows, no fades, both arrows off', () => {
        const r = rig(3, 600);
        mount(r);
        expect(r.bar.classList.contains(OVERFLOW_CLASS)).toBe(false);
        expect(r.strip.classList.contains('glt-fade-start')).toBe(false);
        expect(r.strip.classList.contains('glt-fade-end')).toBe(false);
        expect(r.prev.disabled).toBe(true);
        expect(r.next.disabled).toBe(true);
    });

    test('tabs that do not fit: arrows shown, at the start only › works and only the end fades', () => {
        const r = rig(10, 400);
        mount(r);
        expect(r.bar.classList.contains(OVERFLOW_CLASS)).toBe(true);
        expect(r.prev.disabled).toBe(true);
        expect(r.next.disabled).toBe(false);
        expect(r.strip.classList.contains('glt-fade-start')).toBe(false);
        expect(r.strip.classList.contains('glt-fade-end')).toBe(true);
    });

    test('scrolled to the end: ‹ works, › greys out, only the start fades', () => {
        const r = rig(10, 400);
        mount(r);
        r.strip.scrollLeft = 10000;
        r.strip.dispatchEvent(new Event('scroll'));
        frame();
        expect(r.prev.disabled).toBe(false);
        expect(r.next.disabled).toBe(true);
        expect(r.strip.classList.contains('glt-fade-start')).toBe(true);
        expect(r.strip.classList.contains('glt-fade-end')).toBe(false);
    });

    test('in the middle both arrows work and both edges fade', () => {
        const r = rig(10, 400);
        mount(r);
        r.strip.scrollLeft = 300;
        r.strip.dispatchEvent(new Event('scroll'));
        frame();
        expect(r.prev.disabled).toBe(false);
        expect(r.next.disabled).toBe(false);
        expect(r.strip.classList.contains('glt-fade-start')).toBe(true);
        expect(r.strip.classList.contains('glt-fade-end')).toBe(true);
    });

    test('many scroll events in one frame update once', () => {
        const r = rig(10, 400);
        mount(r);
        const toggle = jest.spyOn(r.bar.classList, 'toggle');
        for (let i = 0; i < 5; i++) r.strip.dispatchEvent(new Event('scroll'));
        frame();
        expect(toggle).toHaveBeenCalledTimes(1);
    });
});

describe('the arrows do not stick', () => {
    test('once shown, they go when the tabs would fit in the room they leave', () => {
        const r = rig(4, 420); // content 8 + 400 + 24 = 432: overflows by 12
        mount(r);
        expect(r.bar.classList.contains(OVERFLOW_CLASS)).toBe(true);
        const nav = document.createElement('div');
        r.bar.insertBefore(nav, r.prev);
        nav.append(r.prev, r.next);
        Object.defineProperty(nav, 'offsetWidth', { get: () => 68 });
        r.view.width = 352; // the arrows now take their 68px: 80 short, 12 even without them
        r.strip.dispatchEvent(new Event('scroll'));
        frame();
        expect(r.bar.classList.contains(OVERFLOW_CLASS)).toBe(true);
        r.view.width = 380; // window widened: 52 short with the arrows, none without them
        r.strip.dispatchEvent(new Event('scroll'));
        frame();
        expect(r.bar.classList.contains(OVERFLOW_CLASS)).toBe(false);
    });
});

describe('a bar Gmail has taken out of the page for a moment', () => {
    test('an update while it is out changes nothing; the position comes back with it', () => {
        const r = rig(10, 400, { active: 0 });
        mount(r);
        r.next.click();
        frame();
        r.bar.remove();
        r.view.left = 0;
        r.strip.dispatchEvent(new Event('scroll'));
        frame();
        expect(r.bar.classList.contains(OVERFLOW_CLASS)).toBe(true);
        const elsewhere = document.createElement('div');
        document.body.appendChild(elsewhere);
        elsewhere.appendChild(r.bar);
        revealActiveTab();
        expect(r.strip.scrollLeft).toBe(340);
    });

    test('taken out and put back in the same place, the row still comes back', () => {
        const r = rig(10, 400, { active: 0 });
        mount(r);
        r.next.click();
        frame();
        r.bar.remove();
        r.strip.dispatchEvent(new Event('scroll'));
        frame();
        document.body.appendChild(r.bar);
        r.view.left = 0;
        revealActiveTab();
        expect(r.strip.scrollLeft).toBe(340);
    });

    test('a redraw right after a move keeps the position it had', () => {
        const r = rig(10, 400, { active: 0 });
        mount(r);
        r.next.click();
        frame();
        const elsewhere = document.createElement('div');
        document.body.appendChild(elsewhere);
        elsewhere.appendChild(r.bar);
        r.view.left = 0;
        disposeTabStrip();
        const again = rig(10, 400, { active: 0 });
        mount(again);
        expect(again.strip.scrollLeft).toBe(340);
    });
});

describe('unread dots', () => {
    test('a tab out of view to the right with unread mail puts the dot on ›, and says so', () => {
        const r = rig(10, 400, { unread: [8] });
        mount(r);
        expect(r.next.classList.contains('has-unread')).toBe(true);
        expect(r.next.getAttribute('aria-label')).toBe('More tabs, some with unread mail');
        expect(r.prev.classList.contains('has-unread')).toBe(false);
        expect(r.prev.getAttribute('aria-label')).toBe('Earlier tabs');
    });

    test('a visible tab with unread mail puts no dot anywhere', () => {
        const r = rig(10, 400, { unread: [1] });
        mount(r);
        expect(r.next.classList.contains('has-unread')).toBe(false);
        expect(r.prev.classList.contains('has-unread')).toBe(false);
    });

    test('scrolled past it, the dot moves to ‹', () => {
        const r = rig(10, 400, { unread: [0] });
        mount(r);
        r.strip.scrollLeft = 600;
        r.strip.dispatchEvent(new Event('scroll'));
        frame();
        expect(r.prev.classList.contains('has-unread')).toBe(true);
        expect(r.prev.title).toBe('Earlier tabs, some with unread mail');
    });

    test('a count arriving late (a slow network) lights the dot', () => {
        const r = rig(10, 400);
        mount(r);
        expect(r.next.classList.contains('has-unread')).toBe(false);
        r.tabs[9].querySelector('.unread-count')!.textContent = '2';
        // The MutationObserver callback is a microtask; then the frame.
        return Promise.resolve().then(() => {
            frame();
            expect(r.next.classList.contains('has-unread')).toBe(true);
        });
    });
});

describe('arrows', () => {
    test('› pages by 85% of the visible row, ‹ pages back', () => {
        const r = rig(20, 400);
        mount(r);
        r.next.click();
        expect(r.scrollTo).toHaveBeenLastCalledWith({ left: 340, behavior: 'smooth' });
        r.strip.dispatchEvent(new Event('scroll'));
        frame();
        expect(r.prev.disabled).toBe(false);
        r.prev.click();
        expect(r.scrollTo).toHaveBeenLastCalledWith({ left: 0, behavior: 'smooth' });
    });

    test('paging never goes past the end', () => {
        const r = rig(5, 400);
        mount(r);
        r.strip.scrollLeft = 100;
        r.next.click();
        const max = 8 + 5 * TAB_W + 4 * GAP - 400;
        expect(r.scrollTo).toHaveBeenLastCalledWith({ left: max, behavior: 'smooth' });
    });

    test('asked for less motion, the row jumps instead of gliding', () => {
        const original = window.matchMedia;
        window.matchMedia = jest.fn().mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia;
        try {
            const r = rig(20, 400);
            mount(r);
            r.next.click();
            expect(r.scrollTo).toHaveBeenLastCalledWith({ left: 340, behavior: 'auto' });
        } finally {
            window.matchMedia = original;
        }
    });
});

describe('keeping the open tab in view', () => {
    test('at mount, an open tab out of view is brought in at once, clear of the fade', () => {
        const r = rig(10, 400, { active: 7 });
        mount(r);
        const end = 4 + 7 * (TAB_W + GAP) + TAB_W;
        expect(r.scrollTo).toHaveBeenCalledWith({ left: end + 32 - 400, behavior: 'auto' });
    });

    test('an open tab already in view is left where it is', () => {
        const r = rig(10, 400, { active: 1 });
        mount(r);
        expect(r.scrollTo).not.toHaveBeenCalled();
    });

    test('a different open tab glides into view', () => {
        const r = rig(10, 400, { active: 0 });
        mount(r);
        r.tabs[0].classList.remove('active');
        r.tabs[8].classList.add('active');
        revealActiveTab();
        const end = 4 + 8 * (TAB_W + GAP) + TAB_W;
        expect(r.scrollTo).toHaveBeenLastCalledWith({ left: end + 32 - 400, behavior: 'smooth' });
    });

    test('a tab to the left of the view is brought in from the left', () => {
        const r = rig(10, 400, { active: 9 });
        mount(r);
        r.tabs[9].classList.remove('active');
        r.tabs[1].classList.add('active');
        revealActiveTab();
        expect(r.scrollTo).toHaveBeenLastCalledWith({ left: 4 + 108 - 32, behavior: 'smooth' });
    });

    test('once the user has scrolled, the same open tab is not pulled back', () => {
        const r = rig(10, 400, { active: 0 });
        mount(r);
        r.next.click();
        r.scrollTo.mockClear();
        revealActiveTab();
        expect(r.scrollTo).not.toHaveBeenCalled();
    });

    test('a tab reached with the keyboard comes out from under the fade', () => {
        const r = rig(10, 400, { active: 0 });
        mount(r);
        r.tabs[6].querySelector<HTMLElement>('.tab-name')!.focus();
        const end = 4 + 6 * (TAB_W + GAP) + TAB_W;
        expect(r.scrollTo).toHaveBeenLastCalledWith({ left: end + 32 - 400, behavior: 'auto' });
    });

    test('a tab reached with the keyboard stays in view through the next Gmail redraw', () => {
        const r = rig(10, 400, { active: 0 });
        mount(r);
        r.tabs[6].querySelector<HTMLElement>('.tab-name')!.focus();
        r.scrollTo.mockClear();
        revealActiveTab(); // content.ts calls this on every Gmail mutation burst
        frame();
        expect(r.scrollTo).not.toHaveBeenCalled();
    });

    test('with the same tab open, a Gmail redraw measures nothing', () => {
        const r = rig(10, 400, { active: 7 });
        mount(r);
        frame();
        const reads = jest.fn();
        Object.defineProperty(r.tabs[7], 'offsetLeft', {
            get: () => {
                reads();
                return 4 + 7 * (TAB_W + GAP);
            },
        });
        revealActiveTab();
        revealActiveTab();
        expect(reads).not.toHaveBeenCalled();
    });

    test('a redraw keeps the row where the user left it while the open tab is the same', () => {
        const r = rig(10, 400, { active: 0 });
        mount(r);
        r.strip.scrollLeft = 250;
        disposeTabStrip();
        const again = rig(10, 400, { active: 0 });
        mount(again);
        expect(again.strip.scrollLeft).toBe(250);
    });

    test('a redraw with a different open tab brings that tab in instead', () => {
        const r = rig(10, 400, { active: 0 });
        mount(r);
        r.strip.scrollLeft = 250;
        disposeTabStrip();
        const again = rig(10, 400, { active: 9 });
        mount(again);
        expect(again.strip.scrollLeft).toBe(again.strip.scrollWidth - 400);
    });

    test('a redraw after opening a tab that is in view keeps the row where it was (a tab click redraws)', () => {
        const r = rig(10, 400, { active: 0 });
        mount(r);
        r.strip.scrollLeft = 250;
        disposeTabStrip();
        const again = rig(10, 400, { active: 4 }); // 436 to 536: in view from 250
        mount(again);
        expect(again.strip.scrollLeft).toBe(250);
        expect(again.scrollTo).not.toHaveBeenCalled();
    });

    test('Gmail moving the bar loses the row position; the next reveal puts it back', () => {
        const r = rig(10, 400, { active: 0 });
        mount(r);
        r.next.click();
        frame();
        expect(r.strip.scrollLeft).toBe(340);
        const elsewhere = document.createElement('div');
        document.body.appendChild(elsewhere);
        elsewhere.appendChild(r.bar);
        r.view.left = 0; // what a move to another place in the page does
        revealActiveTab();
        expect(r.strip.scrollLeft).toBe(340);
    });

    test('the same after a move that fires a scroll event first', () => {
        const r = rig(10, 400, { active: 0 });
        mount(r);
        r.next.click();
        frame();
        const elsewhere = document.createElement('div');
        document.body.appendChild(elsewhere);
        elsewhere.appendChild(r.bar);
        r.view.left = 0;
        r.strip.dispatchEvent(new Event('scroll'));
        frame();
        expect(r.strip.scrollLeft).toBe(340);
    });

    test('scrolling back to the start by hand, without a move, stays at the start', () => {
        const r = rig(10, 400, { active: 0 });
        mount(r);
        r.next.click();
        frame();
        r.strip.scrollLeft = 0;
        r.strip.dispatchEvent(new Event('scroll'));
        frame();
        revealActiveTab();
        expect(r.strip.scrollLeft).toBe(0);
    });
});

describe('dragging the row with the mouse', () => {
    function pointer(type: string, target: EventTarget, x: number, extra: Record<string, unknown> = {}): void {
        const e = new MouseEvent(type, {
            bubbles: true,
            cancelable: true,
            clientX: x,
            button: 0,
            buttons: typeof extra.buttons === 'number' ? extra.buttons : type === 'pointerup' ? 0 : 1,
        });
        const { buttons: _ignored, ...rest } = extra;
        Object.assign(e, { pointerType: 'mouse', ...rest });
        target.dispatchEvent(e);
    }

    test('a drag scrolls with the pointer and swallows the click it ends in', () => {
        const r = rig(10, 400);
        mount(r);
        const opened = jest.fn();
        r.tabs[2].addEventListener('click', opened);
        pointer('pointerdown', r.tabs[2], 300);
        pointer('pointermove', window, 200);
        expect(r.strip.scrollLeft).toBe(100);
        expect(r.strip.classList.contains('glt-grabbing')).toBe(true);
        pointer('pointerup', window, 200);
        expect(r.strip.classList.contains('glt-grabbing')).toBe(false);
        r.tabs[2].click();
        expect(opened).not.toHaveBeenCalled();
    });

    test('a later click is not swallowed', () => {
        const r = rig(10, 400);
        mount(r);
        const opened = jest.fn();
        r.tabs[2].addEventListener('click', opened);
        pointer('pointerdown', r.tabs[2], 300);
        pointer('pointermove', window, 200);
        pointer('pointerup', window, 200);
        jest.advanceTimersByTime(1); // the next task: no click came
        r.tabs[2].click();
        expect(opened).toHaveBeenCalledTimes(1);
    });

    test('a press that moves under 5px is a click, not a drag', () => {
        const r = rig(10, 400);
        mount(r);
        const opened = jest.fn();
        r.tabs[2].addEventListener('click', opened);
        pointer('pointerdown', r.tabs[2], 300);
        pointer('pointermove', window, 297);
        pointer('pointerup', window, 297);
        r.tabs[2].click();
        expect(opened).toHaveBeenCalledTimes(1);
        expect(r.strip.scrollLeft).toBe(0);
    });

    test('only the mouse drags: touch and pen scroll the row natively', () => {
        const r = rig(10, 400);
        mount(r);
        pointer('pointerdown', r.tabs[2], 300, { pointerType: 'touch' });
        pointer('pointermove', window, 100);
        expect(r.strip.scrollLeft).toBe(0);
    });

    test('nothing to drag when the tabs fit', () => {
        const r = rig(2, 400);
        mount(r);
        pointer('pointerdown', r.tabs[0], 300);
        pointer('pointermove', window, 100);
        expect(r.strip.scrollLeft).toBe(0);
    });

    test('never in move mode', () => {
        const r = rig(10, 400);
        r.bar.classList.add('move-mode');
        mount(r);
        pointer('pointerdown', r.tabs[2], 300);
        pointer('pointermove', window, 100);
        expect(r.strip.scrollLeft).toBe(0);
    });

    test('a move with the button already up ends the drag (the release went elsewhere)', () => {
        const r = rig(10, 400);
        mount(r);
        pointer('pointerdown', r.tabs[2], 300);
        pointer('pointermove', window, 200);
        expect(r.strip.scrollLeft).toBe(100);
        pointer('pointermove', window, 100, { buttons: 0 });
        expect(r.strip.scrollLeft).toBe(100);
        expect(r.strip.classList.contains('glt-grabbing')).toBe(false);
        pointer('pointermove', window, 50);
        expect(r.strip.scrollLeft).toBe(100);
    });

    test('a touch on the row counts as the user scrolling: the open tab is not pulled back', () => {
        let fire: () => void = () => {};
        const original = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
        (globalThis as { ResizeObserver?: unknown }).ResizeObserver = jest.fn((cb: () => void) => {
            fire = cb;
            return { observe: jest.fn(), disconnect: jest.fn() };
        });
        try {
            const r = rig(10, 400, { active: 0 });
            mount(r);
            pointer('pointerdown', r.tabs[1], 300, { pointerType: 'touch' });
            r.strip.scrollLeft = 500; // the native swipe
            r.strip.dispatchEvent(new Event('scroll'));
            r.scrollTo.mockClear();
            fire();
            frame();
            revealActiveTab();
            expect(r.scrollTo).not.toHaveBeenCalled();
            expect(r.strip.scrollLeft).toBe(500);
        } finally {
            (globalThis as { ResizeObserver?: unknown }).ResizeObserver = original;
        }
    });

    test('a tap that scrolls nothing does not stop the open tab being kept in view', () => {
        let fire: () => void = () => {};
        const original = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
        (globalThis as { ResizeObserver?: unknown }).ResizeObserver = jest.fn((cb: () => void) => {
            fire = cb;
            return { observe: jest.fn(), disconnect: jest.fn() };
        });
        try {
            const r = rig(10, 400, { active: 7 });
            mount(r);
            pointer('pointerdown', r.tabs[3], 300, { pointerType: 'touch' });
            pointer('pointerup', window, 300, { pointerType: 'touch' });
            r.view.left = 0; // a tab before it widened late
            r.scrollTo.mockClear();
            fire();
            frame();
            expect(r.scrollTo).toHaveBeenCalled();
        } finally {
            (globalThis as { ResizeObserver?: unknown }).ResizeObserver = original;
        }
    });

    test('a redraw mid-drag drops the window listeners', () => {
        const r = rig(10, 400);
        mount(r);
        const remove = jest.spyOn(window, 'removeEventListener');
        pointer('pointerdown', r.tabs[2], 300);
        disposeTabStrip();
        expect(remove.mock.calls.map((c) => c[0])).toEqual(
            expect.arrayContaining(['pointermove', 'pointerup', 'pointercancel'])
        );
        pointer('pointermove', window, 100);
        expect(r.strip.scrollLeft).toBe(0);
        remove.mockRestore();
    });
});

describe('a Gmail drag resting on an arrow', () => {
    test('after 300 ms on › the row pages, then again every 600 ms', () => {
        const r = rig(30, 400);
        mount(r);
        scrollStripDuringDrag(460, 20); // over ›
        expect(r.next.classList.contains('glt-drag-hot')).toBe(true);
        jest.advanceTimersByTime(299);
        expect(r.scrollTo).not.toHaveBeenCalled();
        jest.advanceTimersByTime(1);
        expect(r.scrollTo).toHaveBeenCalledTimes(1);
        jest.advanceTimersByTime(600);
        expect(r.scrollTo).toHaveBeenCalledTimes(2);
    });

    test('moving on along the same arrow does not restart the wait', () => {
        const r = rig(30, 400);
        mount(r);
        scrollStripDuringDrag(460, 20);
        jest.advanceTimersByTime(200);
        scrollStripDuringDrag(470, 22);
        jest.advanceTimersByTime(100);
        expect(r.scrollTo).toHaveBeenCalledTimes(1);
    });

    test('leaving the arrow stops it', () => {
        const r = rig(30, 400);
        mount(r);
        scrollStripDuringDrag(460, 20);
        scrollStripDuringDrag(200, 20);
        expect(r.next.classList.contains('glt-drag-hot')).toBe(false);
        jest.advanceTimersByTime(2000);
        expect(r.scrollTo).not.toHaveBeenCalled();
    });

    test('the end of the drag stops it', () => {
        const r = rig(30, 400);
        mount(r);
        scrollStripDuringDrag(460, 20);
        stopStripDragScroll();
        jest.advanceTimersByTime(2000);
        expect(r.scrollTo).not.toHaveBeenCalled();
    });

    test.each([
        ['the window losing focus', () => window.dispatchEvent(new Event('blur'))],
        ['the pointer leaving the page', () => document.documentElement.dispatchEvent(new Event('mouseleave'))],
    ])('%s stops it', (_name, fire) => {
        const r = rig(30, 400);
        mount(r);
        scrollStripDuringDrag(460, 20);
        fire();
        jest.advanceTimersByTime(2000);
        expect(r.scrollTo).not.toHaveBeenCalled();
    });

    test('a greyed-out arrow does nothing', () => {
        const r = rig(30, 400);
        mount(r);
        scrollStripDuringDrag(430, 20); // over ‹, at the start
        expect(r.prev.classList.contains('glt-drag-hot')).toBe(false);
        jest.advanceTimersByTime(2000);
        expect(r.scrollTo).not.toHaveBeenCalled();
    });

    test('reaching the end stops it', () => {
        const r = rig(6, 400);
        mount(r);
        scrollStripDuringDrag(460, 20);
        jest.advanceTimersByTime(300); // one page reaches the end
        r.strip.dispatchEvent(new Event('scroll'));
        frame();
        expect(r.next.disabled).toBe(true);
        expect(r.next.classList.contains('glt-drag-hot')).toBe(false);
        const calls = r.scrollTo.mock.calls.length;
        jest.advanceTimersByTime(2000);
        expect(r.scrollTo.mock.calls.length).toBe(calls);
    });

    test('a redraw stops it', () => {
        const r = rig(30, 400);
        mount(r);
        scrollStripDuringDrag(460, 20);
        disposeTabStrip();
        jest.advanceTimersByTime(2000);
        expect(r.scrollTo).not.toHaveBeenCalled();
    });
});

describe('where a drop can land', () => {
    test('a tab under the visible row takes it; a point past the row does not', () => {
        const r = rig(10, 400);
        mount(r);
        expect(pointInStripView(r.tabs[1], 200)).toBe(true);
        expect(pointInStripView(r.tabs[4], 430)).toBe(false);
    });

    test('a point in a fading edge does not count: the tab there can barely be seen', () => {
        const r = rig(10, 400);
        mount(r);
        r.strip.scrollLeft = 300;
        r.strip.dispatchEvent(new Event('scroll'));
        frame();
        // The row runs from x=10 to x=410 and fades 28px in from each edge.
        expect(pointInStripView(r.tabs[3], 20)).toBe(false);
        expect(pointInStripView(r.tabs[6], 400)).toBe(false);
        expect(pointInStripView(r.tabs[4], 200)).toBe(true);
    });

    test('at the start, nothing fades on the left, so the left edge still counts', () => {
        const r = rig(10, 400);
        mount(r);
        expect(pointInStripView(r.tabs[0], 15)).toBe(true);
        expect(pointInStripView(r.tabs[3], 400)).toBe(false);
    });

    test('with no one-line row (wrap, or move mode), every point counts', () => {
        const r = rig(10, 400);
        expect(pointInStripView(r.tabs[4], 5000)).toBe(true);
    });
});

describe('disposal', () => {
    test('a queued update after a redraw touches nothing', () => {
        const r = rig(10, 400);
        mount(r);
        r.strip.scrollLeft = 300;
        r.strip.dispatchEvent(new Event('scroll'));
        disposeTabStrip();
        frame();
        expect(r.prev.disabled).toBe(true); // still as mounted: the queued update did not run
        expect(r.bar.classList.contains(OVERFLOW_CLASS)).toBe(false);
    });

    test('the arrows stop working on a disposed row', () => {
        const r = rig(20, 400);
        mount(r);
        disposeTabStrip();
        r.next.click();
        expect(r.scrollTo).not.toHaveBeenCalled();
    });

    test('every observer is disconnected', () => {
        const disconnect = jest.fn();
        const original = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
        (globalThis as { ResizeObserver?: unknown }).ResizeObserver = jest.fn(() => ({
            observe: jest.fn(),
            disconnect,
        }));
        try {
            const r = rig(4, 400);
            mount(r);
            disposeTabStrip();
            expect(disconnect).toHaveBeenCalledTimes(1);
        } finally {
            (globalThis as { ResizeObserver?: unknown }).ResizeObserver = original;
        }
    });

    test('a late resize re-reveals the open tab until the user scrolls', () => {
        let fire: () => void = () => {};
        const original = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
        (globalThis as { ResizeObserver?: unknown }).ResizeObserver = jest.fn((cb: () => void) => {
            fire = cb;
            return { observe: jest.fn(), disconnect: jest.fn() };
        });
        try {
            const r = rig(10, 400, { active: 7 });
            mount(r);
            r.view.left = 0; // a tab before it widened and pushed it out again
            r.strip.dispatchEvent(new Event('scroll'));
            frame();
            r.scrollTo.mockClear();
            fire();
            frame();
            expect(r.scrollTo).toHaveBeenCalled();
            r.next.click();
            r.scrollTo.mockClear();
            fire();
            frame();
            expect(r.scrollTo).not.toHaveBeenCalled();
        } finally {
            (globalThis as { ResizeObserver?: unknown }).ResizeObserver = original;
        }
    });
});

// ---------------------------------------------------------------------------
// Re-review findings (2026-12-10)
// ---------------------------------------------------------------------------

describe('re-review: the row and the pointer', () => {
    function pointer(type: string, target: EventTarget, x: number, extra: Record<string, unknown> = {}): void {
        const e = new MouseEvent(type, {
            bubbles: true,
            cancelable: true,
            clientX: x,
            button: typeof extra.button === 'number' ? extra.button : 0,
            buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
        });
        const { button: _button, ...rest } = extra;
        Object.assign(e, { pointerType: 'mouse', ...rest });
        target.dispatchEvent(e);
    }

    function withResize(run: (fire: () => void) => void): void {
        let fire: () => void = () => {};
        const original = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
        (globalThis as { ResizeObserver?: unknown }).ResizeObserver = jest.fn((cb: () => void) => {
            fire = cb;
            return { observe: jest.fn(), disconnect: jest.fn() };
        });
        try {
            run(() => fire());
        } finally {
            (globalThis as { ResizeObserver?: unknown }).ResizeObserver = original;
        }
    }

    test('a native swipe (the browser cancels the pointer, then scrolls) is the user scrolling', () => {
        withResize((fire) => {
            const r = rig(10, 400, { active: 0 });
            mount(r);
            pointer('pointerdown', r.tabs[1], 300, { pointerType: 'touch' });
            pointer('pointercancel', window, 300, { pointerType: 'touch' });
            r.strip.scrollLeft = 500;
            r.strip.dispatchEvent(new Event('scroll'));
            r.scrollTo.mockClear();
            fire();
            frame();
            expect(r.scrollTo).not.toHaveBeenCalled();
            expect(r.strip.scrollLeft).toBe(500);
        });
    });

    test('a mouse press on a tab under the fade does not move the row before the click lands', () => {
        const r = rig(10, 400, { active: 0 });
        mount(r);
        r.scrollTo.mockClear();
        pointer('pointerdown', r.tabs[3], 350);
        r.tabs[3].querySelector<HTMLElement>('.tab-name')!.focus();
        pointer('pointerup', window, 350);
        expect(r.scrollTo).not.toHaveBeenCalled();
    });

    test('a vertical wheel over the row does not stop the open tab being kept in view', () => {
        withResize((fire) => {
            const r = rig(10, 400, { active: 7 });
            mount(r);
            r.strip.dispatchEvent(new WheelEvent('wheel', { deltaY: 120 }));
            r.view.left = 0;
            r.scrollTo.mockClear();
            fire();
            frame();
            expect(r.scrollTo).toHaveBeenCalled();
        });
    });

    test('a sideways wheel still counts as the user scrolling', () => {
        withResize((fire) => {
            const r = rig(10, 400, { active: 7 });
            mount(r);
            r.strip.dispatchEvent(new WheelEvent('wheel', { deltaX: 80 }));
            r.view.left = 0;
            r.scrollTo.mockClear();
            fire();
            frame();
            expect(r.scrollTo).not.toHaveBeenCalled();
        });
    });

    test('paging to the end with the keyboard keeps focus on the arrows', () => {
        const r = rig(10, 400);
        mount(r);
        r.next.focus();
        for (let i = 0; i < 5; i++) {
            r.next.click();
            r.strip.dispatchEvent(new Event('scroll'));
            frame();
        }
        expect(r.next.disabled).toBe(true);
        expect(document.activeElement).toBe(r.prev);
    });

    test('the window losing focus mid-drag ends the drag', () => {
        const r = rig(10, 400);
        mount(r);
        pointer('pointerdown', r.tabs[2], 300);
        pointer('pointermove', window, 200);
        expect(r.strip.classList.contains('glt-grabbing')).toBe(true);
        window.dispatchEvent(new Event('blur'));
        expect(r.strip.classList.contains('glt-grabbing')).toBe(false);
        pointer('pointermove', window, 100);
        expect(r.strip.scrollLeft).toBe(100);
    });

    test('a bar Gmail hides for a moment keeps its place and comes back to it', () => {
        withResize((fire) => {
            const r = rig(10, 400);
            mount(r);
            r.strip.scrollLeft = 300;
            r.strip.dispatchEvent(new Event('scroll'));
            frame();
            // Hidden: no box, and a hidden element reads scroll position 0.
            r.view.width = 0;
            r.view.left = 0;
            fire();
            frame();
            expect(r.bar.classList.contains(OVERFLOW_CLASS)).toBe(true);
            // Shown again in the same place.
            r.view.width = 400;
            fire();
            frame();
            expect(r.strip.scrollLeft).toBe(300);
        });
    });

    test('a redraw while the bar is hidden keeps the place it had', () => {
        const r = rig(10, 400);
        mount(r);
        r.strip.scrollLeft = 300;
        r.strip.dispatchEvent(new Event('scroll'));
        frame();
        r.view.width = 0;
        r.view.left = 0;
        disposeTabStrip();
        r.view.width = 400;
        mount(r);
        expect(r.strip.scrollLeft).toBe(300);
    });

    test('a few pixels of overflow: the arrows stay, never flicker (the hidden arrows keep their gap)', () => {
        const r = rig(4, 427); // content 432: overflows by 5 with the arrows hidden
        r.bar.style.columnGap = '8px';
        const nav = document.createElement('div');
        r.bar.insertBefore(nav, r.prev);
        nav.append(r.prev, r.next);
        Object.defineProperty(nav, 'offsetWidth', { get: () => 68 });
        mount(r);
        expect(r.bar.classList.contains(OVERFLOW_CLASS)).toBe(true);
        r.view.width = 427 - 68; // the arrows show and take exactly their own width
        r.strip.dispatchEvent(new Event('scroll'));
        frame();
        expect(r.bar.classList.contains(OVERFLOW_CLASS)).toBe(true);
    });

    test('a right-click leaves no press behind: a tab reached with the keyboard still comes into view', () => {
        const r = rig(10, 400, { active: 0 });
        mount(r);
        pointer('pointerdown', r.tabs[1], 150, { button: 2 });
        r.scrollTo.mockClear();
        r.tabs[6].querySelector<HTMLElement>('.tab-name')!.focus();
        expect(r.scrollTo).toHaveBeenCalled();
    });

    test('the window losing focus forgets a press that never got its release', () => {
        const r = rig(10, 400, { active: 0 });
        mount(r);
        pointer('pointerdown', r.tabs[1], 150);
        window.dispatchEvent(new Event('blur'));
        r.scrollTo.mockClear();
        r.tabs[6].querySelector<HTMLElement>('.tab-name')!.focus();
        expect(r.scrollTo).toHaveBeenCalled();
    });

    test('a cancelled touch that moves nothing (a page swipe, a pinch) is not the user scrolling the row', () => {
        withResize((fire) => {
            const r = rig(10, 400, { active: 7 });
            mount(r);
            pointer('pointerdown', r.tabs[1], 300, { pointerType: 'touch' });
            pointer('pointercancel', window, 300, { pointerType: 'touch' });
            r.view.left = 0; // a tab before it widened late; no scroll of the row's own
            r.scrollTo.mockClear();
            fire();
            frame();
            expect(r.scrollTo).toHaveBeenCalled();
        });
    });

    test('an arrow with focus when the tabs come to fit hands focus to the open tab', () => {
        const r = rig(10, 400, { active: 2 });
        mount(r);
        r.next.focus();
        r.view.width = 2000;
        r.strip.dispatchEvent(new Event('scroll'));
        frame();
        expect(document.activeElement).toBe(r.tabs[2].querySelector('.tab-name'));
    });

    test('a hidden row still lets an open tab menu follow (and close)', () => {
        const r = rig(10, 400);
        const onUpdate = jest.fn();
        mountTabStrip({ bar: r.bar, strip: r.strip, prev: r.prev, next: r.next, onUpdate });
        onUpdate.mockClear();
        r.view.width = 0;
        r.strip.dispatchEvent(new Event('scroll'));
        frame();
        expect(onUpdate).toHaveBeenCalled();
    });

    test('a redraw that mounts while the bar is still hidden comes back to the place', () => {
        withResize((fire) => {
            const r = rig(10, 400);
            mount(r);
            r.strip.scrollLeft = 300;
            r.strip.dispatchEvent(new Event('scroll'));
            frame();
            r.view.width = 0;
            r.view.left = 0;
            disposeTabStrip();
            // A hidden element ignores scroll writes.
            Object.defineProperty(r.strip, 'scrollLeft', {
                get: () => r.view.left,
                set: (v: number) => {
                    if (r.view.width > 0) r.view.left = Math.max(0, Math.min(v, 1080 - r.view.width));
                },
                configurable: true,
            });
            mount(r);
            r.view.width = 400;
            fire();
            frame();
            expect(r.strip.scrollLeft).toBe(300);
        });
    });

    test('a tab opened while Gmail hides the view is brought in once the row shows, not the old place', () => {
        const r = rig(10, 400, { active: 8 });
        mount(r);
        r.strip.scrollLeft = 600;
        r.strip.dispatchEvent(new Event('scroll'));
        frame();
        // Gmail hides the view, the row reads 0, and another tab opens.
        r.view.width = 0;
        r.view.left = 0;
        r.strip.dispatchEvent(new Event('scroll'));
        frame();
        r.tabs[8].classList.remove('active');
        r.tabs[1].classList.add('active');
        revealActiveTab();
        // Shown again: the next Gmail redraw brings the new tab in, and the
        // old place is not put back over it. A smooth scroll starts from 0
        // and lands later; a direct write before then cancels it.
        r.view.width = 400;
        let landing: number | null = null;
        const desc = Object.getOwnPropertyDescriptor(r.strip, 'scrollLeft')!;
        Object.defineProperty(r.strip, 'scrollLeft', {
            configurable: true,
            get: desc.get,
            set: (v: number) => {
                landing = null; // a direct write cancels a smooth scroll under way
                desc.set!.call(r.strip, v);
            },
        });
        r.scrollTo.mockImplementation((o: { left: number; behavior?: string }) => {
            if (o.behavior === 'smooth') landing = o.left;
            else desc.set!.call(r.strip, o.left);
        });
        revealActiveTab();
        r.strip.dispatchEvent(new Event('scroll'));
        frame();
        if (landing !== null) desc.set!.call(r.strip, landing);
        const start = 4 + 1 * (TAB_W + GAP);
        expect(r.strip.scrollLeft).toBeLessThanOrEqual(start);
    });

    test('a tab opened while the row is hidden is brought in when the row shows (not marked done unseen)', () => {
        const r = rig(10, 400, { active: 0 });
        mount(r);
        r.view.width = 0;
        r.tabs[0].classList.remove('active');
        r.tabs[8].classList.add('active');
        revealActiveTab(); // hidden: nothing can be measured
        r.view.width = 400;
        r.scrollTo.mockClear();
        revealActiveTab(); // the next Gmail redraw, row shown
        expect(r.scrollTo).toHaveBeenCalled();
    });

    test('a resize after the row was out of the page reveals the open tab, not the old place', () => {
        withResize((fire) => {
            const r = rig(10, 400, { active: 0 });
            mount(r);
            r.strip.scrollLeft = 500;
            r.strip.dispatchEvent(new Event('scroll'));
            frame();
            r.bar.remove(); // Gmail takes the bar out
            r.strip.dispatchEvent(new Event('scroll'));
            frame();
            document.body.appendChild(r.bar); // and puts it back
            r.view.left = 0; // a moved element starts again at 0
            fire();
            frame();
            expect(r.strip.scrollLeft).toBeLessThanOrEqual(1); // the open tab, first, is in view
        });
    });

    test('a cancelled touch that moved nothing does not turn the next reveal into a user scroll', () => {
        withResize((fire) => {
            const r = rig(10, 400, { active: 0 });
            mount(r);
            pointer('pointerdown', r.tabs[1], 300, { pointerType: 'touch' });
            pointer('pointercancel', window, 300, { pointerType: 'touch' });
            r.tabs[0].classList.remove('active');
            r.tabs[8].classList.add('active');
            revealActiveTab();
            r.strip.dispatchEvent(new Event('scroll'));
            frame();
            r.view.left = 0; // pushed out again by a late widening
            r.scrollTo.mockClear();
            fire();
            frame();
            expect(r.scrollTo).toHaveBeenCalled();
        });
    });

    test('a mostly vertical trackpad scroll is not the user moving the row', () => {
        withResize((fire) => {
            const r = rig(10, 400, { active: 7 });
            mount(r);
            r.strip.dispatchEvent(new WheelEvent('wheel', { deltaX: 2, deltaY: 60 }));
            r.view.left = 0;
            r.scrollTo.mockClear();
            fire();
            frame();
            expect(r.scrollTo).toHaveBeenCalled();
        });
    });

    test('two quick arrow presses page twice, from where the first is heading', () => {
        const r = rig(20, 400);
        mount(r);
        r.scrollTo.mockImplementation(() => {}); // a smooth scroll still under way
        r.next.click();
        r.next.click();
        expect(r.scrollTo).toHaveBeenLastCalledWith({ left: 2 * 340, behavior: 'smooth' });
    });

    test('a swipe or a press after an arrow press pages from where the row is, not where the glide was going', () => {
        const r = rig(20, 400);
        mount(r);
        r.scrollTo.mockImplementation(() => {}); // the glide never lands
        r.next.click(); // heading for 340
        r.strip.dispatchEvent(new WheelEvent('wheel', { deltaX: 60, deltaY: 0 }));
        r.strip.scrollLeft = 100; // the user's swipe took the row here
        r.next.click();
        expect(r.scrollTo).toHaveBeenLastCalledWith({ left: 100 + 340, behavior: 'smooth' });

        r.next.click(); // heading for 780
        pointer('pointerdown', r.tabs[2], 300, { pointerType: 'touch' });
        pointer('pointerup', window, 300, { pointerType: 'touch' });
        r.strip.scrollLeft = 200;
        r.next.click();
        expect(r.scrollTo).toHaveBeenLastCalledWith({ left: 200 + 340, behavior: 'smooth' });
    });

    test('a redraw mid-drag still swallows the click the release makes', () => {
        const r = rig(10, 400);
        mount(r);
        pointer('pointerdown', r.tabs[2], 300);
        pointer('pointermove', window, 200);
        disposeTabStrip();
        const r2 = rig(10, 400);
        mount(r2);
        const opened = jest.fn();
        r2.tabs[2].addEventListener('click', opened);
        r2.tabs[2].click();
        expect(opened).not.toHaveBeenCalled();
    });

    test('a redraw right after a hidden-then-shown row keeps its place', () => {
        withResize((fire) => {
            const r = rig(10, 400);
            mount(r);
            r.strip.scrollLeft = 300;
            r.strip.dispatchEvent(new Event('scroll'));
            frame();
            r.view.width = 0;
            r.view.left = 0;
            fire();
            frame();
            r.view.width = 400; // shown again, no update yet
            disposeTabStrip();
            mount(r);
            expect(r.strip.scrollLeft).toBe(300);
        });
    });

    test('a tab brought into view just before Gmail moves the bar keeps that place through the redraw', () => {
        const r = rig(10, 400, { active: 9 });
        mount(r);
        frame();
        // Another tab opens and is brought in; Gmail then moves the bar to the
        // new view (a moved element reads 0) and the bar is redrawn, before
        // any frame has run.
        r.tabs[9].classList.remove('active');
        r.tabs[1].classList.add('active');
        revealActiveTab();
        const target = r.strip.scrollLeft;
        const parent = document.createElement('section');
        document.body.appendChild(parent);
        parent.appendChild(r.bar);
        r.view.left = 0;
        disposeTabStrip();
        mount(r);
        expect(r.strip.scrollLeft).toBe(target);
    });
});
