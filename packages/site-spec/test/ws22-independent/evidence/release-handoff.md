# WS22 Release Handoff — M4 Industry Presets, Multi-page Content, Catalog and Visual QA

> WS22 release handoff records an independent integration review and measured loopback performance for the bundled offline demos. Owner release approval, deployment and live-service acceptance remain separate and are not granted by this handoff.

- **Status:** `ready-for-owner-release-review`
- **Self-approved:** `false`
- **Owner release approval required:** `true`
- **Acceptance recorded:** `false`
- **Handoff digest:** `c7debb7c961c0a0d9721d2e30ecef35697565505068bbfcc8b0a55ac84796647`
- **Review digest:** `6db5293d854a67f5dbdf513c798d96240e897a198ebea97758aa2cc661e1ab8d`
- **Matrix digest:** `3e3ed30a22d0efb4`

## Accepted catalog revision

| Field | Digest / value |
| --- | --- |
| WS17 registry | `91d372772d133fe2024ee94f76375ee9973407e0d7d43d44bf560d294ecef405` |
| WS17 catalog | `c37734d1c4f57d90a243399f16d86c6947081829beacc666024439e6a959ef8f` |
| WS20 catalog | `4d5fe5feaaaf9d1639fc24f7620fd047b96e2627ed4a320c3c0908da2e5e5561` |
| WS20 config | `4beee2bd9335af94f3f471aa26d5af427dfd8257d73271c0ea691d0643b9c22f` |
| WS20 registry | `7149afbbeae011fe5e60368ec5e54e8220b85bc1f44b0d89d8182eb4ed89b0e9` |
| WS20 preview | `fe61f066b6c3ab38013f4b6ebe9fba5527a8f5ea0fa1a34c0cfe690a838f7273` |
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
- Result: `target-met` · performance digest `17517103e78818538c2b7528a7e6d8361d930fffb0dd2a7b201141d477e1fd40`

| Representative landing page | Lighthouse | LCP | CLS | Bytes | Status |
| --- | --- | --- | --- | --- | --- |
| `industry-nonprofit:index` | 100 | 782.76 ms | 0 | 29867 B | pass |
| `industry-home-services:index` | 100 | 756.93 ms | 0 | 30321 B | pass |
| `industry-wellness-creator:index` | 100 | 756.78 ms | 0 | 28310 B | pass |
| `industry-professional-services:index` | 100 | 753.66 ms | 0 | 31300 B | pass |
| `site-multi-page-fieldnote:home` | 100 | 756.83 ms | 0 | 21363 B | pass |
| `site-single-page-signal:home` | 100 | 756.67 ms | 0 | 29698 B | pass |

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
