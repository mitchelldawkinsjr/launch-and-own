// The exact, owner-bound review for turning on a contact form.
//
// It composes the existing #89 cost/privacy approval with the existing forms
// resource plan, and lists every Cloudflare write and the one site change the
// owner is approving. It never calls a provider, stores consent or creates a
// resource. The adapter refuses to run a review whose digest no longer matches.
import { randomUUID } from 'node:crypto';
import { buildFormsCostPrivacyReview } from '../../pipeline/forms-cost-privacy-approval.mjs';
import { formsResourceNames } from '../../pipeline/forms-provider-plan.mjs';
import { CUSTOMER_FORM_WORKER_SOURCE } from '../../pipeline/customer-form-worker-source.mjs';
import { digestOf, sha256Hex } from '../../src/ws2-provisioning/index.mjs';
import { describeFormConnection } from './site-connection.mjs';
import { describeFormsMutation, FORMS_STEP_KEYS } from './mutations.mjs';
import { FormsAdapterError } from './errors.mjs';

export const FORMS_ADAPTER_REVIEW_VERSION = 1;
export const FORMS_WORKER_COMPATIBILITY_DATE = '2026-11-01';
export const FORMS_WORKER_CRON = '17 3 * * *';

const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const DIGEST = /^[a-f0-9]{64}$/i;
const ACCOUNT = /^[a-f0-9]{32}$/i;
const SHA = /^[a-f0-9]{40}$/i;
const PROJECT = /^esp-[a-z0-9]+(?:-[a-z0-9]+)*-site$/;
const LOGIN = /^[A-Za-z0-9_.-]{1,40}$/;
const OPAQUE = /^[a-z0-9_-]{1,128}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function refuse(code, details) {
  throw new FormsAdapterError(code, details);
}

function intIn(value, min, max) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

function publicSteps({ accountId, pagesProjectName, hostname, gate }) {
  return Object.freeze(FORMS_STEP_KEYS.map(key =>
    Object.freeze(describeFormsMutation(key, { accountId, pagesProjectName, hostname, gate }))));
}

function reviewBody(review) {
  return {
    v: FORMS_ADAPTER_REVIEW_VERSION,
    kind: 'launch-and-own-forms-adapter-review',
    jobId: review.jobId,
    owner: review.owner,
    site: review.site,
    gate: review.gate,
    consent: review.consent,
    worker: review.worker,
    steps: review.steps,
    connection: review.connection,
    costPrivacyDigest: review.costPrivacy.approvalDigest
  };
}

/** The digest the owner approves. Recomputed by the adapter before any write. */
export function formsReviewDigest(review) {
  return digestOf(reviewBody(review));
}

/**
 * Build one review for one site. `files` are the site's published files; the
 * connection preview proves the adapter can make exactly one reviewable change.
 */
