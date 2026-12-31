# WS11 — Confirm the M2 baseline, conventions, paths, appearance and 35-variant catalog plan

Offline, zero-dependency pure-ESM confirmation slice for milestone M3 (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313)). It
confirms the observed M2 versions, registry/schema/asset/test conventions and
the first 10 foundation variants from live M2 module exports and repository
fixtures; assigns nonoverlapping paths and complete design specs for the 25 new
variants across WS12-WS16 (plus WS17 reconciliation); records the final original
appearance direction and the 35-variant / 18-family catalog completion matrix;
and produces a deterministic scoped plan that requires WS10 acceptance before owner approval
until a separate owner approval record matches the exact `planDigest`.

It adds no route, Worker import, Wrangler key, binding, migration, dependency,
provider call, release-matrix surface or second publishing path. It edits no
shared file. `WS11_WIRING_PATCH` proposed the pure `./ws11` re-export and CLI
script, applied by the wiring stream in
[docs/M3_CATALOG_WIRING.md](../../../../docs/M3_CATALOG_WIRING.md); the existing
site-spec CI job discovers `test/ws11-confirm/*.test.mjs` through `node --test`.

## What it confirms and records

- **Accepted M2 versions** (`WS11_M2_ACCEPTED_VERSIONS`, `baseline.mjs`): live
  exports of WS2/WS3 frozen contracts, WS4 design system, WS5 typed
  schema/registry/validator (v1 versions, 7 field types, 14-module frozen
  default registry), WS6 composition/CLI/local assets v1, WS7 five variants +
  five renderers, WS8 five variants + extended 19-module registry + five
  renderers, WS9 ten shared components / 375-768-1440 viewports / proof policy,
  and WS10 independent review areas, check commands and owner decisions.
- **First 10 foundation variants** (`WS11_FOUNDATION_VARIANT_IDS`): every WS7
  and WS8 descriptor identity, family, kind, shell slot/order, v1 schema,
  preset support, bindings, asset dependency and renderer is checked against
  the accepted expectation list; the M2 milestone stays the owner of these 10
  variants.
- **Registry conventions**: only `defineModuleDescriptor` and explicit slice
  registries/extensions; ids stay `<family>.<variant>`; the frozen 14-module
  default registry is never mutated and contains none of the 25 planned M3
  variants; WS17 reconciles all 35 in a reviewed registry/catalog.
- **Schema conventions**: WS5 closed typed field set (`text`, `textArray`,
  `email`, `contactForm`, `boolean`, `enum`, `objectList`) stays v1; safe text
  rejects markup/secrets with redaction; bounded `objectList` repeatable items
  and closed props are validated; structured errors keep code/path fields;
  spec v1 legacy and v2 typed dispatch stay unchanged.
- **Asset conventions**: the uploaded/remote asset pipeline stays disabled
  (`ASSET_RULES.enabled = false`, `admitAssets()` refuses `assets_disabled`);
  no `img`/`picture`/`script`/`link`/`video` tags are allowlisted; WS4
  `renderMedia` emits labelled CSS-only local frames; WS6 local asset records
  keep `remote: false`, `src: null`, `file: null`.
- **Test conventions**: pure ESM core with Node-only CLI/demo/repository
  adapters, zero-install `node --test` discovery under `test/<area>/`,
  both-preset deterministic fixtures, WS3/WS2 safety validation, keyboard/
  focus/reduced-motion/touch-target checks, optional live browser evidence
  separate from committed evidence.
- **Repository evidence** (`repository.mjs`): verifies the actual WS5-WS10
  source/test layout, WS7/WS8 fixtures covering all 10 variants, WS9 examples,
  both proof fixtures, 15 committed browser screenshots with 15/15 passed
  evidence, private zero-dependency package conventions, existing CI commands
  and M2 pure-core boundaries.

## Nonoverlapping path assignments

