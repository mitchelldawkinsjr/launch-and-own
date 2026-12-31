# WS17 — Registry reconciliation: 35-variant / 18-family catalog

Offline, zero-dependency pure-ESM reconciliation slice for milestone M3 (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work
thread #361). It integrates the 10 accepted M2 foundation variants
(`ws7-implement` + `ws8-implement`) with the 25 new variants from WS12–WS16 into
one reviewed registry and catalog without editing the frozen 14-variant default
registry, copying templates, or duplicating implementation.

> Scope note: the task scope globs for this workstream are
> `packages/site-spec/src/ws17-registry/**` and
> `packages/site-spec/test/ws17-registry/**`. The WS11 confirmation plan names
> the stream slug `ws17-reconcile`; the wiring stream owns the `src/ws17-reconcile/`
> and `test/ws17-reconcile/` path aliases, which re-export this slice without
> duplicating implementation ([docs/M3_CATALOG_WIRING.md](../../../../docs/M3_CATALOG_WIRING.md)).

## Reconciled catalog

| Stream | Library | Variants |
| --- | --- | --- |
| M2 foundation | `ws7-implement` | `navigation.classic`, `footer.simple`, `hero.split`, `about.split-story`, `services.icon-grid` |
| M2 foundation | `ws8-implement` | `cta.banner`, `faq.accordion`, `testimonials.quote-grid`, `gallery.grid`, `contact.contact-details` |
| WS12 | `ws12-shell` | `navigation.centered`, `navigation.overlay`, `footer.multi-column`, `hero.centered`, `hero.slider` |
| WS13 | `ws13-service` | `about.editorial`, `services.image-grid`, `services.list`, `features.card-grid`, `features.alternating` |
| WS14 | `ws14-trust` | `trust.logo-strip`, `trust.credentials`, `statistics.metrics-grid`, `gallery.project-showcase`, `projects.project-grid`, `projects.progress-cards` |
| WS15 | `ws15-conversion` | `testimonials.carousel`, `cta.split`, `pricing.plan-grid`, `contact.split-form` |
| WS16 | `ws16-people` | `team.people-grid`, `team.featured-person`, `blog.article-grid`, `blog.article-list`, `page-introduction.breadcrumb-banner` |

**35 variants / 18 families** (`navigation`, `footer`, `hero`, `about`,
`services`, `cta`, `faq`, `testimonials`, `gallery`, `contact`, `features`,
`trust`, `statistics`, `projects`, `pricing`, `team`, `blog`,
`page-introduction`).

## What it implements

- **Registry reconciliation** (`registry.mjs`): `WS17_MODULE_REGISTRY` is
  created with WS5 `createModuleRegistry` over live slice descriptor objects and
  renderer functions (`WS7_MODULES`, `WS8/WS12–WS16` descriptors and renderers).
  Descriptors and renderer functions are reused by reference; nothing is copied
  or reimplemented. `DEFAULT_MODULE_REGISTRY` stays frozen at its 14 legacy
  built-ins and contains none of the 25 new variants.
- **Deterministic catalog and manifest** (`catalog.mjs`,
  `buildWs17Catalog()`): every variant carries identity, family, kind, slot,
  order, stream/library/source path, version/contract/schema versions, props
  mode, bindings, preset support, `requires`, WS6 dependency description, typed
  prop schema, renderer entry, style contribution metadata, fixture contract
  and descriptor digest. The catalog also records family directions, stream
  counts, the frozen default-registry digest and a comparison proving exact
  agreement with the WS11 35-variant / 18-family completion matrix.
- **Both-preset fixtures** (`fixtures/module-fixtures.ws17.json`,
  `fixtures.mjs`): 70 deterministic cases — every variant in `fieldnote`
  (light, comfortable) and `signal` (dark, compact). `validateWs17ModuleFixtures`
  validates each case against the registered WS5 descriptor schema and owning
  slice validator, enforces declared content dependencies, appearance pairing,
  bounded safe ids and unique case ids, and refuses unknown/missing fields.
- **Schema, dependency, versioning, ID, token contrast and duplication validation**
  (`validation.mjs`):
  - all 35 descriptors valid through WS5, versions 1/1/1 with typed-schema v1
    and WS5 `checkVersionCompatibility`;
  - descriptor dependencies/bindings/content fields match WS11 plan metadata,
    WS6 dependency descriptions resolve, and every declared slice dependency
    contract keeps version 1, zero runtime/package dependencies, no build step,
    no Node built-ins in core and disabled asset pipeline;
  - all 35 ids match `<family>.<variant>`, span 18 families and exactly match
    the WS11 foundation + 25 planned ids; deterministic `lo-<12 hex>` instance
    ids are unique, scope-sensitive and never leak the scope key;
  - every preset × light/dark color mode × density resolves and passes all 12
    WCAG 2.2 AA pairs in the frozen contrast contract with exactly 63 tokens;
  - duplicate ids, shared renderer function references, duplicate descriptor
    shapes, duplicate fixture ids and duplicate rendered structural templates
    are detected and refused (the rendered layout skeleton is compared per
    preset independent of fixture text).
- **Per-module isolated rendering** (`render.mjs`): `renderIsolatedModule(case)`
  validates fixture props, derives deterministic root/module instance IDs,
  calls the owning slice renderer with a shared normalized fixture context,
  builds scoped CSS from the shared WS4 base plus the owning slice style
  builder (WS12/WS13/WS15/WS16 supplemental builders or the shared base for M2
  and WS14), verifies declared style markers, wraps a minimal valid document
  scaffold and checks WS3 `validateRenderedHtml` plus WS2 `validateScopedCss`.
  It also verifies no remote assets, no scripts, no secret/scope-key leak,
  focus-visible, reduced-motion and touch-target CSS presence.
- **Reconciliation report** (`buildWs17ReconciliationReport(fixtures)`): returns
  a deterministic eight-section report (`registry`, `schemaFixtures`,
  `dependencies`, `versioning`, `ids`, `tokenContrast`, `duplication`,
  `isolatedRendering`) with catalog, summary and canonical SHA-256 digest.
  `validateWs17ReconciliationReport(report, { expectedDigest })` refuses stale,
  substituted, non-ok or digest-mismatched reports without accepting callbacks
  or mutating anything.
- **CLI and runnable demo** (`cli.mjs`, `demo.mjs`, Node-only adapters):
  `catalog`, `validate` and `render` commands plus a deterministic offline demo
  that prints all 70 isolated render results and report digest. Optional
  `--out` writes a new file/directory only; existing paths are refused.

## Core, adapters and wiring

- Pure ESM core: `contract.mjs`, `repository.mjs`, `registry.mjs`, `styles.mjs`,
  `fixtures.mjs`, `render.mjs`, `catalog.mjs`, `validation.mjs`, `index.mjs`
  (no Node built-ins, DOM globals, network or callbacks). `repository.mjs` is
  the pure live-slice source bridge that imports all slice entry points once
  without copying descriptors, renderers or styles; it uses the repository
  filename because the frozen WS10-independent core import allowlist predates
  the M3 slices and is owned by the wiring stream.
- Node-only adapters: `cli.mjs`, `demo.mjs`.
- Owned globs: `packages/site-spec/src/ws17-registry/**` and
  `packages/site-spec/test/ws17-registry/**`; no shared file edited by WS17.
- `WS17_WIRING_PATCH` proposed only the `src/index.mjs` re-export and
  `package.json` `./ws17` export + `ws17` script; the wiring stream applied it
  ([docs/M3_CATALOG_WIRING.md](../../../../docs/M3_CATALOG_WIRING.md)). CI needs
  no edit because the existing `site-spec` job runs `node --test` from
  `packages/site-spec`.

## Verification

From the repository root:

```sh
node packages/site-spec/src/ws17-registry/cli.mjs catalog
node packages/site-spec/src/ws17-registry/cli.mjs validate
node packages/site-spec/src/ws17-registry/cli.mjs render \
  --module hero.slider --preset signal
node packages/site-spec/src/ws17-registry/demo.mjs
node packages/site-spec/src/ws17-registry/demo.mjs --out <new-dir>
node --test packages/site-spec/test/ws17-registry/*.test.mjs
npm --prefix packages/site-spec test
npm test
npm run qa:distribution
```

Every command runs offline without installing dependencies. A green
reconciliation report is offline evidence only; it is not owner acceptance,
implementation acceptance, deployment or live-service acceptance.
