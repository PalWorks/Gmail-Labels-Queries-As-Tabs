// SPDX-License-Identifier: AGPL-3.0-only
/**
 * content.ts
 *
 * Main content script coordinator for Gmail Labels as Tabs.
 * Initializes the extension, wires together all modules,
 * and manages the top-level lifecycle.
 *
 * Module structure:
 *   modules/state.ts    – Shared mutable state & constants
 *   modules/theme.ts    – Theme management (force-dark/light)
 *   modules/unread.ts   – Unread count (Atom feed + DOM scraping + XHR updates)
 *   modules/dragdrop.ts – Drag-and-drop for tab bar & modal list
 *   modules/tabs.ts     – Tab rendering, navigation, dropdown menus
 *   modules/senderIcons.ts – Sender chips in the inbox list (on by default from 1.12.0)
 *   modules/modals/  - All modal dialogs (pin, edit, delete, settings, import, uninstall)
 */

import {
    addTab,
    removeTab,
    getSettings,
    ensureAccountRegistered,
    migrateLegacySettingsIfNeeded,
    getGlobalTheme,
    migrateThemeToGlobalIfNeeded,
    GLOBAL_THEME_STORAGE_KEY,
    Theme,
    Settings,
    takePendingOnboarding,
} from './utils/storage';
import { dropActionOf } from './utils/dropAction';

// Module imports
import {
    TABS_BAR_ID,
    TOOLBAR_SELECTORS,
    setAppSettings,
    setUserEmail,
    getUserEmail,
    getAppSettings,
} from './modules/state';
import { showOnboarding, SHOW_ONBOARDING_ACTION } from './modules/onboarding/onboardingModal';
import { showStarterModal } from './modules/modals/starterModal';
import { applyTheme, listenForSystemThemeChanges, matchBarToGmailSurface, watchGmailTheme } from './modules/theme';
import {
    handleUnreadUpdates,
    computeKnownLabelTokens,
    refreshCountsFromSidebar,
    markFeedCountsStale,
    watchSidebarCounts,
} from './modules/unread';
import { disposeTabs, renderTabs, createTabsBar, updateActiveTab, setModalCallbacks, openTabAt } from './modules/tabs';
import {
    showPinModal,
    showEditModal,
    showDeleteModal,
    toggleSettingsModal,
    setRenderCallback,
    reportSettingsWriteFailure,
} from './modules/modals';
import { installLabelMenu, uninstallLabelMenu } from './modules/labelMenu';
import { installDropToTab } from './modules/dropToTab';
import { setMissingLabelsListener } from './modules/missingLabels';
import { showNotice } from './modules/notice';
import { installHealthNotices } from './modules/healthNotice';
import { installShortcuts } from './modules/shortcuts';
import { recordIntegrationHealth } from './modules/health';
import { isExtensionContextAlive } from './modules/extensionContext';
import { installSenderIcons, refreshSenderIcons, uninstallSenderIcons, SenderIconPrefs } from './modules/senderIcons';
import { claimPage, removeOurPageFurniture } from './modules/handover';
import { initRatingNudge, recordSuccess } from './modules/ratingNudge';
import { initSenderIconsChip } from './modules/senderIconsChip';
import { PING_ACTION, SET_UNINSTALL_ADDRESS_ACTION, TOGGLE_SETTINGS_ACTION } from './modules/messages';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

// Cache of the browser-wide theme so the OS-theme-change listener (which needs
// a synchronous getter) can read it without an async storage round-trip.
let currentGlobalTheme: Theme = 'system';

// Content-script lifecycle primitives (private to this module).
let observer: MutationObserver | null = null;
let initPromise: Promise<void> | null = null;

// True once finalizeInit has loaded this account's settings and applied the
// theme. Until then a storage change (our own ensureAccountRegistered write
// among them) must not render the tabs: they would paint before the theme
// class exists (1.10.0 audit).
let settingsReady = false;

/** After Gmail commits a change to mail, how long to wait before re-reading feed counts (1.12.2). */
export const MAIL_ACTIVITY_SETTLE_MS = 1500;
/** Under constant Gmail traffic the settle never ends; re-read at least this often. */
export const MAIL_ACTIVITY_MAX_WAIT_MS = 10_000;
/** Re-reads of feed counts are at least this far apart, whoever sends the signal. */
export const MAIL_ACTIVITY_MIN_GAP_MS = 5_000;

