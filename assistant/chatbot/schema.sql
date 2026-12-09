-- Customer-owned chatbot D1 (WS11). Lives in the customer's own Cloudflare account.
-- The Worker writes only what this schema allows: a daily usage counter, a monthly
-- usage counter, fixed-window rate buckets keyed by a hash (never a raw IP), and
-- short-lived transcripts (none at all when RETENTION_DAYS is 0).

CREATE TABLE IF NOT EXISTS chatbot_usage (
  day TEXT PRIMARY KEY CHECK (length(day) = 10),
  questions INTEGER NOT NULL DEFAULT 0 CHECK (questions >= 0),
  neurons INTEGER NOT NULL DEFAULT 0 CHECK (neurons >= 0)
);

CREATE TABLE IF NOT EXISTS chatbot_usage_month (
  month TEXT PRIMARY KEY CHECK (length(month) = 7),
  questions INTEGER NOT NULL DEFAULT 0 CHECK (questions >= 0)
);

CREATE TABLE IF NOT EXISTS chatbot_rate (
  bucket INTEGER NOT NULL,
  key_hash TEXT NOT NULL CHECK (length(key_hash) BETWEEN 1 AND 64),
  count INTEGER NOT NULL CHECK (count >= 0),
  PRIMARY KEY (bucket, key_hash)
);

CREATE TABLE IF NOT EXISTS chatbot_transcripts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  grounded INTEGER NOT NULL CHECK (grounded IN (0, 1)),
  question TEXT NOT NULL CHECK (length(question) BETWEEN 1 AND 500),
  answer TEXT NOT NULL CHECK (length(answer) BETWEEN 1 AND 1200),
  citations TEXT NOT NULL DEFAULT '[]',
  model TEXT
);

CREATE INDEX IF NOT EXISTS chatbot_transcripts_created_at
  ON chatbot_transcripts (created_at);
