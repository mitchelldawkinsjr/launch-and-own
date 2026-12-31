# WS19 — Multi-page and single-page composition

Offline, zero-dependency pure-ESM composition slice for milestone M4 (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313)). It
composes the seven WS19 page types — `home`, `about`, `services`,
`service-detail`, `contact`, `blog`, `article-detail` — plus a one-page layout
over the reconciled WS17 module registry, with generated collection routes,
breadcrumbs, internal anchors, route/link validation, SEO/canonical/sitemap and
an exact-byte preview. It adds no production route, Worker import, Wrangler key,
binding, D1 migration, provider call or release-matrix surface.

> Scope note: owned globs are `packages/site-spec/src/ws19-multi/**` and
> `packages/site-spec/test/ws19-multi/**`. Shared entry points, package metadata
> and docs indexes are owned by the wiring stream; `WS19_WIRING_PATCH` was
> applied in [docs/M4_WEBSITE_WIRING.md](../../../../docs/M4_WEBSITE_WIRING.md)
> (`./ws19` export + `ws19` CLI script + index re-export). WS19 itself edited no
> shared file.

## What it implements

- **Owned site document** (`contract.mjs`, `validation.mjs`):
  `schema: "launch-and-own/multi-page-site"`, `version: 1`, closed `site`,
  `shell`, `collections` and `pages`. `site.layout` is `multi-page` (all seven
  page types) or `single-page` (only `pages.home`, one `/` route). Every page
  lists only the sections it opts in to; omitting sections emits no modules.
- **Opt-in sections and reuse** (`validation.mjs`):
  - any of the 35 WS17 reconciled variants may be configured as the shell
    (`navigation.*`, `footer.*`) or as an opt-in content section; WS19 also
    provides `ws19.collection-index` for generated collection listings;
  - the same module may be reused on multiple pages and repeated twice (or
    more) on one page, each instance receiving its own sequential slot
    (`<route-slot-prefix>:01`, `:02`, …) and deterministic
    `lo-<12 hex>` instance id derived from the runtime `scopeKey`, slot and
    module id; a hero is limited to one and must be first, a contact section is
    limited to one and must be last, and detail templates cannot add a hero
    because the detail entry owns the page `h1`;
  - spec-bound fields (`name`, `tagline`, `about`, `contactEmail`,
    `services`) are derived from the validated site/collection content or may
    be overridden by closed, WS17-validated module props.
- **Collections and generated routes** (`routes.mjs`):
  - `collections.services` (1–6) and `collections.articles` (1–12) use
    validated lowercase kebab slugs that are unique per collection and refuse
    reserved names;
  - multi-page emits `/`, `/about/`, `/services/`,
    `/services/<service-slug>/`, `/contact/`, `/blog/`,
    `/blog/<article-slug>/` with canonical `public/.../index.html` paths and
    `.../index.html` URLs aliases; single-page emits only `/`;
  - `validateWs19RoutePlan` verifies schema/version, exact generated route
    order/content, safe lowercase paths, unique URLs/file paths/aliases, no
    hosting-config names/traversal/encoded characters, and rejects tampered
    plans (`route_mismatch`, `route_count_mismatch`, `unsafe_route_url_path`,
    etc.).
- **Generated breadcrumbs and internal anchors** (`routes.mjs`,
  `renderers.mjs`, `compose.mjs`):
  - home has no breadcrumb navigation; every other base route renders
    `Home > current page`; service/article detail routes render
    `Home > parent collection page > current entry` with
    `aria-current="page"` on the current item;
  - every authored section and generated detail section has a derived `id`
    anchor; the bundle exposes `breadcrumbs` and `anchors` manifests, and
    single-page shell navigation/footer links resolve to generated section
    anchors only for the sections opted in to.
- **Route and link validation** (`routes.mjs`, `compose.mjs`):
  - every generated `<a href>` is validated against the emitted route plan
    (canonical path or alias), `#main`/derived `#lo-…` anchors present on that
    page, or a `mailto:` matching the validated `contactEmail`; external,
    scheme, query/hash, traversal, asset and unknown links are refused;
  - the frozen WS3 HTML/CSP/class/secret safety pass is still run on every page
    (`validateRenderedHtml`), with extended WS19 route hrefs first validated
    against the route plan and mapped to `/` for that allowlist pass; scope ids
    are checked to match derived root/header/footer/section ids exactly and the
    runtime `scopeKey` is never emitted.
- **Shells and design tokens** (`renderers.mjs`, `compose.mjs`):
  the shell honours the WS17 `navigation.classic` / `navigation.centered` /
  `navigation.overlay` and `footer.simple` / `footer.multi-column` identities
  while rendering links from the extended WS19 route plan (including `/blog/`
  and collection routes) with WS4/WS12 scoped styles; content modules call the
  live WS17 renderers and owning slice supplemental CSS builders (WS12/WS13/
  WS15/WS16) with all CSS validated by `validateScopedCss`.
