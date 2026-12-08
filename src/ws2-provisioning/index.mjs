// WS2 provisioning contract — wiring entry point.
//
// Everything here is pure: no fetch, no provider SDK, no credential read. The
// wiring stream selects a service, collects a fenced capability snapshot,
// builds a preflight report, asks the owner to approve the exact envelope, then
// gives each typed operation to a registered adapter.

export {
  ProvisioningContractError,
  isProvisioningContractError
} from './errors.mjs';

export {
  CANONICALIZATION,
  DIGEST_PATTERN,
  assertDigest,
  canonicalJson,
  deepFreeze,
  digestOf,
  isDigest,
  sha256Hex
} from './canonical.mjs';

export {
  OPERATION_IDS,
  OPERATION_VERSION,
  OPERATIONS,
  PARAM_PATTERNS,
  assertOperationParams,
  getOperation,
  operationsForProvider,
  validateOperationParams
} from './operations.mjs';

export {
  SERVICE_CATALOG_VERSION,
  SERVICE_IDS,
  SERVICES,
  findService,
  getService,
  manualRequirements,
  resourceByKey,
  serviceDependencies,
  validateServiceCatalog
} from './services.mjs';

export {
  IDENTITY_VERSION,
  NAME_TEMPLATES,
  PROVIDER_RESOURCE_ID,
  PROVIDER_RESOURCE_NAME,
  assertIdentityStable,
  fenceDigest,
  identityScope,
  isIdentity,
  resolveProviderName,
  resourceIdentity,
  sameFence,
  scopeDigest,
  siteNames,
  validateFence
} from './identity.mjs';

export {
  ARTIFACT_KINDS,
  BASE_KEYS,
  FACT_KEYS,
  MANIFEST_KINDS,
  MANIFEST_VERSION,
  RESOURCE_KEYS,
  UNINSTALL_FACT_KEYS,
  UNINSTALL_RESOURCE_KEYS,
  assertManifestSafe,
  assertNoCredentialMaterial,
  assertSameFence,
  createServiceManifest,
  manifestDigest,
  operationFor,
  presentResourceKeys,
  resourcesOf,
  validateManifest
} from './manifest.mjs';

export {
  DEFAULT_MAX_EVIDENCE_AGE_SECONDS,
  PREFLIGHT_STATUSES,
  PREFLIGHT_VERSION,
  assertPreflightMatches,
  buildPreflightReport,
  preflightDigest,
  validateCapabilitySnapshot
} from './capabilities.mjs';

export {
  APPROVAL_ENVELOPE_KEYS,
  APPROVAL_KIND,
  APPROVAL_SCOPE_KEYS,
  APPROVAL_VERSION,
  DECISION_KINDS,
  MAX_APPROVAL_LIFETIME_SECONDS,
  approvalDigest,
  approvalScope,
  buildApprovalRequest,
  verifyApproval
} from './approval.mjs';

export {
  EVENTS,
  LIFECYCLE_STATES,
  LIFECYCLE_VERSION,
  OWNER_OBSERVABLE_STATES,
  RESOURCE_STATES,
  RESOURCE_TRANSITIONS,
  TERMINAL_STATES,
  TRANSITIONS,
  applyEvent,
  assertResourceTransition,
  assertTransition,
  canTransition,
  canTransitionResource,
  initialState,
  isActive,
  isLifecycleState,
  isOwnerObservable,
  isTerminal,
  summarizeLifecycle,
  transition
} from './lifecycle.mjs';

export {
  GRAPH_VERSION,
  assertServiceDependenciesReady,
  buildOperationPlan,
  buildResourceGraph,
  buildServiceGraph,
  reverseOrder,
  transitiveDependencies
} from './graph.mjs';

export {
  OUTCOMES,
  RECEIPT_ENVELOPE_KEYS,
  RECEIPT_KIND,
  RECEIPT_VERSION,
  validateReceipt,
  verifyReceiptChain
} from './receipts.mjs';

export {
  UPDATE_VERSION,
  assertUpdateChangesOnly,
  buildUninstallPlan,
  buildUpdatePlan,
  resourceIdentityOf
} from './updates.mjs';

export {
  ADAPTER_CONTRACT,
  ADAPTER_METHODS,
  ADAPTER_VERSION,
  assertAdapterConformance,
  assertAdapterContext,
  createInertAdapter,
  invokeAdapter,
  requiredOperations,
  validateAdapter,
  validateAdapterResult
} from './adapter.mjs';
