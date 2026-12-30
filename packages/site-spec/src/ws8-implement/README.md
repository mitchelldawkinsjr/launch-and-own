# WS8 — Original content variants: banner CTA, FAQ accordion, testimonial quote grid, gallery grid and contact details

Offline, zero-dependency pure-ESM implementation slice for milestone M2 (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work
thread [#334](https://github.com/mitchelldawkinsjr/launch-and-own/issues/334)).
It implements the five WS8 content variants on top of the frozen WS2/WS3
contracts, the WS4 design system, the WS5 typed registry/validator and the WS6
shell renderers/metadata/SEO helpers. It adds no route, Worker import, Wrangler
key, binding, migration, provider call or release-matrix surface, and it is
independent of WS7.

## Variants

| Variant | Typed props (closed) | Rendering and accessible controls |
| --- | --- | --- |
| `cta.banner` | optional `heading` (≤120), `description` (≤260), `actionLabel` (≤60, default `Get in touch`) | Inverse band (`lo-cta lo-cta-band`) with an h2 heading, optional copy and one validated route/fragment/mailto `lo-action` link. Omits the action rather than inventing a destination; heading falls back to validated tagline then business name. |
| `faq.accordion` | `heading` (default `Frequently asked questions`), optional `intro`, required `items` (1–8) of `{ question ≤140, answer ≤600 }` | Native `details.lo-card` disclosures with an `h2` heading, keyboard-operable `summary` questions, full answers and an optional validated Ask a question action. |
| `testimonials.quote-grid` | `heading` (default `What people say`), required `items` (1–6) of `{ quote ≤500, attribution ≤80, context? ≤100 }` | Responsive `lo-grid` of `article.lo-card` cards with `lo-prose` quote and visible attribution. Requires at least one validated quote; never fabricates testimonials. |
| `gallery.grid` | `heading` (default `Gallery`), required `items` (1–6) of `{ alt ≤120, label? ≤60, caption? ≤200 }` | Responsive `lo-grid` of CSS-only local responsive frames via WS4 `renderMedia` (`role="region"` labelled by `alt`, optional eyebrow label/caption). No `img`, remote URL, file asset or network request; every frame is recorded in the local-asset manifest with `remote: false`, `src: null`, `file: null`. |
| `contact.contact-details` | `heading` (default `Contact details`), optional `note` (≤260); binds validated spec `name` and `contactEmail` | Contact panel with h2 section heading, h3 business name, mailto `lo-action` only for the validated `contactEmail`, optional note, and a safe "Contact details are available on request." placeholder when the email is blank. No phone, address or invented email. |

All module strings pass WS5/WS3 safe-text validation (no markup, schemes, event
handlers, CSS/template syntax, URLs in copy or secrets) and are escaped. All
rendered HTML uses only the closed WS3 tag/class/attribute allowlist, so it
passes `validateRenderedHtml`; scoped CSS passes WS2 `validateScopedCss`.
Accessible controls use semantic links (keyboard focus-visible rings, ≥44px
touch targets, reduced-motion CSS) and native FAQ disclosures without scripts.

## Typed registry and module-level props

`WS8_MODULE_DESCRIPTORS` are declared with `defineModuleDescriptor` and added
only through `extendModuleRegistry(DEFAULT_MODULE_REGISTRY, …)`. The frozen
`DEFAULT_MODULE_REGISTRY` stays at 14 variants and refuses WS8 ids as
`unknown_module_id`. `WS8_MODULE_REGISTRY` has 19 variants.

WS8 specs remain v2 specs with the frozen closed spec fields. Module entries
may carry an optional closed `props` object for the five WS8 variants:

```json
{ "id": "faq.accordion", "page": "services", "props": { "heading": "Questions", "items": [{ "question": "…", "answer": "…" }] } }
```

`validateWs8Spec` first runs the WS5 validator with a shadow registry (same
identities, ordering, preset support and shell rules) for all structural, page,
family/order, route, instance and link checks, then validates every WS8
`props` object against the real registered typed schema with
`validateSchemaValue`. Built-in variants refuse module-level `props`
(`props_not_allowed_for_builtin`) and keep deriving props only from the closed
spec fields. Descriptive errors carry `page`, `moduleIndex`, `moduleId`,
`field`, `path`, `code`, `message` and optional `hint`, and secret-like values
are redacted.

## Composition boundary

Frozen WS3 `validateSiteSpecV2`/`buildRenderPlan` and WS6
`validateForComposition` currently reject module ids outside the 14 frozen
WS2/WS3 variants (`module_not_in_render_contract`). Editing those shared files
is outside WS8's scope, so WS8 ships its own pure deterministic composition
adapter:

- `validateWs8ForComposition` / `composeWs8Site` reuse the WS5 validator and
  link rules, the WS4 design system, the WS6 shell renderers, dependency plan,
  page metadata and SEO/sitemap/robots helpers, plus WS3 HTML/CSS safety
  validators.
- Output is an immutable offline bundle with `renderResult` (WS8 schema),
  `exportManifest` (WS8 schema), `seo`, `localAssets`, `dependencies`, `files`
  and deterministic digests. It is option-filtered (no callback options),
  never uses network/files, never emits the opaque `scopeKey`, validates links
  and refuses stale/substituted render or export evidence.
- The bundle/manifest schemas are WS8-specific (`launch-and-own/ws8-*`) rather
  than pretending to satisfy the frozen WS3 render/export validators, which
  cannot validate WS8 module ids until the owner/wiring stream extends the
  frozen manifest. `WS8_WIRING_PATCH` records the exact minimal shared-file
  edits for the wiring stream; WS8 itself edits no shared file.

## Usage

```js
import {
  validateWs8Spec,
  composeWs8Site,
  WS8_MODULE_REGISTRY
} from './packages/site-spec/src/ws8-implement/index.mjs';

const validation = validateWs8Spec(spec, { scopeKey: 'site:alder-rye' });
if (!validation.ok) console.error(validation.errors);

const bundle = composeWs8Site(spec, {
  scopeKey: 'site:alder-rye',
  origin: 'https://alder-rye.example' // optional explicit canonical origin
});
bundle.renderResult.pages;   // [{ path, html }]
bundle.exportManifest;       // WS8 digest-bound export manifest
bundle.localAssets;          // CSS-only gallery/hero frames
bundle.files;                // ready-to-write static files
```

## Fixtures

- [`module-fixtures.json`](../../test/ws8-implement/fixtures/module-fixtures.json) —
  validated module fixture set covering all five variants in both presets.
- [`site-spec-ws8.fieldnote.json`](../../test/ws8-implement/fixtures/site-spec-ws8.fieldnote.json) —
  single-page Fieldnote spec exercising all five variants.
- [`site-spec-ws8.signal.json`](../../test/ws8-implement/fixtures/site-spec-ws8.signal.json) —
  multi-page Signal spec using all five variants across pages.

All fixture quotes/contact data are fictional `.example` fixture data.

## Verification

From the repository root:

```sh
node --test packages/site-spec/test/ws8-implement/*.test.mjs
npm --prefix packages/site-spec test
node packages/site-spec/src/ws8-implement/cli.mjs catalog
node packages/site-spec/src/ws8-implement/cli.mjs validate \
  --input packages/site-spec/test/ws8-implement/fixtures/site-spec-ws8.fieldnote.json \
  --scope site:alder-rye
node packages/site-spec/src/ws8-implement/cli.mjs build \
  --input packages/site-spec/test/ws8-implement/fixtures/site-spec-ws8.signal.json \
  --out <new-dir> --scope site:northline --origin https://northline.example
node packages/site-spec/src/ws8-implement/demo.mjs
npm test
```

The tests cover fixture validation, all five renderers and fallbacks, typed
registry isolation, descriptive/redacted errors, deterministic single/multi
page composition, shells/navigation, local responsive CSS-only assets,
canonical origin sitemap/robots, contact-form attachment compatibility,
bounded renderer overrides, stale/substituted evidence refusal, callback
isolation, no network, CLI build/validate/catalog refusal paths and the
runnable demo. The slice is re-exported from `packages/site-spec/src/index.mjs`, mapped to the
`./ws8` export and `ws8` script, and wired into the existing site-spec CI suite by the wiring stream
([docs/M2_ENGINE_WIRING.md](../../../../docs/M2_ENGINE_WIRING.md)).
