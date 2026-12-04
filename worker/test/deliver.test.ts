// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatSafe, chatUrl, isChatWebhook, postChat, storeRow, purgeOld, deliver, overDailyCap, CHAT_TIMEOUT_MS, RETENTION_DAYS } from '../src/deliver.ts';

const HOOK = 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=k&token=t';
const row = { product: 'gmail-tabs', kind: 'uninstall' as const, category: 'slow', message: 'hi', replyTo: '', extra: { version: '1.10.0' } };

test('chatSafe stops mentions and caps length', () => {
  assert.equal(chatSafe('hey <users/all> there'), 'hey ‹users/all> there');
  const long = chatSafe('x'.repeat(5000));
  assert.equal(long.length, 3800);
  assert.ok(long.endsWith('…'));
});

test('chatUrl keeps the key and token and adds the thread', () => {
  const u = new URL(chatUrl(HOOK, 'gmail-tabs-uninstall'));
  assert.equal(u.searchParams.get('key'), 'k');
  assert.equal(u.searchParams.get('token'), 't');
  assert.equal(u.searchParams.get('threadKey'), 'gmail-tabs-uninstall');
  assert.equal(u.searchParams.get('messageReplyOption'), 'REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD');
});

test('only a Google Chat webhook is ever called', async () => {
  assert.equal(isChatWebhook(HOOK), true);
  assert.equal(isChatWebhook('https://evil.example/v1/spaces/x'), false);
  assert.equal(isChatWebhook(undefined), false);
  let called = false;
  const f = (async () => { called = true; return new Response('{}'); }) as unknown as typeof fetch;
  assert.equal(await postChat(f, 'https://evil.example/x', 't', 'x'), false);
  assert.equal(called, false);
});

test('postChat posts JSON text and reports the answer', async () => {
  let body = '';
  const ok = (async (_u: string, init: RequestInit) => { body = String(init.body); return new Response('{}', { status: 200 }); }) as unknown as typeof fetch;
  assert.equal(await postChat(ok, HOOK, 't', 'hello'), true);
  assert.deepEqual(JSON.parse(body), { text: 'hello' });
  const bad = (async () => new Response('no', { status: 400 })) as unknown as typeof fetch;
  assert.equal(await postChat(bad, HOOK, 't', 'x'), false);
  const throws = (async () => { throw new Error('net'); }) as unknown as typeof fetch;
  assert.equal(await postChat(throws, HOOK, 't', 'x'), false);
});

function fakeDb(fail = false) {
  const calls: { sql: string; args: unknown[] }[] = [];
  return {
    calls,
    prepare(sql: string) {
      return { bind: (...args: unknown[]) => ({ run: async () => { if (fail) throw new Error('db'); calls.push({ sql, args }); return {}; } }) };
    },
  };
}

test('storeRow writes every column and no IP', async () => {
  const db = fakeDb();
  assert.equal(await storeRow(db, row, 'chat', new Date('2026-12-04T00:00:00Z')), true);
  const [c] = db.calls;
  assert.match(c.sql, /^INSERT INTO feedback/);
  assert.deepEqual(c.args.slice(1), ['gmail-tabs', 'uninstall', '2026-12-04T00:00:00.000Z', 'slow', 'hi', null, '{"version":"1.10.0"}', 'chat']);
  assert.equal(await storeRow(fakeDb(true), row, 'chat'), false);
  assert.equal(await storeRow(undefined, row, 'chat'), false);
});

test('purgeOld deletes rows past retention', async () => {
  const db = fakeDb();
  await purgeOld(db, new Date('2026-12-04T00:00:00Z'));
  const cutoff = new Date(Date.parse('2026-12-04T00:00:00Z') - RETENTION_DAYS * 86400000).toISOString();
  assert.deepEqual(db.calls[0].args, [cutoff]);
  await purgeOld(fakeDb(true)); // never throws
});

test('deliver: Chat first, no email when Chat works', async () => {
  let emailed = false; let storedAs = '';
  const r = await deliver({ chat: async () => true, email: async () => { emailed = true; return true; }, store: async (d) => { storedAs = d; return true; } });
  assert.deepEqual(r, { ok: true, delivered: 'chat' });
  assert.equal(emailed, false);
  assert.equal(storedAs, 'chat');
});

test('deliver: email when Chat fails', async () => {
  const r = await deliver({ chat: async () => false, email: async () => true, store: async () => false });
  assert.deepEqual(r, { ok: true, delivered: 'email' });
});

test('deliver: kept is enough when both channels fail', async () => {
  const r = await deliver({ chat: async () => false, email: async () => false, store: async () => true });
  assert.deepEqual(r, { ok: true, delivered: 'stored' });
});

test('deliver: an error only when nothing worked', async () => {
  const r = await deliver({ chat: async () => false, email: async () => false, store: async () => false });
  assert.deepEqual(r, { ok: false, delivered: 'none' });
});

test('overDailyCap counts this product since midnight UTC, and allows when unknown', async () => {
  const seen: unknown[][] = [];
  const db = {
    prepare: (sql: string) => ({
      bind: (...v: unknown[]) => {
        seen.push([sql, ...v]);
        return { run: async () => ({}), first: async () => ({ n: 300 }) };
      },
    }),
  };
  assert.equal(await overDailyCap(db, 'gmail-tabs', 300, new Date('2026-12-04T15:00:00Z')), true);
  assert.deepEqual(seen[0].slice(1), ['gmail-tabs', '2026-12-04T00:00:00.000Z']);
  assert.equal(await overDailyCap(db, 'gmail-tabs', 301), false);
  assert.equal(await overDailyCap(undefined, 'gmail-tabs', 1), false);
  const broken = { prepare: () => { throw new Error('down'); } };
  assert.equal(await overDailyCap(broken as never, 'gmail-tabs', 1), false);
});

test('Chat and email together stay inside the extension\'s 12 s', () => {
  assert.ok(CHAT_TIMEOUT_MS + 5000 < 12000);
});
