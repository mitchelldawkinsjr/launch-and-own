// WS15 — release and documentation wiring entry point.
//
// The release side of the provisioning epic: consent-based disposable then
// independent customer pilots, redacted evidence, support and uninstall guides,
// staged rollout and rollback, and release-matrix proposals that change nothing
// until the orchestration owner reviews the exact digest.
//
// Everything here is offline and pure. It adds no route, no Worker binding, no
// D1 migration, no provider call and no second publishing or provisioning path.
// `onboarding/worker.mjs` does not import it. The shared release matrix is read
// by the caller and never written here.

export { ReleaseError, isReleaseError, refuse } from './errors.mjs';

export {
  CONSENT_SCOPES,
  CONTEXT_SERVICES,
  DISCLOSURE,
  FIVE_MINUTE_TARGET_MS,
  FRICTION_REPORT_KIND,
  GRANTING_MATRIX_ACCESS,
  GUIDE_KIND,
  MATRIX_ACCESS,
  MATRIX_DECISIONS,
  MATRIX_IMPLEMENTATION,
  MATRIX_PROPOSAL_KIND,
  MATRIX_REVIEW_KIND,
  MATRIX_VERIFICATION,
  PILOT_ACCEPTANCE_KIND,
  PILOT_DECISIONS,
  PILOT_EVIDENCE,
  PILOT_EVIDENCE_EXPECTATIONS,
  PILOT_EVIDENCE_KINDS,
  PILOT_KIND,
  PILOT_OUTCOMES,
  PILOT_PARTICIPANTS,
  PILOT_PROVENANCE,
  PILOT_REGISTRY_KIND,
  PILOT_SOURCES,
  RELEASE_CRITERIA,
  RELEASE_CRITERIA_IDS,
  RELEASE_RECORD_KIND,
  RELEASE_REPORT_KIND,
  RELEASE_SCOPE_SERVICES,
  RELEASE_STATES,
  RELEASE_VERDICTS,
  RELEASE_VERSION,
  REVIEWER_ROLES,
  ROLLBACK_PLAN_KIND,
  ROLLOUT_LADDER,
  ROLLOUT_PLAN_KIND,
  ROLLOUT_STAGES,
  SECURITY_REVIEW_KIND,
  SERVICE_RELEASE_SURFACE,
  STATUS_THRESHOLD_CODES
} from './criteria.mjs';

export {
  assertRedacted,
  assertPublicEvidenceUrls,
  isPublicEvidenceUrl,
  validateEvidence
} from './redaction.mjs';

export {
  assertPilotAccepted,
  assertPilotEvidence,
  createPilotRegistry,
  isPilotRecord,
  pilotDigest,
  pilotSummary,
  recordPilot,
  reviewPilot,
  validatePilot,
  validatePilotAcceptance
} from './pilots.mjs';

export {
  buildAllGuides,
  buildServiceGuide,
  FAILURE_GUIDANCE,
  formatGuideIndex,
  formatGuideMarkdown,
  validateGuide
} from './guides.mjs';

export {
  formatRolloutPlan,
  nextStage,
  planRollback,
  planRollout,
  validateRollbackPlan,
  validateRolloutPlan
} from './rollout.mjs';

export {
  applyMatrixProposal,
  formatMatrixPatch,
  matrixDigest,
  proposeMatrixUpdate,
  reviewMatrixProposal,
  validateMatrixProposal,
  validateMatrixReview
} from './matrix.mjs';

export {
  buildReleaseRecord,
  releaseExitCode,
  releaseScope,
  validateReleaseRecord
} from './release.mjs';

export {
  formatReleaseReport,
  releaseToJson
} from './report.mjs';
