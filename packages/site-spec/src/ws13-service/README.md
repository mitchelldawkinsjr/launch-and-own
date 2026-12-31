# WS13 — Service and story variants (M3 hub #313, work thread #357)

Offline zero-dependency pure-ESM slice implementing five original M3 website
components for the shared site-spec engine:

- `about.editorial` — magazine-style editorial about spread with a measured
  prose column, quiet rules and a slim CSS-only local rail; spec-bound to
  validated `spec.name` / `spec.about`.
- `services.image-grid` — responsive one/two/three-column service cards pairing
  each validated `spec.services` entry with a numbered badge and CSS-only local
  frame with service-derived alt text.
- `services.list` — numbered editorial service rows with hairline dividers,
  list semantics and no cards or media frames.
- `features.card-grid` — uniform feature cards built from a bounded typed
  `objectList` of closed `feature` items (eyebrow, title, description),
  module-props validated.
- `features.alternating` — zebra feature rows pairing typed copy with CSS-only
  local frames on alternating desktop sides, with a typed `feature_row` list
  requiring `alt` text; CSS changes visual sides without reversing DOM order.

## Contracts and conventions

- **Registry:** the five variants register only through
  `defineModuleDescriptor` and `extendModuleRegistry(DEFAULT_MODULE_REGISTRY, ...)`
  as `WS13_MODULE_REGISTRY` (base 14 frozen + 5 WS13 = 19). The built-in
  `DEFAULT_MODULE_REGISTRY` stays unchanged at 14. `WS5_COMPAT_REGISTRY` is a
  shadow extension with identical identity/requirements and empty prop fields
  used only for WS5 structural validation; WS13 validates closed props itself.
- **Typed props:** spec-bound variants (`about.editorial`, `services.image-grid`,
  `services.list`) refuse module-level props and derive values from validated
  spec fields. Module-props variants (`features.card-grid`,
  `features.alternating`) declare closed WS5 objectList schemas with bounded
  counts (1–6 / 2–6), safe text and required `alt` for framed media.
- **Renderers:** all HTML is emitted through WS4 accessible primitives and
  existing WS3-allowlisted classes/tags/attributes only; no scripts, inline
  styles, raw HTML, remote images, uploads, `img`/`picture`/`link`/`video` or
  fabricated business claims. Every rendered page passes WS3
  `validateRenderedHtml`.
- **Scoped styles:** `buildWs13VariantCss()` appends token-only supplemental
  rules to WS4 `generateScopedCss()`; every selector is scoped under the derived
  root `[data-lo-scope="lo-…"]`, consumes only `var(--lo-*)` tokens and passes
  WS2 `validateScopedCss`. Each variant has a distinct scoped marker class
  combination, responsive 375/768/1440-safe layouts, focus-visible and
  `prefers-reduced-motion` rules.
- **Composition:** `composeWs13Site()` reuses WS5 validation/link/instance
  rules, WS6 shell renderers, metadata, dependency plan, local asset recorder
  and SEO helpers, WS4 design system and WS3 safety/export validation. It is an
  offline composition adapter only, not a route, Worker import, publishing
  stack or deployment; shared entry wiring was proposed in `WS13_WIRING_PATCH`
  and applied by the wiring stream
  ([docs/M3_CATALOG_WIRING.md](../../../../docs/M3_CATALOG_WIRING.md)). The
  `src/ws13-service-story/` and `test/ws13-service-story/` path aliases
  re-export this slice without duplicating implementation.

## Files

- Pure ESM core: `contract.mjs`, `descriptors.mjs`, `validation.mjs`,
  `renderers.mjs`, `styles.mjs`, `compose.mjs`, `catalog.mjs`, `index.mjs`.
- Node-only adapters: `cli.mjs`, `demo.mjs`.
- Deterministic fixtures live under
  `packages/site-spec/test/ws13-service/fixtures/`:
  `site-spec-ws13.fieldnote.json` (fieldnote light comfortable single-page),
  `site-spec-ws13.signal.json` (signal dark compact multi-page) and
  `module-fixtures.json` (both presets for every variant).
- Tests live under `packages/site-spec/test/ws13-service/` and are discovered
  by the existing `site-spec` CI job through `npm test` (`node --test`).

## CLI and runnable demo

From the repository root:

```sh
node packages/site-spec/src/ws13-service/cli.mjs catalog
node packages/site-spec/src/ws13-service/cli.mjs validate \
  --input packages/site-spec/test/ws13-service/fixtures/site-spec-ws13.fieldnote.json \
  --scope site:alder-rye
node packages/site-spec/src/ws13-service/cli.mjs build \
  --input packages/site-spec/test/ws13-service/fixtures/site-spec-ws13.fieldnote.json \
  --out /tmp/ws13-fieldnote --scope site:alder-rye
node packages/site-spec/src/ws13-service/cli.mjs preview \
  --input packages/site-spec/test/ws13-service/fixtures/site-spec-ws13.signal.json \
  --out /tmp/ws13-signal --scope site:northline \
  --origin https://northline.example
node packages/site-spec/src/ws13-service/demo.mjs
node packages/site-spec/src/ws13-service/demo.mjs --out /tmp/ws13-demo

node --test packages/site-spec/test/ws13-service/*.test.mjs
npm --prefix packages/site-spec test
npm test
npm run qa:distribution
```

All commands run offline without dependency installation. Output directories
must be new; `--out` refuses to overwrite existing paths. A green suite or
demo is offline evidence only; it is not owner acceptance, deployment or
live-service acceptance.
