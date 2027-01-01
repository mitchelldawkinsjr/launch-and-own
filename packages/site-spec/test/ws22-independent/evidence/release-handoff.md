# WS22 Release Handoff — M4 Industry Presets, Multi-page Content, Catalog and Visual QA

> WS22 release handoff records an independent integration review and measured loopback performance for the bundled offline demos. Owner release approval, deployment and live-service acceptance remain separate and are not granted by this handoff.

- **Status:** `ready-for-owner-release-review`
- **Self-approved:** `false`
- **Owner release approval required:** `true`
- **Acceptance recorded:** `false`
- **Handoff digest:** `eb0e426fb220fff0c53141035f1e7653de2172c3b392463d543c888618cee9bf`
- **Review digest:** `ddae3aa093a71d6af659c23f498d579f422c655d31d2fd7a8b2cb8f143240baa`
- **Matrix digest:** `6a0892c1e91fb301`

## Accepted catalog revision

| Field | Digest / value |
| --- | --- |
| WS17 registry | `91d372772d133fe2024ee94f76375ee9973407e0d7d43d44bf560d294ecef405` |
| WS17 catalog | `5e68de7b08a72a2fad7c626e4cad143c035d0d4406c99c31f3a23ed6b0c355b5` |
| WS20 catalog | `44e0443fbffcc6bb358b1551db6178e3fb71226c6b60ae1980413b81cf37d2ef` |
| WS20 config | `d45018649932e1b835f026f5b6b0eec7530007c0fedaa2fcb33eb5463c98e1a4` |
| WS20 registry | `979d9d8d25b8e86ef97b27d23e9985e111cfe085aa54143f8e14f492000496c5` |
| WS20 preview | `21273dbe60e280df536b94b9696461ecd90ebe9c74caf0e9f984168f5de67793` |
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
- Result: `target-met` · performance digest `d0913b06dace8d08e72e2d588f305f028e4fd14655c94b719fb89be1da089088`

| Representative landing page | Lighthouse | LCP | CLS | Bytes | Status |
| --- | --- | --- | --- | --- | --- |
| `industry-nonprofit:index` | 100 | 771.46 ms | 0 | 28938 B | pass |
| `industry-home-services:index` | 100 | 756.75 ms | 0 | 29476 B | pass |
| `industry-wellness-creator:index` | 100 | 757.19 ms | 0 | 28331 B | pass |
| `industry-professional-services:index` | 100 | 752.84 ms | 0 | 29591 B | pass |
| `site-multi-page-fieldnote:home` | 100 | 784.66 ms | 0 | 20758 B | pass |
| `site-single-page-signal:home` | 100 | 764.7 ms | 0 | 29825 B | pass |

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
