# `packages/site-spec/test/`

Test layout for the site-spec package (M2/M3/M4/M5/M6, hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313)).

- Tests for a feature slice live in `test/<area>/` matching its `src/<area>/` directory:
  `ws5-implement/`, `ws6-implement/`, `ws7-implement/`, `ws8-implement/`, `ws9-compose/` (including
  committed browser evidence under `evidence/`), `ws10-independent/`, the M3 catalog suites
  `ws11-confirm/`, `ws12-shell/`, `ws13-service/`, `ws14-trust/`, `ws15-conversion/`, `ws16-people/`
  and `ws17-registry/`, plus the WS11 plan-path alias suites `ws12-shell-hero/`,
  `ws13-service-story/`, `ws14-trust-projects/`, `ws16-people-editorial/` and `ws17-reconcile/`,
  plus the M4 suites `ws18-industry/`, `ws19-multi/`, `ws20-local/` (with committed snapshots),
  `ws21-run/` (with committed browser/visual/CI evidence and screenshots) and
  `ws22-independent/` (with committed performance/review/handoff evidence), plus the M5 suites
  `ws23-verify/`, `ws24-security/`, `ws25-approved/`, `ws26-deterministic/`, `ws27-standalone/`
  and `ws28-contact/`, plus the M6 suites `ws29-integration/` (with the static browser-check helper
  used by `tests/ws29-browser.spec.mjs`), `ws30-independent/`, `ws31-write/` and `ws32-owner/`.
  The M1 design-cleanup suites ([#433](https://github.com/mitchelldawkinsjr/launch-and-own/issues/433),
  work thread [#439](https://github.com/mitchelldawkinsjr/launch-and-own/issues/439)) are
  `ws33-remove/` ([renderer-captions.test.mjs](ws33-remove/renderer-captions.test.mjs)),
  `ws34-give/` ([layout-rules.test.mjs](ws34-give/layout-rules.test.mjs)), `ws35-use/`
  ([menu-slider.test.mjs](ws35-use/menu-slider.test.mjs)) and `ws36-move/`
  ([stylesheet.test.mjs](ws36-move/stylesheet.test.mjs)); they test existing renderers/styles and
  add no `src/ws33-*`–`src/ws36-*` source slice. Their browser specs are
  [tests/m1-acceptance/browser.spec.mjs](../../../tests/m1-acceptance/browser.spec.mjs),
  [tests/ws34-give/alignment.spec.mjs](../../../tests/ws34-give/alignment.spec.mjs),
  [tests/ws35-use/menu-slider.spec.mjs](../../../tests/ws35-use/menu-slider.spec.mjs) and
  [tests/ws36-move/shared-stylesheet.spec.mjs](../../../tests/ws36-move/shared-stylesheet.spec.mjs).
- Run the package tests from `packages/site-spec/` with `npm test` (or `node --test`); the existing
  `site-spec` CI job runs the same commands with no install step. M1 cleanup wiring is recorded in
  [docs/M1_DESIGN_WIRING.md](../../../docs/M1_DESIGN_WIRING.md) and guarded by
  [tests/m1-design-wiring-check.mjs](../../../tests/m1-design-wiring-check.mjs). M3 catalog wiring is recorded in
  [docs/M3_CATALOG_WIRING.md](../../../docs/M3_CATALOG_WIRING.md) and guarded by
  [tests/m3-catalog-wiring-check.mjs](../../../tests/m3-catalog-wiring-check.mjs). M4 website wiring
  is recorded in [docs/M4_WEBSITE_WIRING.md](../../../docs/M4_WEBSITE_WIRING.md) and guarded by
  [tests/m4-website-wiring-check.mjs](../../../tests/m4-website-wiring-check.mjs). M5 website wiring
  is recorded in [docs/M5_WEBSITE_WIRING.md](../../../docs/M5_WEBSITE_WIRING.md) and guarded by
  [tests/m5-website-wiring-check.mjs](../../../tests/m5-website-wiring-check.mjs). M6 website wiring
  is recorded in [docs/M6_WEBSITE_WIRING.md](../../../docs/M6_WEBSITE_WIRING.md) and guarded by
  [tests/m6-website-wiring-check.mjs](../../../tests/m6-website-wiring-check.mjs).
- [`scaffold/skeleton.test.mjs`](scaffold/skeleton.test.mjs) checks the manifest, config, entry
  point, wired slice exports, router and start command.