// finalizeInit retries after a transient storage failure; it used to log and
// leave the bar empty for the life of the tab (1.10.0 audit).
const INIT_RETRY_DELAYS_MS = [2000, 5000, 15000, 60000];
let initAttempt = 0;
let initRetryTimer: ReturnType<typeof setTimeout> | null = null;

// Set once another copy of this script has taken the page over. Everything
// that could put something back on screen checks it, because a copy that has
// handed over must not keep re-injecting a bar the live copy does not own.
let standingDown = false;

// What this copy registered on objects it shares with any other copy in the
// page: the extension's own chrome.* events, and the page's document and
// window. Two live copies of the same version share one chrome.runtime, so a
// copy that stands down must take its listeners with it, or both answer every
// message and both re-render on every storage change.
const disposers: Array<() => void> = [];

function listen<T extends EventTarget>(target: T, type: string, handler: EventListener): void {
    target.addEventListener(type, handler);
    disposers.push(() => target.removeEventListener(type, handler));
}

// Account detection runs until Gmail names the account, on a slow link too.
let accountPoller: ReturnType<typeof setInterval> | null = null;
let accountPollerSlowdown: ReturnType<typeof setTimeout> | null = null;

// Set when this copy consumed the first-run tour flag, so that a copy which
// stands down before or after opening the tour can pass it on.
let tourIsMine = false;

/** Fired by a copy that stands down holding the first-run tour, for the next copy to show it. */
const TOUR_HANDOVER_EVENT = 'gmailTabs:tourHandover';

// ---------------------------------------------------------------------------
// Module Wiring (resolve circular deps via callbacks)
// ---------------------------------------------------------------------------

setRenderCallback(renderTabs);
setModalCallbacks({
    showPinModal,
    showEditModal,
    showDeleteModal,
    toggleSettingsModal,
});

// The page-world interceptor asks for the label set when it starts, which can
// be after this copy's settings broadcast has already gone out.
listen(document, 'gmailTabs:interceptorReady', () => {
    if (!standingDown) broadcastKnownLabels();
});

// Listen for re-render events from dragdrop smart-drop handler
listen(document, 'gmailTabs:rerender', () => {
    if (!standingDown) renderTabs();
});

// ---------------------------------------------------------------------------
// Observer
// ---------------------------------------------------------------------------

let observerDebounceTimer: ReturnType<typeof setTimeout> | null = null;

function startObserver(): void {
    if (standingDown) return;
    if (observer) observer.disconnect();

    observer = new MutationObserver((_mutations) => {
        if (standingDown) return;
        if (observerDebounceTimer) return;
        observerDebounceTimer = setTimeout(() => {
            observerDebounceTimer = null;
            attemptInjection();
            updateActiveTab();
        }, 100); // ≤10 calls/second
    });

    observer.observe(document.body, {
        childList: true,
        subtree: true,
    });
}

// ---------------------------------------------------------------------------
// Injection
// ---------------------------------------------------------------------------

// Bounded, single-flight retry for the initial injection. Gmail's toolbar may
// not exist yet on first paint; we retry a bounded number of times, then defer
// to the MutationObserver (which re-invokes attemptInjection on DOM changes).
const INJECTION_RETRY_MS = 500;
const MAX_INJECTION_RETRIES = 40; // ~20s of active polling before deferring to the observer
let injectionRetryTimer: ReturnType<typeof setTimeout> | null = null;
let injectionRetries = 0;

function scheduleInjectionRetry(): void {
    if (standingDown) return;
    if (injectionRetryTimer) return; // single-flight: never stack timers
    if (injectionRetries >= MAX_INJECTION_RETRIES) {
        // Bounded: stop polling and rely on the observer, and say so. With the
        // toolbar as the only anchor (ADR-034), a Gmail that stops drawing it
        // means no bar at all, and the options page is where users can tell
        // (constraint 18). A later successful insert records it working again.
        recordIntegrationHealth('tabBar', 'unavailable', 'no-toolbar');
        return;
    }
    injectionRetryTimer = setTimeout(() => {
        injectionRetryTimer = null;
        injectionRetries++;
        attemptInjection();
    }, INJECTION_RETRY_MS);
}

