# M3 component-catalog wiring — indexes, CI, path aliases, app config and migrations

**Status: wired offline; WS11–WS17 suites run through the existing site-spec CI entry point and the wiring guard runs through root `npm test`. The WS11 scoped plan still requires separate owner approval and a green suite is not owner acceptance or live-service acceptance.** This record is `M3_CATALOG_WIRING.md`.
Wired 2026-12-30 for the M3 website-architecture component catalog (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work thread
[#362](https://github.com/mitchelldawkinsjr/launch-and-own/issues/362)).

This stream links the seven M3 implementation slices (WS11–WS17) into the shared package entry,
package manifest, documentation indexes, WS11 plan-path aliases and the existing CI entry points.
It adds no route, Worker import, Wrangler key or binding change, D1 migration, runtime dependency,
npm workspace or release-matrix surface. Existing bindings and configuration values stay
unchanged; onboarding behavior and service availability are unchanged.

## 1. Wired surfaces at a glance

| Stream | Module README | Pure index entry point | Tests | Verification command | Status |
| --- | --- | --- | --- | --- | --- |
| WS11 — confirmation, conventions, paths, appearance and 35-variant plan | [ws11-confirm/README.md](../packages/site-spec/src/ws11-confirm/README.md) | [packages/site-spec/src/ws11-confirm/index.mjs](../packages/site-spec/src/ws11-confirm/index.mjs) | [test/ws11-confirm/](../packages/site-spec/test/ws11-confirm/) | `node --test packages/site-spec/test/ws11-confirm/*.test.mjs` | Implemented offline confirmation slice; owner plan approval stays separate |
| WS12 — shell and hero variants | [ws12-shell/README.md](../packages/site-spec/src/ws12-shell/README.md) | [packages/site-spec/src/ws12-shell/index.mjs](../packages/site-spec/src/ws12-shell/index.mjs) · alias [ws12-shell-hero/index.mjs](../packages/site-spec/src/ws12-shell-hero/index.mjs) | [test/ws12-shell/](../packages/site-spec/test/ws12-shell/) · alias [test/ws12-shell-hero/](../packages/site-spec/test/ws12-shell-hero/) | `node --test packages/site-spec/test/ws12-shell/*.test.mjs` | Implemented offline slice (5 variants) |
| WS13 — service and story variants | [ws13-service/README.md](../packages/site-spec/src/ws13-service/README.md) | [packages/site-spec/src/ws13-service/index.mjs](../packages/site-spec/src/ws13-service/index.mjs) · alias [ws13-service-story/index.mjs](../packages/site-spec/src/ws13-service-story/index.mjs) | [test/ws13-service/](../packages/site-spec/test/ws13-service/) · alias [test/ws13-service-story/](../packages/site-spec/test/ws13-service-story/) | `node --test packages/site-spec/test/ws13-service/*.test.mjs` | Implemented offline slice (5 variants) |
| WS14 — trust and projects variants | [ws14-trust/README.md](../packages/site-spec/src/ws14-trust/README.md) | [packages/site-spec/src/ws14-trust/index.mjs](../packages/site-spec/src/ws14-trust/index.mjs) · alias [ws14-trust-projects/index.mjs](../packages/site-spec/src/ws14-trust-projects/index.mjs) | [test/ws14-trust/](../packages/site-spec/test/ws14-trust/) · alias [test/ws14-trust-projects/](../packages/site-spec/test/ws14-trust-projects/) | `node --test packages/site-spec/test/ws14-trust/*.test.mjs` | Implemented offline slice (6 variants, isolated renderer + demo) |
| WS15 — conversion variants | [ws15-conversion/README.md](../packages/site-spec/src/ws15-conversion/README.md) | [packages/site-spec/src/ws15-conversion/index.mjs](../packages/site-spec/src/ws15-conversion/index.mjs) | [test/ws15-conversion/](../packages/site-spec/test/ws15-conversion/) | `node --test packages/site-spec/test/ws15-conversion/*.test.mjs` | Implemented offline slice (4 variants) |
| WS16 — people and editorial variants | [ws16-people/README.md](../packages/site-spec/src/ws16-people/README.md) | [packages/site-spec/src/ws16-people/index.mjs](../packages/site-spec/src/ws16-people/index.mjs) · alias [ws16-people-editorial/index.mjs](../packages/site-spec/src/ws16-people-editorial/index.mjs) | [test/ws16-people/](../packages/site-spec/test/ws16-people/) · alias [test/ws16-people-editorial/](../packages/site-spec/test/ws16-people-editorial/) | `node --test packages/site-spec/test/ws16-people/*.test.mjs` | Implemented offline slice (5 variants) |
| WS17 — registry reconciliation | [ws17-registry/README.md](../packages/site-spec/src/ws17-registry/README.md) | [packages/site-spec/src/ws17-registry/index.mjs](../packages/site-spec/src/ws17-registry/index.mjs) · alias [ws17-reconcile/index.mjs](../packages/site-spec/src/ws17-reconcile/index.mjs) | [test/ws17-registry/](../packages/site-spec/test/ws17-registry/) · alias [test/ws17-reconcile/](../packages/site-spec/test/ws17-reconcile/) | `node --test packages/site-spec/test/ws17-registry/*.test.mjs` | Implemented offline reconciliation slice; 35 variants / 18 families |
| Wiring guard | [packages/site-spec/README.md](../packages/site-spec/README.md) | [packages/site-spec/src/index.mjs](../packages/site-spec/src/index.mjs) | [tests/m3-catalog-wiring-check.mjs](../tests/m3-catalog-wiring-check.mjs) | `node --test tests/m3-catalog-wiring-check.mjs` | Wired into existing root `npm test` / CI |

The package command `npm --prefix packages/site-spec test` runs every `test/**/*.test.mjs` suite
with `node --test`, and the existing `site-spec` job in
[.github/workflows/test.yml](../.github/workflows/test.yml) runs both `npm start` and `npm test`
from `packages/site-spec` with no install step. That discovers `test/ws11-confirm/` through
`test/ws17-registry/` plus the WS11 plan-path alias suites. Root `npm test` discovers this stream's
wiring guard through the existing `tests/*-check.mjs` glob; no workflow or root script edit is
required.

## 2. WS11 assigned paths and wired aliases

WS11 assigned nonoverlapping `ws12-shell-hero`, `ws13-service-story`, `ws14-trust-projects`,
`ws16-people-editorial` and `ws17-reconcile` paths while the implementing streams delivered the
canonical `ws12-shell`, `ws13-service`, `ws14-trust`, `ws16-people` and `ws17-registry` slices
under their task scope globs. This stream owns those path aliases: each alias is a one-line pure
re-export of the canonical entry point, with a small test confirming identical export keys and
no copied implementation. WS15 keeps the same `ws15-conversion` path in both the plan and the
implementation; WS11 keeps `ws11-confirm`.

| Stream | WS11 assigned source / test path | Canonical source / test path | Wired alias behavior |
| --- | --- | --- | --- |
| WS11 | `packages/site-spec/{src,test}/ws11-confirm/**` | same | None needed |
| WS12 | `packages/site-spec/{src,test}/ws12-shell-hero/**` | `packages/site-spec/{src,test}/ws12-shell/**` | [src/ws12-shell-hero/index.mjs](../packages/site-spec/src/ws12-shell-hero/index.mjs) re-exports `../ws12-shell/index.mjs`; alias test verifies exports |
| WS13 | `packages/site-spec/{src,test}/ws13-service-story/**` | `packages/site-spec/{src,test}/ws13-service/**` | [src/ws13-service-story/index.mjs](../packages/site-spec/src/ws13-service-story/index.mjs) re-exports `../ws13-service/index.mjs`; alias test verifies exports |
| WS14 | `packages/site-spec/{src,test}/ws14-trust-projects/**` | `packages/site-spec/{src,test}/ws14-trust/**` | [src/ws14-trust-projects/index.mjs](../packages/site-spec/src/ws14-trust-projects/index.mjs) re-exports `../ws14-trust/index.mjs`; alias test verifies exports |
| WS15 | `packages/site-spec/{src,test}/ws15-conversion/**` | same | None needed |
| WS16 | `packages/site-spec/{src,test}/ws16-people-editorial/**` | `packages/site-spec/{src,test}/ws16-people/**` | [src/ws16-people-editorial/index.mjs](../packages/site-spec/src/ws16-people-editorial/index.mjs) re-exports `../ws16-people/index.mjs`; alias test verifies exports |
| WS17 | `packages/site-spec/{src,test}/ws17-reconcile/**` | `packages/site-spec/{src,test}/ws17-registry/**` | [src/ws17-reconcile/index.mjs](../packages/site-spec/src/ws17-reconcile/index.mjs) re-exports `../ws17-registry/index.mjs`; alias test verifies exports |

## 3. Index, router, app config and migration map

“Added: none” means the surface does not apply to that stream. A reused entry is an existing file
the stream reads, references or extends without replacing its existing values. All seven slices
are pure ESM library/CLI surfaces; none registers a routed mount or adds a migration.

| Stream | Index added / reused | Router added / reused | App config added / reused | Migration added / reused |
| --- | --- | --- | --- | --- |
| WS11 | Added [ws11-confirm/index.mjs](../packages/site-spec/src/ws11-confirm/index.mjs), re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws11` in [packages/site-spec/package.json](../packages/site-spec/package.json). Reuses [WS2-DEFINE](contracts/WS2-DEFINE.md), [WS3-DEFINE](contracts/WS3-DEFINE.md), [WS4-DESIGN-SYSTEM](contracts/WS4-DESIGN-SYSTEM.md) and the M2 WS5–WS10 slices through their entries. | Added: none. [src/router.mjs](../packages/site-spec/src/router.mjs) stays unchanged with no area mounted and no route registered. | Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws11` export, `ws11` CLI script, zero dependencies) and the unchanged [config.mjs](../packages/site-spec/config.mjs); root [package.json](../package.json) `test` glob runs the wiring guard. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) is unchanged and no spec/D1 migration is added. |
| WS12 | Added [ws12-shell/index.mjs](../packages/site-spec/src/ws12-shell/index.mjs), its [README.md](../packages/site-spec/src/ws12-shell/README.md), both-preset fixtures and the [ws12-shell-hero alias](../packages/site-spec/src/ws12-shell-hero/index.mjs); re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws12`. Reuses WS2/WS3 contracts, [design-system/index.mjs](../packages/site-spec/design-system/index.mjs), WS4 primitives, WS5 validation/registry and WS6 shell/metadata/local-asset helpers. | Added: none. No routed mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. The Node-only CLI preview is a local loopback adapter, not a hosted route. | Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws12`, `ws12` script) and existing CI `site-spec` job; [config.mjs](../packages/site-spec/config.mjs) unchanged. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged. |
| WS13 | Added [ws13-service/index.mjs](../packages/site-spec/src/ws13-service/index.mjs), its [README.md](../packages/site-spec/src/ws13-service/README.md), fixtures under [test/ws13-service/fixtures/](../packages/site-spec/test/ws13-service/fixtures/) and the [ws13-service-story alias](../packages/site-spec/src/ws13-service-story/index.mjs); re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws13`. Reuses WS2/WS3 contracts, WS4 primitives/tokens, WS5 registry/validator/link/instance helpers and WS6 shell/metadata/SEO/local-asset helpers. | Added: none. No routed mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. The Node-only CLI build/preview writes local files only. | Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws13`, `ws13` script) and existing CI `site-spec` job; [config.mjs](../packages/site-spec/config.mjs) unchanged. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged. |
| WS14 | Added [ws14-trust/index.mjs](../packages/site-spec/src/ws14-trust/index.mjs), [fixtures.mjs](../packages/site-spec/src/ws14-trust/fixtures.mjs), [demo.mjs](../packages/site-spec/src/ws14-trust/demo.mjs), its [README.md](../packages/site-spec/src/ws14-trust/README.md) and the [ws14-trust-projects alias](../packages/site-spec/src/ws14-trust-projects/index.mjs); re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws14`. Reuses WS2/WS3 validation, WS4 primitives/scoped CSS and WS5 descriptor registry/`validateSchemaValue`. | Added: none. No routed mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. WS14 has an isolated renderer and demo, with no CLI/composition adapter. | Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws14`, `ws14` demo script) and existing CI `site-spec` job; [config.mjs](../packages/site-spec/config.mjs) unchanged. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged. |
| WS15 | Added [ws15-conversion/index.mjs](../packages/site-spec/src/ws15-conversion/index.mjs), its [README.md](../packages/site-spec/src/ws15-conversion/README.md), fixtures under [test/ws15-conversion/fixtures/](../packages/site-spec/test/ws15-conversion/fixtures/); re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws15`. Reuses WS2/WS3 contracts including the approved `contactForm` attachment validator, WS4 primitives/scoped CSS, WS5 registry/validator and WS6 shell/metadata/SEO helpers. | Added: none. No routed mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. `contact.split-form` submits only through a caller-supplied validated external adapter; no form route or endpoint is added here. | Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws15`, `ws15` script) and existing CI `site-spec` job; [config.mjs](../packages/site-spec/config.mjs) unchanged. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged. |
| WS16 | Added [ws16-people/index.mjs](../packages/site-spec/src/ws16-people/index.mjs), its [README.md](../packages/site-spec/src/ws16-people/README.md), fixtures under [test/ws16-people/fixtures/](../packages/site-spec/test/ws16-people/fixtures/) and the [ws16-people-editorial alias](../packages/site-spec/src/ws16-people-editorial/index.mjs); re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws16`. Reuses WS2/WS3 contracts/validators, WS4 primitives/scoped CSS, WS5 registry/validator/link/instance helpers and WS6 shell/metadata/SEO/local-asset helpers. | Added: none. No routed mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. Internal article links are rendered from validated routes/fragments only. | Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws16`, `ws16` script) and existing CI `site-spec` job; [config.mjs](../packages/site-spec/config.mjs) unchanged. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged. |
| WS17 | Added [ws17-registry/index.mjs](../packages/site-spec/src/ws17-registry/index.mjs), [repository.mjs](../packages/site-spec/src/ws17-registry/repository.mjs), [fixtures/module-fixtures.ws17.json](../packages/site-spec/src/ws17-registry/fixtures/module-fixtures.ws17.json), its [README.md](../packages/site-spec/src/ws17-registry/README.md) and the [ws17-reconcile alias](../packages/site-spec/src/ws17-reconcile/index.mjs); re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws17`. Reuses the live WS7/WS8 foundation descriptors/renderers and WS11–WS16 slices by reference without copying templates or mutating the frozen 14-variant default registry. | Added: none. No routed mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. The Node-only CLI `catalog`/`validate`/`render` adapter stays local. | Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws17`, `ws17` script) and existing CI `site-spec` job; [config.mjs](../packages/site-spec/config.mjs) unchanged. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged. |

