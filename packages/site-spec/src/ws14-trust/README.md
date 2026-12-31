# WS14 — Trust and projects variants (M3 hub #313, work thread #358)

Offline, zero-dependency pure-ESM slice implementing six original M3 website
components for the shared site-spec engine:

- `trust.logo-strip` — responsive strip of supplied client or partner names with
  explicit permission and alt metadata.
- `trust.credentials` — responsive credential cards listing supplied title,
  issuer and optional year or note.
- `statistics.metrics-grid` — static metric grid showing supplied values,
  labels and optional source context without animated counters.
- `gallery.project-showcase` — featured project showcase with one large
  CSS-only local frame above supporting frames, all with alt text and rights
  metadata.
- `projects.project-grid` — grid of project cards with CSS-only local media
  frames, supplied status and summary.
- `projects.progress-cards` — project progress cards showing supplied state
  and status label with an accurate static categorical visual marker.

## Contracts and implementation

- **Registry:** `WS14_MODULE_DESCRIPTORS` are built through WS5
  `defineModuleDescriptor` and added only through
  `extendModuleRegistry(DEFAULT_MODULE_REGISTRY, ...)` as
  `WS14_MODULE_REGISTRY`; the frozen 14-variant default registry is unchanged.
- **Typed props:** every variant uses closed WS5 `objectList` schemas with
  bounded counts, safe text and enum/safe-text validation from
  `validateSchemaValue`. Media items require both accessible `alt` text and
  explicit rights metadata (`owned`, `licensed` or `permission-granted`).
- **Rendering:** `WS14_RENDERERS` and `renderWs14Module()` reuse WS4
  `renderHeading`, `renderCopy`, `renderMedia`, `resolveInstanceId` and
  `generateScopedCss`, emitting only validated HTML and scoped token CSS.
  Metrics and progress render only supplied validated values and states; no
  percentages, animated counters, inferred trends or invented business claims
  are produced. Every rendered document passes WS3 `validateRenderedHtml` and
  WS2 `validateScopedCss`.
- **Fixtures and demo:** deterministic sample material lives in
  `fixtures.mjs` (both presets) and the Node-only `demo.mjs` prints isolated
  render evidence offline.
- **Wiring:** the slice is re-exported from
  [`../index.mjs`](../index.mjs), mapped to the `./ws14` export and `ws14`
  script in [packages/site-spec/package.json](../../package.json), and its
  `src/ws14-trust-projects/` and `test/ws14-trust-projects/` plan-path aliases
  re-export it without duplicating implementation. See
  [docs/M3_CATALOG_WIRING.md](../../../../docs/M3_CATALOG_WIRING.md). The
  existing `site-spec` CI job discovers `test/ws14-trust/*.test.mjs` through
  `npm test` (`node --test`).

## Verification

From the repository root:

```sh
node --test packages/site-spec/test/ws14-trust/*.test.mjs
node packages/site-spec/src/ws14-trust/demo.mjs
npm --prefix packages/site-spec test
npm test
```
