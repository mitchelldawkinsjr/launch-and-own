# WS1 — Read-only baseline and architecture decision record

**Status: baseline recorded; ADR proposed, awaiting owner approval.**
Recorded 2026-12-30 against `89662262647e9e789962333600bd0f77e4693d28`, branch `seos/A-b59319f9`.
Hub: [#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313).

Machine-readable source: [`src/ws1-read/baseline.mjs`](../../src/ws1-read/baseline.mjs) (re-exported by
[`src/ws1-read/index.mjs`](../../src/ws1-read/index.mjs)).
Evidence fixtures: [`tests/fixtures/ws1-read/baseline-evidence.json`](../../tests/fixtures/ws1-read/baseline-evidence.json)
and [`tests/fixtures/ws1-read/willow-studio-export.json`](../../tests/fixtures/ws1-read/willow-studio-export.json).
Verification: `node --test tests/ws1-read-check.mjs` (the wiring stream links it into `npm test`).

This stream is **read-only**. It adds no renderer behavior, route, Wrangler key, binding, migration,
scope, provider call, release-matrix change or shared-file edit. Availability remains governed by
[`distribution/release-matrix.json`](../../distribution/release-matrix.json). No implementation is
authorized until the ADR and the downstream WS2/WS3 contracts are owner-approved.

---

## 1. Scope and exact repo boundaries

Owned paths (only files this stream creates/edits):

- `src/ws1-read/**`
- `tests/ws1-read-check.mjs`
- `tests/fixtures/ws1-read/**`
- `docs/contracts/WS1-READ.md`

Explicitly untouched shared files: `README.md`, `AGENTS.md`, `package.json`, `docs/README.md`,
`.github/**`, app manifests/config (`onboarding/wrangler.jsonc`, `distribution/release-matrix.json`),
entry points (`onboarding/worker.mjs`), routers and migrations. The #237 baseline/contracts
(`src/ws1-baseline/**`, `docs/contracts/WS1-BASELINE.md`, `WS2-PROVISIONING.md`,
`WS3-SECURITY.md`) are also untouched.

Naming note: this milestone uses stream names WS1/WS2/WS3 for the new site-design milestone, while
#237 already owns contracts named WS1-BASELINE/WS2-PROVISIONING/WS3-SECURITY. New design documents
must use distinct files (this `WS1-READ.md` and distinct WS2/WS3 design contract names) and must not
overwrite #237 files.

---

## 2. Current site spec

Canonical definition: [`site/render-site.mjs`](../../site/render-site.mjs) `normalizeSite()` /
`renderSite()`. There is **no site-spec version field** and no `layout` field inside the normalized
object; `normalizeSite()` returns only six fields and silently drops unknown keys.

| Field | Required | Limit / rule | Default / fallback | Notes |
| --- | --- | --- | --- | --- |
| `name` | yes | ≤ 80 chars | — | Trim/collapse whitespace; required non-empty |
| `tagline` | no | ≤ 140 chars | "A welcoming place to discover what we do" | Bridge/update alias: `headline` |
| `about` | no | ≤ 650 chars | "We're glad you're here. Explore our services and get in touch to learn more." | Also used as meta description (first 155 chars) |
| `services` | no | ≤ 6 items, ≤ 85 chars each | `[]`; renderer supplies 3 single-page / 1 multi-page fallback labels | Array or newline-separated string; blanks dropped |
| `theme` | no | enum `ocean`, `forest`, `sunset`, `graphite` | `ocean` | Duplicated across renderers/forms/bridge |
| `contactEmail` | no | ≤ 254 chars; email regex | `""` | Rendered only as validated `mailto:` link |

Other input shapes:

- **MCP bridge `site_spec`** ([`integration/tool-contract.mjs`](../../integration/tool-contract.mjs),
  schema in [`integration/mcp-jsonrpc.mjs`](../../integration/mcp-jsonrpc.mjs)): required
  `name`/`headline`/`about`/`services`, optional `contactEmail`/`theme`. Its limits are **larger**
  than the renderer (name 120, headline 180, about 12000, service 180). It maps `headline` →
  `tagline` in [`integration/site-draft-store.mjs`](../../integration/site-draft-store.mjs) and
  [`onboarding/bridge-draft-review.mjs`](../../onboarding/bridge-draft-review.mjs).
- **AI draft** ([`site/draft-site.mjs`](../../site/draft-site.mjs)): model supplies only
  `tagline`/`about`/`services` (140/650/6×85); name, theme and contact email always come from the
  customer. Output is untrusted plain text validated by `normalizeSite`.
- **Managed-site sidecar** ([`pipeline/managed-site-config.mjs`](../../pipeline/managed-site-config.mjs)):
  `.launch-and-own/site-config.json`, schema `launch-and-own/site-config` version 1, exact six keys,
  editable keys `tagline`/`about`/`services`/`theme`/`contactEmail`, max HTML 128 KiB, max config
  16 KiB. Applies to generated one-page sites only; review-only, no provider writes.
- **Layouts**: single-page `renderSite` outputs `public/index.html`. Opt-in `layout: "multi-page"`
  in [`site/render-site-bundle.mjs`](../../site/render-site-bundle.mjs) outputs four fixed paths:
  `public/index.html`, `public/about/index.html`, `public/services/index.html`,
  `public/contact/index.html`. Approval digest = SHA-256 of
  `JSON.stringify(pages.map([path, html]))` (all four pages).
- **Hosted onboarding is single-page only**: the Worker preview stores `renderSite(site)` as
  `preview_html`; approval uses stored HTML with fallback rendering and rejects HTML > 32768 bytes; multi-page is
  rejected by the approved provisioning path and site-update flow.

---

## 3. Renderers and consumers

| Module | Exports | Runtime | Role |
| --- | --- | --- | --- |
| [`site/render-site.mjs`](../../site/render-site.mjs) | `normalizeSite`, `renderSite` | Node + Worker | Deterministic single-page HTML/CSS; escapes all customer text; optional validated contact form (`*.workers.dev` URL + Turnstile sitekey) adds Turnstile script/CSP |
| [`site/render-site-bundle.mjs`](../../site/render-site-bundle.mjs) | `BUNDLE_PATHS`, `renderSiteBundle`, `siteBundleApprovalSha256` | Node + Worker | Deterministic immutable four-page HTML/CSS; no scripts/forms/assets; full-bundle digest |
| [`site/draft-site.mjs`](../../site/draft-site.mjs) | `SITE_DRAFT_SCHEMA`, `aiDraftConfigured`, `draftSiteFromBrief` | Worker | Optional Workers AI copy draft; never publishes |
| [`pipeline/managed-site-config.mjs`](../../pipeline/managed-site-config.mjs) | `MANAGED_CONFIG_PATH`, `MANAGED_CONFIG_SCHEMA`, `planManagedSiteSidecarMigration`, `planManagedSiteStructuredEdit` | Node + Worker | Review-only canonical sidecar for generated one-page sites |
| [`scripts/export-preview.mjs`](../../scripts/export-preview.mjs) | `prepareLocalPreview`, `writeLocalPreview`, `cli` | Node | Local-only export with `launch-and-own-local-preview-v1` manifest |
| [`scripts/serve-preview.mjs`](../../scripts/serve-preview.mjs) | `createPreviewServer`, `cli` | Node | Loopback-only, fixed four-route static server |

Key consumers

- [`onboarding/worker.mjs`](../../onboarding/worker.mjs) — manual form, AI draft, generated preview
  (`preview_html`), review, approval.
- [`onboarding/launch-jobs.mjs`](../../onboarding/launch-jobs.mjs) — For generated sites, the Worker
  selects `j.approved_html` first and falls back to `p.preview_html` via `COALESCE`.
  `approvalSnapshot` calls `renderSite` only when both are absent. It rejects empty HTML
  or HTML over 32768 bytes and hashes the UTF-8 JSON array
  `[1, id, legacyReceiptId, githubUserId, githubLogin, accountId, customerName, planJson, html]`
  with SHA-256. The ID prefers the job ID and an absent legacy receipt ID is null.
  The Worker checks the resulting digest against any saved digest.
- [`onboarding/bridge-draft-review.mjs`](../../onboarding/bridge-draft-review.mjs) — re-renders agent
  `site_spec`, requires digest match before staging preview.
- [`pipeline/provision-site.mjs`](../../pipeline/provision-site.mjs) — `applyWebsite` requires
  `approvedBundleSha256` for multi-page, rejects approved multi-page, renders approved files or uses
  `approved.files`; creates Pages project with `build_command: ""`, `destination_dir: "public"`, and
  preview builds `none`.
- [`pipeline/launch-site.mjs`](../../pipeline/launch-site.mjs), [`pipeline/propose-site-update.mjs`](../../pipeline/propose-site-update.mjs),
  [`onboarding/site-update-flow.mjs`](../../onboarding/site-update-flow.mjs),
  [`site/seo-review-proposal.mjs`](../../site/seo-review-proposal.mjs),
  [`site/redirect-review-proposal.mjs`](../../site/redirect-review-proposal.mjs).

Escaping/security boundary: all customer text passes `bounded` + HTML escaping; no arbitrary
HTML/JS/classes/secrets are accepted. Generated HTML has no remote assets; its meta CSP allows only
Cloudflare Web Analytics origins (`static.cloudflareinsights.com` script, `cloudflareinsights.com`
connect) and, when a validated contact form is attached, Turnstile (`challenges.cloudflare.com`)
plus form-action to the validated Worker URL. Multi-page bundles contain no `<script>`, `<img>`,
`<form>` or `<iframe>`.

---

## 4. Import and export boundaries

### 4.1 Generated output

Inputs: onboarding manual form, AI draft, #43 MCP bridge `site_spec` draft handoff, local JSON brief
(`examples/willow-studio.json`), managed canonical sidecar. Outputs: single `public/index.html` or
the four multi-page paths, or local `index.html` + `preview-manifest.json` (format
`launch-and-own-local-preview-v1`, per-page SHA-256/bytes and `approvedBundleSha256`).

### 4.2 ZIP import

Chain: [`onboarding/worker.mjs`](../../onboarding/worker.mjs) `/upload` →
[`onboarding/website-zip.mjs`](../../onboarding/website-zip.mjs) `extractWebsiteZip` →
[`onboarding/zip-artifacts.mjs`](../../onboarding/zip-artifacts.mjs) R2 draft/approved manifest and
bytes → [`imported/intelligence.mjs`](../../imported/intelligence.mjs) `inspectSite` →
[`onboarding/import-report.mjs`](../../onboarding/import-report.mjs) report →
[`onboarding/zip-preview-worker.mjs`](../../onboarding/zip-preview-worker.mjs) preview →
[`pipeline/provision-imported-site.mjs`](../../pipeline/provision-imported-site.mjs)
`pinImportedCommit` (one atomic `createCommitOnBranch` commit under `public/`).

Limits: 6 MiB ZIP, 8 MiB expanded, 2 MiB per file, 128 files, 240-char safe names; hosting config names
(`functions`, `_worker.js`, `_headers`, `_redirects`, `_routes.json`, `wrangler.*`) are refused;
Apple metadata ignored. Unbuilt framework source (including `astro.config.*`, `package.json`,
JSX/TSX, bare imports) is classified `source_project` and not editable/publish-ready.

### 4.3 Imported editing contract

[`docs/contracts/IMPORTED_SITE_CONTRACTS.md`](IMPORTED_SITE_CONTRACTS.md) revision 2 (#165) defines
inventory, span edits (`text`, `link`, `business_info`, `css_color`) and `page_snapshot`, approval
binding, one multi-file PR, and preview isolation. Implemented by `imported/*`,
`onboarding/imported-edit-flow.mjs` and `assistant/edit-flow.mjs`. Limits: ≤ 10 edits, ≤ 5 files,
≤ 2,000 chars find/replace, ≤ 2 MiB resulting file, 15-minute approval. No provider writes occur in
WS1-READ.

---

## 5. Preview boundaries

| Preview | Entry | Origin / trust boundary | Key controls |
| --- | --- | --- | --- |
| `local-export-preview` | [`scripts/export-preview.mjs`](../../scripts/export-preview.mjs) + [`scripts/serve-preview.mjs`](../../scripts/serve-preview.mjs) | Loopback `127.0.0.1` only | Fixed four routes; refuses existing output dir, symlinks and files > 200 KB; no-store/nosniff/referrer/CSP `default-src 'none'` headers; manifest explicitly not approval |
| `onboarding-generated-preview` | `onboarding/worker.mjs` `/preview`, `/review`, `/site-preview?id=` | Same onboarding origin, session + owner/account fencing | Stored `preview_html`; approval snapshot digest; CSP `default-src 'none'` with inline style + Cloudflare insights; single-page, ≤ 32 KiB HTML |
| `zip-private-preview` | [`onboarding/zip-preview-access.mjs`](../../onboarding/zip-preview-access.mjs) + [`onboarding/zip-preview-worker.mjs`](../../onboarding/zip-preview-worker.mjs) | Separate preview host never equal/under onboarding host; no provider tokens | Origin-bound sealed ticket cookie (15-min cap, HttpOnly/Secure/SameSite=Lax), sandbox CSP; bundled mode script-src none; interactive mode requires explicit `externalAssets` claim + checkbox |
| `imported-isolated-preview` | [`imported/preview.mjs`](../../imported/preview.mjs) used by onboarding/assistant edit flows | In-process `isolated-preview`, `credentialsIncluded: false` | Exact file map; rejects `..`/`\`; `SCRIPT_FREE_SITE_CSP` (`sandbox allow-same-origin; default-src 'none'; script-src 'none'`); credential-key scan; Artifact/proposal digests + single-use approval |
| `assistant-imported-preview` | `assistant/edit-flow.mjs` in customer-owned Worker | Customer-owned runtime | Reuses shared `imported/preview.mjs`; Launch & Own holds no durable assistant credential |
| `pages-pr-preview-policy` | `pipeline/pages-preview-policy.mjs` + `pages-pr-preview.mjs` + `toolkit-preview.mjs` | Read-only Pages metadata; never returns preview URL or claims Access protection | New projects created with previews `none`; branch-push fence requires previews off; protection remains `blocked_permission_or_plan` |
| `managed-site-update-preview` | `pipeline/propose-site-update.mjs` + `onboarding/site-update-flow.mjs` | Onboarding sealed review ticket + exact HTML response headers | 15-minute review ticket binding owner/job/repo/base/site/HTML SHA; generated one-page only; PR-only branch with exact head/commit verification |

There is no fifth preview/publish stack and no new route. Local preview does not test provider
connectivity; hosted/isolated previews do not imply publication.

---

## 6. Compatibility risks

The machine-readable list with evidence paths and impacts is `COMPATIBILITY_RISKS` in
[`src/ws1-read/baseline.mjs`](../../src/ws1-read/baseline.mjs). Summary:

| Severity | Risk | Summary |
| --- | --- | --- |
| high | `unversioned-site-spec` | No site-spec version; `normalizeSite` drops unknown keys; managed sidecar requires exact keys |
| high | `renderer-byte-coupling` | Stored HTML and an unchanged target retain the same digest across renderer changes. Fallback rendering can change the digest. Managed updates regenerate HTML and may fail exact homepage comparison. |
| medium | `approval-html-32k-cap` | Hosted approval snapshot rejects generated HTML > 32768 bytes |
| high | `multi-page-not-in-hosted-onboarding` | Hosted preview/approval/update are single-page; `normalizeSite` strips `layout`; approved multi-page rejected |
| high | `hardcoded-route-and-path-sets` | Four routes duplicated in renderer, exporter (`VALID_PATHS`), preview server (`ROUTES`), redirect/SEO proposals |
| medium | `duplicated-themes-and-css` | Theme palettes/CSS duplicated across 7 renderer/form/bridge files |
| medium | `bridge-vs-renderer-limit-drift` | Bridge schema allows larger limits (120/180/12000/180) than renderer (80/140/650/85) |
| medium | `multi-page-contact-form-gap` | Contact form/Turnstile exists only on single-page renderer |
| high | `no-generated-asset-pipeline` | No generated asset upload/paths/CSP/approval/verification; only inline CSS and text |
| high | `four-preview-boundaries` | Local, onboarding inline, ZIP ticketed Worker and imported isolated previews have distinct trust models |
| high | `zero-dependency-ci-without-install` | CI runs no install; root package has no runtime deps and pure ESM runs in Node + Worker |
| medium | `source-project-and-zip-limits` | ZIP accepts finished static files only; framework source classified `source_project`; hosting config names refused |
| low | `preview-and-test-naming-collision` | New milestone WS1/WS2/WS3 collide by name with #237 contracts; use distinct files |
| medium | `shallow-live-verification` | Approval digest covers all multi-page bytes, but launch/public verification centers the homepage |
| medium | `configured-routes-assets-owned-by-domain` | Routes/ASSETS/bindings/migrations are shared/domain-owned; no change without #2/#83 coordination |

Additional baseline observation: `renderSite()` output for `examples/willow-studio.json`
(single-page) is 4,883 bytes; the multi-page export is four pages (5,392 + 4,386 + 4,829 + 4,517
bytes). New inline design tokens/modules can grow single-page HTML toward the 32 KiB approval cap.

---

## 7. Existing tests

Recorded in `EXISTING_TESTS` (30 entries) and checked for existence/test cases by
`tests/ws1-read-check.mjs`:

- Renderer/export: `site/render-site.test.mjs`, `site/render-site-bundle.test.mjs`,
  `site/draft-site.test.mjs`, `scripts/preview.test.mjs`, `scripts/beta-rehearsal.test.mjs`.
- Provisioning/update: `pipeline/provision-site.test.mjs`, `pipeline/provision-multipage.test.mjs`,
  `pipeline/launch-site.test.mjs`, `pipeline/propose-site-update.test.mjs`,
  `pipeline/managed-site-config.test.mjs`, `pipeline/managed-site-tree-preflight.test.mjs`,
  `pipeline/reviewed-homepage-revert.test.mjs`, `onboarding/site-update-flow.test.mjs`.
- Onboarding/import: `onboarding/website-zip.test.mjs`, `onboarding/import-report.test.mjs`,
  `onboarding/zip-preview-access.test.mjs`, `onboarding/bridge-draft-review.test.mjs`,
  `onboarding/worker.test.mjs`, `onboarding/launch-jobs.test.mjs`,
  `onboarding/imported-edit-flow.test.mjs`.
- Agent/assistant/integration: `integration/site-draft-store.test.mjs`,
  `integration/tool-contract.test.mjs`, `assistant/edit-flow.test.mjs`.
- Imported edits/SEO/previews: `imported/intelligence.test.mjs`, `imported/edits.test.mjs`,
  `imported/publish.test.mjs`, `site/seo-review-proposal.test.mjs`,
  `pipeline/pages-preview-policy.test.mjs`, `pipeline/pages-pr-preview.test.mjs`,
  `pipeline/toolkit-preview-boundary.test.mjs`.

Coverage gaps for the future design work: no test of the 32768-byte approval cap against larger
rendered designs; no test asserting bridge schema limits equal renderer limits; no test asserting
route/path sets are centralized; no generated-site asset route/CSP/approval tests; no hosted
multi-page preview/approval path test (path does not exist).

---

## 8. No-overlap ownership

| Owner | Scope | This stream's boundary |
| --- | --- | --- |
| **#165** Customer-owned assistant | Assistant runtime, Access/GitHub App automation, editor, visual parity | Reuses `imported/preview.mjs`, `imported/edits.mjs`, `imported/pull-request.mjs`, `pipeline/merge-approved-pr.mjs`. No edits to `assistant/**` or preview contract; header/contract changes need #165 review |
| **#237** Universal service provisioning engine | M0 WS1-BASELINE/WS2-PROVISIONING/WS3-SECURITY and M1–M4 streams (`onboarding/ws4..ws15`, `assistant/provisioning`, `assistant/chatbot`) | Does not fork provisioning or alter release availability; future generated design publication remains on `pipeline/provision-site.mjs` + `verify-site.mjs` and existing #237 contracts |
| **#83** Architecture and orchestration | Shared-route, toolkit, Worker, orchestration and architecture review | No route, Wrangler key, binding, migration or shared Worker edit; any preview route/asset binding needs #83 coordination |
| **#43** Shared authenticated MCP/API | Agent tools, owner linking, draft handoff, tenant fences (`integration/*`, bridge Worker) | Records existing `site_spec` schema/alias/limits only; schema or handoff changes need #43 owner agreement |
| **Domain/OAuth #2** | Provider permissions, secrets, production deploy, DNS | No scope, secret, route or deploy change |
| **Milestone WS2/WS3** | Visual presets/color modes/tokens, module families, validation/render/export contracts, package scopes, CI gates | This document supplies evidence and the proposed ADR only; no visual direction or module implementation |

---

## 9. Current baseline evidence

Captured 2026-12-30 on Node `v24.21.0` at `89662262647e9e789962333600bd0f77e4693d28`; full outputs
summarized in [`tests/fixtures/ws1-read/baseline-evidence.json`](../../tests/fixtures/ws1-read/baseline-evidence.json).

| Command | Exit | Observed result |
| --- | --- | --- |
| `npm test` | 0 | `tests 1866, suites 0, pass 1866, fail 0, cancelled 0, skipped 0, todo 0, duration_ms 7176.423708` |
| `npm run qa:distribution` | 0 | `Agent distribution claims: VALID (schema + release gates; not live-provider verification)`; 7 surfaces, browser manual/ZIP/edits `hosted_beta owner_live`, others gated |
| `npm run qa:rehearse` | 0 | Offline localhost only, `providerRequests: 0`, `published: false`, `customerApprovalCollected: false`, `changedRevision: true`; first preview SHA `c766c3259c3c6d77eaff8fad0a60a8f07458fb47b0885451e93aa82c11761901`, proposed edit SHA `3df5d07706b7ab4c083cd61836ef7074acd0425ee6a38d9ea4b191e4ce2734cd` |
| `node scripts/export-preview.mjs --input examples/willow-studio.json --out <temp>/site-preview` | 0 | `Pages: 4 (multi-page)`, `Full bundle SHA-256: fcc271cb31a0139b059e777685427365dac0b368b29b48d4a09d46a6c55421b2` |
| `npm run preflight:onboarding` | 0 | `configuration-valid`, worker `launch-and-own-onboarding-beta`, database `launch-and-own-onboarding-beta` |
| `node --check onboarding/worker.mjs` | 0 | No syntax errors |
| `npm run qa:rehearse:recovery` | 1 | `ERR_MODULE_NOT_FOUND: Cannot find package 'esbuild' imported from scripts/worker-recovery/rehearse.mjs` — the nested recovery package dependencies are not installed by the root workflow; recorded as an environment gap, not repaired here |

After adding this stream's check, the existing `tests/*-check.mjs` glob in `package.json` picks up
`tests/ws1-read-check.mjs` without a package.json edit: `node --test tests/ws1-read-check.mjs`
passes 15/15 and full `npm test` passes 1881/1881 (0 fail). The baseline count above (1866) was
captured before this stream's files were added.

Not run in this baseline: `npm run qa:public-smoke` (live production `onboard.360web.cloud` checks;
mocked coverage runs under `npm test`) and `npm run test:browser` (Playwright browser binaries/UI
suite; no UI changed).

Representative multi-page export manifest (exact bytes verified by the check test):

| Path | SHA-256 | Bytes |
| --- | --- | ---: |
| `index.html` | `6a2f2643fc71bfb49df6f60b8050ef9125e1845033867cb40c925834a2de79fd` | 5392 |
| `about/index.html` | `099cffe505b9a953e929a4869d14e0baf4cb99770378379b4726bbc662cf349b` | 4386 |
| `services/index.html` | `6759f8aad881698144cd3ae25087ad0e9226a0b63a145ea2c9d23552a1a3a2aa` | 4829 |
| `contact/index.html` | `2c9f50cb3d267eaa16185e8ef4825597e021ea816dfff2ab387d594e3defe270` | 4517 |

CI workflow [`.github/workflows/test.yml`](../../.github/workflows/test.yml) runs `npm test`,
`npm run qa:distribution`, `npm run preflight:onboarding` and `node --check onboarding/worker.mjs`
with **no `npm install`/`npm ci`** step. Root `package.json` has no `dependencies`; only
Playwright devDependencies.

---

## 10. ADR-WS1-READ-001 (proposed — awaiting owner approval)

**Status:** proposed. This ADR is evidence for owner approval at the milestone exit; it authorizes no
implementation until accepted and until the WS2/WS3 contracts are approved.

### Context

- Generated sites are rendered by pure ESM string templates that run unchanged in Node and
  Cloudflare Workers with zero runtime dependencies.
- Exact byte equality between preview, approved artifact and deployed repository HTML is a core
  product invariant; many modules (Worker preview, approval snapshot, local export, provisioning,
  update proposals, managed config, verification) depend on that same renderer.
- CI is install-free; Workers bundle modules without a build step; new Pages projects deploy
  prebuilt static files with `build_command: ""` and `destination_dir: "public"`.
- Existing contracts are isolated under `src/ws*` with explicit index exports and machine-checked
  tests, while thin adapters stay in `site/`, `pipeline/`, `onboarding/`, `scripts/`.

### Decision 1 — `isolated-packages`

Isolate the future design/render system as a **zero-dependency pure ESM package boundary** (its own
directory with `index.mjs`, explicit exports, fixtures and tests) inside the existing root package.
**Do not** introduce npm workspaces, publishable packages or installed runtime dependencies in M0.

- The package core may import only its own files and the frozen site-spec/validation contract; no
  `node:*`, DOM globals, network `fetch` or provider access.
- Node-only helpers (filesystem export, CLI, hashing) live in thin adapters outside the core.
- Any future `package.json` for independent publishing or workspace linking is a separate
  owner-approved decision and wiring change.
- The package must not be imported by `onboarding/worker.mjs` until the wiring stream and release
  owner approve integration.

Rationale: CI workflow and tests run without an install step; a framework dependency would break
the offline gate. Worker imports must resolve without Node built-ins. The existing `src/ws*`
directories already prove the isolated-module pattern with wiring owned separately.

### Decision 2 — `renderer-runtime`

Keep the **existing Node/Worker deterministic static renderer model** for generated sites; **do not
adopt Astro** or a build pipeline for M0/M1. Extend a versioned pure renderer that outputs static
HTML/CSS under `public/` with no build command.

- Hosted and agent site drafts render inside the Worker at request time; Astro cannot run inside
  the Worker without an external build service.
- CI is offline/install-free; Astro adds dependencies, build-output variability and supply-chain
  surface.
- Current Pages projects deploy committed static files (`build_command: ""`,
  `destination_dir: "public"`); no Pages build step consumes Astro source.
- ZIP import explicitly rejects unbuilt framework source, including `astro.config.*`, and accepts
  only finished static output.
- New module families render deterministic HTML/CSS strings or immutable page arrays from a
  versioned validated spec. No arbitrary HTML/JS/classes/secrets; CSP and escaping remain explicit.
- Legacy `renderSite`/`renderSiteBundle` output stays unchanged for stored specs; dispatch by spec
  version rather than changing old output.
- If media/assets/content collections become required, WS2/WS3 must specify asset paths, approval
  digest over assets, preview serving and provisioning/verification changes; Astro or any build step
  would require a new ADR with build-service/CI budget and exact-byte proof.

### Decision 3 — `integration-seam`

The integration seam is a **pure render contract**: a versioned validated `SiteSpec` enters a
package function and returns immutable ordered pages `[{ path, html }]` plus a deterministic
approval digest. Thin adapters in existing consumer files adapt legacy callers without creating a
second publishing or preview stack.

| Layer | Existing | Future seam |
| --- | --- | --- |
| Input | `site/render-site.mjs normalizeSite`; `integration/tool-contract.mjs site_spec`; managed-config exact sidecar | Versioned `SiteSpec` v1/v2 validation owned by WS3; legacy `normalizeSite` unchanged |
| Render | `renderSite`, `renderSiteBundle` in `site/` | Pure design package `render(spec) -> {version, mode, pages, digest}`; existing wrappers delegate only for new version specs |
| Approval | `onboarding/launch-jobs.mjs approvalSnapshot`; `applyWebsite approvedBundleSha256`; imported approval contract | Digest binds every path and byte (including any future assets); no new approval mechanism |
| Publication | `pipeline/provision-site.mjs applyWebsite` + `verify-site.mjs`; imported `pinImportedCommit` | Reuse `applyWebsite`/`verifyWebsite`; Pages static files with empty build command; no second publisher |
| Preview | local export/server, onboarding generated preview, ZIP preview Worker, imported isolated preview | Generated design preview reuses an existing boundary consistent with its trust; no same-origin inline assets/scripts unless the contract approves |
| Post-launch update | `propose-site-update.mjs` + `site-update-flow.mjs`; managed-site-config; imported edits | Versioned structured edit re-renders through the same package; legacy one-page behavior frozen |

Consequences: the new package cannot import onboarding/pipeline/site modules; consumers import the
package; existing consumer tests remain regression gates; new contract tests must cover version
dispatch, deterministic bytes, escaping, CSP, route allowlists and digest changes; route/asset
expansion requires updating all duplicated route sets (or deriving them from the package contract)
during wiring.

### Alternatives considered (rejected for now)

- **Astro local build (`astro-local-build`)**: cannot render at hosted/agent draft time inside the
  Worker; adds install/build dependencies to an install-free CI and zero-dependency repo; prebuilt
  output would need exact-byte preview/approval verification of the build artifact; no current
  content-collection/islands/image requirement justifies the chain. Revisit only with a concrete
  need and an owner-approved build service/CI pipeline plus security review.
- **Separate npm workspace/package (`npm-workspaces-package`)**: no root install step, extra
  dependency graph/lockfile churn for a module the Worker must inline; existing directory isolation
  is sufficient. Revisit if independent release cadence or external consumers require packaging and
  the wiring owner accepts install/build changes.
- **Dedicated generated-site preview host and new provisioning path (`second-preview-or-publish-stack`)**:
  violates single publishing path and #165/#237/#43 boundaries; existing preview boundaries cover
  local, hosted inline, ZIP ticketed and imported isolated cases; would require routes, bindings,
  secrets and Domain release coordination without proven need. Revisit only for executable or
  multi-asset generated content the existing preview trust boundaries cannot serve, with a
  coordinated security/routing ADR.

---

## 11. Open items for owner and downstream streams

1. Owner approval (or requested revisions) of ADR-WS1-READ-001 at the milestone exit.
2. WS2/WS3 define the versioned site spec, tokens/presets/color modes, module families/variants,
   route/asset rules and how legacy stored `plan_json.site` dispatches to the legacy renderer.
3. Decide whether hosted multi-page and generated assets are in scope; current hosted approval,
   update flow, local preview routes, export paths and verify-site coverage are single-page/no-asset.
4. Reconcile bridge `site_spec` vs renderer limits and centralize duplicated theme/route/path sets.
5. Wiring stream links `tests/ws1-read-check.mjs` into `npm test` and any package directory/CI gate
   approved by WS3; this stream does not edit `package.json` or `.github/**`.
6. Record independent live acceptance separately; mocked/CI baseline evidence is not live-service
   acceptance.

---

## 12. Verification

```sh
node --test tests/ws1-read-check.mjs
node -e "import('./src/ws1-read/index.mjs').then(m=>console.log(m.renderMarkdownSummary()))"
```

The check verifies against the real repository:

- metadata/fixtures are versioned and linked to the hub/commit;
- `src/ws1-read` is pure data with no `node:*`, dynamic imports or runtime imports, and no Worker
  wiring/config/matrix mention;
- every cited module, export, consumer, preview module and existing test path exists and contains
  test cases;
- spec limits/defaults/themes/unknown-key dropping match `normalizeSite`, layout paths match
  `BUNDLE_PATHS`, and multi-page approval digest is deterministic;
- recorded risks still match source (`normalizeSite` has no version; bridge accepts larger limits
  than renderer; hosted approval rejects multi-page and > 32768 bytes; route sets duplicated;
  preview server loopback/CSP; themes duplicated; CI/package are install-free);
- ZIP limits/CSP constants match `website-zip.mjs`/`zip-preview-worker.mjs`; imported isolated
  preview headers/exact-file/credential-free behavior holds;
- the representative Willow Studio export manifest matches the captured fixture byte-for-byte;
- captured baseline evidence includes the required commands, counts and blocked recovery result;
- no-overlap ownership covers #165/#237/#83/#43 with concrete boundaries;
- the ADR contains the three proposed decisions, seam layers and rejected alternatives;
- this document references the baseline, ADR, preview ids, risk ids and expected evidence.
