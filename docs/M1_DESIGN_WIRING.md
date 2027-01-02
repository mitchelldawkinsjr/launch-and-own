# M1 design-cleanup wiring — indexes, CI, app config and migrations

**Status: wired offline; WS33–WS36 suites run through the existing `site-spec` CI job, their browser specs run through the existing Playwright browser workflow, and the wiring guard plus acceptance harness run through root `npm test`. This milestone is a cleanup pass over existing offline renderers and design-system modules; it adds no source slice, package export, CLI script, production route, Worker import, Wrangler key/binding, D1 migration, runtime dependency, npm workspace or release-matrix surface. No deployment or live-service acceptance is claimed.** This record is `M1_DESIGN_WIRING.md`.
Wired 2027-01-02 for the M1 design-cleanup milestone (hub
[#433](https://github.com/mitchelldawkinsjr/launch-and-own/issues/433), work thread
[#439](https://github.com/mitchelldawkinsjr/launch-and-own/issues/439), streams WS33–WS36).
Acceptance harness (workstream E): [tests/m1-acceptance/README.md](../tests/m1-acceptance/README.md).

This stream links the four M1 design-cleanup streams into the shared documentation indexes and
confirms the existing CI entry points already discover every new suite. It keeps existing
bindings and configuration values unchanged. The only Approved milestone configuration/check
change is WS36's shared local stylesheet support in the existing content-security-policy,
preview, export and page-size checks under `src/ws3-define/` and `packages/site-spec/`, already
implemented by WS36 and verified by its suite. A green offline/browser suite is not owner
release approval, deployment or live-service acceptance.

## 1. Wired surfaces at a glance

| Stream | Behavior | Tests | Browser spec | Verification command | Status |
| --- | --- | --- | --- | --- | --- |
| WS33 — remove fixed renderer captions and panel labels | No-picture sections render text-only layouts; renderers never invent media captions/labels; all six bundled samples pass the wording audit | [test/ws33-remove/renderer-captions.test.mjs](../packages/site-spec/test/ws33-remove/renderer-captions.test.mjs) ([tests](../packages/site-spec/test/ws33-remove/)) | Covered by the shared acceptance spec [tests/m1-acceptance/browser.spec.mjs](../tests/m1-acceptance/browser.spec.mjs) | `node --test packages/site-spec/test/ws33-remove/*.test.mjs` | Implemented offline slice; edits existing renderers and fixtures, adds no package module |
| WS34 — common container edges, count-fit card rows, heading spacing and aligned page titles | Every section shares one container edge, card rows fit their card count, headings are spaced from card rows and page titles align with content | [test/ws34-give/layout-rules.test.mjs](../packages/site-spec/test/ws34-give/layout-rules.test.mjs) ([tests](../packages/site-spec/test/ws34-give/)) | [tests/ws34-give/alignment.spec.mjs](../tests/ws34-give/alignment.spec.mjs) | `node --test packages/site-spec/test/ws34-give/*.test.mjs` · `npx playwright test tests/ws34-give/alignment.spec.mjs` | Implemented offline/browser slice; edits existing design-system and variant styles, adds no package module |
| WS35 — one phone Menu button pattern and single-slide `hero.slider` | `navigation.classic`, `navigation.centered`, `navigation.overlay` and shell headers share one phone Menu disclosure with inline desktop links; `hero.slider` shows one slide at every breakpoint including desktop | [test/ws35-use/menu-slider.test.mjs](../packages/site-spec/test/ws35-use/menu-slider.test.mjs) ([tests](../packages/site-spec/test/ws35-use/)) | [tests/ws35-use/menu-slider.spec.mjs](../tests/ws35-use/menu-slider.spec.mjs) | `node --test packages/site-spec/test/ws35-use/*.test.mjs` · `npx playwright test tests/ws35-use/menu-slider.spec.mjs` | Implemented offline/browser slice; edits existing navigation renderers/styles and keeps `hero.slider` in presets, adds no package module |
| WS36 — one shared local stylesheet per site | Each of the six sites shares one local `site.css` across its 23 pages under CSP, with preview/export/page-size checks updated to match and strong consistency/integrity bindings | [test/ws36-move/stylesheet.test.mjs](../packages/site-spec/test/ws36-move/stylesheet.test.mjs) ([tests](../packages/site-spec/test/ws36-move/)) | [tests/ws36-move/shared-stylesheet.spec.mjs](../tests/ws36-move/shared-stylesheet.spec.mjs) | `node --test packages/site-spec/test/ws36-move/*.test.mjs` · `npx playwright test tests/ws36-move/shared-stylesheet.spec.mjs` | Implemented offline/browser slice; edits existing composition/CSP/export checks and evidence, adds no package module |
| Acceptance harness (workstream E) | AC-001 engine-wording/alignment fixtures and screenshots at 375, 768 and 1440px across the six bundled samples; AC-002 site-spec gate check | [tests/m1-acceptance.test.mjs](../tests/m1-acceptance.test.mjs) · [tests/m1-acceptance-check.mjs](../tests/m1-acceptance-check.mjs) · [tests/m1-acceptance/fixtures.mjs](../tests/m1-acceptance/fixtures.mjs) | [tests/m1-acceptance/browser.spec.mjs](../tests/m1-acceptance/browser.spec.mjs) · [tests/m1-acceptance/evaluators.spec.mjs](../tests/m1-acceptance/evaluators.spec.mjs) | `node --test tests/m1-acceptance.test.mjs` · `node --test tests/m1-acceptance-check.mjs` · `npx playwright test tests/m1-acceptance/browser.spec.mjs tests/m1-acceptance/evaluators.spec.mjs` | Verification-only harness; `m1-acceptance-check.mjs` runs through root `npm test` and spawns `m1-acceptance.test.mjs`; AC-002 stays skipped there because the existing `site-spec` CI job runs that suite directly |
| Wiring guard | Links, CI discovery, surface map and unchanged configuration checks | [tests/m1-design-wiring-check.mjs](../tests/m1-design-wiring-check.mjs) | — | `node --test tests/m1-design-wiring-check.mjs` | Wired into existing root `npm test` / CI through `tests/*-check.mjs` |

The package command `npm --prefix packages/site-spec test` runs every `test/**/*.test.mjs` suite
with `node --test`. The existing `site-spec` job in
[.github/workflows/test.yml](../.github/workflows/test.yml) runs `npm start` and `npm test` from
`packages/site-spec` with no install step and discovers `test/ws33-remove/`, `test/ws34-give/`,
`test/ws35-use/` and `test/ws36-move/` alongside the existing suites. The existing browser job in
[.github/workflows/onboarding-browser.yml](../.github/workflows/onboarding-browser.yml) runs
`npm run test:browser`; [playwright.config.mjs](../playwright.config.mjs) scans `testDir: './tests'`
and therefore discovers the acceptance spec plus `tests/ws34-give/alignment.spec.mjs`,
`tests/ws35-use/menu-slider.spec.mjs` and `tests/ws36-move/shared-stylesheet.spec.mjs` without a
workflow change. Root `npm test` discovers this stream's wiring guard and the acceptance check
through the existing `tests/*-check.mjs` glob, and the acceptance check spawns
[`tests/m1-acceptance.test.mjs`](../tests/m1-acceptance.test.mjs), so no workflow or root script
edit is required.

## 2. M1 cleanup notes and offline evidence

- **WS33 renderer cleanup:** existing renderers under
  [ws6-implement/renderers.mjs](../packages/site-spec/src/ws6-implement/renderers.mjs),
  [ws7-implement/renderers.mjs](../packages/site-spec/src/ws7-implement/renderers.mjs),
  [ws12-shell/renderers.mjs](../packages/site-spec/src/ws12-shell/renderers.mjs) and
  [ws13-service/renderers.mjs](../packages/site-spec/src/ws13-service/renderers.mjs) (plus demo
  labels and bundled fixtures) stop inventing media captions/panels. The six bundled samples are
  composed through the public WS20 entry and audited for engine wording. No new renderer module
  or index is introduced.
- **WS34 layout rules:** existing [design-system/styles.mjs](../packages/site-spec/design-system/styles.mjs)
  and variant styles ([ws7](../packages/site-spec/src/ws7-implement/styles.mjs),
  [ws12](../packages/site-spec/src/ws12-shell/styles.mjs),
  [ws13](../packages/site-spec/src/ws13-service/styles.mjs),
  [ws15](../packages/site-spec/src/ws15-conversion/styles.mjs),
  [ws16](../packages/site-spec/src/ws16-people/styles.mjs)) share one container-edge rule,
  count-fit card rows, heading spacing and title alignment. The committed snapshots and M4/WS9/WS21/WS22
  evidence were refreshed upstream by the stream; this wiring adds no duplicate fixtures.
- **WS35 navigation and slider:** existing [design-system/primitives.mjs](../packages/site-spec/design-system/primitives.mjs)
  and [design-system/styles.mjs](../packages/site-spec/design-system/styles.mjs), plus
  [ws6](../packages/site-spec/src/ws6-implement/renderers.mjs),
  [ws7](../packages/site-spec/src/ws7-implement/renderers.mjs),
  [ws12](../packages/site-spec/src/ws12-shell/renderers.mjs),
  [ws19](../packages/site-spec/src/ws19-multi/renderers.mjs) renderers and styles use one phone
  Menu disclosure; `hero.slider` remains in the wellness-creator preset and shows one slide at a
  time at every viewport. [M4_WEBSITE_WIRING.md](M4_WEBSITE_WIRING.md) records the separately
  versioned `WS23_M4_WS35_CANDIDATE` evidence with fresh-owner-approval required; no approval is
  committed.
- **WS36 shared local stylesheet:** existing composition and validation paths
  ([ws6-implement/local-assets.mjs](../packages/site-spec/src/ws6-implement/local-assets.mjs),
  [ws6-implement/compose.mjs](../packages/site-spec/src/ws6-implement/compose.mjs),
  [ws19-multi/compose.mjs](../packages/site-spec/src/ws19-multi/compose.mjs),
  [ws20-local/validation.mjs](../packages/site-spec/src/ws20-local/validation.mjs),
  [ws20-local/cli.mjs](../packages/site-spec/src/ws20-local/cli.mjs),
  [ws23-verify/contract.js](../packages/site-spec/src/ws23-verify/contract.js),
  [ws26-deterministic/exporter.js](../packages/site-spec/src/ws26-deterministic/exporter.js),
  [ws27-standalone/validate.js](../packages/site-spec/src/ws27-standalone/validate.js)) and the
  approved safety/render-contract checks ([safety.mjs](../src/ws3-define/safety.mjs),
  [render-contract.mjs](../src/ws3-define/render-contract.mjs)) accept and bind one shared local
  `site.css` per site while keeping the 32768-byte HTML page budget and the
  `style-src 'self'` CSP. The regenerated M4 evidence is versioned as
  `WS23_M4_WS36_CANDIDATE` and requires fresh owner approval; no approval is committed.
- **Acceptance evidence:** [tests/m1-acceptance/fixtures.mjs](../tests/m1-acceptance/fixtures.mjs)
  composes the six bundled samples through `composeWs20Preview()`, checks engine wording, and drives
  the Playwright `AC-001` spec that attaches rendered full-page screenshots at 375, 768 and 1440px
  while checking section/title alignment and rendered wording. The existing browser job runs it
  with the other browser specs. Screenshots and committed evidence are offline/loopback evidence,
  not deployment or live acceptance.

## 3. Index, router, app config and migration map

"Added: none" means the surface does not apply to that stream. A reused entry is an existing file
the stream references or extends without adding a new package module, route, config value or
migration. No WS33–WS36 source slice directory, package export or CLI script exists; the streams
work through the existing M2–M4 entries and tests.

| Stream | Index added / reused | Router added / reused | App config added / reused | Migration added / reused |
| --- | --- | --- | --- | --- |
| WS33 | Added: none to package source indexes. Added [test/ws33-remove/renderer-captions.test.mjs](../packages/site-spec/test/ws33-remove/renderer-captions.test.mjs) under the existing `test/` discovery tree; reuses unchanged [packages/site-spec/src/index.mjs](../packages/site-spec/src/index.mjs), [packages/site-spec/index.mjs](../packages/site-spec/index.mjs), existing renderer entries ([ws6](../packages/site-spec/src/ws6-implement/renderers.mjs), [ws7](../packages/site-spec/src/ws7-implement/renderers.mjs), [ws12](../packages/site-spec/src/ws12-shell/renderers.mjs), [ws13](../packages/site-spec/src/ws13-service/renderers.mjs)) and the WS20 fixture [registry.ws20.json](../packages/site-spec/src/ws20-local/fixtures/registry.ws20.json) read-only. | Added: none. No route or mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged; the shared acceptance browser spec serves composed files over loopback only. | Added: none. Reuses unchanged [packages/site-spec/package.json](../packages/site-spec/package.json), [packages/site-spec/config.mjs](../packages/site-spec/config.mjs) and root [package.json](../package.json); no dependency, binding or Wrangler key is added. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) is unchanged. |
| WS34 | Added: none to package source indexes. Added [test/ws34-give/layout-rules.test.mjs](../packages/site-spec/test/ws34-give/layout-rules.test.mjs) and [tests/ws34-give/alignment.spec.mjs](../tests/ws34-give/alignment.spec.mjs); reuses unchanged shared entries and edits existing design-system/variant styles ([design-system/styles.mjs](../packages/site-spec/design-system/styles.mjs), [ws7](../packages/site-spec/src/ws7-implement/styles.mjs), [ws12](../packages/site-spec/src/ws12-shell/styles.mjs), [ws13](../packages/site-spec/src/ws13-service/styles.mjs), [ws15](../packages/site-spec/src/ws15-conversion/styles.mjs), [ws16](../packages/site-spec/src/ws16-people/styles.mjs)), plus [tests/m1-acceptance/fixtures.mjs](../tests/m1-acceptance/fixtures.mjs) read-only. | Added: none. No route or mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged; the Playwright spec checks generated pages only. | Added: none. Reuses unchanged package manifests and [config.mjs](../packages/site-spec/config.mjs); no Wrangler key, binding, route or release-matrix value changes. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) is unchanged. |
| WS35 | Added: none to package source indexes. Added [test/ws35-use/menu-slider.test.mjs](../packages/site-spec/test/ws35-use/menu-slider.test.mjs) and [tests/ws35-use/menu-slider.spec.mjs](../tests/ws35-use/menu-slider.spec.mjs); reuses existing renderer/style entries ([design-system/primitives.mjs](../packages/site-spec/design-system/primitives.mjs), [design-system/styles.mjs](../packages/site-spec/design-system/styles.mjs), [ws6](../packages/site-spec/src/ws6-implement/renderers.mjs), [ws7](../packages/site-spec/src/ws7-implement/renderers.mjs), [ws12](../packages/site-spec/src/ws12-shell/renderers.mjs), [ws19](../packages/site-spec/src/ws19-multi/renderers.mjs)) and the M4 candidate evidence linked from [M4_WEBSITE_WIRING.md](M4_WEBSITE_WIRING.md). | Added: none. No route or mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged; browser spec checks generated pages only. | Added: none. Reuses unchanged package manifests and [config.mjs](../packages/site-spec/config.mjs); no Wrangler key, binding, route or release-matrix value changes. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) is unchanged. |
| WS36 | Added: none to package source indexes. Added [test/ws36-move/stylesheet.test.mjs](../packages/site-spec/test/ws36-move/stylesheet.test.mjs) and [tests/ws36-move/shared-stylesheet.spec.mjs](../tests/ws36-move/shared-stylesheet.spec.mjs); reuses and updates existing composition, CSP, preview/export and validation paths ([safety.mjs](../src/ws3-define/safety.mjs), [render-contract.mjs](../src/ws3-define/render-contract.mjs), [ws6 local assets](../packages/site-spec/src/ws6-implement/local-assets.mjs), [ws19 compose](../packages/site-spec/src/ws19-multi/compose.mjs), [ws20 validation](../packages/site-spec/src/ws20-local/validation.mjs), [ws23 contract](../packages/site-spec/src/ws23-verify/contract.js), [ws26 exporter](../packages/site-spec/src/ws26-deterministic/exporter.js), [ws27 validate](../packages/site-spec/src/ws27-standalone/validate.js)) and the separately versioned M4 candidate evidence. | Added: none. No route or mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged; loopback preview serves local files only. | Added: none to hosting config. Approved WS36 changes are content-security-policy/preview/export/page-size checks in the existing source/package modules, not Wrangler variables, bindings, package scripts or runtime app config; package manifests and [config.mjs](../packages/site-spec/config.mjs) stay unchanged. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) is unchanged. |

