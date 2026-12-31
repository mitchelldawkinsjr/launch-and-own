# M6 independent integration QA and release acceptance wiring — indexes, CI, app config and migrations

**Status: wired offline; WS29–WS32 suites run through the existing `site-spec` CI entry point and the wiring guard runs through root `npm test`. M6 packages an offline integration QA harness, an independent adversarial review, an owner review handoff and an owner acceptance gate. It adds no production route, Worker import, Wrangler key/binding, D1 migration, runtime dependency, npm workspace, provider call, spend, OAuth scope change, pilot start, release issue creation, deployment, publication or release-matrix change. No owner acceptance or production release is claimed.** This record is `M6_WEBSITE_WIRING.md`.
Wired 2026-12-31 for the M6 website-architecture milestone (independent integration QA and release acceptance — no deployment; hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work thread
[#422](https://github.com/mitchelldawkinsjr/launch-and-own/issues/422), streams
[WS29 README](../packages/site-spec/src/ws29-integration/README.md),
[WS30 README](../packages/site-spec/src/ws30-independent/README.md),
[WS31 README](../packages/site-spec/src/ws31-write/README.md) and
[WS32 README](../packages/site-spec/src/ws32-owner/README.md)).

This stream links the four M6 implementation slices (WS29–WS32) into the shared package entry,
package manifest, documentation indexes and the existing CI entry points. It adds no route, Worker
import, Wrangler key or binding change, D1 migration, runtime dependency, npm workspace, provider
call, spend, OAuth scope change or release-matrix surface. Existing bindings and configuration
values stay unchanged; onboarding, manual one-page, AI draft, ZIP import, exporter, preview,
publication and earlier M0–M5 slice behavior are unchanged. A green offline test suite is not
owner approval, owner acceptance, deployment, publication or live-service acceptance.

## 1. Wired surfaces at a glance

| Stream | Module README | Pure index entry point | Tests | Verification command | Status |
| --- | --- | --- | --- | --- | --- |
| WS29 — integration QA for four vertical presets, one-page/multi-page routes, output integrity and backwards compatibility | [ws29-integration/README.md](../packages/site-spec/src/ws29-integration/README.md) | [packages/site-spec/src/ws29-integration/index.js](../packages/site-spec/src/ws29-integration/index.js) | [test/ws29-integration/](../packages/site-spec/test/ws29-integration/) | `node --test packages/site-spec/test/ws29-integration/*.test.mjs` | Implemented offline slice; 15 integration groups over live WS18/WS19 and WS23–WS28 entries, preview/export SHA manifest equality, clean minimal-environment standalone build, malformed config/asset/ZIP/URL and stale-approval refusals, no checkout/form-send claim; real-browser keyboard/layout spec [tests/ws29-browser.spec.mjs](../tests/ws29-browser.spec.mjs) runs through the existing `npm run test:browser` workflow; no deployment, publication, provider call or form send |
| WS30 — independent adversarial review of guardrails | [ws30-independent/README.md](../packages/site-spec/src/ws30-independent/README.md) | [packages/site-spec/src/ws30-independent/review.js](../packages/site-spec/src/ws30-independent/review.js) | [test/ws30-independent/](../packages/site-spec/test/ws30-independent/) | `node --test packages/site-spec/test/ws30-independent/*.test.mjs` | Implemented offline adversarial review; tenant/account/owner substitution refusals with zero writes, stale/substituted approval refusals with zero sink calls, archive privacy and provenance, unavailable contact refusal, duplicate confirmation/replay refusals; Node-only review module reused read-only by tests and WS31; honest limits recorded (no single-use export ledger, hashes prove consistency not signed origin) |
| WS31 — owner review handoff | [ws31-write/README.md](../packages/site-spec/src/ws31-write/README.md) | [packages/site-spec/src/ws31-write/index.js](../packages/site-spec/src/ws31-write/index.js) | [test/ws31-write/](../packages/site-spec/test/ws31-write/) | `node --test packages/site-spec/test/ws31-write/*.test.mjs` | Implemented offline handoff; exact clean-commit binding, live registry/CLI/docs, preview and generated source examples, compatibility and local performance reports, external integrations requiring consent, feature-flag/rollback procedure, production readiness blockers, proposed pilot/customer acceptance not started; writes only into a brand-new output directory and hashes the release matrix read-only |
| WS32 — owner acceptance gate | [ws32-owner/README.md](../packages/site-spec/src/ws32-owner/README.md) | [packages/site-spec/src/ws32-owner/index.js](../packages/site-spec/src/ws32-owner/index.js) | [test/ws32-owner/](../packages/site-spec/test/ws32-owner/) | `node --test packages/site-spec/test/ws32-owner/*.test.mjs` | Implemented offline gate; reviews exact WS31 artifact and original M0–M4 designs, confirms customer ownership and rollback, records a separate owner-supplied decision bound to exact commit/handoff/review digests, drafts a separate release issue only when an approved decision explicitly requests it; never auto-promotes, deploys, publishes, provisions, spends, broadens OAuth scopes, starts a pilot or edits the release matrix |
| Wiring guard | [packages/site-spec/README.md](../packages/site-spec/README.md) | [packages/site-spec/src/index.mjs](../packages/site-spec/src/index.mjs) | [tests/m6-website-wiring-check.mjs](../tests/m6-website-wiring-check.mjs) | `node --test tests/m6-website-wiring-check.mjs` | Wired into existing root `npm test` / CI |

The package command `npm --prefix packages/site-spec test` runs every `test/**/*.test.mjs` suite
with `node --test`, and the existing `site-spec` job in
[.github/workflows/test.yml](../.github/workflows/test.yml) runs both `npm start` and `npm test`
from `packages/site-spec` with no install step. That discovers `test/ws29-integration/` through
`test/ws32-owner/` alongside the M2–M5 suites. The existing browser job in
[.github/workflows/onboarding-browser.yml](../.github/workflows/onboarding-browser.yml) runs
`npm run test:browser`; [playwright.config.mjs](../playwright.config.mjs) uses `testDir: './tests'`
so it discovers [tests/ws29-browser.spec.mjs](../tests/ws29-browser.spec.mjs) alongside the WS6
browser spec without a workflow change. Root `npm test` discovers this stream's wiring guard
through the existing `tests/*-check.mjs` glob; no workflow or root script edit is required.

## 2. M6 contract and offline evidence notes

- **WS29 integration QA:** the pure core ([contract.js](../packages/site-spec/src/ws29-integration/contract.js),
  [verify.js](../packages/site-spec/src/ws29-integration/verify.js),
  [negatives.js](../packages/site-spec/src/ws29-integration/negatives.js),
  [index.js](../packages/site-spec/src/ws29-integration/index.js)) stays free of Node built-ins,
  while Node-only [runner.js](../packages/site-spec/src/ws29-integration/runner.js) and
  [cli.js](../packages/site-spec/src/ws29-integration/cli.js) execute the offline harness. It
  composes the four bundled WS18 vertical fixtures
  ([industry-nonprofit.json](../packages/site-spec/src/ws18-industry/fixtures/industry-nonprofit.json),
  [industry-home-services.json](../packages/site-spec/src/ws18-industry/fixtures/industry-home-services.json),
  [industry-wellness-creator.json](../packages/site-spec/src/ws18-industry/fixtures/industry-wellness-creator.json),
  [industry-professional-services.json](../packages/site-spec/src/ws18-industry/fixtures/industry-professional-services.json)),
  a derived repeated-module preset, both WS19 route fixtures
  ([multi-page-fieldnote.json](../packages/site-spec/src/ws19-multi/fixtures/multi-page-fieldnote.json),
  [single-page-signal.json](../packages/site-spec/src/ws19-multi/fixtures/single-page-signal.json))
  and the bundled M5 fixtures
  ([sample-brief.json](../packages/site-spec/src/ws25-approved/fixtures/sample-brief.json),
  [host.json](../packages/site-spec/src/ws27-standalone/fixtures/host.json),
  [sample-config.json](../packages/site-spec/src/ws28-contact/fixtures/sample-config.json),
  [sample-fields.json](../packages/site-spec/src/ws28-contact/fixtures/sample-fields.json),
  [sample-demo-config.json](../packages/site-spec/src/ws28-contact/fixtures/sample-demo-config.json)).
  Clean builds run only in brand-new temp directories with a minimal `PATH`-only environment and no
  central services. The browser spec
  ([tests/ws29-browser.spec.mjs](../tests/ws29-browser.spec.mjs) with
  [browser-check.mjs](../packages/site-spec/test/ws29-integration/browser-check.mjs)) checks
  keyboard/layout at 375/1440px; the dependency-free `site-spec` job runs only the static inert
  refusal in [browser.test.mjs](../packages/site-spec/test/ws29-integration/browser.test.mjs).
- **WS30 adversarial review:** [review.js](../packages/site-spec/src/ws30-independent/review.js)
  is a Node-only review module (Node built-ins plus the live WS29 runner, WS26/WS27 exports,
  WS28 contact states and the WS14 probes in
  [assert-probes.mjs](../tests/ws14-security/assert-probes.mjs)). It is exposed only through the
  `./ws30` package export, not the shared entry, so the root entry's static graph loads no Node
  built-in; the M6 wiring guard enforces both. Import `auditApprovalBoundary`,
  `auditUnavailableContact` and `auditStandaloneArtifacts` from `./ws30`. Tests
  [review.test.mjs](../packages/site-spec/test/ws30-independent/review.test.mjs) exercise
  authenticated success with one sink call per positive control, zero sink/provider writes for
  every refusal, substituted tenant/account/owner evidence, archive privacy/pruning and duplicate
  confirmation/replay. It does not claim a single-use export ledger, signed archive origin or live
  provider acceptance.
- **WS31 owner review handoff:** [contract.js](../packages/site-spec/src/ws31-write/contract.js),
  [registry.js](../packages/site-spec/src/ws31-write/registry.js),
  [reports.js](../packages/site-spec/src/ws31-write/reports.js),
  [handoff.js](../packages/site-spec/src/ws31-write/handoff.js) and
  [index.js](../packages/site-spec/src/ws31-write/index.js) are pure ESM; Node-only
  [runner.js](../packages/site-spec/src/ws31-write/runner.js),
  [exporter.js](../packages/site-spec/src/ws31-write/exporter.js),
  [verify.js](../packages/site-spec/src/ws31-write/verify.js) and
  [cli.js](../packages/site-spec/src/ws31-write/cli.js) gather evidence, write a brand-new bundle
  directory only and verify it. `run --summary` refuses a dirty worktree so the exact commit is
  honest; generated bundles contain `handoff.json`, `handoff.md`, `registry.json`,
  `reports/compatibility.json`, `reports/performance.json`, `examples/preview*/`,
  `examples/source/`, `examples/site-source.zip`, `examples/site-static.zip` and
  `examples/example-manifest.json`. `distribution/release-matrix.json` is hashed read-only and
  never edited; proposed owner disposable pilot and independent customer acceptance do not start or
  schedule automatically.
- **WS32 owner acceptance gate:** [contract.js](../packages/site-spec/src/ws32-owner/contract.js),
  [design-review.js](../packages/site-spec/src/ws32-owner/design-review.js),
  [ownership.js](../packages/site-spec/src/ws32-owner/ownership.js),
  [rollback.js](../packages/site-spec/src/ws32-owner/rollback.js),
  [gate.js](../packages/site-spec/src/ws32-owner/gate.js) and
  [index.js](../packages/site-spec/src/ws32-owner/index.js) are pure ESM; Node-only
  [runner.js](../packages/site-spec/src/ws32-owner/runner.js),
  [recorder.js](../packages/site-spec/src/ws32-owner/recorder.js),
  [verify.js](../packages/site-spec/src/ws32-owner/verify.js) and
  [cli.js](../packages/site-spec/src/ws32-owner/cli.js) review/record/verify exact artifacts.
  An owner decision is a separate owner-supplied JSON record; WS32 never fabricates one. Every
  review and decision record keeps `autoPromoted`, `deployed`, `published`, `provisioned`,
  `providerCalls`, `spend`, `oauthScopesBroadened`, `oauthScopeChanges`, `pilotStarted`,
  `releaseMatrixChanged`, `releaseIssueCreated`, `productionWired`,
  `filesWrittenOutsideNewOutputDirectory` and `existingFilesModified` false. Even an approved
  decision records offline acceptance of the exact reviewed artifact only; a separate release
  issue is merely drafted locally and requires manual owner filing.

## 3. Index, router, app config and migration map

"Added: none" means the surface does not apply to that stream. A reused entry is an existing file
the stream reads, references or extends without replacing its existing values. All four slices are
offline ESM library/CLI surfaces; none registers a routed mount or adds a migration.

| Stream | Index added / reused | Router added / reused | App config added / reused | Migration added / reused |
| --- | --- | --- | --- | --- |
| WS29 | Added [ws29-integration/index.js](../packages/site-spec/src/ws29-integration/index.js), its [README.md](../packages/site-spec/src/ws29-integration/README.md), [contract.js](../packages/site-spec/src/ws29-integration/contract.js), [verify.js](../packages/site-spec/src/ws29-integration/verify.js), [negatives.js](../packages/site-spec/src/ws29-integration/negatives.js), Node-only [runner.js](../packages/site-spec/src/ws29-integration/runner.js)/[cli.js](../packages/site-spec/src/ws29-integration/cli.js), tests under [test/ws29-integration/](../packages/site-spec/test/ws29-integration/) and [tests/ws29-browser.spec.mjs](../tests/ws29-browser.spec.mjs); re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws29`. Reuses WS18/WS19 bundles and fixtures, WS23–WS28 entries, frozen M0 contracts, WS14 probes and the existing WS27 clean build/publication shape read-only. | Added: none. No hosted route or mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. The optional Chromium spec checks generated pages in a test browser, not an app route. | Added: none to hosting config. Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws29` export, `ws29` CLI script, zero dependencies) and unchanged [config.mjs](../packages/site-spec/config.mjs); WS29 expectations are offline library/test inputs, not Wrangler vars or bindings. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged; no D1 migration is added. |
| WS30 | Added Node-only [ws30-independent/review.js](../packages/site-spec/src/ws30-independent/review.js), [README.md](../packages/site-spec/src/ws30-independent/README.md) and [test/ws30-independent/review.test.mjs](../packages/site-spec/test/ws30-independent/review.test.mjs); mapped as `./ws30` without a CLI script and deliberately not re-exported from [src/index.mjs](../packages/site-spec/src/index.mjs). Reuses [ws29-integration/runner.js](../packages/site-spec/src/ws29-integration/runner.js), WS25/WS26/WS27 exports and repository/exporter adapters, WS28 contact states, WS23/WS24 gates, [tests/ws14-security/assert-probes.mjs](../tests/ws14-security/assert-probes.mjs) and the existing onboarding test suites read-only. | Added: none. No hosted route or mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. WS30 exposes offline review functions only. | Added: none to hosting config. Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws30` export only; no `ws30` script) and unchanged [config.mjs](../packages/site-spec/config.mjs); probes are test fixtures, not runtime configuration. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged; no migration or migration runner added. |
| WS31 | Added [ws31-write/index.js](../packages/site-spec/src/ws31-write/index.js), its [README.md](../packages/site-spec/src/ws31-write/README.md), [contract.js](../packages/site-spec/src/ws31-write/contract.js), [registry.js](../packages/site-spec/src/ws31-write/registry.js), [reports.js](../packages/site-spec/src/ws31-write/reports.js), [handoff.js](../packages/site-spec/src/ws31-write/handoff.js), Node-only [runner.js](../packages/site-spec/src/ws31-write/runner.js)/[exporter.js](../packages/site-spec/src/ws31-write/exporter.js)/[verify.js](../packages/site-spec/src/ws31-write/verify.js)/[cli.js](../packages/site-spec/src/ws31-write/cli.js) and tests under [test/ws31-write/](../packages/site-spec/test/ws31-write/); re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws31`. Reuses [WS29 contract](../packages/site-spec/src/ws29-integration/contract.js), [WS27 contract](../packages/site-spec/src/ws27-standalone/contract.js), [WS22 evidence](../packages/site-spec/src/ws22-independent/contract.mjs), WS23 adapter/rollback and frozen M0 contracts read-only. | Added: none. No hosted route or mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. The Node-only exporter writes only into a brand-new local directory; no network listener or route is added. | Added: none to hosting config. Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws31` export, `ws31` CLI script) and unchanged [config.mjs](../packages/site-spec/config.mjs); generated `handoff.json`, reports and example manifests are offline output data, not runtime app configuration. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged. |
| WS32 | Added [ws32-owner/index.js](../packages/site-spec/src/ws32-owner/index.js), its [README.md](../packages/site-spec/src/ws32-owner/README.md), [contract.js](../packages/site-spec/src/ws32-owner/contract.js), [design-review.js](../packages/site-spec/src/ws32-owner/design-review.js), [ownership.js](../packages/site-spec/src/ws32-owner/ownership.js), [rollback.js](../packages/site-spec/src/ws32-owner/rollback.js), [gate.js](../packages/site-spec/src/ws32-owner/gate.js), Node-only [runner.js](../packages/site-spec/src/ws32-owner/runner.js)/[recorder.js](../packages/site-spec/src/ws32-owner/recorder.js)/[verify.js](../packages/site-spec/src/ws32-owner/verify.js)/[cli.js](../packages/site-spec/src/ws32-owner/cli.js) and tests under [test/ws32-owner/](../packages/site-spec/test/ws32-owner/); re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws32`. Reuses [WS31 handoff](../packages/site-spec/src/ws31-write/index.js), [WS31 verifier](../packages/site-spec/src/ws31-write/verify.js), WS2/WS4/WS11/WS17/WS18/WS19, WS22/WS23 contracts, WS27 contracts and frozen M0 contracts read-only. | Added: none. No hosted route or mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. Review/record/verify functions are offline library/CLI surfaces. | Added: none to hosting config. Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws32` export, `ws32` CLI script) and unchanged [config.mjs](../packages/site-spec/config.mjs); the owner decision JSON is supplied by the owner, not app configuration or a Wrangler secret. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged; no decision or acceptance record is committed as a migration. |

Reused slice entry points and fixtures that need no edits (imported or referenced by link rather
than copied):
[ws5-implement/index.mjs](../packages/site-spec/src/ws5-implement/index.mjs),
[ws6-implement/index.mjs](../packages/site-spec/src/ws6-implement/index.mjs),
[ws17-registry/index.mjs](../packages/site-spec/src/ws17-registry/index.mjs),
[ws18-industry/index.mjs](../packages/site-spec/src/ws18-industry/index.mjs),
[ws19-multi/index.mjs](../packages/site-spec/src/ws19-multi/index.mjs),
[ws20-local/index.mjs](../packages/site-spec/src/ws20-local/index.mjs),
[ws22-independent/contract.mjs](../packages/site-spec/src/ws22-independent/contract.mjs),
[ws23-verify/index.js](../packages/site-spec/src/ws23-verify/index.js),
[ws24-security/index.js](../packages/site-spec/src/ws24-security/index.js),
[ws25-approved/index.js](../packages/site-spec/src/ws25-approved/index.js),
[ws26-deterministic/index.js](../packages/site-spec/src/ws26-deterministic/index.js),
[ws27-standalone/index.js](../packages/site-spec/src/ws27-standalone/index.js),
[ws27-standalone/repository.js](../packages/site-spec/src/ws27-standalone/repository.js),
[ws27-standalone/exporter.js](../packages/site-spec/src/ws27-standalone/exporter.js),
[ws28-contact/index.js](../packages/site-spec/src/ws28-contact/index.js),
[ws10-independent/review.mjs](../packages/site-spec/src/ws10-independent/review.mjs),
[design-system/index.mjs](../packages/site-spec/design-system/index.mjs) and the unchanged
[design-system README](../packages/site-spec/design-system/README.md). Bundled fixtures reused
read-only by WS29:
[industry-nonprofit.json](../packages/site-spec/src/ws18-industry/fixtures/industry-nonprofit.json),
[industry-home-services.json](../packages/site-spec/src/ws18-industry/fixtures/industry-home-services.json),
[industry-wellness-creator.json](../packages/site-spec/src/ws18-industry/fixtures/industry-wellness-creator.json),
[industry-professional-services.json](../packages/site-spec/src/ws18-industry/fixtures/industry-professional-services.json),
[multi-page-fieldnote.json](../packages/site-spec/src/ws19-multi/fixtures/multi-page-fieldnote.json),
[single-page-signal.json](../packages/site-spec/src/ws19-multi/fixtures/single-page-signal.json),
[sample-brief.json](../packages/site-spec/src/ws25-approved/fixtures/sample-brief.json),
[host.json](../packages/site-spec/src/ws27-standalone/fixtures/host.json),
[sample-config.json](../packages/site-spec/src/ws28-contact/fixtures/sample-config.json),
[sample-fields.json](../packages/site-spec/src/ws28-contact/fixtures/sample-fields.json) and
[sample-demo-config.json](../packages/site-spec/src/ws28-contact/fixtures/sample-demo-config.json).
WS30/WS31 reuse the existing tenant/replay probes at
[tests/ws14-security/assert-probes.mjs](../tests/ws14-security/assert-probes.mjs).

## 4. Wiring changes applied

- [packages/site-spec/src/index.mjs](../packages/site-spec/src/index.mjs) re-exports three M6
  slice entry points after the existing M5 exports: `ws29-integration/index.js`,
  `ws31-write/index.js` and `ws32-owner/index.js`. The Node-only
  `ws30-independent/review.js` stays on the `./ws30` subpath.
- [packages/site-spec/package.json](../packages/site-spec/package.json) adds `./ws29`–`./ws32`
  exports and `ws29`, `ws31` and `ws32` scripts while staying private, zero-dependency ESM with
  `start`/`test` unchanged. WS30 has no CLI script; its `./ws30` export points at
  `./src/ws30-independent/review.js`. Node-only adapters of WS29/WS31/WS32 stay outside their pure
  re-exports.
- [packages/site-spec/src/ws10-independent/review.mjs](../packages/site-spec/src/ws10-independent/review.mjs)
  extends its core import allowlist with the wired `.js` sibling patterns for `ws29-integration`,
  `ws30-independent`, `ws31-write` and `ws32-owner` without weakening unknown-import refusal.
- [packages/site-spec/test/scaffold/skeleton.test.mjs](../packages/site-spec/test/scaffold/skeleton.test.mjs)
  asserts the wired M6 exports, scripts (including no `ws30` script) and representative entry
  points.
- [packages/site-spec/README.md](../packages/site-spec/README.md),
  [packages/site-spec/src/README.md](../packages/site-spec/src/README.md),
  [packages/site-spec/test/README.md](../packages/site-spec/test/README.md),
  [README.md](../README.md), [AGENTS.md](../AGENTS.md) and [docs/README.md](README.md) link the
  M6 slices, wiring record, wiring check and verification commands.
- No M6 path aliases are needed: WS29–WS32 deliver their canonical `ws29-integration`,
  `ws30-independent`, `ws31-write` and `ws32-owner` directories directly.

## 5. Existing files that need no edits

| Existing path | Why no edit is required |
| --- | --- |
| [.github/workflows/test.yml](../.github/workflows/test.yml) | Existing `site-spec` job already runs `npm start` and `npm test` (`node --test`) in `packages/site-spec`, which discovers all `test/ws29-integration/` through `test/ws32-owner/` suites. Existing product job still runs `npm test`, `npm run qa:distribution`, `npm run preflight:onboarding` and `node --check onboarding/worker.mjs`; root `tests/*-check.mjs` discovers the M6 wiring guard. No install step, job or workflow change. |
| [.github/workflows/onboarding-browser.yml](../.github/workflows/onboarding-browser.yml) and [playwright.config.mjs](../playwright.config.mjs) | Existing browser job runs `npm run test:browser`; the Playwright config scans `tests/` so `tests/ws29-browser.spec.mjs` is discovered with the WS6 browser spec. No workflow, dependency or config change. |
| [package.json](../package.json) and [package-lock.json](../package-lock.json) | Root scripts, devDependencies and lockfile stay unchanged; `tests/*-check.mjs` already discovers the M6 wiring guard and no dependency or workspace is added. |
| [packages/site-spec/index.mjs](../packages/site-spec/index.mjs) | Top-level entry re-exports `src/index.mjs` and the existing design-system slice, so it automatically exposes the WS29, WS31 and WS32 slices; WS30 is available at `./ws30`. |
| [packages/site-spec/config.mjs](../packages/site-spec/config.mjs), [packages/site-spec/src/router.mjs](../packages/site-spec/src/router.mjs) and [packages/site-spec/start.mjs](../packages/site-spec/start.mjs) | Package config, empty area router and start readiness stay unchanged; no routed mounts or config areas are added. |
| [onboarding/worker.mjs](../onboarding/worker.mjs) | Onboarding Worker behavior, routes and imports stay unchanged; no M6 module is imported and no `/ws29`–`/ws32` or `/site-spec` route is added. |
| [onboarding/wrangler.jsonc](../onboarding/wrangler.jsonc) | Existing routes, `ASSETS`/D1/R2/analytics bindings, migration directory, vars, flags, ratelimits and compatibility date stay unchanged. No M6 key, binding or flag is added. |
| [onboarding/migrations/](../onboarding/migrations/) | Existing 17-file D1 migration ledger is unchanged; M6 wiring adds no migration. |
| [distribution/release-matrix.json](../distribution/release-matrix.json) | Existing surfaces and access levels are unchanged; M6 website wiring claims no availability or surface and does not edit the matrix. |
| [site/render-site.mjs](../site/render-site.mjs), [site/render-site-bundle.mjs](../site/render-site-bundle.mjs), [site/draft-site.mjs](../site/draft-site.mjs) | Legacy v1 renderer, bundle exact-preview and optional AI draft are untouched and reused read-only by M6 compatibility checks; legacy one-page/ZIP specs remain on the existing renderer. |
| [scripts/export-preview.mjs](../scripts/export-preview.mjs), [scripts/serve-preview.mjs](../scripts/serve-preview.mjs), [pipeline/provision-site.mjs](../pipeline/provision-site.mjs), [pipeline/verify-site.mjs](../pipeline/verify-site.mjs) | Existing offline export/preview and GitHub/Cloudflare publishing path is unchanged; no second publishing stack is added. |
| [onboarding/website-zip.mjs](../onboarding/website-zip.mjs), [onboarding/zip-artifacts.mjs](../onboarding/zip-artifacts.mjs) | Existing static ZIP import/staging contracts are reused read-only by WS29/WS30/WS31/WS32; imported ZIP remains separate and unchanged. |
| [packages/site-spec/design-system/](../packages/site-spec/design-system/README.md) | M1 WS4 design-system index and contracts remain reusable by M6 design review; no wiring edit changes tokens or presets. |
| [src/ws3-define/safety.mjs](../src/ws3-define/safety.mjs), [src/ws1-read/index.mjs](../src/ws1-read/index.mjs), [src/ws2-define/index.mjs](../src/ws2-define/index.mjs), [src/ws3-define/index.mjs](../src/ws3-define/index.mjs) | Frozen M0 contract modules are unchanged and reused read-only. |
| [docs/M0_DEFINE_WIRING.md](M0_DEFINE_WIRING.md), [docs/M2_ENGINE_WIRING.md](M2_ENGINE_WIRING.md), [docs/M3_CATALOG_WIRING.md](M3_CATALOG_WIRING.md), [docs/M4_WEBSITE_WIRING.md](M4_WEBSITE_WIRING.md), [docs/M5_WEBSITE_WIRING.md](M5_WEBSITE_WIRING.md), [WS1-READ.md](contracts/WS1-READ.md), [WS2-DEFINE.md](contracts/WS2-DEFINE.md), [WS3-DEFINE.md](contracts/WS3-DEFINE.md), [WS4-DESIGN-SYSTEM.md](contracts/WS4-DESIGN-SYSTEM.md) | Prior wiring records and frozen contracts stay unchanged; M6 builds on top of them without rewriting their evidence. |

## 6. Surfaces that do not apply

- **Router:** does not apply to M6 website wiring. No route is added to
  [onboarding/worker.mjs](../onboarding/worker.mjs) or
  [onboarding/wrangler.jsonc](../onboarding/wrangler.jsonc), and
  [packages/site-spec/src/router.mjs](../packages/site-spec/src/router.mjs) stays an empty area router
  with no mounted slices. WS29's browser spec checks generated local pages; WS31's optional bundle
  writer and WS32's recorder write only local brand-new directories and bind no route.
- **App config / bindings:** does not apply to the hosting runtime. No Wrangler var, flag, binding,
  secret, route, ratelimit, compatibility date, release-matrix surface or provider credential is
  added or changed. Package metadata additions are limited to the `./ws29`–`./ws32` exports and
  `ws29`/`ws31`/`ws32` scripts; dependencies, devDependencies, root scripts and workspaces stay
  unchanged. WS29 expectations, WS30 probes, WS31 generated handoff/report/example output and WS32
  owner-supplied decisions are caller-supplied/test inputs or offline output data, not runtime app
  configuration.
- **Migration:** does not apply. No D1 migration, file migration or form Worker database is added;
  [onboarding/migrations/](../onboarding/migrations/) stays unchanged and no approval, acceptance or
  proof output is committed as a migration.
- **Production runtime, provider calls, publication, spend and live acceptance:** does not apply to
  hosted production. WS29–WS32 stay offline under `packages/site-spec`; no provider call, spend,
  OAuth scope change, pilot start, release issue creation, deployment, publication or hosted
  behavior changes. WS31 proposes a separate owner-controlled disposable pilot and independent
  customer acceptance only after owner signoff and starts neither; WS32 records a separate
  owner-supplied decision only and never auto-promotes. No owner acceptance is fabricated by the
  wiring or tests; WS29's browser check runs in the existing local Playwright runner, not a
  production deployment; WS31 performance evidence is local offline observation plus recorded
  M4 loopback Lighthouse evidence, not production hosting performance. A green offline suite is
  not owner approval, owner acceptance, deployment or live-service acceptance.
- **Duplicate packages / aliases:** `packages/design-system/`, `packages/site-engine/` and
  `src/design-renderer/` remain absent; npm workspaces remain absent; no M6 path alias is added.
- **Owner acceptance record and release issue:** no real owner decision, acceptance record, release
  issue or release-matrix change is committed. WS32 only validates/records an owner-supplied
  decision and drafts a local manual release-issue request when an approved decision explicitly asks
  for one.

## 7. Verification

```sh
node --test packages/site-spec/test/ws29-integration/*.test.mjs
node --test packages/site-spec/test/ws30-independent/*.test.mjs
node --test packages/site-spec/test/ws31-write/*.test.mjs
node --test packages/site-spec/test/ws32-owner/*.test.mjs
node --test tests/m2-engine-wiring-check.mjs
node --test tests/m3-catalog-wiring-check.mjs
node --test tests/m4-website-wiring-check.mjs
node --test tests/m5-website-wiring-check.mjs
node --test tests/m6-website-wiring-check.mjs
node packages/site-spec/src/ws29-integration/cli.js run --summary
node packages/site-spec/src/ws31-write/cli.js run --summary
node packages/site-spec/src/ws32-owner/cli.js --help
npx playwright test tests/ws29-browser.spec.mjs
npm --prefix packages/site-spec test
npm test
npm run qa:distribution
```

`node packages/site-spec/src/ws31-write/cli.js run --summary` requires a clean committed checkout so
the exact commit binding is honest; it refuses a dirty worktree. The wiring guard checks that every
M6 stream is reached through the existing CI entry points, every link in the shared indexes and this
record resolves, the index/router/app-config/migration map stays accurate, the package exports and
scripts resolve, the shared entry re-exports the wired surfaces, M6 core files stay pure and adapter
files stay isolated, existing Worker/Wrangler/migration/release-matrix values stay unchanged, and
the offline M6 contracts/refusals do not invoke a provider, export sink or callback.
