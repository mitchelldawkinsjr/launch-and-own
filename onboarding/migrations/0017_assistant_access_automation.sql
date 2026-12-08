-- Gated automatic Access setup. Never store OAuth tokens, JWTs, or owner email in this ledger.
ALTER TABLE onboarding_sessions ADD COLUMN cloudflare_assistant_access_until INTEGER NOT NULL DEFAULT 0;

CREATE TABLE onboarding_assistant_access_automation (
  job_id TEXT PRIMARY KEY REFERENCES onboarding_assistant_bootstrap(job_id) ON DELETE CASCADE,
  github_user_id INTEGER NOT NULL,
  cloudflare_account_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  digest TEXT NOT NULL CHECK(length(digest)=64),
  status TEXT NOT NULL CHECK(status IN ('creating','created_unverified','policy_verified','identity_preparing','identity_pending','identity_finalizing','complete','needs_reconciliation')),
  app_id TEXT,
  team_domain TEXT,
  aud TEXT,
  challenge TEXT,
  expires_at INTEGER,
  updated_at INTEGER NOT NULL
);
