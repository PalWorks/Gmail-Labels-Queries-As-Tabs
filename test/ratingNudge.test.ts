// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * ratingNudge.test.ts
 *
 * When the rating ask appears in the tab bar, and how it goes away.
 */

import {
    isDue,
    freshState,
    parseState,
    afterRate,
    afterNotNow,
    afterNever,
    createRatingNudge,
    RATING_MIN_DAYS,
    RATING_MIN_CLICKS,
    RATING_SNOOZE_DAYS,
    RATING_MAX_SHOWS,
    STORE_REVIEWS_URL,
    initRatingNudge,
    ratingNudgeDue,
    resetRatingNudgeForTests,
    RATING_STORAGE_KEY,
    recordTabClick,
    isMomentDue,
    anyDue,
    afterSuccess,
    recordSuccess,
    RATING_MOMENT_AT,
    RATING_MOMENT_GAP_DAYS,
} from '../src/modules/ratingNudge';

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 10, 1);

/** A user who qualifies: past the waiting period, with enough clicks. */
const qualified = () => ({ ...freshState(T0), tabClicks: RATING_MIN_CLICKS });

describe('isDue', () => {
    test('not before the waiting period, however many clicks', () => {
        expect(isDue(qualified(), T0 + (RATING_MIN_DAYS - 1) * DAY)).toBe(false);
        expect(isDue(qualified(), T0 + RATING_MIN_DAYS * DAY)).toBe(true);
    });

    test('not before enough clicks, however long installed', () => {
        expect(isDue({ ...qualified(), tabClicks: RATING_MIN_CLICKS - 1 }, T0 + 365 * DAY)).toBe(false);
    });

    test('"Rate it" and "Don\'t ask again" end it for good', () => {
        const later = T0 + 400 * DAY;
        expect(isDue(afterRate(qualified()), later)).toBe(false);
        expect(isDue(afterNever(qualified()), later)).toBe(false);
    });

    test('"Not now" waits the snooze period, then asks again', () => {
        const now = T0 + RATING_MIN_DAYS * DAY;
        const s = afterNotNow(qualified(), now);
        expect(isDue(s, now + (RATING_SNOOZE_DAYS - 1) * DAY)).toBe(false);
        expect(isDue(s, now + RATING_SNOOZE_DAYS * DAY)).toBe(true);
    });

    test('"Not now" never undoes a "Don\'t ask again" made in another tab', () => {
        expect(afterNotNow(afterNever(qualified()), T0).done).toBe(true);
    });

    test(`stops after ${RATING_MAX_SHOWS} "Not now"s`, () => {
        let s = qualified();
        let now = T0 + RATING_MIN_DAYS * DAY;
        for (let i = 0; i < RATING_MAX_SHOWS; i++) {
            s = afterNotNow(s, now);
            now += RATING_SNOOZE_DAYS * DAY;
        }
        expect(isDue(s, now + 365 * DAY)).toBe(false);
    });
});

describe('parseState', () => {
    test('a missing or malformed record starts fresh rather than throw', () => {
        expect(parseState(undefined, T0)).toEqual(freshState(T0));
        expect(parseState({ firstSeen: 'x', tabClicks: -4, done: 'yes' }, T0)).toEqual(freshState(T0));
    });
});

describe('the element', () => {
    beforeEach(() => resetRatingNudgeForTests());

    test('three buttons, each saying what it does', () => {
        const el = createRatingNudge();
        expect([...el.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
            'Rate it',
            'Not now',
            "Don't ask again",
        ]);
    });

    test('asks for a rating, never for a particular one', () => {
        expect(createRatingNudge().textContent).not.toMatch(/5|five|star/i);
    });

    test('"Rate it" opens the store reviews page in a new tab', () => {
        const open = jest.spyOn(window, 'open').mockImplementation(() => null);
        createRatingNudge().querySelector<HTMLButtonElement>('.rating-nudge-rate')!.click();
        expect(open).toHaveBeenCalledWith(STORE_REVIEWS_URL, '_blank', 'noopener,noreferrer');
        open.mockRestore();
    });
});