/**
 * The toolbar of the view on screen, or null when there is none.
 *
 * Gmail keeps one toolbar per view it has opened and hides the others, so
 * only a toolbar with height counts, and one inside the `[role="main"]`
 * landmark is preferred: that is the view the user is looking at. Null is a
 * real answer (Gmail between views, or a layout without a toolbar), and the
 * caller waits rather than putting the bar somewhere else.
 */
function findVisibleToolbar(): Element | null {
    let anyVisible: Element | null = null;
    for (const selector of TOOLBAR_SELECTORS) {
        for (const el of document.querySelectorAll(selector)) {
            if (el.getBoundingClientRect().height <= 0) continue;
            if (el.closest('[role="main"]')) return el;
            anyVisible ??= el;
        }
    }
    return anyVisible;
}

// Another extension that also pins something directly under Gmail's toolbar,
// and puts it back whenever it moves, would swap places with the bar about ten
// times a second. Past a few moves in a short window the bar stays where it is
// for a while instead, and says so (1.10.0 audit; not seen with Hiver, Mixmax
// or ClickUp, but nothing stops an extension from doing it).
const CONTENTION_WINDOW_MS = 3000;
const CONTENTION_MAX_MOVES = 6;
const CONTENTION_BACKOFF_MS = 30000;
let recentMoves: number[] = [];
let yieldUntil = 0;

/** True when moving the bar now would be one more round of a tug of war. */
function contendedForPlace(): boolean {
    const now = Date.now();
    if (now < yieldUntil) return true;
    recentMoves = recentMoves.filter((t) => now - t < CONTENTION_WINDOW_MS);
    recentMoves.push(now);
    if (recentMoves.length > CONTENTION_MAX_MOVES) {
        yieldUntil = now + CONTENTION_BACKOFF_MS;
        recentMoves = [];
        recordIntegrationHealth('tabBar', 'degraded', 'contended');
        return true;
    }
    return false;
}

/**
 * Attempt to inject the tabs bar.
 * Retries (bounded, single-flight) if the insertion point isn't found yet.
 */
function attemptInjection(): void {
    if (standingDown) return;
    const existingBar = document.getElementById(TABS_BAR_ID);

    // The bar already sits under a visible toolbar: nothing to move. This runs
    // on every Gmail mutation burst, and scanning every toolbar candidate
    // forces a layout each time; one check of the bar's own neighbour does not.
    const anchor = existingBar?.previousElementSibling;
    if (anchor && TOOLBAR_SELECTORS.some((sel) => anchor.matches(sel)) && anchor.getBoundingClientRect().height > 0) {
        updateActiveTab();
        injectionRetries = 0;
        return;
    }

    const injectionPoint = findVisibleToolbar();

    if (injectionPoint) {
        if (!existingBar) {
            const tabsBar = createTabsBar();
            injectionPoint.insertAdjacentElement('afterend', tabsBar);
            renderTabs();
            matchBarToGmailSurface(tabsBar);
        } else if (existingBar.previousElementSibling !== injectionPoint) {
            if (contendedForPlace()) return;
            injectionPoint.insertAdjacentElement('afterend', existingBar);
            // A different view can sit on a different surface.
            matchBarToGmailSurface(existingBar);
        }
        updateActiveTab();

        // Injection succeeded: reset the retry budget and cancel any pending
        // timer so a later Gmail re-render can trigger a fresh round if needed.
        injectionRetries = 0;
        recordIntegrationHealth('tabBar', 'active');
        if (injectionRetryTimer) {
            clearTimeout(injectionRetryTimer);
            injectionRetryTimer = null;
        }
    } else {
        scheduleInjectionRetry();
    }
}

// ---------------------------------------------------------------------------
// Email Detection
// ---------------------------------------------------------------------------

/**
 * The signed-in account, from the page title or the account button. Called
 * every second while Gmail loads, so it logs nothing: the title is a mail
 * subject whenever a thread is open.
 */
/**
 * Tell the worker which account this tab shows, so the uninstall page's
 * optional reply field is filled in with the account the user last had on
 * screen (ADR-039). Sent when the account is found and whenever the tab comes
 * back into view; a tab whose extension context has gone sends nothing.
 */
