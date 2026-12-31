# Authoring with the WS20 local catalog and website preview

This guide is for authors and AI tools editing the fictional WS18 industry
demos or WS19 multi-page/single-page sites without running any paid or live
service. Everything is local and deterministic.

## 1. Read the machine-readable registry

Start with [`fixtures/registry.ws20.json`](fixtures/registry.ws20.json) or:

```sh
node packages/site-spec/src/ws20-local/cli.mjs registry
node packages/site-spec/src/ws20-local/cli.mjs catalog
node packages/site-spec/src/ws20-local/cli.mjs config
```

Useful places in the catalog/registry:

- `catalog.variants[]` — all 35 variant **IDs**, family, kind, version,
  `propSchema`, props summary and both preset fixture cases.
- `catalog.variants[].fixture.cases[]` — `fieldnote` and `signal` sample
  `props` plus `previewPath` to the isolated rendered module.
- `catalog.brandControls` — presets, color modes, densities, branding fields,
  limits, 63 tokens and 12 WCAG 2.2 AA contrast pairs.
- `catalog.deviceWidths` / `catalog.breakpoints` — 375/768/1440 viewports and
  640/720/1024 breakpoints.
- `catalog.generatedConfig` — the exact generated preview config for the six
  bundled previews (pages, routes, digests, appearance, security policy).
- `ai` — entry points, edit targets, workflow and hard constraints for AI tools.

## 2. Pick an editable spec

Industry demos (WS18 version:2 closed spec):

- `packages/site-spec/src/ws18-industry/fixtures/industry-nonprofit.json`
- `packages/site-spec/src/ws18-industry/fixtures/industry-home-services.json`
- `packages/site-spec/src/ws18-industry/fixtures/industry-wellness-creator.json`
- `packages/site-spec/src/ws18-industry/fixtures/industry-professional-services.json`

Multi-page and single-page sites (WS19 `launch-and-own/multi-page-site` v1):

- `packages/site-spec/src/ws19-multi/fixtures/multi-page-fieldnote.json`
- `packages/site-spec/src/ws19-multi/fixtures/single-page-signal.json`

Edit only closed fields. In WS18 that is `version=2`, `industry`, `name`,
`tagline`, `about`, `services`, `contactEmail`, `preset`, `colorMode`,
`density`, `layout`, `branding` and `modules` (`id`, `page`, `key`, `props`).
In WS19 it is `schema`, `version`, `site`, `shell`, `collections` and `pages`.
Keep copy safe plain text (no HTML/script/URLs), keep emails on reserved
`.example` domains, keep media rights `"owned"` and do not add new tokens.

## 3. Validate before previewing

```sh
node packages/site-spec/src/ws20-local/cli.mjs validate \
  --input <edited-spec.json> --scope site:my-preview
```

Validation returns structured `errors` and `formattedErrors`; fix all of them
before composing. Secret-like values are redacted in output. Unknown fields,
scripts, inline handlers, remote URLs, unknown module IDs and invalid brand
overrides are refused.

Brand overrides are optional validated controls:

```sh
node packages/site-spec/src/ws20-local/cli.mjs validate \
  --input <edited-spec.json> --scope site:my-preview \
  --preset signal --color-mode dark --density compact \
  --brand-name "Demo Brand" \
  --brand-accent "#d9652b" \
  --brand-accent-foreground "#141414" \
  --brand-focus-ring "#7fd4ff"
```

Changing an accent alone can make contrast fail; the validator returns
`branding_contrast_failed` and refuses the change. `--brand-accent` without
`--brand-accent-foreground` lets WS4 pick an accessible foreground, but
explicit pairs are clearer for review.

## 4. Preview locally

Bundled six-site preview with catalog index, generated config, registry and 70
module previews:

```sh
node packages/site-spec/src/ws20-local/cli.mjs preview --out <new-dir>
node packages/site-spec/src/ws20-local/cli.mjs preview --out <new-dir> --serve --port 4173
```

One edited spec with brand controls:

```sh
node packages/site-spec/src/ws20-local/cli.mjs preview \
  --input <edited-spec.json> --out <new-dir> --id my-preview \
  --scope site:my-preview --origin https://demo.example \
  --preset signal --color-mode dark --density compact \
  --brand-name "Demo Brand" --brand-accent "#d9652b" \
  --brand-accent-foreground "#141414" --brand-focus-ring "#7fd4ff"
```

Open `<new-dir>/index.html` directly or use `--serve` (loopback `127.0.0.1`
only, GET/HEAD only). Check pages against the **device widths** `375x900`,
`768x1024` and `1440x1000` using your browser's responsive view. `--out` must
be a new directory; nothing is written when validation fails.

Files written:

- `index.html` — safe static catalog index (variant IDs, versions, schemas,
  props, fixture links, device widths, brand controls, generated config,
  site links).
- `preview-config.json` — generated preview config with `configDigest`.
- `registry.json` — machine-readable registry with AI guide and full catalog.
- `sites/<site-id>/...` — composed pages, `sitemap.xml` and `robots.txt`. Page
  links are rewritten from root-relative to relative so navigation works over
  `--serve` and from disk; page digests in the config describe the export bytes.
  Module preview page links point back at the module itself.
- `modules/<variant-id>/<preset>/index.html` — isolated module fixtures.

## 5. AI authoring workflow

1. Read `ai`, `variants[]` and `fixture.cases[].props` from `registry.ws20.json`.
2. Choose only registered IDs and copy safe fixture shapes before editing fields.
3. Edit a closed WS18 or WS19 spec; never add scripts, HTML, custom CSS, remote
   assets, contact form endpoints or arbitrary data.
4. Run `validate`; do not proceed while `ok` is false.
5. Run `preview` to a new directory and inspect the exact files and digests.
6. Treat local snapshots and previews as evidence for review only — not owner,
   visual, accessibility, performance, deployment or live-service acceptance.

## 6. Snapshot tests and intentional updates

Run the slice tests:

```sh
node --test packages/site-spec/test/ws20-local/*.test.mjs
```

Snapshots pin `catalog-summary.snapshot.json`, `preview-config.snapshot.json`,
`module-previews.snapshot.json` and `preview-files.snapshot.json` under
`packages/site-spec/test/ws20-local/snapshots/`, plus
`src/ws20-local/fixtures/registry.ws20.json`. After an intentional change,
refresh them once and review the diff:

```sh
node packages/site-spec/src/ws20-local/cli.mjs snapshots --out <new-dir>
node --test packages/site-spec/test/ws20-local/*.test.mjs
npm --prefix packages/site-spec test
npm test
```

Never hand-edit a digest; stale or substituted snapshot/config/catalog/bundle
evidence is refused by the pure validators.

## 7. Hard boundaries

- No arbitrary executable content: no scripts, inline event handlers, iframes,
  embeds, forms, `javascript:` URLs, `url()` CSS, executable functions/symbols
  or unknown fields.
- No paid or live services: no network requests, provider calls, live forms,
  payment endpoints, remote fonts/images or credentials/secrets.
- No new tokens or raw colors outside the frozen 63-token WS4 vocabulary.
- No shared entry-point, package, workflow, Worker, Wrangler or migration edits
  from this slice; the wiring stream applied `WS20_WIRING_PATCH` in
  [docs/M4_WEBSITE_WIRING.md](../../../../docs/M4_WEBSITE_WIRING.md).
