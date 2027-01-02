# M4 industry-preset, multi-page, catalog and visual-QA wiring — indexes, CI, app config and migrations

**Status: wired offline; WS18–WS22 suites run through the existing `site-spec` CI entry point and the wiring guard runs through root `npm test`. The WS22 handoff is `ready-for-owner-release-review` with the exact accepted catalog revision recorded below and `selfApproved: false`; it is not owner release approval, WCAG certification, deployment or live-service acceptance.** This record is `M4_WEBSITE_WIRING.md`.
Wired 2026-12-30 for the M4 website-architecture milestone (industry presets, multi-page content, local catalog/preview, visual QA and independent review; hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work thread
[#384](https://github.com/mitchelldawkinsjr/launch-and-own/issues/384)).

This stream links the five M4 implementation slices (WS18–WS22) into the shared package entry,
package manifest, documentation indexes and the existing CI entry points. It adds no route, Worker
import, Wrangler key or binding change, D1 migration, runtime dependency, npm workspace or
release-matrix surface. Existing bindings and configuration values stay unchanged; onboarding
behavior and service availability are unchanged.

## 1. Wired surfaces at a glance

| Stream | Module README | Pure index entry point | Tests | Verification command | Status |
| --- | --- | --- | --- | --- | --- |
| WS18 — industry presets (nonprofit, home services, wellness/creator, professional services) | [ws18-industry/README.md](../packages/site-spec/src/ws18-industry/README.md) | [packages/site-spec/src/ws18-industry/index.mjs](../packages/site-spec/src/ws18-industry/index.mjs) | [test/ws18-industry/](../packages/site-spec/test/ws18-industry/) | `node --test packages/site-spec/test/ws18-industry/*.test.mjs` | Implemented offline slice; four fictional editable demos on the shared 35-variant catalog with owned CSS-only artwork |
| WS19 — multi-page and one-page composition | [ws19-multi/README.md](../packages/site-spec/src/ws19-multi/README.md) | [packages/site-spec/src/ws19-multi/index.mjs](../packages/site-spec/src/ws19-multi/index.mjs) | [test/ws19-multi/](../packages/site-spec/test/ws19-multi/) | `node --test packages/site-spec/test/ws19-multi/*.test.mjs` | Implemented offline slice; seven page types, collection routes, breadcrumbs, SEO/canonical/sitemap, exact preview and one-page layout |
| WS20 — local module catalog and website preview | [ws20-local/README.md](../packages/site-spec/src/ws20-local/README.md) | [packages/site-spec/src/ws20-local/index.mjs](../packages/site-spec/src/ws20-local/index.mjs) | [test/ws20-local/](../packages/site-spec/test/ws20-local/) | `node --test packages/site-spec/test/ws20-local/*.test.mjs` | Implemented offline slice; machine-readable 35-variant registry, generated config, 108-file local preview, loopback-only server, snapshots and [authoring docs](../packages/site-spec/src/ws20-local/AUTHORING.md) |
| WS21 — continuous QA, browser evidence and independent visual review | [ws21-run/README.md](../packages/site-spec/src/ws21-run/README.md) | [packages/site-spec/src/ws21-run/index.mjs](../packages/site-spec/src/ws21-run/index.mjs) | [test/ws21-run/](../packages/site-spec/test/ws21-run/) | `node --test packages/site-spec/test/ws21-run/*.test.mjs` | Implemented offline/browser QA slice; 282/282 audits with zero axe-core WCAG 2.2 AA violations at 375/768/1440 and accepted independent visual review; no certification claim |
| WS22 — independent integration review, measured mobile performance and release handoff | [ws22-independent/README.md](../packages/site-spec/src/ws22-independent/README.md) | [packages/site-spec/src/ws22-independent/index.mjs](../packages/site-spec/src/ws22-independent/index.mjs) | [test/ws22-independent/](../packages/site-spec/test/ws22-independent/) | `node --test packages/site-spec/test/ws22-independent/*.test.mjs` | Implemented offline review slice; 9/9 areas pass, 6/6 representative landing pages met loopback mobile Lighthouse targets, handoff ready for owner release review only |
| Wiring guard | [packages/site-spec/README.md](../packages/site-spec/README.md) | [packages/site-spec/src/index.mjs](../packages/site-spec/src/index.mjs) | [tests/m4-website-wiring-check.mjs](../tests/m4-website-wiring-check.mjs) | `node --test tests/m4-website-wiring-check.mjs` | Wired into existing root `npm test` / CI |

The package command `npm --prefix packages/site-spec test` runs every `test/**/*.test.mjs` suite
with `node --test`, and the existing `site-spec` job in
[.github/workflows/test.yml](../.github/workflows/test.yml) runs both `npm start` and `npm test`
from `packages/site-spec` with no install step. That discovers `test/ws18-industry/` through
`test/ws22-independent/`. Root `npm test` discovers this stream's wiring guard through the existing
`tests/*-check.mjs` glob; no workflow or root script edit is required.

## 2. Accepted catalog revision and offline evidence

WS22 pins the exact accepted catalog revision and records the independent review, browser QA and
measured performance evidence. The compliance record is
[release-handoff.md](../packages/site-spec/test/ws22-independent/evidence/release-handoff.md) and
[release-handoff.json](../packages/site-spec/test/ws22-independent/evidence/release-handoff.json),
with digests in
[review-report.json](../packages/site-spec/test/ws22-independent/evidence/review-report.json) and
[performance-report.json](../packages/site-spec/test/ws22-independent/evidence/performance-report.json).

### Historical M4 acceptance baseline (preserved)

`WS23_M4_ACCEPTED_BASELINE` preserves the original accepted M4 owner-approval baseline byte-for-byte,
including its original catalog revision. Later byte-changing milestones must not replace this pin or
carry its approval forward.

| Field | Digest / value |
| --- | --- |
| WS17 registry | `91d372772d133fe2024ee94f76375ee9973407e0d7d43d44bf560d294ecef405` |
| WS17 catalog | `5e68de7b08a72a2fad7c626e4cad143c035d0d4406c99c31f3a23ed6b0c355b5` |
| WS20 catalog | `bcd76831dab6cdfe82f9838a492ed5f6ff91d854439a3f666463fce72e38a747` |
| WS20 config | `92eb5b2fecc7121ecd19baf0989599a480efcebe0698786a7130f6cf519919ef` |
| WS20 registry (`registry.json` SHA-256) | `67f30aef4af55e389cb9a5b1eae1ae28d8cf49472a114766eae393d6c83f17eb` |
| WS20 preview | `3026128d240d420ab0ac22ecbf737983a664b60522968a7022d46287746bc4b1` |
| WS21 matrix | `1eedae7022481484` |
| WS22 review | `1d6bbcc17611d561608a411ec201921c5f29f9e8022bf967d33acc8195c0885f` |
| WS22 handoff | `652208db6de161e068148066ed9d24d1f738408246f2e95f710256ba2669ce2a` |
| Catalog size / bundled examples | 35 variants / 18 families across 6 examples (`industry-nonprofit`, `industry-home-services`, `industry-wellness-creator`, `industry-professional-services`, `site-multi-page-fieldnote`, `site-single-page-signal`) |

### WS35 candidate evidence (versioned separately, fresh owner approval required)

WS35 changes rendered bytes (shared phone Menu navigation pattern and single-slide `hero.slider`), so
the regenerated committed WS22 evidence is versioned as `WS23_M4_WS35_CANDIDATE` rather than
rewriting the historical baseline. It remains `ready-for-owner-release-review` with
`selfApproved: false` and `acceptanceRecorded: false`. Fresh owner release approval must bind to this
candidate handoff digest and catalog revision; an owner approval bound to the historical M4 baseline
is refused for the candidate and never reaches an export sink. No owner approval is committed.

| Field | Digest / value |
| --- | --- |
| WS20 catalog | `8afcdb65f5191c4081b0922a64f550bac3006eea35957bab260d37d638d42f23` |
| WS20 config | `36c3d116f6679e10f33875a02e6b7791d3f3fdea2fdf4b427862e4415732de61` |
| WS20 registry (`registry.json` SHA-256) | `64dfc23dafa8c077c2882d3f7fc9fd7cba0f784c5150a4cebc2e1935fbb0bb84` |
| WS20 preview | `473ef9bd25397382084f2eaa0fca2fc7fd2c550b09644146aa44c762111b76a7` |
| WS21 matrix | `68762ad10c4b1025` |
| WS22 review | `3fa5cb8ae88643ce597ceb05a178a990ec32c662c1e0cff609aaea6638c0ae15` |
| WS22 handoff (candidate) | `9eeaff1fe8a6cba97b027f15dd7af81aa56cd4f9e26dbbf92592e6178f8685f3` |

Supporting artifacts stay linked from the slice READMEs and tests: WS18 fixtures
([nonprofit](../packages/site-spec/src/ws18-industry/fixtures/industry-nonprofit.json),
[home services](../packages/site-spec/src/ws18-industry/fixtures/industry-home-services.json),
[wellness/creator](../packages/site-spec/src/ws18-industry/fixtures/industry-wellness-creator.json),
[professional services](../packages/site-spec/src/ws18-industry/fixtures/industry-professional-services.json)),
WS19 fixtures ([multi-page](../packages/site-spec/src/ws19-multi/fixtures/multi-page-fieldnote.json),
[single-page](../packages/site-spec/src/ws19-multi/fixtures/single-page-signal.json)), WS20
machine-readable registry
([registry.ws20.json](../packages/site-spec/src/ws20-local/fixtures/registry.ws20.json)) and
snapshots under [test/ws20-local/snapshots/](../packages/site-spec/test/ws20-local/snapshots/), WS21
browser evidence
([browser-report.json](../packages/site-spec/test/ws21-run/evidence/browser-report.json),
[visual-review.json](../packages/site-spec/test/ws21-run/evidence/visual-review.json),
[ci-report.json](../packages/site-spec/test/ws21-run/evidence/ci-report.json)) and WS22
[release-handoff.md](../packages/site-spec/test/ws22-independent/evidence/release-handoff.md).

The WS21 automated axe-core/keyboard/reduced-motion/overflow checks and independent visual review
target WCAG 2.2 AA for the bundled offline demos; they are not WCAG certification. The WS22
performance result (Lighthouse performance 100 and LCP under 1 s for all six representative landing
pages, CLS 0) was measured on a loopback-only static server under simulated mobile throttling, not
production hosting. The handoff remains `ready-for-owner-release-review` with `selfApproved: false`,
`ownerReleaseApprovalRequired: true` and `acceptanceRecorded: false`.

## 3. Index, router, app config and migration map

"Added: none" means the surface does not apply to that stream. A reused entry is an existing file
the stream reads, references or extends without replacing its existing values. All five slices are
offline ESM library/CLI surfaces; none registers a routed mount or adds a migration.

| Stream | Index added / reused | Router added / reused | App config added / reused | Migration added / reused |
| --- | --- | --- | --- | --- |
| WS18 | Added [ws18-industry/index.mjs](../packages/site-spec/src/ws18-industry/index.mjs), its [README.md](../packages/site-spec/src/ws18-industry/README.md) and the four editable fixtures under [fixtures/](../packages/site-spec/src/ws18-industry/fixtures/industry-nonprofit.json); re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws18` in [packages/site-spec/package.json](../packages/site-spec/package.json). Reuses [design-system/index.mjs](../packages/site-spec/design-system/index.mjs) (with owned artwork data added upstream in [primitives.mjs](../packages/site-spec/design-system/primitives.mjs)), the [WS17 registry](../packages/site-spec/src/ws17-registry/index.mjs), WS5/WS6 indexes and frozen WS2/WS3 contracts. | Added: none. No routed mount; [src/router.mjs](../packages/site-spec/src/router.mjs) stays unchanged. The Node-only CLI `validate`/`build` adapter writes local files only. | Added: none to hosting config. Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws18` export, `ws18` CLI script, zero dependencies) and unchanged [config.mjs](../packages/site-spec/config.mjs); root [package.json](../package.json) `test` glob runs the wiring guard. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) is unchanged and no spec/D1 migration is added. |
| WS19 | Added [ws19-multi/index.mjs](../packages/site-spec/src/ws19-multi/index.mjs), its [README.md](../packages/site-spec/src/ws19-multi/README.md) and the [multi-page](../packages/site-spec/src/ws19-multi/fixtures/multi-page-fieldnote.json) / [single-page](../packages/site-spec/src/ws19-multi/fixtures/single-page-signal.json) fixtures; re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws19`. Reuses [WS17 registry](../packages/site-spec/src/ws17-registry/index.mjs), WS5/WS6 indexes and WS12/WS13/WS15/WS16 supplemental style/renderer entries by reference. | Added: none. No hosted route or mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. The `routes.mjs` route plan is an internal static-site composition artifact validated by WS19, not an onboarding Worker or Wrangler route. | Added: none to hosting config. Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws19`, `ws19` script) and unchanged [config.mjs](../packages/site-spec/config.mjs); explicit-origin SEO is caller-supplied input, not app configuration. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged. |
| WS20 | Added [ws20-local/index.mjs](../packages/site-spec/src/ws20-local/index.mjs), its [README.md](../packages/site-spec/src/ws20-local/README.md), [AUTHORING.md](../packages/site-spec/src/ws20-local/AUTHORING.md), [registry.ws20.json](../packages/site-spec/src/ws20-local/fixtures/registry.ws20.json) and snapshots under [test/ws20-local/snapshots/](../packages/site-spec/test/ws20-local/snapshots/); re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws20`. Reuses live WS17/WS18/WS19/WS5/WS6/WS4 and WS2/WS3 modules through [repository.mjs](../packages/site-spec/src/ws20-local/repository.mjs) without copying templates. | Added: none. No hosted route or mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. The Node-only preview server in `cli.mjs` binds `127.0.0.1` loopback only and serves precomposed exact files from a local route map; it is not an onboarding route. | Added: none to hosting config. Generated `preview-config.json` is deterministic preview output data, not `wrangler.jsonc` or runtime app config. Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws20`, `ws20` script) and unchanged [config.mjs](../packages/site-spec/config.mjs). | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged. |
| WS21 | Added [ws21-run/index.mjs](../packages/site-spec/src/ws21-run/index.mjs), its [README.md](../packages/site-spec/src/ws21-run/README.md), browser/CI evidence under [test/ws21-run/evidence/](../packages/site-spec/test/ws21-run/evidence/visual-review.json) and screenshot/contact-sheet artifacts; re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws21`. Reuses WS17–WS20 entries via [repository.mjs](../packages/site-spec/src/ws21-run/repository.mjs), the WS20 preview bundle, root Playwright/axe devDependencies and upstream-owned slice files fixed for evidence-backed defects (no wiring edit). | Added: none. No hosted route or mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. `test/ws21-run/browser-qa.mjs` drives the local exact WS20 preview from a loopback temporary server only. | Added: none. Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws21`, `ws21` script) and unchanged [config.mjs](../packages/site-spec/config.mjs); root `devDependencies` and [.github/workflows/test.yml](../.github/workflows/test.yml) stay unchanged. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged. |
| WS22 | Added [ws22-independent/index.mjs](../packages/site-spec/src/ws22-independent/index.mjs), its [README.md](../packages/site-spec/src/ws22-independent/README.md), [performance-report.json](../packages/site-spec/test/ws22-independent/evidence/performance-report.json), [review-report.json](../packages/site-spec/test/ws22-independent/evidence/review-report.json), [release-handoff.json](../packages/site-spec/test/ws22-independent/evidence/release-handoff.json) and [release-handoff.md](../packages/site-spec/test/ws22-independent/evidence/release-handoff.md); re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws22`. Reuses [WS10 repository](../packages/site-spec/src/ws10-independent/repository.mjs), WS17–WS21 entries via [repository.mjs](../packages/site-spec/src/ws22-independent/repository.mjs) and WS21 evidence by reference. | Added: none. No hosted route or mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. The Node-only performance runner serves the local preview on `127.0.0.1` only. | Added: none. Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws22`, `ws22` script) and unchanged [config.mjs](../packages/site-spec/config.mjs). Lighthouse is invoked through ephemeral `npx` by the opt-in `test/ws22-independent/performance-qa.mjs` runner, not added as a dependency or app config. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged. |