Reused existing files that need no edits by this wiring stream (linked or referenced rather than
copied): [packages/site-spec/src/index.mjs](../packages/site-spec/src/index.mjs),
[packages/site-spec/index.mjs](../packages/site-spec/index.mjs),
[packages/site-spec/package.json](../packages/site-spec/package.json),
[packages/site-spec/config.mjs](../packages/site-spec/config.mjs),
[packages/site-spec/src/router.mjs](../packages/site-spec/src/router.mjs),
[packages/site-spec/start.mjs](../packages/site-spec/start.mjs),
[packages/site-spec/test/scaffold/skeleton.test.mjs](../packages/site-spec/test/scaffold/skeleton.test.mjs),
[packages/site-spec/test/README.md](../packages/site-spec/test/README.md),
[packages/site-spec/design-system/README.md](../packages/site-spec/design-system/README.md),
[src/ws1-read/index.mjs](../src/ws1-read/index.mjs),
[src/ws2-define/index.mjs](../src/ws2-define/index.mjs),
[src/ws3-define/index.mjs](../src/ws3-define/index.mjs),
[onboarding/worker.mjs](../onboarding/worker.mjs),
[onboarding/wrangler.jsonc](../onboarding/wrangler.jsonc),
[onboarding/migrations/](../onboarding/migrations/),
[distribution/release-matrix.json](../distribution/release-matrix.json),
[package.json](../package.json), [package-lock.json](../package-lock.json),
[.github/workflows/test.yml](../.github/workflows/test.yml),
[.github/workflows/onboarding-browser.yml](../.github/workflows/onboarding-browser.yml),
[playwright.config.mjs](../playwright.config.mjs),
[site/render-site.mjs](../site/render-site.mjs),
[site/render-site-bundle.mjs](../site/render-site-bundle.mjs),
[scripts/export-preview.mjs](../scripts/export-preview.mjs),
[scripts/serve-preview.mjs](../scripts/serve-preview.mjs),
[M0_DEFINE_WIRING.md](M0_DEFINE_WIRING.md),
[M2_ENGINE_WIRING.md](M2_ENGINE_WIRING.md),
[M3_CATALOG_WIRING.md](M3_CATALOG_WIRING.md),
[M4_WEBSITE_WIRING.md](M4_WEBSITE_WIRING.md),
[M5_WEBSITE_WIRING.md](M5_WEBSITE_WIRING.md),
[M6_WEBSITE_WIRING.md](M6_WEBSITE_WIRING.md),
[WS4-DESIGN-SYSTEM.md](contracts/WS4-DESIGN-SYSTEM.md) and
[tests/m1-acceptance/README.md](../tests/m1-acceptance/README.md).

