# WS12 — Operational UX: installed services, evidence and owner paths

Hub [#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237). Part of
M3 (extensible catalogue and first new service). This workstream is the
**after**-activation surface for a site: what is installed, what was actually
proven, where to open or manage it, which plan limits apply, and the update /
revoke / uninstall paths. It depends on WS6 (truthful availability and the
verified open/manage action table) and WS10 (the trusted registry).

It adds **no** route, **no** Worker binding, **no** D1 migration, **no** provider
client and **no** second lifecycle. `onboarding/worker.mjs` does not import it.
Everything is injected by the wiring stream, and every function here is
route-less and offline-testable.

## What is reused

| Module | Reused for |
| --- | --- |
| `src/ws2-provisioning/` | the closed service catalogue (resource kind, provider, ownership, uninstall disposition), manifest digests, fence validation and receipt shape |
| `src/ws3-security/` | the reviewed cost policy per service and the published provider limits — never a computed price or a measured usage |
| `onboarding/ws4-orchestration/` | the redacted job checkpoints (`snapshot()`, `readJob()`) and the receipts bound to an approval |
| `onboarding/ws5-lifecycle/` | the one-click idempotency gateway, safe-update gates, export obligation and staged uninstall |
| `onboarding/activation-shell/` | the WS6 verified open/manage action table (`verifiedActions`) and the resource labels |
| `onboarding/ws10-catalog/` | the versioned registry, its alignment proof and the extension adapter a new service reuses |

WS12 reads those contracts. It never dispatches a provider write, never records an
owner decision, never reads a credential and never claims a service is live from a
project id, a branch head or the existence of a provider resource.

## Modules

| Module | Guarantee |
| --- | --- |
| `status.mjs` | Derives one installed service from its redacted checkpoints plus its own approval-bound receipts. `provisioned`, `connected` and `live_verified` are **three separate facts**; a `live` phase that is only an update/uninstall *seed* is `in_flight`, never verified. `mergeInstallEvidence()` keeps cumulative facts across an update; `mergeEvidence()` lets a later attempt win per resource so a deleted resource stops counting as provisioned. `activityFor()` describes the current open attempt without promoting any state. |
| `inventory.mjs` | `createOperationalInventory({ registry, store, controller, now, paths })` builds one record per service this tenant and site actually attempted. Tenant-fenced by the exact fence digest; corrupt or foreign rows are ignored and counted (`ignoredJobs`) instead of listed. Verified launch evidence can create the foundation record for a site the launch flow produced (no WS4 job); a launch record for another site is ignored. Removed services are hidden unless `includeRemoved` is set. `registry.assertAligned()` runs before any list. |
| `catalog.mjs` | Projects the reviewed WS2 uninstall dispositions (`uninstallRiskFor`, `dataAtRisk`) and the reviewed WS3 cost policy (`limitsViewFor`, `providerLimits`), with `usage: null` — the inventory holds no measurement. An unknown service id is reported honestly instead of crashing the list. |
| `paths.mjs` | `servicePaths({ record, controller, paths })` decides the three owner paths and every reason one is unavailable. It names the exact shared call (`beginUpdate`, `beginUninstall`, `revokeAccess`), the gates that call enforces, and whether an uninstall would destroy customer data. |
| `actions.mjs` | `createOperationalActions({ controller })` delegates a *staged* update or uninstall to the injected controller and validates that it stopped at a review: the review digest, the approval request, `nextAction: 'await_approval'`, no execution. It never exposes authorize/apply, so a caller cannot use it to skip the owner decision. Revocation returns only the summarized provider outcome. |
| `screens.mjs` | Server-rendered bodies for the inventory and the per-service detail (the wiring owns the frame, routes and session). Three separate level rows, honest unavailable copy, the verified open/manage links, published limits, resource evidence, attempt history, and the three action cards with their gates. Every value is escaped. `formatInventory()` / `formatServiceRecord()` are the plain-text equivalents. |
| `model.mjs` | The shared record vocabulary (`status`, labels, sort order, default paths) and the record assertion the action layer uses. |

## The three facts

| Fact | Recorded when | Never inferred from |
| --- | --- | --- |
| `provisioned` | a `create`-effect resource step reached `applied`/`reused` | the job existing, a branch, a manifest |
| `connected` | a `mutate`/`read`-effect step reached `applied`/`reused` (a reviewed file commit, a domain attach, a schema apply, a read-only verification) | the resource existing in the provider |
| `live_verified` | the same run finished with a provider read-back and the job is at `live` with `nextAction: 'none'` and an execution | a `live` seed phase of an update/uninstall review |

A service can be provisioned without being connected, connected without being live
verified, or live verified after either. `live_verified` never changes the
platform release status: `releaseAvailability` is reported next to it and comes
from the WS10 registry entry, so a live site can still be `not_available` for new
activations.

## Owner paths and their precedence

The precedence is independent of the UI, so a missing controller, an open review
and a removed service cannot disagree between the card and the detail page:

1. **removed** → nothing to change (`service_removed`).
2. **no verified live base** → an update would overwrite unverified state and an
   uninstall would delete what nothing proved; verify or recover first
   (`update_requires_verified_live`, `uninstall_requires_verified_live`,
   `no_lifecycle_job` for a launch-flow foundation).
3. **an open attempt** → one change at a time; the card offers *Continue* /
   *Finish verification* / *Decide what happens next* instead
   (`service_busy` for an update, `activation_in_progress` for a removal,
   `verify_current_run_first`, `resolve_failed_run_first`, `job_expired`).
4. **not wired** → the controller does not expose the call
   (`update_path_not_wired`, `uninstall_path_not_wired`, `revoke_path_not_wired`).
5. **available**.

| Path | Shared call | Gates named to the owner |
| --- | --- | --- |
| Update | `controller.beginUpdate(input)` → `ws5.manager.reviewJob` | fresh review + explicit decision, verified-live base, undrifted base, execution pin |
| Uninstall | `controller.beginUninstall(input)` → `ws5.manager.reviewJob` | fresh review + explicit decision, verified-live base, data disposition, and data export or explicit deletion acknowledgement when the catalogue marks a data-bearing resource |
| Revoke | `controller.revokeAccess(input)` | the owner chooses to disconnect provider authorization |

Revocation is deliberately **not** an uninstall: it deletes nothing, but it also
removes Launch & Own's ability to verify or manage every service in that account
until the owner reconnects. The action returns only
`{ github, cloudflare, fullyRevoked, deletesResources: false }`; tokens, provider
responses and exception bodies never leave it.

### What a staged action must return

`beginUpdate` and `beginUninstall` are validated, not trusted:

| Refusal | When |
| --- | --- |
| `update_requires_verified_live` / `uninstall_requires_verified_live` | the record is not `live_verified` |
| `service_busy` / `verify_current_run_first` / `resolve_failed_run_first` | another attempt is open for the service |
| `update_path_not_wired` / `uninstall_path_not_wired` / `revoke_path_not_wired` | the injected controller lacks the call |
| `invalid_staged_manifest` / `staged_service_mismatch` / `staged_site_mismatch` | the controller returned another kind, service or site |
| `invalid_staged_checkpoint` | the controller returned no honest checkpoint for this site |
| `invalid_staged_update` / `invalid_staged_uninstall` | the review digest or approval is missing, an execution is already recorded, or `nextAction` is not `await_approval` (a preflight or a decision is never presented as a review) |
| `invalid_revocation_result` | revocation does not report one outcome per provider |
| `no_provider_connection` | the service records no provider connection to disconnect |

## Limits and cost

`limitsViewFor(serviceId)` projects `SERVICE_COST_POLICY` and the matching
`PROVIDER_LIMITS`. `usage` is always `null`: published allowances are shown as
published, never as the owner's current usage, and no price is computed. A
service without a cost policy is reported as `known: false` with the reason.

## Wiring

```js
import { createOperationalInventory, createOperationalActions } from './onboarding/ws12-operational/index.mjs';

const inventory = createOperationalInventory({
  registry,            // WS10 registry (assertAligned() runs on construction)
  store,               // WS4 store: snapshot(), readJob(), receiptsForApproval()
  controller: {        // the shared lifecycle controller, not a second pipeline
    beginUpdate: input => …,     // begin + review, stops before the decision
    beginUninstall: input => …,  // begin + review, stops before the decision
    revokeAccess: input => …     // existing provider OAuth revocation
  },
  now: () => Math.floor(Date.now() / 1000),
  paths: {                     // optional; defaults are route names, not routes
    inventory: '/services/inventory',
    service: serviceId => '/services/inventory/' + encodeURIComponent(serviceId),
    job: jobId => '/services/job?job=' + encodeURIComponent(jobId),
    board: '/services',
    update: '/services/update',
    uninstall: '/services/uninstall',
    revoke: '/services/revoke-access'
  }
});

const listed = inventory.list({ fence, launchEvidence });   // signed-in session's fence
const record = inventory.detail({ serviceId: 'analytics', fence });
const body = inventoryBody({ inventory: listed, paths, csrf });
```

A controller that is not wired at all is honest, not broken: every path reports
its `*_path_not_wired` code and the screens render that instead of a button.

`createOperationalActions({ controller })` is the server-side counterpart the
route calls after it has read the record; the route still owns CSRF, the
session, the tenant fence and the redirect.

## Verification

```sh
node --test "tests/ws12-operational/*.test.mjs"
node tests/ws12-operational/demo-run.mjs
```

`tests/ws12-operational/` uses the WS5 lifecycle harness and the WS10 fixture
adapter (in-memory store, truthful mock providers, no network, no credential):

| Suite | Covers |
| --- | --- |
| `inventory.test.mjs` | separate levels, verified and launch-only foundations, tenant fencing, corrupt rows, applied-but-unverified, cumulative update facts, removal hidden/shown, registry drift |
| `status.test.mjs` | provisioned vs connected vs live verified, pending verification, a `live` seed phase that is not verified, a failed update after a live base, cancelled preflight, foreign receipts |
| `paths.test.mjs` | every unavailable reason, the wired gates, the no-live-base and busy precedence, launch-only foundations, data-bearing uninstall copy, staged review validation, summarized revocation |
| `screens.test.mjs` | the three level rows, unverified copy, posting forms and CSRF, unavailable codes, open/manage links, resources/history/limits, escaping |

`demo-run.mjs` runs the whole surface end to end and exits non-zero on the first
dishonest outcome.

## Truthfulness

- The inventory is offline-only. Live availability is unchanged and the release
  matrix still governs every service: `releaseAvailability` is displayed next to
  the installed facts, never blended into them.
- A verified `live` phase in these suites is an in-memory rehearsal against mock
  providers. It is contract evidence, not owner live evidence and not
  independent customer acceptance.
- The inventory never holds a credential, a provider token, a raw provider
  payload or a measured usage figure. Links come from the WS6 verified table (or
  the owner's own account dashboard when no per-service path is known).
- `npm test` and the hosted binding are the wiring stream's responsibility: this
  directory adds no route, no Wrangler key and no migration.
