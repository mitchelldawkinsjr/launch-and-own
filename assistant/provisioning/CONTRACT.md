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
  preflight, review, plan and drift.
- `run.mjs` — provision, resume, reconcile-one-ambiguous-attempt, verify and
  uninstall. Authorization is re-read before every provider write; losing it
  returns `needs_reauthorization` with the receipts recorded so far.
- `plan.mjs` — the owner-facing dry run. Prints provider names, scopes, the
  pinned revision, the preflight result and the approval digest. A blocked
  preflight still prints the plan and the blocker codes, with no approval.
- `../setup/provision.mjs` — builds the simulated manifest or runs the guarded
  executor with verified provider adapters. The checked-in CLI lacks the live
  authority integration and stops before opening a live execution.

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
node --test "tests/ws9-assistant/*.test.mjs"
node tests/ws9-assistant/demo-run.mjs
node --test assistant/setup/provision.test.mjs
node assistant/provisioning/plan.mjs --owner <login> --owner-id <id> \
  --account-id <32hex> --site-slug <slug> --upstream-sha <40hex> \
  --bindings-sha <64hex> [--evidence <json>] [--state <json>]
```

`plan.mjs` exits `1` when the checked-in plan drifts from the catalogue and `2`
on missing inputs.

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
- The hosted handoff, Access adapter ledger and editor remain #165 / #238–#240.
