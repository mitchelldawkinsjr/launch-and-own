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
| `reviewJob` | WS3-derived consent (`assertConsentBound` re-derives the scope/privacy copies for this manifest, tenant and service) + WS2 approval request + redacted mutation-plan preview | consent digests, plan digest and the review binding: the exact approval id, digest and expiry the owner decides on |
| `authorizeJob` | WS2 `verifyApproval`, WS3 `assertConsentBound` + `assertConsentRecordsReady` + `assertExecutionIssuable` + `buildApprovedExecution`; only the recorded review's envelope is accepted; plan bound to the execution before the approval is consumed atomically with the execution and checkpoint (`startExecution`) | approval/execution ids, authorizing session epoch+hash, per-step state, carried provenance on a reauthorization |
| `runJob` / `resumeJob` | per step, at that step's own clock: WS3 `verifyLiveFence` → `buildWritePermit` → WS3 `assertWritePermit` over fresh evidence and a fresh clock → single-use consumption → WS2 `invokeAdapter`; the in-flight `unknown` receipt is persisted before the permit and before the call; `verifyReceiptChain` (with the full supplied history) between steps | one WS2 receipt per attempt, checkpoint step state derived from the persisted receipts after every attempt |
| `reconcileJob` | adapter `observe` read-back resolving an ambiguous (`unknown`) receipt in place; a delete attempt settles through the immutable identity pre-bound from the validated application receipt; a mutation stays unresolved when read-back cannot attribute the change | resolved receipt, `reconcile_inconclusive` when observation fails |
| `verifyJob` | chain-complete check + adapter `observe` of every plan resource | `pending_deployment → live` only when the read-back matches the exact resource the approved run created: immutable provider id, output digest and the pinned deployment revision |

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
  owes; terminal resources are never re-dispatched. Open permits left by an
  interrupted process are healed from the persisted receipts before any
  dispatch, so recovery is by observation, never a guess.
- **Retryable known failure** re-attempts under a fresh permit as a new attempt
  number; the chain's `duplicate_application` guard keeps one terminal
  application. A non-retryable failure stops for an owner decision.
- **Ambiguous provider response** (timeout, dropped connection, validator-refused
  result) is recorded `unknown` and blocks every further write until
  `reconcileJob` resolves it through `observe` — `applied` when the write
  landed, retryable `failed` (`provider_write_absent`) when it did not, and
  `reconcile_inconclusive` (no manufactured outcome) when the observation
  itself fails. A mutation whose read-back cannot distinguish this attempt's
  change from any other writer's stays `unresolved`.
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

**Permit-ledger policy** (the seam M0 leaves here, decided once): one open
permit per execution operation; a new permit only after the previous attempt's
receipt records a known failed outcome; an unresolved `unknown` blocks
re-issue absolutely. Persistence is awaited through the store interface
(`startExecution` consumes the approval, records the execution and saves the
checkpoint atomically), so a wiring binding to durable storage inherits the
same recovery rules the memory implementation rehearses.

## Verification

```sh
node --test tests/ws4-orchestration/*.test.mjs   # full suite, no network, no credentials
node tests/ws4-orchestration/demo-run.mjs        # runnable end-to-end demonstration
```

The wiring stream binds `createMemoryJobStore`'s methods to D1 rows (one unique
row per approval id, execution id and permit id, inserted before the adapter
call) and supplies the real evidence collector and adapters.
