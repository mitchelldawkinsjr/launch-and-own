# WS5 — Lifecycle and failure recovery

Hub [#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237) · builds on
the [WS4 orchestration engine](../ws4-orchestration/README.md) and the M0 contracts
([WS2 provisioning](../../docs/contracts/WS2-PROVISIONING.md),
[WS3 security/cost](../../docs/contracts/WS3-SECURITY.md)).

The lifecycle guarantees every catalogue service shares, wrapped around the WS4
engine so a caller cannot reach a provider write without them:

| Module | Guarantee |
| --- | --- |
| `activation.mjs` | **Idempotency under concurrent/repeated clicks.** One Add click = one job: a repeated key returns the same job, a concurrent second click with a different key is refused with the existing job's id and phase (`activation_active`), a failed run blocks new Adds until the owner resolves it, a `live` service points at update/uninstall. Every engine call is serialized per job; a click for a phase already passed is answered `duplicate` from the honest checkpoint without touching the engine. |
| `rollback.mjs` | **Rollback deletes only what the approved run created.** Every resource is classified from the run's own receipts plus a live read-back: created-and-unmodified → delete (citing the receipt and immutable provider identity that prove it); customer-modified, identity-drifted, pre-existing (`reused`) or catalogue-reserved → retained with a reason; already removed → absent. An ambiguous outcome anywhere refuses planning (`reconcile_required_before_rollback`). The deletions become a WS2 uninstall-kind manifest reviewed and authorized through the same single-use approval discipline as the engine; dispatch reuses the WS3 permit/fence/receipt chain with the removal target pre-bound from the run's own applied receipt, so a resource replaced between approval and dispatch is refused (`delete_target_changed`), never deleted. The failed job is annotated (`rolled_back`), never rewritten to claim success. |
| `export.mjs` | **Explicit uninstall / data export.** The review names the data-holding resources an uninstall would destroy. Before any destructive dispatch, the disposal gate demands a fresh, tenant-fenced export record covering exactly those resources — digests and counts, never content — or the manifest's explicit `deleteData` acknowledgement (`export_or_acknowledgement_required`). Records expire; the gate re-arms. |
| `versions.mjs` | **Version pinning and safe update approvals.** The execution pin binds the manifest, schema, catalogue, engine, adapter set and both artifact digests at authorization and is re-derived before any further dispatch (`version_drift` stops the run before a provider call). An update only builds on a base the engine verified `live` (`base_not_verified`), and every touched resource must still match its terminal receipt at review AND authorization (`base_drifted`: customer commits, deletions and replacements are refused, never overwritten). |
| `lifecycle.mjs` | One surface composing all of the above for the browser activation shell (WS6) and the wiring stream. Nothing here owns a route, a credential or a provider call: the engine, registry, store, evidence collector, export function and clock are injected exactly as WS4 injects them. |

## Failure shapes that recover honestly

- **Repeated clicks** — duplicates answered from the checkpoint; replays of a
  consumed approval refused at every layer (WS4's ledger plus the gateway).
- **Retryable delete failure** — the rollback job stops at `failed` with
  `nextAction: resume`; the same execution retries as a new attempt number.
- **Ambiguous provider response** — the rollback is not even planned until
  reconciliation resolves it; a rollback's own ambiguous delete settles
  through `reconcileRollback` like the engine's.
- **Wiring drift mid-flight** — `version_drift` before dispatch; the same
  execution resumes once the wiring matches the pin again.

## Verification

```sh
node --test tests/ws5-lifecycle/*.test.mjs   # full suite, no network, no credentials
node tests/ws5-lifecycle/demo-run.mjs        # runnable end-to-end demonstration
```
