// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * wizardView.test.ts
 *
 * The shared wizard. Both onboarding surfaces mount this, so a failure here is
 * a failure in two places at once.
 *
 * The emphasis is on the parts that are easy to get wrong and invisible when
 * they are: that the caption always says what the animation is showing, that
 * the theme chooser only appears where it belongs, and that a failed save is
 * reported rather than swallowed.
 */

import { createWizard, WizardHandle } from '../../src/modules/onboarding/wizardView';
import {
    SLIDES,
    SENDER_ICONS_SLIDE_INDEX,
    FINISH_LABEL,
    THEME_SLIDE_INDEX,
    DEMO_DROP,
    DEMO_TABS,
} from '../../src/modules/onboarding/wizardContent';
import { Theme } from '../../src/utils/storage';

function makeHost(overrides: Record<string, unknown> = {}) {
    return {
        loadTheme: jest.fn().mockResolvedValue('light' as Theme),
        saveTheme: jest.fn().mockResolvedValue(undefined),
        applyTheme: jest.fn(),
        // Gmail is light in these tests unless a test says otherwise.
        resolveSystem: jest.fn().mockReturnValue('light' as const),
        onFinish: jest.fn(),
        onError: jest.fn(),
        ...overrides,
    };
}

async function settle(): Promise<void> {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
}

let wizard: WizardHandle | null = null;

function mount(host: ReturnType<typeof makeHost>): HTMLElement {
    wizard = createWizard(host);
    document.body.appendChild(wizard.element);
    return wizard.element;
}

beforeEach(() => {
    document.body.innerHTML = '';
    jest.clearAllMocks();
});

afterEach(() => {
    wizard?.destroy();
    wizard = null;
});

describe('slides', () => {
    test('opens on the first slide', () => {
        const root = mount(makeHost());
        expect(root.querySelector('.glt-ob-title')?.textContent).toBe(SLIDES[0].title);
        expect(root.querySelector('.glt-ob-step')?.textContent).toBe('Step 1 of ' + SLIDES.length);
    });

    test('Next walks forward and Back walks back', () => {
        const root = mount(makeHost());
        const next = root.querySelector('.glt-ob-next') as HTMLElement;

        next.click();
        expect(root.querySelector('.glt-ob-title')?.textContent).toBe(SLIDES[1].title);

        (root.querySelector('.glt-ob-back') as HTMLElement).click();
        expect(root.querySelector('.glt-ob-title')?.textContent).toBe(SLIDES[0].title);
    });

    test('Back is hidden on the first slide, because there is nowhere to go', () => {
        const root = mount(makeHost());
        expect((root.querySelector('.glt-ob-back') as HTMLElement).hidden).toBe(true);

        (root.querySelector('.glt-ob-next') as HTMLElement).click();
        expect((root.querySelector('.glt-ob-back') as HTMLElement).hidden).toBe(false);
    });

    test('every slide names what the demo is doing', () => {
        // The caption is the fallback for every case where the motion does not
        // land: skipped ahead, background tab, reduced motion. A slide without
        // one is a slide that can say nothing at all.
        const root = mount(makeHost());
        for (let i = 0; i < SLIDES.length; i++) {
            wizard!.goTo(i);
            const text = root.querySelector('.glt-ob-caption')?.textContent ?? '';
            expect(text.length).toBeGreaterThan(0);
            expect(text).toBe(SLIDES[i].caption);
        }
    });

    test('the caption is announced, not just drawn', () => {
        // The demo itself is aria-hidden: it is decorative motion. Without a
        // live region the whole demonstration is silent to a screen reader.
        const root = mount(makeHost());
        const live = root.querySelector('.glt-ob-sr');
        expect(live?.getAttribute('aria-live')).toBe('polite');
        expect(live?.textContent).toBe(SLIDES[0].caption);
        expect(root.querySelector('.glt-ob-stage')?.getAttribute('aria-hidden')).toBe('true');
    });

    test('arrow keys move between slides', () => {
        const root = mount(makeHost());
        root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        expect(wizard!.current()).toBe(1);
        root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
        expect(wizard!.current()).toBe(0);
    });

    test('walking off either end does nothing rather than throwing', () => {
        mount(makeHost());
        expect(() => wizard!.goTo(-1)).not.toThrow();
        expect(wizard!.current()).toBe(0);
        wizard!.goTo(SLIDES.length - 1);
        expect(() => wizard!.goTo(SLIDES.length)).not.toThrow();
        expect(wizard!.current()).toBe(SLIDES.length - 1);
    });

    test('copy marked as code is rendered as code, not as text', () => {
        const root = mount(makeHost());
        wizard!.goTo(1);
        expect(root.querySelector('.glt-ob-bodytext code')?.textContent).toBe('is:unread has:attachment');
    });
});