| Stream | Variants | Source glob | Test glob |
| --- | --- | --- | --- |
| WS11 | confirmation only | `packages/site-spec/src/ws11-confirm/**` | `packages/site-spec/test/ws11-confirm/**` |
| WS12 | `navigation.centered`, `navigation.overlay`, `footer.multi-column`, `hero.centered`, `hero.slider` | `packages/site-spec/src/ws12-shell-hero/**` | `packages/site-spec/test/ws12-shell-hero/**` |
| WS13 | `about.editorial`, `services.image-grid`, `services.list`, `features.card-grid`, `features.alternating` | `packages/site-spec/src/ws13-service-story/**` | `packages/site-spec/test/ws13-service-story/**` |
| WS14 | `trust.logo-strip`, `trust.credentials`, `statistics.metrics-grid`, `gallery.project-showcase`, `projects.project-grid`, `projects.progress-cards` | `packages/site-spec/src/ws14-trust-projects/**` | `packages/site-spec/test/ws14-trust-projects/**` |
| WS15 | `testimonials.carousel`, `cta.split`, `pricing.plan-grid`, `contact.split-form` | `packages/site-spec/src/ws15-conversion/**` | `packages/site-spec/test/ws15-conversion/**` |
| WS16 | `team.people-grid`, `team.featured-person`, `blog.article-grid`, `blog.article-list`, `page-introduction.breadcrumb-banner` | `packages/site-spec/src/ws16-people-editorial/**` | `packages/site-spec/test/ws16-people-editorial/**` |
| WS17 | reconciliation of all 35 variants | `packages/site-spec/src/ws17-reconcile/**` | `packages/site-spec/test/ws17-reconcile/**` |

Every planned variant carries its design spec in `variants.mjs`: typed field
schema summary, props mode/bindings, layout, behavior, accessibility, original
fieldnote and signal appearance direction, media/alt/rights requirements,
milestone requirements, prohibited patterns and test obligations. The validator
refuses overlapping paths, duplicate or unassigned variants, missing family
directions and incomplete design specs.

## Final original appearance direction

`WS11_APPEARANCE_DIRECTION` records the final M3 direction on top of the frozen
63-token WS2/WS4 design system, with **no new tokens** and no copied templates:

- **fieldnote** — warm editorial journal: paper/clay surfaces, bookish serif
  display, generous line height, soft 14px radii, printable calm compositions.
- **signal** — precision studio: cool mineral surfaces, geometric system sans,
  mono labels, tight tracking, 6px radii, compact structured grids.
- Shared principles cover flat typographic surfaces, real design differences
  between sibling variants, CSS-only local media while assets are disabled,
  licensed-media alt/rights metadata when enabled, native accessible
  interactions, manual-only or reduced-motion-safe movement, honest supplied
  proof/pricing/progress, and no horizontal overflow at 375/768/1440.

## Catalog completion matrix

`buildCatalogCompletionMatrix()` produces the 35-row matrix: 10 observed M2
foundation rows plus 25 planned M3 rows, 18 families (10 foundation + 8 new:
`features`, `trust`, `statistics`, `projects`, `pricing`, `team`, `blog`,
`page-introduction`), stream counts M2=10, WS12=5, WS13=5, WS14=6, WS15=4,
WS16=5, and stream/family rollups with per-family directions and validation.

## Scoped plan and owner approval

The matrix counts the ten observed foundation variants in the existing
`acceptedCount` field. Only WS10 can verify M2 owner acceptance.

Pass `--m2 <file>` to both `plan` and `verify-approval` (or pass the
`m2` option to both library functions). The JSON object contains the WS10
`proof`, owner acceptance `record`, and independently reviewed
`expectedCommit` and `expectedProofDigest`. The plan binds the verified
commit and proof digest. Approval rechecks the original evidence and requires
a separate M3 decision. Without verified evidence the draft is blocked.
Structural plan verification alone grants no approval.