Reused slice entry points that need no edits (imported by reference rather than copied):
[ws5-implement/index.mjs](../packages/site-spec/src/ws5-implement/index.mjs),
[ws6-implement/index.mjs](../packages/site-spec/src/ws6-implement/index.mjs),
[ws7-implement/index.mjs](../packages/site-spec/src/ws7-implement/index.mjs),
[ws10-independent/repository.mjs](../packages/site-spec/src/ws10-independent/repository.mjs),
[ws12-shell/index.mjs](../packages/site-spec/src/ws12-shell/index.mjs),
[ws13-service/index.mjs](../packages/site-spec/src/ws13-service/index.mjs),
[ws15-conversion/index.mjs](../packages/site-spec/src/ws15-conversion/index.mjs),
[ws16-people/index.mjs](../packages/site-spec/src/ws16-people/index.mjs) and
[ws17-registry/index.mjs](../packages/site-spec/src/ws17-registry/index.mjs), plus the unchanged
[design-system README](../packages/site-spec/design-system/README.md) and package boundary files.

Shared package wiring applied in this stream only:

- [packages/site-spec/src/index.mjs](../packages/site-spec/src/index.mjs) re-exports the five M4 slice entry points after the existing M3 exports.
- [packages/site-spec/package.json](../packages/site-spec/package.json) adds `./ws18`–`./ws22` exports and `ws18`–`ws22` scripts while staying private, zero-dependency ESM with `start`/`test` unchanged.
- [packages/site-spec/src/ws10-independent/review.mjs](../packages/site-spec/src/ws10-independent/review.mjs) extends its core import allowlist to the wired M4 sibling re-exports so the existing independent review keeps passing without weakening its unknown-import refusal.
- No M4 path aliases are needed: WS18–WS22 already deliver their canonical `ws18-industry`, `ws19-multi`, `ws20-local`, `ws21-run` and `ws22-independent` directories from their contracts.
- The generic `digestText` helper is exported by WS19, WS21 and WS22; ESM ambiguous star re-export keeps that name slice-local rather than exposing it from the aggregate package entry. Import `digestText` from its owning slice entry when needed; every stream-specific export resolves through the shared entry.
- [packages/site-spec/test/scaffold/skeleton.test.mjs](../packages/site-spec/test/scaffold/skeleton.test.mjs) asserts the wired exports, scripts and representative M4 entry points; stream READMEs record the applied wiring.
- [tests/m4-website-wiring-check.mjs](../tests/m4-website-wiring-check.mjs) is added and discovered automatically by the existing root `tests/*-check.mjs` glob.