describe('initRatingNudge with chrome.storage', () => {
    let store: Record<string, unknown>;
    let listeners: Array<(changes: any, area: string) => void>;

    beforeEach(() => {
        resetRatingNudgeForTests();
        store = {};
        listeners = [];
        (global as any).chrome = {
            runtime: { id: 'test' },
            storage: {
                local: {
                    get: jest.fn(async (key: string) => (key in store ? { [key]: store[key] } : {})),
                    set: jest.fn(async (items: Record<string, unknown>) => Object.assign(store, items)),
                },
                onChanged: { addListener: jest.fn((fn: any) => listeners.push(fn)) },
            },
        };
    });

    afterEach(() => {
        delete (global as any).chrome;
    });

    test('a first run records when it started and is not due', async () => {
        await initRatingNudge(() => {});
        expect(store[RATING_STORAGE_KEY]).toMatchObject({ tabClicks: 0, done: false });
        expect(ratingNudgeDue()).toBe(false);
    });

    test('a qualified user is due, and the bar is told to redraw', async () => {
        store[RATING_STORAGE_KEY] = {
            ...freshState(Date.now() - (RATING_MIN_DAYS + 1) * DAY),
            tabClicks: RATING_MIN_CLICKS,
        };
        const redraw = jest.fn();
        await initRatingNudge(redraw);
        expect(ratingNudgeDue()).toBe(true);
        expect(redraw).toHaveBeenCalled();
    });

    test('clicks are counted in one batched write, and the bar is told once it becomes due', async () => {
        jest.useFakeTimers();
        try {
            store[RATING_STORAGE_KEY] = {
                ...freshState(Date.now() - (RATING_MIN_DAYS + 1) * DAY),
                tabClicks: RATING_MIN_CLICKS - 2,
            };
            const redraw = jest.fn();
            await initRatingNudge(redraw);
            expect(ratingNudgeDue()).toBe(false);
            const writesBefore = (chrome.storage.local.set as jest.Mock).mock.calls.length;
            recordTabClick();
            recordTabClick();
            recordTabClick();
            jest.advanceTimersByTime(2100);
            jest.useRealTimers();
            await new Promise((r) => setTimeout(r, 0));
            expect((chrome.storage.local.set as jest.Mock).mock.calls.length - writesBefore).toBe(1);
            expect((store[RATING_STORAGE_KEY] as any).tabClicks).toBe(RATING_MIN_CLICKS + 1);
            expect(ratingNudgeDue()).toBe(true);
            expect(redraw).toHaveBeenCalledTimes(1);
        } finally {
            jest.useRealTimers();
        }
    });

    test('"Don\'t ask again" in another tab takes the ask away here too', async () => {
        store[RATING_STORAGE_KEY] = {
            ...freshState(Date.now() - (RATING_MIN_DAYS + 1) * DAY),
            tabClicks: RATING_MIN_CLICKS,
        };
        const redraw = jest.fn();
        await initRatingNudge(redraw);
        expect(ratingNudgeDue()).toBe(true);
        redraw.mockClear();
        listeners.forEach((fn) =>
            fn(
                { [RATING_STORAGE_KEY]: { newValue: { ...(store[RATING_STORAGE_KEY] as object), done: true } } },
                'local'
            )
        );
        expect(ratingNudgeDue()).toBe(false);
        expect(redraw).toHaveBeenCalledTimes(1);
    });
});

