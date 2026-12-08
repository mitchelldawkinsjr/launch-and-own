-- Customer-owned assistant database only. M3 manifest setup, opt-in after ADR review.
CREATE TABLE IF NOT EXISTS assistant_manifest_setup (
  id INTEGER PRIMARY KEY CHECK(id=1),
  state_hash TEXT NOT NULL,
  target_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','claimed','created','installed')),
  sealed_json TEXT,
  installation_id INTEGER
);
