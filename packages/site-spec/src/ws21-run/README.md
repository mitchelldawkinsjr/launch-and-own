# WS21 — Continuous QA, browser evidence and independent visual review

Offline and local-browser QA slice for milestone M4 (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work
thread [#382](https://github.com/mitchelldawkinsjr/launch-and-own/issues/382)).
It exercises the live WS17/WS18/WS19/WS20 entries and the exact WS20 local
preview bundle with module/route/asset/negative-schema checks, real-browser
Playwright audits at 375/768/1440, keyboard and reduced-motion checks,
axe-core WCAG 2.2 AA automated checks, screenshots, contact sheets, an
independent visual reviewer record and a digest-bound acceptance gate.

> Scope note: owned globs are `packages/site-spec/src/ws21-run/**` and
> `packages/site-spec/test/ws21-run/**`. Shared entry points and package
> metadata are owned by the wiring stream; `WS21_WIRING_PATCH` was applied in
> [docs/M4_WEBSITE_WIRING.md](../../../../docs/M4_WEBSITE_WIRING.md) (`./ws21`
> export, `ws21` CLI script and `src/index.mjs` re-export). WS21 itself edited no
> shared wiring file; evidence-backed visual fixes are recorded above.

**No certification claim:** axe-core and the manual keyboard/reduced-motion/
visual checks target WCAG 2.2 AA for the bundled offline demos. They do not
constitute WCAG certification, owner acceptance, deployment or live-service
acceptance.

## What it runs

- **Offline QA matrix** (`buildWs21Matrix()`): pins the exact measured WS20
  catalog revision (`ws20CatalogDigest`, config, registry, preview digests and
  the WS17 registry/catalog revision), and verifies:
  - **Module**: 35 variants / 18 families / 70 preset fixture cases in the
    WS17 order, each with version 1 contract/descriptor/schema and both
    `fieldnote`/`signal` isolated previews.
  - **Route**: 6 bundled examples / 23 pages / 23 routes, exact page-file
    digests, single-page `/` only, multi-page WS19 diagram with all seven page
    types, and 588 internal links + 64 fragment links resolving to emitted
    files/anchors with no external or scheme hrefs.
  - **Asset**: 108 preview files, 94 HTML files scanned for scripts, active/
    remote elements, `src`, inline styles/events, `javascript:`, `url(`,
    `@import` and remote resource attributes; 92 owned CSS-only artwork frames
    with recomputed artwork digest, no licensing claims and `.example` demo
    emails only.
  - **Negative schema**: 12 real-entry-point refusals (`validateWs18Spec`,
    `composeWs18Site` with renderer callback not called, `validateWs19Spec`,
    `validateWs19RoutePlan`, `validateWs20SiteInput`,
    `validateWs20PreviewBundle`) for branding contrast, unsupported media
    rights, unknown keys, script injection, unsafe slugs, tampered route plans
    and stale/tampered preview digests, plus an unknown-option callback guard
    that throws before invoking callbacks.
- **Real browser audit** (`test/ws21-run/browser-qa.mjs`): serves the exact 108-file WS20
  preview from a loopback-only temporary directory and drives Chromium across
  94 HTML targets (23 example pages, 70 isolated module previews and the
  catalog index) × 3 viewports (375×900, 768×1024, 1440×1000) = **282 audits**.
  Every audit checks HTTP status, no horizontal overflow, no console/page/
  request/external errors, landmarks, one `h1`, responsive navigation/current
  page state, accessible primary CTA, keyboard skip link + visible focus rings
  + native summary toggling, reduced-motion computed durations/animations, and
  axe-core `wcag2a,wcag2aa,wcag21a,wcag21aa,wcag22aa` rules. It captures
  full-page screenshots, contact sheets and a deterministic JSON report.
- **Independent visual review** (`evidence/visual-review.json`): recorded by a
  separate vision-capable reviewer identity, bound to the exact contact-sheet
  digests and catalog revision, with per-example direction comparison and
  per-variant verdicts for all 35 variants. The validator requires an
  independent reviewer, vision capability, all 6 examples + 35 variants,
  approved-direction comparison for the four industry demos, and no open
  serious findings for acceptance.
- **Existing/new CI recording** (`run-checks.mjs`, run from a clean checkout): runs the existing WS18–WS20
  suites, the WS21 suite, site-spec `start`/`test`, root `npm test`,
  `qa:distribution`, onboarding preflight and worker syntax check, and records
  exact commands, exit codes, durations and output tails with the pinned
  catalog revision.

## Commands

```sh
# Pure matrix (no installed dependencies needed)
node packages/site-spec/src/ws21-run/cli.mjs matrix
node packages/site-spec/src/ws21-run/cli.mjs matrix --json

# Verify committed evidence + independent review + acceptance gate
node packages/site-spec/src/ws21-run/cli.mjs verify
node packages/site-spec/src/ws21-run/cli.mjs gate
node --test packages/site-spec/test/ws21-run/*.test.mjs
npm --prefix packages/site-spec test

# Full browser evidence (requires npm ci + npx playwright install chromium)
node packages/site-spec/test/ws21-run/browser-qa.mjs
node packages/site-spec/src/ws21-run/cli.mjs browser
WS21_LIVE_BROWSER=1 node --test packages/site-spec/test/ws21-run/browser-live.test.mjs

# Record applicable existing/new CI suites
node packages/site-spec/src/ws21-run/cli.mjs ci
```

The browser runner retains curated repository evidence by default: all 13
contact sheets (every example page at 375/768/1440 and every variant preset at
375/1440), all retained example home-page full screenshots at 375/768/1440 and
the 375px catalog index screenshot; `--keep-all-screenshots` keeps all 282
full-page screenshots. `--no-screenshots` skips screenshot/contact-sheet
capture for fast local runs.

## Current evidence and resolved upstream defects

The committed run is pinned to the measured catalog revision:

- WS20 catalog `7211be0f6d9916890d470408a940c621ed3ac62a74bd32146696f3684b75da2f`
- WS20 config `1d5c38f0d12305f781f6d96435f67e5d591f1e76c1dbdee1c701275ba0cbb32c`
- WS20 registry `b30f1500eaf8138607346e2b133d60c674ecc70c3a7fc4dbb5bfb42f2cccebfa`
- WS20 preview `116c3040c4d31d9ad1f454b957e0bb7c47a8190e090be065e6be3691597ad5a8`
- Matrix digest `f9c3e56540bef53d`

The matrix passes all offline checks. The 282-audit browser run passes all
282 audits (0 failed, 0 axe-core WCAG 2.2 AA violations) and the independent
visual review is `accepted` with all six examples, all 35 variants and all four
approved industry directions matched. The defects that the earlier blocked
run recorded were fixed in the owning source files and re-verified:

1. **Color contrast** — the `cta.split` eyebrow on the inverse band now uses
   the inverse text token in `design-system/styles.mjs`.
2. **Broken heading words and narrow heading columns** — split sections keep
   their outer section single-column while the nested `.lo-columns` grid
   widens at 720/1024, and `hero.slider` mobile slides stay single-column.
3. **Catalog index at 375px** — the module catalog table becomes stacked
   labelled rows on narrow screens; digest strings wrap without widening the
   page.
4. **Catalog index console error** — `frame-ancestors` is omitted from the
   meta CSP (it stays enforced as the loopback server's HTTP header).
5. **Independent review findings** — fieldnote inner pages use one breadcrumb
   trail and a single classic header nav, the professional-services demo leads
   with credentials and pricing, `projects.progress-cards` uses readable state
   labels instead of glyph markers, vertical rhythm/action spacing and CSS-only
   art panel contrast were improved.

The paths changed are within the WS21 scope globs or the upstream files the
coordinator assigned for fixing these evidence-backed defects.

**No certification claim:** the accessibility evidence is automated axe-core
plus manual keyboard/reduced-motion/overflow checks and visual review for the
bundled offline demos. It is not WCAG certification, owner acceptance,
deployment or live-service acceptance.

## Pure API

- `buildWs21Matrix()`, `formatWs21MatrixSummary(matrix)`
- `validateWs21BrowserReport(report, { expectedCatalogRevision?, expectedMatrixDigest? })`
- `validateWs21VisualReview(review, { report?, expectedCatalogRevision?, expectedMatrixDigest? })`
- `evaluateWs21Acceptance({ matrix, report, review })`
- `WS21_CONTRACT`, `WS21_ACCESSIBILITY_TARGET`, `WS21_VIEWPORTS`,
  `WS21_AXE_TAGS`, `WS21_CHECKS`, `WS21_REQUIRED_NEGATIVE_CASES`,
  `WS21_WIRING_PATCH`, `WS21_CI_INTEGRATION`

Validators return frozen structured results and throw `TypeError` for unknown
option keys before doing work; stale, substituted or tampered evidence is
refused without invoking callbacks.
