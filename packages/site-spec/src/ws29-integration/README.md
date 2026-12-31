# WS29 — Integration QA coverage for vertical presets, routes, output integrity and backwards compatibility

Offline integration QA slice for M6 (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313)), depended
on by WS30/M6. It executes the live M4/M5 entries end to end over the real
bundled fixtures and proves the four vertical presets, one-page/multi-page
routes, repeated modules, links, scoped CSS, responsive/keyboard markup,
preview/export SHA manifest integrity, a clean-environment standalone build,
malformed config/asset/ZIP/URL and stale-approval refusals, and that nothing
claims a functional unauthenticated checkout or form send.

Owned globs: `packages/site-spec/src/ws29-integration/**`,
`packages/site-spec/test/ws29-integration/**` and `tests/ws29-browser.spec.mjs`. Source files use `.js` ESM for the
same frozen WS22 source-count reason as WS23–WS28; `WS29_WIRING_PATCH` in
[`contract.js`](./contract.js) is proposed for the wiring stream. This slice
edits no shared file, package manifest, Worker, Wrangler config, route, D1
migration, release matrix or existing M4/M5 entry.

**No production or certification claim:** WS29 performs no deployment,
publication, provider call, form send, Worker creation or owner acceptance. The
harness itself launches no browser; the browser spec below covers
keyboard and overflow behavior on the generated pages.

## What it runs

`runWs29Integration()` composes and checks 15 groups (all must pass):

| Group | Live surfaces exercised | Proof |
| --- | --- | --- |
| `vertical-presets` | `ws18-industry` + all four bundled fixtures | spec/render/export-manifest validation, exact layout/page/route counts, file SHA-256/bytes, catalog of four presets |
| `route-layouts` | `ws19-multi` one-page and multi-page fixtures | exact 9-route/11-file multi-page and 1-route/3-file single-page output, exact preview verification, export manifest, SEO origin/sitemap/robots |
| `repeated-modules` | WS18 + derived repeated FAQ variant + WS19 fixtures | same-page repeat (WS19 `faq.accordion` twice; WS18 derived nonprofit variant) and across-page/preset repeats (`pricing.plan-grid`, `page-introduction.breadcrumb-banner`, etc.) with distinct deterministic instance IDs/anchors present in HTML |
| `links` | every WS18/WS19 page | every `<a href>` resolves to an emitted route/file, local anchor id or validated `.example` mailto; no external schemes, phone links, query strings or traversal |
| `scoped-css` | every WS18/WS19 page | frozen WS2 `validateScopedCss` with the resolved brand token map; responsive rules at 640/720/1024px, `:focus-visible`, touch target and `prefers-reduced-motion`; no `url()`/`@import` |
| `responsive-keyboard-a11y` | every WS18/WS19 page | doctype/lang/viewport/CSP, one `<main id="main">`/header/footer/skip link, one `h1`, labelled nav, native `details`/`summary` Menu for centered/overlay navigation, `aria-current="page"` multi-page, no scripts/images/forms/inline handlers/positive tabindex |
| `preview-export-manifests` | `ws25-approved` sample brief → `ws26-deterministic` preview → `ws27-standalone` export | preview manifest files, exact preview verification, standalone verification, preview/export file content+SHA equality, matching `specDigest`/`planDigest`/`previewDigest`/`manifestDigest`/`contentHash`/`buildHash`/`identityDigest`, static archive entries, written preview/export directories, existing `extractWebsiteZip` round-trip |
| `clean-environment-build` | WS27 clean build | fresh temp directory source extraction, minimal environment (`PATH` only), `node build.mjs --out dist` + `node build.mjs --check`, byte-exact static files, no network/central service, rebuild from written export directory |
| `malformed-config` | WS23 adapter, WS25 brief adapter, WS26 generation, WS28 config | wrong schema/imported-ZIP conversion/imported-ZIP source, invalid theme, callback non-invocation, malformed/refused provider, invalid limits/consent, disabled host |
| `malformed-asset` | WS27 output/source validation, WS18 validation | unlisted/binary asset, duplicate/path traversal, forbidden remote markup, secrets, customer data, missing/extra/tampered engine source, branding contrast, invalid media rights |
| `malformed-url` | WS28/WS3 config, WS27 output scan, WS26 forged spec, WS18 validation | non-HTTPS/non-workers worker URL, invalid sitekey, javascript/entity-obfuscated/protocol-relative/external links, CSS `url()`/`@import`, forged spec scheme content, unsafe field/contact URL |
| `malformed-zip` | WS27 reader/writer, existing `onboarding/website-zip.mjs`, WS27 clean build | corrupt/truncated/CRC-tampered archive, traversal/duplicate/hidden paths, existing ZIP extractor refusals, substituted static archive, tampered source engine and build config |
| `stale-approval` | WS26/WS27 approved export over WS24/WS23 gate | one successful exact-approval sink call each; stale approval digest/report hash/revision, missing decision, wrong owner/tenant, unauthenticated, substituted report, tampered preview/manifest/files, disabled config and callback refusals all leave the sink uncalled |
| `no-checkout-or-form-claims` | WS18/WS19/WS26/WS27 pages and WS28 contact states | static pages have no `<form>`/inputs/buttons and no checkout/send claims; honest pricing note allowed; WS28 unconfigured/demo render no form; configured idle renders no success; mock acceptance is `submitted`/`verified:false`/`simulated:true`/`providerCalled:false`/`externalSend:false`; serialized "verified" and wrong evidence refused; fetch-call guard stays 0 |
| `backwards-compatibility` | legacy `site/render-site.mjs`, WS25 manual brief, WS23 default-disabled adapter, WS28 unconfigured default, WS27 ZIP staging/publication shape, WS17/WS5 registries, repeated recomposition | deterministic recompose for WS18/WS19 and the M5 pipeline, legacy renderer deterministic and form-free without an approved attachment, no checkout/payment registry ids, staging/publication shapes preserved |

