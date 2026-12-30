# WS3 — Validation/render/export contracts, safety and project boundaries

**Status: proposed — awaiting owner approval.**
Recorded 2026-12-30 for the M0 design milestone (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work thread
[#318](https://github.com/mitchelldawkinsjr/launch-and-own/issues/318)).
Machine-readable source: [`src/ws3-define/`](../../src/ws3-define/index.mjs) (re-exported by
[`index.mjs`](../../src/ws3-define/index.mjs)).
Fixtures: [`tests/fixtures/ws3-define/`](../../tests/fixtures/ws3-define).
Verification: `node --test tests/ws3-define-check.mjs`.

This stream is **contract definition only**. No renderer, exporter, route, Worker import, Wrangler
key, binding, migration, OAuth scope, provider call, release-matrix change or shared-file edit is
implemented until the milestone contracts are owner-approved. Availability remains governed by
[`distribution/release-matrix.json`](../../distribution/release-matrix.json). WS1-READ supplies the
baseline and ADR; WS2-DEFINE supplies presets, tokens, module IDs, versioning, routes/assets and
scoped CSS; WS3 defines typed props, the manifest/dependency contract, deterministic IDs and static
routing, shell slots, asset rights/status, escaping/URL validation, no arbitrary HTML/JS/classes/
secrets, render/export contracts, CI gate commands, module fixture format, package scopes and the
owner review plan digest. The wiring stream links checks and consumers.

---

## 1. Scope and exact repo boundaries

Owned paths (only files this stream creates/edits):

- `src/ws3-define/**`
- `tests/ws3-define-check.mjs`
- `tests/fixtures/ws3-define/**`
- `docs/contracts/WS3-DEFINE.md`

Shared files explicitly **not edited** (untouched): `README.md`, `AGENTS.md`, `package.json`,
`docs/README.md`, `.github/workflows/test.yml`, `onboarding/wrangler.jsonc`, `onboarding/worker.mjs`,
`distribution/release-matrix.json`, `site/render-site.mjs`, `site/render-site-bundle.mjs`, and the
WS1/WS2/#237 contract files (`src/ws1-baseline/**`, `src/ws1-read/**`, `src/ws2-define/**`,
`docs/contracts/WS1-BASELINE.md`, `WS1-READ.md`, `WS2-DEFINE.md`, `WS2-PROVISIONING.md`,
`WS3-SECURITY.md`, and the existing `tests/ws1-*`/`tests/ws2-*` checks).

Naming note: this milestone uses WS1/WS2/WS3 for the site-design workstreams; #237 already owns
`WS1-BASELINE.md`, `WS2-PROVISIONING.md` and `WS3-SECURITY.md`. This contract lives in the distinct
`WS3-DEFINE.md` / `src/ws3-define/` paths and does not overwrite or fork #237 contracts.

Project boundaries (`PROJECT_BOUNDARIES`):

| Owner | Owns | WS3 boundary |
| --- | --- | --- |
| #165 Customer-owned assistant | Assistant runtime, Access/GitHub App automation, editor, visual parity | Consumes approved contract through shared imported-site edit/preview/PR path; no assistant edits or second publishing stack |
| #237 Universal service provisioning engine | WS1-BASELINE/WS2-PROVISIONING/WS3-SECURITY and M1–M4 lifecycle | No provisioning, lifecycle, release-matrix or availability change |
| #83 Architecture and orchestration | Shared routes, toolkit, Worker, orchestration review | No route, Wrangler key, binding, migration or shared Worker edit |
| #43 Shared authenticated MCP/API | Agent tool contract, owner linking, draft handoff, tenant fences | No tool schema, `site_spec` alias/limit or handoff change |
| Domain/OAuth #2 | Provider permissions, secrets, production deploy, DNS | No scope, secret, credential, route or deploy change |
| Wiring stream | `package.json`, `docs/README.md`, `AGENTS.md`, CI workflow, consumers | WS3 proposes gates/fixture format/package scopes; wiring links them |

`src/ws3-define` imports only sibling files and the frozen
[`src/ws2-define/index.mjs`](../../src/ws2-define/index.mjs) contract; it has no `node:*`, dynamic
import, DOM globals, `fetch`, provider access or route/Worker wiring.

---

## 2. Typed props contract

`MODULE_PROP_SCHEMAS` defines one closed schema for each of the 14 WS2 module variants
(`PROP_CONTRACT_VERSION = 1`). Every schema has `moduleId`, `version`, `fields`, `fieldNames` and
the closed-schema policy: unknown props are rejected and only bindings declared by WS2 may be used.
`PROP_TYPES` are `text`, `textArray`, `email` and `contactForm`:

| Module variants | Allowed props | Type and limits | Source |
| --- | --- | --- | --- |
| `header.bar`, `header.centered` | `name` | text, required, 1–80 | `spec.name` |
| `hero.editorial`, `hero.split` | `name`, `tagline`, `about` | name required 1–80; tagline ≤140 default legacy; about ≤650 default legacy | `spec.name/tagline/about` |
| `services.stack`, `services.grid` | `services` | text array, required, 1–6 items, each 1–85, plain text | `spec.services` |
| `about.prose`, `about.split` | `name`, `about` | name required 1–80; about ≤650 default legacy | `spec.name/about` |
| `contact.direct` | `contactEmail` | email, optional/blank allowed, ≤254 | `spec.contactEmail` |
| `contact.form` | `contactEmail`, `contactForm` | email optional/blank; `contactForm` required, exact `workerUrl` + `sitekey` | `spec.contactEmail` + validated attachment |
| `cta.inline`, `cta.band` | `tagline`, `contactEmail` | tagline ≤140 default legacy; email optional/blank ≤254 | `spec.tagline/contactEmail` |
| `footer.minimal`, `footer.columns` | `name` | text, required, 1–80 | `spec.name` |

`validateModuleProps(moduleId, props)` returns `{ ok, moduleId, schemaVersion, values, errors }` with
stable error objects `{ code, path, message }`. It rejects unknown module IDs (`unknown_module_id`),
non-object props (`props_invalid`), unknown props (`unknown_prop`, for example `class`, `html`,
`style`, `url`, `onclick`), wrong types, required/blank/length violations
(`<field>_required`, `<field>_too_long`, `services_invalid_type`, `services_too_many`,
`service_empty`, `service_too_long`, `contact_email_invalid`, `contact_email_too_long`), unsafe text
(`forbidden_markup`, `forbidden_scheme`, `forbidden_event_handler`, `forbidden_template_syntax`,
`forbidden_css_injection`, `forbidden_url_in_copy`, `forbidden_class_syntax`, `control_character`),
secret-like values (`secret_detected`) and invalid attachments (`invalid_worker_url`,
`invalid_sitekey`, `unknown_contact_form_field`, `worker_url_required`, `sitekey_required`).

`resolveModuleProps(moduleId, spec, { contactForm })` maps only approved spec fields (plus the
validated attachment for `contact.form`) and applies WS2 legacy defaults. `validateSpecTypedProps(spec,
{ contactForm })` runs WS2 `validateSiteSpecV2`, checks every spec text/email field with safe-text/
email validation, validates each module's resolved props and returns validated per-module props.
Plain text is normalized (trim + collapse whitespace); angle brackets, control characters, template
syntax, CSS injection, URLs in copy, event-handler syntax and secrets are refused before rendering.

---

## 3. Manifest, version and dependency contract

`DESIGN_MANIFEST_SCHEMA = "launch-and-own/design-manifest"`, `DESIGN_MANIFEST_VERSION = 1`,
`MODULE_MANIFEST_VERSION = 1`, `DESIGN_RENDERER_ID = "launch-and-own/design-renderer"`,
`DESIGN_RENDERER_VERSION = 1` (matching WS2 `RENDERER_VERSION`). `DESIGN_MANIFEST` is code-defined
and closed; `buildDesignManifest()` returns it and `designManifestDigest()` hashes canonical JSON.

The manifest carries:

- `specVersion: 2`, `contract: { name: "ws3-define", version: 1 }`, `renderer` ID/version;
- `dependencies.requires: ["ws2-define@1", "site-spec@2", "ws3-define@1"]`,
  `externalRuntimeDependencies: []`, `buildStep: "none"`, `nodeBuiltins/domGlobals/networkFetch:
  false`, `assetPipeline: "disabled-pending-asset-contract"`, provenance schema/renderer match, and
  the single-publication boundary (`pipeline/provision-site.mjs` + `verify-site.mjs`);
- both presets with exact WS2 `supportedModuleIds` and `defaultModules`;
- all 14 `MODULE_MANIFESTS`: identity, `version`, `contractVersion`, `presetSupport`, WS2
  `bindings`, `propSchema { id, version }`, and closed `requires`:
  `specVersion: 2`, contract version, renderer id/version, `tokens: "ws2-semantic-tokens@1"`,
  `shell: ["header", "footer"]` for content modules (`[]` for shell), `contentFields` (for example
  `services`), `attachment: "contactForm"` only for `contact.form`, `assets: "none"`;
- the WS2 route allowlist table and `assets.enabled: false` / status.

`validateDesignManifest(manifest)` rejects unknown fields, wrong schema/version/spec version,
missing/unknown/duplicate/external dependencies, build steps, runtime boundary violations, asset
pipeline enablement, preset/module/identity/binding/prop-schema/route mismatches, missing modules
and unknown module dependency fields (`manifest_version_unsupported`, `spec_version_unsupported`,
`unknown_dependency`, `external_dependency_forbidden`, `build_step_forbidden`, `unknown_module_id`,
`missing_module_manifest`, `module_version_unsupported`, `module_prop_schema_mismatch`,
`module_shell_dependency_mismatch`, `module_attachment_dependency_mismatch`,
`module_asset_dependency_forbidden`, `route_table_mismatch`, and related codes).

`checkSpecDependencies(spec, { contactForm })` validates a v2 spec end-to-end against the manifest:
WS2 shape/rules, WS3 typed props/safety, module presence/version/preset support, renderer
dependency, content shell dependencies, content-field dependencies (for example `services`),
`contactForm` attachment validation for `contact.form`, and refusal of `spec.assets`. Legacy v1
specs stay on the unchanged `site/render-site.mjs` path; v2 is explicit only.

---

## 4. Deterministic IDs, shell slots and static routing

Slot names follow WS2 `SLOT_PATTERN`: `root`, `header`, `footer` or `<page>:<two-digit index>`.
`SHELL_SLOTS` defines one `root` scope, one `header` shell slot (landmark `banner`, page `all`), one
`main` region (`elementId: "main"`, landmark `main`) and one `footer` shell slot (landmark
`contentinfo`, page `all`). Content modules render under `main` in page/module order with slots
`index:01`, `about:01`, `services:01`, `contact:01`, … and `region` landmark; hero has heading level
`1`, other content `2`, shell modules `null`.

`buildSlotPlan(spec, { scopeKey })` (alias `planShellSlots`) derives every ID through WS2
`deriveInstanceId(scopeKey, slot, moduleId)`:

- root: slot `root`, empty `moduleId`, selector `[data-lo-scope="lo-<12 hex>"]`;
- header: slot `header`, header variant module ID;
- content: slot `<page>:<NN>`, content variant module ID, deterministic `anchorId = instanceId`,
  `fragment = "#" + instanceId` (`#main` or `#lo-<12 hex>` are the only allowed fragments);
- footer: slot `footer`, footer variant module ID.

The opaque runtime `scopeKey` is never included in the slot plan, render plan, HTML, CSS or export
manifest; only its SHA-256 prefix becomes an instance ID. Root/header/footer IDs are shared across
emitted pages; content IDs are page/slot specific. `validateSlotPlan(plan)` rejects wrong schema/
version/preset/layout, missing/multiple shell modules, shell pages other than `all`, wrong
landmarks, route path/alias mismatches, content slot gaps/order errors, duplicate slots or instance
IDs, wrong heading levels, shell/content mixing and `scopeKey` leakage.

Static routing uses WS2 `ROUTE_RULES.outputsByLayout` exactly: `single-page` emits only
`public/index.html`; `multi-page` emits `public/index.html`, `public/about/index.html`,
`public/services/index.html`, `public/contact/index.html` in that fixed order with URL paths `/`,
`/about/`, `/services/`, `/contact/`. `buildRenderPlan(spec, { scopeKey, contactForm })` builds a
deterministic plan (`schema: "launch-and-own/render-plan"`, version 1) containing contract/spec
versions, mode, preset/colorMode/density, `specDigest`, `tokenDigest` (SHA-256 of canonical resolved
CSS vars), WS2 provenance, slot plan, ordered page route/slot/module summaries and `planDigest`
(SHA-256 of canonical plan without the digest). `validateRenderPlan(plan)` rejects route/slot/
provenance mismatches, tampered plan digests, secrets and scope-key leakage. No dynamic routes,
wildcards, query/hash routes, redirects, Functions or Workers are generated.

---

## 5. Render contract (definition + verification only)

`RENDER_CONTRACT` (`schema: "launch-and-own/render-contract"`, version 1) is a pure contract: no
production renderer is implemented in M0 (`noRendererImplemented: true`). Input is a validated v2
spec (`validateSiteSpecV2` + `validateSpecTypedProps` + `checkSpecDependencies`), an opaque runtime
`scopeKey`, and for `contact.form` a validated `contactForm`. Output (`RENDER_RESULT_SCHEMA =
"launch-and-own/render-result"`, version 1) has exactly:

- `schema`, `version`, `specVersion: 2`, `mode` (`single-page` | `multi-page`);
- `pages`: ordered `[{ path, html }]` matching the static route allowlist, canonical `public/...`
  paths, deterministic static HTML, each page ≤ `32768` UTF-8 bytes (`MAX_PAGE_HTML_BYTES`, the
  hosted approval cap from WS1);
- `digest`: SHA-256 over `JSON.stringify(pages.map(([path, html])))` in emitted page order, matching
  legacy `siteBundleApprovalSha256` semantics so any changed path/order/byte invalidates it;
- `provenance`: WS2 `buildProvenance(spec)` (exact spec digest, no customer copy or `scopeKey`);
- `slots`: the deterministic WS3 slot plan.

`validateRenderResult(result, { spec, scopeKey, contactForm })` verifies exact fields, schema/
version/spec version, layout, page count/path/order, `32768`-byte limit, HTML safety/CSP, scoped
CSS, provenance equality, slot-plan equality, approval digest equality, that every page contains
exactly its expected `data-lo-scope` instance IDs, and no `scopeKey` leak or secrets. It refuses
trailing/unknown fields (including any callback), mismatched pages (`render_page_mismatch`), digest
mismatch (`approval_digest_mismatch`), provenance mismatch (`provenance_mismatch`), slot mismatch
(`slot_plan_mismatch`), missing/unexpected scope IDs (`missing_scope_id`/`unexpected_scope_id`),
unsafe HTML/CSS and scope-key leakage. Synthetic contract sample fixtures
`rendered-contract-sample.html` (direct contact, single page) and `rendered-contract-form-sample.html`
(contact form with validated Turnstile attachment) exercise the validator; they are test fixtures,
not a renderer.

CSS contract: every `<style>` element has no attributes and contains selectors for exactly one
derived scope instance; `validateRenderResult` calls WS2 `validateScopedCss(css, { instanceId,
allowedVars })` with the resolved token map for every style block. Token declarations live only on
the root scope selector; module rules consume `var(--lo-*)` only; raw colors/global selectors/
`@import`/`@font-face`/`url()`/`!important`/backslashes/`</style>` are refused.

HTML contract: `validateRenderedHtml` requires one `<!doctype html>`, `html[lang]`, head with
charset/viewport/title/meta description and exactly one CSP meta, one `<style>`, body with header,
exactly one main, footer and exactly one h1; allows only the closed tag/attribute allowlist
(`ALLOWED_HTML_TAGS`), closed `lo-*` classes (`ALLOWED_CLASSES`), allowlisted roles, fixed form IDs
and validated URLs. No raw `<`/`>` in text, unescaped `&`, comments, scripts (except one exact
Turnstile tag only with `contactForm`), event-handler/style/srcdoc attributes, `img`/`iframe`/
`object`/`embed`/`link`/remote `src`, `javascript:` URLs or secrets. CSP must include
`default-src 'none'`, `style-src 'unsafe-inline'`, `base-uri 'none'` and the existing analytics
origins; contact form additionally allows only `https://challenges.cloudflare.com` and the
validated `*.workers.dev` `form-action` origin.

---

## 6. Export contract

`EXPORT_MANIFEST_SCHEMA = "launch-and-own/design-export"`, `EXPORT_MANIFEST_VERSION = 1`.
`buildExportManifest({ spec, pages })` emits exact fields:

| Field | Meaning |
| --- | --- |
| `schema`, `version`, `specVersion` | `launch-and-own/design-export`, `1`, `2` |
| `mode` | `single-page` or `multi-page` |
| `specDigest` | WS2 SHA-256 over canonical v2 spec |
| `provenance` | WS2 `buildProvenance(spec)` descriptor (no copy/scopeKey) |
| `pageCount` | Number of emitted pages |
| `pages` | Ordered `{ page, routeId, path, urlPath, localPath, sha256, bytes }`; canonical `public/...` path plus local relative path (`index.html`, `about/index.html`, …), UTF-8 SHA-256 and byte count |
| `approvalDigest` | SHA-256 over ordered `[path, html]` pairs for all pages |
| `notice` | `"This design export manifest is not an approval or deployed website."` |

`exportPathsForLayout(layout)` derives canonical and local paths from the WS2 route allowlist;
`toLocalExportPath(path)` validates through `classifyOutputPath` and strips `public/`. The manifest
contains no HTML or customer copy, no `scopeKey`, owner ids, tokens, secrets or submissions, and
performs no provider write. `validateExportManifest(manifest, { spec, pages })` refuses unknown/
missing fields (including callbacks), schema/version/spec-version, notice, route/path/order/local-
path mismatches, malformed digests/bytes, page count, spec-digest mismatch
(`export_spec_digest_mismatch`), stale provenance (`stale_provenance`), tampered/stale page bytes
(`stale_page_evidence`), approval digest mismatch (`approval_digest_mismatch`), `scopeKey` leakage
and secrets. `EXPORT_CONTRACT` records these rules and the stale-evidence rule.

---

## 7. Asset rights and status

`ASSET_RIGHTS_CONTRACT` (`schema: "launch-and-own/asset-rights"`, version 1) owns rights/status/
alt-text/provenance for the future asset pipeline while keeping it **disabled** in M0/M1:
`pipeline.enabled = false`, status `disabled-pending-asset-contract`,
`admitAssets(records)` always returns `{ ok: false, admitted: [], errors: [{ code:
"assets_disabled" }, ...] }` and never uploads, writes or calls a provider.

Future record fields are exact: `path`, `sha256`, `bytes`, `mediaType`, `extension`, `altText`,
`rights`, `status`, `provenance`.

- Path must match `^/assets/[a-f0-9]{64}\.(?:png|jpg|webp|avif|woff2)$`; extension/mediaType map
  `png→image/png`, `jpg→image/jpeg`, `webp→image/webp`, `avif→image/avif`, `woff2→font/woff2`;
  `svg`, `html`, `js`, `css`, `woff`, `ttf`, `ico` are excluded; remote URLs are refused.
- `sha256` must be 64 lowercase hex and equal the digest in the path (`asset_digest_mismatch`
  otherwise); `bytes` must be an integer 1..`524288`; max 12 assets per site with no duplicate paths.
- `altText` is required plain text 1–240 characters with safe-text validation (no HTML/JS/URLs/
  secrets).
- `rights` has exact fields `basis`, `holder`, `license`, `evidence`. Bases/policies:
  `original` → license `own-work`, evidence optional; `licensed` → `commercial-license` or
  `cc-by-4.0`, evidence required; `public-domain` → `cc0-1.0` or `public-domain`, evidence
  required. `holder` is 1–120 plain-text chars; evidence is null or safe text ≤500.
- `status` is `pending | approved | rejected | revoked`; only `approved` is admissible in a future
  enabled contract, but admission is still refused in M0/M1 (`asset_not_approved` also reported for
  non-approved records).
- `provenance` has exact fields `source` (1–80 plain text), `recordedAt` (`YYYY-MM-DD`) and
  optional `note` (≤200 plain text); secrets anywhere in the record are refused.

Fixture [`asset-records.json`](../../tests/fixtures/ws3-define/asset-records.json) supplies two
valid metadata-only records (original/pending and licensed/approved) used to prove metadata
validation and disabled admission. No asset is admitted, uploaded or served.

---

## 8. Escaped content, validated URLs and no arbitrary HTML/JS/classes/secrets

`SAFETY_CONTRACT` and `safety.mjs` define:

- **Escaping**: `escapeHtml` maps `& < > " '` to `&amp; &lt; &gt; &quot; &#39;`; all
  customer/content text and attribute values are escaped; raw HTML/JS is never accepted.
- **Safe text**: `validateSafeText` normalizes trim/collapse and rejects control characters, angle
  brackets, `javascript:`/`vbscript:`/`data:` schemes, event-handler syntax, template syntax
  (`{{ }}`, `${`), CSS injection (`expression(`, `url(`, `@import`, `behavior:`), URLs in copy
  (`http://`, `https://`, `ftp://`), `class=` syntax and secrets.
- **Email**: `validateEmailAddress` enforces the WS2-compatible email regex, ≤254 chars, no
  headers/queries/control characters/angle brackets/double dots/secrets; fixtures use fictional
  `.example` addresses.
- **URLs**: `validateUrl(value, { kind })` allows only the closed kinds: `route` (exact WS2
  `ROUTE_RULES.allowedUrlPaths` entry), `fragment` (`#main` or `#lo-<12 hex>`), `mailto` (lowercase
  `mailto:` plus validated email; no query/headers/fragments/multiple recipients), `worker-url`
  (`https://<label>.<label>.workers.dev`, lowercase safe labels, no credentials/port/path/query),
  `form-action` (validated worker-url plus `/submit`) and `turnstile-script` (exact
  `https://challenges.cloudflare.com/turnstile/v0/api.js`). It rejects `http:`/`https:`/`data:`/
  `blob:`/`javascript:`/`file:`/`vbscript:`/`//`, whitespace/control/angled/quoted/backslash
  characters, overlong values, secrets and any other kind.
- **Contact form attachment**: `validateContactFormAttachment` accepts exact `workerUrl` +
  `sitekey` only; `sitekey` matches `^[A-Za-z0-9_-]{8,64}$` and must not look like a secret; unknown
  fields are refused.
- **Classes**: `ALLOWED_CLASSES` is a closed list of 47 `lo-*` names; `validateClassTokens` accepts
  a list or space-separated string and rejects invalid prefixes, duplicates, non-allowlisted names
  and empty lists.
- **Secrets**: `scanSecrets` detects GitHub tokens (`gh[pousr]_…`, `github_pat_…`), private key
  blocks, labelled secrets (`client_secret`, `token_encryption_key`, `api_token`, `password`,
  `secret`) and Bearer tokens; findings report only path/reason and never echo the value.
  `validateNoSecrets` wraps findings as error objects.
- **Rendered HTML**: `validateRenderedHtml` enforces the closed tag/attribute allowlist, escaped
  text/ampersands, no comments, no inline style/event/srcdoc attributes, no remote assets, no
  arbitrary tags/scripts, closed classes/roles/ids, validated `href`/`action` URLs, exact Turnstile
  script only with `contactForm`, CSP directive/origin allowlist, required structural landmarks and
  the `32768`-byte cap. Secrets anywhere are refused.

---

## 9. Module fixture format

`MODULE_FIXTURE_FORMAT` defines the agreed module fixture format (`schema:
"launch-and-own/module-fixture-set"`, `version: 1`, `caseSchema:
"launch-and-own/module-fixture"`, `caseVersion: 1`). A collection has exact fields `v`, `schema`,
`recordedAt`, `cases`. Each case has exact fields:

`id`, `moduleId`, `preset`, `colorMode`, `density`, `scopeKey`, `slot`, `instanceId`, `props`,
`expected`.

`expected` has exact fields `slot`, `landmark`, `headingLevel`, `classes`, `urls`, `boundProps`,
`assets`. Rules:

- exactly one case per module variant ID (all 14 `MODULE_IDS` covered once);
- preset supports the module; colorMode/density resolve tokens; scopeKey is opaque WS2 key;
  `instanceId` must equal `deriveInstanceId(scopeKey, slot, moduleId)` (never free-form);
- `props` validate against `MODULE_PROP_SCHEMAS` (`contact.form` includes validated `contactForm`);
  fixture emails are fictional `.example`; all supplied prop keys must be bound by the variant;
- `expected.slot` equals the case slot; landmark and heading level follow family rules; `classes`
  are a non-empty subset of `ALLOWED_CLASSES`; `urls` are `{ value, kind }` entries validated by
  `validateUrl`; `boundProps` equals supplied prop keys; `assets` must be `[]` (disabled pipeline);
- no secrets; no raw HTML/JS/classes/URLs.

`validateModuleFixtureCase`, `validateModuleFixtureSet` and `moduleFixtureSetDigest` check these
rules. The fixture [`module-fixtures.json`](../../tests/fixtures/ws3-define/module-fixtures.json)
covers `header.bar`, `header.centered`, `hero.editorial`, `hero.split`, `services.stack`,
`services.grid`, `about.prose`, `about.split`, `contact.direct`, `contact.form`, `cta.inline`,
`cta.band`, `footer.minimal`, `footer.columns` with Fieldnote and Signal presets.

Other fixtures:

- [`render-plans.json`](../../tests/fixtures/ws3-define/render-plans.json) — expected deterministic
  render plans (slots, instance IDs, routes, plan digests) for the WS2 Fieldnote single-page and
  Signal multi-page specs.
- [`asset-records.json`](../../tests/fixtures/ws3-define/asset-records.json) — metadata-only asset
  rights/status records (admission remains refused).
- [`rendered-contract-sample.html`](../../tests/fixtures/ws3-define/rendered-contract-sample.html)
  and [`rendered-contract-form-sample.html`](../../tests/fixtures/ws3-define/rendered-contract-form-sample.html)
  — synthetic contract-compliant documents for render-result/html validator coverage.
- [`contract-snapshot.json`](../../tests/fixtures/ws3-define/contract-snapshot.json) — recorded
  contract/plan/fixture digests for owner review.

All fixtures are version 1, dated 2026-12-30 and contain fictional `.example` data/secrets-free.

---

## 10. CI gate commands

`CI_GATE_COMMANDS` agrees these exact runnable commands (no install step; Node ≥22.5.0):

| Id | Command | Phase |
| --- | --- | --- |
| `ws1-baseline-check` | `node --test tests/ws1-baseline-check.mjs` | contracts |
| `ws1-read-check` | `node --test tests/ws1-read-check.mjs` | contracts |
| `ws2-define-check` | `node --test tests/ws2-define-check.mjs` | contracts |
| `ws3-define-check` | `node --test tests/ws3-define-check.mjs` | contracts |
| `full-test-suite` | `npm test` | ci |
| `distribution-gate` | `npm run qa:distribution` | ci |
| `onboarding-preflight` | `npm run preflight:onboarding` | ci |
| `worker-syntax` | `node --check onboarding/worker.mjs` | ci |

The existing CI workflow already runs `npm test`, `npm run qa:distribution`,
`npm run preflight:onboarding` and `node --check onboarding/worker.mjs`; `npm test`'s
`tests/*-check.mjs` glob picks up `tests/ws3-define-check.mjs` without editing `package.json`.
`CI_GATE_POLICY` records the install-free runtime, wiring ownership, future implementation rule and
that a green contract check is not live-service acceptance. WS3 does not edit `package.json` or
`.github/**`.

---

## 11. Package scopes

`PACKAGE_SCOPES` (`schema: "launch-and-own/package-scopes"`, version 1) agrees:

| Scope | Directories / planned location | Import rules | Status |
| --- | --- | --- | --- |
| `design-contract` | `src/ws2-define`, `src/ws3-define` | own sibling `./*.mjs` + `src/ws2-define/index.mjs` only; no `node:*`, DOM, `fetch`, site/pipeline/onboarding/scripts/integration/assistant/imported | `contract-only-proposed` |
| `design-renderer` | `src/design-renderer` (not created in M0) | design-contract package only; no `node:*`/DOM/legacy renderers/pipeline/scripts | `not-implemented-until-owner-approval` |
| `node-export-adapter` | `scripts/*` future CLI/export (not created in M0) | `node:fs/promises`, `node:path`, `node:crypto` + design renderer only; no provider SDK/fetch/second stack | `not-implemented-until-owner-approval` |
| `consumer-integration` | `package.json`, `.github/**`, `docs/README.md`, `AGENTS.md`, `onboarding/worker.mjs`, `site/**`, `pipeline/**`, `integration/**` | approved public exports after wiring approval only | `not-edited-by-ws3` |
| `legacy-v1-renderers` | `site/render-site.mjs`, `site/render-site-bundle.mjs` | existing imports only; frozen | `frozen-legacy-unchanged` |
| `publishing-and-provisioning` | `pipeline/**`, `onboarding/**`, `distribution/release-matrix.json` | existing imports only; single publishing path | `single-publishing-path-unchanged` |

No npm workspaces, separately published package, build step or runtime dependency is introduced in
M0; any such change is a new owner-approved ADR and wiring change. The future design renderer may
import only the design-contract package; consumers import approved exports; legacy v1 renderers and
the single publishing/preview stack stay unchanged.

---

## 12. Owner review and plan digest

`OWNER_REVIEW_CONTRACT` (`schema: "launch-and-own/owner-review"`, version 1) requires the owner to
review the design/ADR and contracts:

- `ADR-WS1-READ-001` — `docs/contracts/WS1-READ.md`
- `WS2-DEFINE` — `docs/contracts/WS2-DEFINE.md`
- `WS3-DEFINE` — `docs/contracts/WS3-DEFINE.md`

before approving the exact plan digest. `buildPlanDescriptor()` deterministically captures contract
metadata/scope/boundaries, typed props, manifest digest, fixture format, shell/safety/asset/render/
export contracts, CI gate commands/policy, package scopes and owner review contract.
`computePlanDigest()` is SHA-256 over canonical JSON of that descriptor; `computeContractDigests()`
also exposes per-area digests recorded in `contract-snapshot.json`.

An owner review record has exact fields `reviewer`, `role`, `decision`, `recordedAt`, `planDigest`,
`artifacts`, `notes`. `artifacts` covers exactly the three review artifacts with `{ id, path,
digest }`. `decisions` are `approved`, `changes-requested`, `rejected`; only `approved` with a fresh
matching plan digest and valid artifact records passes. `verifyOwnerReview(record, {
expectedPlanDigest, expectedArtifacts })` refuses unknown fields (including any callback), missing/
duplicate artifacts, non-approved decisions (`owner_not_approved`), invalid digests, mismatched
expected artifact digests (`stale_or_substituted_artifact_digest`) and stale/substituted plan
digests (`stale_or_substituted_plan_digest`). Verification is pure: no provider, export, file write
or mutation callback is accepted or invoked. `noImplementationUntilApproved = true`; this contract
stays proposed until owner approval.

---

## 13. Verification

```sh
node --test tests/ws3-define-check.mjs
node --input-type=module -e "import('./src/ws3-define/index.mjs').then(m => console.log(m.MODULE_PROP_SCHEMA_IDS.length, m.MODULE_IDS.length, m.computePlanDigest()))"
```

The check verifies against the real repository:

- metadata/scope/fixtures/snapshot exist, notTouched paths exist, docs linked, exports present;
- `src/ws3-define` purity: sibling + `../ws2-define/index.mjs` imports only, no `node:*`/dynamic
  import/fetch; Worker/wrangler/release matrix do not mention `ws3-define`; no workspaces/deps;
- all 14 typed prop schemas cover allowed bindings, valid specs pass, defaults apply and unknown/
  unsafe/oversized/secret/invalid-attachment props are refused;
- manifest version/dependencies pass, invalid manifests and missing spec dependencies fail,
  `contact.form` without attachment is refused and legacy v1 handling remains unchanged;
- slot/render plans match `render-plans.json` and WS2 scope IDs, routes are fixed, plan digests and
  tampered plan refusals hold, without `scopeKey` leakage;
- synthetic sample/form documents pass render-result validation (page order, digest, provenance,
  slots, scoped CSS, HTML/CSP safety, size cap); tampered digest/provenance/path/HTML/classes/URLs/
  scope IDs/scope-key leak are refused;
- export manifest is deterministic/digest-bound, excludes customer copy/scopeKey, maps local paths
  and refuses tampered/stale pages, digests, provenance, paths, callbacks and secrets;
- asset metadata fixture validates while admission always refuses (`assets_disabled`), invalid
  paths/digests/rights/status/alt/secrets/duplicates fail;
- safety vectors cover HTML escaping, safe text, email, all URL kinds/refusals, contact form
  attachment, closed classes, secret scanning and rendered HTML violations;
- module fixture set covers all 14 modules and negative fixture mutations fail; snapshot digests
  match independent Node `crypto` hashing;
- CI gate commands match existing scripts/workflow/files; package scopes/no-overlap boundaries
  hold; owner review accepts fresh approved evidence and refuses stale/substituted plan or
  artifact digests, non-approved decisions, missing artifacts and injected callbacks.

The repository's existing `tests/*-check.mjs` glob picks up this check; the wiring stream owns
package/CI linkage and any future implementation integration.

---

## 14. Handoff and owner approval

- **Owner gate**: this contract is proposed and awaiting owner approval at the milestone exit. No
  implementation, renderer, exporter, route, config, migration, provider or availability change is
  authorized by this document; owner reviews design/ADR and plan digest.
- **Wiring stream**: owns `package.json`, `docs/README.md`, `AGENTS.md`, `.github/**` and consumer
  integration; no shared file was edited here.
- **Future implementation**: any renderer/export adapter must follow the package scopes, CI gates,
  manifest/prop/render/export/safety contracts and single publishing path; hosted multi-page and
  assets remain gated pending separate owner decisions and wiring changes.
- Independent live acceptance remains separate; CI/mocked contract checks are not live-service
  acceptance.
