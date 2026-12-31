# WS32 — Owner acceptance gate (M6 hub #313, work thread #421)

Offline owner acceptance gate for M6. It reviews the exact WS31 owner review
handoff (``handoff.json`` or the full bundle directory) against the original
M0–M4 designs, confirms customer ownership and rollback, and records a separate
owner-supplied decision bound to the exact artifact, commit and review digest.
It never auto-promotes, deploys, publishes, provisions, calls a provider,
spends, broadens OAuth scopes, starts a pilot, creates a release issue or edits
`distribution/release-matrix.json`.

Owned globs: `packages/site-spec/src/ws32-owner/**` and
`packages/site-spec/test/ws32-owner/**`. Source files use `.js` ESM so the
frozen WS22 M4 source-file-count evidence stays byte-exact; `WS32_WIRING_PATCH`
in [`contract.js`](./contract.js) is proposed for the wiring stream. This slice
edits no shared file, package manifest, Worker, Wrangler config, route, D1
migration, docs index, CI workflow, release matrix or existing M4/M5/M6 entry.

## What the gate reviews

`reviewWs32Artifact()` verifies the exact WS31 artifact with the live WS31
validator/verifier and clean exact Git checkout, recomputes the live release
matrix SHA-256, then builds a digest-bound review packet with `ok:true` and
`status:"pending-owner-decision"` (never owner approval):

| Section | Checks |
| --- | --- |
| **Exact artifact** | WS31 schema/version/status/ok, exact commit, handoffDigest, registryDigest, release-matrix path/SHA-256/bytes/changed:false, preview/manifest/content/build/identity digests, preview manifest SHA-256, source/static archive SHA-256, file counts, WS29/WS30 evidence digests, no prior owner acceptance/approval. Bundle mode additionally verifies every manifest file and archive byte with `verifyWs31Bundle`; handoff mode records bundleVerified:false honestly. |
| **Original designs** | Live WS2 presets (`fieldnote`, `signal`), color modes, density modes, 63 tokens; WS4 design-system version/preset directions/tokens; WS11 final appearance direction; WS17 35-variant/18-family catalog; WS18 four industry presets; WS29 vertical/route expectations. Artifact registry catalog, preview token lines (all palette + preset token CSS variables for the chosen preset/colorMode), and industry/route evidence must match. The review pins `originalDesignDigest` over the live original design facts; a changed design contract makes old reviews stale. |
| **Customer ownership** | WS27 standalone source/static evidence: exact sorted source allowlist with roles, fixed files (README, package.json, package-lock.json, site-spec.json, build config/script, assets, licenses), zero-dependency private package manifest, clean minimal-environment build with no network/central services, existing ZIP/publication contract shape, static output equals preview files, fixture identity markers absent, honest unsigned-provenance limitation. Confirms source, static output, site spec and domains are customer-owned with no central runtime or provider credential requirement. |
| **Rollback** | WS31 feature flags remain at safe defaults (`disabled`, `unconfigured`, `manual-only`, `offline-only-not-production-wired`) with `enabledByHandoff:false`; WS31 rollback procedure intact and non-destructive; live WS23 rollback plan and default-disabled adapter posture pass; external integrations all require consent and none were invoked; no production/publish/provider/spend/OAuth/matrix effects; WS32 own rollback plan is narrow, reversible and removes only WS32-owned paths. |
| **Decision contract** | Separate owner-supplied `launch-and-own/ws32-owner-decision` record with required fields: `schema`, `version`, `notice`, `scope`, `reviewer`, `role`, `decision` (`approved` / `changes-requested` / `rejected`), `recordedAt` (YYYY-MM-DD), `exactCommit`, `handoffDigest`, `reviewDigest`, `requestSeparateReleaseIssue` (explicit boolean), `notes`. Validation refuses callbacks/accessors without invoking them, secrets, unknown/missing fields and stale/substituted commits, handoff digests or review digests. Even an approved decision records offline acceptance only and keeps every effect false. |
| **Release issue follow-up** | Only when an `approved` decision explicitly sets `requestSeparateReleaseIssue:true` (all other decisions refuse it with `release_issue_requires_approved_decision`) the decision record embeds a deterministic `launch-and-own/ws32-separate-release-issue-request` draft with `created:false`, `autoCreated:false`, `providerCalls:false`, `requiresManualOwnerFiling:true`. WS32 performs no GitHub/API/network call and creates nothing; the owner files it manually if desired. Without the explicit request, `releaseIssue.draft` is `null`. |

Every review and decision record keeps explicit effects false:
`autoPromoted`, `deployed`, `published`, `provisioned`, `providerCalls`,
`spend`, `oauthScopesBroadened`, `oauthScopeChanges`, `pilotStarted`,
`releaseMatrixChanged`, `releaseIssueCreated`, `productionWired`,
`filesWrittenOutsideNewOutputDirectory`, `existingFilesModified`.

## Commands

```sh
# Review an exact WS31 bundle (writes nothing unless --out <new-directory> is given)
node packages/site-spec/src/ws32-owner/cli.js review --bundle /tmp/ws31-owner-review --out /tmp/ws32-review

# Review a single WS31 handoff.json
node packages/site-spec/src/ws32-owner/cli.js review --handoff /tmp/ws31-owner-review/handoff.json

# Record a separate owner-supplied decision in a brand-new output directory
node packages/site-spec/src/ws32-owner/cli.js record \
  --bundle /tmp/ws31-owner-review --review /tmp/ws32-review/review.json \
  --decision /path/to/owner-decision.json --out /tmp/ws32-decision

# Verify the recorded decision bundle (optionally re-verify the exact WS31 artifact)
node packages/site-spec/src/ws32-owner/cli.js verify --out /tmp/ws32-decision --bundle /tmp/ws31-owner-review

# CLI help and WS32 tests
node packages/site-spec/src/ws32-owner/cli.js --help
node --test packages/site-spec/test/ws32-owner/*.test.mjs
```

