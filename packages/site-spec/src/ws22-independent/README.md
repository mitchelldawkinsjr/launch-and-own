# WS22 — Independent integration review, measured mobile performance and release handoff

Offline, zero-dependency pure-ESM review slice for milestone M4 (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work
thread [#383](https://github.com/mitchelldawkinsjr/launch-and-own/issues/383)).
It independently reviews the live WS17–WS21 integration (registry, dependency
loading, license/provenance, theme isolation, repeatability, deterministic
output and fixture coverage), validates measured mobile Lighthouse evidence
against recorded test conditions and exceptions, and assembles a digest-bound
release handoff that never self-approves.

It adds no route, Worker import, Wrangler key, binding, migration, runtime
dependency, release-matrix surface, provider call or second publishing stack.
It never records owner approval, deployment or live-service acceptance on the
owner's behalf: the handoff always stops at
`ready-for-owner-release-review` or `blocked`.

> Scope note: owned globs are `packages/site-spec/src/ws22-independent/**` and
> `packages/site-spec/test/ws22-independent/**`. Shared entry points, package
> metadata and CI remain owned by the wiring stream; `WS22_WIRING_PATCH` in
> `contract.mjs` was applied in
> [docs/M4_WEBSITE_WIRING.md](../../../../docs/M4_WEBSITE_WIRING.md) (`./ws22`
> export, `ws22` CLI script and `src/index.mjs` re-export). WS22 itself edited no
> shared wiring file.

## Contract and boundaries

- **Contract** (`contract.mjs`): `WS22_SCHEMA =
  "launch-and-own/ws22-independent"`, version 1, nine reviewed areas, six
  representative landing pages, fixed mobile targets (`Lighthouse >= 90`,
  `LCP <= 2500 ms`, `CLS <= 0.1`), recorded test conditions policy, limits and
  wiring patch.
- **Pure core** (`contract.mjs`, `shared.mjs`, `performance.mjs`, `review.mjs`,
  `handoff.mjs`, `index.mjs`) plus the pure sibling bridge `repository.mjs`: no
  Node built-ins, DOM globals, dynamic imports, network calls or callbacks.
- **Node adapters** (`cli.mjs`, `run-checks.mjs`) and the measurement runner
  under `test/ws22-independent/performance-qa.mjs` live outside the pure core.
- **Dependencies**: reuses live WS2/WS3/WS4/WS5/WS6/WS10/WS17/WS18/WS19/WS20/
  WS21 modules, fixtures, snapshots and evidence by reference. No external
  runtime dependencies, no build step and no package dependency changes.
  Lighthouse is invoked through ephemeral `npx` only by the opt-in measurement
  runner, not added as a project dependency.

## Independent integration review

`buildWs22Review({ snapshot, performanceReport })` composes nine areas from the
live sibling modules without copying or mutating them:

1. **registry** — WS17 reconciled 35-variant / 18-family registry, unique
   descriptors, typed props, deterministic order, machine-readable AI guide,
   current committed `registry.ws20.json`, and the frozen separate 14-variant
   WS5 default registry.
2. **dependencyLoading** — private ESM zero-runtime-dependency manifests with
   no workspaces, core module purity (no Node built-ins, DOM globals, dynamic
   imports or fetch), live sibling exports resolving, real WS18/WS19/WS20
   entry-point validation/composition with no missing dependencies, and full
   WS20 preview bundle validation.
3. **licenseProvenance** — live WS10 license/lockfile/package/vendor review,
   owned CSS-only artwork with recomputed provenance digests, reserved
   `.example` emails, fictional demo data, no external URLs or unsupported
   licensing claims, no scope-key leaks or private key material.
4. **themeIsolation** — every page and all 70 isolated module previews confine
   tokens and selectors to derived `lo-<12 hex>` scopes, unique site root scopes
   with no cross-site collisions, 63 frozen theme tokens, and a validated brand
   override probe that stays local without mutating the default preview or other
   sites.
5. **repeatability** — independent recomposition of the full preview and of each
   bundled site/spec yields identical digests, files and bytes; composing an
   edited spec never mutates shared registries or later bundled output.
6. **deterministicOutput** — exact pinned 108-file preview shape, recomputed
   SHA-256 digests and byte counts, bound config/catalog/registry digests,
   committed WS20 snapshots matching live output, page/route bindings, no
   volatile UUIDs/absolute paths/loopback URLs and no executable markup.
7. **fixtureCoverage** — four distinct editable industry fixtures covering all
   35 variants with distinct directions/brands/accents and accessible primary
   CTA; multi-page/single-page WS19 fixtures covering all seven page types,
   collection routes, breadcrumbs, module reuse and repeat-on-page; all 70 WS17
   fixture cases, fixture paths and 588 rendered internal links.
8. **visualAccessibilityGate** — committed WS21 browser report (282/282 audits,
   zero axe-core WCAG 2.2 AA violations, no certification claim) and independent
   vision-capable visual review accepted at the exact live measured catalog
   revision and matrix digest.
9. **performance** — committed mobile performance evidence validated against
   recorded test conditions, live page SHA-256 bindings and recomputed target
   checks/exceptions.

`validateWs22ReviewReport(review, options)` recomputes summary counts, area
states, the exact catalog revision/matrix digest, the independent reviewer
identity and the `reviewDigest`, refusing stale, substituted, tampered,
callback-bearing or unknown-option evidence before any work.

## Measured mobile performance

`test/ws22-independent/performance-qa.mjs` composes the live WS20 preview,
serves it read-only from a loopback-only (`127.0.0.1`) temporary directory with
`cache-control: no-store`, and runs Lighthouse (default `13.9.1` via ephemeral
`npx`, not a dependency) against playwright's cached Chromium on the six
representative landing pages:

- `industry-nonprofit:index` (`/`), `industry-home-services:index` (`/`),
  `industry-wellness-creator:index` (`/`), `industry-professional-services:index`
  (`/`), `site-multi-page-fieldnote:home` (`/`), `site-single-page-signal:home`
  (`/`).

Recorded test conditions policy (`WS22_PERFORMANCE_CONDITIONS_POLICY`):
Lighthouse mobile form factor, screen emulation 412×823 @ 1.75 (`mobile:
true`, Moto G Power profile), simulated throttling at 150 ms RTT / 1638.4 Kbps
/ 4× CPU slowdown, `runsPerPage: 1`, loopback HTTP server with `no-store`.
Targets: Lighthouse performance ≥ 90, LCP ≤ 2.5 s, CLS ≤ 0.1.

`validateWs22PerformanceReport(report, options)` recomputes median run metrics,
target checks, per-page status and exceptions from measured values. A page
with any missed target becomes `exception` with explicit measured/threshold
records; a page without a completed measurement becomes `unmeasured` with a
matching `measurement` exception and never claims metrics or a pass. Forged
passes, tampered metrics, stale page digests/catalog revisions, wrong
conditions and measured-without-tool claims are refused.

Run it from the repository root (after `npm ci`, with `CHROME_PATH` set or
Playwright Chromium installed):

```sh
node packages/site-spec/test/ws22-independent/performance-qa.mjs
# optional: --evidence-dir <dir> --runs <1-3> --lighthouse-version <semver>
```

## Committed evidence and current measured result

Evidence lives in `packages/site-spec/test/ws22-independent/evidence/`:

- `performance-report.json` — measured mobile Lighthouse report with recorded
  test conditions, per-page runs/metrics, recomputed checks/exceptions and
  `performanceDigest`.
- `review-report.json` — independent nine-area review report and `reviewDigest`.
- `release-handoff.json` / `release-handoff.md` — digest-bound release handoff
  ready for owner release review, with accepted catalog revision, verified
  areas, performance table, limitations, wiring steps, commands and owner
  checklist.

Measured run recorded 2026-12-31T04:01:52.105Z on darwin arm64 24.3.0
(Node v24.21.0, Apple M1 Max), Lighthouse 13.9.1 mobile,
`--form-factor=mobile --throttling-method=simulate`, 412×823 @ 1.75, simulated
150 ms RTT / 1638.4 Kbps / 4× CPU, one run per page against the loopback
`127.0.0.1` static preview with `cache-control: no-store`. Chromium 159 headless
was launched via Playwright's cached Chrome for Testing; network UA reported by
Lighthouse is the Moto G Power mobile emulation profile. Command recorded in the
report:

```sh
node packages/site-spec/test/ws22-independent/performance-qa.mjs
```

| Representative landing page | Lighthouse | LCP | CLS | TBT | Bytes | Status |
| --- | --- | --- | --- | --- | --- | --- |
| `industry-nonprofit:index` | 100 | 771.46 ms | 0 | 0 ms | 28938 | pass |
| `industry-home-services:index` | 100 | 756.75 ms | 0 | 45 ms | 29476 | pass |
| `industry-wellness-creator:index` | 100 | 757.19 ms | 0 | 59 ms | 28331 | pass |
| `industry-professional-services:index` | 100 | 752.84 ms | 0 | 0 ms | 29591 | pass |
| `site-multi-page-fieldnote:home` | 100 | 784.66 ms | 0 | 0 ms | 20758 | pass |
| `site-single-page-signal:home` | 100 | 764.7 ms | 0 | 0 ms | 29825 | pass |

Result: **target met** — 6/6 pages pass, 0 measured exceptions, 0 unmeasured
pages (`performanceDigest:
526a0eb7106249abb2480c807e1a7b8a49f7765822899eda9ebe1e991c5b15fe`). These are
loopback-lab measurements under simulated throttling for the bundled offline
demos, not production hosting, a CDN or a physical-device guarantee. The runner
records explicit `unmeasured` exceptions when Chromium/Lighthouse is unavailable
rather than claiming metrics.

Independent integration review: 9/9 areas pass, 27/27 checks, 0 failed
(`reviewDigest:
70f1a3bafd06e227ede797bf00e3295abb0b54ecd805f397c90455b2eec458fc`). WS21 visual
and accessibility gate is `accepted` at the exact measured revision.

Accepted catalog revision (exact, bound by review and handoff):

| Field | Digest |
| --- | --- |
| WS17 registry | `91d372772d133fe2024ee94f76375ee9973407e0d7d43d44bf560d294ecef405` |
| WS17 catalog | `5e68de7b08a72a2fad7c626e4cad143c035d0d4406c99c31f3a23ed6b0c355b5` |
| WS20 catalog | `91b9a449403e45eb244dbf74ded8098994a0c11eba41d81b377201c0375d487c` |
| WS20 config | `4337890a9f333d33ebbdd253bfeec514ad460928fed710259c01904abb4f8dbc` |
| WS20 registry (`registry.json` SHA-256) | `18fd91e5f55c489480be690176d68ce4d6552583917f22335fd6917b436ecb20` |
| WS20 preview | `60ce5c836d867ea55e90b2bda1d6db55dae0dc253501386aa17026e37900d1f2` |
| WS21 matrix | `b1bee8b5e968b2bb` |

Catalog size is 35 variants / 18 families across six bundled examples
(`industry-nonprofit`, `industry-home-services`, `industry-wellness-creator`,
`industry-professional-services`, `site-multi-page-fieldnote`,
`site-single-page-signal`). Release handoff status is
`ready-for-owner-release-review` (`handoffDigest:
b89012c42cbe88b3636fe8fface4d724213dac3e441a4548e10f1f623e831f48`,
self-approved `false`, owner release approval required `true`, acceptance
recorded `false`).

## Release handoff

`buildWs22ReleaseHandoff({ review, performanceReport })` packages:

- exact **accepted catalog revision** (only when ready): WS17 registry/catalog
  digests, WS20 catalog/config/registry/preview digests, catalog counts, six
  bundled site ids and 375/768/1440 device widths;
- independent reviewer identity and the nine reviewed area results;
- WS21 visual/accessibility gate status and exact revision;
- measured performance summary, per-page table and recorded exceptions;
- explicit limitations (offline bundled demos, loopback-lab measurement not
  production hosting, axe/visual evidence not WCAG certification, disabled
  asset pipeline, honest unavailable contact form, no owner approval);
- integration steps for the wiring stream, reproduce/verify commands and the
  owner release checklist.

`handoff.status` is `ready-for-owner-release-review` only when the review passes
all checks, the WS21 gate is accepted and performance has no exceptions;
otherwise it is `blocked` with concrete blockers and no accepted revision.
`selfApproved` is always `false`, `ownerReleaseApprovalRequired` is always
`true` and `acceptanceRecorded` is always `false`.
`validateWs22ReleaseHandoff(handoff, options)` recomputes readiness, blockers,
accepted revision and `handoffDigest` and refuses self-approval, acceptance
claims, stale revisions, tampered digests and unknown options.

## CLI and commands

```sh
# Offline static independent review against committed performance evidence
node packages/site-spec/src/ws22-independent/cli.mjs review
node packages/site-spec/src/ws22-independent/cli.mjs review --json

# Verify committed performance/review/handoff evidence freshness against live output
node packages/site-spec/src/ws22-independent/cli.mjs verify
node packages/site-spec/src/ws22-independent/cli.mjs gate

# Measure mobile performance (writes evidence/performance-report.json)
node packages/site-spec/src/ws22-independent/cli.mjs performance

# Build/print the release handoff (optionally write JSON + Markdown to a directory)
node packages/site-spec/src/ws22-independent/cli.mjs handoff --out <dir>

# Record applicable existing/new CI commands locally
node packages/site-spec/src/ws22-independent/cli.mjs ci --out <file>

# Tests (also discovered by the existing site-spec CI job)
node --test packages/site-spec/test/ws22-independent/*.test.mjs
npm --prefix packages/site-spec test
npm test
npm run qa:distribution
```

The review, CLI test/verify/gate/handoff commands run offline without installing
dependencies. `performance` and `ci` are opt-in and execute their measurement
or commands only when explicitly invoked. A green review, measured loopback
performance and a ready handoff are independent offline evidence, not owner
release approval, deployment or live-service acceptance.

## Pure API

- `buildWs22LandingPages`, `summarizePerformanceRuns`,
  `computePerformanceChecks`, `computePerformanceExceptions`,
  `buildWs22PerformanceSummary`, `computeWs22PerformanceDigest`,
  `validateWs22PerformanceReport`, `formatWs22PerformanceSummary`
- `evaluateRegistryArea`, `evaluateDependencyArea`,
  `evaluateLicenseProvenanceArea`, `evaluateThemeIsolationArea`,
  `evaluateRepeatabilityArea`, `evaluateDeterministicOutputArea`,
  `evaluateFixtureCoverageArea`, `evaluateWs21Gate`,
  `evaluatePerformanceArea`, `computeWs22ReviewDigest`, `buildWs22Review`,
  `validateWs22ReviewReport`, `formatWs22ReviewSummary`
- `WS22_HANDOFF_LIMITATIONS`, `WS22_HANDOFF_COMMANDS`,
  `computeWs22HandoffDigest`, `buildWs22ReleaseHandoff`,
  `validateWs22ReleaseHandoff`, `renderWs22ReleaseHandoffMarkdown`
- `WS22_*` schema/version/notice/target/policy/contract/dependency/wiring/CI
  constants and `digestText`

Validators return frozen structured results and throw `TypeError` for unknown
option keys before doing work or invoking callbacks.
