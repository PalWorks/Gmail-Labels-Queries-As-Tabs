// SPDX-License-Identifier: AGPL-3.0-only
/**
 * rules.ts
 *
 * Generates Google Apps Script code from user-defined tab rules.
 * The generated script automates email management actions (trash, archive,
 * mark-as-read, move-to-label) using the GmailApp service.
 *
 * This module is consumed by the Options page UI when the user
 * clicks "Generate and copy script".
 */

import { Tab, Rule, RuleAction, clampDaysOld } from '../utils/storage';
import { decodeGmailHashSegment } from '../utils/gmailHash';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface EnrichedRule extends Rule {
    tabTitle: string;
    tabValue: string;
    /** The user label the rule searches, or '' for a category rule. */
    gmailLabel: string;
    /** The Gmail category the rule searches, for a `#category/...` tab. */
    gmailCategory?: GmailCategory;
}

/**
 * Gmail's inbox categories. They are not user labels: Gmail searches them as
 * `category:promotions`, GmailApp does not return them from `getLabels()`,
 * and a `label:"Promotions"` search finds nothing unless the user happens to
 * have made a label of that name. Their views live at `#category/<name>`.
 */
export const GMAIL_CATEGORIES = ['promotions', 'social', 'updates', 'forums'] as const;
export type GmailCategory = (typeof GMAIL_CATEGORIES)[number];

/** What a rule's search is scoped to: a user label, or a Gmail category. */
export type RuleTarget = { kind: 'label'; label: string } | { kind: 'category'; category: GmailCategory };

/**
 * Upper bound on threads a single rule touches in one run of the generated
 * script. The actions are destructive and the script runs unattended, so a
 * rule that matches far more than intended should stop somewhere reviewable.
 */
export const MAX_THREADS_PER_RUN = 200;

/**
 * GmailApp's batch methods (moveThreadsToTrash, moveThreadsToArchive,
 * markThreadsRead, GmailLabel.addToThreads and removeFromThreads) reject an
 * array of more than 100 threads, so a full run of MAX_THREADS_PER_RUN is
 * handed to them in pieces.
 */
export const GMAIL_BATCH_LIMIT = 100;

/**
 * Apps Script stops a run at six minutes. The script stops starting new rules
 * and new batches after this much, which leaves room to write the summary and
 * the Sheet log before the limit arrives.
 */
export const TIME_BUDGET_MS = 5 * 60 * 1000;

/**
 * Resolves the Gmail label name a tab targets, or null if the tab does not map
 * to a label. Automation rules run as Gmail `label:` searches, so only these
 * tabs can drive a rule:
 *   - type 'label'            → the label name itself
 *   - type 'hash' '#label/X'  → the decoded label name X
 * System/search hash tabs (#inbox, #starred, #search/...) return null.
 */
export function tabToGmailLabel(tab: Tab): string | null {
    if (tab.type === 'label') {
        return tab.value.trim() || null;
    }
    if (tab.type === 'hash' && tab.value.startsWith('#label/')) {
        const raw = tab.value.slice('#label/'.length);
        const decoded = decodeGmailHashSegment(raw).trim();
        return decoded || null;
    }
    return null;
}

/**
 * Resolves the Gmail category a tab shows, or null. Only `#category/<name>`
 * hash tabs for one of GMAIL_CATEGORIES qualify; `#category/primary` does
 * not, because Primary is what is left over rather than something Gmail can
 * search for.
 */
export function tabToGmailCategory(tab: Tab): GmailCategory | null {
    if (tab.type !== 'hash' || !tab.value.startsWith('#category/')) return null;
    const name = tab.value.slice('#category/'.length).trim().toLowerCase();
    return (GMAIL_CATEGORIES as readonly string[]).includes(name) ? (name as GmailCategory) : null;
}

/**
 * What a rule on this tab would search, or null if a rule cannot run on it.
 * This is the one place that decides which tabs can carry a rule: the options
 * page lists exactly these tabs, and the generator skips everything else.
 */
export function tabToRuleTarget(tab: Tab): RuleTarget | null {
    const label = tabToGmailLabel(tab);
    if (label) return { kind: 'label', label };
    const category = tabToGmailCategory(tab);
    if (category) return { kind: 'category', category };
    return null;
}

// ---------------------------------------------------------------------------
// Script Generation
// ---------------------------------------------------------------------------

