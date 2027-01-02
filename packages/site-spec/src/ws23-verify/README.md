# WS23 — Verify M2/M4 acceptance, map existing boundaries, define opt-in native site-spec adapter, allowed paths and rollback

Offline, zero-dependency pure-ESM verification and contract slice for milestone
M5 (hub [#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313),
workstream BC). It verifies the exact M0/M2/M3/M4 contract versions and the
M2/M4 acceptance posture, maps every existing manual/ZIP/export/preview/plan/
publication/maintenance boundary, defines a new native site-spec adapter behind
explicit opt-in configuration (default disabled), keeps imported ZIP separate
and unchanged, and records the allowed paths and rollback plan.

It adds no route, Worker import, Wrangler key, binding, migration, runtime
dependency, release-matrix surface, provider call, file export or second
publishing stack. It never records owner approval, deployment or live-service
acceptance on the owner's behalf.

> Scope note: owned globs are `packages/site-spec/src/ws23-verify/**` and
> `packages/site-spec/test/ws23-verify/**`. Shared entry points, package
> metadata, docs, CI and production files are owned by the wiring stream;
> `WS23_WIRING_PATCH` in `contract.js` is proposed for that review. WS23 itself
> edited no shared or production file.
>
> File extension note: WS23 source modules use `.js` ESM files (Node treats
> `.js` as ESM because `packages/site-spec/package.json` sets `"type": "module"`).
> The frozen M2/M4 review snapshots count `*.mjs` files under
> `packages/site-spec/src`, so a new `.mjs` slice would change the historical
> WS22 `sourceFileCount` and invalidate the committed M4 review/handoff evidence
> bytes. `.js` keeps that evidence byte-exact while WS23 still loads and runs
> through normal Node ESM imports.

## What is verified

### Exact contract versions

`evaluateContractVersions(liveModules)` compares the live exports of all 22
M0/M2/M3/M4 slice entries (WS1-READ, WS2-DEFINE, WS3-DEFINE, WS4 design system,
WS5–WS10 M2, WS11–WS17 M3, WS18–WS22 M4) against the pinned
`WS23_CONTRACT_VERSIONS` table: 22 streams and 67 schema/version/identity
constants. Missing exports, changed values or non-object modules fail with
`contract_export_missing` / `contract_module_missing` /
`contract_version_mismatch`. A substituted live module (for example a stale
`WS22_VERSION`) is refused.

### M2 acceptance posture

`verifyM2Acceptance({ proof, ownerAcceptance, expectedCommit, expectedProofDigest })`
delegates to the live WS10 `validateIntegrationProof` and
`verifyOwnerAcceptance` validators. No WS10 proof or owner acceptance record is
committed to this repository, so live verification truthfully reports
`pending-owner-acceptance` (`accepted: false`, `acceptanceRecorded: false`) and
never fabricates owner approval. When a proof and separate owner acceptance
record are supplied, only an exact matching `approved` record for the exact
commit and proof digest (both also supplied as `--commit` / `--digest`) is
accepted; stale/substituted commits or digests,
non-approval decisions, secrets and callback-like fields are refused without
invoking callbacks.

### M4 acceptance evidence

`verifyM4Acceptance(...)` verifies the committed WS22 performance report,
nine-area review report, release handoff and handoff Markdown against the live
WS20 preview, live WS21 matrix and freshly recomputed WS22 review/performance/
handoff digests. The historical accepted M4 baseline
(`WS23_M4_ACCEPTED_BASELINE`: matrix `1eedae7022481484`, review `1d6bbcc1…`,
performance `6f2321cb…`, handoff `652208db…` and the original 35/18 catalog
revision) is preserved unchanged for the exact historical approval path.

WS35 changes rendered bytes, so its regenerated WS22 evidence is versioned
separately as `WS23_M4_WS35_CANDIDATE` (matrix `68762ad10c4b1025`, review
`3fa5cb8a…`, performance `9fc76df0…`, handoff `9eeaff1f…` and its own catalog
revision digests). WS36 moves the CSS into one shared `site.css` per site, so its
evidence is versioned again as `WS23_M4_WS36_CANDIDATE` (matrix
`7a755baea1c7fb02`, review `31fc8b69…`, performance `6392b1ae…`, handoff
`b650ba8d…`). Live verification (`WS23_M4_ACTIVE_BASELINE`) verifies the
evidence against the WS36 pin; historical and WS35 approvals are refused for it. The handoff must stay
`ready-for-owner-release-review` with `selfApproved: false`,
`ownerReleaseApprovalRequired: true` and `acceptanceRecorded: false`.
Tampered, stale, missing, substituted or self-approving evidence is refused.
`verifyM4Acceptance(..., { baseline: 'historical' | 'ws35' | 'ws36' | 'candidate' })` and
`validateM4OwnerApproval(record, { baseline })` select one exact revision
baseline; an approval is only valid for the baseline it names.

M4 is **accepted** only with a separate owner release approval supplied as
`--m4-approval <file>` bound to the active candidate revision:

```json
{
  "schema": "launch-and-own/ws23-m4-owner-release-approval",
  "version": 1,
  "reviewer": "<owner>",
  "role": "<owner role>",
  "decision": "approved",
  "recordedAt": "YYYY-MM-DD",
  "handoffDigest": "<WS23_M4_ACTIVE_BASELINE.handoffDigest>",
  "catalogRevision": { "...": "exact WS23_M4_ACTIVE_BASELINE.catalogRevision" },
  "notes": "<what was reviewed>"
}
```

An approval bound to the historical `WS23_M4_ACCEPTED_BASELINE` handoff or
original catalog revision is refused for the WS35 candidate and never carries
over to an export sink; fresh owner approval is required for changed bytes.

No such record is committed, the automated WS22 reviewer cannot sign it, and the
handoff itself still never self-approves. The record is not signed, so who wrote
the file must be checked by the person or process that supplies it.

### Diagnostics versus readiness

`diagnosticsOk` means the offline evidence is valid. `prerequisitesAccepted`
means both M2 and M4 owner records are exact. `ok` (and exit code 0 from
`verify`) requires both; otherwise `status` is `pending-acceptance` or
`blocked`. `map`, `adapter` and `rollback` remain diagnostics only.

### Existing boundaries map

`evaluateBoundaryMap(snapshot)` maps and verifies nine boundaries:

| Boundary | Existing files (pinned SHA-256) |
| --- | --- |
| manual-site — manual entry + legacy v1 renderer | `site/render-site.mjs` |
| brief-copy-draft — optional AI brief/copy draft | `site/draft-site.mjs` |
| offline-exporter — local preview export + loopback server | `scripts/export-preview.mjs`, `scripts/serve-preview.mjs` |
| zip-import — static ZIP import, artifacts, isolated preview | `onboarding/website-zip.mjs`, `onboarding/zip-artifacts.mjs`, `onboarding/zip-preview-worker.mjs`, `onboarding/zip-preview-access.mjs`, `pipeline/provision-imported-site.mjs` |
| exact-preview — full-bundle approval digest + exact preview | `site/render-site-bundle.mjs`, `onboarding/zip-preview-worker.mjs`, `onboarding/zip-preview-access.mjs`, `scripts/serve-preview.mjs` |
| plan-digest — plan-only provisioning + launch approval digest | `pipeline/plan-customer.mjs`, `onboarding/launch-jobs.mjs` |
| github-cloudflare-publication — guarded publication + exact verification | `pipeline/provision-site.mjs`, `pipeline/verify-site.mjs`, `pipeline/launch-site.mjs`, `pipeline/publish-site-files.mjs` |
| maintenance — PR-only updates, proposals, reverts, preflight | `pipeline/propose-site-update.mjs`, `pipeline/managed-site-tree-preflight.mjs`, `pipeline/site-files-proposal.mjs`, `pipeline/reviewed-homepage-revert.mjs`, `pipeline/site-update-read.mjs` |
| native-site-spec-adapter — new opt-in contract only | none (no existing file claimed) |

Each pinned file must match its exact recorded SHA-256 (`WS23_BOUNDARY_DIGESTS`)
and required public markers; changed, missing or substituted files fail with
`boundary_file_changed` / `boundary_file_missing` /
`boundary_marker_missing`. Production isolation also verifies the Worker,
Wrangler config, release matrix, empty site-spec router/config and M2/M4 wiring
docs keep their existing markers and contain no WS23 native-adapter wiring.
Imported ZIP files are pinned byte-exact and remain a separate path.

## Opt-in native site-spec adapter

`validateNativeSiteSpecAdapterConfig(config)` and
`resolveNativeSiteSpecAdapter({ config, source })` define the M5 native adapter
behind explicit opt-in configuration:

```json
{
  "schema": "launch-and-own/ws23-native-site-spec-adapter",
  "version": 1,
  "enabled": false,
  "adapter": "native-site-spec",
  "source": "site-spec",
  "importedZip": "separate-unchanged",
  "allowImportedZipConversion": false,
  "publication": "existing-github-cloudflare",
  "preview": "exact-offline"
}
```

- Default (omitted or `enabled: false`) resolves `ok: true, active: false,
  status: "disabled", reason: "opt-in-required"`.
- Explicit `enabled: true` resolves `active: true, status: "enabled-opt-in"`
  with a contract descriptor for the later WS24–WS28 slices
  (`implemented: false`, `productionWired: false`, no provider calls, exports
  or mutation callbacks). This is a configuration contract, not a production
  wiring.
- `source: "imported-zip"` is always refused (`imported_zip_separate`), as are
  `importedZip` values other than `separate-unchanged`,
  `allowImportedZipConversion: true`, unknown fields and callback-like fields
  (never invoked). The adapter must reuse the recorded plan-digest, exact
  preview and existing GitHub/Cloudflare publication boundaries.

## Allowed paths and rollback plan

`WS23_ALLOWED_PATHS` records:

- owned globs: `packages/site-spec/src/ws23-verify/**` and
  `packages/site-spec/test/ws23-verify/**`;
- shared paths requiring wiring-stream approval (`src/index.mjs`,
  `packages/site-spec/package.json`, `src/ws10-independent/review.mjs`,
  skeleton test, M5 wiring doc/check, docs indexes);
- production paths left untouched (Worker, Wrangler, migrations, release
  matrix and all 21 pinned boundary files);
- zero writes by this slice.

`WS23_ROLLBACK_PLAN` records four ordered, non-destructive steps: keep the
adapter disabled, reverse the wiring patch, remove only the WS23 owned
directories if abandoning the slice, and re-verify all pinned existing
boundaries. `evaluateRollbackPlan` enforces `productionSideEffects: false`,
`productionRollbackRequired: false`, `dataRollbackRequired: false`,
`providerCleanupRequired: false`, `defaultAdapterEnabled: false`, ordered
steps, allowed paths only, no production mutation paths and reversible wiring
replacements.

## CLI and verification

From the repository root:

```sh
# Verify contract versions, boundaries, M2/M4 posture, adapter and rollback
node packages/site-spec/src/ws23-verify/cli.js verify
node packages/site-spec/src/ws23-verify/cli.js verify --summary

# Supply optional separate M2 proof/acceptance evidence for exact validation
node packages/site-spec/src/ws23-verify/cli.js verify \
  --m2-proof <proof.json> --m2-acceptance <acceptance.json> \
  --commit <40-hex> --digest <64-hex> --m4-approval <approval.json>

# Print the mapped boundary verification report
node packages/site-spec/src/ws23-verify/cli.js map

# Show default-disabled adapter, explicit opt-in descriptor or refusal
node packages/site-spec/src/ws23-verify/cli.js adapter
node packages/site-spec/src/ws23-verify/cli.js adapter --enable
node packages/site-spec/src/ws23-verify/cli.js adapter --source imported-zip

# Print the rollback plan and re-verify pinned boundaries
node packages/site-spec/src/ws23-verify/cli.js rollback

# Tests (discovered automatically by the existing site-spec CI job)
node --test packages/site-spec/test/ws23-verify/*.test.mjs
npm --prefix packages/site-spec test
npm test
npm run qa:distribution
```

All commands are offline and read-only. `verify`, `map`, `adapter` and
`rollback` never call a provider, write a file, export a site or publish.

## Pure API

- `evaluateContractVersions`, `evaluateBoundaryMap`, `verifyM2Acceptance`,
  `verifyM4Acceptance`, `validateM4OwnerApproval`, `evaluateNativeAdapterPosture`,
  `evaluateRollbackPlan`, `buildWs23VerificationReport`,
  `validateWs23VerificationReport`, `computeWs23VerificationDigest`,
  `formatWs23VerificationSummary`
- `validateNativeSiteSpecAdapterConfig`, `resolveNativeSiteSpecAdapter`
- `WS23_CONTRACT_VERSIONS`, `WS23_M4_ACCEPTED_BASELINE`,
  `WS23_M4_WS35_CANDIDATE`, `WS23_M4_ACTIVE_BASELINE`,
  `WS23_M4_APPROVAL_BASELINES`,
  `WS23_M2_ACCEPTANCE_POLICY`, `WS23_M4_ACCEPTANCE_POLICY`, `WS23_BOUNDARIES`,
  `WS23_BOUNDARY_DIGESTS`, `WS23_PRODUCTION_ISOLATION`,
  `WS23_NATIVE_ADAPTER_DEFAULT_CONFIG`, `WS23_NATIVE_ADAPTER_ALLOWED_KEYS`,
  `WS23_NATIVE_ADAPTER_FUTURE_SLICES`, `WS23_ALLOWED_PATHS`,
  `WS23_ROLLBACK_PLAN`, `WS23_WIRING_PATCH`, `WS23_DEPENDENCIES`,
  `WS23_CONTRACT`, `WS23_CI_INTEGRATION`
- `WS23_*` schema/version/notice/scope constants

Validators reject callback-like values without invoking them, return frozen
structured results and throw `TypeError` for unknown option keys.