Shared package wiring applied in this stream only:

- [packages/site-spec/src/index.mjs](../packages/site-spec/src/index.mjs) re-exports the seven slice entry points after the unchanged router and M2 exports.
- [packages/site-spec/package.json](../packages/site-spec/package.json) adds `./ws11`–`./ws17` exports and `ws11`–`ws17` scripts while staying private, zero-dependency ESM with `start`/`test` unchanged. `ws14` runs its demo because WS14 ships no CLI adapter.
- [packages/site-spec/src/ws10-independent/review.mjs](../packages/site-spec/src/ws10-independent/review.mjs) extends its core import allowlist to the wired M3 sibling re-exports and plan-path aliases so the existing independent review keeps passing without weakening its unknown-import refusal.
- WS11 plan-path aliases under `packages/site-spec/src/{ws12-shell-hero,ws13-service-story,ws14-trust-projects,ws16-people-editorial,ws17-reconcile}/index.mjs` and matching `test/<alias>/alias.test.mjs` suites re-export the canonical slices without duplicating implementation.
- [packages/site-spec/src/ws14-trust/README.md](../packages/site-spec/src/ws14-trust/README.md) documents the existing WS14 slice so every stream has an index-linked module README; stream READMEs record the applied wiring. [packages/site-spec/test/scaffold/skeleton.test.mjs](../packages/site-spec/test/scaffold/skeleton.test.mjs) and [packages/site-spec/test/ws12-shell/contract-cli.test.mjs](../packages/site-spec/test/ws12-shell/contract-cli.test.mjs) assert the wired exports/scripts.
- [tests/m3-catalog-wiring-check.mjs](../tests/m3-catalog-wiring-check.mjs) is added and discovered automatically by the existing root `tests/*-check.mjs` glob.

