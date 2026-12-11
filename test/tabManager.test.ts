// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * tabManager.test.ts
 *
 * Unit tests for the shared tab-manager module: add-tab input parsing and the
 * managed tab-list rendering/reorder/remove wiring used by both surfaces.
 */

const mockRemoveTab = jest.fn().mockResolvedValue(undefined);
const mockUpdateTabOrder = jest.fn().mockResolvedValue(undefined);
const mockUpdateTab = jest.fn().mockResolvedValue(undefined);
/** The colour the next popover "picks", by calling its onSelect at once. */
const mockOpenColorPopover = jest.fn();

jest.mock('../src/utils/storage', () => ({
    describeWriteFailure: jest.requireActual('../src/utils/storage').describeWriteFailure,
    removeTab: (...args: any[]) => mockRemoveTab(...args),
    updateTabOrder: (...args: any[]) => mockUpdateTabOrder(...args),
    updateTab: (...args: any[]) => mockUpdateTab(...args),
}));

jest.mock('../src/modules/colorPicker', () => ({
    ...jest.requireActual('../src/modules/colorPicker'),
    openColorPopover: (...args: any[]) => mockOpenColorPopover(...args),
}));

// Real tabListRenderer + dragdrop are used (they work under jsdom).
import {
    isUrlLikeInput,
    deriveTitleFromUrl,
    parseTabInput,
    renderManagedTabList,
    tabInputError,
} from '../src/modules/tabManager';
import { Tab } from '../src/utils/storage';
import { flush } from './helpers/async';

beforeEach(() => {
    jest.clearAllMocks();
    document.body.innerHTML = '';
});

// ---------------------------------------------------------------------------
// Pure parsers
// ---------------------------------------------------------------------------

describe('isUrlLikeInput', () => {
    test('detects URLs, gmail links, and hash routes', () => {
        expect(isUrlLikeInput('https://mail.google.com/#label/Work')).toBe(true);
        expect(isUrlLikeInput('mail.google.com/mail/u/0/#inbox')).toBe(true);
        expect(isUrlLikeInput('#starred')).toBe(true);
    });

    test('treats bare label names as non-URL', () => {
        expect(isUrlLikeInput('Work')).toBe(false);
        expect(isUrlLikeInput('Personal/Projects')).toBe(false);
    });
});

describe('deriveTitleFromUrl', () => {
    test('extracts and decodes a search title', () => {
        expect(deriveTitleFromUrl('#search/is%3Aunread+from%3Aboss')).toBe('is:unread from:boss');
    });

    test('extracts and decodes a label title', () => {
        expect(deriveTitleFromUrl('#label/Team+Updates')).toBe('Team Updates');
    });

    test('returns empty string when nothing to derive', () => {
        expect(deriveTitleFromUrl('#inbox')).toBe('');
        expect(deriveTitleFromUrl('Work')).toBe('');
    });
});

describe('addresses are recognised by shape (1.10.0 audit)', () => {
    test.each(['http-errors', 'GitHub/http', 'httpd', 'Work'])('the label %s stays a label', (label) => {
        expect(isUrlLikeInput(label)).toBe(false);
        expect(parseTabInput(label)).toEqual({ type: 'label', value: label });
    });

    test.each(['#inbox', 'https://mail.google.com/mail/u/0/#label/Work', 'mail.google.com/mail/u/0/#starred'])(
        '%s is an address',
        (raw) => {
            expect(isUrlLikeInput(raw)).toBe(true);
        }
    );

    test('a Gmail address with no view opens the inbox', () => {
        expect(parseTabInput('https://mail.google.com/mail/u/0/')).toEqual({ type: 'hash', value: '#inbox' });
    });

    test('an address outside Gmail is refused with a reason', () => {
        expect(tabInputError('https://example.com/page')).toMatch(/not a Gmail page/);
        expect(tabInputError('https://mail.google.com/mail/u/0/#inbox')).toBeNull();
        expect(tabInputError('http-errors')).toBeNull();
    });

    test('a pasted advanced search gets the title of the search it runs', () => {
        expect(
            deriveTitleFromUrl('https://mail.google.com/mail/u/0/#advanced-search/subset=all&has=foo&within=1d')
        ).toBe('foo');
    });
});

describe('parseTabInput', () => {
    test('parses a bare label', () => {
        expect(parseTabInput('Work')).toEqual({ type: 'label', value: 'Work' });
    });

    test('strips a leading label: operator', () => {
        expect(parseTabInput('label:Work')).toEqual({ type: 'label', value: 'Work' });
    });

    test('parses a hash route as a hash tab', () => {
        expect(parseTabInput('#starred')).toEqual({ type: 'hash', value: '#starred' });
    });

    test('stores an advanced search link as the search it runs', () => {
        expect(
            parseTabInput('https://mail.google.com/mail/u/0/#advanced-search/subset=inbox&has=foo&within=1d')
        ).toEqual({ type: 'hash', value: '#search/in%3Ainbox+foo' });
    });

    test('keeps only the hash portion of a full URL', () => {
        expect(parseTabInput('https://mail.google.com/mail/u/0/#label/Work')).toEqual({
            type: 'hash',
            value: '#label/Work',
        });
    });
});

// ---------------------------------------------------------------------------
// renderManagedTabList
// ---------------------------------------------------------------------------

