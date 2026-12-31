// WS21 continuous QA / visual acceptance slice entry point (M4 hub #313).
//
// Pure ESM core: contract, offline QA matrix and evidence/review validators.
// Node-only adapters are ./cli.mjs and ./run-checks.mjs; the browser runner is test/ws21-run/browser-qa.mjs.
// Consumers import this slice directly or re-export it after the wiring
// stream applies WS21_WIRING_PATCH.

export {
  WS21_SCHEMA,
  WS21_VERSION,
  WS21_MATRIX_SCHEMA,
  WS21_MATRIX_VERSION,
  WS21_BROWSER_SCHEMA,
  WS21_BROWSER_VERSION,
  WS21_REVIEW_SCHEMA,
  WS21_REVIEW_VERSION,
  WS21_VALIDATION_SCHEMA,
  WS21_VALIDATION_VERSION,
  WS21_CI_SCHEMA,
  WS21_CI_VERSION,
  WS21_CLI_SCHEMA,
  WS21_CLI_VERSION,
  WS21_NOTICE,
  WS21_VIEWPORTS,
  WS21_AXE_TAGS,
  WS21_ACCESSIBILITY_TARGET,
  WS21_BUNDLED_EXAMPLE_IDS,
  WS21_INDUSTRY_DIRECTIONS,
  WS21_LIMITS,
  WS21_CHECKS,
  WS21_REQUIRED_NEGATIVE_CASES,
  WS21_CONTRACT,
  WS21_DEPENDENCIES,
  WS21_WIRING_PATCH,
  WS21_CI_INTEGRATION
} from './contract.mjs';

export {
  buildWs21Matrix,
  formatWs21MatrixSummary
} from './matrix.mjs';

export {
  validateWs21BrowserReport,
  validateWs21VisualReview,
  evaluateWs21Acceptance
} from './review.mjs';

export {
  digestText
} from './shared.mjs';