## 4. Wiring changes applied

- [README.md](../README.md), [AGENTS.md](../AGENTS.md) and [docs/README.md](README.md) link the four
  M1 design-cleanup streams, their test suites and browser specs, the acceptance harness, this
  wiring record and the wiring check, including the existing files that need no edits.
- [packages/site-spec/README.md](../packages/site-spec/README.md),
  [packages/site-spec/src/README.md](../packages/site-spec/src/README.md) and
  [packages/site-spec/test/README.md](../packages/site-spec/test/README.md) link the M1 cleanup
  suites, the wiring record and the wiring check.
- [tests/m1-design-wiring-check.mjs](../tests/m1-design-wiring-check.mjs) verifies CI discovery,
  markdown link resolution, the per-stream index/router/app-config/migration map, unchanged
  bindings/config/migrations/release matrix, production isolation and empty-router boundaries.
- No package manifest, package export, CLI script, skeleton test or `.github/workflows/*` edit is
  needed: all new Node suites live under `packages/site-spec/test/**`, all new browser specs live
  under `tests/**` matching `testDir: './tests'`, and the new wiring guard matches
  `tests/*-check.mjs`.

## 5. Existing files that need no edits

| Existing path | Why no edit is required |
| --- | --- |
| [.github/workflows/test.yml](../.github/workflows/test.yml) | Existing `site-spec` job runs `npm start` and `npm test` (`node --test`) in `packages/site-spec`, discovering `test/ws33-remove/` through `test/ws36-move/`. Existing product job runs root `npm test`, `npm run qa:distribution`, `npm run preflight:onboarding` and `node --check onboarding/worker.mjs`; `tests/*-check.mjs` discovers the M1 acceptance check and wiring guard. No install step, job or workflow change. |
| [.github/workflows/onboarding-browser.yml](../.github/workflows/onboarding-browser.yml) and [playwright.config.mjs](../playwright.config.mjs) | Existing browser job runs `npm run test:browser`; `testDir: './tests'` discovers the acceptance and WS34–WS36 browser specs with no workflow, dependency or config change. |
| [package.json](../package.json) and [package-lock.json](../package-lock.json) | Root scripts, devDependencies and lockfile stay unchanged; `tests/*-check.mjs` already discovers the new wiring guard and the acceptance check spawns `tests/m1-acceptance.test.mjs`. |
| [packages/site-spec/package.json](../packages/site-spec/package.json) and [packages/site-spec/test/scaffold/skeleton.test.mjs](../packages/site-spec/test/scaffold/skeleton.test.mjs) | No new source slice or package export/script exists; existing `./ws5`–`./ws32` exports and scripts remain byte-unchanged and `start`/`test` stay unchanged. |
| [packages/site-spec/index.mjs](../packages/site-spec/index.mjs) and [packages/site-spec/src/index.mjs](../packages/site-spec/src/index.mjs) | Existing entries already expose every module WS33–WS36 modify; no new re-export is needed. |
| [packages/site-spec/config.mjs](../packages/site-spec/config.mjs), [packages/site-spec/src/router.mjs](../packages/site-spec/src/router.mjs) and [packages/site-spec/start.mjs](../packages/site-spec/start.mjs) | Package config, empty area router and start readiness stay unchanged; no area, mount or route is added. |
| [onboarding/worker.mjs](../onboarding/worker.mjs) | Hosted Worker behavior, routes and imports stay unchanged; no M1 cleanup module is imported and no route is added. |
| [onboarding/wrangler.jsonc](../onboarding/wrangler.jsonc) | Existing routes, `ASSETS`/D1/R2/analytics bindings, migration directory, vars, flags, ratelimits and compatibility date stay unchanged. No M1 cleanup key, binding or flag is added. |
| [onboarding/migrations/](../onboarding/migrations/) | Existing 17-file D1 migration ledger is unchanged; M1 cleanup wiring adds no migration. |
| [distribution/release-matrix.json](../distribution/release-matrix.json) | Existing surfaces and access levels are unchanged; M1 cleanup wiring claims no availability or surface and does not edit the matrix. |
| [site/render-site.mjs](../site/render-site.mjs), [site/render-site-bundle.mjs](../site/render-site-bundle.mjs), [scripts/export-preview.mjs](../scripts/export-preview.mjs), [scripts/serve-preview.mjs](../scripts/serve-preview.mjs) | Legacy v1 renderer/export/preview path is unchanged and reused read-only; WS33–WS36 work stays inside `packages/site-spec` and its existing design-system/renderer modules. |
| [packages/site-spec/design-system/README.md](../packages/site-spec/design-system/README.md) and [docs/contracts/WS4-DESIGN-SYSTEM.md](contracts/WS4-DESIGN-SYSTEM.md) | WS4 design-system index/contract record stays valid; WS33–WS36 edit existing implementation modules and tests without adding a competing design system. |
| [docs/M0_DEFINE_WIRING.md](M0_DEFINE_WIRING.md), [docs/M2_ENGINE_WIRING.md](M2_ENGINE_WIRING.md), [docs/M3_CATALOG_WIRING.md](M3_CATALOG_WIRING.md), [docs/M4_WEBSITE_WIRING.md](M4_WEBSITE_WIRING.md), [docs/M5_WEBSITE_WIRING.md](M5_WEBSITE_WIRING.md), [docs/M6_WEBSITE_WIRING.md](M6_WEBSITE_WIRING.md) | Prior wiring records stay unchanged by this wiring stream; M4 already records the upstream WS35/WS36 candidate evidence notes. |
| [src/ws1-read/index.mjs](../src/ws1-read/index.mjs), [src/ws2-define/index.mjs](../src/ws2-define/index.mjs), [src/ws3-define/index.mjs](../src/ws3-define/index.mjs) | Frozen M0 contract entries stay present; WS36's approved safety/render-contract check updates were made upstream in their owning stream and are verified by its suite. |

