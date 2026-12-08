// WS5 lifecycle and failure recovery — wiring entry point.
//
// Click idempotency, rollback of a failed run, explicit uninstall with data
// export, and version-pinned safe updates, composed around the WS4
// orchestration engine and the M0 contracts (WS2 provisioning, WS3
// security/cost). Everything is offline-testable: the engine, adapters,
// store, evidence collector, export function and clock are injected.

export { GATEWAY_VERSION, DEFAULT_CLICK_TTL_SECONDS, createActivationGateway } from './activation.mjs';

export {
  ROLLBACK_VERSION,
  ROLLBACK_PLAN_KIND,
  ROLLBACK_JOB_PHASE,
  assertRollbackEligible,
  buildRollbackPlan,
  classifyFailedRun,
  createRollbackRunner,
  rollbackManifestFromPlan,
  validateRollbackPlan
} from './rollback.mjs';

export {
  EXPORT_VERSION,
  EXPORT_RECORD_KIND,
  EXPORT_OBLIGATION_KIND,
  DEFAULT_EXPORT_TTL_SECONDS,
  assertDataDisposalSafe,
  buildExportObligation,
  createExportLedger,
  dataDisposalResources,
  runDataExport,
  validateExportRecord
} from './export.mjs';

export {
  PIN_VERSION,
  PIN_KIND,
  assertBaseUndrifted,
  assertBaseVerifiedLive,
  createVersionLedger,
  executionPin,
  updateTouches,
  validateExecutionPin
} from './versions.mjs';

export { LIFECYCLE_VERSION, createLifecycleManager } from './lifecycle.mjs';