function reportUninstallAddress(): void {
    const account = getUserEmail();
    if (!account) return;
    try {
        chrome.runtime.sendMessage({ action: SET_UNINSTALL_ADDRESS_ACTION, account }).catch(() => {
            /* the worker is restarting or the context is gone: the last stored address stands */
        });
    } catch {
        /* orphaned context */
    }
}

// Through listen(), so a copy that stands down stops reporting (1.11.0 audit).
listen(document, 'visibilitychange', () => {
    if (document.visibilityState === 'visible') reportUninstallAddress();
});

function extractEmailFromDOM(): string | null {
    const title = document.title;
    const emailRegex = /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/;

    // The account is the last address in the title: Gmail titles a thread
    // "Subject - me@example.com - Gmail", and a subject can hold an address of
    // its own, so the first match could name a stranger's account.
    const titleMatches = title.match(new RegExp(emailRegex.source, 'g'));
    if (titleMatches) {
        return titleMatches[titleMatches.length - 1];
    }

    // The account button first, then any link naming an address. One
    // querySelector with both returns whichever comes first in the page, which
    // let an earlier link (another extension's, a sender's) name the account
    // (1.10.0 audit).
    for (const selector of ['[aria-label*="@"][aria-label*="Google Account"]', 'a[aria-label*="@"]']) {
        const emailMatch = document.querySelector(selector)?.getAttribute('aria-label')?.match(emailRegex);
        if (emailMatch) return emailMatch[1];
    }

    return null;
}

// ---------------------------------------------------------------------------
// Initialization
// ---------------------------------------------------------------------------

async function finalizeInit(email: string): Promise<void> {
    console.log('Gmail Tabs: Finalizing init for', email);
    try {
        await migrateLegacySettingsIfNeeded(email);
        console.log('Gmail Tabs: Migration check complete');

        // Seed the browser-wide theme once (from legacy sync key or this
        // account's per-account theme), then apply it. Theme is global across
        // all accounts in the window, not per-account.
        await migrateThemeToGlobalIfNeeded(email);

        // Make this account visible to the options page even if the user never
        // changes a setting.
        await ensureAccountRegistered(email);

        const settings = await getSettings(email);
        // A newer copy may have taken the page over while this one waited on
        // storage; it builds everything below itself.
        if (standingDown) return;
        setAppSettings(settings);
        console.log('Gmail Tabs: Settings loaded for', email, getAppSettings());

        // Theme before the first paint, not after. Until `force-light` or
        // `force-dark` is on <body>, toolbar.css falls back to its
        // `prefers-color-scheme` block — so a user with a dark desktop and a
        // light Gmail saw the bar flash dark for a frame, which is the exact
        // mismatch that whole mechanism exists to avoid.
        currentGlobalTheme = await getGlobalTheme();
        if (standingDown) return;
        applyTheme(currentGlobalTheme);
        settingsReady = true;

        renderTabs();
        broadcastKnownLabels();

        // Listen for OS theme changes to auto-update 'system' mode
        disposers.push(listenForSystemThemeChanges(() => currentGlobalTheme));

        // Gmail paints its own background late and the user can switch Gmail's
        // theme without reloading, so keep 'system' mode following Gmail itself
        // rather than the OS.
        disposers.push(watchGmailTheme(() => currentGlobalTheme));

        // Only now: the item reads "Show as Tabs" or "Remove from Tabs"
        // depending on the tab list, so installing it before settings are
        // loaded would let it offer to add a tab that already exists.
        installLabelMenuItem();

        // Conversations dropped on a label tab get that label (ADR-037).
        // Listening is all it does until a drop, and a copy that stands down
        // takes the listeners with it.
        disposers.push(installDropToTab(() => dropActionOf(getAppSettings())));
        // A tab whose label a drop found missing is redrawn with its warning.
        setMissingLabelsListener(() => {
            if (!standingDown) renderTabs();
        });
        disposers.push(() => setMissingLabelsListener(null));

        // Alt+Shift+1 to 9 open the first nine tabs (1.12.0). Read on every
        // key press, so turning them off in Settings applies at once.
        disposers.push(
            installShortcuts({
                isEnabled: () => getAppSettings()?.keyboardShortcuts !== false,
                open: openTabAt,
                explain: (message) => showNotice(message, 'info'),
                tabCount: () => getAppSettings()?.tabs.length ?? 0,
            })
        );

        // Also only now, for a stronger reason: whether it may fetch icons at
        // all is a setting, and until settings are loaded the answer is no.
        installSenderIcons({ getAccountId: () => getUserEmail(), getPrefs: senderIconPrefs });
    } catch (e) {
        console.error('Gmail Tabs: Error in finalizeInit', e);
        // A failure before the settings arrived leaves an empty bar. Try again
        // a few times, unless this copy is orphaned or has stood down, where
        // trying again cannot help.
        if (!settingsReady && !standingDown && isExtensionContextAlive() && initAttempt < INIT_RETRY_DELAYS_MS.length) {
            const delay = INIT_RETRY_DELAYS_MS[initAttempt++];
            initRetryTimer = setTimeout(() => {
                initRetryTimer = null;
                if (standingDown) return;
                finalizeInit(email).catch((err) => console.error('Gmail Tabs: retrying initialization failed', err));
            }, delay);
        } else if (!settingsReady) {
            recordIntegrationHealth('tabBar', 'unavailable', 'no-settings');
        }
    }
}

