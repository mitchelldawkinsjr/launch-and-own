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
> metadata are owned by the wiring stream; see `WS21_WIRING_PATCH` for the
> proposed `./ws21` export, `ws21` CLI script and `src/index.mjs` re-export.
> WS21 edits no shared file.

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
    types, and 634 internal links + 64 fragment links resolving to emitted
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

## Current evidence and upstream-owned defects

The committed run is pinned to the measured catalog revision:

- WS20 catalog `9fe6b1933457e19964a05333339ced4e27021010266e29fa702925fe0f5e9b9a`
- WS20 config `8ab9125cd4af1e72681a3249f582b415c27b1b11bafc945786ee43f35a08a230`
- WS20 registry `701ec2f7d5bdef3d1de712e6fa632f94917c34283e96b8682c04545895b407bf`
- WS20 preview `6cea869671ccf3645ba11e0f7a6f79e070b7fad8f49cd46a2bd45e45192caff9`
- Matrix digest `7ef348d150861441`

The matrix passes all offline checks. The 282-audit browser run passes 254
audits and fails 28. A check can fail on the same audit as another, so the
counts below overlap. All are upstream-owned and outside WS21's globs:

1. **Color contrast (15 audits)** — the `cta.split` eyebrow keeps the accent
   color on the inverse band (1.58:1 to 3.28:1, below 4.5:1).
2. **Broken heading words and narrow heading columns (10 audits each)** —
   split layouts collapse the text column at 768/1440 (`hero.split`, about
   split), and `hero.slider` / wellness cards stay side by side at 375.
3. **Catalog index at 375px (1 audit)** — digest strings widen the page to 496px.
4. **Catalog index console error (3 audits)** — `frame-ancestors` in a meta CSP.

The independent review (`evidence/visual-review.json`) is `blocked`, with 5
serious and 10 minor findings. Beyond the items above it found the fieldnote
multi-page header showing both the link list and "Menu", two breadcrumb trails
on its inner pages, and the professional-services demo not matching its
"credential/pricing-first" direction. It saw only still images, variant sheets
have no 768px render, and contrast was judged by eye.

The paths needing changes are in `.seos/scope-gap.json`.

Because these files are outside the WS21 scope globs, WS21 does **not** edit
them and records `.seos/scope-gap.json` with the required upstream paths. The
acceptance gate therefore reports `acceptedStatus: "blocked"` and
`acceptedCatalogRevision: null` until those upstream fixes land and the QA run
is re-executed; no unsupported acceptance or certification claim is made.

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
