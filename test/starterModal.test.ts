// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * starterModal.test.ts
 *
 * The starter tabs chooser over Gmail (1.12.0): the user's labels read from
 * Gmail's sidebar, and a choice saved, drawn and closed.
 */

const mockMutate = jest.fn();
const mockGetSettings = jest.fn();
const mockRender = jest.fn();

jest.mock('../src/utils/storage', () => {
    const actual = jest.requireActual('../src/utils/storage');
    return {
        ...actual,
        mutateSettings: (...a: unknown[]) => mockMutate(...a),
        getSettings: (...a: unknown[]) => mockGetSettings(...a),
    };
});

jest.mock('../src/modules/ratingNudge', () => ({ recordSuccess: jest.fn().mockResolvedValue(undefined) }));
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

import { readSidebarLabels, showStarterModal, STARTER_MODAL_ID } from '../src/modules/modals/starterModal';

function sidebar(rows: [string, string][]): void {
    const nav = document.createElement('div');
    nav.setAttribute('role', 'navigation');
    for (const [href, count] of rows) {
        const row = document.createElement('div');
        row.className = 'TO';
        const a = document.createElement('a');
        a.setAttribute('href', `https://mail.google.com/mail/u/0/#label/${href}`);
        a.textContent = href;
        row.appendChild(a);
        if (count) {
            const c = document.createElement('div');
            c.className = 'bsU';
            c.textContent = count;
            row.appendChild(c);
        }
        nav.appendChild(row);
    }
    document.body.appendChild(nav);
}

beforeEach(() => {
    document.body.replaceChildren();
    mockMutate.mockReset();
    mockGetSettings.mockReset();
    mockRender.mockReset();
});

describe('readSidebarLabels', () => {
    test('labels not on the bar, busiest first, nested names whole, counts read', () => {
        sidebar([
            ['Clients', '3'],
            ['Bills%2FFinance', '1,204'],
            ['Work', '9'],
            ['Quiet', ''],
            ['Clients', '3'],
        ]);
        expect(readSidebarLabels([{ id: '1', title: 'Work', type: 'label', value: 'work' }])).toEqual([
            { name: 'Bills/Finance', count: 1204 },
            { name: 'Clients', count: 3 },
            { name: 'Quiet', count: 0 },
        ]);
    });
});

describe('showStarterModal', () => {
    test('opens once, as a named dialog, offering the sidebar labels', () => {
        sidebar([['Clients', '2']]);
        showStarterModal();
        showStarterModal();
        const modals = document.querySelectorAll(`#${STARTER_MODAL_ID}`);
        expect(modals).toHaveLength(1);
        expect(modals[0].querySelector('[role="dialog"]') ?? modals[0].querySelector('.modal-content')).not.toBeNull();
        expect(modals[0].textContent).toContain('Clients');
    });

    test('adding saves in one write, redraws the bar and closes', async () => {
        sidebar([['Clients', '2']]);
        const after = { tabs: [], rules: [] };
        mockMutate.mockResolvedValue(after);
        mockGetSettings.mockResolvedValue(after);
        showStarterModal();
        const modal = document.getElementById(STARTER_MODAL_ID)!;
        modal.querySelector<HTMLButtonElement>('.glt-starter-chip')!.click();
        modal.querySelector<HTMLButtonElement>('.glt-starter-add')!.click();
        await new Promise((r) => setTimeout(r, 0));
        await new Promise((r) => setTimeout(r, 0));
        expect(mockMutate).toHaveBeenCalledTimes(1);
        expect(mockMutate.mock.calls[0][1].tabs.map((t: { value: string }) => t.value)).toEqual(['Clients']);
        expect(mockRender).toHaveBeenCalled();
        expect(document.getElementById(STARTER_MODAL_ID)).toBeNull();
    });

    test('Skip and Escape close it without saving', () => {
        showStarterModal();
        document.querySelector<HTMLButtonElement>('.glt-starter-skip')!.click();
        expect(document.getElementById(STARTER_MODAL_ID)).toBeNull();
        showStarterModal();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(document.getElementById(STARTER_MODAL_ID)).toBeNull();
        expect(mockMutate).not.toHaveBeenCalled();
    });
});
