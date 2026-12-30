# WS2 — Original visual direction, tokens, module IDs, spec versioning, routes/assets, fixtures and authoring standards

**Status: proposed — awaiting owner approval.**
Recorded 2026-12-30 for the M0 design milestone (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work thread
[#317](https://github.com/mitchelldawkinsjr/launch-and-own/issues/317)).
Machine-readable source: [`src/ws2-define/`](../../src/ws2-define/index.mjs) (re-exported by
[`index.mjs`](../../src/ws2-define/index.mjs)).
Fixtures: [`tests/fixtures/ws2-define/`](../../tests/fixtures/ws2-define).
Verification: `node --test tests/ws2-define-check.mjs`.

This stream is **contract definition only**. No implementation is authorized until the milestone
contracts are owner-approved. It adds no renderer, route, Worker import, Wrangler key, binding,
migration, OAuth scope, provider call, release-matrix change or shared-file edit. Availability
remains governed by [`distribution/release-matrix.json`](../../distribution/release-matrix.json).
WS1-READ supplies the baseline and ADR; WS3 owns the typed validation/render/export contract and
package scope; the wiring stream links the checks and consumers.

---

## 1. Scope and exact repo boundaries

Owned paths (only files this stream creates/edits):

- `src/ws2-define/**`
- `tests/ws2-define-check.mjs`
- `tests/fixtures/ws2-define/**`
- `docs/contracts/WS2-DEFINE.md`

Shared files explicitly **not edited** (untouched): `README.md`, `AGENTS.md`, `package.json`,
`docs/README.md`, `.github/workflows/test.yml`, `onboarding/wrangler.jsonc`, `onboarding/worker.mjs`,
`distribution/release-matrix.json`, `site/render-site.mjs`, `site/render-site-bundle.mjs`, and the
WS1-READ / #237 contract files (`src/ws1-read/**`, `docs/contracts/WS1-READ.md`,
`src/ws1-baseline/**`, `docs/contracts/WS1-BASELINE.md`, `docs/contracts/WS2-PROVISIONING.md`,
`docs/contracts/WS3-SECURITY.md`).

Naming note: this milestone uses WS1/WS2/WS3 for the site-design workstreams; #237 already owns
`WS1-BASELINE.md`, `WS2-PROVISIONING.md` and `WS3-SECURITY.md`. This contract lives in the distinct
`WS2-DEFINE.md` / `src/ws2-define/` paths and does not overwrite or fork #237 contracts.

No-overlap boundaries: `#165` (customer-owned assistant) keeps the shared edit/preview/PR modules;
`#237` keeps provisioning/lifecycle/release availability; `#83` owns shared routes/orchestration;
`#43` owns the MCP/API bridge schema; Domain/OAuth `#2` owns provider permissions, secrets and
production deploy. WS2 adds no route, asset binding or provider call; future generated-design
publication stays on the existing single publishing path.

---

## 2. Original visual direction

Two original presets, each with **light** and **dark** color modes. Neither preset reuses the legacy
`ocean`/`forest`/`sunset`/`graphite` palette or remote fonts. Both are system-font, text-plus-inline-
CSS directions.

| Preset | Direction | Keywords | Signature moves | Avoids |
| --- | --- | --- | --- | --- |
| `fieldnote` | Warm editorial journal: paper surfaces, bookish serif display, generous line height, soft corners, calm spacing | editorial, tactile, warm, patient, human | Serif display + humanist system sans body; warm paper/clay palette; soft `14px` card radius; centered header + editorial hero + stacked services | neon gradients, glassmorphism/3D, all-caps compressed display, remote fonts/stock collages |
| `signal` | Precision studio: cool mineral surfaces, crisp geometric sans, tight tracking, small radii, compact rhythm | precise, structural, cool, direct, engineered | Geometric system sans display with compact `1.04` line height; mono labels; cool cobalt accent; tight `6px` card radius; bar header + split hero + grid services | serif display, scrapbook textures, pastel gradients, oversized pill shapes, motion >300ms or looping |

Color modes are `light` and `dark` (`COLOR_MODES`). Every preset defines both palettes explicitly;
`fieldnote` defaults to `light` + `comfortable` density and `signal` defaults to `dark` + `compact`
density. The resolved token snapshot for every preset × mode × density combination is
[`resolved-tokens.json`](../../tests/fixtures/ws2-define/resolved-tokens.json).

---

## 3. Semantic token contract

`TOKEN_DEFINITIONS` is the closed set of 63 semantic tokens across seven required groups:
**surfaces**, **contrast**, **spacing**, **type**, **motion**, **radius**, **density**. Each token
has one CSS custom property (`--lo-*`), derived by `cssVarFor()` (dots to hyphens, camelCase to
kebab-case). Modules consume tokens via `var(--lo-*)` only; raw palette values exist only in token
declarations.

- **Surfaces**: `surface.page`, `surface.canvas`, `surface.card`, `surface.inverse`,
  `border.subtle`, `border.strong`.
- **Contrast**: `text.primary`, `text.secondary`, `text.accent`, `text.inverse`,
  `action.background`, `action.foreground`, `focus.ring`, plus the 12-pair WCAG 2.2 AA contract
  (`CONTRAST_CONTRACT`): text/action pairs ≥ 4.5:1, border/focus pairs ≥ 3:1. Every preset × mode ×
  density is checked by `evaluateContrast()`; ratios are computed from resolved `#rrggbb` values,
  never assumed from a palette name.
- **Spacing**: `space.2xs` (4px) through `space.4xl` (96px), `spacing.containerMax`,
  `spacing.proseMeasure`.
- **Type**: system-only `type.displayFamily`, `type.bodyFamily`, `type.monoFamily`,
  `type.labelFamily`; size scale (`type.displaySize`…`type.eyebrowSize`); weights; line heights;
  tracking.
- **Motion**: `motion.durationFast/Base/Slow`, `motion.easeStandard/Emphasized`,
  `motion.reducedDuration` (`0ms`), `motion.reducedEase` (`linear`). `MOTION_SAFETY` requires
  `prefers-reduced-motion` handling, forbids autoplay/infinite animation and caps durations at
  420ms.
- **Radius**: `radius.none/xs/sm/md/lg/pill` (preset-specific scale; `fieldnote` softer than
  `signal`).
- **Density**: `density.controlHeight`, `density.touchTarget` (≥ 44px in both modes),
  `density.sectionPad`, `density.cardPad`, `density.stackGap`, `density.gridGap`, `density.gutter`.
  `comfortable` and `compact` are explicit token sets; compact never reduces the touch target below
  44px.

`resolveTokens({ preset, colorMode, density })` returns the complete token map and CSS variable map
and rejects unknown preset/mode/density or missing/extra tokens.

---

## 4. Module family/variant IDs

Stable IDs use `<family>.<variant>` (pattern `^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$`). Typed props,
validation and rendering belong to WS3; WS2 freezes the family/variant IDs and their content
bindings. There are 7 families and 14 variants:

| Family | Kind | Required | Default page | Variants | Content bindings |
| --- | --- | --- | --- | --- | --- |
| `header` | shell | yes (exactly 1) | `all` | `header.bar`, `header.centered` | `name` |
| `hero` | content | no (max 1/page) | `index` | `hero.editorial`, `hero.split` | `name`, `tagline`, `about` |
| `services` | content | no (max 1/page) | `index` | `services.stack`, `services.grid` | `services` |
| `about` | content | no (max 1/page) | `index` | `about.prose`, `about.split` | `name`, `about` |
| `contact` | content | no (max 1/page) | `index` | `contact.direct`, `contact.form` | `contactEmail`, `contactForm` |
| `cta` | content | no (max 1/page) | `index` | `cta.inline`, `cta.band` | `tagline`, `contactEmail` |
| `footer` | shell | yes (exactly 1) | `all` | `footer.minimal`, `footer.columns` | `name` |

Preset support (`PRESETS[id].supportedModuleIds`): `fieldnote` supports `header.centered`,
`hero.editorial`, `services.stack`, `about.prose`, `contact.direct`, `contact.form`, `cta.inline`,
`footer.minimal`; `signal` supports `header.bar`, `hero.split`, `services.grid`, `about.split`,
`contact.direct`, `contact.form`, `cta.band`, `footer.columns`. Both presets expose both contact
variants; `contact.form` renders only with a validated attached `contactForm` (workerUrl +
sitekey), matching the legacy form boundary. `defaultModules` gives a complete valid composition
per preset.

Module rules (`MODULE_RULES`): header first, footer last, exactly one of each; max 12 entries per
spec, max 8 per page, max 6 content modules per page; max one family per page; hero first content,
CTA after hero and before contact, contact last content; only preset-supported IDs; shell modules
use page `all`; single-page allows only `index`; multi-page requires content on each of `index`,
`about`, `services`, `contact`. A `services` module requires at least one service.

---

## 5. Site-spec versioning

`SITE_SPEC_SCHEMA = "launch-and-own/site-spec"`. Versions are dispatched explicitly by
`classifySiteSpecVersion()`:

- **v1 (legacy, frozen)** — missing `version` field or explicit `version: 1`. Dispatches to the
  unchanged `site/render-site.mjs` / `site/render-site-bundle.mjs`; legacy fields are `name`,
  `tagline`, `about`, `services`, `theme`, `contactEmail`; unknown keys are dropped as before;
  stored legacy specs are **never silently upgraded**.
- **v2 (proposed design spec)** — explicit `version: 2`; unknown keys are rejected. Fields:
  `version`, `name` (1–80), `tagline` (≤140, legacy default), `about` (≤650, legacy default),
  `services` (array 0–6 × ≤85; newline strings are v1-only), `contactEmail` (≤254, valid or blank),
  `preset` (`fieldnote` | `signal`), `colorMode` (`light` | `dark`, default preset default),
  `density` (`comfortable` | `compact`, default preset default), `layout` (`single-page` |
  `multi-page`, default `single-page`), `modules` (1–12 entries `{ id, page? }`).
- Any other version value (including strings, `0`, `3`, `null`) throws
  `SiteSpecVersionError` with code `unsupported_site_spec_version`.

`validateSiteSpecV2()` enforces the shape, limits, preset support, layout/page rules, shell
placement, module ordering and content requirements used by the fixtures. WS3 extends this with
typed props, dependency/manifest rules, rendering and export contracts. The existing managed-site
sidecar schema/version is separate and unchanged.

Canonical digest: `canonicalSpecJson()` sorts object keys recursively and preserves array order;
`specDigest()` is SHA-256 over that UTF-8 JSON (pure implementation in
[`sha256.mjs`](../../src/ws2-define/sha256.mjs), checked against `node:crypto`).

---

## 6. Route and asset rules

`ROUTE_RULES` is the single allowlist (mirrors the existing four `BUNDLE_PATHS`):

| Route | URL path | URL alias | Canonical output file |
| --- | --- | --- | --- |
| `index` | `/` | `/index.html` | `public/index.html` |
| `about` | `/about/` | `/about/index.html` | `public/about/index.html` |
| `services` | `/services/` | `/services/index.html` | `public/services/index.html` |
| `contact` | `/contact/` | `/contact/index.html` | `public/contact/index.html` |

- `single-page` emits only `public/index.html`; `multi-page` emits the four fixed files.
- Hosted onboarding remains single-page only (`hostedOnboardingSupported.multi-page = false`);
  multi-page stays operator/export-only until the wiring stream and release owner approve it.
- `classifyOutputPath()` rejects traversal, absolute paths, uppercase paths, backslashes, dotfiles,
  hosting config names (`_worker.js`, `_headers`, `_redirects`, `_routes.json`, `functions`,
  `wrangler.*`), reserved asset paths and any non-allowlisted file. No dynamic/wildcard/query/hash
  routes, redirects, Functions or Workers are generated by design modules.

**Assets**: `ASSET_RULES.enabled = false` in M0/M1 (`disabled-pending-asset-contract`). Generated
v2 designs are text + inline scoped CSS only, with system font stacks: no uploaded or remote assets,
no remote fonts, no CSS `@import`/`url()`, no `data:`/`javascript:` URIs. A future asset contract
must be content-addressed under `/assets/<64-hex>.<ext>` (allowlisted `png`, `jpg`, `webp`, `avif`,
`woff2`; `svg` excluded), max 512 KiB and 12 per site, digest-matched, with rights/status/alt-text/
provenance owned by WS3 and preview/provision/verify changes owned by the wiring stream.
`CSP_CONTRACT` reuses the existing renderer CSP: `default-src 'none'; style-src 'unsafe-inline'`;
script/connect only Cloudflare Web Analytics; validated contact form adds Turnstile
(`https://challenges.cloudflare.com`) and `form-action` to the validated `*.workers.dev` Worker URL.
No new external origins are introduced.

---

## 7. Scoped CSS and instance IDs

Every rendered design/module gets a deterministic instance ID:

```text
seed        = "launch-and-own/scope/v1\n" + scopeKey + "\n" + slot + "\n" + moduleId
instanceId  = "lo-" + first 12 lowercase hex chars of SHA-256(seed)
selector    = [data-lo-scope="<instanceId>"]
```

- `scopeKey` is an opaque runtime identifier (`site:<id>`, `job:<id>`): lowercase `a-z0-9:_-`, 3–80
  chars, no `@`, whitespace, email, secret-like value or provider token. It is never emitted in
  HTML/CSS; only its SHA-256 prefix becomes an instance ID. The `scopeKey` itself is not stored in
  provenance.
- Slots are `root`, `header`, `footer`, or `<page>:<two-digit index>` (for example `index:01`).
- `validateScopedCss(css, { instanceId, allowedVars })` enforces: every selector (including comma
  lists and rules inside `@media`) starts with `[data-lo-scope="<instanceId>"]`; no global `html`/
  `body`/`:root`/`*`; selectors match only the scope root or its descendants (no `+`/`~` from the
  root, no nested rules); token custom properties only `--lo-*`, only on the exact scope selector and
  only with the exact value in the resolved token map passed as `allowedVars` (without that map,
  token declarations are refused); module declarations consume `var(--lo-*)` only; no raw hex colors
  outside token declarations; no `@import`, `@font-face`, `url()`, `expression()`, `javascript:`,
  `behavior:`, `!important`, external origins or at-rules other than `@media`; no `</style` anywhere,
  including strings and comments; no backslash escapes or strings containing braces or newlines.
  Motion honors
  `prefers-reduced-motion` with `motion.reducedDuration`/`motion.reducedEase`.

Fixtures: [`scope-ids.json`](../../tests/fixtures/ws2-define/scope-ids.json) records expected IDs
for both presets and
[`scoped-css.fieldnote.css`](../../tests/fixtures/ws2-define/scoped-css.fieldnote.css) is a valid
scoped sample checked against the derived root ID.

---

## 8. Privacy and provenance

`PRIVACY_CONTRACT` (data minimisation):

- The v2 spec contains only public business copy and an optional public business `contactEmail`.
  No customer submissions, passwords, provider tokens, owner/account ids, billing data, IP
  addresses or analytics identifiers are accepted.
- Generated design code sets no cookies, `localStorage`, `sessionStorage`, IndexedDB or
  fingerprinting; no remote fonts, images, stylesheets, scripts or tracking pixels.
- External requests stay at the existing launch analytics beacon (`static.cloudflareinsights.com`
  / `cloudflareinsights.com`) and, only when a validated form is attached, Turnstile
  (`challenges.cloudflare.com`) plus the validated `*.workers.dev` Worker URL.
- Fixtures use fictional businesses and `.example` contact addresses; no real PII or secrets.
  Future captured evidence must be owner-disposable and redacted.

`PROVENANCE_CONTRACT` (`launch-and-own/design-provenance`, version 1) is built by
`buildProvenance(spec)`: `schema`, `version`, `specVersion`, `preset`, `colorMode`, `density`,
`layout`, normalized `modules` (`{ id, page }`), `renderer` (`launch-and-own/design-renderer`),
`rendererVersion`, `assetStatus: "none"`, `source: "generated"`, and `specDigest` (SHA-256 over
canonical spec JSON). It **excludes** `name`, `tagline`, `about`, `services`, `contactEmail` values,
`scopeKey`, owner/account ids, provider tokens and form submissions. It identifies the design
contract and exact spec digest without repeating customer copy or secrets; it is not itself an
approval. Expected descriptors are in
[`provenance.json`](../../tests/fixtures/ws2-define/provenance.json).

---

## 9. Authoring standards

`AUTHORING_STANDARDS` covers six sections, each with machine-checked rule IDs:

- **Content**: plain text only (no HTML/Markdown/script/CSS/classes/URLs); bounded copy matching
  legacy limits; real business copy, no lorem ipsum/placeholder; public business contact only.
- **Structure**: explicit `version: 2`, required header/footer shell, single hero (one h1),
  ordered content (hero → CTA → contact), supported preset variants, complete multi-page content.
- **Visual**: tokens only, WCAG 2.2 AA contrast, restrained motion with reduced-motion support,
  density touch targets ≥ 44px, scoped CSS/instance IDs.
- **Accessibility**: semantic landmarks, visible focus ring using `focus.ring`, one h1 and
  sequential headings, descriptive link/button text.
- **Routes and assets**: route allowlist, no assets in M0/M1, system fonts only, CSP unchanged.
- **Privacy and provenance**: no secrets/PII in specs/fixtures/scope keys, provenance excludes
  customer copy, every rendered artifact exposes its provenance descriptor/digest.

`REVIEW_CHECKLIST` lists the 11 milestone checks (presets, tokens, module IDs, versioning,
routes/assets, fixtures, standards, privacy/provenance, scoped CSS/IDs, no shared edits, owner
approval gate). Authoring fixtures:
[`site-spec-v2.fieldnote.json`](../../tests/fixtures/ws2-define/site-spec-v2.fieldnote.json)
(single-page, light, comfortable),
[`site-spec-v2.signal.json`](../../tests/fixtures/ws2-define/site-spec-v2.signal.json)
(multi-page, dark, compact) and
[`site-spec-legacy.json`](../../tests/fixtures/ws2-define/site-spec-legacy.json) (unversioned v1
dispatch). Fixture list:
`site-spec-v2.fieldnote.json`, `site-spec-v2.signal.json`, `site-spec-legacy.json`,
`resolved-tokens.json`, `scope-ids.json`, `provenance.json`, `scoped-css.fieldnote.css`.

---

## 10. Verification

```sh
node --test tests/ws2-define-check.mjs
node --input-type=module -e "import('./src/ws2-define/index.mjs').then(m => console.log(m.PRESET_IDS, m.TOKEN_NAMES.length, m.MODULE_IDS.length))"
```

The check verifies against the real repository:

- metadata/scope/fixtures exist and no shared/Worker/route/release-matrix wiring mentions
  `ws2-define`; `src/ws2-define` imports only sibling contract files, no `node:*`, dynamic import or
  `fetch`;
- two distinct original presets, both color modes, palettes disjoint from legacy themes, system
  fonts only;
- all seven token groups, closed token definitions, deterministic resolution for all 8
  preset × mode × density combinations matching `resolved-tokens.json`, density/motion/radius
  invariants;
- WCAG AA contrast ratios computed independently for every preset × mode × density;
- 7 module families / 14 unique IDs, preset support/defaults, module rules and validation
  positives/negatives;
- v1/v2 version dispatch, legacy renderer regression on the legacy fixture, v2 validation error
  codes and unknown-version rejection;
- route allowlist matches `BUNDLE_PATHS`, output-path classification, disabled asset rules and
  existing CSP shape;
- pure SHA-256 vectors against `node:crypto`, deterministic opaque instance IDs matching
  `scope-ids.json`, scope-key rejection of emails/secrets, scoped CSS fixture pass and negative CSS
  cases;
- fixture validity/fictional-data/secret scan, provenance snapshot/digest/exclusions, authoring
  standards and review checklist coverage, and this document's required content.

The repository's existing `tests/*-check.mjs` glob picks up this check; the wiring stream owns
package/CI linkage and any future integration.

---

## 11. Handoff to WS3 and owner approval

- **Owner gate**: this contract is proposed and awaiting owner approval at the milestone exit. No
  implementation, route, config, migration or availability change is authorized by this document.
- **WS3** owns typed props, manifest/version/dependencies, deterministic render/export, shell
  slots, asset rights/status, escaped content/validated URLs, CI gate commands and package scopes;
  it should build on these preset/token/module/route/scope contracts and reconcile legacy
  duplicated themes/route sets during wiring.
- **Wiring stream** owns `package.json`, `docs/README.md`, `AGENTS.md`, CI workflow and consumer
  integration; no shared file was edited here.
- Independent live acceptance remains separate; CI/mocked checks are not live-service acceptance.
