# WS22 Release Handoff — M4 Industry Presets, Multi-page Content, Catalog and Visual QA

> WS22 release handoff records an independent integration review and measured loopback performance for the bundled offline demos. Owner release approval, deployment and live-service acceptance remain separate and are not granted by this handoff.

- **Status:** `ready-for-owner-release-review`
- **Self-approved:** `false`
- **Owner release approval required:** `true`
- **Acceptance recorded:** `false`
- **Handoff digest:** `b89012c42cbe88b3636fe8fface4d724213dac3e441a4548e10f1f623e831f48`
- **Review digest:** `70f1a3bafd06e227ede797bf00e3295abb0b54ecd805f397c90455b2eec458fc`
- **Matrix digest:** `b1bee8b5e968b2bb`

## Accepted catalog revision

| Field | Digest / value |
| --- | --- |
| WS17 registry | `91d372772d133fe2024ee94f76375ee9973407e0d7d43d44bf560d294ecef405` |
| WS17 catalog | `5e68de7b08a72a2fad7c626e4cad143c035d0d4406c99c31f3a23ed6b0c355b5` |
| WS20 catalog | `91b9a449403e45eb244dbf74ded8098994a0c11eba41d81b377201c0375d487c` |
| WS20 config | `4337890a9f333d33ebbdd253bfeec514ad460928fed710259c01904abb4f8dbc` |
| WS20 registry | `18fd91e5f55c489480be690176d68ce4d6552583917f22335fd6917b436ecb20` |
| WS20 preview | `60ce5c836d867ea55e90b2bda1d6db55dae0dc253501386aa17026e37900d1f2` |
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
- Result: `target-met` · performance digest `526a0eb7106249abb2480c807e1a7b8a49f7765822899eda9ebe1e991c5b15fe`

| Representative landing page | Lighthouse | LCP | CLS | Bytes | Status |
| --- | --- | --- | --- | --- | --- |
| `industry-nonprofit:index` | 100 | 758.4 ms | 0 | 30470 B | pass |
| `industry-home-services:index` | 100 | 757.84 ms | 0 | 30554 B | pass |
| `industry-wellness-creator:index` | 100 | 756.69 ms | 0 | 29932 B | pass |
| `industry-professional-services:index` | 100 | 764.33 ms | 0 | 30762 B | pass |
| `site-multi-page-fieldnote:home` | 100 | 763.63 ms | 0 | 22959 B | pass |
| `site-single-page-signal:home` | 100 | 756.72 ms | 0 | 31294 B | pass |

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
