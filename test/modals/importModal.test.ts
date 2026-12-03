// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * importModal.test.ts
 *
 * Unit tests for the Import Modal and exportSettings.
 */

import { showImportModal, exportSettings } from '../../src/modules/modals/importModal';

// Mock chrome APIs
const mockChrome = {
    storage: {
        sync: {
            get: jest.fn(),
            set: jest.fn(),
        },
    },
    runtime: {
        sendMessage: jest.fn(),
        lastError: null as chrome.runtime.LastError | null,
    },
};
(global as any).chrome = mockChrome;

// Mock state
jest.mock('../../src/modules/state', () => {
    const s = { currentUserEmail: 'test@gmail.com', currentSettings: null as any };
    return {
        state: s,
        MODAL_ID: 'gmail-tabs-settings-modal',
        getAppSettings: () => s.currentSettings,
        setAppSettings: (v: any) => {
            s.currentSettings = v;
        },
        getUserEmail: () => s.currentUserEmail,
        setUserEmail: (v: any) => {
            s.currentUserEmail = v;
        },
    };
});

// Mock storage
jest.mock('../../src/utils/storage', () => ({
    describeWriteFailure: jest.requireActual('../../src/utils/storage').describeWriteFailure,
    getSettings: jest.fn().mockResolvedValue({
        tabs: [{ id: '1', title: 'Inbox', type: 'hash', value: '#inbox' }],
        rules: [],
        theme: 'system',
        showUnreadCount: true,
    }),
    saveSettings: jest.fn().mockResolvedValue(undefined),
    updateTabOrder: jest.fn().mockResolvedValue(undefined),
    getGlobalTheme: jest.fn().mockResolvedValue('system'),
    setGlobalTheme: jest.fn().mockResolvedValue(undefined),
}));

// Mock theme (applyTheme is invoked on import)
jest.mock('../../src/modules/theme', () => ({
    applyTheme: jest.fn(),
}));

// Mock importExport
jest.mock('../../src/utils/importExport', () => ({
    buildExportPayload: jest.fn().mockReturnValue({ version: 1, tabs: [] }),
    generateExportFilename: jest.fn().mockReturnValue('GmailTabs_test.json'),
    validateImportData: jest.fn(),
    triggerDownload: jest.fn().mockResolvedValue({ success: true, downloadId: 42 }),
    sameAccount: (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase(),
    MAX_IMPORT_BYTES: 256 * 1024,
}));

// Mock barrel getRenderCallback
const mockRenderTabs = jest.fn();
jest.mock('../../src/modules/modals/index', () => ({
    getRenderCallback: () => mockRenderTabs,
}));

describe('showImportModal', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
        jest.clearAllMocks();
    });

    it('should append modal to document body', () => {
        showImportModal();

        const modal = document.querySelector('.gmail-tabs-modal');
        expect(modal).not.toBeNull();
    });

    it('should display "Import configuration" header', () => {
        showImportModal();

        const h3 = document.querySelector('.gmail-tabs-modal h3');
        expect(h3?.textContent).toBe('Import configuration');
    });

    it('should contain textarea for JSON input', () => {
        showImportModal();

        const textarea = document.querySelector('#import-json') as HTMLTextAreaElement;
        expect(textarea).not.toBeNull();
    });

    it('should contain file input for JSON upload', () => {
        showImportModal();

        const fileInput = document.querySelector('#import-file') as HTMLInputElement;
        expect(fileInput).not.toBeNull();
        expect(fileInput.accept).toBe('.json');
    });

    it('should remove modal when close button clicked', () => {
        showImportModal();

        const closeBtn = document.querySelector('.close-btn') as HTMLElement;
        closeBtn.click();

        expect(document.querySelector('.gmail-tabs-modal')).toBeNull();
    });

    it('should remove modal when Cancel button clicked', () => {
        showImportModal();

        const cancelBtn = document.querySelector('.close-btn-action') as HTMLElement;
        cancelBtn.click();

        expect(document.querySelector('.gmail-tabs-modal')).toBeNull();
    });

    it('should remove modal when Escape is pressed', () => {
        showImportModal();

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

        expect(document.querySelector('.gmail-tabs-modal')).toBeNull();
    });

    it('should alert when import clicked with empty textarea', () => {
        const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});

        showImportModal();

        const importBtn = document.querySelector('#import-confirm-btn') as HTMLElement;
        importBtn.click();

        expect(alertSpy).toHaveBeenCalledWith('Please select a file or paste configuration JSON.');
        alertSpy.mockRestore();
    });

    it('accepts a backup whose address differs from the account only in case', async () => {
        const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});
        const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(true);
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { saveSettings } = require('../../src/utils/storage');

        showImportModal();
        (document.querySelector('#import-json') as HTMLTextAreaElement).value = JSON.stringify({
            email: 'Test@Gmail.com',
            tabs: [],
            rules: [],
        });
        (document.querySelector('#import-confirm-btn') as HTMLElement).click();
        await new Promise((r) => setTimeout(r, 0));

        expect(alertSpy).not.toHaveBeenCalledWith(expect.stringContaining('Import rejected'));
        expect(saveSettings).toHaveBeenCalled();
        alertSpy.mockRestore();
        confirmSpy.mockRestore();
    });

    it('refuses a file too large to be a backup before reading it', () => {
        const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});
        showImportModal();
        const input = document.querySelector('#import-file') as HTMLInputElement;
        const big = new File(['x'.repeat(300 * 1024)], 'huge.json', { type: 'application/json' });
        Object.defineProperty(input, 'files', { value: [big] });

        input.dispatchEvent(new Event('change'));

        expect(alertSpy).toHaveBeenCalledWith('That file is too large to be a configuration backup.');
        alertSpy.mockRestore();
    });
});

describe('exportSettings', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('should call triggerDownload with correct filename and payload', async () => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { triggerDownload, buildExportPayload, generateExportFilename } = require('../../src/utils/importExport');

        await exportSettings();

        expect(buildExportPayload).toHaveBeenCalledWith(
            'test@gmail.com',
            [{ id: '1', title: 'Inbox', type: 'hash', value: '#inbox' }],
            [],
            'system'
        );
        expect(generateExportFilename).toHaveBeenCalledWith('test@gmail.com');
        expect(triggerDownload).toHaveBeenCalled();
    });

    it('should alert if no current user email', async () => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const stateModule = require('../../src/modules/state');
        const originalEmail = stateModule.state.currentUserEmail;
        stateModule.state.currentUserEmail = null;

        const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});

        await exportSettings();

        expect(alertSpy).toHaveBeenCalledWith('Error: Could not detect user email.');
        alertSpy.mockRestore();
        stateModule.state.currentUserEmail = originalEmail;
    });
});