## 4. Existing files that need no edits

| Existing path | Why it needs no edit |
| --- | --- |
| [.github/workflows/test.yml](../.github/workflows/test.yml) | Existing `site-spec` job already runs `npm start` and `npm test` (`node --test`) in `packages/site-spec`, which discovers all `test/ws11-confirm/` through `test/ws17-registry/` suites plus the plan-path alias suites. Existing product job still runs `npm test`, `npm run qa:distribution`, `npm run preflight:onboarding` and `node --check onboarding/worker.mjs`; root `tests/*-check.mjs` discovers the M3 catalog wiring guard. No install step, job or workflow change. |
| [package.json](../package.json) | Root `test` script, `tests/*-check.mjs` glob, scripts and devDependencies stay unchanged; no root script, dependency or workspace is needed. |
| [packages/site-spec/index.mjs](../packages/site-spec/index.mjs) | Top-level entry re-exports `src/index.mjs` and the existing design-system slice, so it automatically exposes the wired M3 slices. |
| [packages/site-spec/config.mjs](../packages/site-spec/config.mjs), [packages/site-spec/src/router.mjs](../packages/site-spec/src/router.mjs), [packages/site-spec/start.mjs](../packages/site-spec/start.mjs) | Package config, empty area router and readiness start adapter stay unchanged; no area or route is registered. |
| [onboarding/worker.mjs](../onboarding/worker.mjs) | Hosted Worker entry point; no WS11–WS17 import or route is added. Runtime behavior unchanged. |
| [onboarding/wrangler.jsonc](../onboarding/wrangler.jsonc) | Existing routes, `ASSETS`/D1/R2/analytics bindings, migration directory, vars, flags, ratelimits and compatibility date stay unchanged. No M3 catalog key, binding or flag is added. |
| [onboarding/migrations/](../onboarding/migrations/) | Existing 17-file D1 migration ledger is unchanged; M3 catalog wiring adds no migration. |
| [distribution/release-matrix.json](../distribution/release-matrix.json) | Existing surfaces and access levels are unchanged; M3 catalog wiring claims no availability or surface. |
| [site/render-site.mjs](../site/render-site.mjs), [site/render-site-bundle.mjs](../site/render-site-bundle.mjs) | Legacy v1 renderers are untouched; M3 catalog composition slices stay under `packages/site-spec` and legacy v1 specs remain on the existing renderer. |
| [packages/site-spec/design-system/](../packages/site-spec/design-system/README.md) | M1 WS4 design-system slice is unchanged and reused by the M3 slices. |
| [package-lock.json](../package-lock.json), `skills-lock.json`, `vendor/` | No dependency, lockfile, skill or vendored-asset change; no new runtime dependency. |
| [docs/M0_DEFINE_WIRING.md](M0_DEFINE_WIRING.md), [docs/M2_ENGINE_WIRING.md](M2_ENGINE_WIRING.md), [WS1-READ.md](contracts/WS1-READ.md), [WS2-DEFINE.md](contracts/WS2-DEFINE.md), [WS3-DEFINE.md](contracts/WS3-DEFINE.md), [WS4-DESIGN-SYSTEM.md](contracts/WS4-DESIGN-SYSTEM.md) | Frozen M0/M1/M2 contract and wiring records stay unchanged; M3 builds on top of them. |
| [src/ws1-read/index.mjs](../src/ws1-read/index.mjs), [src/ws2-define/index.mjs](../src/ws2-define/index.mjs), [src/ws3-define/index.mjs](../src/ws3-define/index.mjs) | Frozen M0 contract modules are unchanged and reused read-only. |
| [scripts/export-preview.mjs](../scripts/export-preview.mjs), [scripts/serve-preview.mjs](../scripts/serve-preview.mjs), [pipeline/provision-site.mjs](../pipeline/provision-site.mjs), [pipeline/verify-site.mjs](../pipeline/verify-site.mjs) | Existing v1 preview/export and publishing path is unchanged; no second publishing stack is added. |