export function buildFormsAdapterReview({
  jobId,
  owner,
  site,
  files,
  formsDigest,
  consent,
  costPrivacyApprovalId
} = {}) {
  if (!UUID.test(jobId || '')) refuse('forms_job_required');
  if (!owner || !Number.isSafeInteger(owner.githubUserId) || owner.githubUserId < 1 ||
      !ACCOUNT.test(owner.cloudflareAccountId || '')) refuse('forms_owner_required');
  if (!site || !PROJECT.test(site.pagesProjectName || '') ||
      typeof site.baseCommitSha !== 'string' || !SHA.test(site.baseCommitSha) ||
      !LOGIN.test(site.githubLogin || '') ||
      !Number.isSafeInteger(site.repositoryId) || site.repositoryId < 1 ||
      !OPAQUE.test(site.pagesProjectId || '') ||
      typeof site.name !== 'string' || !site.name.trim() || site.name.length > 100 ||
      typeof site.ownerEmail !== 'string' || !EMAIL.test(site.ownerEmail) || site.ownerEmail.length > 90 ||
      (site.productionBranch ?? 'main') !== 'main')
    refuse('forms_site_required');
  if (typeof formsDigest !== 'string' || !DIGEST.test(formsDigest))
    refuse('forms_digest_required');

  const hostname = site.pagesProjectName + '.pages.dev';
  let resources;
  try {
    resources = formsResourceNames(site.pagesProjectName);
  } catch {
    refuse('forms_site_required');
  }
  const repositoryName = site.repositoryName || site.pagesProjectName.replace(/-site$/, '');
  if (!/^esp-[a-z0-9-]{1,50}$/.test(repositoryName) ||
      repositoryName + '-site' !== site.pagesProjectName) refuse('forms_site_required');
  if (costPrivacyApprovalId !== undefined && !UUID.test(costPrivacyApprovalId || ''))
    refuse('forms_consent_required', { reason: 'cost_privacy_approval_id_invalid' });

  if (!consent || consent.costApproved !== true || consent.privacyApproved !== true)
    refuse('forms_consent_required', { reason: 'cost_and_privacy_confirmation_required' });
  if (!intIn(consent.retentionDays, 1, 365) ||
      !intIn(consent.maxSubmissionsPerDay, 1, 1000) ||
      !intIn(consent.maxBodyBytes, 256, 65536))
    refuse('forms_consent_required', { reason: 'limits_out_of_range' });

  const cost = buildFormsCostPrivacyReview({
    jobId,
    githubUserId: owner.githubUserId,
    cloudflareAccountId: owner.cloudflareAccountId,
    pagesProjectId: site.pagesProjectId,
    formsDigest,
    retentionDays: consent.retentionDays,
    maxSubmissionsPerDay: consent.maxSubmissionsPerDay,
    maxBodyBytes: consent.maxBodyBytes,
    costApproved: consent.costApproved,
    privacyApproved: consent.privacyApproved,
    budgetPlanDigest: consent.budgetPlanDigest ?? null
  });
  if (cost.status !== 'awaiting_cost_privacy_storage' || !cost.plan)
    refuse('forms_consent_required', { reason: cost.reason || 'cost_privacy_review_refused' });

  const approvalId = UUID.test(costPrivacyApprovalId || '') ? costPrivacyApprovalId : randomUUID();

  const gate = Object.freeze({
    approvalId,
    approvalDigest: cost.approvalDigest,
    formsDigest: formsDigest.toLowerCase(),
    pagesProjectId: site.pagesProjectId,
    retentionDays: consent.retentionDays,
    maxSubmissionsPerDay: consent.maxSubmissionsPerDay,
    maxBodyBytes: consent.maxBodyBytes
  });
  const connection = describeFormConnection(files);
  const worker = Object.freeze({
    scriptName: resources.script,
    moduleName: 'form.mjs',
    moduleSha256: sha256Hex(CUSTOMER_FORM_WORKER_SOURCE),
    compatibilityDate: FORMS_WORKER_COMPATIBILITY_DATE,
    retentionCron: FORMS_WORKER_CRON
  });

  const review = {
    v: FORMS_ADAPTER_REVIEW_VERSION,
    kind: 'launch-and-own-forms-adapter-review',
    jobId,
    owner: Object.freeze({
      githubUserId: owner.githubUserId,
      cloudflareAccountId: owner.cloudflareAccountId.toLowerCase()
    }),
    site: Object.freeze({
      pagesProjectName: site.pagesProjectName,
      hostname,
      githubLogin: site.githubLogin,
      repositoryName,
      repositoryId: site.repositoryId,
      pagesProjectId: site.pagesProjectId,
      name: site.name,
      ownerEmail: site.ownerEmail,
      productionBranch: 'main',
      baseCommitSha: site.baseCommitSha.toLowerCase()
    }),
    gate,
    consent: Object.freeze({
      retentionDays: consent.retentionDays,
      maxSubmissionsPerDay: consent.maxSubmissionsPerDay,
      maxBodyBytes: consent.maxBodyBytes,
      costApproved: true,
      privacyApproved: true,
      budgetPlanDigest: consent.budgetPlanDigest ?? null
    }),
    worker,
    resources: Object.freeze({ ...resources }),
    steps: publicSteps({
      accountId: owner.cloudflareAccountId.toLowerCase(),
      pagesProjectName: site.pagesProjectName,
      hostname,
      gate
    }),
    connection,
    costPrivacy: Object.freeze({
      status: 'awaiting_cost_privacy_storage',
      approvalDigest: cost.approvalDigest,
      plan: cost.plan
    }),
    authorizationRequest: null,
    reviewDigest: null
  };
  review.reviewDigest = formsReviewDigest(review);
  review.authorizationRequest = Object.freeze({
    kind: 'forms',
    jobId,
    githubUserId: review.owner.githubUserId,
    cloudflareAccountId: review.owner.cloudflareAccountId,
    approvalDigest: review.gate.formsDigest,
    payload: Object.freeze({
      name: review.site.name,
      ownerEmail: review.site.ownerEmail,
      hostname: review.site.hostname,
      pagesProjectId: review.site.pagesProjectId,
      baseCommitSha: review.site.baseCommitSha,
      costPrivacyApprovalDigest: review.gate.approvalDigest,
      ws7ReviewDigest: review.reviewDigest,
      ws7Version: FORMS_ADAPTER_REVIEW_VERSION
    })
  });
  deepFreezeReview(review);
  return review;
}

function deepFreezeReview(value, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return value;
  seen.add(value);
  Object.freeze(value);
  for (const item of Object.values(value)) deepFreezeReview(item, seen);
  return value;
}

/** Recompute-and-compare before a write; a changed review is refused, not run. */
export function assertFormsReviewUnchanged(review) {
  if (!review || review.kind !== 'launch-and-own-forms-adapter-review' ||
      typeof review.reviewDigest !== 'string' || !DIGEST.test(review.reviewDigest))
    refuse('forms_review_required');
  if (formsReviewDigest(review) !== review.reviewDigest) refuse('forms_review_changed');
  if (review.steps.length !== FORMS_STEP_KEYS.length) refuse('forms_review_changed');
  return review;
}

// The operator grant can carry the WS7 binding without altering the legacy
// option payload that the shared D1 execution store verifies and claims.
export function formsExecutionGrantId(executionId, review) {
  assertFormsReviewUnchanged(review);
  if (!UUID.test(executionId || '')) refuse('forms_authorization_required');
  return ['ws7', executionId, review.reviewDigest, review.gate.approvalDigest].join(':');
}
