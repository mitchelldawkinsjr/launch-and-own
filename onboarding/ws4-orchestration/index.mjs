// WS4 orchestration — wiring entry point.
//
// The shared provisioning job engine for every catalogue service, composed
// from the M0 contracts (WS2 provisioning, WS3 security/cost). Everything here
// is offline-testable: adapters, the evidence collector, the clock and the
// store are injected; this layer adds no provider calls, no route, no
// credential read and no second publishing path.

export { OrchestrationError, isOrchestrationError } from './errors.mjs';

export {
  ALLOWLIST_VERSION,
  PROVIDER_IDS,
  createProviderRegistry
} from './providers.mjs';

export {
  PLAN_VERSION,
  PLAN_KIND,
  STEP_ROLES,
  assertPlanOwnerBound,
  bindMutationPlan,
  buildMutationPlan,
  mutationStepFor,
  previewMutationPlan,
  roleForOperation,
  validateMutationPlan
} from './plans.mjs';

export {
  CHECKPOINT_VERSION,
  CHECKPOINT_KIND,
  DEFAULT_JOB_TTL_SECONDS,
  JOB_ID,
  NEXT_ACTIONS,
  advanceCheckpoint,
  assertCheckpointRedacted,
  isJobId,
  newCheckpoint,
  stepStateFor,
  validateCheckpoint
} from './checkpoints.mjs';

export {
  REVIEW_VERSION,
  REVIEW_KIND,
  DEFAULT_APPROVAL_LIFETIME_SECONDS,
  assertConsentBound,
  assertConsentRecordsReady,
  buildConsentRecords,
  buildReviewBundle,
  consentDigestsOf
} from './review.mjs';

export {
  AMBIGUOUS_REASON,
  INFLIGHT_REASON,
  adapterContext,
  attemptNonce,
  attemptReceiptId,
  receiptEnvelope,
  refusalAction
} from './dispatch.mjs';

export { RECONCILE_VERSION, reconcileUnknownAttempt } from './reconcile.mjs';

export { STORE_VERSION, createMemoryJobStore } from './store.mjs';

export { ENGINE_VERSION, createProvisioningEngine } from './engine.mjs';
