# WS20 — Local module catalog and website preview

Offline, zero-dependency pure-ESM slice for milestone M4 (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work
thread [#381](https://github.com/mitchelldawkinsjr/launch-and-own/issues/381)).
It exposes one machine-readable local catalog/registry for authors and AI tools,
a deterministic generated preview config, and an exact local website preview
over the four WS18 industry demos plus the WS19 multi-page and single-page
fixtures with isolated WS17 module previews.

> Scope note: owned globs are `packages/site-spec/src/ws20-local/**` and
> `packages/site-spec/test/ws20-local/**`. Shared entry points, package metadata
> and docs indexes are owned by the wiring stream; `WS20_WIRING_PATCH` in
> `contract.mjs` was applied in
> [docs/M4_WEBSITE_WIRING.md](../../../../docs/M4_WEBSITE_WIRING.md) (`./ws20`
> export, `ws20` CLI script and `src/index.mjs` re-export). WS20 itself edited no
> shared file.

## What it provides

- **Local module catalog** (`buildWs20Catalog()`): all **35 variants / 18
  families** from the reconciled WS17 registry with each variant's ID, family,
  kind, version (`version`, `contractVersion`, `descriptorVersion`,
  `schemaVersion`), typed prop schema, props field summary (all/required/optional
  fields), both preset **fixture** cases (props + isolated preview path),
  renderer/style metadata and descriptor digest.
- **Device widths**: mobile `375x900`, tablet `768x1024`, desktop `1440x1000`
  with the `640 / 720 / 1024` responsive breakpoints.
- **Brand controls** (`buildWs20BrandControls()`): frozen WS4/WS2 presets
  `fieldnote` and `signal`, `light`/`dark` color modes,
  `comfortable`/`compact` densities, the four branding fields (`name`,
  `accent`, `accentForeground`, `focusRing`), `#rrggbb` / 80-char limits, the
  63 frozen tokens, 12 WCAG 2.2 AA contrast pairs and validated override rules.
  Overrides are refused with `branding_contrast_failed` when any pair fails.
- **Generated config** (`buildWs20PreviewConfig()`): deterministic
  `launch-and-own/ws20-preview-config` v1 with catalog revision/digests, device
  widths, breakpoints, brand controls, security policy, loopback server policy,
  module preview policy, the six bundled site summaries (pages, routes,
  digests, chosen appearance) and summary counts, pinned by `configDigest`.
- **Machine-readable registry for AI** (`buildWs20Registry()` and
  [`fixtures/registry.ws20.json`](fixtures/registry.ws20.json)): registry
  wrapper with `ai` guide, entry points, edit targets, workflow, constraints,
  variant selection and the full catalog. No executable content and no paid or
  live services.
- **Local website preview** (`composeWs20Preview()` + `cli.mjs`): exact local
  files for the four WS18 industry demos, the WS19 multi-page site (9 routes)
  and single-page site (1 route), plus 70 isolated module fixture previews
  (`modules/<variant-id>/<preset>/index.html`), generated
  `preview-config.json`, `registry.json` and a plain static `index.html` catalog.
  It also accepts one edited WS18/WS19 JSON spec through `--input` with
  validated brand override flags.
- **Loopback-only preview server** (`cli.mjs preview --out <new-dir> --serve`):
  binds `127.0.0.1`, accepts `GET`/`HEAD` only, serves exact files from an
  explicit route map, sends `no-store`/`nosniff`/`DENY` and a no-script CSP,
  refuses symlinks/traversal/oversized files and has no network or provider
  calls.
- **No arbitrary executable content; no paid services and no live services**: only closed
  WS18 version:2 and WS19 version:1 specs are accepted. Unknown fields, scripts,
  inline event handlers, iframes/embeds, forms, remote assets, external hrefs,
  `javascript:` URLs, `url()` CSS, executable functions/symbols, secrets and
  stale or substituted digests are refused before writing output. The policy
  scanner validates every generated file and the preview server has no script
  execution path.
- **Snapshot tests**: [`../../test/ws20-local/snapshots/`](../../test/ws20-local/snapshots)
  pin a readable catalog summary, the full generated preview config, all 70
  module preview digests/checks and the exact 114-file preview manifest. Stale
  or substituted snapshot/config/catalog/bundle evidence is refused by the pure
  validators without invoking callbacks.
- **Authoring docs**: [`AUTHORING.md`](AUTHORING.md) covers editing specs,
  validating, previewing, brand controls, device widths, AI registry use and
  snapshot updates.

## Bundled previews

| Preview id | Kind | Layout | Source fixture |
| --- | --- | --- | --- |
| `industry-nonprofit` | industry | single-page | WS18 `industry-nonprofit.json` |
| `industry-home-services` | industry | multi-page (4 routes) | WS18 `industry-home-services.json` |
| `industry-wellness-creator` | industry | multi-page (4 routes) | WS18 `industry-wellness-creator.json` |
| `industry-professional-services` | industry | multi-page (4 routes) | WS18 `industry-professional-services.json` |
| `site-multi-page-fieldnote` | site | multi-page (9 routes) | WS19 `multi-page-fieldnote.json` |
| `site-single-page-signal` | site | single-page (1 route) | WS19 `single-page-signal.json` |

All six use clearly fictional `.example` demo data and original CSS-only
artwork through the live WS18/WS19 composition paths. They expose 23 pages,
23 routes, 6 shared `site.css` files, 6 sitemaps, 6 robots files, 3 catalog/config/registry files and 70
module preview files = 114 exact files.

## Pure API

- `buildWs20Catalog({ fixtureSet?, previewConfig? })` — full catalog with
  `catalogDigest`.
- `buildWs20Registry({ fixtureSet?, previewConfig?, catalog? })` — AI-readable
  registry wrapper with `registryDigest`.
- `buildWs20BrandControls()`, `validateWs20BrandControls(overrides, { base? })`,
  `applyWs20BrandControls(spec, kind, overrides)`, `extractWs20AppearanceBase()`.
- `detectWs20SiteKind(spec)`, `validateWs20SiteInput(spec, options)`,
  `formatWs20Errors(errors)`.
- `composeWs20SitePreview({ id?, kind?, spec, scopeKey, origin?, brandControls?, fixturePath?, label? })`
  — composes one edited WS18/WS19 spec with validated brand controls and exact
  preview metadata/files.
- `buildWs20PreviewConfigFromSitePreviews(previews)` and
  `buildWs20PreviewConfig({ sitePreviews? })` — generated config.
- `renderWs20ModulePreviews({ fixtureSet? })` — 70 isolated module previews.
- `composeWs20Preview({ sites? })` — exact local preview bundle (index, config,
  registry, site files, module previews, summary and `previewDigest`).
- `buildWs20PreviewRouteMap(bundle)` — safe explicit route map for the server.
- `validateWs20Catalog`, `validateWs20Registry`, `validateWs20PreviewConfig`,
  `validateWs20PreviewPolicy`, `validateWs20PreviewBundle` — structured
  validators refusing stale/substituted/tampered evidence without callbacks.

All validators return frozen results and throw a `TypeError` for unknown option
keys before work starts. `WS20_SECURITY_POLICY`, `WS20_DEVICE_WIDTHS`,
`WS20_BREAKPOINTS`, `WS20_LIMITS`, `WS20_CONTRACT`, `WS20_DEPENDENCIES`,
`WS20_WIRING_PATCH` and `WS20_CI_INTEGRATION` are exported from the entry point.

## CLI and runnable demo

Node-only adapters import the pure entry point and never call the network:

```sh
node packages/site-spec/src/ws20-local/cli.mjs catalog
node packages/site-spec/src/ws20-local/cli.mjs registry
node packages/site-spec/src/ws20-local/cli.mjs config

node packages/site-spec/src/ws20-local/cli.mjs validate \
  --input packages/site-spec/src/ws18-industry/fixtures/industry-nonprofit.json \
  --scope site:ws20-demo --origin https://lantern-square.example

node packages/site-spec/src/ws20-local/cli.mjs preview --out <new-dir>
node packages/site-spec/src/ws20-local/cli.mjs preview --out <new-dir> --serve --port 4173

node packages/site-spec/src/ws20-local/cli.mjs preview \
  --input <edited-spec.json> --out <new-dir> --id custom-preview \
  --scope site:ws20-custom --origin https://example.example \
  --preset signal --color-mode dark --density compact \
  --brand-name "Demo Brand" --brand-accent "#d9652b" \
  --brand-accent-foreground "#141414" --brand-focus-ring "#7fd4ff"

node packages/site-spec/src/ws20-local/demo.mjs
node packages/site-spec/src/ws20-local/demo.mjs --out <new-dir>
```

`preview` refuses an existing `--out` directory and composes/validates before
creating it, so invalid or refused input never writes output. `--serve` prints
the loopback URL in JSON and binds `127.0.0.1` only; press Ctrl+C to stop.

## Purity, tests and boundaries

Core files (`index.mjs`, `contract.mjs`, `shared.mjs`, `brand.mjs`,
`validation.mjs`, `preview.mjs`, `catalog.mjs`, `bundle.mjs`, `snapshots.mjs`) contain no
`node:*` imports, dynamic imports, DOM globals, network calls or callbacks.
`repository.mjs` is the pure live-sibling bridge (named to match the frozen
WS10-independent adapter allowlist) that reuses WS2/WS3/WS4/WS5/WS6/WS17/WS18/
WS19 and bundled fixture JSON without copying templates or mutating shared
registries. Node-only adapters are `cli.mjs` and `demo.mjs`.

```sh
node --test packages/site-spec/test/ws20-local/*.test.mjs
npm --prefix packages/site-spec test
npm test
```

The existing `site-spec` CI job runs `node --test` in `packages/site-spec` and
discovers `test/ws20-local/*.test.mjs`; no CI edit is needed. Snapshots and the
committed registry fixture are refreshed manually with
`node packages/site-spec/src/ws20-local/cli.mjs snapshots --out <new-dir>` after an
intentional change. Output is offline local preview evidence only: it is **not**
owner acceptance, visual acceptance, accessibility certification, performance
measurement, deployment or live-service acceptance. Visual acceptance and
performance/accessibility measurements belong to later M4 streams WS21/WS22.
WS20 adds no route, Worker import, Wrangler key/binding, D1 migration, package
dependency, npm workspace or release-matrix change.
