-- Customer-owned assistant database only. Owner sessions for GitHub sign-in (ADR-006). Only a hash of each session id is kept.
CREATE TABLE IF NOT EXISTS assistant_owner_sessions (
  id_hash TEXT PRIMARY KEY CHECK (length(id_hash) = 64),
  expires_at INTEGER NOT NULL
);