describe('the theme chooser', () => {
    test('appears only on the last slide', () => {
        const root = mount(makeHost());
        const grid = root.querySelector('.glt-ob-themes') as HTMLElement;

        for (let i = 0; i < THEME_SLIDE_INDEX; i++) {
            wizard!.goTo(i);
            expect(grid.hidden).toBe(true);
        }
        wizard!.goTo(THEME_SLIDE_INDEX);
        expect(grid.hidden).toBe(false);
    });

    test('the final button says what happens next', () => {
        const root = mount(makeHost());
        wizard!.goTo(THEME_SLIDE_INDEX);
        expect(root.querySelector('.glt-ob-next')?.textContent).toBe(FINISH_LABEL);
    });

    test('opens on the theme already saved', async () => {
        const host = makeHost({ loadTheme: jest.fn().mockResolvedValue('dark' as Theme) });
        const root = mount(host);
        await settle();

        expect(root.querySelectorAll('.glt-ob-theme')[1].getAttribute('aria-pressed')).toBe('true');
        expect(root.dataset.resolved).toBe('dark');
    });

    test('choosing one retints the wizard, tells the host, and persists it', async () => {
        const host = makeHost();
        const root = mount(host);
        wizard!.goTo(THEME_SLIDE_INDEX);

        (root.querySelectorAll('.glt-ob-theme')[1] as HTMLElement).click();
        await settle();

        expect(root.dataset.resolved).toBe('dark');
        expect(host.applyTheme).toHaveBeenCalledWith('dark');
        expect(host.saveTheme).toHaveBeenCalledWith('dark');
    });

    test('exactly one card is pressed at a time', async () => {
        const root = mount(makeHost());
        wizard!.goTo(THEME_SLIDE_INDEX);
        (root.querySelectorAll('.glt-ob-theme')[1] as HTMLElement).click();
        await settle();

        const pressed = [...root.querySelectorAll('.glt-ob-theme')].filter(
            (b) => b.getAttribute('aria-pressed') === 'true'
        );
        expect(pressed.length).toBe(1);
    });

    test('a failed save is reported, not swallowed', async () => {
        const host = makeHost({ saveTheme: jest.fn().mockRejectedValue(new Error('storage is gone')) });
        const root = mount(host);
        wizard!.goTo(THEME_SLIDE_INDEX);

        (root.querySelectorAll('.glt-ob-theme')[1] as HTMLElement).click();
        await settle();

        expect(host.onError).toHaveBeenCalled();
    });

    test('the preview still repaints when the save fails', async () => {
        // Deliberate: nothing is lost by showing a theme that did not persist,
        // and reverting under the user's cursor is the more confusing failure.
        const host = makeHost({ saveTheme: jest.fn().mockRejectedValue(new Error('nope')) });
        const root = mount(host);
        wizard!.goTo(THEME_SLIDE_INDEX);

        (root.querySelectorAll('.glt-ob-theme')[1] as HTMLElement).click();
        await settle();

        expect(root.dataset.resolved).toBe('dark');
    });

    test('a failed read still opens the wizard', async () => {
        const host = makeHost({ loadTheme: jest.fn().mockRejectedValue(new Error('no storage')) });
        const root = mount(host);
        await settle();

        expect(root.querySelector('.glt-ob-title')?.textContent).toBe(SLIDES[0].title);
        expect(host.onError).toHaveBeenCalled();
    });
});