The owner decision JSON must be created/supplied by the owner; WS32 never
fabricates a decision or approval:

```json
{
  "schema": "launch-and-own/ws32-owner-decision",
  "version": 1,
  "notice": "WS32 owner decision records a separate owner-supplied decision for the exact WS31 artifact, exact commit and exact WS32 review digest only. It is not deployment, publication, spend, OAuth scope approval, pilot start or live-service acceptance; an approved decision still does not auto-promote anything.",
  "scope": "M6-website-release-acceptance",
  "reviewer": "<owner name>",
  "role": "<owner role>",
  "decision": "approved",
  "recordedAt": "YYYY-MM-DD",
  "exactCommit": "<40-hex WS31 exactCommit>",
  "handoffDigest": "<64-hex WS31 handoffDigest>",
  "reviewDigest": "<64-hex WS32 reviewDigest>",
  "requestSeparateReleaseIssue": false,
  "notes": "<what was reviewed>"
}
```

Set `requestSeparateReleaseIssue` to `true` only on an `approved` decision if a
separate release issue should be drafted for manual owner filing.

## Output bundle (`--out <new-directory>`)

`review --out` and `record --out` refuse an existing path without modifying it
and write only after validation succeeds:

```text
review.json                  digest-bound WS32 owner review packet
review.md                    deterministic Markdown review
decision-record.json         digest-bound recorded owner decision (record)
decision-record.md           deterministic Markdown decision record (record)
manifest.json                hash manifest + exact commit/digest bindings (record)
```

`verify --out <bundle>` re-checks file hashes, no extra/symlink files,
deterministic Markdown, review/record digests, commit and live matrix pins;
with `--bundle`/`--handoff` it also re-runs the exact WS31 artifact verification
and refuses stale/substituted/tampered artifacts.

## API

Pure ESM (`index.js`, no Node built-ins):

- Contract constants: `WS32_SCHEMA`, `WS32_SCOPE`, `WS32_DELIVERABLES`,
  `WS32_OWNER_DECISION_CONTRACT`, `WS32_RELEASE_ISSUE_POLICY`,
  `WS32_EFFECTS_POLICY`, `WS32_ROLLBACK_PLAN`, `WS32_CONTRACT`,
  `WS32_WIRING_PATCH`, `WS32_CI_INTEGRATION` and related schemas/limits/errors.
- `buildOriginalDesignFacts()`, `computeOriginalDesignDigest(facts)`,
  `buildOriginalDesignReview(handoff)`.
- `buildCustomerOwnershipReview(handoff)`.
- `evaluateWs32RollbackPlan(plan?)`, `buildRollbackReview(handoff, { liveReleaseMatrix? })`.
- `buildWs32Review(...)`, `validateWs32Review(...)`,
  `validateWs32OwnerDecision(...)`, `buildWs32ReleaseIssueRequest(...)`,
  `buildWs32DecisionRecord(...)`, `validateWs32DecisionRecord(...)`,
  `computeWs32ReviewDigest(...)`, `computeWs32DecisionRecordDigest(...)`,
  `renderWs32ReviewMarkdown(...)`, `renderWs32DecisionMarkdown(...)`.

Node-only:

- [`runner.js`](./runner.js) — `reviewWs32Artifact({ root?, bundleDirectory?, handoffPath?, expectedCommit? })`
  and `readWs32GitCommit(root?)`.
- [`recorder.js`](./recorder.js) — `writeWs32ReviewPacket(...)` and
  `recordWs32Decision({ ... })` (in-memory or brand-new output directory).
- [`verify.js`](./verify.js) — `verifyWs32DecisionBundle({ ... })`.
- [`cli.js`](./cli.js) — offline `review` / `record` / `verify` CLI.

## Wiring proposal

`WS32_WIRING_PATCH` in [`contract.js`](./contract.js) records the shared edits
for the wiring stream: re-export `./ws32-owner/index.js` from
`packages/site-spec/src/index.mjs` (alongside WS29–WS31 M6 exports), add
`./ws32` export and `ws32` script in `packages/site-spec/package.json`, extend
the proposed `.js` ESM allowlist in
`packages/site-spec/src/ws10-independent/review.mjs` with WS29–WS32, update
`packages/site-spec/test/scaffold/skeleton.test.mjs` exact exports/scripts,
create `docs/M6_WEBSITE_WIRING.md` and `tests/m6-website-wiring-check.mjs`, and
rely on the existing site-spec CI job to discover
`packages/site-spec/test/ws32-owner/*.test.mjs`. No dependency, workflow,
Worker, Wrangler, route, migration or release-matrix edit is proposed.

## Limitations

- Offline gate only: no auto-promotion, deployment, publication, provisioning,
  provider call, spend, OAuth scope broadening, pilot start, release issue
  creation or release-matrix change is performed or claimed.
- The owner decision record is an unsigned local JSON artifact; WS32 validates
  exact bindings and safe content, but who wrote the file must be confirmed by
  the owner process that supplies it.
- An approved decision is offline owner acceptance of the exact reviewed
  artifact only; production wiring, optional disposable pilot and independent
  customer acceptance remain separate owner decisions/issues.
- Customer ownership is confirmed from the offline WS27 source/static evidence
  and zero-dependency manifest; archive hashes prove byte consistency, not
  signed origin or single-use delivery.
- WS32 performs no GitHub/API/network call and creates no issue; the release
  issue draft is local and manual.
