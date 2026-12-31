# WS31 — Owner review handoff (M6 hub #313, work thread #420)

Offline owner review handoff slice for M6. It packages the live WS29
integration QA evidence and WS30 independent adversarial review evidence into
one digest-bound handoff for owner review: registry/CLI/docs, preview and
generated customer-owned source examples, compatibility and performance
reports, external integrations requiring consent, feature-flag/rollback
procedure, production readiness blockers and the exact commit.

**No production, release or acceptance claim:** WS31 records no owner
acceptance, starts no pilot, deploys nothing, publishes nothing, calls no
provider, spends nothing, broadens no OAuth scope and does **not** edit
`distribution/release-matrix.json` (it only hashes the file read-only). It
proposes a separate owner-controlled disposable pilot and independent customer
acceptance only after owner signoff.

Owned globs: `packages/site-spec/src/ws31-write/**` and
`packages/site-spec/test/ws31-write/**`. Source files use `.js` ESM so the
frozen WS22 M4 source-file-count evidence stays byte-exact; `WS31_WIRING_PATCH`
in [`contract.js`](./contract.js) is proposed for the wiring stream. This slice
edits no shared file, package manifest, Worker, Wrangler config, route, D1
migration, docs index, CI workflow, release matrix or existing M4/M5/M6 entry.

## What the handoff contains

`runWs31Handoff()` executes the real offline entries and builds one handoff
JSON object with a SHA-256 `handoffDigest` over all content except the digest
field itself:

