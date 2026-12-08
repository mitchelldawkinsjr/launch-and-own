# WS4 — Orchestration (shared provisioning job engine)

Hub [#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237) · builds on
[WS2 provisioning](../../docs/contracts/WS2-PROVISIONING.md) and
[WS3 security/cost](../../docs/contracts/WS3-SECURITY.md) (M0 contracts).

One orchestration path for every catalogue service. The six common phases —
preflight, review, authorization, provisioning/integration dispatch and
verification — are implemented once here and reused, instead of each optional
service forking its own preflight/retry/receipt code the way the legacy
per-option stores do. Nothing here calls a provider, holds a credential, owns a
route or adds a second publishing path: adapters, the server-side evidence
collector, the clock and the store are injected.

## Phases

| Phase | Reused contract logic | Persists |
| --- | --- | --- |
| `preflightJob` | WS2 `buildPreflightReport` over a fenced capability snapshot | redacted checkpoint (`draft → preflight_ready`; update/uninstall jobs seed at `live`) |
| `reviewJob` | WS3 derives the scope, cost and privacy copy for the manifest and account + WS2 approval request + redacted mutation-plan preview | consent digests, plan digest and the review binding: the exact approval id, digest and expiry the owner decides on |
| `authorizeJob` | WS2 `verifyApproval`, WS3 `assertConsentBound` + `assertConsentRecordsReady` + `assertExecutionIssuable` + `buildApprovedExecution`; the stored review must still match the envelope when the execution starts; plan bound to the execution before the approval is consumed atomically with the execution and checkpoint (`startExecution`) | approval/execution ids, authorizing session epoch+hash, per-step state, carried provenance on a reauthorization |
| `runJob` / `resumeJob` | per step, at that step's own clock: WS3 `verifyLiveFence` → `buildWritePermit` → atomically consume the permit and save the in-flight receipt → collect evidence again → validate the permit and expiry immediately before calling the adapter; `verifyReceiptChain` (with the full supplied history) between steps | one WS2 receipt per attempt, checkpoint step state derived from the persisted receipts after every attempt |
| `reconcileJob` | read-back and attempt-specific provider evidence resolve an ambiguous (`unknown`) receipt in place; a delete attempt settles through the immutable identity pre-bound from the validated application receipt; a mutation stays unresolved when read-back cannot attribute the change | resolved receipt, `reconcile_inconclusive` when observation fails |
| `verifyJob` | chain-complete check + adapter `observe` of every plan resource | `pending_deployment → live` only when the read-back matches the immutable provider resource and the approved effect, including matching GitHub and Pages commit SHAs |

Job phases are WS2 lifecycle states and move only through WS2-checked
transitions; there is no second state machine to reinterpret.

## Exact, owner-bound mutation plans

`buildMutationPlan` derives the complete ordered write set from the WS2
catalogue (dependency order, deterministic identity). `bindMutationPlan` then
proves every step is inside the WS3 approved execution with the same identity,
and that the execution approves nothing outside the plan. `planDigest` is
recorded at review time and re-checked at authorization and on every run, so
what the owner approved is exactly what runs. Step roles come from the closed
WS2 operation effects: `create`/`delete` → provisioning, `mutate` →
integration, `read` → verification.

## Redacted persistence

The checkpoint is redacted by construction — ids, digests, stable codes and
per-step operational state only; never the manifest, approval envelope,
capability snapshot, live evidence or resource params. `assertCheckpointRedacted`
enforces exact keys plus the WS2 credential/URL scan, and the store runs it on
every save. Receipts are WS2-validated envelopes (provider id/name only).

## Retry, resume, reconciliation, replay

- **Resume** re-derives the receipt chain and dispatches only what it still
  owes. A provider attempt and its consumed permit are stored together
  before calling the adapter. A restart can recover the attempt by observation.
- **Retryable known failure** re-attempts under a fresh permit as a new attempt
  number; the chain's `duplicate_application` guard keeps one terminal
  application. A non-retryable failure stops for an owner decision.
- **Ambiguous provider response** (timeout, dropped connection, validator-refused
  result) is recorded `unknown` and blocks every further write until
  `reconcileJob` can establish its outcome. Recovery waits for any active call.
  Provider evidence must show that the attempt has settled before absence or
  unchanged state can allow a retry. A create also needs evidence that the
  same attempt produced the observed immutable resource and approved output.
- **Reauthorization** carries verified attempts and ownership provenance
  forward from the superseded execution of the same reviewed job: the dead
  approval joins the carried history, the replacement review records a fresh
  binding, and the new authorization resumes only the remaining writes. An
  update or uninstall that builds on earlier phases validates the full
  contiguous WS2 receipt history, so resources carried forward from the
  original provision stay verified.
- **Replay** is refused at every layer: a second execution for one approval
  (`approval_consumed`), an envelope the recorded review never built
  (`review_binding_mismatch`), a second open permit for one operation
  (`permit_already_issued`), a reused permit (`write_permit_consumed`).

## Store and provider bindings

- Use `createMemoryJobStore()` for isolated rehearsals. The Node server can
  import `openSqliteJobStore(path)` from `sqlite-store.mjs` for durable local
  storage. Use a private directory and the same canonical path on reopen.
  A process lock prevents a second engine from opening the store while the
  first can still dispatch. Call `close()` after the active attempts finish.
  A hosted binding must provide the same atomic review and attempt writes,
  and coordinate active attempts across its workers.
- `collectConsentInputs({ manifest })` comes from the trusted server and
  returns the current Cloudflare plan and usage for the fenced account, plus
  the approved budget acknowledgement when applicable. WS3 derives readiness
  again when the owner authorizes.
- A write adapter receives its attempt ID as invocation metadata. A removal
  adapter must use the supplied immutable target ID for removal and read-back.
  `readAttemptEvidence({ manifest, context, receipt })` returns provider
  evidence with `settled`, `attemptId`, `approvalDigest`, and
  `idempotencyKey`. For a committed create, it also identifies
  `providerResourceId` and `outputDigest`. For a removal, it identifies the
  immutable deletion target. Leave the attempt unresolved when the provider
  cannot establish its outcome.
- A GitHub file adapter reports the commit SHA and hashes the observed file
  entries in approved order with `digestOf({ files })`. For ZIP launch the
  files identify the same repository as its application receipt. A Pages
  adapter reports the deployed GitHub SHA and hashes the observed linked
  repository ID and approved settings with `digestOf({ repositoryId, params })`.
  Other create adapters hash the approved fields read back from the provider
  with `digestOf(params)` for reconciliation.

## Verification

```sh
node --test tests/ws4-orchestration/*.test.mjs   # full suite, no network, no credentials
node tests/ws4-orchestration/demo-run.mjs        # runnable end-to-end demonstration
```
