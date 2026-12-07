// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * tabSetModal.test.ts
 *
 * "Add a tab set" over Gmail (1.12.1, ADR-050): opened from Configure tabs,
 * adds only what is new in one write, redraws the bar and says what it did.
 */

const mockMutate = jest.fn();
const mockRender = jest.fn();

jest.mock('../src/utils/storage', () => {
    const actual = jest.requireActual('../src/utils/storage');
    return { ...actual, mutateSettings: (...a: unknown[]) => mockMutate(...a) };
});
jest.mock('../src/modules/modals/index', () => ({ getRenderCallback: () => mockRender }));
jest.mock('../src/modules/state', () => {
    const s = {
        settings: { tabs: [{ id: '1', title: 'Work', type: 'label', value: 'Work' }], rules: [] } as any,
        email: 'me@acme.com' as string | null,
    };
    return {
        __s: s,
        getAppSettings: () => s.settings,
        setAppSettings: (v: any) => {
            s.settings = v;
        },
        getUserEmail: () => s.email,
    };
});

import { isTabSetModalOpen, showTabSetModal, TAB_SET_MODAL_ID } from '../src/modules/modals/tabSetModal';
import { hideNotice } from '../src/modules/notice';

beforeEach(() => {
    document.body.innerHTML = '';
    mockMutate.mockReset();
    mockRender.mockReset();
    (global as any).chrome = { runtime: { id: 'test' } };
});
afterEach(() => hideNotice());

const paste = (text: string): void => {
    const input = document.querySelector<HTMLTextAreaElement>(`#${TAB_SET_MODAL_ID} textarea`)!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
};
const flush = () => new Promise((r) => setTimeout(r, 0));

test('opens as a named dialog with the text box focused', () => {
    showTabSetModal();
    expect(isTabSetModalOpen()).toBe(true);
    const content = document.querySelector(`#${TAB_SET_MODAL_ID} .modal-content`)!;
    expect(content.getAttribute('role')).toBe('dialog');
    expect(document.activeElement).toBe(content.querySelector('textarea'));
});

test('adds only the new tabs, in one write, then closes, redraws and says how many', async () => {
    mockMutate.mockImplementation(async (_acct: string, op: any) => ({
        tabs: [{ id: '1', title: 'Work', type: 'label', value: 'Work' }, ...op.tabs],
        rules: [],
    }));
    showTabSetModal();
    paste(JSON.stringify({ gmailTabsSet: 1, tabs: [{ label: 'work' }, { view: 'starred' }, { label: 'Clients' }] }));
    (document.querySelector('.glt-tabset-add') as HTMLButtonElement).click();
    await flush();
    await flush();
    expect(mockMutate).toHaveBeenCalledTimes(1);
    const [account, op] = mockMutate.mock.calls[0];
    expect(account).toBe('me@acme.com');
    expect(op.kind).toBe('addTabs');
    expect(op.rules).toEqual([]);
    expect(op.tabs.map((t: any) => t.value)).toEqual(['#starred', 'Clients']);
    expect(isTabSetModalOpen()).toBe(false);
    expect(mockRender).toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 40));
    expect(document.querySelector('#glt-drop-toast .glt-drop-toast-text')?.textContent).toBe('Added 2 tabs');
});

test('a full sync store keeps the dialog open with the text, and says so', async () => {
    mockMutate.mockRejectedValue(new Error('QUOTA_BYTES_PER_ITEM quota exceeded'));
    showTabSetModal();
    // Not Clients: the test before added it to the bar this file shares.
    paste(JSON.stringify({ gmailTabsSet: 1, tabs: [{ label: 'Projects' }] }));
    (document.querySelector('.glt-tabset-add') as HTMLButtonElement).click();
    for (let i = 0; i < 5; i++) await flush();
    expect(isTabSetModalOpen()).toBe(true);
    expect(document.querySelector('.glt-tabset-error')!.textContent).toMatch(/Settings are full/);
});

test('Escape and the cross close it, once', () => {
    showTabSetModal();
    document.querySelector<HTMLElement>(`#${TAB_SET_MODAL_ID} .close-btn`)!.click();
    expect(isTabSetModalOpen()).toBe(false);
    showTabSetModal();
    document
        .querySelector(`#${TAB_SET_MODAL_ID} .modal-content`)!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(isTabSetModalOpen()).toBe(false);
});

test('a second open does not stack a second dialog', () => {
    showTabSetModal();
    showTabSetModal();
    expect(document.querySelectorAll(`#${TAB_SET_MODAL_ID}`)).toHaveLength(1);
});
