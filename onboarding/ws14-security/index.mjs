// WS14 — security and resilience QA, wiring entry point.
//
// An independent review of the shared provisioning path: wrong tenant or
// account, stale approval, revoked scopes, duplicate clicks, interrupted
// execution, provider partial success, quota exhaustion, rollback safety,
// publication SHA and runtime independence.
//
// Everything here is offline and pure: the probes run in `tests/ws14-security/`
// against in-process mock providers, and this module only defines the
// categories, validates their evidence, records the independent review and
// renders the redacted report. It binds no route, calls no provider and reads
// no credential.

export {
  CATEGORY_BY_ID,
  DISCLOSURE,
  EVIDENCE_KINDS,
  REQUIRED_CATEGORY_IDS,
  RESULTS,
  SECURITY_PROBE_KIND,
  SECURITY_QA_VERSION,
  SECURITY_REVIEW_KIND,
  THREAT_CATEGORIES,
  categoryFor
} from './criteria.mjs';

export {
  INDEPENDENCE_CHECKS,
  INDEPENDENCE_KIND,
  INDEPENDENCE_VERSION,
  REQUIRED_CHECK_IDS,
  WORKER_ALLOWED_PROVISIONING_IMPORTS,
  assertIndependenceScan,
  resolveSpecifier,
  scanIndependence
} from './independence.mjs';

export {
  SecurityReviewError,
  assertRedacted,
  assertReviewPassed,
  buildSecurityReview,
  isSecurityReviewError,
  probeResult,
  validateEvidence,
  validateProbeResult
} from './review.mjs';

export {
  SECURITY_REPORT_VERSION,
  formatEvidence,
  formatReview,
  reviewExitCode,
  reviewToJson
} from './report.mjs';
