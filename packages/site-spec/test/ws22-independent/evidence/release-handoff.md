# WS22 Release Handoff — M4 Industry Presets, Multi-page Content, Catalog and Visual QA

> WS22 release handoff records an independent integration review and measured loopback performance for the bundled offline demos. Owner release approval, deployment and live-service acceptance remain separate and are not granted by this handoff.

- **Status:** `ready-for-owner-release-review`
- **Self-approved:** `false`
- **Owner release approval required:** `true`
- **Acceptance recorded:** `false`
- **Handoff digest:** `4a96f284696c465e7b30dcf408faf973060ba344995cea4bbd38f911b09655a1`
- **Review digest:** `e414f6b5179564b4730c782fed19fd10ec3b9b2cbaf894e471c841415f20e86d`
- **Matrix digest:** `f9c3e56540bef53d`

## Accepted catalog revision

| Field | Digest / value |
| --- | --- |
| WS17 registry | `91d372772d133fe2024ee94f76375ee9973407e0d7d43d44bf560d294ecef405` |
| WS17 catalog | `5e68de7b08a72a2fad7c626e4cad143c035d0d4406c99c31f3a23ed6b0c355b5` |
| WS20 catalog | `7211be0f6d9916890d470408a940c621ed3ac62a74bd32146696f3684b75da2f` |
| WS20 config | `1d5c38f0d12305f781f6d96435f67e5d591f1e76c1dbdee1c701275ba0cbb32c` |
| WS20 registry | `b30f1500eaf8138607346e2b133d60c674ecc70c3a7fc4dbb5bfb42f2cccebfa` |
| WS20 preview | `116c3040c4d31d9ad1f454b957e0bb7c47a8190e090be065e6be3691597ad5a8` |
| Catalog size | 35 variants / 18 families |
| Bundled examples | `industry-nonprofit`, `industry-home-services`, `industry-wellness-creator`, `industry-professional-services`, `site-multi-page-fieldnote`, `site-single-page-signal` |

## Independent integration review

Reviewer: `ws22-independent-integration-reviewer (automated read-only gate)` (independent: `true`)

| Area | Result | Checks |
| --- | --- | --- |
| Registry consistency and machine-readable catalog (`registry`) | PASS | 3/3 |
| Dependency loading, purity and boundary review (`dependencyLoading`) | PASS | 5/5 |
| License, asset rights and provenance review (`licenseProvenance`) | PASS | 4/4 |
| Theme and scope isolation review (`themeIsolation`) | PASS | 3/3 |
| Repeatability review (`repeatability`) | PASS | 2/2 |
| Deterministic output review (`deterministicOutput`) | PASS | 3/3 |
| Fixture coverage review (`fixtureCoverage`) | PASS | 3/3 |
| WS21 visual and accessibility acceptance gate (`visualAccessibilityGate`) | PASS | 2/2 |
| Measured mobile performance evidence (`performance`) | PASS | 2/2 |

## WS21 visual and accessibility gate

- Accepted status: `accepted`
- Accepted exact revision: `matches measured revision`
- Blockers: 0

## Measured mobile performance

- Targets: mobile Lighthouse performance >= 90, LCP <= 2500 ms, CLS <= 0.1.
- Result: `target-met` · performance digest `e05581a24dc986db459602d524aac2baedee26109d4cf912b24cbe7f6b8f4b68`

| Representative landing page | Lighthouse | LCP | CLS | Bytes | Status |
| --- | --- | --- | --- | --- | --- |
| `industry-nonprofit:index` | 100 | 763.61 ms | 0 | 29575 B | pass |
| `industry-home-services:index` | 100 | 761.77 ms | 0 | 30421 B | pass |
| `industry-wellness-creator:index` | 100 | 759.14 ms | 0 | 28423 B | pass |
| `industry-professional-services:index` | 100 | 755.1 ms | 0 | 29988 B | pass |
| `site-multi-page-fieldnote:home` | 100 | 759.89 ms | 0 | 21072 B | pass |
| `site-single-page-signal:home` | 100 | 759.07 ms | 0 | 30490 B | pass |

No performance exceptions recorded.

## Verified evidence

- `registry`: PASS (3/3)
- `dependencyLoading`: PASS (5/5)
- `licenseProvenance`: PASS (4/4)
- `themeIsolation`: PASS (3/3)
- `repeatability`: PASS (2/2)
- `deterministicOutput`: PASS (3/3)
- `fixtureCoverage`: PASS (3/3)
- `visualAccessibilityGate`: PASS (2/2)
- `performance`: PASS (2/2)

## Limitations and residual risks

- Offline bundled demos only: no production route, Worker import, Wrangler binding, D1 migration or release-matrix entry was added.
- Performance was measured with Lighthouse mobile on a loopback-only static server under simulated throttling, not on production hosting, a CDN or a physical device.
- WS21 visual and axe-core evidence targets WCAG 2.2 AA for the bundled demos and is not WCAG certification, owner acceptance or live-service acceptance.
- Demo assets remain owned CSS-only artwork through the disabled asset pipeline; no third-party license or uploaded media is claimed.
- Contact forms render the honest unavailable notice because no approved submission adapter is attached.
- This handoff is ready for owner release review only: it does not record owner approval, deployment or live-service acceptance.

## Integration steps for the wiring stream

- `packages/site-spec/src/index.mjs` (replace): Re-export the pure WS22 independent review, performance validation and handoff slice from the package source entry point after the existing WS21 export.
- `packages/site-spec/package.json` (replace): Expose the pure WS22 export and scoped CLI script without adding dependencies or workspaces.
- `.github/workflows/test.yml` (none-required): The existing site-spec job runs node --test in packages/site-spec and automatically discovers test/ws22-independent/*.test.mjs.

## Reproduce and verify

```sh
node packages/site-spec/src/ws22-independent/cli.mjs review
node packages/site-spec/src/ws22-independent/cli.mjs verify
node packages/site-spec/src/ws22-independent/cli.mjs gate
node packages/site-spec/test/ws22-independent/performance-qa.mjs
node packages/site-spec/src/ws22-independent/cli.mjs handoff --out <dir>
node --test packages/site-spec/test/ws22-independent/*.test.mjs
npm --prefix packages/site-spec test
npm test
npm run qa:distribution
node packages/site-spec/src/ws22-independent/cli.mjs ci
```

## Owner release checklist

- [ ] Confirm the accepted catalog revision digests match the release target.
- [ ] Confirm the review and performance evidence digests match this handoff.
- [ ] Review the recorded performance conditions, target results and any exceptions.
- [ ] Record a separate owner release approval bound to this exact handoff digest; deployment and live-service acceptance remain separate.
