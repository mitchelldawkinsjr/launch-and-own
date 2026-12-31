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

Keep core modules zero-dependency pure ESM: no `node:*` imports, dynamic imports, DOM globals or
network calls. Thin Node adapters stay outside the pure core modules.
