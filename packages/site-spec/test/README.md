# `packages/site-spec/test/`

Test layout for the site-spec package (M2/M3, hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313)).

- Tests for a feature slice live in `test/<area>/` matching its `src/<area>/` directory:
  `ws5-implement/`, `ws6-implement/`, `ws7-implement/`, `ws8-implement/`, `ws9-compose/` (including
  committed browser evidence under `evidence/`), `ws10-independent/`, the M3 catalog suites
  `ws11-confirm/`, `ws12-shell/`, `ws13-service/`, `ws14-trust/`, `ws15-conversion/`, `ws16-people/`
  and `ws17-registry/`, plus the WS11 plan-path alias suites `ws12-shell-hero/`,
  `ws13-service-story/`, `ws14-trust-projects/`, `ws16-people-editorial/` and `ws17-reconcile/`.
- Run the package tests from `packages/site-spec/` with `npm test` (or `node --test`); the existing
  `site-spec` CI job runs the same commands with no install step. M3 catalog wiring is recorded in
  [docs/M3_CATALOG_WIRING.md](../../../docs/M3_CATALOG_WIRING.md) and guarded by
  [tests/m3-catalog-wiring-check.mjs](../../../tests/m3-catalog-wiring-check.mjs).
- [`scaffold/skeleton.test.mjs`](scaffold/skeleton.test.mjs) checks the manifest, config, entry
  point, wired slice exports, router and start command.
