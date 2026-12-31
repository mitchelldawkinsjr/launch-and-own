// WS28 contact submission verification.
//
// Pure ESM correlation of the existing WS7 forms live-evidence contract
// (onboarding/ws7-forms/proof.mjs#verifyFormsLiveEvidence): server-side
// Turnstile Siteverify acceptance, authenticated owner inbox readback, and
// exact review/consent/receipt/publication bindings. The Node-only ./toolkit.js
// invokes the actual WS7 verifier for the CLI; tests assert the two agree.
// A verified correlation never promotes availability or calls a provider.

import {
  isCustomerFormsDatabaseId
} from '../../../../pipeline/forms-provider-plan.mjs';
import {
  containsFunction,
  freezeDeep,
  isPlainObject
} from '../ws23-verify/shared.js';
import {
  WS28_ERROR_CODES as EC,
  WS28_INTEGRATION_SCHEMA,
  WS28_INTEGRATION_VERSION,
  WS28_SITEVERIFY_ENDPOINT,
  WS28_STATES,
  WS28_VERIFICATION_SCHEMA,
  WS28_VERIFICATION_VERSION
} from './contract.js';
import {
  Ws28ContactError,
  formatWs28Errors,
  makeWs28Error
} from './errors.js';
import { mockSubmissionId } from './mock.js';

const WORKER = /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/;
const HEX64 = /^[a-f0-9]{64}$/;

// In-process provenance: a copied or hand-built "verified" object is never in here.
const issued = new WeakMap();

export function isVerificationFor(result, integration) {
  const bound = issued.get(result);
  return bound !== undefined && bound.workerUrl === integration.contactForm?.workerUrl &&
    bound.sitekey === integration.contactForm?.sitekey;
}

function validateIntegration(integration) {
  if (!isPlainObject(integration) ||
      integration.schema !== WS28_INTEGRATION_SCHEMA ||
      integration.version !== WS28_INTEGRATION_VERSION ||
      !WS28_STATES.includes(integration.state)) {
    throw new Ws28ContactError(EC.invalidIntegration, 'Resolved contact integration is invalid', [
      makeWs28Error({ code: EC.invalidIntegration, path: 'integration', message: 'Resolved contact integration is invalid' })
    ]);
  }
  return integration;
}

function failure(code, problems, submissionId = null, simulated = true, status = 'submitted') {
  return freezeDeep({
    schema: WS28_VERIFICATION_SCHEMA,
    version: WS28_VERIFICATION_VERSION,
    ok: false,
    status,
    verified: false,
    promotion: null,
    code,
    problems,
    errors: formatWs28Errors([makeWs28Error({
      code,
      path: 'verification',
      message: 'Contact submission verification was refused'
    })]),
    submissionId,
    simulated,
    providerCalled: false,
    externalSend: false,
    verification: null
  });
}