The report records per-check evidence, all negative observations, the compared
manifest hashes, source/static archive SHA-256s, clean-build commands/output
hashes and honest limitations. Any failed check or negative probe exits 1.

## API

Pure ESM (`index.js`, no Node built-ins adapters re-exported):

- `WS29_CONTRACT`, `WS29_SCOPE`, `WS29_VERTICAL_PRESETS`,
  `WS29_REPEATED_PRESET`, `WS29_ROUTE_FIXTURES`, `WS29_M5_FIXTURES`,
  `WS29_GROUP_IDS`, `WS29_WIRING_PATCH`, `WS29_CI_INTEGRATION`.
- `scanForUnsupportedClaims(html, options)`, `auditScopedCssHtml`,
  `auditMarkupA11y`, `auditLinks`, `auditIndustryPreset`, `auditRouteBundle`,
  `auditPreviewExportIntegrity`, `auditContactClaims`, `runNegativeChecks`.

Node-only:

- [`runner.js`](./runner.js) — `runWs29Integration({ root?, keep? })` and
  `formatWs29ReportSummary(report)`; reads fixtures, uses brand-new temp
  directories, invokes the WS27 clean build and removes temp by default.
- [`cli.js`](./cli.js) — offline CLI, JSON stdout or `--summary`/`demo` text.

## Commands

```sh
# Full integration QA report as JSON (exit 0 only when everything passes)
node packages/site-spec/src/ws29-integration/cli.js run

# Human summary
node packages/site-spec/src/ws29-integration/cli.js demo
node packages/site-spec/src/ws29-integration/cli.js run --summary

# Scoped suite
node --test packages/site-spec/test/ws29-integration/*.test.mjs

# Package and repository regression
npm --prefix packages/site-spec test
npm test
```

## Real-browser keyboard and layout check

```sh
# From the repository root
npm ci && npx playwright install chromium
npx playwright test tests/ws29-browser.spec.mjs
```

At 375 and 1440px, every generated WS18/WS19 page must have no horizontal
overflow, take the skip link as the first Tab stop and continue from `main` after
Enter, and expose its navigation to Tab. On mobile disclosure shells, Enter must
open and close Menu. Inert-header and overflow copies must fail. The spec runs in
the onboarding browser workflow (`npm run test:browser`); the dependency-free
`site-spec` job runs only the static `inert` refusal.

## Wiring proposal

`WS29_WIRING_PATCH` in [`contract.js`](./contract.js) records the shared edits
for the wiring stream: re-export `./ws29-integration/index.js` from
`packages/site-spec/src/index.mjs`, add the `./ws29` package export and `ws29`
CLI script in `packages/site-spec/package.json`, extend the proposed `.js`
allowlist in `packages/site-spec/src/ws10-independent/review.mjs`, add the M6
wiring record and root wiring check, and rely on the existing site-spec CI job
to auto-discover `packages/site-spec/test/ws29-integration/*.test.mjs` without
dependency, workflow, Worker, Wrangler or migration changes.

## Limitations

- The browser check is Chromium only and runs no axe-core audit; the
  harness report itself asserts markup/CSS contracts only.
- The clean-environment build is a local temp-directory build with a minimal
  environment, not a hosted CI rerun or independent customer acceptance.
- A green offline run is not owner approval, WS30 adversarial review, deployment,
  publication or live-service acceptance.
