// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Where a submission goes, and where it is kept (owner's decision, 2026-12-04).
 *
 *   1. Google Chat first: one incoming-webhook message in the owner's space, threaded per kind
 *      so a week of answers reads as one conversation.
 *   2. Email only as the fallback, when Chat is not configured or does not answer, so a broken
 *      webhook never loses a message.
 *   3. Kept in D1 (palworks-feedback) whatever happened above, for release planning, and
 *      deleted after RETENTION_DAYS. No IP address is ever stored.
 *
 * The person submitting is told it worked when any one of the three succeeded: the message is
 * then either in front of us or safely kept. Only when all three fail do they see an error.
 *
 * No imports, so the tests can run it under plain Node with injected fetch and database.
 * The website relay (Gmail-Labels-As-Tabs-Website, worker/src/deliver.ts) carries the same file.
 */

export const RETENTION_DAYS = 365;
const CHAT_MAX_CHARS = 3800;
/**
 * Chat then email run one after the other, and the extension gives up after
 * 12 s (feedback.ts). 4 s here and 5 s for email keep the worst case under
 * that, so the sender never sees a timeout for a message that then arrived
 * (1.11.0 audit).
 */
export const CHAT_TIMEOUT_MS = 4000;

/**
 * Text that cannot ping anyone or break out of plain text in Google Chat. Chat turns `<users/all>`
 * and `<users/123>` into mentions, so every `<` a visitor typed becomes a look-alike that does not.
 */
export function chatSafe(text: string, max = CHAT_MAX_CHARS): string {
  const s = String(text ?? '').replace(/</g, '‹');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** The webhook with a thread key, replying in that thread or starting it. */
export function chatUrl(webhook: string, threadKey: string): string {
  const u = new URL(webhook);
  u.searchParams.set('threadKey', threadKey);
  u.searchParams.set('messageReplyOption', 'REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD');
  return u.toString();
}

/** Only a Google Chat incoming webhook is ever called, so a mistyped secret cannot post elsewhere. */
export function isChatWebhook(v: unknown): v is string {
  return typeof v === 'string' && /^https:\/\/chat\.googleapis\.com\/v1\/spaces\/[^\s]+$/.test(v);
}

export async function postChat(
  fetchFn: typeof fetch,
  webhook: string | undefined,
  threadKey: string,
  text: string
): Promise<boolean> {
  if (!isChatWebhook(webhook)) return false;
  try {
    const res = await fetchFn(chatUrl(webhook, threadKey), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(CHAT_TIMEOUT_MS),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface FeedbackRow {
  product: string;
  kind: 'feedback' | 'uninstall';
  category: string;
  message: string;
  replyTo: string;
  extra: Record<string, string>;
}

/** The subset of D1 used here, so tests can pass a stand-in. */
export interface DbLike {
  prepare(sql: string): {
    bind(...v: unknown[]): { run(): Promise<unknown>; first?<T = Record<string, unknown>>(): Promise<T | null> };
  };
}

/**
 * True when `product` has already kept `cap` messages since midnight UTC. D1 is
 * consistent, unlike a KV counter written from many locations at once, so this
 * holds the daily ceiling under a spread-out flood. Unknown means allowed.
 */
export async function overDailyCap(db: DbLike | undefined, product: string, cap: number, now = new Date()): Promise<boolean> {
  if (!db) return false;
  try {
    const midnight = now.toISOString().slice(0, 10) + 'T00:00:00.000Z';
    const stmt = db.prepare('SELECT COUNT(*) AS n FROM feedback WHERE product = ? AND created_at >= ?').bind(product, midnight);
    if (!stmt.first) return false;
    const row = await stmt.first<{ n: number }>();
    return Number(row?.n ?? 0) >= cap;
  } catch {
    return false;
  }
}

/** Keep one submission; true when it was written. Never throws. */
export async function storeRow(db: DbLike | undefined, row: FeedbackRow, delivered: string, now = new Date()): Promise<boolean> {
  if (!db) return false;
  try {
    await db
      .prepare(
        'INSERT INTO feedback (id, product, kind, created_at, category, message, reply_to, extra, delivered) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(
        crypto.randomUUID(),
        row.product,
        row.kind,
        now.toISOString(),
        row.category,
        row.message,
        row.replyTo || null,
        JSON.stringify(row.extra),
        delivered
      )
      .run();
    return true;
  } catch {
    return false;
  }
}

/** Delete what is past retention. Best-effort; run after the answer through waitUntil. */
export async function purgeOld(db: DbLike | undefined, now = new Date()): Promise<void> {
  if (!db) return;
  try {
    const cutoff = new Date(now.getTime() - RETENTION_DAYS * 86400 * 1000).toISOString();
    await db.prepare('DELETE FROM feedback WHERE created_at < ?').bind(cutoff).run();
  } catch {
    /* the next submission tries again */
  }
}

/** Chat, else email; then keep it. `ok` is what the person is told. */
export async function deliver(steps: {
  chat: () => Promise<boolean>;
  email: () => Promise<boolean>;
  store: (delivered: string) => Promise<boolean>;
}): Promise<{ ok: boolean; delivered: 'chat' | 'email' | 'stored' | 'none' }> {
  const chatOk = await steps.chat();
  const emailOk = chatOk ? false : await steps.email();
  const via = chatOk ? 'chat' : emailOk ? 'email' : 'stored';
  const stored = await steps.store(via);
  if (chatOk || emailOk) return { ok: true, delivered: via };
  return stored ? { ok: true, delivered: 'stored' } : { ok: false, delivered: 'none' };
}
