# WS18 — Industry presets: nonprofit, home services, wellness/creator and professional services

Offline, zero-dependency pure-ESM implementation slice for milestone M4 (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313)). It
delivers four editable industry demo site specs composed from the **same
reconciled 35-variant catalog** ([`ws17-registry`](../ws17-registry/README.md))
and the **same frozen 63-token WS4 brand token system** (two presets,
light/dark modes, comfortable/compact density and validated branding
overrides). It adds no route, Worker import, Wrangler key, binding, migration,
provider call, release-matrix surface, package dependency or second publishing
stack.

## Four original visual directions

| Industry | Fixture (editable spec) | Preset / mode / density | Brand accent | Shell / layout | Primary CTA |
| --- | --- | --- | --- | --- | --- |
| Nonprofit | [`fixtures/industry-nonprofit.json`](fixtures/industry-nonprofit.json) | `fieldnote` / light / comfortable | `#1f5d46` green, focus `#0b5cad` | `navigation.classic` + `footer.simple`, single-page | `cta.banner` → fictional `mailto:hello@lantern-square.example` |
| Home services | [`fixtures/industry-home-services.json`](fixtures/industry-home-services.json) | `signal` / dark / compact | `#d9652b` orange, focus `#7fd4ff` | `navigation.overlay` + `footer.multi-column`, multi-page | `cta.split` → `/contact/` |
| Wellness / creator | [`fixtures/industry-wellness-creator.json`](fixtures/industry-wellness-creator.json) | `fieldnote` / dark / comfortable | `#f0a8c0` rose, focus `#9fe0ff` | `navigation.centered` + `footer.multi-column`, multi-page | `cta.split` → `/contact/` |
| Professional services | [`fixtures/industry-professional-services.json`](fixtures/industry-professional-services.json) | `signal` / light / compact | `#0b3a67` navy, focus `#0b5cad` | `navigation.classic` + `footer.simple`, multi-page | `cta.banner` → `/contact/` |

Every preset has a distinct preset/mode/density combination, accent/focus
pair, shell, layout, ordering and copy direction. Every resolved appearance
must pass all WCAG 2.2 AA token contrast pairs; invalid branding overrides are
refused with `branding_contrast_failed`. No new tokens, raw colors or copied
templates are introduced.

Across the four demos all **35 WS17 catalog variants** are rendered at least
once (checked by the demo and tests), while the four specs themselves remain
ordinary editable `version: 2` JSON documents.

## Fictional demo data and licensed assets

- All organizations, people, quotes, metrics, prices and emails are clearly
  fictional demo data. Emails and origins use reserved `.example` domains
  (`hello@lantern-square.example`, `bookings@copper-latch.example`, etc.).
- Media-bearing variants with explicit rights metadata (`trust.logo-strip`,
  `trust.credentials`, `gallery.project-showcase`, `projects.project-grid`,
  `projects.progress-cards`, `team.people-grid`, `team.featured-person`,
  `blog.article-grid`) use `rights: "licensed"` with fictional attribution and
  accessible alt text. `WS18_ASSET_POLICY` records this policy.
- Because the frozen asset pipeline remains disabled, licensed demo imagery is
  represented by **local CSS-only responsive frames** through the WS4 media
  primitive. No `<img>`, `<picture>`, `<script>`, `<iframe>`, `src`, `url()` or
  remote request is emitted; the local-asset recorder keeps `remote: false`,
  `src: null` and `file: null`.
- `contact.split-form` is composed without an approved adapter, so it renders
  the honest unavailable notice and a validated `.example` `mailto:` action —
  never a form or fake success state.

## Responsive navigation, accessible CTA and editable specs

- **Responsive navigation**: WS12 `navigation.centered` and
  `navigation.overlay` emit a native keyboard-operable `details`/`summary`
  `Menu` disclosure below 720px and inline links above; WS7
  `navigation.classic` wraps/stacks below 640px. Multi-page demos mark the
  current page with `aria-current="page"`; the single-page demo links to
  emitted section anchors (`#lo-<12 hex>`).
- **Accessible primary CTA**: every demo index contains one `cta.banner` or
  `cta.split` rendered as a native focusable anchor with a descriptive action
  label and validated destination (`mailto:` on the single-page demo,
  `/contact/` on multi-page demos). Focus rings use `focus.ring`, targets keep
  the density touch target and reduced-motion rules are always present.
