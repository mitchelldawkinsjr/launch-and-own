# WS14 — security and resilience QA

Hub [#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237) · M4
(independent acceptance and release). Depends on M2 (migrated-service adapters)
and M3 (catalogue and first new service).

WS14 is an **independent** adversarial review of the shared provisioning path.
It does not add a feature: it tries to make the platform misbehave — wrong
tenant, stale approval, revoked scopes, duplicate clicks, interrupted execution,
provider partial success, quota exhaustion, unsafe rollback, a stale publication
SHA — and records the exact refusal, phase, write count and recovery for each.

Every probe drives the real production modules (`src/ws2-provisioning`,
`src/ws3-security`, `onboarding/ws4-orchestration`, `onboarding/ws5-lifecycle`,
plus the WS8 evidence and WS12 status readers) over in-process mock providers.
The harness in `tests/ws14-security/` imports **no** implementer scenario
fixture; it builds its own manifests, mocks, live evidence and clock.

It adds **no** route, **no** Worker binding, **no** D1 migration, **no** provider
call and **no** second publishing or provisioning path. `onboarding/worker.mjs`
does not import it, and the static scan proves that by walking the Worker's
*whole* import graph — transitively through every supplied source directory
(`src/`, `onboarding/`, `pipeline/`, `imported/`, `assistant/`, `site/`,
`integration/`), resolving every relative import and failing on one it cannot
resolve, so a provisioning module hidden behind an intermediate file is caught
rather than recorded as "unresolved". The graph has exactly one reviewed
exception set, an exact allowlist named in the check detail and in this README:
the five `onboarding/ws7-forms/` modules the existing option-execution store
already binds — `review.mjs` and, walked *through* it, `site-connection.mjs`,
`standard-form.mjs`, `mutations.mjs` and `errors.mjs`. They perform no provider
call, and any other reachable M1-M3 module fails the scan.

## What is reviewed

| Category | Probes | What is proven |
| --- | --- | --- |
| `wrong_tenant` | `tenant.foreign-fence-review`, `tenant.other-account-evidence`, `tenant.other-owner-evidence`, `tenant.foreign-approval-envelope` | A foreign fence, account, owner or envelope is refused (`checkpoint_binding_mismatch`, `tenant_account_mismatch`, `tenant_owner_mismatch`) with zero provider writes. |
| `stale_approval` | `approval.expired`, `approval.superseded-review`, `approval.consumed-by-second-job`, `approval.replayed-after-execution` | Expired, superseded, consumed and replayed decisions are refused (`approval_expired`, `review_binding_mismatch`, `approval_consumed`, `phase_mismatch`) and never re-execute. |
| `revoked_scopes` | `scope.grant-scope-missing`, `scope.grant-expired`, `scope.provider-disconnected`, `scope.session-rekeyed` | A lost scope, expired grant, disconnected provider or re-keyed session stops dispatch (`grant_scope_missing`, `grant_expired`, `grant_not_connected`, `authorization_binding_mismatch`) before any write. |
| `duplicate_clicks` | `clicks.same-idempotency-key`, `clicks.concurrent-different-keys`, `clicks.duplicate-authorize`, `clicks.duplicate-apply`, `clicks.add-after-live` | One Add click = one job; a concurrent second key is `activation_active`; duplicate authorize/apply are answered from the checkpoint (`authorize_duplicate`, `apply_duplicate`); a live service refuses a second Add (`activation_live`). |
| `interrupted_execution` | `interruption.dropped-response`, `interruption.committed-lost-response`, `interruption.process-restart` | A dropped response blocks further writes (`reconciling`) until reconciliation resolves the attempt; a committed write with a lost response is reconciled without a duplicate apply; a fresh engine over the durable store resumes and verifies. |
| `provider_partial_success` | `partial.non-retryable-failure`, `partial.retryable-then-complete` | A mid-run failure stops at `failed` with the provider code and `owner_decision`; a retryable failure resumes and completes verification. No partial run claims live. |
| `quota_exhaustion` | `quota.plan-limit-blocked`, `quota.provider-failure-honest` | An over-limit plan blocks authorization (`cost_review_not_ready`, `over_limit`) with zero writes; a provider quota failure is an honest failed run for the owner. |
| `rollback_safety` | `rollback.deletes-only-created`, `rollback.retains-customer-modified`, `rollback.retains-pre-existing`, `rollback.refuses-replaced-target`, `rollback.uninstall-data-gate`, `rollback.ambiguous-run-not-planned` | Rollback deletes only the failed run's own unmodified resources, retains customer-modified ones (`modified_after_run`), refuses a replaced target (`delete_target_changed`), gates destructive uninstall data (`export_or_acknowledgement_required`) and annotates the failed job `rolled_back` without rewriting it as a success; a resource that pre-existed the run is retained (`pre_existing`). |
| `publication_sha` | `publication.verified-match`, `publication.github-revision-changed`, `publication.pages-revision-stale`, `publication.existing-toolkit-evidence`, `publication.operational-status-truth` | Verification requires the approved GitHub commit and the Pages deployed SHA; a stale revision fails (`verification_mismatch`). WS8 evidence refuses a stale published head, a stale deployed commit and foreign-tenant evidence. WS12 reports `pending_deployment` as pending verification, never live. |
| `runtime_independence` | `independence.static-scan`, `independence.no-network-trap`, `independence.manifest-cannot-name-provider-call`, `independence.provider-allowlist`, `independence.no-uploaded-manifest`, `independence.customer-runtimes-no-central-dependency`, `independence.customer-forms-worker-customer-only`, `independence.customer-chatbot-worker-customer-only` | The shared path makes no network call (a throwing `fetch` trap survives a full verified journey), reads no credential environment variable, binds no route, allows only `github`/`cloudflare` adapters, refuses a manifest that names a URL or secret, and refuses an uploaded service manifest. The shipped customer runtimes (deployable form Worker, chatbot Worker, private assistant) are inspected over the **transitive import closure** of each entry point with a specifier parser that reads multi-line imports and re-exports: no central host in code (comments are stripped first — a mention is not a call), no central binding, and no onboarding or M1-M3 module beyond the named shared bundled libraries (`ui`, `edit-review`, `visual-editor`, `website-zip`, the design tokens — bundled code shipped into the customer's own deployment, not a hosted dependency). The form and chatbot Workers are then exercised with customer bindings only (real customer D1 / SQLite schemas) behind a global fetch trap that refuses every central host and records zero such calls. |
| `independent_review` | `review.harness-independence`, `review.rejects-uncovered-category`, `review.rejects-evidence-free-pass`, `review.rejects-leaking-evidence`, `review.refuses-incomplete-record` | The harness uses production entry points and no implementer fixture; the review refuses an uncovered category, an evidence-free pass, leaking evidence and an incomplete record. |

## Modules

| Module | Guarantee |
| --- | --- |
| `criteria.mjs` | The eleven categories, their requirement, minimum passing probes and the closed evidence vocabulary. |
| `independence.mjs` | Six static checks over supplied source: no network I/O, no credential env reads, no route binding, no M1-M3 module reachable from the onboarding Worker's import graph (the walk is transitive over every supplied directory, resolves every relative import, fails on one it cannot resolve, and names the five reviewed `ws7-forms` modules the option-execution store binds — walking *through* them, so a sixth is caught), harness uses production entry points with every relative specifier resolved against its importing file and no implementer fixture (including the WS11 author's chatbot demo harness), no second publishing stack. A check with no source fails closed. |
| `review.mjs` | Validates every probe result (exact keys, closed evidence shapes, no credential/contact/URL/opaque-id shapes), requires category coverage, refuses duplicate ids, and derives `passed` / `failed` / `blocked` with findings from the independence *checks* themselves (a scan whose `problems` array is empty but whose checks fail cannot certify). |
| `report.mjs` | One redacted Markdown/JSON report and the exit-code mapping. |
| `cli.mjs` | `--list`, `--scan [--json]`, `--report <review.json>`. |
| `index.mjs` | Wiring entry point. |

## Evidence

```sh
node --test tests/ws14-security/*.test.mjs     # 85 tests, no network, no credentials
node tests/ws14-security/run.mjs               # full review report
node tests/ws14-security/run.mjs --json        # release artifact
node tests/ws14-security/run.mjs --category rollback_safety
node onboarding/ws14-security/cli.mjs --list
node onboarding/ws14-security/cli.mjs --scan
```

`run.mjs` exits `0` only for a `passed` verdict (`1` failed, `2` blocked). Today
all 48 probes pass and all 11 categories are covered.

The wiring stream adds the suite to product CI. `npm test` currently runs the
M1-M3 suites listed in `AGENTS.md` and does not yet include
`tests/ws14-security/*.test.mjs`; `tests/m3-wiring-check.mjs` therefore reports
"every Node test directory under tests/ is wired into npm test" until that glob
is added. This directory may not edit `package.json` — the link belongs to the
wiring stream. Every other `npm test` suite passes.

## Findings and residual risk

- **No security defect was found in the tested paths.** Every wrong-tenant,
  stale-approval, revoked-scope, duplicate, interruption, partial-success,
  quota and rollback probe produced the documented refusal or honest recovery
  code, with the expected write count.
- **The onboarding Worker already reaches one reviewed set of M1-M3 modules.**
  `onboarding/worker.mjs` → `post-launch-options.mjs` →
  `option-execution-store.mjs` → `onboarding/ws7-forms/review.mjs`, and
  walked *through* it: `site-connection.mjs` → `standard-form.mjs`, plus
  `mutations.mjs` and `errors.mjs`. They are the pure forms review modules
  (no provider call), they predate WS14, and they are recorded as the scan's
  exact allowlist rather than hidden; the walk continues through them, so any
  other ws7-forms module (or any other M1-M3 module) reachable from the Worker
  fails the scan. The walk resolves every relative import across
  `src/`, `onboarding/`, `pipeline/`, `imported/`, `assistant/`, `site/` and
  `integration/` (131 modules today) and fails on an import it cannot resolve
  — the 2.3MB `site-editor-assets-source.mjs` had been silently dropped by the
  old file-size cap and is now supplied.
- **Customer-runtime independence is proven offline over the full closure.**
  Each shipped runtime entry point (deployable form Worker, chatbot Worker,
  private assistant) is inspected over its transitive import closure — 39
  modules today, including the assistant's `edit-flow.mjs` and its imports.
  The private assistant does import shared onboarding *libraries*
  (`ui.mjs`, `edit-review.mjs`, `visual-editor.mjs`, `website-zip.mjs`, the
  design tokens): they are bundled code shipped into the customer's own
  deployment, not a dependency on anything Launch & Own hosts, and they are
  named as an exact allowlist — any other onboarding or M1-M3 module fails the
  inspection. The one central-host mention in that code is a comment in
  `onboarding/ui.mjs`; comments are stripped before the host scan because a
  comment cannot make a call, and a negative control proves a host in a
  comment is not flagged while one in a string is. The form and chatbot
  Workers then run against customer D1 (SQLite with the shipped schemas)
  behind a global fetch trap that refuses every Launch & Own host; the
  chatbot's database and bindings are built in `tests/ws14-security` over the
  shipped `schema.sql`, not in the WS11 author's demo harness (which is on the
  scan's implementer list). No live deployment is claimed.
- **The lifecycle version pin is in-process.** A restarted *lifecycle manager*
  over the same durable store refuses `resumeJob` with `pin_missing`; it fails
  closed and needs a re-authorization. The engine-level restart probe
  (`interruption.process-restart`) proves the durable store and receipts resume
  correctly. The hosted wiring must persist the pin ledger (or reauthorize) if
  it expects a resume after a process restart. This is recorded as a residual
  risk for WS15's operator guide, not hidden as a pass.
- **Rollback of a failed run that already created its database deletes it via
  the plan's implied `deleteData` acknowledgement, not a fresh export.** The
  deletion is bounded to resources the approved run itself created and left
  unmodified, and a customer-modified database is retained. The owner-facing
  rollback review must render `prepareRollback().dataKeys`; WS15 owns that
  consent copy.
- **An ambiguous run is never planned for rollback.** The reachable refusal is
  `rollback_not_applicable` from the `reconciling` phase; the classifier-level
  `reconcile_required_before_rollback` guard remains defence in depth.
- **The WS13 preview blocker is out of scope.** This workstream does not change
  the `cloudflare.pages.preview_policy.verify` operation-id problem.

## Truthfulness

- All providers are in-process mocks. No live provider, customer account or
  credential is used, and no availability flag changed.
- A green review is contract and resilience evidence, **not** independent
  customer acceptance and **not** general availability. WS15 runs the consented
  pilots; the release matrix still governs every service.
- The review records codes, phases, counts and check booleans only. It refuses
  an email, URL, credential shape, commit SHA or opaque identifier, so a stored
  report cannot leak what it reviewed.

## Exit checklist for this workstream

- [x] Wrong tenant/account, foreign fence and foreign envelope refused before writes.
- [x] Expired, superseded, consumed and replayed approvals refused.
- [x] Revoked scope, expired grant, disconnected provider and re-keyed session refused.
- [x] Duplicate and concurrent clicks produce one job, one execution and one apply.
- [x] Interrupted execution reconciles, resumes and verifies without a duplicate write.
- [x] Provider partial success stops honestly and never claims live.
- [x] Quota exhaustion blocks before writes and reports an honest provider failure.
- [x] Rollback safety: only the run's own unmodified resources, data gate, replaced target refused.
- [x] Publication SHA: GitHub commit and Pages deployment must match the approved revision.
- [x] Runtime independence: no network, no credential env reads, no route, allowlisted providers only.
- [x] Shipped customer runtimes (form Worker, chatbot Worker, assistant) run on customer bindings with no Launch & Own origin, central binding or onboarding import.
- [x] Independent harness and review with negative controls for every certification rule.
- [ ] Independent customer acceptance and consented live pilots (WS15).
