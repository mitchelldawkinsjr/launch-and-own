# WS12 — Shell and hero: centered/overlay navigation, multi-column footer, centered/slider hero

Offline, zero-dependency pure-ESM implementation slice for milestone M3 (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work thread
[#356](https://github.com/mitchelldawkinsjr/launch-and-own/issues/356)). It implements exactly five
original variants and adds no route, Worker import, Wrangler key, binding, migration, dependency,
provider call, release-matrix surface or second publishing path.

> Scope note: the task scope globs for this workstream are
> `packages/site-spec/src/ws12-shell/**` and `packages/site-spec/test/ws12-shell/**`. The WS11
> confirmation plan names the stream slug `ws12-shell-hero`; the wiring stream owns the
> `src/ws12-shell-hero/` and `test/ws12-shell-hero/` path aliases, which re-export this slice
> without duplicating implementation ([docs/M3_CATALOG_WIRING.md](../../../../docs/M3_CATALOG_WIRING.md)).

## Variants in scope

| Variant | Kind | Role | Props |
| --- | --- | --- | --- |
| `navigation.centered` | shell header | Centered brand above balanced inline links on desktop; native `details`/`summary` Menu disclosure on mobile | `name` (spec-bound) |
| `navigation.overlay` | shell header | Single-row brand bar on desktop; native disclosure panel overlays the page below 720px without a modal focus trap or forced motion | `name` (spec-bound) |
| `footer.multi-column` | shell footer | Brand block plus grouped Pages/Sections/Contact columns; empty groups are omitted | `name` (spec-bound) |
| `hero.centered` | content hero (`h1`) | Centered typographic statement with optional local CSS-only visual band | `name`, `tagline`, `about` (spec-bound) |
| `hero.slider` | content hero (`h1`) | Manual-only keyboard-operable single-slide slider (one slide visible at every viewport) with 2–4 typed slides, visible jump/previous/next anchors and required alt text | `heading`, `intro`, `slides` (module props) |

No other module variant is registered in `WS12_MODULE_REGISTRY`. WS7/WS8 variants and the 14 frozen
base variants are outside this slice and are refused with `unknown_module_id` or
`module_outside_ws12_scope`.

## What it implements

- **Typed descriptors and registry** (`descriptors.mjs`, `validation.mjs`): five WS5 descriptors
  built with closed typed fields, WS3 safe-text limits, WS2 legacy defaults, shell slot/order
  metadata and a WS5 `objectList` schema for `hero.slider.slides` (2–4 items, each with required
  `title`, `body` and `alt`). `validateWs12Spec(spec, options)` runs the WS5 structural pass
  through WS5-compatible shadow descriptors, validates module props against the real registry
  schemas and refuses module props on spec-bound variants.
- **Original renderers** (`renderers.mjs`): markup using only the frozen WS3 allowlisted tags,
  classes and attributes plus WS4 primitives and local CSS-only media frames. Navigation links
  come only from emitted routes/section anchors with `aria-current="page"`. Footer columns come
  only from emitted routes, section anchors and a validated `contactEmail`. The slider is
  manual-only: no autoplay, timer, loop, animation, smooth-scrolling property or fake pause/play
  control is emitted. Slide anchors are deterministic `lo-<12 hex>` ids derived from the module
  instance id.
- **Scoped styles** (`styles.mjs`): WS4 token-based scoped CSS plus supplemental rules for the
  five variants, validated by WS2 `validateScopedCss`. Includes visible `:focus-visible` rings
  using `focus.ring` and inverse `text.inverse`, native disclosure styling, ≥44px touch targets,
  reduced-motion rules (`0ms`/linear, no transforms) and mobile-first breakpoints at 640/720/1024
  with `min-width: 0` and `overflow-wrap: anywhere` so there is no horizontal overflow.
- **Deterministic composition** (`compose.mjs`): `validateWs12ForComposition(spec, options)` and
  `composeWs12Site(spec, options)` reuse WS5 instance/link validation, WS6 dependency planning,
  metadata/SEO and local responsive asset recording, and WS3 safety/digest helpers. Every page is
  verified with WS3 `validateRenderedHtml` and WS2 `validateScopedCss`; scope IDs must match the
  deterministic WS5 instance plan exactly, and slider fragments are validated only against slide
  anchors derived from validated props. Rendering is offline, deterministic and emits no `scopeKey`
  or customer content in provenance/export manifests.
- **Export evidence** (`compose.mjs`): `exportManifest` follows the WS3 `design-export` shape and
  is checked with WS3 `validateExportManifest` plus `validateWs12ExportManifest`
  (`stale_page_evidence`, `approval_digest_mismatch`, `export_spec_digest_mismatch`,
  `stale_provenance`, callback/unknown-field refusal). No callback or mutation is accepted.
- **Validated fixtures** (`fixtures/`): `site-spec.ws12.fieldnote.json` (single-page: centered
  navigation, centered hero, multi-column footer), `site-spec.ws12.signal.json` (multi-page:
  overlay navigation, centered hero on index/services/contact, manual slider on about,
  multi-column footer) and `module-fixtures.ws12.json` (one case per variant with derived instance
  ids).
- **CLI and demo** (`cli.mjs`, `demo.mjs`, Node-only adapters): `validate`, `preview`, `build`,
  `catalog` commands and a deterministic demo. Build/preview refuse an existing output directory
  and write nothing when validation fails; no network is used.
- **Contract and wiring proposal** (`contract.mjs`, `catalog.mjs`): `WS12_CONTRACT`,
  `WS12_DEPENDENCIES`, `WS12_WIRING_PATCH` and `WS12_CI_INTEGRATION`. Shared files
  (`packages/site-spec/src/index.mjs`, `package.json`, `.github/**`, docs) were wired by the wiring
  stream in [docs/M3_CATALOG_WIRING.md](../../../../docs/M3_CATALOG_WIRING.md); no workflow edit is
  required because the existing `site-spec` CI job discovers `test/ws12-shell/*.test.mjs`.

## Slider accessibility and motion policy

The slider never advances on its own, so accessible pause is satisfied by the manual-only policy:
no autoplay, no timer-driven advancement, no looping animation and no smooth-scrolling CSS property
(the frozen WS2 CSS contract forbids `behavior:` declarations). Visible slide-jump anchors and
per-slide previous/next anchors are native keyboard-focusable links targeting deterministic slide
ids; all slides remain readable in document order without script. A fake pause/play control is not
emitted. Any future owner-approved autoplay must first add a real keyboard-operable pause control.

## Verification

From the repository root:

```sh
node --test packages/site-spec/test/ws12-shell/*.test.mjs
npm --prefix packages/site-spec test
node packages/site-spec/src/ws12-shell/cli.mjs catalog
node packages/site-spec/src/ws12-shell/cli.mjs validate --input packages/site-spec/src/ws12-shell/fixtures/site-spec.ws12.fieldnote.json --scope site:ws12-alder-rye
node packages/site-spec/src/ws12-shell/cli.mjs preview --input packages/site-spec/src/ws12-shell/fixtures/site-spec.ws12.fieldnote.json --out <new-dir> --scope site:ws12-alder-rye
node packages/site-spec/src/ws12-shell/cli.mjs build --input packages/site-spec/src/ws12-shell/fixtures/site-spec.ws12.signal.json --out <new-dir> --scope site:ws12-northline --origin https://northline.example
node packages/site-spec/src/ws12-shell/demo.mjs
npm test
```

The five variant ids are original to WS12 and compose through the WS12 registry rather than the
frozen WS2/WS3 14-variant manifest; every emitted page still passes the frozen WS3 HTML/CSS safety
and WS5 link contracts. Legacy v1 specs remain on the unchanged `site/render-site.mjs` and are
refused by WS12 composition with `legacy_spec_not_composable`.
