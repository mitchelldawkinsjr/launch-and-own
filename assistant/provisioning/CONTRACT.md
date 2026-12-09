# Assistant provisioning contract (WS9)

The assistant does not describe its own provisioning path. It consumes the
shared contracts published by M0 and proven by the other workstreams:

| Concern | Shared source | What the assistant adds |
| --- | --- | --- |
| Resource set, providers, operations, dependencies | `src/ws2-provisioning/services.mjs`, `operations.mjs`, `graph.mjs` | Nothing. It selects `service: "assistant"` and supplies typed params. |
| Provider names and idempotency | `src/ws2-provisioning/identity.mjs` | Nothing. Names come from the site slug in the tenant fence. |
| Manifest and digests | `src/ws2-provisioning/manifest.mjs` | `assistantResourceParams`, `assistantFacts` (values only). |
| Preflight | `src/ws2-provisioning/capabilities.mjs` | A fenced capability snapshot from owner-run evidence. |
| Approval | `src/ws2-provisioning/approval.mjs` | The owner review projection (`ownerSummary`), the pinned source artifact, and re-verification immediately before every write. |
| Adapter calls | `src/ws2-provisioning/adapter.mjs` | A conformance check per provider before any write. |
| Receipts, resume, ambiguity | `src/ws2-provisioning/receipts.mjs` | The setup CLI persists every receipt on its state file and refuses an invalid or foreign chain before any write. |
| Uninstall | `src/ws2-provisioning/updates.mjs` (`buildUninstallPlan`) | Nothing. Deletion order and data acknowledgement are contract rules. |
| Lifecycle words | `src/ws2-provisioning/lifecycle.mjs` | A checked path (`draft … live`) and a projection of the CLI state file. |
| Scopes, cost, credentials | `src/ws3-security/*` | The assistant purpose, incremental scopes, and the customer-owned credential classes. |

## What lives here

- `contract.mjs` — manifests, the pinned source artifact, scope request,
  preflight, review, plan, drift and updates (`buildAssistantUpdate` pins a
  new upstream revision into the shared update manifest shape).
- `run.mjs` — provision, update, resume, reconcile-one-ambiguous-attempt,
  verify and uninstall. Authorization is re-read before every provider write;
  losing it returns `needs_reauthorization` with the receipts recorded so far.
  An update writes only the shared plan's changed resources and verifies
  against the update-phase receipt chain; an uninstall on top of an update
  requires the recorded phase history.
- `plan.mjs` — the owner-facing dry run. Prints provider names, scopes, the
  pinned revision, the preflight result and the approval digest. A blocked
  preflight still prints the plan and the blocker codes, with no approval.
- `../setup/provision.mjs` — builds the simulated manifest or runs the guarded
  executor with verified provider adapters. The checked-in CLI lacks the live
  authority integration and stops before opening a live execution.

## Customer-owned runtime inputs

WS9's integration points are the customer's own deployment, not the hosted
onboarding Worker:

- **Setup** — [`../setup/provision.mjs`](../setup/provision.mjs) plans and runs the
  guarded install, and [`../setup/manifest-exchange.mjs`](../setup/manifest-exchange.mjs)
  creates the private GitHub App. The M3 manifest exchange lives in
  [`../setup/customer-manifest.mjs`](../setup/customer-manifest.mjs) and its
  guarded browser route in [`../setup/customer-manifest-route.mjs`](../setup/customer-manifest-route.mjs).
- **Worker** — [`../worker.mjs`](../worker.mjs) serves `/status`, `/provenance`,
  `/self-check` and the customer-manifest setup route that verifies a deployed
  revision. Access and the GitHub App stay owner configuration.
- **App config** — [`../wrangler.example.jsonc`](../wrangler.example.jsonc) is the
  template the owner copies to `wrangler.jsonc`, including the `DB` D1 binding
  and `migrations_dir`. Secrets stay in the customer's `wrangler secret` store.
- **Schema** — [`../migrations/`](../migrations/) holds the assistant's own D1
  migrations. It is separate from the hosted onboarding ledger, which M2 does
  not change.

## Updates consume the shared contract, not a local path