/** The hour (in the script project's time zone) installDailyCleanup() schedules the daily run for. */
export const DAILY_RUN_HOUR = 3;

/**
 * Generates a complete, copy-pasteable Google Apps Script from user rules.
 *
 * @param tabs - Array of user's tabs (for title/value lookup)
 * @param rules - Array of rules (only enabled ones are included)
 * @param accountId - Gmail account email this script is generated for
 * @param sheetUrl - Optional Google Sheet URL for activity logging
 * @returns Valid Apps Script source code as a string
 */
const RULE_ACTIONS: readonly RuleAction[] = ['trash', 'archive', 'markRead', 'moveToLabel'];

/**
 * Why a rule cannot run, or null when it can. Shown beside the rule in
 * Settings; generateAppsScript leaves such a rule out of the script.
 */
export function ruleProblem(rule: Rule, tab: Tab | undefined): string | null {
    if (rule.action !== 'moveToLabel') return null;
    const to = (rule.targetLabel ?? '').trim();
    if (!to) return 'Choose the label to move to.';
    const target = tab ? tabToRuleTarget(tab) : null;
    if (target?.kind === 'label' && to.toLowerCase() === target.label.toLowerCase())
        return 'Choose a different label: this is the tab’s own label.';
    return null;
}

export function generateAppsScript(tabs: Tab[], rules: Rule[], accountId: string, sheetUrl?: string): string {
    const enabledRules = rules.filter((r) => r.enabled);

    // Enrich rules with tab metadata. Rules whose tab resolves to neither a
    // Gmail label nor a Gmail category are skipped: they cannot produce a
    // search that is scoped to anything.
    const enriched: EnrichedRule[] = enabledRules
        .map((rule): EnrichedRule | null => {
            const tab = tabs.find((t) => t.id === rule.tabId);
            if (!tab) return null;
            const target = tabToRuleTarget(tab);
            if (!target) return null;
            // Only the four known actions and a sane age ever reach the script,
            // whatever storage held (constraint 2: nothing unchecked is spliced in).
            if (!RULE_ACTIONS.includes(rule.action)) return null;
            const daysOld = clampDaysOld(rule.daysOld);
            // A move needs somewhere to move to, and somewhere else: an empty
            // target moves nothing, and the tab's own label as target would
            // strip that label from every matching thread.
            if (rule.action === 'moveToLabel') {
                const to = (rule.targetLabel ?? '').trim();
                if (!to) return null;
                if (target.kind === 'label' && to.toLowerCase() === target.label.toLowerCase()) return null;
            }
            const base = { ...rule, daysOld, tabTitle: tab.title, tabValue: tab.value };
            return target.kind === 'label'
                ? { ...base, gmailLabel: target.label }
                : { ...base, gmailLabel: '', gmailCategory: target.category };
        })
        .filter((r): r is EnrichedRule => r !== null);

    const rulesArrayStr = enriched.map((r) => buildRuleConfigLine(r)).join(',\n    ');
    const sheetSection = sheetUrl ? buildSheetLogging(sheetUrl) : '';
    const sheetCallStr = sheetUrl ? '\n  logToSheet(results);' : '';

    // The account id lands in two different languages: a JavaScript string
    // literal, and the block comment in the script header. They need different
    // escapers. Using the string escaper for both is how a `*/` in the value
    // closed the header comment and turned whatever followed into live
    // top-level code in a script the user runs under their own Google account.
    const escapedAccountId = escapeForScript(accountId);
    const commentAccountId = escapeForComment(accountId);

    return `/**
 * Gmail Auto-Cleanup Script
 * Generated by "Gmail Labels as Tabs" Chrome Extension
 * Generated on: ${new Date().toISOString().split('T')[0]}
 * Generated for: ${commentAccountId}
 *
 * This script automatically manages emails based on your configured rules.
 *
 * TO START: press Run (▷) at the top. installDailyCleanup is the first
 * function, so it is already selected. Allow access when Google asks, and
 * autoCleanup() then runs once a day on its own. Nothing is cleaned until then.
 * TO STOP: choose removeDailyCleanup in the list next to Run, and press Run.
 *
 * IMPORTANT: This script uses moveThreadsToTrash(): emails are recoverable
 * from Trash for 30 days. Nothing is permanently deleted.
 */

// ── Start and stop ─────────────────────────────────────────────────
// First in the file on purpose: the editor's Run button runs the first function.

/**
 * Schedules autoCleanup() once a day, between ${DAILY_RUN_HOUR} and ${DAILY_RUN_HOUR + 1} am in this project's time
 * zone. Safe to run again after pasting a new version: it replaces the
 * schedule, it never adds a second one.
 */
function installDailyCleanup() {
  var currentUser = Session.getActiveUser().getEmail();
  if (String(currentUser).toLowerCase() !== EXPECTED_USER.toLowerCase()) {
    Logger.log('SAFETY: Script generated for ' + EXPECTED_USER + ' but running as ' + currentUser + '. Nothing was scheduled.');
    return;
  }
  var replaced = deleteDailyRuns_();
  ScriptApp.newTrigger('autoCleanup').timeBased().everyDays(1).atHour(${DAILY_RUN_HOUR}).create();
  Logger.log((replaced ? 'Done, and the earlier schedule replaced. ' : 'Done. ') + 'autoCleanup() will run every day between ${DAILY_RUN_HOUR} and ${DAILY_RUN_HOUR + 1} am (' + Session.getScriptTimeZone() + '). Nothing has been cleaned yet. To stop it, choose removeDailyCleanup and press Run.');
}

/** Stops the daily run. Your rules and this script stay; run installDailyCleanup to start again. */
function removeDailyCleanup() {
  var removed = deleteDailyRuns_();
  Logger.log(removed ? 'Stopped: the daily run is off.' : 'There was no daily run to stop.');
  return removed;
}

/** Deletes this project's autoCleanup triggers, quietly; how many. The trailing _ keeps it out of the Run list. */
function deleteDailyRuns_() {
  var triggers = ScriptApp.getProjectTriggers();
  var removed = 0;
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'autoCleanup') {
      ScriptApp.deleteTrigger(triggers[i]);
      removed++;
    }
  }
  return removed;
}

// ── Configuration ──────────────────────────────────────────────────
var EXPECTED_USER = '${escapedAccountId}';
var RULES = [
    ${rulesArrayStr}
];

// Upper bound on threads touched per rule per run. These actions are
// destructive, so a rule that unexpectedly matches half the mailbox stops at a
// number you can review and undo rather than running to completion.
var MAX_THREADS_PER_RUN = ${MAX_THREADS_PER_RUN};

// GmailApp's batch methods accept at most ${GMAIL_BATCH_LIMIT} threads per call.
var BATCH_SIZE = ${GMAIL_BATCH_LIMIT};

// Apps Script stops a run at six minutes. After this long no new rule or batch
// is started, so the summary and the Sheet log are still written, and the
// rest is picked up on the next run.
var TIME_BUDGET_MS = ${TIME_BUDGET_MS};
var RUN_STARTED_AT = 0;

function outOfTime() {
  return Date.now() - RUN_STARTED_AT > TIME_BUDGET_MS;
}

/**
 * Builds the search for a rule.
 *
 * The label MUST be quoted. Gmail splits an unquoted label: operator at the
 * first space, so a label named "Old Stuff" would search for label:Old AND
 * Stuff and match threads that were never in the label, which, for a trash
 * rule, deletes the wrong mail. Gmail has no escape for a quote inside a
 * quoted term, so any quote in the name is dropped here; threadHasLabel below
 * is what actually guarantees we only act on the right threads.
 *
 * A category rule searches category:<name>, which is how Gmail finds its
 * Promotions, Social, Updates and Forums tabs; they are not labels.
 *
 * Archive and Mark Read exclude threads they have already handled. Without
 * that, archived and read threads still match, the newest
 * MAX_THREADS_PER_RUN of them fill every run, and the rule never reaches
 * anything older. A category Move to Label excludes threads already in the
 * target, for the same reason: it has no source label to remove.
 */
function buildQuery(rule) {
  var scope = rule.category
    ? 'category:' + rule.category
    : 'label:"' + String(rule.label).replace(/"/g, '') + '"';
  var query = scope + ' older_than:' + rule.daysOld + 'd';
  if (rule.action === 'archive') query += ' in:inbox';
  if (rule.action === 'markRead') query += ' is:unread';
  if (rule.action === 'moveToLabel' && rule.category && rule.targetLabel) {
    query += ' -label:"' + String(rule.targetLabel).replace(/"/g, '') + '"';
  }
  return query;
}

/** What the log calls a rule. */
function ruleName(rule) {
  return rule.category ? 'category:' + rule.category : rule.label;
}

/** Exact, case-sensitive check that a thread really carries the label. */
function threadHasLabel(thread, labelName) {
  var labels = thread.getLabels();
  for (var i = 0; i < labels.length; i++) {
    if (labels[i].getName() === labelName) return true;
  }
  return false;
}

/**
 * Hands threads to fn at most BATCH_SIZE at a time, stopping between batches
 * once the time budget is spent. Returns how many threads were handed over.
 */
function inBatches(threads, fn) {
  for (var i = 0; i < threads.length; i += BATCH_SIZE) {
    if (outOfTime()) return i;
    fn(threads.slice(i, i + BATCH_SIZE));
  }
  return threads.length;
}

// ── Main Function ──────────────────────────────────────────────────
function autoCleanup() {
  RUN_STARTED_AT = Date.now();

  var currentUser = Session.getActiveUser().getEmail();
  if (String(currentUser).toLowerCase() !== EXPECTED_USER.toLowerCase()) {
    Logger.log('SAFETY: Script generated for ' + EXPECTED_USER + ' but running as ' + currentUser + '. Aborting.');
    return;
  }

  var results = [];

  for (var r = 0; r < RULES.length; r++) {
    if (outOfTime()) {
      Logger.log('NOTE: stopped after ' + Math.round(TIME_BUDGET_MS / 60000) + ' minutes. ' + (RULES.length - r) + ' rule(s) continue on the next run.');
      break;
    }
    runRule(RULES[r], results);
  }

  if (results.length > 0) {
    Logger.log('\\n── Summary ──');
    results.forEach(function(r) {
      if (r.error) {
        Logger.log('  ✗ ' + r.label + ': ERROR - ' + r.error);
      } else {
        Logger.log('  ✓ ' + r.label + ': ' + r.count + ' threads ' + r.action);
      }
    });
  }
${sheetCallStr}
}

function runRule(rule, results) {
  var name = ruleName(rule);
  try {
    var query = buildQuery(rule);
    var matched = GmailApp.search(query, 0, MAX_THREADS_PER_RUN);

    // Defence in depth before a destructive action: Gmail search is a
    // fuzzy query language, not an exact-match lookup, so confirm every
    // thread genuinely carries this label before touching it. A category
    // is not a label GmailApp can read back, so a category rule relies on
    // the search alone.
    var threads = rule.category
      ? matched
      : matched.filter(function(t) { return threadHasLabel(t, rule.label); });

    if (matched.length !== threads.length) {
      Logger.log('NOTE: ' + (matched.length - threads.length) + ' thread(s) matched the search for "' + name + '" but do not carry that label. Skipped.');
    }
    if (matched.length === MAX_THREADS_PER_RUN) {
      Logger.log('NOTE: hit the ' + MAX_THREADS_PER_RUN + '-thread cap for "' + name + '". The rest will be picked up on the next run.');
    }

    if (threads.length === 0) return;

    var done = 0;
    ${buildActionSwitch()}

    if (done < threads.length) {
      Logger.log('NOTE: out of time partway through "' + name + '". ' + (threads.length - done) + ' thread(s) continue on the next run.');
    }

    results.push({
      label: name,
      action: rule.action,
      count: done,
      date: new Date().toLocaleString()
    });

    Logger.log('Processed ' + done + ' threads from "' + name + '" (' + rule.action + ')');
  } catch (e) {
    Logger.log('ERROR processing rule for "' + name + '": ' + e.message);
    results.push({
      label: name,
      action: rule.action,
      count: 0,
      date: new Date().toLocaleString(),
      error: e.message
    });
  }
}
${sheetSection}
/**
 * ── Setup ──────────────────────────────────────────────────────────
 *
 * 1. In a new Apps Script project, select everything already there
 *    (Ctrl+A / Cmd+A), paste this script over it, and save (Ctrl+S / Cmd+S).
 * 2. Press Run (▷). installDailyCleanup runs, asks for access once, and
 *    schedules autoCleanup() every day between ${DAILY_RUN_HOUR} and ${DAILY_RUN_HOUR + 1} am. Do not add a
 *    trigger by hand as well: that would run the cleanup twice a day.
 * 3. After changing your rules, paste the new version over this one. The
 *    schedule stays; press Run again only if you ran removeDailyCleanup.
 *
 * To clean up once now: choose autoCleanup in the list next to Run, press Run.
 * To stop: choose removeDailyCleanup in the list next to Run, press Run.
 */
`;
}

