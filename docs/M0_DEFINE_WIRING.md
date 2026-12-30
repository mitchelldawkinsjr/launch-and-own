# M0 design-contract wiring — indexes, CI, app config and migrations

**Status: wired; the three M0 contracts remain proposed and awaiting owner approval.**
Wired 2026-12-30 for the M0 website-architecture milestone (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work thread
[#319](https://github.com/mitchelldawkinsjr/launch-and-own/issues/319)).

This stream only links the three contract streams into the shared indexes and verifies the
existing CI entry point. The contract modules, fixtures, RFC documents and the existing runtime
are unchanged by wiring. No renderer, exporter, route, app-config key, binding, migration, npm
package or workspace is added or enabled here; implementation remains blocked on owner approval
of `ADR-WS1-READ-001` and the WS2-DEFINE / WS3-DEFINE contracts.

## 1. Wired surfaces at a glance

| Stream | Contract | Machine-readable index | Verification | Status |
| --- | --- | --- | --- | --- |
| WS1-READ — read-only baseline and ADR | [WS1-READ.md](contracts/WS1-READ.md) | [src/ws1-read/index.mjs](../src/ws1-read/index.mjs) | `node --test tests/ws1-read-check.mjs` ([check](../tests/ws1-read-check.mjs)) | Proposed, awaiting owner approval |
| WS2-DEFINE — visual direction and design contracts | [WS2-DEFINE.md](contracts/WS2-DEFINE.md) | [src/ws2-define/index.mjs](../src/ws2-define/index.mjs) | `node --test tests/ws2-define-check.mjs` ([check](../tests/ws2-define-check.mjs)) | Proposed, awaiting owner approval |
| WS3-DEFINE — validation, render/export, safety and boundaries | [WS3-DEFINE.md](contracts/WS3-DEFINE.md) | [src/ws3-define/index.mjs](../src/ws3-define/index.mjs) | `node --test tests/ws3-define-check.mjs` ([check](../tests/ws3-define-check.mjs)) | Proposed, awaiting owner approval |
| Wiring guard | [this record](M0_DEFINE_WIRING.md) | [tests/m0-define-wiring-check.mjs](../tests/m0-define-wiring-check.mjs) | `node --test tests/m0-define-wiring-check.mjs` | Wired into existing CI |

All four checks run through the existing `tests/*-check.mjs` glob in `npm test`, which the
existing product CI workflow already runs. No `package.json` script, workflow step or install
step needed to change.

## 2. Index, router, app config and migration map

“Added: none” means the surface does not apply to that stream in M0. A reused entry is an existing
file the contract reads or references without editing it.

| Stream | Index added / reused | Router added / reused | App config added / reused | Migration added / reused |
| --- | --- | --- | --- | --- |
| WS1-READ | Added [`src/ws1-read/index.mjs`](../src/ws1-read/index.mjs), re-exporting [`src/ws1-read/baseline.mjs`](../src/ws1-read/baseline.mjs). Fixtures: [`baseline-evidence.json`](../tests/fixtures/ws1-read/baseline-evidence.json), [`willow-studio-export.json`](../tests/fixtures/ws1-read/willow-studio-export.json). | Added: none. Read-only baseline cites existing [`site/render-site.mjs`](../site/render-site.mjs), [`site/render-site-bundle.mjs`](../site/render-site-bundle.mjs), [`scripts/export-preview.mjs`](../scripts/export-preview.mjs), [`scripts/serve-preview.mjs`](../scripts/serve-preview.mjs), [`imported/preview.mjs`](../imported/preview.mjs) and [`onboarding/zip-preview-worker.mjs`](../onboarding/zip-preview-worker.mjs). None edited. | Added: none. Read-only baseline cites existing [`onboarding/wrangler.jsonc`](../onboarding/wrangler.jsonc), [`package.json`](../package.json), [`.github/workflows/test.yml`](../.github/workflows/test.yml) and [`distribution/release-matrix.json`](../distribution/release-matrix.json). Bindings and values unchanged. | Added: none. Read-only baseline cites existing [`onboarding/migrations/`](../onboarding/migrations/) and the review-only sidecar planner in [`pipeline/managed-site-config.mjs`](../pipeline/managed-site-config.mjs). No migration added. |
| WS2-DEFINE | Added [`src/ws2-define/index.mjs`](../src/ws2-define/index.mjs) over [`src/ws2-define/`](../src/ws2-define/). Fixtures: [`tests/fixtures/ws2-define/`](../tests/fixtures/ws2-define/). | Added: none. Route rules live in [`src/ws2-define/routes-assets.mjs`](../src/ws2-define/routes-assets.mjs); the fixed four routes align with existing [`site/render-site-bundle.mjs`](../site/render-site-bundle.mjs) `BUNDLE_PATHS`, which is unchanged. | Added: none. Existing [`onboarding/wrangler.jsonc`](../onboarding/wrangler.jsonc) and [`distribution/release-matrix.json`](../distribution/release-matrix.json) are unchanged. | Added: none. No site-spec or D1 migration file; existing [`onboarding/migrations/`](../onboarding/migrations/) is unchanged. |
| WS3-DEFINE | Added [`src/ws3-define/index.mjs`](../src/ws3-define/index.mjs) over [`src/ws3-define/`](../src/ws3-define/), importing only the frozen [`src/ws2-define/index.mjs`](../src/ws2-define/index.mjs). Fixtures: [`tests/fixtures/ws3-define/`](../tests/fixtures/ws3-define/). | Added: none. Static render/export routes live in [`src/ws3-define/render-contract.mjs`](../src/ws3-define/render-contract.mjs) and reuse the WS2 route vocabulary; no router or Worker edit. | Added: none. CI gates reference existing [`package.json`](../package.json) and [`.github/workflows/test.yml`](../.github/workflows/test.yml), both unchanged. | Added: none. No D1 or file migration; existing [`onboarding/migrations/`](../onboarding/migrations/) is unchanged. |

## 3. Existing files that need no edits

| Existing path | Why it needs no edit |
| --- | --- |
| [`package.json`](../package.json) | Its existing `tests/*-check.mjs` test glob already picks up `tests/ws1-read-check.mjs`, `tests/ws2-define-check.mjs`, `tests/ws3-define-check.mjs` and `tests/m0-define-wiring-check.mjs`. Scripts, package type and devDependencies stay unchanged; no workspaces or runtime dependencies are added. |
| [`.github/workflows/test.yml`](../.github/workflows/test.yml) | Already runs `npm test`, `npm run qa:distribution`, `npm run preflight:onboarding` and `node --check onboarding/worker.mjs` on push and pull request. Those are the exact CI gates recorded in WS3 `CI_GATE_COMMANDS`; no new job or step is needed. |
| [`onboarding/worker.mjs`](../onboarding/worker.mjs) | Hosted Worker entry point; no WS1-READ, WS2-DEFINE or WS3-DEFINE import or route is added. Runtime behavior is unchanged. |
| [`onboarding/wrangler.jsonc`](../onboarding/wrangler.jsonc) | Existing routes, `ASSETS`/D1/R2 bindings, `DB` migration directory, vars, flags, ratelimits and compatibility date are preserved; no design key or binding is added. |
| [`onboarding/migrations/`](../onboarding/migrations/) | Existing 17-file D1 migration ledger is unchanged; no WS1-READ, WS2-DEFINE or WS3-DEFINE migration is added. |
| [`distribution/release-matrix.json`](../distribution/release-matrix.json) | Existing surfaces and access levels are unchanged; M0 claims no new availability or surface. |
| [`site/render-site.mjs`](../site/render-site.mjs), [`site/render-site-bundle.mjs`](../site/render-site-bundle.mjs) | Frozen legacy renderers; reused read-only as baseline evidence and contract alignment targets, never imported from the new contract modules. |
| [`src/ws1-baseline/inventory.mjs`](../src/ws1-baseline/inventory.mjs), [`docs/contracts/WS1-BASELINE.md`](contracts/WS1-BASELINE.md), [`docs/contracts/WS2-PROVISIONING.md`](contracts/WS2-PROVISIONING.md), [`docs/contracts/WS3-SECURITY.md`](contracts/WS3-SECURITY.md) | Existing #237 M0 contracts and docs remain untouched and keep their existing wiring. |

## 4. Surfaces that do not apply

- **Router:** does not apply to M0 design wiring. No route is registered in `onboarding/worker.mjs`,
  no Wrangler route is added and no provider route is touched. WS2/WS3 define static route and
  render-contract rules only; WS1-READ records the current route sets without changing them.
- **App config:** does not apply. No Wrangler var, flag, binding, secret, ratelimit, compatibility
  date, release-matrix surface or package script changes. Existing bindings and configuration values
  are preserved.
- **Migration:** does not apply. No D1 migration, file migration or migration runner is added;
  `onboarding/migrations/` stays unchanged. The managed-site sidecar planner is documented by the
  read-only baseline, not invoked or altered.
- **Packages:** `packages/site-spec/`, `packages/design-system/` and `packages/site-engine/` did
  not apply in M0 and were not created by M0 wiring. `ADR-WS1-READ-001` and WS3 `PACKAGE_SCOPES`
  keep the contracts under [`src/ws1-read/`](../src/ws1-read/), [`src/ws2-define/`](../src/ws2-define/)
  and [`src/ws3-define/`](../src/ws3-define/) with explicit `index.mjs` exports and no npm
  workspaces. **Later M1 WS4 update:** the owner-approved WS4 design-system slice now lives under
  [`packages/site-spec/design-system/`](../packages/site-spec/design-system/README.md) (recorded in
  [WS4-DESIGN-SYSTEM.md](contracts/WS4-DESIGN-SYSTEM.md)); `packages/design-system/`,
  `packages/site-engine/`, `src/design-renderer/`, npm workspaces and runtime dependencies remain
  absent, and M0 still adds no route, Worker import, app-config key or migration.
- **Runtime implementation and live acceptance:** does not apply. No renderer, exporter, CLI,
  provider call, credential or deployment change is added. A green contract check is not owner
  approval or live-service acceptance.

## 5. Verification

```sh
node --test tests/ws1-read-check.mjs
node --test tests/ws2-define-check.mjs
node --test tests/ws3-define-check.mjs
node --test tests/m0-define-wiring-check.mjs
npm test
```

The wiring guard checks that every suite is reached through the existing `npm test` /
`.github/workflows/test.yml` entry point, every relative link in the shared indexes and this
record resolves, the index/router/app-config/migration map stays accurate, no route/config/
migration/package/Worker wiring is added, and the WS3 owner-review entry still refuses stale or
substituted evidence without invoking callbacks.