describe('finishing and dismissing', () => {
    test('the last slide finishes rather than walking off the end', () => {
        const host = makeHost();
        const root = mount(host);
        wizard!.goTo(THEME_SLIDE_INDEX);

        (root.querySelector('.glt-ob-next') as HTMLElement).click();

        expect(host.onFinish).toHaveBeenCalledTimes(1);
    });

    test('finishing calls onComplete before onFinish; closing calls only onFinish', () => {
        const order: string[] = [];
        const host = makeHost({
            showClose: true,
            onComplete: jest.fn(() => order.push('complete')),
            onFinish: jest.fn(() => order.push('finish')),
        });
        const root = mount(host);
        (root.querySelector('.glt-ob-close') as HTMLElement).click();
        expect(order).toEqual(['finish']);
        wizard!.goTo(THEME_SLIDE_INDEX);
        (root.querySelector('.glt-ob-next') as HTMLElement).click();
        expect(order).toEqual(['finish', 'complete', 'finish']);
    });

    test('a close control appears only when the host asks for one', () => {
        const root = mount(makeHost({ showClose: true }));
        expect(root.querySelector('.glt-ob-close')).not.toBeNull();

        wizard!.destroy();
        wizard = null;

        const plain = mount(makeHost());
        expect(plain.querySelector('.glt-ob-close')).toBeNull();
    });

    test('destroy cancels pending animation steps', async () => {
        // Slide 1 schedules four staged changes. Tearing down mid-sequence
        // must not leave timers writing to a detached tree.
        const root = mount(makeHost());
        const stage = root.querySelector('.glt-ob-stage') as HTMLElement;
        wizard!.destroy();
        const after = stage.dataset.bar;

        await new Promise((r) => setTimeout(r, 60));
        expect(stage.dataset.bar).toBe(after);
        wizard = null;
    });

    test('destroy removes the wizard from the page', () => {
        mount(makeHost());
        expect(document.querySelector('.glt-ob')).not.toBeNull();
        wizard!.destroy();
        expect(document.querySelector('.glt-ob')).toBeNull();
        wizard = null;
    });
});

// ---------------------------------------------------------------------------
// 'system' means Gmail, not the OS
//
// The case that shipped broken in 1.6.0: a dark desktop, a light Gmail, and
// 'system' selected. The wizard asked matchMedia and painted itself dark over
// a light inbox. No test caught it, because every theme test asserted a
// forced 'light' or 'dark' and none exercised the one mode where the two
// sources can disagree.
// ---------------------------------------------------------------------------