// ---------------------------------------------------------------------------
// Internal Helpers
// ---------------------------------------------------------------------------

/**
 * Builds a single rule config line for the RULES array.
 */
function buildRuleConfigLine(rule: EnrichedRule): string {
    // A category comes from a fixed list, but it is escaped all the same: the
    // cost is nothing, and it keeps "every string is escaped" a rule without
    // exceptions to reason about.
    const scope = rule.gmailCategory
        ? `category: '${escapeForScript(rule.gmailCategory)}'`
        : `label: '${escapeForScript(rule.gmailLabel)}'`;
    const parts = [scope, `daysOld: ${rule.daysOld}`, `action: '${rule.action}'`];

    if (rule.action === 'moveToLabel' && rule.targetLabel) {
        parts.push(`targetLabel: '${escapeForScript(rule.targetLabel)}'`);
    }

    // Include tab title as comment for readability. The title is user data and
    // can arrive from an imported config, so it is sanitised for a comment
    // context, not a string one: a title containing `*/` would otherwise close
    // the comment and inject statements into a script the user runs under their
    // own Google account.
    return `{ ${parts.join(', ')} } /* ${escapeForComment(rule.tabTitle)} */`;
}

/**
 * Builds the action switch block inside the forEach loop.
 */
function buildActionSwitch(): string {
    return `switch (rule.action) {
      case 'trash':
        done = inBatches(threads, function(batch) { GmailApp.moveThreadsToTrash(batch); });
        break;
      case 'archive':
        done = inBatches(threads, function(batch) { GmailApp.moveThreadsToArchive(batch); });
        break;
      case 'markRead':
        done = inBatches(threads, function(batch) { GmailApp.markThreadsRead(batch); });
        break;
      case 'moveToLabel':
        if (rule.targetLabel) {
          var targetLbl = GmailApp.getUserLabelByName(rule.targetLabel);
          if (!targetLbl) {
            targetLbl = GmailApp.createLabel(rule.targetLabel);
          }
          var sourceLbl = rule.category ? null : GmailApp.getUserLabelByName(rule.label);
          done = inBatches(threads, function(batch) {
            targetLbl.addToThreads(batch);
            if (sourceLbl) sourceLbl.removeFromThreads(batch);
          });
        }
        break;
    }`;
}

