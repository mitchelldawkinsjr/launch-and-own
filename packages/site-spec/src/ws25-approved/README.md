# WS25 — Approved offline adapter: onboarding/business brief → site-spec

Offline pure-ESM adapter slice for M5 (hub [#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313),
work thread [#399](https://github.com/mitchelldawkinsjr/launch-and-own/issues/399)).
It converts an onboarding/business brief into a validated version-2 site-spec
using the reviewed default WS5 module registry. AI drafting is optional and
reuses the existing `site/draft-site.mjs` provider abstraction
(`aiDraftConfigured`, `draftSiteFromBrief`, `SITE_DRAFT_SCHEMA`); manual
configuration never requires AI.

Owned globs: `packages/site-spec/src/ws25-approved/**` and
`packages/site-spec/test/ws25-approved/**`. This slice edits no shared entry,
package manifest, Worker, Wrangler config, migration, release matrix or
existing manual one-page/ZIP path; `WS25_WIRING_PATCH` in `contract.js` is
proposed for the wiring stream. Source files use `.js` ESM for the same reason
as WS23/WS24 (keeps the frozen WS22 `.mjs` source-file-count evidence exact).

## Behaviour

- **Opt-in only**: the WS23 native site-spec adapter config must be explicitly
  `enabled: true`. Missing/disabled config fails with `adapter_disabled`.
  Imported ZIP (`source: "imported-zip"`, BRIEF `source`, or conversion config)
  remains separate and is refused (`imported_zip_separate`). No route, Worker
  import, binding, export, publication, network call or file write exists here.
- **Manual configuration works without AI**: name, optional description,
  tagline, about, services (array or newline text), contactEmail, legacy
  `theme` (mapped deterministically to `preset`/`colorMode`) or explicit
  `preset`/`colorMode`/`density`, single-page layout and optional registered
  `modules` (`{ id, page? }`). Missing services omit the service module;
  missing tagline/about use the documented WS5 defaults. Custom registries,
  `contact.form`, unknown modules, multi-page layout and callback-like values
  are refused with explicit codes.
- **Optional AI**: pass `useAi: true` and the existing environment shape
  (`env.AI.run` + valid `env.SITE_AI_MODEL`). Provider is called only when at
  least one of tagline/about/services is missing; complete manual copy never
  calls the provider. Only the business name/description and legacy theme
  selector reach the existing prompt; contact email and secrets never do.
  Model output is untrusted structured data, validated with the same safe-text
  and credential rules before it reaches the spec. `name`, `contactEmail`,
  preset/mode/density/layout/modules always come from the caller.
- **Schema validation and explicit errors**: brief validation produces
  structured `{ code, path, message }` errors; the built spec is validated
  with WS5 `validateSiteSpec` (default registry only) and WS6
  `validateForComposition` dependencies before a frozen result is returned.
  `Ws25AdapterError` carries `.code`, `.errors` and `.formattedErrors` and
  never echoes unsafe or secret input/model values. Unknown keys are reported
  at fixed paths (`brief`, `modules[n]`, `options`, `config`), never by name.
- **WS24 content policy**: manual copy, the AI prompt inputs and AI copy use the
  exact WS24 text patterns, so text WS24 review would refuse fails here first.
  The patterns match substrings, so ordinary words such as "risk-free" (`sk-`)
  are refused too; loosening that needs a WS24 change.
- **Backwards compatible**: existing manual legacy one-page renderer
  (`site/render-site.mjs`), optional AI draft (`site/draft-site.mjs`), exporter,
  preview, ZIP import and publication files stay byte-exact (verified against
  `WS23_BOUNDARY_DIGESTS`). Generated specs are accepted by WS24
  `review(host, result.specJson)` under the approved offline static scope
  `ws24/v1:offline-ws6-static-only`.

## API

- `validateBusinessBrief(input)` → `{ ok, normalized, provided, errors, formattedErrors }`
- `adaptManualBriefToSiteSpec(brief, { config, registry?, source? })` → frozen
  result (synchronous, manual only; refuses `useAi: true` with `ai_requires_async`)
- `adaptBriefToSiteSpec(brief, { config, registry?, source?, env?, useAi? })`
  → `Promise<result>`; manual path works with no `env`, optional AI reuses
  `site/draft-site.mjs`
- `describeBriefAdapterPlan(brief, options)` → pure plan of whether AI would be
  used without invoking a provider
- `resolveDefaultModules(preset, services, registry)` and
  `isApprovedRegistry(registry)` helpers

Result: `{ schema, version, notice, ok, adapter, approvedScope, source,
importedZipSeparate, mode: "manual"|"ai-assisted", aiRequested, aiUsed,
preset, colorMode, density, layout, spec, specJson, specDigest, validation,
errors }`.

## CLI (offline, stdout only)

```sh
node packages/site-spec/src/ws25-approved/cli.js \
  --brief packages/site-spec/src/ws25-approved/fixtures/sample-brief.json \
  --enable
```

Without `--enable` the CLI prints `{ ok: false, code: "adapter_disabled" }` and
exits 1. It never invokes AI, writes files, exports or publishes.

## Verification

```sh
node --test packages/site-spec/test/ws25-approved/*.test.mjs
npm --prefix packages/site-spec test
npm test
```

The tests prove manual success, optional mocked-provider success, refused
provider/malformed/unsafe model output, disabled config, ZIP separation,
callback refusal without invocation, explicit brief/module/registry errors,
WS24 review integration, CLI behaviour and byte-exact existing boundaries.
