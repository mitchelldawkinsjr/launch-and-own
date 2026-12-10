# WS15 — release and documentation

Hub [#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237) · M4
(independent acceptance and release). Depends on WS13 (friction parity) and
WS14 (security and resilience).

WS15 turns measured QA into an **evidence-backed release per service**:

- a consent-based pilot ledger: the owner's **disposable** run first, then an
  **independent customer** run;
- redacted pilot, review, proposal and report records;
- a generated **support and uninstall guide** per catalogue service, including
  published provider costs, limits and the data-deletion gate;
- a **staged rollout and rollback plan** over the release ladder;
- a **release-matrix proposal** that changes nothing until the orchestration
  owner reviews its exact digest and supplies the public evidence link.

It adds **no** route, **no** Worker binding, **no** D1 migration, **no** provider
call, **no** second publishing or provisioning path and **no** write to
`distribution/release-matrix.json`. `onboarding/worker.mjs` does not import it.
The shared release matrix still governs every service.

## The honest state today

- WS14 passes all 48 probes across all 11 categories.
- WS13 measures five release-scope services and **fails the effort criterion for
  all five**; update previews is **blocked** at approve by the WS4/WS2
  operation-id validator. Both findings are WS13's and are not changed here.
- No live pilot is recorded: no disposable run, no independent customer.
- No matrix proposal is recorded, so the release matrix is unchanged.
- The release verdict is therefore **blocked**, exit code `2`. The report names
  every missing criterion and never upgrades a blocked service.

A green offline suite is contract evidence, not live provider evidence and not
customer acceptance.

## Pilot model

| Stage | Source | What it proves | What it never proves |
| --- | --- | --- | --- |
| Disposable | `owner_disposable` | The owner completed the exact activation on throwaway resources they consented to delete. | Independent acceptance, or that a customer can do the same in their own account. |
| Independent | `independent_customer` | A consenting customer who is not the owner completed the exact activation, with redacted evidence, and an orchestration review accepted that exact record. | General availability, or that the release matrix may change without review. |

Every pilot carries four consent scopes (`pilot_activation`, `exact_artifact`,
`provider_costs`, `data_export`), an attestation, ISO timestamps, a closed
evidence vocabulary and no participant identity. `provenance: 'rehearsal'` is
reported as `rehearsed` and **never counts** at either stage. A completed pilot
must end at an explicitly verified live state. A release is cumulative: an
accepted independent pilot cannot skip the owner's disposable run, the measured
friction, the security review, the guide or the rollout plan.

An acceptance is a separate record bound to the pilot **digest**, reviewed by
the `orchestration` role with an independence attestation. Editing the pilot
after review invalidates the acceptance. An accepted independent pilot must
carry: `verification_state = live_verified`, `publication_verified = ok`,
`secret_prompts = 0`, `copied_identifiers = 0`, `duplicate_facts = 0`,
`provider_costs_acknowledged = ok`, and measured `owner_active_ms` /
`provider_time_ms`.

### Recording a pilot

Write one JSON record and validate it before it enters the ledger:

```sh
node onboarding/ws15-release/cli.mjs --pilot pilot.json
```

The record shape is closed: a missing consent scope, an unknown field, a
credential, a contact address, a phone number, a bare domain or an opaque
identifier is refused. The CLI prints
the record digest; a review binds to that digest. The shape below is illustrative,
not a recorded pilot:

```json
{
  "v": 1,
  "kind": "launch-and-own-pilot-record",
  "service": "forms",
  "source": "owner_disposable",
  "provenance": "live",
  "consent": {
    "scopes": ["data_export", "exact_artifact", "pilot_activation", "provider_costs"],
    "grantedAt": "2026-12-01T09:00:00.000Z",
    "exactArtifact": true,
    "providerCostsAcknowledged": true,
    "disposableData": true
  },
  "attestation": {
    "participant": "owner",
    "consentRecorded": true,
    "independentOfOwner": false
  },
  "outcome": "completed",
  "verifiedLive": true,
  "startedAt": "2026-12-01T10:00:00.000Z",
  "completedAt": "2026-12-01T10:04:00.000Z",
  "evidence": [
    { "kind": "status", "name": "verification_state", "value": "live_verified" },
    { "kind": "count", "name": "secret_prompts", "value": 0 }
  ]
}
```

An independent record uses `source: "independent_customer"`, participant
`independent_customer`, `independentOfOwner: true` and `disposableData: false`.
`provenance: "rehearsal"` is allowed but never accepted. The orchestration
acceptance is created by `reviewPilot`/`validatePilotAcceptance`; the pilot CLI
cannot accept its own record.

## Guides

`buildServiceGuide({serviceId, availability})` reads the reviewed WS2 catalogue
and WS3 cost policy through the WS12 projections:

- what the owner needs: connections, permissions in plain language, provider
  features and the catalogue's manual steps;
- how the owner adds the service and checks that it worked: the reviewed
  add → approve → verify path in plain language, without a terminal or a
  credential, and what to do instead of adding it twice;
- published provider costs and limits, with the explicit disclaimer that they
  are **not current usage**;
- support guidance keyed to the refusal codes WS14 actually exercised
  (`approval_expired`, `grant_not_connected`, `verification_mismatch`,
  `cost_review_not_ready`, `rollback_not_applicable`, …), plus the rule that
  help never needs a password, token, private key or database content;
- uninstall: the WS2 dispositions, the exact data at risk, the export or
  acknowledgement gate, and what the owner keeps (repository and history, DNS
  and zone, provider account and billing).

A guide refuses to publish without a reviewed cost policy, refuses a
catalogue-drifted label, refuses a destructive uninstall without the
export-step, and refuses any shell command or token-shaped text.

## Rollout ladder and rollback

| Stage | Access | Verification | Extra gate |
| --- | --- | --- | --- |
| `not_available` | not available | CI only | — |
| `hosted_beta` | hosted beta | owner live | security review, friction, guide, disposable pilot, rollout plan |
| `external_beta` | external beta | independent live | accepted independent pilot, measured owner time, rehearsed rollback |
| `public` | public | independent live | explicit owner release approval |

Every intermediate stage is evaluated, so a plan cannot jump from nothing to
public. A downgrade is refused: rollback returns availability to
`not_available`, leaves installed services usable, routes destructive data
through the export/acknowledgement gate, and records redacted evidence. An
untested rollback is reported as `not_rehearsed`.

`buildReleaseRecord` takes `rollbackRehearsal` and `ownerReleaseApproval`
evidence and evaluates the ladder up to the access stage the service's proposal
asks for. `rollout_and_rollback` passes only when that whole plan is ready; a
valid plan with unmet requirements is reported as `pending`. So a service
cannot reach `released` without the rehearsal an external beta needs or the
separate owner approval public access needs.

## Release matrix proposals

`proposeMatrixUpdate` builds an exact proposal from the current matrix: before,
after, redacted evidence references, rationale, blockers, a **base digest** and
a **proposal digest**. The distribution gate's own validator is run when the
proposal is applied, so a proposal that CI would reject is refused first.

`reviewMatrixProposal` accepts only the `orchestration` role with an
independence attestation and a public product-repo issue/PR link. The review is
bound to the proposal digest. `applyMatrixProposal` refuses a rejected or
mismatched review and a stale base matrix, returns the new matrix **in memory**
with `wrote: false`, and validates the result. WS15 never writes the shared
matrix; the orchestration owner lands the reviewed change.

A **public** target additionally requires its own
`ownerReleaseApproval: {evidence, approvedAt, proposalDigest}` input. It is not
the orchestration review's evidence: the approval must carry a public
product-repo link and name the exact proposal digest. Without it the call is
refused, and `releaseApproval` is copied only from that explicit input. The
release record takes the same approval, optionally with a safe
`evidenceRef` for the redacted plan (otherwise one is derived from the proposal
digest). A
service is released only when its approved proposal is on the service's own
release surface (`SERVICE_RELEASE_SURFACE`), actually grants access
(`hosted_beta`, `external_beta` or `public`, never `not_available` or
`instructions_only`), and the ladder supports the verification stage it claims.

## Modules

| Module | Guarantee |
| --- | --- |
| `criteria.mjs` | Closed vocabulary: pilot sources and consent scopes, evidence expectations, release criteria/states, the service-to-release-surface map, granting access stages, the rollout ladder, matrix stages, disclosures and the five-minute target. |
| `guards.mjs` | Exact-key shape checks, ISO timestamps, unique lists and deep freezing. |
| `redaction.mjs` | Refuses credentials, contact addresses, phone numbers, bare domains, provider URLs, 32-hex account/zone ids, UUIDs and long underscore/hyphen token shapes in every record; allows a deliberate 64-hex digest only under a `…digest` key; validates the one place public evidence URLs are expected. |
| `pilots.mjs` | Validated pilot records, digest-bound orchestration acceptance, the independent-acceptance gate and a duplicate-refusing ledger. A rehearsal never counts. |
| `guides.mjs` | Support and uninstall guides generated from the WS2 catalogue, WS3 cost policy and WS5 data gate; a guide without costs, an add/verify path, an export step or plain language is refused. |
| `rollout.mjs` | Cumulative ladder evaluation, owner release approval, and a rollback plan that returns availability and preserves the destructive-data gate. |
| `matrix.mjs` | Digest-bound matrix proposal, orchestration review, a separate digest-bound public owner approval, in-memory application validated by `distribution/release-gates.mjs`, and a rendered patch. `wrote` is always false. |
| `release.mjs` | The per-service release record: criteria, findings, pilots, rehearsal and owner-approval evidence, the ladder to the proposed access stage, surface/access/verification checks on the matrix proposal, and an honest blocked/partial/released verdict. |
| `report.mjs` | Redacted Markdown and JSON reports. |
| `cli.mjs` | `--list`, `--guides [--service <id>]`, `--pilot`, `--plan`, `--proposal`, `--report`. |
| `index.mjs` | Wiring entry point. |

## Verification

```sh
node --test tests/ws15-release/*.test.mjs
node tests/ws15-release/run.mjs
node tests/ws15-release/run.mjs --json
node tests/ws15-release/run.mjs --self-check-only
node onboarding/ws15-release/cli.mjs --list
node onboarding/ws15-release/cli.mjs --guides --service forms
```

`run.mjs` re-runs the measured WS13 friction report and the WS14 security
review, generates all eight guides, reads the release matrix and prints the
release record. It also prints a clearly labelled **synthetic gate self-check**
(disposable vs independent, rehearsal refusal, matrix review binding, rollback
data gate, and no release without a matrix review). Today it exits `2`
(blocked), because the measured friction fails every release-scope service and
no live pilot exists.

`npm test` runs this suite once the wiring stream adds
`tests/ws15-release/*.test.mjs` to the test script; run the command above until
then.

| Suite | Covers |
| --- | --- |
| `pilots.test.mjs` | consent scopes, attestation, disposable vs independent, rehearsal refusal, redaction (including 32-hex ids, UUIDs, underscore/hyphen tokens, bare domains and phone numbers), evidence completeness, digest binding, duplicate ledger |
| `guides.test.mjs` | all eight catalogue services, service-specific ZIP launch and assistant add/verify/uninstall journeys, provider costs/limits, destructive uninstall gates, support codes, no terminal step, drift refusal |
| `rollout.test.mjs` | hosted/external/public gates, cumulative ladder, downgrade refusal, rollback data gate and rehearsal honesty |
| `matrix.test.mjs` | proposal digest and tamper refusal, orchestration role, public evidence, in-memory apply, stale base, rejected/mismatched review, explicit public owner approval and digest binding |
| `release.test.mjs` | today's blocked verdict, missing or availability-lagged guides, no release without the disposable pilot or the matrix review, unrelated surface and non-granting access refusal, external-beta rehearsal and public owner-approval gates, stale matrix, rejected review, over-target time, redacted report |

## Findings and residual risk

- **Every release-scope service is blocked by measured friction, not by WS15.**
  WS13's extra “Start the run” click fails the effort criterion for all five
  measured services; previews is blocked at approve. WS15 reports that instead
  of releasing on unmeasured behaviour. The fix belongs to the WS6/WS4 owners.
- **No live pilot exists.** The disposable and independent paths are implemented
  and tested with fixtures, but no consented owner or customer ran one. The run
  report says `0 live`, and the verdict is blocked. That is the correct state,
  not a gap in the ledger.
- **The release matrix is unchanged.** No proposal is recorded, and even an
  approved proposal only returns a new matrix value with `wrote: false`. The
  orchestration owner lands the change after reviewing the exact digest and the
  public evidence link.
- **The assistant is outside the M4 release scope.** It runs in its own setup
  wizard; WS13 does not measure it. It is listed for context and its own
  release-matrix surface still governs it.
- **Rehearsal is never acceptance.** `provenance: 'rehearsal'` is visible in the
  report and refused by `assertPilotAccepted`; the five-minute target uses the
  independent pilot's measured owner-active time, not a rehearsal.
- **The release record is redacted.** It carries codes, counts, timestamps and
  digests only. Public product-repo links appear only in an orchestration
  review's `publicEvidence` and the rendered matrix patch; they never enter the
  release record or its report.

## Truthfulness

- WS13 and WS14 outputs are real measurements from the repository's own
  harnesses; the pilot/matrix acceptance path is exercised with labelled
  fixtures because no live pilot exists.
- A release record is not general availability. Even a `released` service
  requires the orchestration review and the owner's matrix change.
- The guides describe published provider allowances, never the owner's current
  usage, and never promise free capacity.
- No provider, customer account, credential or live deployment is used by this
  workstream.

## Exit checklist for this workstream

- [x] Consent-based disposable pilot path with explicit throwaway-data consent.
- [x] Independent customer pilot path, digest-bound orchestration acceptance and attestations.
- [x] Rehearsals are reported and can never satisfy acceptance.
- [x] Redacted evidence for pilots, reviews, proposals and reports.
- [x] Generated add/verify, support and uninstall guides for every catalogue service.
- [x] Published provider costs, limits and ownership in every guide.
- [x] Uninstall data gate: export or explicit acknowledgement, and what the owner keeps.
- [x] Staged rollout with cumulative gates and an explicit owner release approval for public.
- [x] Rollback plan that returns availability, keeps installed copies and gates destructive data.
- [x] Release-matrix proposal bound to a base and proposal digest; no write without orchestration review.
- [x] Per-service release record and redacted report with honest blocked/partial/released verdicts.
- [ ] Consented live disposable pilot (owner).
- [ ] Consented live independent customer pilot and orchestration acceptance.
- [ ] Orchestration review of an exact release-matrix proposal (M4 owner).
