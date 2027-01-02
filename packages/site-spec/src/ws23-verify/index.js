// WS23 M2/M4 acceptance verification, existing-boundary map, opt-in native
// site-spec adapter contract, allowed paths and rollback plan slice entry point
// (M5 hub #313, workstream BC).
//
// Pure ESM core: contract, shared helpers, adapter contract, verification
// engine and index. Node-only adapters are ./repository.mjs (pure bridge) and
// ./cli.mjs. Consumers import this slice directly or re-export it after the
// wiring stream applies WS23_WIRING_PATCH.

export {
  WS23_SCHEMA,
  WS23_VERSION,
  WS23_BOUNDARY_MAP_SCHEMA,
  WS23_BOUNDARY_MAP_VERSION,
  WS23_CONTRACT_VERSION_REPORT_SCHEMA,
  WS23_CONTRACT_VERSION_REPORT_VERSION,
  WS23_M2_ACCEPTANCE_SCHEMA,
  WS23_M2_ACCEPTANCE_VERSION,
  WS23_M4_ACCEPTANCE_SCHEMA,
  WS23_M4_ACCEPTANCE_VERSION,
  WS23_VERIFICATION_SCHEMA,
  WS23_VERIFICATION_VERSION,
  WS23_VALIDATION_SCHEMA,
  WS23_VALIDATION_VERSION,
  WS23_NATIVE_ADAPTER_SCHEMA,
  WS23_NATIVE_ADAPTER_VERSION,
  WS23_ADAPTER_RESOLUTION_SCHEMA,
  WS23_ADAPTER_RESOLUTION_VERSION,
  WS23_ROLLBACK_SCHEMA,
  WS23_ROLLBACK_VERSION,
  WS23_ROLLBACK_VALIDATION_SCHEMA,
  WS23_ROLLBACK_VALIDATION_VERSION,
  WS23_CLI_SCHEMA,
  WS23_CLI_VERSION,
  WS23_NOTICE,
  WS23_SCOPE,
  WS23_CONTRACT_VERSIONS,
  WS23_M4_ACCEPTED_BASELINE,
  WS23_M4_WS35_CANDIDATE,
  WS23_M4_WS36_CANDIDATE,
  WS23_M4_ACTIVE_BASELINE,
  WS23_M4_APPROVAL_BASELINES,
  WS23_M2_ACCEPTANCE_POLICY,
  WS23_M4_ACCEPTANCE_POLICY,
  WS23_BOUNDARIES,
  WS23_BOUNDARY_IDS,
  WS23_BOUNDARY_DIGESTS,
  WS23_PRODUCTION_ISOLATION,
  WS23_ACCEPTANCE_DOCS,
  WS23_NATIVE_ADAPTER_DEFAULT_CONFIG,
  WS23_NATIVE_ADAPTER_ALLOWED_KEYS,
  WS23_NATIVE_ADAPTER_FUTURE_SLICES,
  WS23_ALLOWED_PATHS,
  WS23_ROLLBACK_PLAN,
  WS23_WIRING_PATCH,
  WS23_DEPENDENCIES,
  WS23_CONTRACT,
  WS23_CI_INTEGRATION
} from './contract.js';

export {
  validateNativeSiteSpecAdapterConfig,
  resolveNativeSiteSpecAdapter
} from './adapter.js';

export {
  computeWs23VerificationDigest,
  evaluateContractVersions,
  evaluateBoundaryMap,
  verifyM2Acceptance,
  verifyM4Acceptance,
  validateM4OwnerApproval,
  evaluateNativeAdapterPosture,
  evaluateRollbackPlan,
  buildWs23VerificationReport,
  validateWs23VerificationReport,
  formatWs23VerificationSummary
} from './verify.js';
