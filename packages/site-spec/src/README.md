# `packages/site-spec/src/`

Source layout for the site-spec package (M2, hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313)).

- Feature slices are added as `src/<area>/` (`index.mjs` plus sibling modules; Node-only CLI/demo
  adapters stay outside the pure core).
- Implemented slices are re-exported from [`index.mjs`](index.mjs) and mapped in
  [`../package.json`](../package.json). The M2 slices are `ws5-implement`, `ws6-implement`,
  `ws7-implement`, `ws8-implement`, `ws9-compose` and `ws10-independent`; see
  [`../../../docs/M2_ENGINE_WIRING.md`](../../../docs/M2_ENGINE_WIRING.md).
- [`router.mjs`](router.mjs) stays empty with no routed mounts; package config lives in
  [`../config.mjs`](../config.mjs).

Keep core modules zero-dependency pure ESM: no `node:*` imports, dynamic imports, DOM globals or
network calls. Thin Node adapters stay outside the pure core modules.