## 4. Existing files that need no edits

| Existing path | Why it needs no edit |
| --- | --- |
| [.github/workflows/test.yml](../.github/workflows/test.yml) | Existing `site-spec` job already runs `npm start` and `npm test` (`node --test`) in `packages/site-spec`, which discovers all `test/ws18-industry/` through `test/ws22-independent/` suites. Existing product job still runs `npm test`, `npm run qa:distribution`, `npm run preflight:onboarding` and `node --check onboarding/worker.mjs`; root `tests/*-check.mjs` discovers the M4 wiring guard. No install step, job or workflow change. |
| [package.json](../package.json) | Root `test` script, `tests/*-check.mjs` glob, scripts and devDependencies stay unchanged; no root script, dependency or workspace is needed. |
| [packages/site-spec/index.mjs](../packages/site-spec/index.mjs) | Top-level entry re-exports `src/index.mjs` and the existing design-system slice, so it automatically exposes the wired M4 slices. |
| [packages/site-spec/config.mjs](../packages/site-spec/config.mjs), [packages/site-spec/src/router.mjs](../packages/site-spec/src/router.mjs), [packages/site-spec/start.mjs](../packages/site-spec/start.mjs) | Package config, empty area router and readiness start adapter stay unchanged; no area or route is registered. |
| [onboarding/worker.mjs](../onboarding/worker.mjs) | Hosted Worker entry point; no WS18–WS22 import or route is added. Runtime behavior unchanged. |
| [onboarding/wrangler.jsonc](../onboarding/wrangler.jsonc) | Existing routes, `ASSETS`/D1/R2/analytics bindings, migration directory, vars, flags, ratelimits and compatibility date stay unchanged. No M4 key, binding or flag is added. |
| [onboarding/migrations/](../onboarding/migrations/) | Existing 17-file D1 migration ledger is unchanged; M4 website wiring adds no migration. |
| [distribution/release-matrix.json](../distribution/release-matrix.json) | Existing surfaces and access levels are unchanged; M4 website wiring claims no availability or surface. |
| [site/render-site.mjs](../site/render-site.mjs), [site/render-site-bundle.mjs](../site/render-site-bundle.mjs) | Legacy v1 renderers are untouched; M4 composition slices stay under `packages/site-spec` and legacy v1 specs remain on the existing renderer. |
| [packages/site-spec/design-system/](../packages/site-spec/design-system/README.md) | M1 WS4 design-system index and contracts remain reusable by M4; no wiring edit changes tokens or presets. Upstream WS18/WS21 extended primitives/styles inside their own scope for owned artwork and evidence-backed contrast/layout fixes. |
| [package-lock.json](../package-lock.json), `skills-lock.json`, `vendor/` | No dependency, lockfile, skill or vendored-asset change; no new runtime dependency. |
| [docs/M0_DEFINE_WIRING.md](M0_DEFINE_WIRING.md), [docs/M2_ENGINE_WIRING.md](M2_ENGINE_WIRING.md), [docs/M3_CATALOG_WIRING.md](M3_CATALOG_WIRING.md), [WS1-READ.md](contracts/WS1-READ.md), [WS2-DEFINE.md](contracts/WS2-DEFINE.md), [WS3-DEFINE.md](contracts/WS3-DEFINE.md), [WS4-DESIGN-SYSTEM.md](contracts/WS4-DESIGN-SYSTEM.md) | Frozen M0/M1/M2/M3 contract and wiring records stay unchanged; M4 builds on top of them. |
| [src/ws1-read/index.mjs](../src/ws1-read/index.mjs), [src/ws2-define/index.mjs](../src/ws2-define/index.mjs), [src/ws3-define/index.mjs](../src/ws3-define/index.mjs) | Frozen M0 contract modules are unchanged and reused read-only. |
| [scripts/export-preview.mjs](../scripts/export-preview.mjs), [scripts/serve-preview.mjs](../scripts/serve-preview.mjs), [pipeline/provision-site.mjs](../pipeline/provision-site.mjs), [pipeline/verify-site.mjs](../pipeline/verify-site.mjs) | Existing v1 preview/export and publishing path is unchanged; no second publishing stack is added. |