describe('the one-off ask at the third successful moment (1.11.0)', () => {
    const withSuccesses = (n: number, base = freshState(T0)) => ({ ...base, successes: n });

    test('the third success brings it, the first and second do not, whatever the days and clicks', () => {
        expect(RATING_MOMENT_AT).toBe(3);
        expect(isMomentDue(withSuccesses(1), T0)).toBe(false);
        expect(isMomentDue(withSuccesses(2), T0)).toBe(false);
        expect(isMomentDue(withSuccesses(3), T0)).toBe(true);
        expect(isDue(withSuccesses(3), T0)).toBe(false);
        expect(anyDue(withSuccesses(3), T0)).toBe(true);
    });

    test('its "Not now" is not one of the three showings, and ends only this ask', () => {
        const after = afterNotNow(withSuccesses(3), T0);
        expect(after.shows).toBe(0);
        expect(after.momentAsked).toBe(true);
        expect(after.done).toBe(false);
        expect(isMomentDue(after, T0 + 400 * DAY)).toBe(false);
    });

    test('the regular ask does not follow straight after it', () => {
        const after = afterNotNow({ ...qualified(), successes: 3 }, T0 + RATING_MIN_DAYS * DAY);
        expect(isDue(after, T0 + RATING_MIN_DAYS * DAY + DAY)).toBe(false);
        expect(isDue(after, T0 + RATING_MIN_DAYS * DAY + RATING_SNOOZE_DAYS * DAY)).toBe(true);
        // and its own three showings are all still to come
        expect(after.shows).toBe(0);
    });

    test('it waits a week after a "Not now" on the regular ask', () => {
        const notNow = afterNotNow(qualified(), T0);
        const ready = withSuccesses(3, notNow);
        expect(isMomentDue(ready, T0 + DAY)).toBe(false);
        expect(isMomentDue(ready, T0 + RATING_MOMENT_GAP_DAYS * DAY)).toBe(true);
    });

    test('"Rate it" and "Don\'t ask again" end both asks', () => {
        expect(anyDue(afterRate(withSuccesses(5)), T0)).toBe(false);
        expect(anyDue(afterNever({ ...qualified(), successes: 5 }), T0 + 400 * DAY)).toBe(false);
    });

    test('a stored state from 1.10.0 reads with no successes and no moment asked', () => {
        const old = { firstSeen: T0, tabClicks: 4, done: false, snoozedUntil: 0, shows: 1 };
        expect(parseState(old, T0)).toMatchObject({ successes: 0, momentAsked: false, shows: 1 });
        expect(afterSuccess(parseState(old, T0)).successes).toBe(1);
    });

    describe('recordSuccess with chrome.storage', () => {
        let store: Record<string, unknown>;
        beforeEach(() => {
            resetRatingNudgeForTests();
            store = {};
            (global as any).chrome = {
                runtime: { id: 'test' },
                storage: {
                    local: {
                        get: jest.fn(async (key: string) => (key in store ? { [key]: store[key] } : {})),
                        set: jest.fn(async (items: Record<string, unknown>) => Object.assign(store, items)),
                    },
                    onChanged: { addListener: jest.fn() },
                },
            };
        });
        afterEach(() => {
            delete (global as any).chrome;
        });

        test('the third success shows the ask and tells the bar to redraw, once', async () => {
            const redraw = jest.fn();
            await initRatingNudge(redraw);
            await recordSuccess();
            await recordSuccess();
            expect(ratingNudgeDue()).toBe(false);
            expect(redraw).not.toHaveBeenCalled();
            await recordSuccess();
            expect(ratingNudgeDue()).toBe(true);
            expect(redraw).toHaveBeenCalledTimes(1);
            await recordSuccess();
            expect(redraw).toHaveBeenCalledTimes(1);
            expect((store[RATING_STORAGE_KEY] as any).successes).toBe(4);
        });

        test('successes landing together are all counted (writes run one after another)', async () => {
            await initRatingNudge(jest.fn());
            await Promise.all([recordSuccess(), recordSuccess(), recordSuccess()]);
            expect((store[RATING_STORAGE_KEY] as any).successes).toBe(3);
        });

        test('an answer in a tab cut off by an update says so, instead of being lost quietly', async () => {
            await initRatingNudge(jest.fn());
            (global as any).chrome.runtime.id = undefined;
            const nudge = createRatingNudge();
            document.body.appendChild(nudge);
            nudge.querySelector<HTMLButtonElement>('.rating-nudge-never')!.click();
            await new Promise((r) => setTimeout(r, 0));
            expect(document.querySelector('.gmail-tabs-modal')).not.toBeNull();
            document.body.innerHTML = '';
        });

        test('a storage failure is swallowed', async () => {
            (global as any).chrome.storage.local.get = jest.fn(async () => {
                throw new Error('gone');
            });
            await expect(recordSuccess()).resolves.toBeUndefined();
        });
    });
});