describe("'system' follows the host, never the operating system", () => {
    /**
     * Make the OS say dark, so a wizard that asks it gets a different answer
     * from the one the host gives. jsdom does not implement matchMedia, so it
     * is defined rather than spied on.
     */
    let realMatchMedia: unknown;

    beforeEach(() => {
        realMatchMedia = (window as any).matchMedia;
        (window as any).matchMedia = (q: string) => ({
            matches: q.includes('prefers-color-scheme: dark'),
            media: q,
            addEventListener: jest.fn(),
            removeEventListener: jest.fn(),
        });
    });

    afterEach(() => {
        (window as any).matchMedia = realMatchMedia;
    });

    test('a dark desktop does not darken the wizard when Gmail is light', async () => {
        const host = makeHost({
            loadTheme: jest.fn().mockResolvedValue('system' as Theme),
            resolveSystem: jest.fn().mockReturnValue('light' as const),
        });
        const root = mount(host);
        await settle();

        expect(root.dataset.resolved).toBe('light');
    });

    test('and a light desktop does not lighten it when Gmail is dark', async () => {
        const host = makeHost({
            loadTheme: jest.fn().mockResolvedValue('system' as Theme),
            resolveSystem: jest.fn().mockReturnValue('dark' as const),
        });
        const root = mount(host);
        await settle();

        expect(root.dataset.resolved).toBe('dark');
    });

    test('choosing System asks the host rather than assuming', async () => {
        const host = makeHost({ resolveSystem: jest.fn().mockReturnValue('dark' as const) });
        const root = mount(host);
        wizard!.goTo(THEME_SLIDE_INDEX);

        (root.querySelectorAll('.glt-ob-theme')[2] as HTMLElement).click();
        await settle();

        expect(host.resolveSystem).toHaveBeenCalled();
        expect(root.dataset.resolved).toBe('dark');
    });

    test('an explicit choice ignores the host entirely', async () => {
        const host = makeHost({ resolveSystem: jest.fn().mockReturnValue('dark' as const) });
        const root = mount(host);
        wizard!.goTo(THEME_SLIDE_INDEX);

        (root.querySelectorAll('.glt-ob-theme')[0] as HTMLElement).click();
        await settle();

        expect(root.dataset.resolved).toBe('light');
    });

    test('re-resolves as it steps, because Gmail paints its background late', () => {
        // The theme detected when the wizard opened can be wrong a second
        // later. See ADR-015.
        const resolveSystem = jest.fn().mockReturnValue('light' as const);
        const root = mount(makeHost({ resolveSystem }));
        wizard!.goTo(THEME_SLIDE_INDEX);
        (root.querySelectorAll('.glt-ob-theme')[2] as HTMLElement).click();
        expect(root.dataset.resolved).toBe('light');

        resolveSystem.mockReturnValue('dark');
        wizard!.goTo(0);

        expect(root.dataset.resolved).toBe('dark');
    });
});

describe('the drop slide (1.12.0)', () => {
    const dropSlide = (): number => SLIDES.findIndex((s) => s.title.startsWith('Drop an email on a tab'));
    const before = DEMO_TABS.find((t) => t.key === DEMO_DROP.tab)!.count;

    test('is in the tour, before cleanup rules, and the first slide names the shortcuts', () => {
        expect(dropSlide()).toBeGreaterThan(0);
        expect(SLIDES[dropSlide() + 1].title).toBe('See who each email is from');
        expect(SLIDES[dropSlide() + 2].title).toMatch(/^Cleanup rules/);
        const first = SLIDES[0].body.map((b) => ('text' in b ? b.text : b.code)).join('');
        expect(first).toContain('Alt+Shift+1 to 9');
    });

    test('carries a row onto one tab, lights only that tab, then files it with a note', () => {
        jest.useFakeTimers();
        try {
            const root = mount(makeHost());
            wizard!.goTo(dropSlide());
            const tab = root.querySelector<HTMLElement>(`.glt-ob-tab[data-tab="${DEMO_DROP.tab}"]`)!;
            const row = root.querySelectorAll<HTMLElement>('.glt-ob-row')[DEMO_DROP.row];
            jest.advanceTimersByTime(500);
            expect(row.classList.contains('is-grabbed')).toBe(true);
            expect(root.querySelector('.glt-ob-ghost')!.classList.contains('is-on')).toBe(true);
            jest.advanceTimersByTime(1000);
            expect(root.querySelectorAll('.glt-ob-tab.is-droptarget')).toHaveLength(1);
            expect(tab.classList.contains('is-droptarget')).toBe(true);
            jest.advanceTimersByTime(1300);
            expect(tab.classList.contains('is-droptarget')).toBe(false);
            expect(row.classList.contains('is-leaving')).toBe(true);
            expect(tab.querySelector('.glt-ob-count')!.textContent).toBe(String(before + 1));
            const inboxCount = DEMO_TABS.find((t) => t.key === 'inbox')!.count;
            expect(root.querySelector('.glt-ob-tab[data-tab="inbox"] .glt-ob-count')!.textContent).toBe(
                String(inboxCount - 1)
            );
            const toast = root.querySelector('.glt-ob-toast')!;
            expect(toast.classList.contains('is-on')).toBe(true);
            expect(toast.textContent).toBe(DEMO_DROP.toast);
        } finally {
            jest.useRealTimers();
        }
    });

    test('leaving the slide puts the row, the count and the note back', () => {
        jest.useFakeTimers();
        try {
            const root = mount(makeHost());
            wizard!.goTo(dropSlide());
            jest.advanceTimersByTime(3500);
            wizard!.goTo(dropSlide() + 1);
            const tab = root.querySelector<HTMLElement>(`.glt-ob-tab[data-tab="${DEMO_DROP.tab}"]`)!;
            expect(root.querySelector('.glt-ob-row.is-leaving')).toBeNull();
            expect(root.querySelector('.glt-ob-toast.is-on')).toBeNull();
            expect(root.querySelector('.glt-ob-ghost.is-on')).toBeNull();
            expect(tab.querySelector('.glt-ob-count')!.textContent).toBe(String(before));
            expect(root.querySelector('.glt-ob-tab[data-tab="inbox"] .glt-ob-count')!.textContent).toBe(
                String(DEMO_TABS.find((t) => t.key === 'inbox')!.count)
            );
        } finally {
            jest.useRealTimers();
        }
    });
});

