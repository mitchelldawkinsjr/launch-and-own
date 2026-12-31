# `packages/site-spec/`

Owned Launch & Own `site-spec` package (milestones M2, M3 and M4, hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313)).

The package provides the boundary, configuration, unchanged area router, test layout and CI job
plus the M1 WS4 design system, the M2 WS5–WS10 offline engine/variant/proof slices, the M3
WS11–WS17 offline 35-variant component catalog and registry reconciliation, and the M4
WS18–WS22 industry presets, multi-page composition, local catalog/preview, visual QA and
independent review. Wiring is recorded in
[docs/M2_ENGINE_WIRING.md](../../docs/M2_ENGINE_WIRING.md),
[docs/M3_CATALOG_WIRING.md](../../docs/M3_CATALOG_WIRING.md) and
[docs/M4_WEBSITE_WIRING.md](../../docs/M4_WEBSITE_WIRING.md), guarded by
[tests/m2-engine-wiring-check.mjs](../../tests/m2-engine-wiring-check.mjs),
[tests/m3-catalog-wiring-check.mjs](../../tests/m3-catalog-wiring-check.mjs) and
[tests/m4-website-wiring-check.mjs](../../tests/m4-website-wiring-check.mjs).

## Layout

| Path | Purpose |
| --- | --- |
| [`package.json`](package.json) | Private zero-dependency ESM manifest with `start`, `test`, `ws5`–`ws22` scripts and `./ws5`–`./ws22` exports |
| [`config.mjs`](config.mjs) | Package config and empty area registry |
| [`index.mjs`](index.mjs) | Package entry point, re-exporting `src/` and the existing design-system slice |
| [`src/index.mjs`](src/index.mjs) | Source entry point for package config, router and the wired M2/M3/M4 slice entry points |
| [`src/router.mjs`](src/router.mjs) | Area router with no registered feature areas or routed mounts |
| [`start.mjs`](start.mjs) | Thin Node start adapter that prints JSON readiness |
| [`src/ws5-implement/`](src/ws5-implement/README.md) | WS5 typed schema, registry and validator |
| [`src/ws6-implement/`](src/ws6-implement/README.md) | WS6 deterministic static composition, shell, CLI and SEO/local assets |
| [`src/ws7-implement/`](src/ws7-implement/README.md) | WS7 five original shell/content variants and fixtures |
| [`src/ws8-implement/`](src/ws8-implement/README.md) | WS8 five original content variants and fixtures |
| [`src/ws9-compose/`](src/ws9-compose/README.md) | WS9 nonprofit and home-services proof sites, module examples and browser evidence |
| [`src/ws10-independent/`](src/ws10-independent/README.md) | WS10 independent review, licenses, markup safety and owner-acceptance gate |
| [`src/ws11-confirm/`](src/ws11-confirm/README.md) | WS11 M2 baseline/conventions confirmation, path plan, appearance direction and 35-variant catalog matrix |
| [`src/ws12-shell/`](src/ws12-shell/README.md) | WS12 shell/hero variants: centered/overlay navigation, multi-column footer, centered/manual-slider hero |
| [`src/ws13-service/`](src/ws13-service/README.md) | WS13 service/story variants: editorial about, image-grid/list services, card-grid/alternating features |
| [`src/ws14-trust/`](src/ws14-trust/README.md) | WS14 trust/projects variants: logo strip, credentials, metrics grid, showcase, project grid and progress cards |
| [`src/ws15-conversion/`](src/ws15-conversion/README.md) | WS15 conversion variants: manual testimonial carousel, split CTA, plan grid and approved-adapter-only split contact form |
| [`src/ws16-people/`](src/ws16-people/README.md) | WS16 people/editorial variants: people grid, featured person, article grid/list and breadcrumb banner |
| [`src/ws17-registry/`](src/ws17-registry/README.md) | WS17 registry reconciliation: one 35-variant / 18-family catalog with fixture, dependency, contrast, duplication and isolated-render validation |
| [`src/ws18-industry/`](src/ws18-industry/README.md) | WS18 industry presets: nonprofit, home services, wellness/creator and professional services editable demos on the shared catalog |
| [`src/ws19-multi/`](src/ws19-multi/README.md) | WS19 multi-page and one-page composition: seven page types, collection routes, breadcrumbs, anchors, SEO and exact preview |
| [`src/ws20-local/`](src/ws20-local/README.md) | WS20 local module catalog and website preview: machine-readable registry, generated config, snapshots, loopback preview and authoring docs |
| [`src/ws21-run/`](src/ws21-run/README.md) | WS21 continuous QA and visual acceptance: module/route/asset/negative checks, Playwright at 375/768/1440, axe-core and independent visual review |
| [`src/ws22-independent/`](src/ws22-independent/README.md) | WS22 independent integration review, measured loopback mobile performance and digest-bound release handoff |
| [`test/`](test/README.md) | Matching `test/<area>/` suites discovered by `node --test`; `test/scaffold/` holds the skeleton check |
| [`design-system/`](design-system/README.md) | Existing M1 WS4 design-system slice (unchanged) |

WS11 assigned several later stream directories with longer slugs (`ws12-shell-hero`,
`ws13-service-story`, `ws14-trust-projects`, `ws16-people-editorial`, `ws17-reconcile`). Those
paths exist as thin re-export/test aliases owned by the wiring stream and are recorded in
[docs/M3_CATALOG_WIRING.md](../../docs/M3_CATALOG_WIRING.md); the canonical implementation lives in
the shorter directories above.

## Commands

From `packages/site-spec/`:

```sh
npm start
npm test
```

Or from the repository root without changing directories:

```sh
npm --prefix packages/site-spec start
npm --prefix packages/site-spec test
```

The CI job `site-spec` in [`.github/workflows/test.yml`](../../.github/workflows/test.yml) runs
both commands on Node 22 with no install step, discovering every `test/**/*.test.mjs` suite. The
root `npm test` run includes [tests/m2-engine-wiring-check.mjs](../../tests/m2-engine-wiring-check.mjs),
[tests/m3-catalog-wiring-check.mjs](../../tests/m3-catalog-wiring-check.mjs) and
[tests/m4-website-wiring-check.mjs](../../tests/m4-website-wiring-check.mjs) through the
existing `tests/*-check.mjs` glob.

M4 keeps the same offline boundary: no production route, Worker import, Wrangler key/binding,
D1 migration, runtime dependency, npm workspace or release-matrix change. The WS21 visual/
accessibility evidence and WS22 performance review/handoff are offline/loopback evidence only;
the handoff status is `ready-for-owner-release-review` with the exact accepted catalog revision
recorded in [docs/M4_WEBSITE_WIRING.md](../../docs/M4_WEBSITE_WIRING.md), not owner approval, WCAG
certification, deployment or live-service acceptance.

## Adding a feature slice

Add code under `src/<area>/` and tests under `test/<area>/`, then re-export the slice from
[`src/index.mjs`](src/index.mjs) and, when it has a routed mount, register it with the router in
[`src/router.mjs`](src/router.mjs). Keep core modules zero-dependency pure ESM (no `node:*`,
dynamic import, DOM globals or network calls); Node-only adapters stay outside the core, matching
the package boundaries in [`docs/contracts/WS1-READ.md`](../../docs/contracts/WS1-READ.md) and
[`docs/contracts/WS3-DEFINE.md`](../../docs/contracts/WS3-DEFINE.md).