## 5. Surfaces that do not apply

- **Router:** does not apply to M4 website wiring. No route is added to
  [onboarding/worker.mjs](../onboarding/worker.mjs) or
  [onboarding/wrangler.jsonc](../onboarding/wrangler.jsonc), and
  [packages/site-spec/src/router.mjs](../packages/site-spec/src/router.mjs) stays an empty area router
  with no mounted slices. WS19's generated multi-page route plan is validated static-site output,
  and WS20's local preview server is a loopback-only Node adapter; neither is a hosted route.
- **App config / bindings:** does not apply to the hosting runtime. No Wrangler var, flag, binding,
  secret, route, ratelimit, compatibility date, release-matrix surface or provider credential is
  added or changed. Package metadata additions are limited to the `./ws18`–`./ws22` exports and
  `ws18`–`ws22` scripts; dependencies, devDependencies, root scripts and workspaces stay unchanged.
  WS20's generated `preview-config.json` and WS22's handoff are offline evidence/output data, not
  runtime app configuration.
- **Migration:** does not apply. No D1 migration, file migration or migration runner is added;
  [onboarding/migrations/](../onboarding/migrations/) stays unchanged and no approval or proof
  output is committed as a migration.
- **Production runtime, visual acceptance and live acceptance:** does not apply to hosted
  production. WS18–WS22 stay offline under `packages/site-spec`; no provider call, deployment,
  publication or hosted behavior changes. WS21's automated axe/keyboard/reduced-motion/visual gate
  and WS22's review/performance/handoff are offline and loopback-lab evidence only; they do not
  certify WCAG 2.2 AA, record owner approval, deploy a site or claim live-service acceptance.
  WS18's contact section stays honestly unavailable without an approved submission adapter.