describe('the sender icons slide (1.12.0)', () => {
    afterEach(() => wizard?.destroy());

    test('icons appear on the rows only on their slide', () => {
        jest.useFakeTimers();
        try {
            const root = mount(makeHost());
            const stage = root.querySelector<HTMLElement>('.glt-ob-stage')!;
            expect(root.querySelectorAll('.glt-ob-row .glt-ob-sicon').length).toBe(
                root.querySelectorAll('.glt-ob-row').length
            );
            wizard!.goTo(SENDER_ICONS_SLIDE_INDEX);
            expect(SLIDES[SENDER_ICONS_SLIDE_INDEX].title).toBe('See who each email is from');
            jest.advanceTimersByTime(400);
            expect(stage.dataset.icons).toBe('on');
            wizard!.goTo(SENDER_ICONS_SLIDE_INDEX + 1);
            expect(stage.dataset.icons).toBe('off');
        } finally {
            jest.useRealTimers();
        }
    });

    test('over Gmail, a switch on the slide shows and saves the setting', async () => {
        const save = jest.fn().mockResolvedValue(undefined);
        const root = mount(makeHost({ senderIcons: { load: jest.fn().mockResolvedValue(true), save } }));
        await settle();
        const row = root.querySelector<HTMLElement>('.glt-ob-switchrow')!;
        const box = row.querySelector<HTMLInputElement>('input')!;
        expect(row.hidden).toBe(true);
        wizard!.goTo(SENDER_ICONS_SLIDE_INDEX);
        expect(row.hidden).toBe(false);
        expect(box.checked).toBe(true);
        expect(box.getAttribute('role')).toBe('switch');
        box.click();
        expect(save).toHaveBeenCalledWith(false);
    });

    test('a failed save puts the switch back and reports it', async () => {
        const host = makeHost({
            senderIcons: { load: jest.fn().mockResolvedValue(true), save: jest.fn().mockRejectedValue(new Error('x')) },
        });
        const root = mount(host);
        await settle();
        wizard!.goTo(SENDER_ICONS_SLIDE_INDEX);
        const box = root.querySelector<HTMLInputElement>('.glt-ob-switchrow input')!;
        box.click();
        await settle();
        expect(box.checked).toBe(true);
        expect(host.onError).toHaveBeenCalled();
    });

    test('with nowhere to save it (the welcome page), the slide has no switch', () => {
        const root = mount(makeHost());
        wizard!.goTo(SENDER_ICONS_SLIDE_INDEX);
        expect(root.querySelector('.glt-ob-switchrow')).toBeNull();
    });
});