async function initializeFromDOM(): Promise<void> {
    console.log('Gmail Tabs: Starting DOM-based initialization...');
    let email = extractEmailFromDOM();
    if (email) {
        console.log('Gmail Tabs: Email found immediately:', email);
        if (!getUserEmail()) {
            setUserEmail(email);
            reportUninstallAddress();
            initPromise = initPromise || finalizeInit(email);
            await initPromise;
        }
    } else {
        console.log('Gmail Tabs: Email not found yet, polling DOM...');
        // An async interval callback has nowhere to reject to, so it catches
        // its own failure. Without this, a storage error during the polling
        // path lost the tab bar in silence while the immediate path above
        // reported the identical failure.
        const poll = (): void => {
            if (standingDown) return stopAccountPolling();
            email = extractEmailFromDOM();
            if (!email) return;
            console.log('Gmail Tabs: Account detected via polling:', email);
            stopAccountPolling();
            if (getUserEmail()) return;
            setUserEmail(email);
            reportUninstallAddress();
            initPromise = initPromise || finalizeInit(email);
            initPromise.catch((err) => {
                console.error('Gmail Tabs: account initialization failed after polling', err);
            });
        };
        accountPoller = setInterval(poll, 1000);

        // A minute of polling every second, then every five seconds for as
        // long as it takes. Stopping outright used to leave a Gmail that took
        // over a minute to name the account (a slow link, a login
        // interstitial) with an empty bar until the tab was reloaded.
        accountPollerSlowdown = setTimeout(() => {
            accountPollerSlowdown = null;
            if (accountPoller) clearInterval(accountPoller);
            accountPoller = standingDown ? null : setInterval(poll, 5000);
        }, 60000);
    }
}

function stopAccountPolling(): void {
    if (accountPoller) clearInterval(accountPoller);
    if (accountPollerSlowdown) clearTimeout(accountPollerSlowdown);
    accountPoller = null;
    accountPollerSlowdown = null;
}

/**
 * Wire the "Show as Tabs" item in Gmail's own label menu.
 *
 * Everything the module needs is passed in rather than imported by it, for
 * the same reason the modals are wired this way: it keeps the module testable
 * without a Gmail page, and it keeps the storage write path in one place.
 *
 * `getTabs` reads the live settings on every call rather than closing over a
 * snapshot. The menu can be opened minutes after this runs, and by then the
 * user may have added or removed tabs from the options page or another Gmail
 * tab, either of which would make a captured list wrong.
 */
/**
 * Take the settings a write answered with, unless a newer copy has already
 * arrived through storage.onChanged from another tab while the reply was in
 * flight: the two are not ordered, and the older one would undo the newer.
 */
function adoptIfNotOlder(settings: Settings): void {
    const current = getAppSettings();
    if (current && (current.rev ?? 0) > (settings.rev ?? 0)) return;
    setAppSettings(settings);
}