`buildScopedPlan()` binds the confirmed baseline report digest, conventions
report, appearance direction, catalog matrix, stream path assignments and all
25 design specs into one deterministic object whose canonical SHA-256 is
`planDigest`. The plan always reports:

- `status: "blocked-pending-m2-acceptance"`
- `canSelfApprove: false`
- `ownerApproval.ownerGate`, `requiredRecordFields` and `decisions`

`validateScopedPlan(plan, { expectedPlanDigest, expectedBaselineDigest })`
refuses unknown/missing fields, inconsistent status, self-approval, stale or
substituted baseline/conventions/plan digests, invalid catalog/stream
assignments, secrets and callback/accessor members without invoking them.

A separate owner approval record must have exact fields:

```json
{
  "schema": "launch-and-own/ws11-owner-approval",
  "version": 1,
  "notice": "WS11 owner approval approves this exact scoped M3 plan digest only; it is not implementation acceptance, deployment or live-service acceptance.",
  "scope": "M3-website-component-catalog",
  "reviewer": "<owner name>",
  "role": "<owner role>",
  "decision": "approved",
  "recordedAt": "YYYY-MM-DD",
  "planDigest": "<64-hex plan digest>",
  "notes": "<approval notes>"
}
```

`verifyOwnerApproval(record, { plan, expectedPlanDigest, expectedBaselineDigest })`
accepts only `decision: "approved"` with the exact scope, matching plan digest
and valid safe text/date; it refuses missing plan, non-approval decisions,
stale/substituted plan digests, unknown fields, secrets and callback/accessor
members without invoking callbacks. It writes nothing and never creates an
approval record.

## Core, adapters and wiring

- Pure ESM core: `contract.mjs`, `variants.mjs`, `baseline.mjs`,
  `conventions.mjs`, `plan.mjs`, `catalog.mjs`, `index.mjs` (no Node built-ins,
  DOM, network or callbacks).
- Node-only adapters: `repository.mjs`, `cli.mjs`, `demo.mjs`.
- Owned globs: `packages/site-spec/src/ws11-confirm/**` and
  `packages/site-spec/test/ws11-confirm/**`; no shared file edited by WS11.
- `WS11_WIRING_PATCH` proposed only the `src/index.mjs` re-export and
  `package.json` `./ws11` export + `ws11` script; the wiring stream applied it
  ([docs/M3_CATALOG_WIRING.md](../../../../docs/M3_CATALOG_WIRING.md)). CI needs
  no edit because the existing `site-spec` job runs `node --test` from
  `packages/site-spec`.

## CLI, demo and verification

From the repository root:

```sh
# Live M2 baseline and conventions confirmation
node packages/site-spec/src/ws11-confirm/cli.mjs baseline
node packages/site-spec/src/ws11-confirm/cli.mjs conventions

# Deterministic catalog and scoped plan (writes only to a new --out file)
node packages/site-spec/src/ws11-confirm/cli.mjs catalog
node packages/site-spec/src/ws11-confirm/cli.mjs plan --out <new-file>

# Verify a plan or a separate owner approval record
node packages/site-spec/src/ws11-confirm/cli.mjs verify-plan --plan <file> --digest <64-hex>
node packages/site-spec/src/ws11-confirm/cli.mjs verify-approval \
  --plan <file> --approval <file> --digest <64-hex> --m2 <file>

# Runnable offline demo and optional output directory
node packages/site-spec/src/ws11-confirm/demo.mjs
node packages/site-spec/src/ws11-confirm/demo.mjs --out <new-dir>

# Tests and repository CI commands
node --test packages/site-spec/test/ws11-confirm/*.test.mjs
npm --prefix packages/site-spec test
npm test
npm run qa:distribution
```

The demo and CLI run offline without installing dependencies. A green baseline
or plan verification is offline evidence only; it is not owner approval,
implementation acceptance, deployment or live-service acceptance.