- **Editable site spec**: each fixture is a closed `version: 2` spec with
  `industry`, `name`, `tagline`, `about`, `services`, `contactEmail`,
  `preset`, `colorMode`, `density`, `layout`, `branding` and `modules`
  (`id`, `page`, `key`, `props`). Edit any copy, branding color, module prop,
  order or module selection and re-run `validate`/`build` (CLI) or
  `validateWs18Spec`/`composeWs18Site` (pure API).

## Pure API

- `validateWs18Spec(spec, { scopeKey?, path?, links? })` — typed validation
  against the WS17 registry with WS4 contrast, WS5 instance/link helpers,
  module props validation, media alt/rights pairing and descriptive errors.
- `validateWs18ForComposition(spec, { scopeKey, origin?, renderers? })` —
  composition preflight (scope required by default, origin validation,
  renderer availability, WS6 dependency plan).
- `composeWs18Site(spec, { scopeKey, origin?, renderers? })` — deterministic
  static bundle: pages, CSP, inline scoped CSS (per-page WS7/WS12/WS13/WS15/WS16
  supplemental styles built by the owning slice), provenance, export manifest,
  SEO/sitemap/robots with explicit origin, local assets, licensed asset-rights
  report, dependency plan, composition summary and byte-ready files.
- `validateWs18RenderResult(result, { spec, scopeKey })` and
  `validateWs18ExportManifest(manifest, { spec, pages })` — refuse stale,
  substituted or digest-mismatched evidence.
- `buildWs18Catalog()` — machine-readable catalog of the four presets and the
  shared 35-variant catalog identity.
- `WS18_INDUSTRY_PRESETS`, `WS18_CONTRACT`, `WS18_DEPENDENCIES`,
  `WS18_WIRING_PATCH` and `WS18_CI_INTEGRATION`.

All pages are checked with frozen WS3 `validateRenderedHtml` (CSP, allowlisted
tags/classes/attributes, one h1, landmarks, no scripts/images/remote assets)
and WS2 `validateScopedCss` with the branded appearance token map, WS5 link
rules, deterministic scope-id checks and the `MAX_PAGE_HTML_BYTES` limit.
Unknown callbacks/options throw a `TypeError` before any work. The opaque
`scopeKey` is used only for deterministic instance ids and is never emitted.

## CLI and runnable demo

Node-only adapters import the pure entry point:

```sh
# Catalog and validation
node packages/site-spec/src/ws18-industry/cli.mjs catalog
node packages/site-spec/src/ws18-industry/cli.mjs validate \
  --input packages/site-spec/src/ws18-industry/fixtures/industry-nonprofit.json \
  --scope site:ws18-nonprofit --origin https://lantern-square.example

# Build an editable spec to a new directory (refuses existing output)
node packages/site-spec/src/ws18-industry/cli.mjs build \
  --input packages/site-spec/src/ws18-industry/fixtures/industry-home-services.json \
  --out <new-dir> --scope site:ws18-home-services --origin https://copper-latch.example

# Deterministic demo of all four industry demos
node packages/site-spec/src/ws18-industry/demo.mjs
node packages/site-spec/src/ws18-industry/demo.mjs --out <new-dir>
```

`demo.mjs --out` writes each demo's static pages/SEO files plus
`design-export.json` and `site-spec.json`, a `demo-summary.json` with checks,
page sizes and digests, and an `asset-licenses.json` manifest of fictional
licensed asset metadata.

## Tests, wiring and boundaries

```sh
node --test packages/site-spec/test/ws18-industry/*.test.mjs
npm --prefix packages/site-spec test
npm test
```

The existing `site-spec` CI job runs `node --test` in `packages/site-spec` and
automatically discovers `test/ws18-industry/*.test.mjs`; no CI edit is needed.
This stream edits no shared file. `WS18_WIRING_PATCH` proposes the
`src/index.mjs` re-export and `package.json` `./ws18` export + `ws18` script
for the wiring stream to apply.

Owned globs: `packages/site-spec/src/ws18-industry/**` and
`packages/site-spec/test/ws18-industry/**`. Output is offline editable demo
evidence only; it is not owner acceptance, deployment or live-service
acceptance. Browser/visual QA, preview catalog and release gates belong to
later M4 streams (WS19–WS22).