function installLabelMenuItem(): void {
    installLabelMenu({
        getAccountId: () => getUserEmail(),
        getTabs: () => getAppSettings()?.tabs ?? [],
        addLabelTab: async (title, labelName) => {
            const account = getUserEmail();
            if (!account) return;
            adoptIfNotOlder(await addTab(account, title, labelName, 'label'));
            void recordSuccess();
        },
        removeLabelTab: async (tabId) => {
            const account = getUserEmail();
            if (!account) return;
            adoptIfNotOlder(await removeTab(account, tabId));
        },
        onChanged: () => {
            renderTabs();
            broadcastKnownLabels();
        },
        onError: (error) => {
            // Visible, because production builds drop the console: a full
            // sync item used to make "Show as Tabs" do nothing, silently.
            console.error('Gmail Tabs: the label menu action failed', error);
            reportSettingsWriteFailure(error);
        },
    });
}

/**
 * The sender icon preferences, read fresh on every scan so a change made on
 * the options page applies without a reload. Null until settings are loaded,
 * which the module reads as "off".
 */
function senderIconPrefs(): SenderIconPrefs | null {
    const settings = getAppSettings();
    if (!settings) return null;
    return {
        enabled: settings.senderIcons,
        favicons: settings.senderIconsFavicons,
        domainText: settings.senderIconsDomain,
        mailboxStyle: settings.senderIconsMailbox,
    };
}

function injectPageWorld(): void {
    const script = document.createElement('script');
    script.src = chrome.runtime.getURL('js/xhrInterceptor.js');
    script.onload = () => script.remove();
    (document.head || document.documentElement).appendChild(script);
}

/**
 * Tell the page-world XHR interceptor which labels the user has tabs for, so it
 * can ignore unrelated [string, number] tuples from Gmail's sync protocol.
 */
function broadcastKnownLabels(): void {
    const settings = getAppSettings();
    if (!settings) return;
    try {
        document.dispatchEvent(
            new CustomEvent('gmailTabs:setKnownLabels', { detail: computeKnownLabelTokens(settings.tabs) })
        );
    } catch {
        /* non-fatal */
    }
}

/**
 * After the first-run tour is finished, offer starter tabs (1.12.0), unless
 * this copy has stood down meanwhile.
 */
function offerStarterTabs(): void {
    if (!standingDown) showStarterModal();
}

function handleUrlChange(): void {
    updateActiveTab();
}

// ---------------------------------------------------------------------------
// Main Init
// ---------------------------------------------------------------------------

/**
 * Stop, because another copy of this script has taken the page over.
 *
 * Called when the extension is updated or reloaded and the worker injects a
 * fresh copy into this already-open tab. This copy's `chrome.*` calls are
 * dead by then, so everything it still does is either useless or in the live
 * copy's way: the observer would re-position a bar it no longer owns, and the
 * label menu would keep offering an item whose click cannot reach storage.
 *
 * The page furniture goes too. The live copy clears it on arrival as well,
 * and both are idempotent, so it does not matter which of them gets there
 * first.
 */
function standDown(): void {
    standingDown = true;
    if (observer) {
        observer.disconnect();
        observer = null;
    }
    if (observerDebounceTimer) {
        clearTimeout(observerDebounceTimer);
        observerDebounceTimer = null;
    }
    if (injectionRetryTimer) {
        clearTimeout(injectionRetryTimer);
        injectionRetryTimer = null;
    }
    if (initRetryTimer) {
        clearTimeout(initRetryTimer);
        initRetryTimer = null;
    }
    stopAccountPolling();
    disposeTabs();
    while (disposers.length) {
        try {
            disposers.pop()!();
        } catch {
            // An orphan's chrome.* removeListener can throw; the page-side
            // listeners around it still come off.
        }
    }
    uninstallLabelMenu();
    uninstallSenderIcons();
    // The tour this copy opened is about to be cleared with the rest of the
    // furniture. The flag that asked for it is already spent, so hand it on
    // rather than lose the first-run tour.
    if (tourIsMine && document.querySelector('.glt-ob-scrim')) {
        document.dispatchEvent(new CustomEvent(TOUR_HANDOVER_EVENT));
    }
    removeOurPageFurniture();
    console.log('Gmail Tabs: a newer copy has taken this tab over; standing down');
}

