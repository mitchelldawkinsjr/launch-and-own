# WS16 — Original people/editorial variants: people grid, featured person, article grid, article list and breadcrumb banner

Offline, zero-dependency pure-ESM implementation slice for milestone M3 (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work
thread [#360](https://github.com/mitchelldawkinsjr/launch-and-own/issues/360)).
It implements the five WS16 people/editorial variants on top of the frozen
WS2/WS3 contracts, the WS4 design system, the WS5 typed registry/validator and
the WS6 shell renderers/metadata/SEO helpers, and adds token-only scoped style
contributions through WS2 scoped CSS validation. It adds no route, Worker
import, Wrangler key, binding, migration, provider call or release-matrix
surface, and it is independent of WS7–WS9.

## Variants

| Variant | Typed props (closed) | Rendering and accessible controls |
| --- | --- | --- |
| `team.people-grid` | optional `heading` (≤120, default `People`), optional `intro` (≤260), required 1–8 `items` of `{ name ≤80, role ≤80, bio? ≤260, alt ≤120, attribution? ≤80, rights? enum owned\|licensed\|permission-granted (default owned) }` | Section h2, intro copy and a responsive 1/2/3/4-column `lo-grid` of `article.lo-card` cards. Each card carries a CSS-only local portrait frame via WS4 `renderMedia` (`role="region"` labelled by required `alt`), optional attribution caption, h3 name, role eyebrow and optional bio. No social/contact links or invented credentials. |
| `team.featured-person` | optional `heading` (≤120, default `Featured person`), required `name` (≤80), `role` (≤80), `bio` (≤500), `alt` (≤120), optional 0–4 `highlights` (≤120 each), optional `attribution` (≤80), `rights` (default owned) | Section h2 followed by a two-column split on wide screens: one CSS-only local portrait frame with required alt and optional attribution, beside h3 name, role eyebrow, prose bio and optional `lo-list` highlights (omitted cleanly when empty). Distinct single-profile layout, not a card grid. |
| `blog.article-grid` | optional `heading` (≤120, default `Articles`), optional `intro` (≤260), required 1–9 `items` of `{ title ≤120, summary ≤260, date? ≤40, category? ≤60, readTime? ≤40, alt ≤120, href? ≤120, linkLabel? ≤80, attribution? ≤80, rights? enum (default owned) }` | Section h2, copy and a responsive 1/2/3-column `lo-grid` of `article.lo-card` cards with CSS-only local media frames (required alt, optional attribution), metadata line in category/date/readTime order, h3 title, prose summary and one optional validated internal link rendered as a `lo-action` anchor. Missing/invalid destinations keep plain h3 titles and never emit anchors. |
| `blog.article-list` | optional `heading` (≤120, default `Articles`), required 1–9 `items` of `{ title ≤120, summary ≤260, date? ≤40, category? ≤60, author? ≤80, href? ≤120, linkLabel? ≤80 }` | Section h2 and a single-column editorial list of `article.lo-stack` rows with wide dividers, no media frames, h3 title, prose summary, metadata line in date/category/author order and the same validated internal-link semantics. |
| `page-introduction.breadcrumb-banner` | optional `eyebrow` (≤60), `heading` (≤120, falls back to page metadata heading), `intro` (≤260), `bannerLabel` (≤60), `bannerAlt` (≤120) | Breadcrumb `nav.lo-nav` with `aria-label="Breadcrumb"` and an ordered `lo-list` derived only from emitted pages/routes; the current page is text with `aria-current="page"`. Eyebrow, page heading and intro plus an optional CSS-only local panel that renders only when `bannerAlt` is supplied. Heading is h1 only when the page has no hero and this is the first breadcrumb banner, otherwise h2, keeping exactly one h1 per page. |

All strings pass WS5/WS3 safe-text validation (no markup, schemes, event
handlers, CSS/template syntax, URLs in copy or secrets) and are escaped. All
rendered HTML uses only the closed WS3 tag/class/attribute allowlist, so every
composed page passes `validateRenderedHtml`; scoped CSS (WS4 base plus WS16
contributions) passes WS2 `validateScopedCss`. No script, `img`, `picture`,
`link`, `url()`, inline style or external request is emitted.

## Typed collections, links and media attribution

- **Collections** use WS5 `objectList` with bounded counts (1–8 people, 1–9
  articles, optional 0–4 highlights) and closed nested fields. Unknown fields,
  markup, secrets, missing required fields, oversized values, invalid rights
  enum values and out-of-range counts are refused with structured
  page/module/field/path errors; secret-like values are redacted.
- **Link semantics**: optional article `href` values are validated with WS5
  `validateInternalLink` against deterministic routes/fragments for the spec
  layout. External/protocol-relative URLs, `mailto:`, asset paths, query
  strings, traversal, arbitrary fragments and un-emitted routes are refused at
  validation; rendering defensively emits anchors only for validated internal
  route/fragment targets and keeps plain headings when no destination is
  supplied. Fragments are re-checked during composition so `#lo-…` targets
  must exist in the rendered page.
- **Media attribution/rights**: team and article-grid media are CSS-only local
  responsive frames while the asset pipeline stays disabled. Each item requires
  accessible `alt` text, supports optional opaque `attribution` rendered as the
  frame credit caption, and carries `rights` metadata (`owned`, `licensed` or
  `permission-granted`, default `owned` for generated local frames). Composed
  bundles record each WS16 frame in `ws16.mediaRecords` alongside the standard
  `localAssets` manifest, all with `remote: false`, `src: null`,
  `file: null`, `networkRequired: false`.
- **Scoped styles**: `styles.mjs` adds variant-specific token-only rules scoped
  under both the root and module deterministic instance IDs (people-grid
  1/2/3/4 columns at 640/720/1024/1440 breakpoints, featured split, article
  grid 1/2/3 columns, editorial list dividers without card frames, breadcrumb
  banner stacked/wide layout). No new tokens are introduced and no raw colors,
  `url()`, `!important` or motion rules are emitted; WS4 reduced-motion rules
  stay inherited.

## Typed registry and module-level props

`WS16_MODULE_DESCRIPTORS` are declared with `defineModuleDescriptor` and added
only through `extendModuleRegistry(DEFAULT_MODULE_REGISTRY, …)`. The frozen
`DEFAULT_MODULE_REGISTRY` stays at 14 variants and refuses WS16 ids as
`unknown_module_id`. `WS16_MODULE_REGISTRY` has 19 variants.

WS16 specs remain v2 specs with the frozen closed spec fields. Module entries
may carry an optional closed `props` object for the five WS16 variants:

```json
{
  "id": "team.people-grid",
  "page": "about",
  "props": {
    "heading": "Meet the studio",
    "items": [
      {
        "name": "Fixture Person",
        "role": "Fixture role",
        "alt": "Fixture portrait panel description",
        "attribution": "Fixture Studio frame",
        "rights": "owned"
      }
    ]
  }
}
```

Built-in variants refuse module-level props
(`props_not_allowed_for_builtin`). Validation reuses the WS5 structural
validator through a shadow registry, then validates WS16 props against the
registered typed schema and link rules.

## Composition boundary

Frozen WS3 `validateSiteSpecV2`/`buildRenderPlan` and WS6
`validateForComposition` reject module ids outside the 14 frozen variants, and
the shared allowlist has no slice-specific classes. Editing shared files is
outside WS16 scope, so WS16 ships its own pure deterministic composition
adapter (`composeWs16Site`) that reuses WS5 validation/link rules, WS4 design
system CSS and primitives, WS6 shell renderers/metadata/SEO/local asset
recorder and WS3 HTML/CSS safety validators, plus WS16's own scoped style
contributions and variant renderers. Output is an immutable offline bundle with
`renderResult`, `exportManifest`, `seo`, `localAssets`, `dependencies`,
`files`, `ws16` (variant/style/media metadata) and deterministic digests. The
bundle schemas are WS16-specific (`launch-and-own/ws16-*`) rather than
pretending to satisfy frozen WS3 validators. `WS16_WIRING_PATCH` recorded the
exact minimal shared-file edits, applied by the wiring stream in
[docs/M3_CATALOG_WIRING.md](../../../../docs/M3_CATALOG_WIRING.md); WS16 edits
no shared file. The `src/ws16-people-editorial/` and
`test/ws16-people-editorial/` path aliases re-export this slice without
duplicating implementation.

## Usage

```js
import {
  validateWs16Spec,
  composeWs16Site,
  WS16_MODULE_REGISTRY
} from './packages/site-spec/src/ws16-people/index.mjs';

const validation = validateWs16Spec(spec, { scopeKey: 'site:alder-rye' });
if (!validation.ok) console.error(validation.errors);

const bundle = composeWs16Site(spec, {
  scopeKey: 'site:alder-rye',
  origin: 'https://alder-rye.example' // optional explicit canonical origin
});
bundle.renderResult.pages;   // [{ path, html }]
bundle.exportManifest;       // WS16 digest-bound export manifest
bundle.localAssets;          // CSS-only frames
bundle.ws16.mediaRecords;    // alt/attribution/rights metadata
bundle.files;                // ready-to-write static files
```

## Fixtures

- [`module-fixtures.json`](../../test/ws16-people/fixtures/module-fixtures.json)
  — validated module fixture set covering all five variants in both presets
  (fieldnote light comfortable, signal dark compact).
- [`site-spec-ws16.fieldnote.json`](../../test/ws16-people/fixtures/site-spec-ws16.fieldnote.json)
  — multi-page Fieldnote spec exercising all five variants, breadcrumb h1
  ownership, media attribution and internal article links.
- [`site-spec-ws16.signal.json`](../../test/ws16-people/fixtures/site-spec-ws16.signal.json)
  — multi-page Signal spec using all five variants across pages with compact
  roster/profile layouts and a breadcrumb banner on the About page.

All fixture people, articles, credits, dates and links are fictional `.example`
fixture data.

## Verification

From the repository root:

```sh
node --test packages/site-spec/test/ws16-people/*.test.mjs
npm --prefix packages/site-spec test
node packages/site-spec/src/ws16-people/cli.mjs catalog
node packages/site-spec/src/ws16-people/cli.mjs validate \
  --input packages/site-spec/test/ws16-people/fixtures/site-spec-ws16.fieldnote.json \
  --scope site:alder-rye
node packages/site-spec/src/ws16-people/cli.mjs build \
  --input packages/site-spec/test/ws16-people/fixtures/site-spec-ws16.fieldnote.json \
  --out <new-dir> --scope site:alder-rye
node packages/site-spec/src/ws16-people/cli.mjs preview \
  --input packages/site-spec/test/ws16-people/fixtures/site-spec-ws16.signal.json \
  --out <new-dir> --scope site:northline --origin https://northline.example
node packages/site-spec/src/ws16-people/demo.mjs
node packages/site-spec/src/ws16-people/demo.mjs --out <new-dir>
npm test
```

The tests cover fixture validation in both presets, all five renderers,
typed collection bounds, internal-link validation/refusal and plain-heading
fallback, media attribution/rights records, breadcrumb derivation and
one-h1 coordination, extra scoped CSS validity, deterministic multi-page
composition, local responsive CSS-only assets, canonical origin sitemap/robots,
bounded renderer overrides, stale/substituted evidence refusal, callback
isolation, no network, CLI build/validate/preview/catalog refusal paths and the
runnable demo. A green mocked/offline suite is not owner acceptance or
live-service acceptance.
