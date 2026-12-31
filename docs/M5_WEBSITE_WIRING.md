# M5 launch-and-own integration and standalone customer-owned export wiring — indexes, CI, app config and migrations

**Status: wired offline; WS23–WS28 suites run through the existing `site-spec` CI entry point and the wiring guard runs through root `npm test`. M5 records an opt-in, default-disabled native site-spec adapter contract, an offline security/ownership review scope awaiting owner approval, an offline brief adapter, deterministic exact preview, standalone customer-owned source/static export and an opt-in mock contact adapter. It adds no production route, Worker import, Wrangler key/binding, D1 migration, runtime dependency, npm workspace, provider call, form Worker, publication or release-matrix change.** This record is `M5_WEBSITE_WIRING.md`.
Wired 2026-12-31 for the M5 website-architecture milestone (launch-and-own integration and standalone customer-owned export; hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work thread
[#403](https://github.com/mitchelldawkinsjr/launch-and-own/issues/403), streams
[#398](https://github.com/mitchelldawkinsjr/launch-and-own/issues/398),
[#399](https://github.com/mitchelldawkinsjr/launch-and-own/issues/399),
[#400](https://github.com/mitchelldawkinsjr/launch-and-own/issues/400),
[#401](https://github.com/mitchelldawkinsjr/launch-and-own/issues/401) and
[#402](https://github.com/mitchelldawkinsjr/launch-and-own/issues/402)).

This stream links the six M5 implementation slices (WS23–WS28) into the shared package entry,
package manifest, documentation indexes and the existing CI entry points. It adds no route, Worker
import, Wrangler key or binding change, D1 migration, runtime dependency, npm workspace or
release-matrix surface. Existing bindings and configuration values stay unchanged; onboarding,
manual one-page, AI draft, ZIP import, exporter, preview and publication behavior are unchanged.
WS24's `ADR-WS24-001` remains proposed for owner approval and scope decision; a green offline test
suite is not owner approval, deployment or live-service acceptance.

## 1. Wired surfaces at a glance

| Stream | Module README | Pure index entry point | Tests | Verification command | Status |
| --- | --- | --- | --- | --- | --- |
| WS23 — M2/M4 acceptance verification, existing-boundary map, opt-in native site-spec adapter contract, allowed paths and rollback plan | [ws23-verify/README.md](../packages/site-spec/src/ws23-verify/README.md) | [packages/site-spec/src/ws23-verify/index.js](../packages/site-spec/src/ws23-verify/index.js) | [test/ws23-verify/](../packages/site-spec/test/ws23-verify/) | `node --test packages/site-spec/test/ws23-verify/*.test.mjs` | Implemented offline slice; 22 pinned M0–M4 contract streams, nine mapped boundaries with 21 SHA-256-pinned existing files, default-disabled opt-in adapter, imported ZIP refused as separate, non-destructive rollback plan; M2/M4 owner acceptance remains pending/not fabricated |
| WS24 — security/ownership review of untrusted structured data and exact export consent boundary | [ws24-security/ADR.md](../packages/site-spec/src/ws24-security/ADR.md) | [packages/site-spec/src/ws24-security/index.js](../packages/site-spec/src/ws24-security/index.js) | [test/ws24-security/](../packages/site-spec/test/ws24-security/) | `node --test packages/site-spec/test/ws24-security/*.test.mjs` | Implemented offline slice (`ADR-WS24-001` proposed for owner approval, scope `ws24/v1:offline-ws6-static-only`); authenticated owner/revision-bound private preview, validated WS5/WS6/WS3 static output, exact approval digest and report hash, refusals call no sink or provider |
| WS25 — approved offline onboarding/business brief → site-spec adapter with optional existing AI provider abstraction | [ws25-approved/README.md](../packages/site-spec/src/ws25-approved/README.md) | [packages/site-spec/src/ws25-approved/index.js](../packages/site-spec/src/ws25-approved/index.js) | [test/ws25-approved/](../packages/site-spec/test/ws25-approved/) | `node --test packages/site-spec/test/ws25-approved/*.test.mjs` | Implemented offline slice; opt-in only, manual configuration works without AI, optional AI reuses `site/draft-site.mjs` and treats model output as untrusted structured data, explicit structured errors, imported ZIP separate, existing manual one-page/ZIP paths unchanged |
| WS26 — deterministic generation and exact preview from approved modular output | [ws26-deterministic/README.md](../packages/site-spec/src/ws26-deterministic/README.md) | [packages/site-spec/src/ws26-deterministic/index.js](../packages/site-spec/src/ws26-deterministic/index.js) | [test/ws26-deterministic/](../packages/site-spec/test/ws26-deterministic/) | `node --test packages/site-spec/test/ws26-deterministic/*.test.mjs` | Implemented offline slice; existing WS24/WS6 exporter consumes approved output, routes and inline assets included, reproducible preview bytes and content/build hash manifest, stale/tampered preview refused without sink calls, loopback-only optional preview |
| WS27 — standalone customer-owned source + static build export | [ws27-standalone/README.md](../packages/site-spec/src/ws27-standalone/README.md) | [packages/site-spec/src/ws27-standalone/index.js](../packages/site-spec/src/ws27-standalone/index.js) | [test/ws27-standalone/](../packages/site-spec/test/ws27-standalone/) | `node --test packages/site-spec/test/ws27-standalone/*.test.mjs` | Implemented offline slice; deterministic source archive with pinned zero-dependency lockfile, fixed 40-module engine allowlist and reproducible commands, self-contained static ZIP compatible with existing static ZIP/staging/publication contracts, independent clean temp build, path/traversal/oversize/secret/customer-data/unauthorized-asset refusals |
| WS28 — opt-in contact integration adapter over existing approved forms/toolkit interfaces | [ws28-contact/README.md](../packages/site-spec/src/ws28-contact/README.md) | [packages/site-spec/src/ws28-contact/index.js](../packages/site-spec/src/ws28-contact/index.js) | [test/ws28-contact/](../packages/site-spec/test/ws28-contact/) | `node --test packages/site-spec/test/ws28-contact/*.test.mjs` | Implemented offline slice; unconfigured/demo/configured states separated from submitted/verified, validated standard fields and accessible success/error rendering, provider protections declared and mock-enforced, #88/#89/#237 interfaces reused read-only, no form Worker creation, external send or provider call |
| Wiring guard | [packages/site-spec/README.md](../packages/site-spec/README.md) | [packages/site-spec/src/index.mjs](../packages/site-spec/src/index.mjs) | [tests/m5-website-wiring-check.mjs](../tests/m5-website-wiring-check.mjs) | `node --test tests/m5-website-wiring-check.mjs` | Wired into existing root `npm test` / CI |

The package command `npm --prefix packages/site-spec test` runs every `test/**/*.test.mjs` suite
with `node --test`, and the existing `site-spec` job in
[.github/workflows/test.yml](../.github/workflows/test.yml) runs both `npm start` and `npm test`
from `packages/site-spec` with no install step. That discovers `test/ws23-verify/` through
`test/ws28-contact/` alongside the M2–M4 suites. Root `npm test` discovers this stream's wiring
guard through the existing `tests/*-check.mjs` glob; no workflow or root script edit is required.

## 2. M5 contract and offline evidence notes

- **WS23 contract and boundaries:** [contract.js](../packages/site-spec/src/ws23-verify/contract.js)
  and [verify.js](../packages/site-spec/src/ws23-verify/verify.js) pin the 22 M0–M4 contract
  versions, the M4 accepted baseline and the 21 existing manual/brief/offline-exporter/ZIP/
  exact-preview/plan/publication/maintenance boundary digests. No M2/M4 owner acceptance or
  WS24 owner approval record is committed; `verify` truthfully remains pending/blocked until an
  owner supplies the exact records. The [CLI](../packages/site-spec/src/ws23-verify/cli.js)
  `verify`/`map`/`adapter`/`rollback` commands are offline and read-only.
- **`.js` ESM naming:** WS23–WS28 source modules use `.js` ESM files, valid because
  [packages/site-spec/package.json](../packages/site-spec/package.json) sets `"type": "module"`.
  The frozen WS22 review counts `*.mjs` files under `packages/site-spec/src`; using `.js` keeps
  the committed M4 WS22 review/handoff evidence byte-exact and `sourceFileCount` unchanged. The
  M5 wiring guard separately checks M5 core purity and adapter isolation.
- **Import allowlist:** [ws10-independent/review.mjs](../packages/site-spec/src/ws10-independent/review.mjs)
  extends `CORE_ALLOWED_SPECIFIER` with the wired M5 `.js` sibling re-exports and the existing
  approved imports M5 reuses (`site/draft-site.mjs`, `onboarding/ws7-forms/standard-form.mjs`,
  `onboarding/ws7-forms/proof.mjs`, `pipeline/forms-provider-plan.mjs`,
  `pipeline/forms-cost-privacy-approval.mjs`, `pipeline/turnstile-form-review.mjs`) without
  weakening unknown-import refusal.
- **WS25 optional AI:** reuses the existing provider abstraction in
  [site/draft-site.mjs](../site/draft-site.mjs) (`aiDraftConfigured`, `draftSiteFromBrief`,
  `SITE_DRAFT_SCHEMA`); provider is called only for missing copy when explicitly requested with
  the existing environment shape; manual configuration never calls AI. Sample input:
  [sample-brief.json](../packages/site-spec/src/ws25-approved/fixtures/sample-brief.json).
- **WS26 exact preview:** reuses the existing WS6 `composeSite` exporter and WS24 review/export
  consent gate; deterministic output includes `preview-manifest.json`, routes, inline assets,
  content/build hashes and reproducible bytes; local preview server binds `127.0.0.1` only.
  Sample host input: [fixtures/host.json](../packages/site-spec/src/ws26-deterministic/fixtures/host.json).
- **WS27 standalone export:** source archive contains pinned lockfileVersion 3 with zero
  dependencies, fixed engine module allowlist, license/asset notices and reproducible commands;
  clean build runs in a fresh temp directory with a minimal environment and no central services.
  Static ZIP round-trips through existing `extractWebsiteZip`/`stageZip` contracts and exposes
  existing `public/<path>` publication-file shape. Sample host input:
  [fixtures/host.json](../packages/site-spec/src/ws27-standalone/fixtures/host.json).
- **WS28 contact adapter:** reuses frozen WS3 validation
  ([src/ws3-define/safety.mjs](../src/ws3-define/safety.mjs)), #88/#89 customer-owned forms,
  Turnstile/cost-privacy review and #237 WS7 standard-form/live-evidence interfaces without
  creating a Worker, sending a message or calling a provider. Live submission `verified` requires
  real WS7 live evidence; mock acceptance is always `submitted`, `verified: false`,
  `simulated: true`. Sample config:
  [sample-config.json](../packages/site-spec/src/ws28-contact/fixtures/sample-config.json).
- **WS24 ADR and scope:** [ADR-WS24-001](../packages/site-spec/src/ws24-security/ADR.md) is
  proposed for owner approval on #398 under #313; Product/API and Domain review are requested and
  not recorded as approved here. Rollback is disabling the WS23 opt-in and revoking outstanding
  approvals; there are no production resources, migrations or release surfaces to roll back.

## 3. Index, router, app config and migration map

"Added: none" means the surface does not apply to that stream. A reused entry is an existing file
the stream reads, references or extends without replacing its existing values. All six slices are
offline ESM library/CLI surfaces; none registers a routed mount or adds a migration.

| Stream | Index added / reused | Router added / reused | App config added / reused | Migration added / reused |
| --- | --- | --- | --- | --- |
| WS23 | Added [ws23-verify/index.js](../packages/site-spec/src/ws23-verify/index.js), its [README.md](../packages/site-spec/src/ws23-verify/README.md), [contract.js](../packages/site-spec/src/ws23-verify/contract.js), [adapter.js](../packages/site-spec/src/ws23-verify/adapter.js), [verify.js](../packages/site-spec/src/ws23-verify/verify.js), [shared.js](../packages/site-spec/src/ws23-verify/shared.js), pure [repository.js](../packages/site-spec/src/ws23-verify/repository.js) and Node-only [cli.js](../packages/site-spec/src/ws23-verify/cli.js); re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws23` in [packages/site-spec/package.json](../packages/site-spec/package.json). Reuses M0–M4 live contract modules, WS19/WS20/WS21/WS22 evidence and 21 pinned existing boundary files by read-only reference. | Added: none. No routed mount; [src/router.mjs](../packages/site-spec/src/router.mjs) stays unchanged with no mounted slices and `WS23_PRODUCTION_ISOLATION` forbids adapter tokens in it. | Added: none to hosting config. Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws23` export, `ws23` CLI script, zero dependencies) and unchanged [config.mjs](../packages/site-spec/config.mjs); native adapter opt-in config is caller-supplied library input, not a Wrangler var/flag/binding. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) is unchanged and no D1 migration is added. |
| WS24 | Added [ws24-security/index.js](../packages/site-spec/src/ws24-security/index.js) and [ADR.md](../packages/site-spec/src/ws24-security/ADR.md); re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws24` in [packages/site-spec/package.json](../packages/site-spec/package.json). Reuses [ws23-verify/shared.js](../packages/site-spec/src/ws23-verify/shared.js), [ws23-verify/adapter.js](../packages/site-spec/src/ws23-verify/adapter.js), [ws23-verify/verify.js](../packages/site-spec/src/ws23-verify/verify.js), frozen M0 `src/ws2-define`/`src/ws3-define`, [WS5](../packages/site-spec/src/ws5-implement/index.mjs) and [WS6](../packages/site-spec/src/ws6-implement/index.mjs) indexes. | Added: none. No hosted route or mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. `review`/`exportApproved` are offline server-side library functions with no network or disk write. | Added: none to hosting config. Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws24` export, `ws24` script) and unchanged [config.mjs](../packages/site-spec/config.mjs); ADR approval/decision records are caller-supplied trusted host inputs, not app configuration. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged; no migration or migration runner added. |
| WS25 | Added [ws25-approved/index.js](../packages/site-spec/src/ws25-approved/index.js), its [README.md](../packages/site-spec/src/ws25-approved/README.md), [contract.js](../packages/site-spec/src/ws25-approved/contract.js), [errors.js](../packages/site-spec/src/ws25-approved/errors.js), [brief.js](../packages/site-spec/src/ws25-approved/brief.js), [adapter.js](../packages/site-spec/src/ws25-approved/adapter.js), Node-only [cli.js](../packages/site-spec/src/ws25-approved/cli.js) and [sample-brief.json](../packages/site-spec/src/ws25-approved/fixtures/sample-brief.json); re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws25`. Reuses [ws23-verify/adapter.js](../packages/site-spec/src/ws23-verify/adapter.js)/[shared.js](../packages/site-spec/src/ws23-verify/shared.js), WS24 content rules, [WS5](../packages/site-spec/src/ws5-implement/index.mjs)/[WS6](../packages/site-spec/src/ws6-implement/index.mjs) validators, frozen M0 contracts and existing [site/draft-site.mjs](../site/draft-site.mjs) AI abstraction. | Added: none. No hosted route or mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. CLI is offline stdout JSON only with no file writes, provider call, export or publication. | Added: none to hosting config. Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws25` export, `ws25` script) and unchanged [config.mjs](../packages/site-spec/config.mjs); opt-in adapter config is caller-supplied. Existing AI env shape is the caller's existing provider environment, not a new Wrangler key. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged. |
| WS26 | Added [ws26-deterministic/index.js](../packages/site-spec/src/ws26-deterministic/index.js), its [README.md](../packages/site-spec/src/ws26-deterministic/README.md), [contract.js](../packages/site-spec/src/ws26-deterministic/contract.js), [errors.js](../packages/site-spec/src/ws26-deterministic/errors.js), [manifest.js](../packages/site-spec/src/ws26-deterministic/manifest.js), [generate.js](../packages/site-spec/src/ws26-deterministic/generate.js), Node-only [exporter.js](../packages/site-spec/src/ws26-deterministic/exporter.js)/[cli.js](../packages/site-spec/src/ws26-deterministic/cli.js) and [fixtures/host.json](../packages/site-spec/src/ws26-deterministic/fixtures/host.json); re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws26`. Reuses [WS24](../packages/site-spec/src/ws24-security/index.js) review/export gate, [WS25](../packages/site-spec/src/ws25-approved/index.js) approved output, existing [WS6](../packages/site-spec/src/ws6-implement/index.mjs) `composeSite` exporter and frozen M0 contracts. | Added: none. No hosted route or mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. Optional local preview server in `exporter.js` binds `127.0.0.1` loopback only and serves verified exact bytes; it is not an onboarding route. | Added: none to hosting config. Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws26` export, `ws26` script) and unchanged [config.mjs](../packages/site-spec/config.mjs). Generated `preview-manifest.json` is offline preview output data, not runtime app configuration. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged. |
| WS27 | Added [ws27-standalone/index.js](../packages/site-spec/src/ws27-standalone/index.js), its [README.md](../packages/site-spec/src/ws27-standalone/README.md), [contract.js](../packages/site-spec/src/ws27-standalone/contract.js), [errors.js](../packages/site-spec/src/ws27-standalone/errors.js), [validate.js](../packages/site-spec/src/ws27-standalone/validate.js), [zip.js](../packages/site-spec/src/ws27-standalone/zip.js), [standalone.js](../packages/site-spec/src/ws27-standalone/standalone.js), [templates.js](../packages/site-spec/src/ws27-standalone/templates.js), Node-only [repository.js](../packages/site-spec/src/ws27-standalone/repository.js)/[exporter.js](../packages/site-spec/src/ws27-standalone/exporter.js)/[cli.js](../packages/site-spec/src/ws27-standalone/cli.js) and [fixtures/host.json](../packages/site-spec/src/ws27-standalone/fixtures/host.json); re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) and mapped as `./ws27`. Reuses [WS24](../packages/site-spec/src/ws24-security/index.js)/[WS26](../packages/site-spec/src/ws26-deterministic/index.js) approved preview and consent gate, existing [onboarding/website-zip.mjs](../onboarding/website-zip.mjs)/[onboarding/zip-artifacts.mjs](../onboarding/zip-artifacts.mjs) static ZIP/staging contracts and frozen M0 contracts. | Added: none. No hosted route or mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. Local writer only creates brand-new temp/export directories; independent build runs in a fresh temp directory with no central services. | Added: none to hosting config. Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws27` export, `ws27` script) and unchanged [config.mjs](../packages/site-spec/config.mjs); generated standalone `package.json`/`package-lock.json` inside the customer source ZIP are static export output data, not repository package config. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged. |
| WS28 | Added [ws28-contact/index.js](../packages/site-spec/src/ws28-contact/index.js), its [README.md](../packages/site-spec/src/ws28-contact/README.md), [contract.js](../packages/site-spec/src/ws28-contact/contract.js), [errors.js](../packages/site-spec/src/ws28-contact/errors.js), [adapter.js](../packages/site-spec/src/ws28-contact/adapter.js), [fields.js](../packages/site-spec/src/ws28-contact/fields.js), [mock.js](../packages/site-spec/src/ws28-contact/mock.js), [render.js](../packages/site-spec/src/ws28-contact/render.js), [verify.js](../packages/site-spec/src/ws28-contact/verify.js), Node-only [toolkit.js](../packages/site-spec/src/ws28-contact/toolkit.js)/[cli.js](../packages/site-spec/src/ws28-contact/cli.js) and fixtures under [fixtures/](../packages/site-spec/src/ws28-contact/fixtures/sample-config.json); re-exported once from [src/index.mjs](../packages/site-spec/src/index.mjs) (pure surface only; toolkit excluded) and mapped as `./ws28`. Reuses [ws23-verify/shared.js](../packages/site-spec/src/ws23-verify/shared.js), [WS24](../packages/site-spec/src/ws24-security/index.js)/[WS25](../packages/site-spec/src/ws25-approved/index.js)/[WS15](../packages/site-spec/src/ws15-conversion/index.mjs), frozen WS3 validation [src/ws3-define/safety.mjs](../src/ws3-define/safety.mjs), [onboarding/ws7-forms/standard-form.mjs](../onboarding/ws7-forms/standard-form.mjs), [onboarding/ws7-forms/proof.mjs](../onboarding/ws7-forms/proof.mjs), [pipeline/forms-provider-plan.mjs](../pipeline/forms-provider-plan.mjs), [pipeline/forms-cost-privacy-approval.mjs](../pipeline/forms-cost-privacy-approval.mjs), [pipeline/turnstile-form-review.mjs](../pipeline/turnstile-form-review.mjs) and [pipeline/customer-form-worker-source.mjs](../pipeline/customer-form-worker-source.mjs) read-only. | Added: none. No hosted route or mount; [src/router.mjs](../packages/site-spec/src/router.mjs) unchanged. Contact pages/fragments are returned as validated offline HTML strings; no Worker route or endpoint is created. | Added: none to hosting config. Reused [packages/site-spec/package.json](../packages/site-spec/package.json) (`./ws28` export, `ws28` script) and unchanged [config.mjs](../packages/site-spec/config.mjs); contact adapter opt-in config (provider `customer-forms`, WS3-validated attachment, #89 limits and cost/privacy consent) is caller-supplied input, not a Wrangler key/binding. | Added: none. Existing [onboarding/migrations/](../onboarding/migrations/) unchanged; no form Worker or D1 database is created. |

Reused slice entry points that need no edits (imported by reference rather than copied):
[ws5-implement/index.mjs](../packages/site-spec/src/ws5-implement/index.mjs),
[ws6-implement/index.mjs](../packages/site-spec/src/ws6-implement/index.mjs),
[ws15-conversion/index.mjs](../packages/site-spec/src/ws15-conversion/index.mjs),
[ws10-independent/review.mjs](../packages/site-spec/src/ws10-independent/review.mjs),
[ws22-independent/cli.mjs](../packages/site-spec/src/ws22-independent/cli.mjs),
[design-system/index.mjs](../packages/site-spec/design-system/index.mjs) and the unchanged
[design-system README](../packages/site-spec/design-system/README.md). Existing production boundary
files reused read-only are pinned by WS23: [site/render-site.mjs](../site/render-site.mjs),
[site/draft-site.mjs](../site/draft-site.mjs), [site/render-site-bundle.mjs](../site/render-site-bundle.mjs),
[scripts/export-preview.mjs](../scripts/export-preview.mjs),
[scripts/serve-preview.mjs](../scripts/serve-preview.mjs),
[onboarding/website-zip.mjs](../onboarding/website-zip.mjs),
[onboarding/zip-artifacts.mjs](../onboarding/zip-artifacts.mjs),
[onboarding/zip-preview-worker.mjs](../onboarding/zip-preview-worker.mjs),
[onboarding/zip-preview-access.mjs](../onboarding/zip-preview-access.mjs),
[pipeline/provision-imported-site.mjs](../pipeline/provision-imported-site.mjs),
[pipeline/plan-customer.mjs](../pipeline/plan-customer.mjs),
[onboarding/launch-jobs.mjs](../onboarding/launch-jobs.mjs),
[pipeline/provision-site.mjs](../pipeline/provision-site.mjs),
[pipeline/verify-site.mjs](../pipeline/verify-site.mjs),
[pipeline/launch-site.mjs](../pipeline/launch-site.mjs),
[pipeline/publish-site-files.mjs](../pipeline/publish-site-files.mjs),
[pipeline/propose-site-update.mjs](../pipeline/propose-site-update.mjs),
[pipeline/managed-site-tree-preflight.mjs](../pipeline/managed-site-tree-preflight.mjs),
[pipeline/site-files-proposal.mjs](../pipeline/site-files-proposal.mjs),
[pipeline/reviewed-homepage-revert.mjs](../pipeline/reviewed-homepage-revert.mjs) and
[pipeline/site-update-read.mjs](../pipeline/site-update-read.mjs).

Shared package wiring applied in this stream only:

- [packages/site-spec/src/index.mjs](../packages/site-spec/src/index.mjs) re-exports the six M5 slice entry points after the existing M4 exports.
- [packages/site-spec/package.json](../packages/site-spec/package.json) adds `./ws23`–`./ws28` exports and `ws23`–`ws28` scripts while staying private, zero-dependency ESM with `start`/`test` unchanged. `ws24` invokes the pure entry module because WS24 has no CLI; the Node-only adapters of other slices stay outside the pure re-export.
- [packages/site-spec/src/ws10-independent/review.mjs](../packages/site-spec/src/ws10-independent/review.mjs) extends its core import allowlist to the wired M5 `.js` sibling re-exports and existing approved imports without weakening unknown-import refusal.
- [packages/site-spec/test/scaffold/skeleton.test.mjs](../packages/site-spec/test/scaffold/skeleton.test.mjs) asserts the wired M5 exports, scripts and representative entry points.
- [packages/site-spec/README.md](../packages/site-spec/README.md), [packages/site-spec/src/README.md](../packages/site-spec/src/README.md), [packages/site-spec/test/README.md](../packages/site-spec/test/README.md), [README.md](../README.md), [AGENTS.md](../AGENTS.md) and [docs/README.md](README.md) link the M5 slices, wiring record, wiring check and verification commands.
- [tests/m5-website-wiring-check.mjs](../tests/m5-website-wiring-check.mjs) is added and discovered automatically by the existing root `tests/*-check.mjs` glob.
- No M5 path aliases are needed: WS23–WS28 already deliver their canonical `ws23-verify`, `ws24-security`, `ws25-approved`, `ws26-deterministic`, `ws27-standalone` and `ws28-contact` directories from their contracts.

## 4. Existing files that need no edits

| Existing path | Why it needs no edit |
| --- | --- |
| [.github/workflows/test.yml](../.github/workflows/test.yml) | Existing `site-spec` job already runs `npm start` and `npm test` (`node --test`) in `packages/site-spec`, which discovers all `test/ws23-verify/` through `test/ws28-contact/` suites. Existing product job still runs `npm test`, `npm run qa:distribution`, `npm run preflight:onboarding` and `node --check onboarding/worker.mjs`; root `tests/*-check.mjs` discovers the M5 wiring guard. No install step, job or workflow change. |
| [package.json](../package.json) | Root `test` script, `tests/*-check.mjs` glob, scripts and devDependencies stay unchanged; no root script, dependency or workspace is needed. |
| [packages/site-spec/index.mjs](../packages/site-spec/index.mjs) | Top-level entry re-exports `src/index.mjs` and the existing design-system slice, so it automatically exposes the wired M5 slices. |
| [packages/site-spec/config.mjs](../packages/site-spec/config.mjs), [packages/site-spec/src/router.mjs](../packages/site-spec/src/router.mjs), [packages/site-spec/start.mjs](../packages/site-spec/start.mjs) | Package config, empty area router and readiness start adapter stay unchanged; no area or route is registered. |
| [onboarding/worker.mjs](../onboarding/worker.mjs) | Hosted Worker entry point; no WS23–WS28 import or route is added. Runtime behavior and existing manual/AI draft/ZIP/plan/publication paths are unchanged. |
| [onboarding/wrangler.jsonc](../onboarding/wrangler.jsonc) | Existing routes, `ASSETS`/D1/R2/analytics bindings, migration directory, vars, flags, ratelimits and compatibility date stay unchanged. No M5 key, binding or flag is added. |
| [onboarding/migrations/](../onboarding/migrations/) | Existing 17-file D1 migration ledger is unchanged; M5 wiring adds no migration. |
| [distribution/release-matrix.json](../distribution/release-matrix.json) | Existing surfaces and access levels are unchanged; M5 website wiring claims no availability or surface. |
| [site/render-site.mjs](../site/render-site.mjs), [site/render-site-bundle.mjs](../site/render-site-bundle.mjs), [site/draft-site.mjs](../site/draft-site.mjs) | Legacy v1 renderer, bundle exact-preview and optional AI draft are untouched and reused read-only by WS23/WS25; legacy one-page/ZIP specs remain on the existing renderer. |
| [scripts/export-preview.mjs](../scripts/export-preview.mjs), [scripts/serve-preview.mjs](../scripts/serve-preview.mjs), [pipeline/provision-site.mjs](../pipeline/provision-site.mjs), [pipeline/verify-site.mjs](../pipeline/verify-site.mjs) | Existing offline export/preview and GitHub/Cloudflare publishing path is unchanged; no second publishing stack is added. |
| [onboarding/website-zip.mjs](../onboarding/website-zip.mjs), [onboarding/zip-artifacts.mjs](../onboarding/zip-artifacts.mjs) | Existing static ZIP import/staging contracts are reused read-only by WS27; imported ZIP remains separate and unchanged. |
| [packages/site-spec/design-system/](../packages/site-spec/design-system/README.md) | M1 WS4 design-system index and contracts remain reusable by M5; no wiring edit changes tokens or presets. |
| [package-lock.json](../package-lock.json), `skills-lock.json`, `vendor/` | No dependency, lockfile, skill or vendored-asset change; no new runtime dependency. |
| [docs/M0_DEFINE_WIRING.md](M0_DEFINE_WIRING.md), [docs/M2_ENGINE_WIRING.md](M2_ENGINE_WIRING.md), [docs/M3_CATALOG_WIRING.md](M3_CATALOG_WIRING.md), [docs/M4_WEBSITE_WIRING.md](M4_WEBSITE_WIRING.md), [WS1-READ.md](contracts/WS1-READ.md), [WS2-DEFINE.md](contracts/WS2-DEFINE.md), [WS3-DEFINE.md](contracts/WS3-DEFINE.md), [WS4-DESIGN-SYSTEM.md](contracts/WS4-DESIGN-SYSTEM.md) | Frozen M0–M4 contract and wiring records stay unchanged; M5 builds on top of them and WS23 verifies their pinned versions/evidence. |
| [src/ws1-read/index.mjs](../src/ws1-read/index.mjs), [src/ws2-define/index.mjs](../src/ws2-define/index.mjs), [src/ws3-define/index.mjs](../src/ws3-define/index.mjs) | Frozen M0 contract modules are unchanged and reused read-only. |

## 5. Surfaces that do not apply

- **Router:** does not apply to M5 website wiring. No route is added to
  [onboarding/worker.mjs](../onboarding/worker.mjs) or
  [onboarding/wrangler.jsonc](../onboarding/wrangler.jsonc), and
  [packages/site-spec/src/router.mjs](../packages/site-spec/src/router.mjs) stays an empty area router
  with no mounted slices. WS26's optional local preview server is a loopback-only Node adapter and
  WS28 renders offline HTML strings; neither is a hosted route.
- **App config / bindings:** does not apply to the hosting runtime. No Wrangler var, flag, binding,
  secret, route, ratelimit, compatibility date, release-matrix surface or provider credential is
  added or changed. Package metadata additions are limited to the `./ws23`–`./ws28` exports and
  `ws23`–`ws28` scripts; dependencies, devDependencies, root scripts and workspaces stay unchanged.
  WS23 adapter opt-in config, WS24 approval/decision records, WS26 generated `preview-manifest.json`,
  WS27 exported standalone `package.json`/`package-lock.json` and WS28 contact adapter config are
  caller-supplied library inputs or offline output data, not runtime app configuration.
- **Migration:** does not apply. No D1 migration, file migration or form Worker database is added;
  [onboarding/migrations/](../onboarding/migrations/) stays unchanged and no approval or proof
  output is committed as a migration.
- **Production runtime, provider calls, publication and live acceptance:** does not apply to hosted
  production. WS23–WS28 stay offline under `packages/site-spec`; no provider call, deployment,
  publication, form Worker creation, external send or hosted behavior changes. WS24's ADR/scope is
  proposed and requires owner approval; no owner approval or acceptance record is fabricated by the
  wiring or tests. WS25 optional AI is mocked in tests and uses the existing provider abstraction
  only when explicitly requested; WS28 mock acceptance is never verified/live; WS27 clean build runs
  in a fresh temp directory without central services. A green offline suite is not owner release
  approval, deployment or live-service acceptance.
- **Duplicate packages / aliases:** `packages/design-system/`, `packages/site-engine/` and
  `src/design-renderer/` remain absent; npm workspaces remain absent; no M5 path alias is added.

## 6. Verification

```sh
node --test packages/site-spec/test/ws23-verify/*.test.mjs
node --test packages/site-spec/test/ws24-security/*.test.mjs
node --test packages/site-spec/test/ws25-approved/*.test.mjs
node --test packages/site-spec/test/ws26-deterministic/*.test.mjs
node --test packages/site-spec/test/ws27-standalone/*.test.mjs
node --test packages/site-spec/test/ws28-contact/*.test.mjs
node --test tests/m2-engine-wiring-check.mjs
node --test tests/m3-catalog-wiring-check.mjs
node --test tests/m4-website-wiring-check.mjs
node --test tests/m5-website-wiring-check.mjs
node packages/site-spec/src/ws23-verify/cli.js map
node packages/site-spec/src/ws23-verify/cli.js adapter
node packages/site-spec/src/ws23-verify/cli.js rollback
node packages/site-spec/src/ws25-approved/cli.js --brief packages/site-spec/src/ws25-approved/fixtures/sample-brief.json --enable
node packages/site-spec/src/ws26-deterministic/cli.js demo
node packages/site-spec/src/ws27-standalone/cli.js demo
node packages/site-spec/src/ws28-contact/cli.js demo
npm --prefix packages/site-spec test
npm test
npm run qa:distribution
```

The wiring guard checks that every M5 stream is reached through the existing CI entry points, every
link in the shared indexes and this record resolves, the index/router/app-config/migration map
stays accurate, the package exports and scripts resolve, the shared entry re-exports M5 pure
surfaces without Node adapters, M5 core files stay pure and adapters stay isolated, existing
Worker/Wrangler/migration/release-matrix values stay unchanged, and the protected M5 trust
boundaries through the shared package entry refuse disabled/imported-ZIP/stale/wrong-owner/
unapproved/mock/live claims without calling a provider, export sink or mutation callback. WS23
`verify` remains pending owner acceptance until exact owner records are supplied; WS24
`ADR-WS24-001` remains proposed awaiting owner approval.
