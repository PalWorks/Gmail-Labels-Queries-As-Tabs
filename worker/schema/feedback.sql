-- SPDX-License-Identifier: AGPL-3.0-only
-- palworks-feedback (Cloudflare D1, free plan). Shared by the Gmail Labels as Tabs form relays:
-- the extension's feedback relay (kind 'feedback') and the website's uninstall survey
-- (kind 'uninstall'). Rows older than 365 days are deleted by the relays themselves on each
-- new submission. No IP address is ever stored.
CREATE TABLE IF NOT EXISTS feedback (
  id         TEXT PRIMARY KEY,
  product    TEXT NOT NULL,
  kind       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  category   TEXT,
  message    TEXT,
  reply_to   TEXT,
  extra      TEXT,
  delivered  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS feedback_created ON feedback (created_at);
CREATE INDEX IF NOT EXISTS feedback_product_kind ON feedback (product, kind, created_at);