- **SEO / canonical / sitemap** (`seo.mjs`):
  every emitted route gets deterministic, safe title/description/heading from
  validated content and collection entries. With an explicit strict lowercase
  `https://` DNS origin, the bundle records canonical URLs per emitted route
  (including collection details) and emits deterministic `public/sitemap.xml`
  and `public/robots.txt`. Without an origin no canonical URL, sitemap or
  robots file is generated. As in WS6, `<link rel="canonical">` is not injected
  because frozen `validateRenderedHtml` has no `link` tag/meta `property`.
- **Exact preview** (`compose.mjs`, `cli.mjs`):
  `bundle.preview` (and `createWs19ExactPreview`) carries the exact composed
  page HTML and file-digest manifest; `verifyWs19ExactPreview` refuses stale or
  substituted preview content/digests. The CLI `preview` and `build` commands
  write the same page/SEO bytes; preview additionally writes
  `preview-manifest.json` and supports `--serve` on a loopback-only server
  serving those exact files.
- **No hardcoded demo links**: every link is generated from the route plan,
  derived section anchors, validated email or form destination; there are no
  literal collection/demo URLs in renderers or fixtures.
- **CLI and demo** (`cli.mjs`, `demo.mjs`, Node-only adapters):
  - `validate --input <site.json> [--scope <scope>] [--contact-form <form.json>] [--origin <https-origin>]`
  - `preview --input <site.json> --out <new-dir> --scope <scope> [--contact-form] [--origin] [--serve] [--port]`
  - `build --input <site.json> --out <new-dir> --scope <scope> [--contact-form] [--origin]`
  - `catalog`
  - `demo.mjs [--out <new-dir>]` composes both bundled fixtures and prints
    deterministic route/repeat/preview digest evidence.
- **Contact form policy**: `contact.split-form` is only attached with a
  validated WS3 `contactForm` (`workerUrl` + Turnstile `sitekey`). With a valid
  attachment it emits the form, Turnstile script and contact-form CSP additions;
  without one it renders the honest “currently unavailable” notice and never
  emits a form or fakes success. Invalid attachments fail validation.

## Usage

```js
import {
  validateWs19Spec,
  composeWs19Site,
  verifyWs19ExactPreview
} from './packages/site-spec/src/ws19-multi/index.mjs';

const validation = validateWs19Spec(siteDocument);
const bundle = composeWs19Site(siteDocument, {
  scopeKey: 'site:cedar-lane',
  origin: 'https://cedar-lane.example' // optional, explicit only
});
bundle.routes;          // generated home/about/services/detail/contact/blog/article routes
bundle.breadcrumbs;     // generated trails per route pageId
bundle.anchors;         // generated section anchors per route pageId
bundle.seo;             // metadata, canonical URLs, sitemap/robots files
bundle.files;           // exact page + SEO files with sha256/bytes/content
bundle.preview;         // exact preview snapshot (pages with HTML + file manifest)
verifyWs19ExactPreview(bundle.preview, bundle).ok; // true
```

## Fixtures

- [`fixtures/multi-page-fieldnote.json`](fixtures/multi-page-fieldnote.json):
  fictional “Cedar & Lane Studio” multi-page site (9 routes: 4 collection
  detail routes), reusing `faq.accordion` twice on home and across home/about,
  `page-introduction.breadcrumb-banner` across 4 pages, and `cta.split` /
  `cta.banner` across all detail routes.
- [`fixtures/single-page-signal.json`](fixtures/single-page-signal.json):
  fictional “Northline Works” one-page site with generated internal anchors,
  unlinked service collection listing, and reused modules.

## Verification

From the repository root:

```sh
node --test packages/site-spec/test/ws19-multi/*.test.mjs
node packages/site-spec/src/ws19-multi/cli.mjs catalog
node packages/site-spec/src/ws19-multi/cli.mjs validate \
  --input packages/site-spec/src/ws19-multi/fixtures/multi-page-fieldnote.json \
  --scope site:ws19-demo --origin https://cedar-lane.example
node packages/site-spec/src/ws19-multi/cli.mjs preview \
  --input packages/site-spec/src/ws19-multi/fixtures/multi-page-fieldnote.json \
  --out <new-dir> --scope site:ws19-demo --origin https://cedar-lane.example
node packages/site-spec/src/ws19-multi/cli.mjs build \
  --input packages/site-spec/src/ws19-multi/fixtures/single-page-signal.json \
  --out <new-dir> --scope site:ws19-single
node packages/site-spec/src/ws19-multi/demo.mjs
npm --prefix packages/site-spec test
npm test
```

Every command runs offline without installing dependencies. A green offline
suite is not owner acceptance, visual acceptance, deployment or live-service
acceptance.
