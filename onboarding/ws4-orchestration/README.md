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
| `reviewJob` | WS2 approval request + WS3 scope/cost/privacy consent copy + redacted mutation-plan preview | consent digests + plan digest |
| `authorizeJob` | WS2 `verifyApproval`, WS3 `assertExecutionIssuable` + `buildApprovedExecution`; plan bound to the execution before the approval is consumed | approval/execution ids, authorizing session epoch+hash, per-step state |
| `runJob` / `resumeJob` | WS3 `verifyLiveFence` → `buildWritePermit` → WS2 `invokeAdapter` per step, in catalogue dependency order; `verifyReceiptChain` between steps | one WS2 receipt per attempt, checkpoint step state |
| `reconcileJob` | adapter `observe` read-back resolving an ambiguous (`unknown`) receipt in place | resolved receipt, `reconcile_inconclusive` when observation fails |
| `verifyJob` | chain-complete check + adapter `observe` of every plan resource | `pending_deployment → live` only on a truthful read-back |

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
  owes; terminal resources are never re-dispatched.
- **Retryable known failure** re-attempts under a fresh permit as a new attempt
  number; the chain's `duplicate_application` guard keeps one terminal
  application. A non-retryable failure stops for an owner decision.
- **Ambiguous provider response** (timeout, dropped connection, validator-refused
  result) is recorded `unknown` and blocks every further write until
  `reconcileJob` resolves it through `observe` — `applied` when the write
  landed, retryable `failed` (`provider_write_absent`) when it did not, and
  `reconcile_inconclusive` (no manufactured outcome) when the observation
  itself fails.
- **Replay** is refused at every layer: a second execution for one approval
  (`approval_consumed`), a second open permit for one operation
  (`permit_already_issued`), a reused permit (`write_permit_consumed`).

**Permit-ledger policy** (the seam M0 leaves here, decided once): one open
permit per execution operation; a new permit only after the previous attempt's
receipt records a known failed outcome; an unresolved `unknown` blocks
re-issue absolutely.

## Verification

```sh
node --test tests/ws4-orchestration/*.test.mjs   # full suite, no network, no credentials
node tests/ws4-orchestration/demo-run.mjs        # runnable end-to-end demonstration
```

The wiring stream binds `createMemoryJobStore`'s methods to D1 rows (one unique
row per approval id, execution id and permit id, inserted before the adapter
call) and supplies the real evidence collector and adapters.