// annotations: the toolkit bridge's labels, added only to a result that passed every check here.
export function verifyContactSubmission(options = {}, { verifiedBy, toolkitVerdict } = {}) {
  if (!isPlainObject(options)) {
    throw new Ws28ContactError(EC.invalidOptions, 'Verification options must be a plain object');
  }
  if (containsFunction(options)) {
    throw new Ws28ContactError(EC.callbackNotAccepted, 'Verification options must not contain callbacks');
  }
  for (const key of Object.keys(options)) {
    if (!['integration', 'submission', 'evidence', 'review', 'receipt', 'publication', 'now'].includes(key)) {
      throw new Ws28ContactError(EC.unknownOption, 'Unknown verification option', [
        makeWs28Error({ code: EC.unknownOption, path: 'options', message: 'Unknown verification option' })
      ]);
    }
  }
  const integration = validateIntegration(options.integration);
  if (integration.state !== 'configured' || !integration.contactForm) {
    return failure(EC.contactNotConfigured, [EC.contactNotConfigured], null, true, integration.state);
  }
  const submissionValue = options.submission;
  const record = isPlainObject(submissionValue) && isPlainObject(submissionValue.submission)
    ? submissionValue.submission
    : submissionValue;
  if (!isPlainObject(record) || typeof record.id !== 'string' || record.id.length === 0 ||
      record.id.length > 200 || typeof record.fieldsDigest !== 'string' || !HEX64.test(record.fieldsDigest)) {
    return failure(EC.invalidSubmission, [EC.invalidSubmission], null, true, 'rejected');
  }
  if (record.workerUrl !== integration.contactForm.workerUrl) {
    return failure(EC.workerMismatch, [EC.workerMismatch], record.id, true, 'rejected');
  }
  if (record.sitekey !== integration.contactForm.sitekey) {
    return failure(EC.sitekeyMismatch, [EC.sitekeyMismatch], record.id, true, 'rejected');
  }
  const current = options.now === undefined ? Math.floor(Date.now() / 1000) : options.now;
  if (!Number.isSafeInteger(current) || current < 0) {
    throw new Ws28ContactError(EC.invalidNow, 'Verification timestamp must be a non-negative safe integer');
  }
  const { evidence, review, receipt, publication } = options;
  if (!isPlainObject(evidence)) {
    return failure('live_evidence_required', ['live_evidence_required'], record.id, record.simulated === true);
  }

  const problems = [];
  if (evidence.kind !== 'launch-and-own-forms-live-evidence' ||
      evidence.source !== 'live-cloudflare' || evidence.liveProvider !== true) {
    problems.push('source_not_live');
  }
  if (!review || evidence.reviewDigest !== review.reviewDigest) problems.push('review_changed');
  if (evidence.consent?.approvalId !== review?.gate?.approvalId ||
      evidence.consent?.approvalDigest !== review?.gate?.approvalDigest ||
      evidence.consent?.formsDigest !== review?.gate?.formsDigest) {
    problems.push('consent_mismatch');
  }
  if (!Number.isSafeInteger(evidence.consent?.approvedAt) ||
      evidence.consent.approvedAt < 1 || evidence.consent.approvedAt > current) {
    problems.push('consent_time_invalid');
  }
  try {
    const site = new URL(evidence.siteUrl);
    if (site.origin !== 'https://' + review?.site?.hostname || site.username || site.password) {
      problems.push('site_url_invalid');
    }
  } catch {
    problems.push('site_url_invalid');
  }
  if (!WORKER.test(evidence.workerUrl || '')) problems.push('worker_url_invalid');
  if (evidence.workerUrl !== integration.contactForm.workerUrl) problems.push(EC.workerMismatch);
  if (!Number.isSafeInteger(evidence.submission?.status) ||
      ![200, 303].includes(evidence.submission.status) ||
      !Number.isSafeInteger(evidence.submission?.submittedAt) ||
      evidence.submission.submittedAt < evidence.consent?.approvedAt ||
      evidence.submission.submittedAt > current ||
      typeof evidence.submission?.submissionId !== 'string' ||
      !evidence.submission.submissionId) {
    problems.push('submission_invalid');
  }
  if (evidence.submission?.submissionId !== record.id) problems.push(EC.submissionMismatch);
  if (evidence.siteverify?.endpoint !== WS28_SITEVERIFY_ENDPOINT || evidence.siteverify?.accepted !== true) {
    problems.push('siteverify_not_accepted');
  }
  if (evidence.ownerReadback?.authenticated !== true ||
      evidence.ownerReadback?.accountId !== review?.owner?.cloudflareAccountId ||
      !isCustomerFormsDatabaseId(evidence.ownerReadback?.databaseId) ||
      !Number.isSafeInteger(evidence.ownerReadback?.count) || evidence.ownerReadback.count < 1 ||
      evidence.ownerReadback?.submissionId !== evidence.submission?.submissionId ||
      !Number.isSafeInteger(evidence.ownerReadback?.readAt) ||
      evidence.ownerReadback.readAt < evidence.submission?.submittedAt ||
      evidence.ownerReadback.readAt > current) {
    problems.push('owner_readback_invalid');
  }
  if (evidence.ownerReadback?.submissionId !== record.id) problems.push(EC.submissionMismatch);
  if (evidence.workerUrl && review?.worker?.scriptName &&
      !evidence.workerUrl.startsWith('https://' + review.worker.scriptName + '.')) {
    problems.push('worker_review_mismatch');
  }
  if (!receipt || receipt.gateApprovalId !== review?.gate?.approvalId ||
      receipt.workerUrl !== evidence.workerUrl ||
      evidence.ownerReadback?.databaseId !== receipt.databaseId) {
    problems.push('activation_receipt_mismatch');
  }
  if (!publication || publication.reviewDigest !== review?.reviewDigest ||
      publication.baseCommitSha !== review?.site?.baseCommitSha ||
      !/^[a-f0-9]{40}$/.test(publication.approvedCommitSha || '') ||
      publication.productionCommitSha !== publication.approvedCommitSha ||
      evidence.deployedCommitSha !== publication.approvedCommitSha ||
      publication.submissionEndpoint !== receipt?.workerUrl + '/submit') {
    problems.push('publication_mismatch');
  }
  // Only the offline mock produces records here, so anything it did not derive is refused.
  if (record.simulated !== true || record.id !== mockSubmissionId(record) ||
      evidence.submission?.submittedAt !== record.submittedAt) {
    problems.push(EC.submissionMismatch);
  }
  if (problems.length > 0) {
    return failure(problems[0], problems, record.id, record.simulated === true);
  }
  const result = freezeDeep({
    ...(verifiedBy && { verifiedBy, toolkitVerdict }),
    schema: WS28_VERIFICATION_SCHEMA,
    version: WS28_VERIFICATION_VERSION,
    ok: true,
    status: 'verified',
    verified: true,
    promotion: 'requires_owner_acceptance',
    code: null,
    problems: [],
    errors: [],
    submissionId: record.id,
    simulated: true,
    providerCalled: false,
    externalSend: false,
    verification: {
      schema: WS28_VERIFICATION_SCHEMA,
      version: WS28_VERIFICATION_VERSION,
      kind: 'ws7-forms-live-evidence',
      reviewDigest: evidence.reviewDigest,
      submissionId: record.id,
      promotion: 'requires_owner_acceptance',
      note: 'Evidence correlation only; live service acceptance and owner approval remain required.'
    }
  });
  issued.set(result, { ...integration.contactForm });
  return result;
}
