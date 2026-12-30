# WS10 — Independent integration review, licenses, markup safety and owner acceptance

Offline, zero-dependency pure-ESM independent review slice for milestone M2
(hub [#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work
thread [#336](https://github.com/mitchelldawkinsjr/launch-and-own/issues/336)).
It reviews the M2 implementation against the frozen M0 contracts and the
original single-publishing architecture, runs the repository's existing checks
on request, reviews source licenses and dependency/security/asset manifests,
scans generated output and fixtures for unsafe markup, and binds the resulting
proof to an exact commit for a separate owner acceptance record.

It adds no route, Worker import, Wrangler key, binding, migration, dependency,
release-matrix surface, provider call or second publishing stack. It never
records owner approval on the owner's behalf: the automated proof always stops
at `pending-owner-acceptance`.

## Contract and boundaries

- **Contract** (`contract.mjs`): `WS10_SCHEMA = "launch-and-own/ws10-independent"`,
  version 1, nine reviewed areas (M0 contract, original architecture, source
  licenses, dependency/security manifests, asset manifest, unsafe markup,
  proof sites/browser evidence, required check evidence, owner acceptance of
  proof and exact commit).
- **Owned globs**: `packages/site-spec/src/ws10-independent/**` and
  `packages/site-spec/test/ws10-independent/**`. Shared files are not edited;
  `WS10_WIRING_PATCH` proposes only the pure package re-export/`./ws10` export
  and `ws10` CLI script; the wiring stream applied it
  ([docs/M2_ENGINE_WIRING.md](../../../../docs/M2_ENGINE_WIRING.md)). The existing CI `site-spec`
  job already discovers the tests through `npm test` (`node --test`).
- **Core vs adapters**: `contract.mjs`, `checks.mjs`, `licenses.mjs`,
  `markup.mjs`, `review.mjs`, `acceptance.mjs`, `catalog.mjs` and `index.mjs`
  are pure ESM with no Node built-ins, DOM globals, network or callbacks.
  `repository.mjs`, `run-checks.mjs`, `cli.mjs` and `demo.mjs` are Node-only
  adapters.
- **Dependencies**: requires the frozen `ws1-read`, `ws2-define`, `ws3-define`
  contracts plus WS4–WS9. No external runtime dependencies, no build step and
  no package dependency changes.

## Review areas and checks

1. **M0 contract review** — verifies the ADR/WS2/WS3/WS4/M0 wiring documents
   remain present and marked as agreed, that the live contract modules still
   export the reviewed tokens, routes, safety validators, owner review gate and
   disabled asset rules, and that contract sources stay pure ESM siblings.
2. **Original architecture review** — scans package core modules for Node/DOM/
   network imports, allows Node only in adapters, verifies the Worker, legacy
   v1 renderers and publishing pipeline never import design slices, and checks
   the package entry/router and no-workspaces boundaries.
3. **Source license review** — checks root package metadata (private, ESM,
   zero runtime dependencies, reviewed Playwright/axe devDependencies only),
   `package-lock.json` (exact dev-only package set, allowed OSI license
   allowlist, registry and sha512 integrity pins), every package manifest is
   private/zero-dependency/workspace-free, `vendor/launch-and-own-site-editor/LICENSE`
   retains the MIT license, all 10 vendored `LIBS.json` pins and 13 file SHA-256
   hashes match the reviewed manifest and license notices, and
   `skills-lock.json` keeps the single pinned instructions-only skill.
4. **Dependency and security manifest review** — checks `.github/workflows/test.yml`
   keeps SHA-pinned actions, `contents: read`, `persist-credentials: false`, no
   `pull_request_target`, no install step, no secret reference and the existing
   gate commands; verifies Wrangler config, release matrix and migrations are
   unchanged and free of design-slice references; checks the product-only
   `EXPORT-MANIFEST.json` and secret-scans config/manifests.
5. **Asset manifest review** — confirms the generated-site asset pipeline stays
   disabled (`ASSET_RULES.enabled = false`, `admitAssets()` always refuses
   `assets_disabled`), CSP origins are unchanged, and proof output/local-asset
   records are CSS-only local records with only HTML/XML/TXT files.
6. **Unsafe markup scan** — combines WS3 `validateRenderedHtml` and WS2
   `validateScopedCss` with explicit refusals for scripts, embedded/form/media
   tags, event handlers, inline styles, `srcdoc`, `tabindex`, dangerous schemes,
   external assets/links/mailto, HTML comments and CSS injection (`@import`,
   `url()`, `@font-face`, `expression()`, `!important`, keyframes, style close);
   recursively scans source fixtures for unsafe markup/template syntax/secrets.
7. **WS9 proof-site integration** — recomposes both proof sites with the
   reviewed scope keys and origins, validates deterministic output against
   WS2/WS3/WS5/WS9 and frozen `validateExportManifest`, checks all nine shared
   variants, repeated/omitted modules, brand/order distinction, no fabricated
   contact or testimonials, accessibility CSS markers, and binds spec/approval
   digests, page/file hashes and all 15 committed Chromium results/screenshots
   at 375/768/1440 to the current output. Stale evidence is refused.
8. **Required check evidence** — the exact commands that must be run for a
   proof are recorded in `WS10_REQUIRED_CHECK_COMMANDS` and validated for
   identity, exit status, coverage and secrets:
   - `npm test` (full existing suite)
   - `npm run qa:distribution` (distribution gate)
   - `npm --prefix packages/site-spec test` (unit/contract/composition suites)
   - `node --test tests/ws1-read-check.mjs`, `tests/ws2-define-check.mjs`,
     `tests/ws3-define-check.mjs`, `tests/m0-define-wiring-check.mjs`,
     `tests/ws4-design-system-check.mjs`
   - `node --test packages/site-spec/test/ws9-compose/browser-evidence.test.mjs`
     (committed browser evidence verification)
   - optional live Chromium rerun `node packages/site-spec/src/ws9-compose/browser-evidence.mjs`
     when Playwright is installed; otherwise recorded as skipped.

## Owner acceptance of proof and exact commit

Run checks and proof from a clean checkout and keep output files outside the
repository. An explicit commit must match Git HEAD. Version 2 check evidence
and review reports carry that SHA. Proof verification requires both to match
the proof commit. Browser review matches each composed page and viewport once
and verifies the expected screenshot path, byte count and hash.

`buildIntegrationProof({ commit, report })` binds a passing review report and
all required check evidence to a 40-hex commit and computes a canonical SHA-256
`proofDigest`. The proof never marks itself accepted (`status:
"pending-owner-acceptance"`, `canSelfApprove: false`).

A separate owner acceptance record must have exact fields:

```json
{
  "schema": "launch-and-own/ws10-owner-acceptance",
  "version": 1,
  "notice": "WS10 owner acceptance verifies the exact reviewed commit and proof digest only; it is not deployment or live-service acceptance.",
  "reviewer": "<owner name>",
  "role": "<owner role>",
  "decision": "approved",
  "recordedAt": "YYYY-MM-DD",
  "commit": "<exact 40-hex reviewed commit>",
  "proofDigest": "<64-hex proof digest>",
  "notes": "<review notes>"
}
```

`verifyOwnerAcceptance(record, { proof, expectedCommit, expectedProofDigest })`
accepts only `decision: "approved"` with matching exact commit and proof digest,
rejects unknown fields (including callback-like fields without invoking them),
non-approval decisions, stale/substituted commits or proofs, secrets, invalid
dates and failed/missing checks. It writes nothing and performs no provider or
production action.

## CLI, demo and verification

From the repository root:

```sh
# Offline static review (M0, architecture, licenses, manifests, proof sites, markup)
node packages/site-spec/src/ws10-independent/cli.mjs review

# Run the reviewed repository commands and record secret-free digest evidence
node packages/site-spec/src/ws10-independent/cli.mjs checks --out <new-file>

# Build a proof bound to the exact commit (runs required checks unless --checks-file is supplied)
node packages/site-spec/src/ws10-independent/cli.mjs proof --commit <40-hex> --out <new-file>

# Verify a proof and a separate owner acceptance record
node packages/site-spec/src/ws10-independent/cli.mjs verify-proof --proof <file> --commit <40-hex> --digest <64-hex>
node packages/site-spec/src/ws10-independent/cli.mjs verify-acceptance \
  --proof <file> --acceptance <file> --commit <40-hex> --digest <64-hex>

# Deterministic catalog and runnable offline demo
node packages/site-spec/src/ws10-independent/cli.mjs catalog
node packages/site-spec/src/ws10-independent/demo.mjs
node packages/site-spec/src/ws10-independent/demo.mjs --out <new-dir>

# Tests (also discovered by the existing site-spec CI job)
node --test packages/site-spec/test/ws10-independent/*.test.mjs
npm --prefix packages/site-spec test
npm test
npm run qa:distribution
```

The demo and `review` run offline without installing dependencies. `checks`
and `proof` execute the reviewed commands only when explicitly invoked. A
green automated proof/review is independent offline evidence, not owner
acceptance, deployment or live-service acceptance.
