# WS7 — original shell and content variants

Offline, zero-dependency pure-ESM implementation slice for milestone M2 (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work thread
[#333](https://github.com/mitchelldawkinsjr/launch-and-own/issues/333)). It implements exactly five
original variants and adds no route, Worker import, Wrangler key, binding, migration, provider call,
release-matrix surface or second publishing path.

## Variants in scope

| Variant | Kind | Role | Props (bound from validated spec) |
| --- | --- | --- | --- |
| `navigation.classic` | shell header | brand-led classic header with route/section links, `aria-current="page"` and the shared mobile `Menu` disclosure | `name` |
| `footer.simple` | shell footer | quiet single-row footer with validated route/section actions | `name` |
| `hero.split` | content hero (`h1`) | split statement plus local responsive visual panel | `name`, `tagline`, `about` |
| `about.split-story` | content about | split story narrative plus local responsive panel | `name`, `about` |
| `services.icon-grid` | content services | responsive card grid with numbered icon badges | `services` (1–6) |

No other module variant is registered in `WS7_MODULE_REGISTRY`. WS8 variants and the 14 frozen
base variants are outside this slice; a spec that names them is refused with `unknown_module_id`
or `module_outside_ws7_scope`.

## What it implements

- **Variant registry** (`variants.mjs`): five WS5 descriptors built with closed typed fields,
  WS3 safe-text limits, WS2 legacy defaults, shell slot/order metadata and required `services`
  content dependency. `validateVariantSite(spec, options)` validates through WS5 and enforces the
  WS7-only scope.
- **Renderers** (`renderers.mjs`): original markup using only the frozen WS3 allowlisted tags,
  classes and attributes plus WS4 primitives and local CSS-only media frames. Every value is
  validated/escaped, URLs are validated, and destructive/adversarial renderer overrides are
  refused (`invalid_renderer_classes`, `invalid_renderer_tag`, `render_contract_failed`).
- **Scoped styles** (`styles.mjs`): WS4 token-based scoped CSS plus supplemental rules for the
  five variants, validated by WS2 `validateScopedCss`. Includes visible `:focus-visible` rings
  using `focus.ring`, `aria-current` styling, `prefers-reduced-motion` (`0ms`/linear), and
  mobile-first responsive rules at 640px / 720px / 1024px with ≥44px touch targets and no
  horizontal overflow.
- **Deterministic composition** (`compose.mjs`): `validateVariantComposition(spec, options)` and
  `composeVariantSite(spec, options)` reuse WS5 instance planning and link validation, WS6
  dependency planning, metadata/SEO and local responsive asset recording, and WS3 safety/digest
  helpers. Every page is verified with WS3 `validateRenderedHtml` and WS2 `validateScopedCss`;
  scope IDs must match the deterministic WS5 instance plan exactly. Rendering is offline,
  deterministic and emits no `scopeKey` or customer content in provenance/export manifests.
- **Export evidence** (`compose.mjs`): `exportManifest` follows the WS3 `design-export` shape and
  is checked with WS3 `validateExportManifest` plus `validateVariantExportManifest`
  (`stale_page_evidence`, `approval_digest_mismatch`, `export_spec_digest_mismatch`,
  `stale_provenance`, callback/unknown-field refusal). No callback or mutation is accepted.
- **Validated fixtures** (`fixtures/`): both presets (`site-spec.ws7.fieldnote.json`,
  `site-spec.ws7.signal.json`) use all five variants; `module-fixtures.ws7.json` records one case
  per variant with derived instance IDs. Helpers in `fixtures.mjs` validate both formats.
- **CLI and demo** (`cli.mjs`, `demo.mjs`, Node-only adapters): `validate`, `preview`, `build`,
  `catalog` commands and a deterministic demo. Build/preview refuse an existing output directory
  and write nothing when validation fails; no network is used.
- **Contract and wiring proposal** (`contract.mjs`, `catalog.mjs`): `WS7_CONTRACT`,
  `WS7_DEPENDENCIES`, `WS7_WIRING_PATCH` and `WS7_CI_INTEGRATION`. Shared files
  (`packages/site-spec/src/index.mjs`, `package.json`, `.github/**`, docs) are wired by the wiring
  stream ([docs/M2_ENGINE_WIRING.md](../../../../docs/M2_ENGINE_WIRING.md)); no workflow edit was required.

## Usage

```js
import {
  composeVariantSite,
  validateVariantComposition
} from './packages/site-spec/src/ws7-implement/index.mjs';

const bundle = composeVariantSite(spec, { scopeKey: 'site:alder-rye' });
bundle.renderResult.pages;   // [{ path: 'public/index.html', html: '...' }]
bundle.exportManifest;       // WS3-shaped, spec-digest/provenance-bound export manifest
bundle.seo;                  // title/description; sitemap/robots only with explicit origin
bundle.localAssets;          // CSS-only responsive frame manifest (no remote assets)
bundle.files;                // byte-ready deterministic files
```

## Verification

From the repository root:

```sh
node --test packages/site-spec/test/ws7-implement/*.test.mjs
npm --prefix packages/site-spec test
node packages/site-spec/src/ws7-implement/cli.mjs catalog
node packages/site-spec/src/ws7-implement/cli.mjs validate --input packages/site-spec/src/ws7-implement/fixtures/site-spec.ws7.fieldnote.json --scope site:alder-rye
node packages/site-spec/src/ws7-implement/cli.mjs preview --input packages/site-spec/src/ws7-implement/fixtures/site-spec.ws7.fieldnote.json --out <new-dir> --scope site:alder-rye
node packages/site-spec/src/ws7-implement/cli.mjs build --input packages/site-spec/src/ws7-implement/fixtures/site-spec.ws7.signal.json --out <new-dir> --scope site:northline --origin https://northline.example
node packages/site-spec/src/ws7-implement/demo.mjs
npm test
```

The five variant IDs are original to WS7 and compose through the WS7 registry rather than the
frozen WS2/WS3 14-variant manifest; every emitted page still passes the frozen WS3 HTML/CSS safety
and WS5 link contracts. Legacy v1 specs remain on the unchanged `site/render-site.mjs` and are
refused by WS7 composition with `legacy_spec_not_composable`.