| Section | Live evidence |
| --- | --- |
| **Exact commit** | `git rev-parse HEAD` 40-character SHA, short SHA, commit timestamp, branch and worktree-clean flag, bound into the digest. `run` refuses a dirty checkout (tracked or untracked changes, in `--root` or in the checkout running the generator) with `dirty_worktree`, so commit first; validation and verification reject dirty evidence and stale/mismatched commits. |
| **Registry** | Live 35-variant / 18-family WS17 registry, frozen 14-module default registry, four WS18 vertical presets, WS19 route fixtures/page types, WS20 devices/breakpoints/limits, M0–M6 stream posture, CLI entry points and docs list. Registry digest is pinned separately. |
| **CLI/docs** | This README plus deterministic `renderWs31HandoffMarkdown()` output (`handoff.md`) and CLI usage/exit contract. |
| **WS29 evidence** | Full live `runWs29Integration()` result summarized: 15 groups, check counts, negative probe ids/counts, positive-control sink calls (`ws26-approved-export-valid`, `ws27-approved-export-valid` = 1 each), zero refusal side effects, zero fetch calls, preview/export SHA manifest comparison and full-report digest. |
| **WS30 evidence** | Live `auditApprovalBoundary()`, `auditUnavailableContact()` and `auditStandaloneArtifacts()` execution, plus WS14 tenant/account/owner probes (exact refusal codes, 0 provider writes) and duplicate-confirmation probes (second confirmation refused, 1 execution/write). Evidence digest recomputed by validation. |
| **Preview example** | Live WS25 manual brief → WS26 exact preview from the bundled fictional fixtures: route URLs, layout/preset/color mode/density, spec/plan/preview/manifest/content/build/identity digests, file paths, bytes, SHA-256 and exact HTML content. No AI is requested or used. |
| **Generated source example** | Live WS27 standalone source and static archives: archive SHA-256/bytes, exact sorted source allowlist entries with roles/hashes, static entries, zero-dependency package manifest, build script/config hashes, README hash, reproducible commands, clean minimal-environment rebuild and existing ZIP/publication contract checks. Fixture identity markers are checked absent from preview/source/static output. |
| **Compatibility report** | WS29 backwards-compatibility checks (legacy renderer, manual brief without AI, deterministic M5 pipeline, unchanged registries with no checkout/payment ids, default-disabled native adapter, unconfigured contact default, ZIP staging/publication shape) plus live WS23 contract-version, adapter-posture and rollback-plan evaluations. |
| **Performance report** | Local offline Node timings (WS29, WS30, registry, preview generation, source export) and deterministic size/file/assertion checks, plus validated recorded M4 loopback mobile Lighthouse evidence (`e05581a2…`, matrix `f9c3e565…`, 6/6 pages pass, target-met, loopback-only/simulated-throttling). Not production hosting performance. |
| **External integrations requiring consent** | Customer-owned contact form Worker (`customer-forms`, #88/#89 limits and `costApproved`/`privacyApproved`), owner-approved export sink, existing GitHub/Cloudflare publication, optional AI brief copy, existing toolkit services (domain/email/insights/SEO/preview access), customer AI chatbot, hosted OAuth onboarding. Every entry records `consentRequired:true`, `invokedByThisHandoff:false`, `providerCalls:false`, `externalSend:false`, `liveVerified:false`. |
| **Feature flags / rollback** | Native adapter `disabled`, contact `unconfigured`, optional AI `manual-only`, M6 slices `offline-only-not-production-wired`; no flag enabled by handoff. Rollback procedure confirms safe defaults, disables flags, reverts the wiring patch, removes only owned WS31 directories, verifies existing boundaries and matrix digest; no production/data/provider rollback required. |
| **Production readiness blockers** | Always-present honest blockers (`productionReady:false`): owner acceptance missing, production wiring absent, default-disabled adapter, contact live submission not wired, hosted OAuth not live-verified, independent customer acceptance missing, limited browser/axe evidence, M2/M4 owner approval pending, loopback-only performance evidence, unsigned archive provenance. |
| **Proposals** | Separate owner-controlled disposable pilot (`proposed-awaiting-owner-signoff`, `startsAutomatically:false`, `started:false`) and separate independent customer acceptance (`proposed-only-after-owner-signoff-and-pilot`, `requiresSeparateReleaseIssue:true`, `ownerPilotDoesNotCount:true`, `scheduled:false`). Neither starts automatically. |

## Bundle output (`--out <new-directory>`)

`run --out <new-directory>` writes only into a **brand-new** directory and
refuses an existing path without modifying it:

```text
handoff.json                  digest-bound handoff object
handoff.md                    deterministic Markdown owner review handoff
registry.json                 machine-readable owner review registry
reports/compatibility.json    compatibility report
reports/performance.json      performance report
examples/preview-manifest.json
examples/preview/<files>      exact preview HTML example files
examples/source/<files>       extracted customer-owned standalone source files
examples/site-source.zip      deterministic source archive
examples/site-static.zip      deterministic static archive
examples/example-manifest.json  hash manifest for every bundle artifact
```

The writer validates the handoff and proves the live preview/archive entries
match the handoff before creating the directory, so invalid or stale evidence
never leaves a partial output directory. `verify --out <bundle-dir>` (or
`verify --handoff <handoff.json>`) re-validates the digest, commit, matrix
digest, registry, manifest, rendered Markdown, preview bytes, extracted source
bytes and archive entries; any changed/stale/substituted artifact fails with
structured errors.

## API

Pure ESM (`index.js`, no Node built-ins):

- Contract constants: `WS31_SCHEMA`, `WS31_VERSION`, `WS31_SCOPE`,
  `WS31_DELIVERABLES`, `WS31_EXTERNAL_INTEGRATIONS`, `WS31_FEATURE_FLAGS`,
  `WS31_ROLLBACK_PROCEDURE`, `WS31_PRODUCTION_BLOCKERS`, `WS31_PILOT_PROPOSAL`,
  `WS31_INDEPENDENT_ACCEPTANCE_PROPOSAL`, `WS31_CONTRACT`, `WS31_WIRING_PATCH`,
  `WS31_CI_INTEGRATION` and related schemas/limits/errors.
- `buildWs31OwnerReviewRegistry()` — pure registry builder.
- `buildWs31CompatibilityReport(...)`, `buildWs31PerformanceReport(...)`.
- `buildWs31Handoff(...)`, `computeWs31HandoffDigest(handoff)`,
  `validateWs31Handoff(handoff, options)`,
  `renderWs31HandoffMarkdown(handoff)`.

Node-only:

- [`runner.js`](./runner.js) — `runWs31Handoff({ root?, outputDirectory? })`
  and `formatWs31HandoffSummary(handoff, options?)`.
- [`exporter.js`](./exporter.js) — `writeWs31HandoffBundle(...)`.
- [`verify.js`](./verify.js) — `verifyWs31Bundle({ directory, root?, ... })`.
- [`cli.js`](./cli.js) — offline `run` / `demo` / `verify` CLI.

## Commands

```sh
# Human summary of the live handoff (no files written)
node packages/site-spec/src/ws31-write/cli.js run --summary

# Write a brand-new owner review bundle directory
node packages/site-spec/src/ws31-write/cli.js run --out /tmp/ws31-owner-review

# Verify the exact bundle (digest, commit, matrix, examples, archives)
node packages/site-spec/src/ws31-write/cli.js verify --out /tmp/ws31-owner-review

# Verify a single handoff JSON file
node packages/site-spec/src/ws31-write/cli.js verify --handoff /tmp/ws31-owner-review/handoff.json

# WS31 tests
node --test packages/site-spec/test/ws31-write/*.test.mjs

# Evidence dependencies and repository regression
node --test packages/site-spec/test/ws30-independent/*.test.mjs
node --test packages/site-spec/test/ws29-integration/*.test.mjs
npm --prefix packages/site-spec test
npm test
npm run qa:distribution
```

CLI `run` prints the handoff JSON by default and exits 0 only when the
handoff is complete; `--summary` prints a concise text summary. Usage errors
and verification failures print structured JSON and exit 1. `verify` defaults
the expected commit to the repository's current `git rev-parse HEAD` and the
expected release-matrix digest to the live file's SHA-256; pass
`--expected-commit` to assert a specific commit.

## Wiring proposal

`WS31_WIRING_PATCH` in [`contract.js`](./contract.js) records the shared edits
for the wiring stream: re-export `./ws31-write/index.js` from
`packages/site-spec/src/index.mjs` (alongside WS29/WS30 M6 exports), add `./ws31`
export and `ws31` script in `packages/site-spec/package.json`, extend the `.js`
ESM allowlist in `packages/site-spec/src/ws10-independent/review.mjs`, update
`packages/site-spec/test/scaffold/skeleton.test.mjs` exact exports/scripts,
create `docs/M6_WEBSITE_WIRING.md` and `tests/m6-website-wiring-check.mjs`, and
rely on the existing site-spec CI job to discover
`packages/site-spec/test/ws31-write/*.test.mjs`. No dependency, workflow,
Worker, Wrangler, route, migration or release-matrix edit is proposed.

## Limitations

- This is an offline evidence handoff for owner review only; it is not owner
  acceptance, deployment, publication, live-service acceptance, WCAG
  certification or production performance evidence.
- Performance numbers are local Node in-process observations plus recorded M4
  loopback Lighthouse evidence, not hosted production measurements.
- Archive hashes prove byte consistency, not signed origin or single-use
  delivery.
- The proposed owner disposable pilot and independent customer acceptance do not
  start or schedule automatically; they require separate WS32 owner signoff,
  and independent customer acceptance requires a separate release issue.
- `distribution/release-matrix.json` is only read and hashed; no release claim
  or availability change is made.
