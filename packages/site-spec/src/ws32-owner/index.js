// WS32 owner acceptance gate slice entry point (M6 hub #313, work thread #421).
//
// Pure ESM core: contract, original-design review, customer ownership
// confirmation, rollback confirmation, review/decision/record builders and
// validators, release issue draft builder and deterministic Markdown renderer.
// Node-only adapters live in ./runner.js, ./recorder.js, ./verify.js and
// ./cli.js and are intentionally excluded from this pure re-export.

export {
  WS32_SCHEMA,
  WS32_VERSION,
  WS32_REVIEW_SCHEMA,
  WS32_REVIEW_VERSION,
  WS32_DESIGN_REVIEW_SCHEMA,
  WS32_DESIGN_REVIEW_VERSION,
  WS32_OWNERSHIP_SCHEMA,
  WS32_OWNERSHIP_VERSION,
  WS32_ROLLBACK_REVIEW_SCHEMA,
  WS32_ROLLBACK_REVIEW_VERSION,
  WS32_OWNER_DECISION_SCHEMA,
  WS32_OWNER_DECISION_VERSION,
  WS32_DECISION_RECORD_SCHEMA,
  WS32_DECISION_RECORD_VERSION,
  WS32_RELEASE_ISSUE_SCHEMA,
  WS32_RELEASE_ISSUE_VERSION,
  WS32_VALIDATION_SCHEMA,
  WS32_VALIDATION_VERSION,
  WS32_CLI_SCHEMA,
  WS32_CLI_VERSION,
  WS32_RECORD_WRITE_SCHEMA,
  WS32_RECORD_WRITE_VERSION,
  WS32_WIRING_PATCH_SCHEMA,
  WS32_WIRING_PATCH_VERSION,
  WS32_NOTICE,
  WS32_DECISION_NOTICE,
  WS32_RECORD_NOTICE,
  WS32_APPROVED_SCOPE,
  WS32_DECISION_SCOPE,
  WS32_HUB_ISSUE,
  WS32_WORK_THREAD,
  WS32_REPOSITORY,
  WS32_RELEASE_MATRIX_PATH,
  WS32_WS31_HANDOFF_DOC,
  WS32_SCOPE,
  WS32_DEPENDENCIES,
  WS32_LIMITS,
  WS32_ERROR_CODES,
  WS32_DELIVERABLES,
  WS32_ORIGINAL_DESIGN_SOURCES,
  WS32_DESIGN_CHECK_IDS,
  WS32_OWNERSHIP_CHECK_IDS,
  WS32_ROLLBACK_CHECK_IDS,
  WS32_OWNER_DECISION_CONTRACT,
  WS32_RELEASE_ISSUE_POLICY,
  WS32_EFFECTS_POLICY,
  WS32_ROLLBACK_PLAN,
  WS32_LIMITATIONS,
  WS32_CONTRACT,
  WS32_WIRING_PATCH,
  WS32_CI_INTEGRATION
} from './contract.js';

export {
  buildOriginalDesignFacts,
  computeOriginalDesignDigest,
  buildOriginalDesignReview
} from './design-review.js';

export {
  buildCustomerOwnershipReview
} from './ownership.js';

export {
  evaluateWs32RollbackPlan,
  buildRollbackReview
} from './rollback.js';

export {
  computeWs32ReviewDigest,
  computeWs32DecisionRecordDigest,
  buildWs32Review,
  validateWs32Review,
  validateWs32OwnerDecision,
  buildWs32ReleaseIssueRequest,
  buildWs32DecisionRecord,
  validateWs32DecisionRecord,
  renderWs32ReviewMarkdown,
  renderWs32DecisionMarkdown
} from './gate.js';
