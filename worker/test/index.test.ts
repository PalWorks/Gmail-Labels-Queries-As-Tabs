// SPDX-License-Identifier: AGPL-3.0-only
// Worker logic tests, plain Node (node --test strips the types). Resend is
// never called: global fetch is replaced for each test.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker, { buildEmail, cleanMessage, ipKey } from '../src/index.ts';

function memoryKv() {
    const store = new Map<string, string>();
    return {
        store,
        async get(k: string) {
            return store.has(k) ? (store.get(k) as string) : null;
        },
        async put(k: string, v: string) {
            store.set(k, v);
        },
    };
}

let kv: ReturnType<typeof memoryKv>;
let sent: { url: string; body: any }[];
const realFetch = globalThis.fetch;

function env(overrides: Record<string, unknown> = {}) {
    return {
        RESEND_API_KEY: 're_test',
        IP_HASH_SECRET: 'test-secret',
        FEEDBACK_RATE_LIMIT: kv,
        FEEDBACK_FROM: 'from@example.com',
        FEEDBACK_TO: 'to@example.com',
        ...overrides,
    } as any;
}

/** A JSON POST as a browser sends it, Content-Length included. */
function post(body: unknown, ip = '203.0.113.7') {
    const text = JSON.stringify(body);
    return new Request('https://relay.example/feedback', {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            'content-length': String(new TextEncoder().encode(text).length),
            'cf-connecting-ip': ip,
            'cf-ipcountry': 'AU',
        },
        body: text,
    });
}

/** A raw POST with the headers given, and a declared length unless one is given. */
function raw(body: string, headers: Record<string, string>) {
    return new Request('https://relay.example/feedback', {
        method: 'POST',
        headers: { 'content-length': String(new TextEncoder().encode(body).length), ...headers },
        body,
    });
}

const good = { category: 'bug', message: 'The tabs vanish after a reload.', diagnostics: { version: '1.8.0' } };

beforeEach(() => {
    kv = memoryKv();
    sent = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
        sent.push({ url, body: JSON.parse(String(init.body)) });
        return new Response('{}', { status: 200 });
    }) as any;
});

test.after(() => {
    globalThis.fetch = realFetch;
});

test('a valid message is sent, with no country in it', async () => {
    const res = await worker.fetch(post(good), env());
    assert.equal(res.status, 200);
    assert.equal(sent.length, 1);
    assert.doesNotMatch(sent[0].body.html, /country|AU/);
});

test('the counter is named by a keyed hash, never the IP', async () => {
    await worker.fetch(post(good), env());
    const keys = [...kv.store.keys()];
    assert.ok(keys.every((k) => !k.includes('203.0.113.7')));
    assert.ok(keys.includes(`rl:${await ipKey('test-secret', '203.0.113.7')}`));
});

test('ipKey depends on the secret', async () => {
    assert.notEqual(await ipKey('a', '203.0.113.7'), await ipKey('b', '203.0.113.7'));
    assert.match(await ipKey('a', '203.0.113.7'), /^[0-9a-f]{32}$/);
});

test('fails closed without IP_HASH_SECRET', async () => {
    const res = await worker.fetch(post(good), env({ IP_HASH_SECRET: '' }));
    assert.equal(res.status, 500);
    assert.ok((await res.json()).error);
    assert.equal(sent.length, 0);
    assert.equal(kv.store.size, 0);
});

test('five per network per hour, then 429', async () => {
    for (let i = 0; i < 5; i++) assert.equal((await worker.fetch(post(good), env())).status, 200);
    assert.equal((await worker.fetch(post(good), env())).status, 429);
    assert.equal((await worker.fetch(post(good, '198.51.100.1'), env())).status, 200);
});

test('the daily global cap answers 503', async () => {
    kv.store.set(`all:${new Date().toISOString().slice(0, 10)}`, '300');
    const res = await worker.fetch(post(good), env());
    assert.equal(res.status, 503);
    assert.ok((await res.json()).error);
    assert.equal(sent.length, 0);
});

test('the burst binding refuses before KV is touched', async () => {
    const res = await worker.fetch(post(good), env({ BURST: { limit: async () => ({ success: false }) } }));
    assert.equal(res.status, 429);
    assert.equal(kv.store.size, 0);
});

test('a failing burst binding falls back to the KV counters', async () => {
    const res = await worker.fetch(post(good), env({ BURST: { limit: async () => { throw new Error('down'); } } }));
    assert.equal(res.status, 200);
});

