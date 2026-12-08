// WS3 security and cost contract — wiring entry point.
//
// Everything here is pure: no fetch, no provider SDK, no credential read and no
// route. The wiring stream collects live evidence, asks WS3 to judge it, then
// gives one WS2 operation to an adapter under a single-use WS3 permit.

export {
  SecurityContractError,
  isSecurityContractError
} from './errors.mjs';

export {
  APPROVED_BASE_SCOPES,
  CURRENT_BASE_SCOPES,
  PREFERRED_ALTERNATIVE,
  PROVIDERS,
  PURPOSES,
  SCOPE_CATALOG,
  SCOPE_POLICY_VERSION,
  SCOPE_TIERS,
  SERVICE_PURPOSES,
  assertScopeGranted,
  assertScopeRequest,
  listScopes,
  missingScopesForGrants,
  missingScopesForService,
  planScopeRequest,
  requiredScopesForService,
  reviewGrantedScopes,
  scopeConsentCopy,
  scopeEntry,
  scopeRequirementsForService,
  servicePurpose,
  validateScopePolicy
} from './scopes.mjs';

export {
  CREDENTIAL_AUDIENCES,
  CREDENTIAL_CLASSES,
  CREDENTIAL_POLICY_VERSION,
  NO_DURABLE_CENTRAL_CREDENTIALS,
  assertCredentialUsable,
  assertNoDurableCentralCustomerCredential,
  credentialExpiry,
  credentialInventory,
  credentialPolicy,
  validateCredentialPolicy
} from './credentials.mjs';

export {
  ABSENT_TARGET_ALLOWED,
  AUTHORIZATION_FACTS_KIND,
  FENCE_CHECK_VERSION,
  LIVE_EVIDENCE_MAX_AGE_SECONDS,
  assertLiveFence,
  authorizationDigest,
  authorizationFacts,
  authorizationFactsDigest,
  verifyLiveFence
} from './fencing.mjs';

export {
  APPROVAL_ID,
  EXECUTION_ID,
  EXECUTION_KIND,
  EXECUTION_VERSION,
  MAX_EXECUTION_LIFETIME_SECONDS,
  assertExecutionIssuable,
  assertPermitIssuable,
  buildApprovedExecution,
  operationInExecution,
  sameExecutionFence,
  verifyExecution
} from './executions.mjs';

export {
  MAX_WRITE_PERMIT_LIFETIME_SECONDS,
  WRITE_PERMIT_KIND,
  WRITE_PERMIT_VERSION,
  assertWritePermit,
  buildWritePermit,
  canonicalPermit,
  consumeWritePermit,
  isWritePermit,
  permitDigest,
  verifyWritePermit
} from './permits.mjs';

export {
  COST_POLICY_VERSION,
  PLAN_EVIDENCE_MAX_AGE_SECONDS,
  PROVIDER_LIMITS,
  SERVICE_COST_POLICY,
  assertCostReviewReady,
  assessZipCpu,
  auditCostFacts,
  costConsentCopy,
  evaluateCostReview,
  validateCostPolicy
} from './cost.mjs';

export {
  AUDIT_EVENT_FIELDS,
  MAX_RETENTION_DAYS,
  PRIVACY_POLICY_VERSION,
  SERVICE_PRIVACY_POLICY,
  assertDataLocation,
  assertNoPersonalDataInLogs,
  assertPrivacyReviewReady,
  auditPrivacyFacts,
  dataClass,
  isRetentionExpired,
  planPrivacyReview,
  privacyConsentCopy,
  retentionExpiry,
  validatePrivacyPolicy
} from './privacy.mjs';

export {
  REVOCATION_PLAN_KIND,
  REVOCATION_RECEIPT_KIND,
  REVOCATION_VERSION,
  assertCredentialNotRevoked,
  assertFullyRevoked,
  buildRevocationReceipt,
  planRevocation,
  revocationSummary,
  validateRevocationProviders,
  verifyRevocationReceipt
} from './revocation.mjs';

export {
  CONTRACT_APPROVAL,
  CONTRACT_SCOPE,
  DOMAIN_OAUTH_REVIEW,
  DOMAIN_OAUTH_SIGNOFF,
  REVIEW_AREAS,
  REVIEW_FINDINGS,
  REVIEW_KIND,
  REVIEW_OWNERS,
  REVIEW_SEVERITIES,
  REVIEW_STATUSES,
  REVIEW_VERSION,
  REVIEWED_AT,
  contractDigest,
  findingsForArea,
  recordDomainOauthSignoff,
  reviewSummary,
  unresolvedFindings,
  validateReview
} from './review.mjs';
