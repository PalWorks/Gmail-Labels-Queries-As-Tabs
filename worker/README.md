# Feedback worker

Last updated: 2026-12-04T17:39:15+00:00 (v1.11.0)

Relays the extension's in-product feedback form to the maintainer's Google Chat space, with
email through Resend as the fallback, and keeps each message in D1 for 365 days (from 1.11.0,
ADR-040; deployed 2026-12-05T10:29:10+00:00, once 1.11.0 was live, with one test message whose D1 row and
counter key were then deleted).

The extension cannot call Resend directly: a published CRX is a zip anyone can unpack, so
an API key inside it is a public key. This Worker holds the key instead, and is the only
server of ours the *running* extension contacts (see ADR-012 in
[DECISIONS.md](../DECISIONS.md)). The others are `mail.google.com` and, only if a user
turns on website icons for sender icons, Google's favicon service (see
[SECURITY.md](../SECURITY.md)).

One other host appears in the extension, and it is worth not confusing with this one: the
uninstall URL (ADR-014). Since 1.9.0 it is a one-question page on the marketing site,
`palworks.github.io/Gmail-Labels-As-Tabs/uninstalled/` (ADR-031). Chrome opens it after the
extension has already been removed, so no code of the extension runs and nothing is sent; it
is a navigation, not a request. An answer given there goes to the website's own relay, not
to this Worker.

Nor is it the website's contact form. That form, at `/contact/` on the marketing site
(which the extension's Help button opens), posts to a different Worker,
`gmail-tabs-contact.palworks.ai`, kept in the website repository's own `worker/` with its
own Resend key and KV. Nothing here deploys or configures it.

## What it does

`POST /feedback` with JSON:

```json
{
  "category": "bug|feature|question|other",
  "message": "…",
  "replyTo": "optional@example.com",
  "diagnostics": { "version": "1.3.0", "browser": "Chrome/153", "tabs": 6 }
}
```

It validates, rate limits per network, and delivers. From 1.11.0 (ADR-040, [src/deliver.ts](src/deliver.ts)):
Google Chat first (secret `GCHAT_WEBHOOK_URL`, thread `gmail-tabs-feedback`; only a
`https://chat.googleapis.com/v1/spaces/...` URL is ever called, and every `<` is replaced so a
message cannot mention anyone), one email through Resend only if Chat does not answer, and one
row in D1 (`palworks-feedback`, binding `FEEDBACK_DB`, schema [schema/feedback.sql](schema/feedback.sql))
whatever happened, with how it was delivered and no IP address; rows older than 365 days are
deleted on each new message. The sender sees success when any one of the three worked. Deploy
this only once 1.11.0 is live, because 1.10.0's Settings page says the relay keeps no message. The
message keeps its line breaks (normalised, at most one blank line in a row) so steps in a bug
report arrive as written; the subject stays on one line (deployed 2026-12-03).
`GET /health` returns `{ ok: true }`.

Protections: JSON only, a 16KB body cap checked twice (first against the declared
`Content-Length`, before any of the body is read, then against the body's real size in
bytes), `411` for a body that declares no length, a 4000-character message cap, plausible-email check,
honeypot field (`website`) answered with a silent 200, and a generic error on provider
failure so no account detail leaks to the caller. Errors are always `{ "error": "..." }`,
which the extension shows as is.

Rate limits, cheapest first:

1. Cloudflare's `BURST` binding: about 3 a minute per network, per data centre. If the
   binding is missing or fails, the KV counters below still hold.
2. 5 messages per network per hour, a KV counter (`429`).
3. 300 messages a day for everyone together, a KV counter (`503`), and from 1.11.0 also a
   count of the day's rows in D1, which stays right under a flood from many locations at once
   where KV, eventually consistent, may not.

What it writes: those counters, the delivery tally below, and one D1 row per message (product,
kind, time, category, message, reply address, diagnostics, how it was delivered; never an IP),
deleted after 365 days. A network's counter is named by an HMAC-SHA256 of its
IP under the `IP_HASH_SECRET` secret, never the IP itself, and every key expires within
26 hours. The email carries the message, the category, the optional reply address and the
diagnostics the user left ticked; no IP and no country.

Chat is given 4 seconds and the Resend call 5, one after the other, inside the extension's own
12-second timeout, so a hung provider reads as "took too long" (`504`) rather than a dead form,
and never as a failure for a message that then arrived.

## Setup

```bash
npm install
wrangler kv namespace create FEEDBACK_RATE_LIMIT   # its id goes in wrangler.toml
wrangler d1 create palworks-feedback               # once; binding FEEDBACK_DB in wrangler.toml
wrangler d1 execute palworks-feedback --remote --file schema/feedback.sql
wrangler secret put RESEND_API_KEY                 # sending-only key from the Resend dashboard
openssl rand -base64 48 | wrangler secret put IP_HASH_SECRET
wrangler secret put GCHAT_WEBHOOK_URL              # optional, piped; without it email is the channel
npm test && npm run typecheck                      # logic tests, plain Node; Resend is mocked
npm run deploy
```

`FEEDBACK_FROM` and `FEEDBACK_TO` live in `wrangler.toml` as plain vars; the API key and
`IP_HASH_SECRET` are secrets. The sending domain must be verified in Resend.

`IP_HASH_SECRET` must be set before this version is deployed: the Worker fails closed
without it, answering every `POST /feedback` with a `500` rather than falling back to the
raw IP. Rotating it only resets the per-network counters.

## Feedback counter (2026-11-29)

After a message is delivered, the Worker writes one key to the shared `palworks-feedback-log` KV
namespace (binding `FEEDBACK_LOG`): `gmail-tabs/<category>/<time>/<random>`. Never the message,
the reply address or the diagnostics. The PalWorks ops dashboard reads these keys with a
read-only token. Best-effort and after the reply, so it cannot change what the user sees; keys
expire after 400 days.

## Deployed instance

`https://gmail-tabs-feedback.sunmooncal.workers.dev`, Cloudflare account
`96ec2a31…` (the PalWorks account), served on workers.dev with preview URLs off.
KV namespace `FEEDBACK_RATE_LIMIT` = `447448e1…`. The Resend key is a sending-only key
scoped to the `palworks.ai` domain, stored as the `RESEND_API_KEY` secret and never in
this repo. Rate-limit binding `BURST`, namespace `2002` (the website's contact worker uses
`2001` on the same account).

## Pointing the extension at it

`FEEDBACK_ENDPOINT` in [../src/modules/feedback.ts](../src/modules/feedback.ts) holds the
deployed URL. Change it there and rebuild the extension if the Worker moves.
