# `packages/site-spec/`

Owned Launch & Own `site-spec` package (milestone M2, hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313)).

The package provides the boundary, configuration, unchanged area router, test layout and CI job
plus the M1 WS4 design system and the M2 WS5–WS10 offline implementation slices. Wiring is recorded
in [docs/M2_ENGINE_WIRING.md](../../docs/M2_ENGINE_WIRING.md) and guarded by
[tests/m2-engine-wiring-check.mjs](../../tests/m2-engine-wiring-check.mjs).

## Layout

| Path | Purpose |
| --- | --- |
| [`package.json`](package.json) | Private zero-dependency ESM manifest with `start`, `test`, `ws5`–`ws10` scripts and `./ws5`–`./ws10` exports |
| [`config.mjs`](config.mjs) | Package config and empty area registry |
| [`index.mjs`](index.mjs) | Package entry point, re-exporting `src/` and the existing design-system slice |
| [`src/index.mjs`](src/index.mjs) | Source entry point for package config, router and the six wired M2 slice entry points |
| [`src/router.mjs`](src/router.mjs) | Area router with no registered feature areas or routed mounts |
| [`start.mjs`](start.mjs) | Thin Node start adapter that prints JSON readiness |
| [`src/ws5-implement/`](src/ws5-implement/README.md) | WS5 typed schema, registry and validator |
| [`src/ws6-implement/`](src/ws6-implement/README.md) | WS6 deterministic static composition, shell, CLI and SEO/local assets |
| [`src/ws7-implement/`](src/ws7-implement/README.md) | WS7 five original shell/content variants and fixtures |
| [`src/ws8-implement/`](src/ws8-implement/README.md) | WS8 five original content variants and fixtures |
| [`src/ws9-compose/`](src/ws9-compose/README.md) | WS9 nonprofit and home-services proof sites, module examples and browser evidence |
| [`src/ws10-independent/`](src/ws10-independent/README.md) | WS10 independent review, licenses, markup safety and owner-acceptance gate |
| [`test/`](test/README.md) | Matching `test/<area>/` suites discovered by `node --test`; `test/scaffold/` holds the skeleton check |
| [`design-system/`](design-system/README.md) | Existing M1 WS4 design-system slice (unchanged) |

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
root `npm test` run includes [tests/m2-engine-wiring-check.mjs](../../tests/m2-engine-wiring-check.mjs)
through the existing `tests/*-check.mjs` glob.

## Adding a feature slice

Add code under `src/<area>/` and tests under `test/<area>/`, then re-export the slice from
[`src/index.mjs`](src/index.mjs) and, when it has a routed mount, register it with the router in
[`src/router.mjs`](src/router.mjs). Keep core modules zero-dependency pure ESM (no `node:*`,
dynamic import, DOM globals or network calls); Node-only adapters stay outside the core, matching
the package boundaries in [`docs/contracts/WS1-READ.md`](../../docs/contracts/WS1-READ.md) and
[`docs/contracts/WS3-DEFINE.md`](../../docs/contracts/WS3-DEFINE.md).
