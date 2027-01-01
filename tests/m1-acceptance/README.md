# M1 design-cleanup acceptance tests (workstream E, hub #433)

Verification-first acceptance tests for milestone M1. All acceptance tests are
currently marked skipped (`test.skip`) so repository checks stay green; feature
streams (WS33–WS36) remove the skip marker as they implement.

- `fixtures.mjs` — shared fixtures and builders: the six bundled samples composed
  through the public WS20 `composeWs20Preview()` entry, all rendered sample pages,
  viewports 375/768/1440, the engine-wording detector (`findM1EngineWording`,
  `auditM1PreviewForEngineWording`), generated detector probe cases, a loopback
  preview server that serves every composed file (including any shared local
  stylesheet), and the browser alignment/wording evaluators.
- `../m1-acceptance.test.mjs` — Node acceptance tests `AC-001` (no engine wording in
  any of the six samples) and `AC-002` (`npm --prefix packages/site-spec test`
  passes).
- `browser.spec.mjs` — Playwright `AC-001` checks at 375, 768 and 1440px: every
  sample page renders without engine wording, captures a full-page screenshot
  attachment and keeps every section and page title on the same container edges.
- `evaluators.spec.mjs` — unskipped Playwright regressions for the two browser
  evaluators (wrapped or unmeasurable sections, engine phrases, customer copy).
- `../m1-acceptance-check.mjs` — unskipped harness check wired into root
  `npm test` (`tests/*-check.mjs`) that verifies the fixtures, detector negative
  controls, preview server and skipped acceptance suite stay green.

Commands:

```sh
node --test tests/m1-acceptance.test.mjs
node --test tests/m1-acceptance-check.mjs
npx playwright test tests/m1-acceptance/browser.spec.mjs
```