test('a Resend timeout answers 504 with an error body', async () => {
    globalThis.fetch = (async () => {
        throw new DOMException('timed out', 'TimeoutError');
    }) as any;
    const res = await worker.fetch(post(good), env());
    assert.equal(res.status, 504);
    assert.ok((await res.json()).error);
});

test('a Resend failure answers 502 without echoing the provider', async () => {
    globalThis.fetch = (async () => new Response('{"account":"secret"}', { status: 500 })) as any;
    const res = await worker.fetch(post(good), env());
    assert.equal(res.status, 502);
    assert.doesNotMatch(await res.text(), /secret/);
});

test('the honeypot is answered 200 and dropped', async () => {
    const res = await worker.fetch(post({ ...good, website: 'http://spam' }), env());
    assert.equal(res.status, 200);
    assert.equal(sent.length, 0);
});

test('buildEmail escapes HTML', () => {
    const { html } = buildEmail({ category: 'bug', message: '<script>x</script>' } as any);
    assert.doesNotMatch(html, /<script>/);
});

test('every refusal answers with its own status, and sends nothing', async () => {
    const cases: Array<[Request, number]> = [
        [raw('{}', { 'content-type': 'text/plain' }), 415],
        [raw('{}', { 'content-type': 'application/json', 'content-length': String(64 * 1024) }), 413],
        [raw(JSON.stringify({ category: 'bug', message: 'x'.repeat(20000) }), { 'content-type': 'application/json' }), 413],
        [
            new Request('https://relay.example/feedback', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(good),
            }),
            411,
        ],
        [raw('not json', { 'content-type': 'application/json' }), 400],
        [post({ category: 'bug', message: 'hi' }), 400],
        [post({ ...good, replyTo: 'not-an-address' }), 400],
        [new Request('https://relay.example/feedback', { method: 'GET' }), 405],
        [new Request('https://relay.example/elsewhere', { method: 'POST' }), 404],
    ];
    for (const [request, status] of cases) {
        const res = await worker.fetch(request, env());
        assert.equal(res.status, status, `${request.method} ${new URL(request.url).pathname} -> ${status}`);
    }
    assert.equal(sent.length, 0);
});

test('a CORS preflight is answered 204', async () => {
    const res = await worker.fetch(new Request('https://relay.example/feedback', { method: 'OPTIONS' }), env());
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
});

function feedbackLog(fail = false) {
    const puts: Array<{ key: string; value: string }> = [];
    return {
        puts,
        put: async (key: string, value: string) => {
            if (fail) throw new Error('kv down');
            puts.push({ key, value });
        },
    };
}

function waiter() {
    const jobs: Promise<unknown>[] = [];
    return { jobs, ctx: { waitUntil: (p: Promise<unknown>) => void jobs.push(p) } };
}

test('a delivered message writes one counter key: product, category, time, nothing personal', async () => {
    const log = feedbackLog();
    const { jobs, ctx } = waiter();
    const res = await worker.fetch(post({ ...good, replyTo: 'person@example.com' }), env({ FEEDBACK_LOG: log }), ctx);
    await Promise.all(jobs);
    assert.equal(res.status, 200);
    assert.equal(log.puts.length, 1);
    assert.match(log.puts[0].key, /^gmail-tabs\/bug\/\d{4}-\d{2}-\d{2}T[\d:.]+Z\/[0-9a-f]{8}$/);
    assert.doesNotMatch(log.puts[0].key + log.puts[0].value, /person|vanish|1\.8\.0/);
});

test('the counter never changes the reply: failing KV, no binding, failed send, honeypot', async () => {
    const a = waiter();
    const ok = await worker.fetch(post(good), env({ FEEDBACK_LOG: feedbackLog(true) }), a.ctx);
    await Promise.all(a.jobs);
    assert.equal(ok.status, 200);
    assert.equal((await worker.fetch(post(good), env())).status, 200);

    const log = feedbackLog();
    const honey = await worker.fetch(post({ ...good, website: 'http://spam' }), env({ FEEDBACK_LOG: log }));
    assert.equal(honey.status, 200);
    globalThis.fetch = (async () => new Response('{}', { status: 500 })) as any;
    const refused = await worker.fetch(post(good), env({ FEEDBACK_LOG: log }));
    assert.equal(refused.status, 502);
    assert.equal(log.puts.length, 0);
});