## 5. Surfaces that do not apply

- **Router:** does not apply to M3 catalog wiring. No route is added to
  [onboarding/worker.mjs](../onboarding/worker.mjs) or
  [onboarding/wrangler.jsonc](../onboarding/wrangler.jsonc), and
  [packages/site-spec/src/router.mjs](../packages/site-spec/src/router.mjs) stays an empty area router
  with no mounted slices. WS12–WS17 are offline library/CLI slices; local preview/build output and
  plan-path aliases are not hosted routes.
- **App config / bindings:** does not apply to the hosting runtime. No Wrangler var, flag, binding,
  secret, route, ratelimit, compatibility date, release-matrix surface or provider credential is
  added or changed. Package metadata additions are limited to the `./ws11`–`./ws17` exports and
  `ws11`–`ws17` scripts; dependencies, devDependencies, root scripts and workspaces stay unchanged.
- **Migration:** does not apply. No D1 migration, file migration or migration runner is added;
  [onboarding/migrations/](../onboarding/migrations/) stays unchanged and no approval or proof
  output is committed.
- **Production runtime and live acceptance:** does not apply. WS11–WS17 stay offline under
  `packages/site-spec`; no provider call, deployment, publication or hosted behavior changes. WS15's
  contact form remains visibly unavailable without a declared caller-supplied approved adapter;
  WS17's reconciliation is offline evidence only; WS11's plan cannot self-approve.
