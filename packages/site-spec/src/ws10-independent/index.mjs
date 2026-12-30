// WS10 independent integration review entry point (M2 hub #313, work thread
// #336). Pure ESM core; Node-only adapters are ./cli.mjs, ./demo.mjs,
// ./repository.mjs and ./run-checks.mjs.

export {
  WS10_SCHEMA,
  WS10_VERSION,
  WS10_REVIEW_REPORT_SCHEMA,
  WS10_REVIEW_REPORT_VERSION,
  WS10_CHECK_EVIDENCE_SCHEMA,
  WS10_CHECK_EVIDENCE_VERSION,
  WS10_PROOF_SCHEMA,
  WS10_PROOF_VERSION,
  WS10_OWNER_ACCEPTANCE_SCHEMA,
  WS10_OWNER_ACCEPTANCE_VERSION,
  WS10_CATALOG_SCHEMA,
  WS10_CATALOG_VERSION,
  WS10_CLI_SCHEMA,
  WS10_CLI_VERSION,
  WS10_DEMO_SCHEMA,
  WS10_DEMO_VERSION,
  WS10_HUB_ISSUE,
  WS10_WORK_THREAD,
  WS10_REPOSITORY,
  WS10_REVIEW_DATE,
  WS10_PROOF_NOTICE,
  WS10_ACCEPTANCE_NOTICE,
  WS10_OWNER_ACCEPTANCE_CONTRACT,
  WS10_REQUIRED_CHECK_COMMANDS,
  WS10_REQUIRED_CHECK_IDS,
  WS10_CHECK_COMMAND_IDS,
  WS10_CHECK_BY_ID,
  WS10_REQUIRED_PATHS,
  WS10_FORBIDDEN_PATHS,
  WS10_PROOF_SPECS,
  WS10_VIEWPORTS,
  WS10_REVIEWED_LICENSES,
  WS10_SECURITY_POLICY,
  WS10_REVIEW_AREAS,
  WS10_CONTRACT,
  WS10_DEPENDENCIES,
  WS10_WIRING_PATCH,
  WS10_CI_INTEGRATION
} from './contract.mjs';

export {
  WS10_CHECKS_CONTRACT,
  buildCheckEvidence,
  summarizeCheckEvidence,
  validateCheckEvidence
} from './checks.mjs';

export {
  WS10_UNSAFE_HTML_RULES,
  WS10_UNSAFE_CSS_RULES,
  scanFixtureMarkup,
  scanNonHtmlArtifact,
  scanUnsafeMarkup
} from './markup.mjs';

export {
  evaluateAssetManifestReview,
  evaluateDependencySecurityReview,
  evaluateLicenseReview
} from './licenses.mjs';

export {
  buildReviewReport,
  evaluateArchitectureReview,
  evaluateM0ContractReview,
  evaluateProofSites,
  sectionCounts
} from './review.mjs';

export {
  Ws10ProofError,
  buildIntegrationProof,
  buildOwnerAcceptanceRequirements,
  computeProofDigest,
  validateIntegrationProof,
  verifyOwnerAcceptance
} from './acceptance.mjs';

export { buildWs10Catalog } from './catalog.mjs';