describe('renderManagedTabList', () => {
    const tabs: Tab[] = [
        { id: 'a', title: 'Inbox', type: 'hash', value: '#inbox' },
        { id: 'b', title: 'Work', type: 'label', value: 'Work' },
    ];

    function setup(onError?: (e: unknown) => void, onSaved?: (message: string) => void, enableColorPicker = false) {
        const list = document.createElement('ul');
        document.body.appendChild(list);
        const reRender = jest.fn().mockResolvedValue(undefined);
        renderManagedTabList({
            listEl: list,
            tabs,
            getAccountId: () => 'user@gmail.com',
            reRender,
            renderTabBar: jest.fn(),
            onError,
            onSaved,
            enableColorPicker,
        });
        return { list, reRender };
    }

    test('renders one list item per tab', () => {
        const { list } = setup();
        expect(list.querySelectorAll('li[draggable]').length).toBe(2);
    });

    test('remove button persists via removeTab and triggers reRender', async () => {
        const { list, reRender } = setup();
        (list.querySelector('.remove-btn') as HTMLElement).click();
        await new Promise((r) => setTimeout(r, 0));

        expect(mockRemoveTab).toHaveBeenCalledWith('user@gmail.com', 'a');
        expect(reRender).toHaveBeenCalled();
    });

    test('move-down persists a reordered array via updateTabOrder', async () => {
        const { list, reRender } = setup();
        (list.querySelector('.down-btn') as HTMLElement).click();
        await new Promise((r) => setTimeout(r, 0));

        expect(mockUpdateTabOrder).toHaveBeenCalledTimes(1);
        const reordered = mockUpdateTabOrder.mock.calls[0][1];
        expect(reordered.map((t: Tab) => t.id)).toEqual(['b', 'a']);
        expect(reRender).toHaveBeenCalled();
    });

    // -----------------------------------------------------------------------
    // Failure reporting
    //
    // These handlers are async but the renderer types its callbacks as void,
    // so nothing in the DOM ever awaited them. Before v1.5.0 a rejected write
    // left the row exactly where it was with nothing said, and the rejection
    // escaped unhandled.
    // -----------------------------------------------------------------------

    test('a failed remove is reported to the caller, not dropped', async () => {
        const onError = jest.fn();
        mockRemoveTab.mockRejectedValueOnce(new Error('storage is full'));
        const { list, reRender } = setup(onError);

        (list.querySelector('.remove-btn') as HTMLElement).click();
        await flush();

        expect(onError).toHaveBeenCalledTimes(1);
        expect((onError.mock.calls[0][0] as Error).message).toBe('storage is full');
        // The re-render must not run: the tab is still there.
        expect(reRender).not.toHaveBeenCalled();
    });

    test('a failed reorder is reported to the caller', async () => {
        const onError = jest.fn();
        mockUpdateTabOrder.mockRejectedValueOnce(new Error('write refused'));
        const { list } = setup(onError);

        (list.querySelector('.down-btn') as HTMLElement).click();
        await flush();

        expect(onError).toHaveBeenCalledTimes(1);
    });

    test('without a reporter, a failure still lands in the console rather than nowhere', async () => {
        const error = jest.spyOn(console, 'error').mockImplementation(() => {});
        mockRemoveTab.mockRejectedValueOnce(new Error('storage is full'));
        const { list } = setup();

        (list.querySelector('.remove-btn') as HTMLElement).click();
        await flush();

        expect(error).toHaveBeenCalled();
        error.mockRestore();
    });

    // -----------------------------------------------------------------------
    // Saying it stored (ADR-056): only after the write, never on a failure.
    // -----------------------------------------------------------------------

    test('a stored remove and a stored move are said, in their own words', async () => {
        const onSaved = jest.fn();
        const { list } = setup(undefined, onSaved);

        (list.querySelector('.remove-btn') as HTMLElement).click();
        await flush();
        expect(onSaved).toHaveBeenLastCalledWith('Tab removed');

        (list.querySelector('.down-btn') as HTMLElement).click();
        await flush();
        expect(onSaved).toHaveBeenLastCalledWith('Order saved');
    });

    test('a failed write is never said to have stored', async () => {
        const onSaved = jest.fn();
        mockRemoveTab.mockRejectedValueOnce(new Error('storage is full'));
        const { list } = setup(jest.fn(), onSaved);

        (list.querySelector('.remove-btn') as HTMLElement).click();
        await flush();

        expect(onSaved).not.toHaveBeenCalled();
    });

    test('a colour pick says "Color saved"; a failed one goes to the reporter, not nowhere', async () => {
        const onSaved = jest.fn();
        const onError = jest.fn();
        mockOpenColorPopover.mockImplementation((_anchor, _current, onSelect) => onSelect('blue'));
        const { list } = setup(onError, onSaved, true);
        const trigger = (): void => (list.querySelector('.tab-color-trigger') as HTMLElement).click();

        trigger();
        await flush();
        expect(mockUpdateTab).toHaveBeenCalledWith('user@gmail.com', 'a', { color: 'blue' });
        expect(onSaved).toHaveBeenLastCalledWith('Color saved');

        // The colour it already has: no write, nothing said.
        mockUpdateTab.mockClear();
        onSaved.mockClear();
        mockOpenColorPopover.mockImplementationOnce((_anchor, current, onSelect) => onSelect(current));
        trigger();
        await flush();
        expect(mockUpdateTab).not.toHaveBeenCalled();
        expect(onSaved).not.toHaveBeenCalled();

        onSaved.mockClear();
        mockUpdateTab.mockRejectedValueOnce(new Error('write refused'));
        trigger();
        await flush();
        expect(onError).toHaveBeenCalledTimes(1);
        expect(onSaved).not.toHaveBeenCalled();
    });
});