- **Duplicate packages:** `packages/design-system/`, `packages/site-engine/` and
  `src/design-renderer/` remain absent; npm workspaces remain absent.

## 6. Verification

```sh
node --test packages/site-spec/test/ws11-confirm/*.test.mjs
node --test packages/site-spec/test/ws12-shell/*.test.mjs
node --test packages/site-spec/test/ws13-service/*.test.mjs
node --test packages/site-spec/test/ws14-trust/*.test.mjs
node --test packages/site-spec/test/ws15-conversion/*.test.mjs
node --test packages/site-spec/test/ws16-people/*.test.mjs
node --test packages/site-spec/test/ws17-registry/*.test.mjs
node --test packages/site-spec/test/ws12-shell-hero/*.test.mjs
node --test packages/site-spec/test/ws13-service-story/*.test.mjs
node --test packages/site-spec/test/ws14-trust-projects/*.test.mjs
node --test packages/site-spec/test/ws16-people-editorial/*.test.mjs
node --test packages/site-spec/test/ws17-reconcile/*.test.mjs
node --test tests/m2-engine-wiring-check.mjs
node --test tests/m3-catalog-wiring-check.mjs
npm --prefix packages/site-spec test
npm test
npm run qa:distribution
```

The wiring guard checks that every stream is reached through the existing CI entry points, every
link in the shared indexes and this record resolves, WS11 plan-path aliases resolve without
duplicate implementation, the index/router/app-config/migration map stays accurate, the package
exports and scripts resolve, existing Worker/Wrangler/migration/release-matrix values stay
unchanged, and the wired WS17 reconciliation report validator accepts an exact report while
refusing stale or substituted digest evidence without invoking callbacks.