## 6. Surfaces that do not apply

- **Router:** does not apply to M1 design-cleanup wiring. No route is added to
  [onboarding/worker.mjs](../onboarding/worker.mjs) or
  [onboarding/wrangler.jsonc](../onboarding/wrangler.jsonc), and
  [packages/site-spec/src/router.mjs](../packages/site-spec/src/router.mjs) stays an empty area router
  with no mounted slices. The acceptance/WS34–WS36 browser specs serve composed files over loopback
  during tests only.
- **App config / bindings:** does not apply to the hosting runtime. No Wrangler var, flag, binding,
  secret, route, ratelimit, compatibility date, release-matrix surface or provider credential is
  added or changed. No package export, CLI script, dependency, devDependency, workspace or root
  script is added. WS36's approved CSP/preview/export/page-size check updates live in existing
  source/package modules and are verified by its suite, not in runtime app config.
- **Migration:** does not apply. No D1 migration, file migration or migration runner is added;
  [onboarding/migrations/](../onboarding/migrations/) stays unchanged.
- **Production runtime, provider calls, publication, spend and live acceptance:** does not apply to
  hosted production. WS33–WS36 stay offline under `packages/site-spec` and browser tests run
  locally against loopback-served files; no provider call, spend, OAuth scope change, pilot start,
  release issue, deployment, publication or hosted behavior changes. No owner approval or release
  record is fabricated; the WS35/WS36 candidate M4 evidence remains `ready-for-owner-release-review`
  with fresh owner approval required. A green offline/browser suite is not owner approval,
  acceptance, deployment or live-service acceptance.