The assistant's redeployment is a new pinned upstream revision — `kind:
"update"` with a base of the current manifest, approval and revision, exactly
as WS2 §12 defines it. `buildAssistantUpdate` changes only the Worker's
`sourceSha256` (optionally its bindings digest and compatibility date); every
other resource and every deterministic identity is carried over from the base,
so `buildUpdatePlan` reports a one-resource change set and the review shows
that exact mutation plus the unchanged resources it builds on. The runner
verifies the complete base receipt chain and passes the existing resource ID
to the update adapter. Immediately before each write it requires a positive
response from the owner's `assertCurrentUpdateAuthorization` hook for that
manifest, approval, operation and target. Update receipts retain the approval
that issued them. `verifyAssistantUpdate` requires a provider read of the
current deployment with the approved source pin, account, installed Worker ID,
deployment ID and artifact digest from the update receipt before reporting
`live`. The Worker’s self-reported revision alone is insufficient.

Because the current manifest after an update is an update manifest, an
uninstall on top of it must prove the whole phase chain: `runAssistantUninstall`
takes `history` (the verified phases before the base, exactly as
`buildUninstallPlan` accepts them), refuses an update base without it, and
verifies each write against a chain in which every earlier phase keeps its own
approval and receipts. Deletion targets still come from the recorded
application receipts, so an update never causes a second provider object and a
revoke never deletes the wrong one.

## The source artifact

The assistant publishes no repository files, so its WS2 artifact is the pinned
upstream commit. `assistantSourceArtifact` derives
`sha256("launch-and-own-assistant-source-v1:" + upstreamSha)` and that digest is
the Worker's `sourceSha256` param. Changing only the upstream SHA changes the
manifest and approval digests, so the revision the review displays is the
revision the owner approved. The Worker reports its configured revision at
`GET /provenance`. The setup verifier uses a separate provider read of the
deployed artifact and compares the observed content digest with the receipt
from uploading the pinned build.
- `manifest.json` — the human-readable plan, stamped with the contract versions.
  `compareProvisioningManifest` fails when it drifts from the catalogue.

Node-only by construction: the shared canonicalizer uses `node:crypto`. That is
right for the customer-run CLI (run from the Launch & Own checkout, not from the
copied assistant repo) and this test suite. The deployed assistant
Worker provisions nothing; the #165 epic owns its independent runtime.

The live adapter reads the authenticated owner, account, grants and exact
website repository in `readProviderAuthority`. `authorizeMutation` rechecks
that authority and binds it to the requested account, operation, target and
approval. It supplies the clean artifact for Worker deployment. The provider
adapter must explicitly use those targets. Authentication for the final
read-only check uses the owner's Access token and the CSRF token from
`/status`. Access and GitHub App setup remain owner actions.

Resume preserves the original attempt receipts and the authorized approval
lineage. An ambiguous response requires a provider observation against the
original target. For uninstall, the deletion history must belong to that
lineage and must refer to the provider ID recorded at installation.

## Boundaries this workstream does not cross

- **No second publishing stack.** Branch/PR/preview work stays in the shared
  imported-site library the assistant already imports (`assistant/edit-flow.mjs`).
- **No Access or GitHub App automation.** Both remain manual owner pauses with
  stable step ids (`assistant-access-application`, `assistant-github-app`).
  Automating them is #165's domain.
- **No hosted handoff.** The hosted path must run the WS4 engine and WS3 write
  permits (evidence collector, single-use permit, execution envelope). This
  module is the customer-run CLI executor; it does not claim to replace that.
- **No central credential.** `assistantCredentialBoundary()` asserts the App
  key, App JWT and installation token are customer-owned and never central.

## Verification

```bash
node --test "tests/ws9-assistant/*.test.mjs"   # contract, run, update, uninstall, review, cli, drift
node tests/ws9-assistant/demo-run.mjs          # end-to-end: review, provision, update, verify, revoke, drift
node --test assistant/setup/provision.test.mjs
node assistant/provisioning/plan.mjs --owner <login> --owner-id <id> \
  --account-id <32hex> --site-slug <slug> --upstream-sha <40hex> \
  --bindings-sha <64hex> [--evidence <json>] [--state <json>]
```

`plan.mjs` exits `1` when the checked-in plan drifts from the catalogue and `2`
on missing inputs. `npm test` runs the WS9 suite (`tests/ws9-assistant/*.test.mjs`)
and `assistant/setup/provision.test.mjs`; `tests/ws9-assistant/demo-run.mjs` and the
`plan.mjs` command above are manual checks, not CI. A green suite is simulated
contract coverage, not live assistant acceptance.

## Follow-ups owned elsewhere

- `docs/design/personal-assistant/provisioning-plan.md` still describes the
  pre-contract rollback (`delete_if_created_this_run` for the repository). The
  shared WS5 rollback contract retains an owner repository, which is what
  `assistant/setup/provision.mjs` now does; the design document needs its
  owner's update.
- The hosted bootstrap (`onboarding/assistant-bootstrap.mjs`) still deletes the
  assistant repository in `rollbackCreated`. The shared rollback contract
  retains it. That file belongs to the bootstrap stream, so WS9 only records the
  divergence here instead of editing it.
- The shared `buildUninstallPlan` verifies its base chain without a
  superseded-approvals mapping, so a base whose receipts span a mid-run
  re-authorization still fails `state_not_complete` at the plan step even
  though the runner-level chain accepts it. That mapping belongs to WS2, not
  to this projection.
- The hosted handoff, Access adapter ledger and editor remain #165 / #238–#240.
