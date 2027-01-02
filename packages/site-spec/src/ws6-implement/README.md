# WS6 — deterministic static composition, page shell, CLI and SEO/local assets

Offline, zero-dependency pure-ESM implementation slice for milestone M2 (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work thread
[#332](https://github.com/mitchelldawkinsjr/launch-and-own/issues/332)). It composes typed
v2 site specs through the frozen WS2/WS3 contracts, WS4 design system and WS5 validator, and
adds a thin Node-only CLI adapter. It adds no route, Worker import, Wrangler key, binding,
migration, provider call, release-matrix surface or second publishing path.

## What it implements

- **Deterministic static composition target** (`compose.mjs`): `composeSite(spec, options)`
  validates through WS5, builds the WS3 render plan/slot plan, renders every page, verifies the
  result with WS3 `validateRenderResult` and `validateExportManifest`, validates every emitted
  link through WS5 link rules, and returns an immutable bundle with `renderResult`,
  `exportManifest`, `seo`, `localAssets`, `dependencies` and byte-ready `files`. Same spec +
  scopeKey + contactForm + origin + renderer registry produces byte-identical output. The
  opaque `scopeKey` is never written to HTML, CSS, manifests, SEO or local-asset metadata.
- **Page shell** (`compose.mjs`, `renderers.mjs`): one root scope, skip link to `#main`, one
  header landmark, one main landmark, one footer landmark, one link to the shared `site.css`,
  one `<h1>` per page (a shell-level page heading is injected when a page has no hero module),
  metadata title/description, the frozen CSP shape and deterministic scoped instance IDs.
  `header.centered`/`header.bar` emit emitted-route navigation with `aria-current="page"`;
  `footer.minimal`/`footer.columns` emit only validated route, fragment or contact-email links.
- **Required and optional module dependencies** (`dependencies.mjs`): descriptor
  `requires.contentFields` (`services`), `requires.attachment` (`contactForm`) and shell slots
  are required and refuse composition with structured errors when missing. Bound spec fields
  that a module uses but does not require (`tagline`, `about`, optional `services`,
  `contactEmail`) are planned as optional dependencies; renderers use validated defaults or
  safe fallbacks (no fabricated email, phone, testimonials or facts). `buildModuleDependencyPlan`
  exposes the plan, fallback usage and missing entries.
- **Renderers** (`renderers.mjs`): built-in renderers cover all 14 frozen WS2/WS3 variants using
  WS4 primitives and the closed WS3 class/tag/attribute allowlist. `contact.form` emits the
  validated `action`/`method="post"`/fixed field ids/Turnstile sitekey and only adds Turnstile
  script and CSP additions to pages carrying the form. `resolveRendererRegistry` allows explicit
  overrides; extra registry modules still must exist in the frozen WS3 render manifest.
- **Local responsive assets** (`local-assets.mjs`): the frozen asset pipeline stays disabled
  (`ASSET_RULES.enabled === false`). Local responsive visual assets are one deterministic
  scoped `site.css` per site plus CSS-only responsive media frames rendered through WS4 `renderMedia` (16/9 at
  desktop, 4/3 below 640px, 2-column grid ≥720px, 3-column grid ≥1024px, ≥44px touch targets,
  reduced motion). The bundle records every frame with `remote: false`, `src: null`, `file: null`;
  nothing requires network, files, fonts, images or a provider.
- **SEO / canonical / sitemap where applicable** (`metadata.mjs`): every page has a bounded safe
  title, meta description and heading derived only from validated spec content. A canonical
  origin is optional and must be an explicit strict lowercase `https://` DNS origin; it is never
  inferred. Without an origin there is no canonical URL, `sitemap.xml` or `robots.txt`. With an
  origin the bundle adds deterministic `public/sitemap.xml` and `public/robots.txt` covering
  exactly the emitted routes plus canonical URLs in the SEO manifest. Because frozen WS3
  `validateRenderedHtml` has no `<link>` tag or meta `property` attribute, `<link rel="canonical">`
  is intentionally not injected into HTML; canonical URLs live in `sitemap.xml` and the SEO
  manifest.
- **CLI** (`cli.mjs`, Node-only adapter):
  - `validate --input <spec.json> [--scope <scope>] [--contact-form <form.json>] [--origin <https-origin>]`
  - `preview --input <spec.json> --out <new-dir> --scope <scope> [--contact-form] [--origin] [--serve] [--port]`
  - `build --input <spec.json> --out <new-dir> --scope <scope> [--contact-form] [--origin]`
  - `catalog`
  All commands print deterministic JSON (usage/help prints text); preview/build refuse an
  existing output directory and never write on validation failure; preview's optional `--serve`
  binds a loopback-only server (`createPreviewServer`) with fixed routes and safe headers.
  No network is needed for rendering, validation or build.
- **Contract and scoped dependency patch** (`contract.mjs`, `catalog.mjs`): `WS6_CONTRACT`,
  `WS6_DEPENDENCIES` (no external runtime dependencies, no package dependencies added, no build
  step), `WS6_WIRING_PATCH` with exact minimal edits for the wiring stream
  (`packages/site-spec/src/index.mjs`, `packages/site-spec/package.json`, root `package.json`
  gate script; no `.github` edit required because the existing `site-spec` CI job runs
  `npm test` with `node --test` and discovers `test/ws6-implement/*.test.mjs`) and
  `WS6_CI_INTEGRATION`.

## Usage

```js
import { composeSite } from './packages/site-spec/src/ws6-implement/index.mjs';

const bundle = composeSite(siteSpec, { scopeKey: 'site:alder-rye' });
bundle.renderResult.pages;   // [{ path: 'public/index.html', html: '...' }]
bundle.exportManifest;       // WS3 validated design-export manifest
bundle.seo;                  // title/description metadata; sitemap/robots only with origin
bundle.localAssets;          // CSS-only responsive frame manifest
bundle.files;                // [{ path, localPath, contentType, content, sha256, bytes }]
```

## Verification

From the repository root:

```sh
node --test packages/site-spec/test/ws6-implement/*.test.mjs
npm --prefix packages/site-spec test
node packages/site-spec/src/ws6-implement/cli.mjs catalog
node packages/site-spec/src/ws6-implement/cli.mjs validate --input tests/fixtures/ws2-define/site-spec-v2.fieldnote.json --scope site:alder-rye
node packages/site-spec/src/ws6-implement/cli.mjs preview --input tests/fixtures/ws2-define/site-spec-v2.fieldnote.json --out <new-dir> --scope site:alder-rye
node packages/site-spec/src/ws6-implement/cli.mjs build --input tests/fixtures/ws2-define/site-spec-v2.signal.json --out <new-dir> --scope site:northline --origin https://northline.example
npm test
```

The slice is re-exported from `packages/site-spec/src/index.mjs` and mapped to the `./ws6` export
and `ws6` script by the wiring stream ([docs/M2_ENGINE_WIRING.md](../../../../docs/M2_ENGINE_WIRING.md)).
Legacy v1 specs remain on the unchanged `site/render-site.mjs` and are refused by WS6 composition
with `legacy_spec_not_composable`.