- **Duplicate packages / aliases:** `packages/design-system/`, `packages/site-engine/` and
  `src/design-renderer/` remain absent; npm workspaces remain absent; no M1 cleanup path alias is
  added.
- **Full-browser CI locally:** the `site-spec` job remains Node-only and zero-install; real-browser
  screenshot/alignment checks run in the existing Playwright browser workflow, not inside
  `npm --prefix packages/site-spec test`.

## 7. Verification

```sh
node --test tests/m1-design-wiring-check.mjs
node --test packages/site-spec/test/ws33-remove/*.test.mjs
node --test packages/site-spec/test/ws34-give/*.test.mjs
node --test packages/site-spec/test/ws35-use/*.test.mjs
node --test packages/site-spec/test/ws36-move/*.test.mjs
node --test tests/m1-acceptance.test.mjs
node --test tests/m1-acceptance-check.mjs
npx playwright test tests/m1-acceptance/browser.spec.mjs tests/m1-acceptance/evaluators.spec.mjs
npx playwright test tests/ws34-give/alignment.spec.mjs
npx playwright test tests/ws35-use/menu-slider.spec.mjs
npx playwright test tests/ws36-move/shared-stylesheet.spec.mjs
npm --prefix packages/site-spec test
npm test
npm run qa:distribution
```

`npm --prefix packages/site-spec test` is the existing `site-spec` CI entry point and satisfies
AC-002. The Playwright acceptance spec (`tests/m1-acceptance/browser.spec.mjs`) is the AC-001
rendered screenshot/alignment/wording proof at 375, 768 and 1440px across all six bundled samples.
The wiring guard checks that every M1 cleanup suite and browser spec exists and is discovered by
the existing CI entry points, every link in the shared indexes and this record resolves, the
index/router/app-config/migration map stays accurate, and existing bindings, configuration values,
migrations, release matrix and production isolation stay unchanged.
