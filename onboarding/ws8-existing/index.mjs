// WS8 — Existing toolkit adapters entry point.
//
// Migrates the custom domain, email forwarding, visitor insights, SEO/redirects
// and preview access that already exist in the repository onto the shared
// provisioning path, one service at a time. No route, OAuth scope, migration,
// publishing stack or provider client is added here: provider calls are
// injected and creation still runs through the shipped approved-approval and
// site-files code paths.
export {
  ExistingAdapterError,
  isExistingAdapterError,
  refuse
} from './errors.mjs';

export {
  FORBIDDEN_MUTATIONS,
  WS8_CATALOG,
  WS8_SERVICE_IDS,
  assertCatalogAlignment,
  findExistingService,
  getExistingService
} from './catalog.mjs';

export {
  ACCOUNT,
  DIGEST,
  HOST,
  LOGIN,
  MAILBOX,
  PROJECT_ID,
  REPOSITORY,
  SHA40,
  UUID,
  bindHostname,
  bindOwner,
  bindSite,
  sameReviewedSite
} from './site.mjs';

export {
  analyticsRemovalSteps,
  analyticsSteps,
  assertNoForbiddenMutations,
  domainRemovalSteps,
  domainSteps,
  emailRemovalSteps,
  emailSteps,
  previewSteps,
  publicationSteps
} from './mutations.mjs';

export {
  EXISTING_REVIEW_KIND,
  EXISTING_REVIEW_VERSION,
  assertExistingReviewUnchanged,
  buildAnalyticsAdapterReview,
  buildDomainAdapterReview,
  buildEmailAdapterReview,
  buildPreviewAdapterReview,
  buildRedirectsAdapterReview,
  buildSeoAdapterReview,
  existingReviewDigest
} from './review.mjs';

export {
  EXISTING_REMOVAL_KIND,
  EXISTING_REMOVAL_VERSION,
  buildExistingRemovalAuthorization,
  verifyExistingRemovalAuthorization
} from './removal.mjs';

export {
  EXISTING_DECISION_BODY_KEYS,
  EXISTING_DECISION_FILE_KEYS,
  EXISTING_DECISION_KIND,
  EXISTING_DECISION_KINDS,
  EXISTING_DECISION_VERSION,
  buildPublicationDecision,
  publicationDecisionDigest,
  verifyPublicationDecision
} from './decisions.mjs';

export {
  NO_WRITE_CODES,
  applyExisting,
  readState,
  reconcileExisting,
  requireStore,
  revokeExisting,
  wrapAuthorizations
} from './activation.mjs';

export {
  assertNoForbiddenProviderSurface,
  createExistingRemovalProvider
} from './provider.mjs';

export { createDomainAdapter } from './domain.mjs';
export { createEmailAdapter } from './email.mjs';
export { createAnalyticsAdapter } from './analytics.mjs';
export { createPublicationAdapter } from './publication.mjs';
export { createPagesDeploymentReader } from './pages-deployment.mjs';
export { createPreviewAdapter, createToolkitPreviewReader } from './previews.mjs';

export {
  EXISTING_EVIDENCE_SOURCE,
  EXISTING_EVIDENCE_VERSION,
  MAX_EVIDENCE_AGE_SECONDS,
  verifyExistingLiveEvidence
} from './evidence.mjs';

export {
  MIGRATION_STATES,
  createMigrationRegistry
} from './registry.mjs';
