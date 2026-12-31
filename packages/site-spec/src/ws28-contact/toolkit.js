// WS28 Node-only bridge to the existing approved forms/toolkit interfaces.
//
// This file is intentionally excluded from the pure ./index.js re-export
// (like WS23's repository.js). It invokes the existing #88/#89/#237 helpers
// without network, provider calls, resource creation or filesystem writes:
// - pipeline/turnstile-form-review.mjs (#88 review and capability projection)
// - pipeline/forms-cost-privacy-approval.mjs (#89 review-only cost/privacy plan)
// - onboarding/ws7-forms/proof.mjs (#237 live-evidence correlation)

import {
  buildTurnstileFormReviewPlan,
  projectContactFormsCapability
} from '../../../../pipeline/turnstile-form-review.mjs';
import {
  buildFormsCostPrivacyReview
} from '../../../../pipeline/forms-cost-privacy-approval.mjs';
import {
  verifyFormsLiveEvidence
} from '../../../../onboarding/ws7-forms/proof.mjs';
import {
  freezeDeep,
  isPlainObject
} from '../ws23-verify/shared.js';
import {
  WS28_ERROR_CODES as EC,
  WS28_INTERFACES,
  WS28_INTEGRATION_SCHEMA,
  WS28_INTEGRATION_VERSION,
  WS28_STATES,
  WS28_TOOLKIT_SCHEMA,
  WS28_TOOLKIT_VERSION
} from './contract.js';
import { Ws28ContactError, makeWs28Error } from './errors.js';
import { carryVerification, verifyContactSubmission } from './verify.js';

function requireOptions(options) {
  if (!isPlainObject(options)) {
    throw new Ws28ContactError(EC.invalidOptions, 'Toolkit options must be a plain object');
  }
  return options;
}

export function inspectApprovedFormsToolkit() {
  const capability = projectContactFormsCapability({
    status: 'review_only',
    kind: 'launch-and-own-forms-review'
  });
  return freezeDeep({
    schema: WS28_TOOLKIT_SCHEMA,
    version: WS28_TOOLKIT_VERSION,
    ok: true,
    interfaces: WS28_INTERFACES,
    contactFormsCapability: capability,
    workingForm: false,
    liveProvider: false,
    providerCalls: false,
    createsResources: false,
    note: 'Existing #88/#89/#237 interfaces are reused for validation, review projection and evidence correlation only; no provider is called.'
  });
}

export function previewContactCostPrivacyReview(options = {}) {
  const opts = requireOptions(options);
  for (const key of Object.keys(opts)) {
    if (!['integration', 'identity'].includes(key)) {
      throw new Ws28ContactError(EC.unknownOption, 'Unknown cost/privacy preview option');
    }
  }
  const integration = opts.integration;
  if (!isPlainObject(integration) ||
      integration.schema !== WS28_INTEGRATION_SCHEMA ||
      integration.version !== WS28_INTEGRATION_VERSION ||
      !WS28_STATES.includes(integration.state)) {
    throw new Ws28ContactError(EC.invalidIntegration, 'Resolved contact integration is invalid');
  }
  if (integration.state !== 'configured') {
    throw new Ws28ContactError(EC.contactNotConfigured, 'Cost/privacy preview requires a configured live contact integration');
  }
  if (!isPlainObject(opts.identity)) {
    throw new Ws28ContactError(EC.invalidOptions, 'Cost/privacy preview requires a synthetic/trusted identity object');
  }
  const identity = opts.identity;
  const review = buildFormsCostPrivacyReview({
    jobId: identity.jobId,
    githubUserId: identity.githubUserId,
    cloudflareAccountId: identity.cloudflareAccountId,
    pagesProjectId: identity.pagesProjectId,
    formsDigest: identity.formsDigest,
    retentionDays: integration.limits.retentionDays,
    maxSubmissionsPerDay: integration.limits.maxSubmissionsPerDay,
    maxBodyBytes: integration.limits.maxBodyBytes,
    costApproved: integration.consent.costApproved,
    privacyApproved: integration.consent.privacyApproved,
    budgetPlanDigest: identity.budgetPlanDigest ?? null
  });
  return freezeDeep({
    schema: WS28_TOOLKIT_SCHEMA,
    version: WS28_TOOLKIT_VERSION,
    ok: review.status === 'awaiting_cost_privacy_storage',
    provider: 'customer-forms',
    reviewOnly: true,
    stored: false,
    status: review.status,
    reason: review.reason ?? null,
    approvalDigest: review.approvalDigest ?? null,
    plan: review.plan ?? null,
    createResources: false,
    canActivate: false,
    canWrite: false,
    providerCalls: false
  });
}

export function planTurnstileFormReview(input = {}) {
  return buildTurnstileFormReviewPlan(input);
}

export function verifyContactSubmissionWithApprovedToolkit(options = {}) {
  const opts = requireOptions(options);
  const pure = verifyContactSubmission(opts);
  if (!['integration', 'submission', 'evidence', 'review', 'receipt', 'publication', 'now']
    .some(key => Object.hasOwn(opts, key)) || !Object.hasOwn(opts, 'integration')) {
    return pure;
  }
  const actual = verifyFormsLiveEvidence({
    evidence: opts.evidence,
    review: opts.review,
    receipt: opts.receipt,
    publication: opts.publication,
    now: opts.now
  });
  const toolkitVerdict = {
    ok: actual.ok === true,
    code: actual.code ?? null,
    problems: actual.problems ? [...actual.problems] : [],
    promotion: actual.promotion ?? null
  };
  if (!pure.ok) {
    return freezeDeep({
      ...pure,
      verifiedBy: 'onboarding/ws7-forms/proof.mjs#verifyFormsLiveEvidence',
      toolkitVerdict
    });
  }
  if (actual.ok !== true) {
    const problems = actual.problems && actual.problems.length > 0
      ? [...actual.problems]
      : [actual.code || EC.verificationFailed];
    return freezeDeep({
      schema: pure.schema,
      version: pure.version,
      ok: false,
      status: 'submitted',
      verified: false,
      promotion: null,
      code: actual.code || problems[0],
      problems,
      errors: [makeWs28Error({
        code: actual.code || problems[0],
        path: 'verification',
        message: 'Contact submission verification was refused by the approved toolkit'
      })],
      submissionId: pure.submissionId,
      simulated: pure.simulated,
      providerCalled: false,
      externalSend: false,
      verification: null,
      verifiedBy: 'onboarding/ws7-forms/proof.mjs#verifyFormsLiveEvidence',
      toolkitVerdict
    });
  }
  return carryVerification(pure, freezeDeep({
    ...pure,
    verifiedBy: 'onboarding/ws7-forms/proof.mjs#verifyFormsLiveEvidence',
    toolkitVerdict
  }));
}
