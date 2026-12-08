// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * dropTip.test.ts
 *
 * The first drop on a label tab says what else a drop can do, once per
 * device, with a Settings button (1.12.1).
 */

import { DROP_TIP_KEY, dropTipText, resetDropTipForTests, showDropTip, takeDropTip } from '../src/modules/dropTip';
import { shownNotice } from './helpers/notice';

let local: Record<string, unknown>;
let sendMessage: jest.Mock;

beforeEach(() => {
    local = {};
    sendMessage = jest.fn().mockResolvedValue(undefined);
    // Chrome's promise form, which the content script uses.
    (global as unknown as { chrome: unknown }).chrome = {
        storage: {
            local: {
                get: jest.fn(async (key: string) => (key in local ? { [key]: local[key] } : {})),
                set: jest.fn(async (items: Record<string, unknown>) => void Object.assign(local, items)),
            },
        },
        runtime: { id: 'test-extension', lastError: null, sendMessage },
    };
    resetDropTipForTests();
    document.body.innerHTML = '';
});

describe('dropTipText', () => {
    test('names the target and the other choices, for each setting', () => {
        expect(dropTipText('replace', 'Work', true)).toBe(
            'Moved to Work and off your other tabs. You can also keep its other labels, or only add this one.'
        );
        expect(dropTipText('move', 'Work', true)).toBe(
            'Moved to Work. You can also take it off your other tabs, or only add this label.'
        );
        expect(dropTipText('label', 'Work', false)).toBe('Added to Work. A drop can also move it there instead.');
    });
});

describe('takeDropTip', () => {
    test('true once, and the flag is stored on this device', async () => {
        expect(await takeDropTip()).toBe(true);
        expect(local[DROP_TIP_KEY]).toEqual(expect.any(Number));
        expect(await takeDropTip()).toBe(false);
    });

    test('a flag stored earlier, by another tab or page, means no tip', async () => {
        local[DROP_TIP_KEY] = 1;
        expect(await takeDropTip()).toBe(false);
    });

    test('an orphaned page shows no tip', async () => {
        (global as unknown as { chrome: { runtime: Record<string, unknown> } }).chrome.runtime.id = undefined;
        expect(await takeDropTip()).toBe(false);
    });
});

describe('showDropTip', () => {
    test('a green notice with a Settings button that opens Settings on this account', async () => {
        showDropTip('replace', 'Work', true);
        const shown = await shownNotice();
        expect(shown).toEqual({
            text: 'Moved to Work and off your other tabs. You can also keep its other labels, or only add this one.',
            kind: 'ok',
        });
        const button = document.querySelector<HTMLButtonElement>('.glt-drop-toast-action');
        expect(button?.textContent).toBe('Settings');
        button!.click();
        expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({ action: 'OPEN_OPTIONS_PAGE' }));
    });
});