test('a message keeps its line breaks, and the subject stays on one line (1.10.0 audit)', () => {
    const raw = 'Steps:\r\n1. Open Gmail\r\n2.   Click a tab\n\n\n\nThen it breaks\u0007';
    const message = cleanMessage(raw, 1000);
    assert.equal(message, 'Steps:\n1. Open Gmail\n2. Click a tab\n\nThen it breaks');
    const { subject, html } = buildEmail({ category: 'bug', message, replyTo: '', diagnostics: {} } as never);
    assert.ok(!/[\r\n]/.test(subject));
    assert.ok(html.includes('1. Open Gmail\n2. Click a tab'));
});

// ---------------------------------------------------------------------------
// 1.11.0: Google Chat first, email as fallback, kept in D1 (deliver.ts)
// ---------------------------------------------------------------------------

const HOOK = 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=k&token=t';

function memoryDb(fail = false) {
    const rows: unknown[][] = [];
    return {
        rows,
        prepare(sql: string) {
            return {
                bind: (...args: unknown[]) => ({
                    run: async () => {
                        if (fail) throw new Error('d1 down');
                        if (sql.startsWith('INSERT')) rows.push(args);
                        return {};
                    },
                }),
            };
        },
    };
}

function waiter2() {
    const jobs: Promise<unknown>[] = [];
    return { jobs, ctx: { waitUntil: (p: Promise<unknown>) => jobs.push(p) } };
}

test('with a webhook, the message goes to Chat, not email, and is kept without an IP', async () => {
    const db = memoryDb();
    const w = waiter2();
    const res = await worker.fetch(
        post({ ...good, replyTo: 'person@example.com' }),
        env({ GCHAT_WEBHOOK_URL: HOOK, FEEDBACK_DB: db }),
        w.ctx
    );
    await Promise.all(w.jobs);
    assert.equal(res.status, 200);
    assert.equal(sent.length, 1);
    assert.match(sent[0].url, /^https:\/\/chat\.googleapis\.com\/.*threadKey=gmail-tabs-feedback/);
    assert.match(sent[0].body.text, /Gmail Tabs feedback\* \(bug\)/);
    assert.match(sent[0].body.text, /person@example\.com/);
    assert.equal(db.rows.length, 1);
    const [, product, kind, , category, message, replyTo, extra, delivered] = db.rows[0];
    assert.deepEqual([product, kind, category, message, replyTo, delivered], [
        'gmail-tabs',
        'feedback',
        'bug',
        good.message,
        'person@example.com',
        'chat',
    ]);
    assert.doesNotMatch(String(extra) + JSON.stringify(db.rows[0]), /203\.0\.113\.7/);
});

test('when Chat fails, the message is emailed and kept as emailed', async () => {
    const db = memoryDb();
    globalThis.fetch = (async (url: string, init: RequestInit) => {
        sent.push({ url, body: JSON.parse(String(init.body)) });
        return new Response('{}', { status: String(url).includes('chat.googleapis.com') ? 500 : 200 });
    }) as any;
    const res = await worker.fetch(post(good), env({ GCHAT_WEBHOOK_URL: HOOK, FEEDBACK_DB: db }));
    assert.equal(res.status, 200);
    assert.equal(sent.length, 2);
    assert.match(sent[1].url, /api\.resend\.com/);
    assert.equal(db.rows[0][8], 'email');
});

test('when Chat and email both fail, a kept message still answers 200', async () => {
    const db = memoryDb();
    globalThis.fetch = (async () => new Response('{}', { status: 500 })) as any;
    const res = await worker.fetch(post(good), env({ GCHAT_WEBHOOK_URL: HOOK, FEEDBACK_DB: db }));
    assert.equal(res.status, 200);
    assert.equal(db.rows[0][8], 'stored');
});

test('when nothing works, the reply is an error and nothing is counted', async () => {
    const log = feedbackLog();
    globalThis.fetch = (async () => new Response('{}', { status: 500 })) as any;
    const res = await worker.fetch(post(good), env({ GCHAT_WEBHOOK_URL: HOOK, FEEDBACK_DB: memoryDb(true), FEEDBACK_LOG: log }));
    assert.equal(res.status, 502);
    assert.equal(log.puts.length, 0);
});

test('a webhook that is not Google Chat is never called', async () => {
    const res = await worker.fetch(post(good), env({ GCHAT_WEBHOOK_URL: 'https://evil.example/hook' }));
    assert.equal(res.status, 200);
    assert.equal(sent.length, 1);
    assert.match(sent[0].url, /api\.resend\.com/);
});

test('a visitor cannot mention everyone in the Chat space', async () => {
    await worker.fetch(post({ ...good, message: 'Hello <users/all> please look' }), env({ GCHAT_WEBHOOK_URL: HOOK }));
    assert.doesNotMatch(sent[0].body.text, /<users\/all>/);
});