/**
 * Builds the Google Sheet logging section if a Sheet URL is provided.
 */
function buildSheetLogging(sheetUrl: string): string {
    const escaped = escapeForScript(sheetUrl);
    return `
// ── Activity Logging ───────────────────────────────────────────────
var SHEET_URL = '${escaped}';

function logToSheet(results) {
  try {
    var sheet = SpreadsheetApp.openByUrl(SHEET_URL).getActiveSheet();

    // Add header row if sheet is empty
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(['Date', 'Label', 'Action', 'Threads', 'Status']);
      sheet.getRange(1, 1, 1, 5).setFontWeight('bold');
    }

    results.forEach(function(r) {
      sheet.appendRow([
        r.date,
        r.label,
        r.action,
        r.count,
        r.error ? 'ERROR: ' + r.error : 'Success'
      ]);
    });

    Logger.log('Results logged to Google Sheet');
  } catch (e) {
    Logger.log('WARNING: Could not log to Sheet: ' + e.message);
    Logger.log('Sheet URL: ' + SHEET_URL);
  }
}
`;
}

/**
 * Escapes characters that could break a single-quoted string in the generated
 * script. Carriage returns and the Unicode line separators matter as much as
 * newlines: JavaScript treats U+2028 and U+2029 as line terminators, so an
 * unescaped one ends the string literal.
 */
function escapeForScript(str: string): string {
    return str
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
        .replace(/\n/g, '\\n')
        .replace(/\r/g, '\\r')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
}

/**
 * Makes a string safe to drop inside a /* ... *\/ comment. Block comments have
 * no escape sequence, so the delimiters are broken up rather than escaped, and
 * line breaks are flattened so the comment cannot spill onto the next line.
 */
function escapeForComment(str: string): string {
    return str
        .replace(/\*\//g, '* /')
        .replace(/\/\*/g, '/ *')
        .replace(/[\r\n\u2028\u2029]+/g, ' ');
}