async function init(): Promise<void> {
    console.log('Gmail Tabs: Initializing...');

    // Before the claim below, so that a copy handing the page over while its
    // tour is open can pass the tour to this one. Deferred a turn because the
    // claim clears the page right after the old copy answers.
    listen(document, TOUR_HANDOVER_EVENT, () => {
        setTimeout(() => {
            if (standingDown) return;
            tourIsMine = true;
            showOnboarding(offerStarterTabs);
        }, 0);
    });

    // First, before anything is built: this page may already hold a copy of
    // this script, orphaned by the update that injected this one.
    claimPage(standDown);

    // Before any component records a verdict: a definite break says so in
    // Gmail itself, once (1.12.0, healthNotice.ts).
    disposers.push(installHealthNotices());

    injectPageWorld();

    // Deliberately not awaited: injection and the observer must start while
    // account detection is still polling. Not awaited is not unwatched,
    // though. A rejection here means no tab bar ever appears, which was
    // previously indistinguishable from Gmail simply being slow.
    initializeFromDOM().catch((err) => {
        console.error('Gmail Tabs: account initialization failed; the tab bar will not appear', err);
        // Never silence (ADR-049): the bar will not come, so say so.
        if (!standingDown) showNotice('Gmail Labels as Tabs could not start. Reload Gmail to try again.', 'error');
    });
    attemptInjection();
    startObserver();

    listen(window, 'popstate', handleUrlChange);

    // Storage change listener
    const onStorageChanged = (changes: { [key: string]: chrome.storage.StorageChange }, area: string): void => {
        if (standingDown) return;
        // Global theme lives in storage.local so a change in any account's tab
        // propagates to every Gmail tab in the window.
        if (area === 'local' && changes[GLOBAL_THEME_STORAGE_KEY]) {
            const newTheme = changes[GLOBAL_THEME_STORAGE_KEY].newValue;
            if (newTheme === 'light' || newTheme === 'dark' || newTheme === 'system') {
                currentGlobalTheme = newTheme;
                applyTheme(currentGlobalTheme);
            }
            return;
        }

        if (area === 'sync') {
            console.log('Gmail Tabs: Storage changed', changes);

            if (getUserEmail() && settingsReady) {
                const accountKey = `account_${getUserEmail()}`;
                const relevantKeys = [accountKey, 'tabs', 'labels'];
                const hasRelevantChange = Object.keys(changes).some((k) => relevantKeys.includes(k));

                if (hasRelevantChange) {
                    getSettings(getUserEmail()!)
                        .then((settings) => {
                            // Stood down while the read was in flight: the
                            // live copy owns the bar now (1.10.0 audit).
                            if (standingDown) return;
                            setAppSettings(settings);
                            console.log('Gmail Tabs: Reloaded settings for', getUserEmail(), getAppSettings());
                            renderTabs();
                            broadcastKnownLabels();
                            refreshSenderIcons();
                        })
                        .catch((err) => {
                            console.error('Gmail Tabs: Failed to reload settings', err);
                        });
                }
            }
        }
    };
    chrome.storage.onChanged.addListener(onStorageChanged);
    disposers.push(() => chrome.storage.onChanged.removeListener(onStorageChanged));

    // Message listener
    const onMessage = (
        message: { action?: string },
        _sender: chrome.runtime.MessageSender,
        sendResponse: (response?: unknown) => void
    ): boolean => {
        if (standingDown) return false;
        if (message.action === TOGGLE_SETTINGS_ACTION) {
            toggleSettingsModal();
            // Answered, so a promise-form sender settles instead of reporting
            // a closed port as a failure to reach this tab.
            sendResponse({ ok: true });
            return false;
        }
        if (message.action === SHOW_ONBOARDING_ACTION) {
            showOnboarding();
            sendResponse({ ok: true });
            return false;
        }
        if (message.action === PING_ACTION) {
            // The worker asks before injecting. Answering at all is the
            // answer: a tab that replies has a live content script and must
            // not be given a second one. The account rides along, so the
            // popup can open the options page on this Gmail's account rather
            // than the first one stored.
            const account = getUserEmail();
            sendResponse(account ? { ok: true, account } : { ok: true });
            return false;
        }
        // Returning true for a message we do not answer holds the sender's
        // channel open forever, so a promise-form sendMessage never settles.
        return false;
    };
    chrome.runtime.onMessage.addListener(onMessage);
    disposers.push(() => chrome.runtime.onMessage.removeListener(onMessage));

    // The rating ask is drawn by renderTabs once it is due.
    initRatingNudge(() => {
        if (!standingDown) renderTabs();
    }).catch((e: unknown) => console.warn('Gmail Tabs: could not read the rating state', e));

    // The sender icons chip (1.12.0) is drawn by renderTabs on the first visits.
    initSenderIconsChip(() => {
        if (!standingDown) renderTabs();
    }).catch((e: unknown) => console.warn('Gmail Tabs: could not read the sender icons chip state', e));

    // Badges follow Gmail's own sidebar counts as Gmail changes them.
    disposers.push(
        watchSidebarCounts(() => {
            if (!standingDown) refreshCountsFromSidebar();
        })
    );

    // Gmail committed a change to mail, or new mail arrived (xhrInterceptor.ts,
    // 1.12.2): re-read the counts that come from Gmail's feed, once Gmail has
    // settled, since a label without a sidebar row gives no other sign. Any
    // script can dispatch this event; all it can cause is a re-read of Gmail's
    // own feeds, once per quiet spell or every MAIL_ACTIVITY_MAX_WAIT_MS.
    let activityTimer: ReturnType<typeof setTimeout> | null = null;
    let activitySince: number | null = null;
    /** Gmail's last saved change, as the time feed answers must postdate. */
    let staleBefore = 0;
    let lastRereadAt = -Infinity;
    const schedule = (ms: number): void => {
        if (activityTimer) clearTimeout(activityTimer);
        activityTimer = setTimeout(rereadFeeds, ms);
    };
    function rereadFeeds(): void {
        activityTimer = null;
        if (standingDown) return;
        // However the signal arrives, re-reads stay MAIL_ACTIVITY_MIN_GAP_MS apart.
        const wait = lastRereadAt + MAIL_ACTIVITY_MIN_GAP_MS - Date.now();
        if (wait > 0) {
            schedule(wait);
            return;
        }
        activitySince = null;
        lastRereadAt = Date.now();
        // Every feed answer older than Gmail's last saved change is read again.
        markFeedCountsStale(staleBefore);
        refreshCountsFromSidebar();
    }
    listen(document, 'gmailTabs:mailActivity', () => {
        if (standingDown) return;
        const now = Date.now();
        staleBefore = now;
        activitySince ??= now;
        // Constant traffic must not put the re-read off for ever: read now, and
        // once more when Gmail goes quiet, since this read may beat the save.
        if (now - activitySince >= MAIL_ACTIVITY_MAX_WAIT_MS) {
            rereadFeeds();
            staleBefore = Date.now() + 1;
            schedule(MAIL_ACTIVITY_SETTLE_MS);
            return;
        }
        schedule(MAIL_ACTIVITY_SETTLE_MS);
    });
    disposers.push(() => {
        if (activityTimer) clearTimeout(activityTimer);
        activityTimer = null;
    });

    // Unread updates from the page-world interceptor (xhrInterceptor.ts). Any
    // script on the page can dispatch this event, so each entry is checked
    // here as well as at the source.
    listen(document, 'gmailTabs:unreadUpdate', (e: Event) => {
        if (standingDown) return;
        const detail = (e as CustomEvent).detail;
        if (!Array.isArray(detail)) return;
        const updates = detail.filter(
            (u): u is { label: string; count: number } =>
                !!u &&
                typeof u.label === 'string' &&
                u.label.length > 0 &&
                u.label.length <= 80 &&
                Number.isInteger(u.count) &&
                u.count >= 0 &&
                u.count <= 100000
        );
        if (updates.length > 0) handleUnreadUpdates(updates);
    });

    // Last, deliberately. This is the first run after install, and the tour is
    // the least important thing this function does: every listener above it
    // must be registered whether or not onboarding works at all.
    takePendingOnboarding()
        .then((pending) => {
            // The flag is cleared as it is read, so the tour opens in one tab
            // rather than in every Gmail tab the user happens to have open.
            if (!pending) return;
            if (standingDown) {
                // Taken over while the read was in flight: the flag is spent,
                // so the tour goes to the copy that now owns the page.
                document.dispatchEvent(new CustomEvent(TOUR_HANDOVER_EVENT));
                return;
            }
            tourIsMine = true;
            showOnboarding(offerStarterTabs);
        })
        .catch((err) => {
            console.warn('Gmail Tabs: could not check for a pending tour', err);
        });
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

function bootstrap(): void {
    init().catch((err) => {
        console.error('Gmail Tabs: initialization failed', err);
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
} else {
    bootstrap();
}
