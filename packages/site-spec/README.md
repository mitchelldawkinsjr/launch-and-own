# `packages/site-spec/`

Runnable skeleton for the Launch & Own `site-spec` package (milestone M2, hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313)).

This scaffold provides only the package boundary, configuration, entry point/router, test layout
and CI job. It implements no features. The owner-approved M1 WS4 design-system slice remains
unchanged under [`design-system/`](design-system/README.md).

## Layout

| Path | Purpose |
| --- | --- |
| [`package.json`](package.json) | Private zero-dependency ESM manifest with `start` and `test` scripts |
| [`config.mjs`](config.mjs) | Package config and empty area registry |
| [`index.mjs`](index.mjs) | Package entry point, re-exporting `src/` and the existing design-system slice |
| [`src/index.mjs`](src/index.mjs) | Source entry point for package config and router |
| [`src/router.mjs`](src/router.mjs) | Area router skeleton with no registered feature areas |
| [`start.mjs`](start.mjs) | Thin Node start adapter that prints JSON readiness |
| [`src/`](src/README.md) | Feature slices land as `src/<area>/` |
| [`test/`](test/README.md) | Matching tests land as `test/<area>/`; `test/scaffold/` holds the skeleton check |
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
both commands on Node 22 with no install step.

## Adding a feature slice

Add code under `src/<area>/` and tests under `test/<area>/`, then re-export the slice from
[`src/index.mjs`](src/index.mjs) and, when it has a routed mount, register it with the router in
[`src/router.mjs`](src/router.mjs). Keep core modules zero-dependency pure ESM (no `node:*`,
dynamic import, DOM globals or network calls); Node-only adapters stay outside the core, matching
the package boundaries in [`docs/contracts/WS1-READ.md`](../../docs/contracts/WS1-READ.md) and
[`docs/contracts/WS3-DEFINE.md`](../../docs/contracts/WS3-DEFINE.md).
