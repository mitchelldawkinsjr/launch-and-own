// WS22 independent integration review, performance evidence and release handoff
// slice entry point (M4 hub #313, work thread #383).
//
// Pure ESM core: contract, performance evidence validator, integration review
// engine and release handoff. Node-only adapters are ./cli.mjs and
// ./run-checks.mjs; the measurement runner is
// test/ws22-independent/performance-qa.mjs. Consumers import this slice
// directly or re-export it after the wiring stream applies WS22_WIRING_PATCH.

export {
  WS22_SCHEMA,
  WS22_VERSION,
  WS22_REVIEW_SCHEMA,
  WS22_REVIEW_VERSION,
  WS22_PERFORMANCE_SCHEMA,
  WS22_PERFORMANCE_VERSION,
  WS22_HANDOFF_SCHEMA,
  WS22_HANDOFF_VERSION,
  WS22_VALIDATION_SCHEMA,
  WS22_VALIDATION_VERSION,
  WS22_CI_SCHEMA,
  WS22_CI_VERSION,
  WS22_CLI_SCHEMA,
  WS22_CLI_VERSION,
  WS22_NOTICE,
  WS22_HANDOFF_NOTICE,
  WS22_REVIEWER,
  WS22_REVIEW_AREAS,
  WS22_REVIEW_AREA_IDS,
  WS22_REPRESENTATIVE_LANDING_PAGES,
  WS22_PERFORMANCE_TARGETS,
  WS22_PERFORMANCE_CONDITIONS_POLICY,
  WS22_LIMITS,
  WS22_CONTRACT,
  WS22_DEPENDENCIES,
  WS22_WIRING_PATCH,
  WS22_CI_INTEGRATION
} from './contract.mjs';

export {
  digestText
} from './shared.mjs';

export {
  buildWs22LandingPages,
  summarizePerformanceRuns,
  computePerformanceChecks,
  computePerformanceExceptions,
  buildWs22PerformanceSummary,
  computeWs22PerformanceDigest,
  validateWs22PerformanceReport,
  formatWs22PerformanceSummary
} from './performance.mjs';

export {
  evaluateRegistryArea,
  evaluateDependencyArea,
  evaluateLicenseProvenanceArea,
  evaluateThemeIsolationArea,
  evaluateRepeatabilityArea,
  evaluateDeterministicOutputArea,
  evaluateFixtureCoverageArea,
  evaluateWs21Gate,
  evaluatePerformanceArea,
  computeWs22ReviewDigest,
  buildWs22Review,
  validateWs22ReviewReport,
  formatWs22ReviewSummary
} from './review.mjs';

export {
  WS22_HANDOFF_LIMITATIONS,
  WS22_HANDOFF_COMMANDS,
  computeWs22HandoffDigest,
  buildWs22ReleaseHandoff,
  validateWs22ReleaseHandoff,
  renderWs22ReleaseHandoffMarkdown
} from './handoff.mjs';
