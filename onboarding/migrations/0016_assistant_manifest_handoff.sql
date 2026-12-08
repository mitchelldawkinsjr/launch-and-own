-- Central onboarding records ONLY the non-secret customer handoff status.
-- The GitHub App key and manifest state live in the customer's Worker/D1.
ALTER TABLE onboarding_assistant_bootstrap ADD COLUMN manifest_handoff TEXT NOT NULL DEFAULT 'none'
  CHECK(manifest_handoff IN ('none','deploying','deployed','needs_reconciliation'));
