# M2 core-engine wiring — indexes, CI, app config and migrations

**Status: wired offline; WS5–WS10 suites run through the existing site-spec CI entry point and the wiring guard runs through root `npm test`. WS10 owner acceptance remains pending.** This record is `M2_ENGINE_WIRING.md`.
Wired 2026-12-30 for the M2 website-architecture milestone (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work thread
[#338](https://github.com/mitchelldawkinsjr/launch-and-own/issues/338)).

This stream links the six M2 implementation slices (WS5–WS10) into the shared package entry,
package manifest, documentation indexes and the existing CI entry points. It adds no route, Worker
import, Wrangler key or binding change, D1 migration, runtime dependency, npm workspace or
release-matrix surface. Existing bindings and configuration values stay unchanged; onboarding
behavior and service availability are unchanged.

## 1. Wired surfaces at a glance

| Stream | Module README | Pure index entry point | Tests | Verification command | Status |
| --- | --- | --- | --- | --- | --- |
| WS5 — typed schema, registry and validator | [ws5-implement/README.md](../packages/site-spec/src/ws5-implement/README.md) | [packages/site-spec/src/ws5-implement/index.mjs](../packages/site-spec/src/ws5-implement/index.mjs) | [test/ws5-implement/](../packages/site-spec/test/ws5-implement/) | `node --test packages/site-spec/test/ws5-implement/*.test.mjs` | Implemented offline slice |
| WS6 — deterministic composition, shell, CLI, SEO/local assets | [ws6-implement/README.md](../packages/site-spec/src/ws6-implement/README.md) | [packages/site-spec/src/ws6-implement/index.mjs](../packages/site-spec/src/ws6-implement/index.mjs) · [cli.mjs](../packages/site-spec/src/ws6-implement/cli.mjs) | [test/ws6-implement/](../packages/site-spec/test/ws6-implement/) | `node --test packages/site-spec/test/ws6-implement/*.test.mjs` | Implemented offline slice |
| WS7 — shell/content variants | [ws7-implement/README.md](../packages/site-spec/src/ws7-implement/README.md) | [packages/site-spec/src/ws7-implement/index.mjs](../packages/site-spec/src/ws7-implement/index.mjs) | [test/ws7-implement/](../packages/site-spec/test/ws7-implement/) | `node --test packages/site-spec/test/ws7-implement/*.test.mjs` | Implemented offline slice |
| WS8 — content variants | [ws8-implement/README.md](../packages/site-spec/src/ws8-implement/README.md) | [packages/site-spec/src/ws8-implement/index.mjs](../packages/site-spec/src/ws8-implement/index.mjs) | [test/ws8-implement/](../packages/site-spec/test/ws8-implement/) | `node --test packages/site-spec/test/ws8-implement/*.test.mjs` | Implemented offline slice |
| WS9 — nonprofit and home-services proof sites | [ws9-compose/README.md](../packages/site-spec/src/ws9-compose/README.md) | [packages/site-spec/src/ws9-compose/index.mjs](../packages/site-spec/src/ws9-compose/index.mjs) | [test/ws9-compose/](../packages/site-spec/test/ws9-compose/) · [browser-evidence.json](../packages/site-spec/test/ws9-compose/evidence/browser-evidence.json) | `node --test packages/site-spec/test/ws9-compose/*.test.mjs` | Implemented offline slice; committed browser evidence verified; not deployed |
| WS10 — independent review, licenses, markup safety and owner gate | [ws10-independent/README.md](../packages/site-spec/src/ws10-independent/README.md) | [packages/site-spec/src/ws10-independent/index.mjs](../packages/site-spec/src/ws10-independent/index.mjs) | [test/ws10-independent/](../packages/site-spec/test/ws10-independent/) | `node --test packages/site-spec/test/ws10-independent/*.test.mjs` | Implemented offline review slice; proof stays pending owner acceptance at an exact commit |
| Wiring guard | [packages/site-spec/README.md](../packages/site-spec/README.md) | [packages/site-spec/src/index.mjs](../packages/site-spec/src/index.mjs) | [tests/m2-engine-wiring-check.mjs](../tests/m2-engine-wiring-check.mjs) | `node --test tests/m2-engine-wiring-check.mjs` | Wired into existing root `npm test` / CI |

The package command `npm --prefix packages/site-spec test` runs every `test/**/*.test.mjs` suite
with `node --test`, and the existing `site-spec` job in
[.github/workflows/test.yml](../.github/workflows/test.yml) runs both `npm start` and `npm test`
from `packages/site-spec` with no install step. Root `npm test` discovers the wiring guard through
the existing `tests/*-check.mjs` glob. WS9's live Chromium rerun
(`node packages/site-spec/src/ws9-compose/browser-evidence.mjs`) stays opt-in because the
zero-install `site-spec` CI job does not install Playwright browsers; the committed evidence test
runs in the package suite.

## 2. Index, router, app config and migration map

“Added: none” means the surface does not apply to that stream. A reused entry is an existing file
the stream reads, references or extends without replacing its existing values. All six slices are
pure ESM library/CLI surfaces; none registers a routed mount.

| Stream | Index added / reused | Router added / reused | App config added / reused | Migration added / reused |
| --- | --- | --- | --- | --- |
| WS5 | Added [ws5-implement/index.mjs](../packages/site-spec/src/ws5-implement/index.mjs), re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws5` in [packages/site-spec/package.json](../packages/site-spec/package.json). Reuses the frozen [WS2-DEFINE](contracts/WS2-DEFINE.md) and [WS3-DEFINE](contracts/WS3-DEFINE.md) contracts at [src/ws2-define/index.mjs](../src/ws2-define/index.mjs) and [src/ws3-define/index.mjs](../src/ws3-define/index.mjs). | Added: none. [src/router.mjs](../packages/site-spec/src/router.mjs) stays unchanged with no area mounted and no route registered. | Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (export `./ws5` and `ws5` demo script, zero dependencies) and the unchanged [config.mjs](../packages/site-spec/config.mjs); root [package.json](../package.json) `test` glob runs the wiring guard. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) is unchanged and no spec/D1 migration is added. |
| WS6 | Added [ws6-implement/index.mjs](../packages/site-spec/src/ws6-implement/index.mjs) plus Node-only [cli.mjs](../packages/site-spec/src/ws6-implement/cli.mjs), re-exported from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws6`. Reuses [design-system/index.mjs](../packages/site-spec/design-system/index.mjs), WS5 and frozen WS2/WS3 contracts. | Added: none. The CLI `validate`/`preview`/`build`/`catalog` is a local Node adapter; optional preview serves loopback only and registers no hosted/Worker route. [src/router.mjs](../packages/site-spec/src/router.mjs) is unchanged. | Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws6`, `ws6` script), root [package.json](../package.json) (`test:site-spec-ws6` script; existing `test` glob), and existing [.github/workflows/test.yml](../.github/workflows/test.yml) `site-spec` job; [config.mjs](../packages/site-spec/config.mjs) unchanged. | Added: none. No D1/file migration; existing [onboarding/migrations/](../onboarding/migrations/) unchanged. |
| WS7 | Added [ws7-implement/index.mjs](../packages/site-spec/src/ws7-implement/index.mjs) and runnable [fixtures/](../packages/site-spec/src/ws7-implement/fixtures/), re-exported from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws7`. | Added: none. No routed mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. | Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws7`, `ws7` script) and existing CI `site-spec` job; [config.mjs](../packages/site-spec/config.mjs) unchanged. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged. |
| WS8 | Added [ws8-implement/index.mjs](../packages/site-spec/src/ws8-implement/index.mjs) and fixtures under [test/ws8-implement/fixtures/](../packages/site-spec/test/ws8-implement/fixtures/), re-exported from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws8`. | Added: none. No routed mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. | Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws8`, `ws8` script) and existing CI `site-spec` job; [config.mjs](../packages/site-spec/config.mjs) unchanged. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged. |
| WS9 | Added [ws9-compose/index.mjs](../packages/site-spec/src/ws9-compose/index.mjs), [proof-nonprofit.json](../packages/site-spec/src/ws9-compose/fixtures/proof-nonprofit.json), [proof-home-services.json](../packages/site-spec/src/ws9-compose/fixtures/proof-home-services.json), [module-examples.json](../packages/site-spec/src/ws9-compose/fixtures/module-examples.json) and committed browser evidence, re-exported from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws9`. | Added: none. No routed mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. | Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws9`, `ws9` script) and existing CI `site-spec` job; [config.mjs](../packages/site-spec/config.mjs) unchanged. Browser evidence is a manual opt-in command, not a new CI job. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged. |
| WS10 | Added [ws10-independent/index.mjs](../packages/site-spec/src/ws10-independent/index.mjs), re-exported from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws10`. Reuses the M0 contracts and WS4–WS9 slices; [repository.mjs](../packages/site-spec/src/ws10-independent/repository.mjs) is a Node-only read adapter. | Added: none. No route; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. | Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws10`, `ws10` script) and existing CI `site-spec` job; [config.mjs](../packages/site-spec/config.mjs) unchanged. The review reads existing root manifests and config without writing them. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged; no owner-acceptance record or proof file is committed. |

Shared package wiring applied in this stream only:

- [packages/site-spec/src/index.mjs](../packages/site-spec/src/index.mjs) re-exports the six slice entry points after the unchanged router export.
- [packages/site-spec/package.json](../packages/site-spec/package.json) adds `./ws5`–`./ws10` exports and `ws5`–`ws10` scripts while staying private, zero-dependency ESM with `start`/`test` unchanged.
- [package.json](../package.json) adds the WS6 gate script `test:site-spec-ws6`; its existing `test` script and devDependencies stay unchanged.
- [packages/site-spec/src/ws10-independent/review.mjs](../packages/site-spec/src/ws10-independent/review.mjs) allows the wired sibling slice re-exports in its package-core import allowlist so the independent review still passes against the wired package entry.

## 3. Existing files that need no edits

| Existing path | Why it needs no edit |
| --- | --- |
| [.github/workflows/test.yml](../.github/workflows/test.yml) | Existing `site-spec` job already runs `npm start` and `npm test` (`node --test`) in `packages/site-spec`, which discovers all `test/ws5-implement/` through `test/ws10-independent/` suites. Existing product job still runs `npm test`, `npm run qa:distribution`, `npm run preflight:onboarding` and `node --check onboarding/worker.mjs`; root `tests/*-check.mjs` discovers the M2 wiring guard. No install step, job or workflow change. |
| [onboarding/worker.mjs](../onboarding/worker.mjs) | Hosted Worker entry point; no WS5–WS10 import or route is added. Runtime behavior unchanged. |
| [onboarding/wrangler.jsonc](../onboarding/wrangler.jsonc) | Existing routes, `ASSETS`/D1/R2/analytics bindings, migration directory, vars, flags, ratelimits and compatibility date stay unchanged. No M2 key, binding or flag is added. |
| [onboarding/migrations/](../onboarding/migrations/) | Existing 17-file D1 migration ledger is unchanged; M2 adds no migration. |
| [distribution/release-matrix.json](../distribution/release-matrix.json) | Existing surfaces and access levels are unchanged; M2 claims no availability or surface. |
| [site/render-site.mjs](../site/render-site.mjs), [site/render-site-bundle.mjs](../site/render-site-bundle.mjs) | Legacy v1 renderers are untouched; v2 composition lives under `packages/site-spec` and legacy v1 specs remain on the existing renderer. |
| [packages/site-spec/config.mjs](../packages/site-spec/config.mjs), [packages/site-spec/src/router.mjs](../packages/site-spec/src/router.mjs), [packages/site-spec/start.mjs](../packages/site-spec/start.mjs), [packages/site-spec/index.mjs](../packages/site-spec/index.mjs) | Package config, empty area router, readiness start adapter and top-level entry stay unchanged; the top-level entry automatically picks up the wired `src/index.mjs` re-exports and still exports the M1 WS4 design system. |
| [packages/site-spec/design-system/](../packages/site-spec/design-system/README.md) | M1 WS4 design-system slice is unchanged and reused by WS6–WS9. |
| [package-lock.json](../package-lock.json), `skills-lock.json`, `vendor/` | No dependency, lockfile, skill or vendored-asset change; no new runtime dependency. |
| [docs/M0_DEFINE_WIRING.md](M0_DEFINE_WIRING.md), [WS1-READ.md](contracts/WS1-READ.md), [WS2-DEFINE.md](contracts/WS2-DEFINE.md), [WS3-DEFINE.md](contracts/WS3-DEFINE.md), [WS4-DESIGN-SYSTEM.md](contracts/WS4-DESIGN-SYSTEM.md) | Frozen M0/M1 contract and wiring records stay unchanged; M2 implements on top of them. |
| [src/ws1-read/index.mjs](../src/ws1-read/index.mjs), [src/ws2-define/index.mjs](../src/ws2-define/index.mjs), [src/ws3-define/index.mjs](../src/ws3-define/index.mjs) | Frozen M0 contract modules are unchanged and reused read-only. |
| [scripts/export-preview.mjs](../scripts/export-preview.mjs), [scripts/serve-preview.mjs](../scripts/serve-preview.mjs), [pipeline/provision-site.mjs](../pipeline/provision-site.mjs), [pipeline/verify-site.mjs](../pipeline/verify-site.mjs) | Existing v1 preview/export and publishing path is unchanged; no second publishing stack is added. |

## 4. Surfaces that do not apply

- **Router:** does not apply to M2 wiring. No route is added to [onboarding/worker.mjs](../onboarding/worker.mjs)
  or [onboarding/wrangler.jsonc](../onboarding/wrangler.jsonc), and [packages/site-spec/src/router.mjs](../packages/site-spec/src/router.mjs)
  stays an empty area router with no mounted slices. WS6's preview server is a loopback-only CLI
  adapter, not a deployed route.
- **App config / bindings:** does not apply to the hosting runtime. No Wrangler var, flag, binding,
  secret, route, ratelimit, compatibility date, release-matrix surface or provider credential is
  added or changed. Package metadata additions are limited to the `./ws5`–`./ws10` exports,
  `ws5`–`ws10` scripts and root `test:site-spec-ws6` gate; dependencies, devDependencies and
  workspaces stay unchanged.
- **Migration:** does not apply. No D1 migration, file migration or migration runner is added;
  [onboarding/migrations/](../onboarding/migrations/) stays unchanged and no owner acceptance or
  proof output is committed.
- **Production runtime and live acceptance:** does not apply. WS5–WS10 stay offline under
  `packages/site-spec`; no provider call, deployment, publication or hosted behavior changes.
  WS9 proof sites are offline fixtures with committed browser evidence, not live websites; WS10's
  automated review stops at `pending-owner-acceptance` and only a separate owner record bound to
  the exact commit and proof digest can accept it.
- **Duplicate packages:** `packages/design-system/`, `packages/site-engine/` and
  `src/design-renderer/` remain absent; npm workspaces remain absent.

## 5. Verification

```sh
node --test packages/site-spec/test/ws5-implement/*.test.mjs
node --test packages/site-spec/test/ws6-implement/*.test.mjs
node --test packages/site-spec/test/ws7-implement/*.test.mjs
node --test packages/site-spec/test/ws8-implement/*.test.mjs
node --test packages/site-spec/test/ws9-compose/*.test.mjs
node --test packages/site-spec/test/ws10-independent/*.test.mjs
node --test tests/m2-engine-wiring-check.mjs
npm --prefix packages/site-spec test
npm test
npm run qa:distribution
```

The wiring guard checks that every stream is reached through the existing CI entry points, every
link in the shared indexes and this record resolves, the index/router/app-config/migration map
stays accurate, the package exports resolve, existing Worker/Wrangler/migration/release-matrix
values stay unchanged, and WS10's owner-acceptance entry refuses stale or substituted evidence
without invoking callbacks.