- **Duplicate packages / aliases:** `packages/design-system/`, `packages/site-engine/` and
  `src/design-renderer/` remain absent; npm workspaces remain absent; no M4 path alias is added.

## 6. Verification

```sh
node --test packages/site-spec/test/ws18-industry/*.test.mjs
node --test packages/site-spec/test/ws19-multi/*.test.mjs
node --test packages/site-spec/test/ws20-local/*.test.mjs
node --test packages/site-spec/test/ws21-run/*.test.mjs
node --test packages/site-spec/test/ws22-independent/*.test.mjs
node --test tests/m2-engine-wiring-check.mjs
node --test tests/m3-catalog-wiring-check.mjs
node --test tests/m4-website-wiring-check.mjs
node packages/site-spec/src/ws21-run/cli.mjs gate
node packages/site-spec/src/ws22-independent/cli.mjs verify
npm --prefix packages/site-spec test
npm test
npm run qa:distribution
```

The wiring guard checks that every stream is reached through the existing CI entry points, every
link in the shared indexes and this record resolves, the index/router/app-config/migration map
stays accurate, the package exports and scripts resolve, existing Worker/Wrangler/migration/
release-matrix values stay unchanged, and the wired WS22 handoff/performance evidence validator
accepts the exact committed evidence while refusing stale, substituted or self-approving evidence
without invoking callbacks. Optional opt-in commands (`node packages/site-spec/test/ws21-run/browser-qa.mjs`
and `node packages/site-spec/test/ws22-independent/performance-qa.mjs`) are not run by CI and are
recorded in the WS21/WS22 READMEs and evidence.
