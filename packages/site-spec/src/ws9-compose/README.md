# WS9 — Proof-site composition with reordered, omitted and repeated instances

Offline, zero-dependency pure-ESM implementation slice for milestone M2 (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work
thread [#335](https://github.com/mitchelldawkinsjr/launch-and-own/issues/335)).
It composes the **ten original WS7 + WS8 variants** into two original proof
sites — nonprofit and home services — using the same components with reordered,
omitted and repeated instances and explicit brand changes. It adds no route,
Worker import, Wrangler key, binding, migration, provider call, release-matrix
surface or second publishing path.

## Supported components (same WS7/WS8 variants)

| Library | Variant | Kind / slot | Notes |
| --- | --- | --- | --- |
| WS7 | `navigation.classic` | shell header | Exactly one, first module; reads `spec.name`. |
| WS7 | `footer.simple` | shell footer | Exactly one, last module; validated route/section actions. |
| WS7 | `hero.split` | content (h1) | At most one per page and first content; local CSS media frame. |
| WS7 | `about.split-story` | content | Reorderable/repeatable; local CSS media frame. |
| WS7 | `services.icon-grid` | content | Requires at least one `spec.services` item. |
| WS8 | `cta.banner` | content | One validated action; follows hero, precedes contact. |
| WS8 | `faq.accordion` | content | Native `details`/`summary`; repeatable with distinct keys/props. |
| WS8 | `testimonials.quote-grid` | content | Registered but intentionally omitted from both proof sites. |
| WS8 | `gallery.grid` | content | CSS-only local frames with accessible alt; repeatable. |
| WS8 | `contact.contact-details` | content | At most one per page and last; safe placeholder when `contactEmail` is blank. |

No frozen base WS2/WS3 variant (`header.bar`, `contact.form`, etc.) and no
arbitrary module id is accepted: they fail with `module_outside_ws9_scope` or
`unknown_module_id`. WS9 reuses the exact WS7/WS8 descriptor objects, renderer
functions and WS7 scoped stylesheet (which already includes the WS4 base
stylesheet and branding tokens).

## Composition rules

A WS9 spec is an explicit `version: 2` object with the closed v2 fields plus
optional `branding` and optional module `key` / `props`:

```json
{
  "version": 2,
  "name": "Cedar Ring Learning Garden",
  "tagline": "…",
  "about": "…",
  "services": ["…"],
  "preset": "fieldnote",
  "colorMode": "light",
  "density": "comfortable",
  "layout": "single-page",
  "branding": { "name": "…", "accent": "#1f5d46", "accentForeground": "#ffffff", "focusRing": "#0b5cad" },
  "modules": [
    { "id": "navigation.classic" },
    { "id": "hero.split", "page": "index", "key": "welcome" },
    { "id": "faq.accordion", "page": "index", "key": "visiting", "props": { "…": "…" } },
    { "id": "faq.accordion", "page": "index", "key": "workshops", "props": { "…": "…" } },
    { "id": "footer.simple" }
  ]
}
```

- **Reorder**: non-hero/non-contact content modules may appear in any order.
  The proof sites deliberately order sections differently (nonprofit places
  `about.split-story` before `services.icon-grid` on its single page; home
  services places services first on the index and about on a separate route).
- **Omit**: content modules may be omitted; multi-page requires content on every
  emitted route. Both proof sites omit `testimonials.quote-grid` and
  `contactEmail`.
- **Repeat**: non-hero, non-contact content modules may repeat on a page and
  across pages. Each instance gets its sequential slot (`index:01`, `index:02`,
  …) and a unique deterministic WS2 instance id derived from `scopeKey`, slot
  and module id. Optional `key` values must be unique across the spec. Hero,
  contact and shell repetition are refused with specific codes.
- **Brand**: `preset`, `colorMode`, `density` and WS4 `branding` overrides
  (`name`, `accent`, `accentForeground`, `focusRing`) are validated with
  `resolveAppearance`; every WCAG 2.2 AA contrast pair must pass or composition
  fails with `branding_contrast_failed`. The resolved token values (including
  the brand accent and focus ring) are emitted as `--lo-*` custom properties in
  the scoped stylesheet.
- **Props**: WS8 variants take closed module-level `props` validated by the
  shared WS5 typed schema. WS7 variants derive props from the spec fields only
  and refuse module-level `props` (`props_not_allowed_for_builtin`).
- **Limits**: up to 40 modules per spec, 12 content modules per page, at most
  one hero and one contact per page.
- **Validation**: descriptive `page` / `moduleIndex` / `moduleId` / `field` /
  `path` / `code` errors, secret redaction, WS5 link rules, disabled assets
  refusal, deterministic instance plan and no `scopeKey` leak.

## Proof sites

Fixtures live in [`fixtures/`](fixtures/):

- [`proof-nonprofit.json`](fixtures/proof-nonprofit.json) — **Cedar Ring
  Learning Garden**, single-page `fieldnote` light comfortable brand with a
  green `#1f5d46` accent and `#0b5cad` focus ring. Uses all nine non-testimonial
  original components and repeats `faq.accordion` twice on the index with keys
  `visiting` and `workshops`.
- [`proof-home-services.json`](fixtures/proof-home-services.json) — **Copper
  Latch Home Services**, four-page `signal` dark compact brand with an orange
  `#d9652b` accent and `#7fd4ff` focus ring. Uses the same nine components
  across `index`, `about`, `services` and `contact`, repeats `gallery.grid`
  twice on the index (`work-panels`, `seasonal-checklist`) and repeats
  `faq.accordion` and `services.icon-grid` across pages.
- Both prove **no fake contact or testimonials**: `testimonials.quote-grid` and
  `contactEmail` are omitted in the specs, no `mailto:`/`tel:` link or email /
  phone / street address exists in output, and `contact.contact-details`
  renders the honest placeholder **“Contact details are available on
  request.”** The policy is recorded in `WS9_PROOF_POLICY`.
- The proofs are visibly distinct: different preset, light/dark color mode,
  comfortable/compact density, branding accent/focus ring, ordering, repetition
  pattern, layout and copy.

## Module examples

[`module-examples.json`](fixtures/module-examples.json) is generated
deterministically by `buildModuleExamples()` and covers all ten variants in
both the nonprofit and home-services contexts. `examples` email/URLs/quotes are
absent; `testimonials.quote-grid` is marked `omitted: true`; WS7 examples show
`specBinding` instead of module props. `validateWs9ModuleExamples()` checks
structure, coverage, safe text and context rules; the CLI `examples` command
prints the same object.

## Static composition and export evidence

`composeWs9Site(spec, { scopeKey, origin?, renderers? })` returns an immutable
bundle with:

- `renderResult` — `launch-and-own/ws9-render-result` (mode, ordered pages,
  approval digest, WS3 provenance shape, deterministic instance slots);
- `exportManifest` — WS3 `launch-and-own/design-export` shape bound to the WS9
  spec/provenance/pages and validated with `validateExportManifest` plus
  `validateWs9ExportManifest` (stale/substituted page, spec and provenance
  evidence is refused);
- `seo` — title/description per page; canonical URLs, `sitemap.xml` and
  `robots.txt` only with an explicit strict `https://` origin (never inferred);
- `localAssets` — CSS-only responsive frames recorded with `remote: false`,
  `src: null`, `file: null`;
- `dependencies` — WS6 dependency plan (all proof modules satisfied);
- `composition` — `moduleOrder`, per-page `pageOrders`, `moduleCounts`,
  `repeatedModuleIds`, `repeatedInstances` (keys + module indexes),
  `slotInstances` (slot/instance id/key), `usedOriginalVariants`,
  `omittedOriginalVariants` and resolved branding;
- `files` — byte-ready static files (pages + optional SEO files).

Every page is checked with frozen WS3 `validateRenderedHtml` (CSP, allowlisted
tags/classes/attributes, one h1, landmarks, no scripts/images/remote assets),
WS2 `validateScopedCss` with the branded appearance token map, WS5 link rules
and deterministic scope-id verification. The opaque `scopeKey` is used only for
instance id derivation and is never emitted in pages, manifests, SEO, local
asset records or provenance. Options are closed (unknown callbacks such as
`onWrite`/`onCompose` throw a `TypeError` before any work). Renderer overrides
are accepted only for the ten supported ids and still pass the tag/class
allowlist checks.

## CLI, demo and browser evidence

Node-only adapters import the pure entry point:

```sh
# Validate, catalog and generated examples
node packages/site-spec/src/ws9-compose/cli.mjs catalog
node packages/site-spec/src/ws9-compose/cli.mjs examples
node packages/site-spec/src/ws9-compose/cli.mjs validate \
  --input packages/site-spec/src/ws9-compose/fixtures/proof-nonprofit.json \
  --scope site:ws9-nonprofit --origin https://cedar-ring.example

# Clean static build to a new directory (refuses existing output and failed specs)
node packages/site-spec/src/ws9-compose/cli.mjs build \
  --input packages/site-spec/src/ws9-compose/fixtures/proof-nonprofit.json \
  --out <new-dir> --scope site:ws9-nonprofit --origin https://cedar-ring.example
node packages/site-spec/src/ws9-compose/cli.mjs build \
  --input packages/site-spec/src/ws9-compose/fixtures/proof-home-services.json \
  --out <new-dir> --scope site:ws9-home-services --origin https://copper-latch.example

# Deterministic demo: validates everything, composes both proofs and prints checks
node packages/site-spec/src/ws9-compose/demo.mjs
node packages/site-spec/src/ws9-compose/demo.mjs --out <new-dir>

# Real-browser evidence (requires repository `npm ci` + Playwright Chromium)
node packages/site-spec/src/ws9-compose/browser-evidence.mjs
```

`preview` behaves like `build` with a preview manifest. Build/preview refuse an
existing output directory and write nothing when validation fails. No network is
required for rendering, validation or build.

### Browser evidence

`browser-evidence.mjs` builds both proof sites offline into temporary loopback
servers and drives Chromium at **375, 768 and 1440 px** across every emitted
proof page (15 cases: 1 nonprofit page + 4 home-services pages × 3 widths). It
asserts:

- no horizontal overflow (`scrollWidth <= innerWidth` at document and body);
- zero console errors, page errors, failed requests and external requests;
- landmarks (`header`/`main`/`footer`/`nav`), exactly one `h1`, skip link to
  `#main`, current-page nav state, no scripts/images/forms/inline styles/
  tabindex/hidden content;
- keyboard: Tab focuses the skip link with a visible focus ring, Enter activates
  `#main`, Enter/Space on a native `summary` opens and closes its `details`,
  and a keyboard-visible focus ring is present on a link;
- reduced motion: `prefers-reduced-motion: reduce` matches, computed transition
  and animation durations are zero and no active animations remain;
- no fake contact or testimonials: no `mailto:`/`tel:`/external links, no email
  or phone pattern in visible text, no testimonial markers/copy, and the safe
  contact placeholder is present where expected;
- full-page screenshot evidence is written per case to
  `packages/site-spec/test/ws9-compose/evidence/screenshots/` with
  `browser-evidence.json` recording checks, measurements and screenshot hashes.

The browser command is separate from the zero-install `site-spec` CI test job;
`test/ws9-compose/browser-evidence.test.mjs` verifies the committed evidence
and screenshot files without needing Playwright.

## Contract, wiring and boundaries

`WS9_CONTRACT`, `WS9_DEPENDENCIES`, `WS9_WIRING_PATCH` and
`WS9_CI_INTEGRATION` are exported from `contract.mjs` and `index.mjs`. This
stream edits no shared file; `WS9_WIRING_PATCH` proposed only, and the wiring stream applied:

- `packages/site-spec/src/index.mjs`: add
  `export * from './ws9-compose/index.mjs';` after the router export;
- `packages/site-spec/package.json`: add the pure `./ws9` export and `ws9` CLI
  script (no dependencies or workspaces);
- `.github/workflows/test.yml`: no change needed — the existing `site-spec` job
  runs `npm test` (`node --test`) in `packages/site-spec` and automatically
  discovers `test/ws9-compose/*.test.mjs`.

## Verification

From the repository root:

```sh
node --test packages/site-spec/test/ws9-compose/*.test.mjs
npm --prefix packages/site-spec test
node packages/site-spec/src/ws9-compose/demo.mjs
node packages/site-spec/src/ws9-compose/browser-evidence.mjs
npm test
```

The slice is re-exported from `packages/site-spec/src/index.mjs` and mapped to
the `./ws9` export and `ws9` script by the wiring stream
([docs/M2_ENGINE_WIRING.md](../../../../docs/M2_ENGINE_WIRING.md)). Legacy v1 specs stay on the
unchanged `site/render-site.mjs` and are refused by WS9 composition with
`legacy_spec_not_composable`.
