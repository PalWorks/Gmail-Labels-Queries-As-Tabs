// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * senderIconsChip.test.ts
 *
 * "Sender icons are on" at the end of the bar (1.12.0, ADR-045): when it
 * shows, that it stops, and what each answer saves.
 */

import {
    chipApplies,
    createSenderIconsChip,
    freshChipState,
    initSenderIconsChip,
    parseChipState,
    resetSenderIconsChipForTests,
    senderIconsChipDue,
    SENDER_CHIP_MAX_VISITS,
    SENDER_CHIP_STORAGE_KEY,
    startsShowing,
} from '../src/modules/senderIconsChip';
import { Settings } from '../src/utils/storage';

function settings(over: Partial<Settings> = {}): Settings {
    return {
        tabs: [],
        rules: [],
        theme: 'system',
        showUnreadCount: true,
        senderIcons: true,
        senderIconsFavicons: true,
        senderIconsDomain: true,
        senderIconsMailbox: 'initial',
        ...over,
    };
}

async function settle(): Promise<void> {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
}

describe('when the chip applies', () => {
    test('only while icons are on and nobody has chosen', () => {
        expect(chipApplies(settings())).toBe(true);
        expect(chipApplies(settings({ senderIcons: false }))).toBe(false);
        expect(chipApplies(settings({ senderIconsChoice: true }))).toBe(false);
        expect(chipApplies(null)).toBe(false);
    });

    test(`on the first ${SENDER_CHIP_MAX_VISITS} visits, until answered`, () => {
        expect(startsShowing(freshChipState(), settings())).toBe(true);
        expect(startsShowing({ visits: SENDER_CHIP_MAX_VISITS - 1, done: false }, settings())).toBe(true);
        expect(startsShowing({ visits: SENDER_CHIP_MAX_VISITS, done: false }, settings())).toBe(false);
        expect(startsShowing({ visits: 0, done: true }, settings())).toBe(false);
    });

    test('a malformed record starts over rather than throw', () => {
        expect(parseChipState('nonsense')).toEqual(freshChipState());
        expect(parseChipState({ visits: -3, done: 'yes' })).toEqual({ visits: 0, done: false });
    });
});

describe('the chip on the bar', () => {
    let store: Record<string, unknown>;

    beforeEach(() => {
        resetSenderIconsChipForTests();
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
        document.body.innerHTML = '';
    });

    test('a page load is counted once, however often the bar redraws', async () => {
        await initSenderIconsChip(() => {});
        expect(senderIconsChipDue(settings())).toBe(true);
        expect(senderIconsChipDue(settings())).toBe(true);
        await settle();
        expect(store[SENDER_CHIP_STORAGE_KEY]).toEqual({ visits: 1, done: false });
    });

    test('nothing shows, and nothing is counted, before settings are known', async () => {
        await initSenderIconsChip(() => {});
        expect(senderIconsChipDue(null)).toBe(false);
        await settle();
        expect(store[SENDER_CHIP_STORAGE_KEY]).toBeUndefined();
    });

    test('after the last visit it no longer shows', async () => {
        store[SENDER_CHIP_STORAGE_KEY] = { visits: SENDER_CHIP_MAX_VISITS, done: false };
        await initSenderIconsChip(() => {});
        expect(senderIconsChipDue(settings())).toBe(false);
    });

    test('a choice made elsewhere (Settings, the tour) takes it away at once', async () => {
        await initSenderIconsChip(() => {});
        expect(senderIconsChipDue(settings())).toBe(true);
        expect(senderIconsChipDue(settings({ senderIconsChoice: true }))).toBe(false);
    });

    test('two buttons, each saying what it does', () => {
        const chip = createSenderIconsChip({ save: jest.fn(), notify: jest.fn() });
        expect(chip.textContent).toContain('Sender icons are on');
        expect([...chip.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Got it', 'Turn off', '×']);
        expect(chip.querySelector('.sender-chip-close')!.getAttribute('aria-label')).toBe('Close');
    });

    test.each([
        ['Got it', { senderIcons: true }, null],
        ['Turn off', { senderIcons: false }, 'Sender icons off. Turn them on in Settings.'],
    ])('"%s" saves the choice and ends the chip', async (label, prefs, message) => {
        const redraw = jest.fn();
        await initSenderIconsChip(redraw);
        const save = jest.fn().mockResolvedValue(undefined);
        const notify = jest.fn();
        const chip = createSenderIconsChip({ save, notify });
        document.body.appendChild(chip);
        [...chip.querySelectorAll('button')].find((b) => b.textContent === label)!.click();
        await settle();
        expect(save).toHaveBeenCalledWith(prefs);
        expect(store[SENDER_CHIP_STORAGE_KEY]).toEqual(expect.objectContaining({ done: true }));
        if (message) expect(notify).toHaveBeenCalledWith(message, true);
        else expect(notify).not.toHaveBeenCalled();
        expect(redraw).toHaveBeenCalled();
    });

    test('the cross puts the chip away for good and changes no setting', async () => {
        const redraw = jest.fn();
        await initSenderIconsChip(redraw);
        const save = jest.fn();
        const notify = jest.fn();
        const chip = createSenderIconsChip({ save, notify });
        document.body.appendChild(chip);
        chip.querySelector<HTMLButtonElement>('.sender-chip-close')!.click();
        await settle();
        expect(save).not.toHaveBeenCalled();
        expect(notify).not.toHaveBeenCalled();
        expect(store[SENDER_CHIP_STORAGE_KEY]).toEqual(expect.objectContaining({ done: true }));
        expect(redraw).toHaveBeenCalled();
    });

    test('a failed save keeps the chip and says so, rather than pretend', async () => {
        await initSenderIconsChip(() => {});
        const notify = jest.fn();
        const chip = createSenderIconsChip({ save: jest.fn().mockRejectedValue(new Error('quota')), notify });
        document.body.appendChild(chip);
        chip.querySelector<HTMLButtonElement>('.sender-chip-off')!.click();
        await settle();
        expect(notify).not.toHaveBeenCalled();
        expect(store[SENDER_CHIP_STORAGE_KEY]).toBeUndefined();
    });
});
