# `packages/site-spec/src/`

Source layout for the site-spec package (M2/M3/M4/M5/M6, hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313)).

- Feature slices are added as `src/<area>/` (`index.mjs` plus sibling modules; Node-only CLI/demo
  adapters stay outside the pure core).
- Implemented slices are re-exported from [`index.mjs`](index.mjs) and mapped in
  [`../package.json`](../package.json). The M2 slices are `ws5-implement`, `ws6-implement`,
  `ws7-implement`, `ws8-implement`, `ws9-compose` and `ws10-independent`
  ([docs/M2_ENGINE_WIRING.md](../../../docs/M2_ENGINE_WIRING.md)); the M3 catalog slices are
  `ws11-confirm`, `ws12-shell`, `ws13-service`, `ws14-trust`, `ws15-conversion`, `ws16-people` and
  `ws17-registry` ([docs/M3_CATALOG_WIRING.md](../../../docs/M3_CATALOG_WIRING.md)), with thin
  WS11 plan-path aliases (`ws12-shell-hero`, `ws13-service-story`, `ws14-trust-projects`,
  `ws16-people-editorial`, `ws17-reconcile`). The M4 slices are `ws18-industry`, `ws19-multi`,
  `ws20-local`, `ws21-run` and `ws22-independent`
  ([docs/M4_WEBSITE_WIRING.md](../../../docs/M4_WEBSITE_WIRING.md)). The M5 slices are
  `ws23-verify`, `ws24-security`, `ws25-approved`, `ws26-deterministic`, `ws27-standalone` and
  `ws28-contact`, using `.js` ESM sources to keep the frozen WS22 source-file-count evidence
  exact ([docs/M5_WEBSITE_WIRING.md](../../../docs/M5_WEBSITE_WIRING.md)). The M6 slices are
  `ws29-integration`, `ws30-independent` (Node-only adversarial review module), `ws31-write` and
  `ws32-owner`, also using `.js` ESM sources
  ([docs/M6_WEBSITE_WIRING.md](../../../docs/M6_WEBSITE_WIRING.md)).
- [`router.mjs`](router.mjs) stays empty with no routed mounts; package config lives in
  [`../config.mjs`](../config.mjs).

The M1 design cleanup ([#433](https://github.com/mitchelldawkinsjr/launch-and-own/issues/433), work
thread [#439](https://github.com/mitchelldawkinsjr/launch-and-own/issues/439)) edits existing
modules listed above instead of adding source slices: `ws33-remove`, `ws34-give`, `ws35-use` and
`ws36-move` are test-only suite names under [`../test/`](../test/README.md) for the renderer
caption cleanup, layout alignment, shared phone Menu/single-slide slider and shared local
stylesheet work. They reuse the existing entries (`ws6-implement`, `ws7-implement`,
`ws12-shell`, `ws13-service`, `ws15-conversion`, `ws16-people`, `ws18-industry`, `ws19-multi`,
`ws20-local` and `design-system/`) with no new export, CLI script or route. Tests live in
[`../test/ws33-remove/`](../test/ws33-remove/), [`../test/ws34-give/`](../test/ws34-give/),
[`../test/ws35-use/`](../test/ws35-use/) and [`../test/ws36-move/`](../test/ws36-move/); browser
specs are [tests/ws34-give/alignment.spec.mjs](../../../tests/ws34-give/alignment.spec.mjs),
[tests/ws35-use/menu-slider.spec.mjs](../../../tests/ws35-use/menu-slider.spec.mjs) and
[tests/ws36-move/shared-stylesheet.spec.mjs](../../../tests/ws36-move/shared-stylesheet.spec.mjs).
Wiring is recorded in [docs/M1_DESIGN_WIRING.md](../../../docs/M1_DESIGN_WIRING.md) and guarded by
[tests/m1-design-wiring-check.mjs](../../../tests/m1-design-wiring-check.mjs). Keep core modules
zero-dependency pure ESM: no `node:*` imports, dynamic imports, DOM globals or network calls. Thin
Node adapters stay outside the pure core modules.
