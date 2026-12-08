// Common review bundle.
//
// Every provisioning service shows the owner the same review shape before any
// provider write: the exact WS2 approval envelope, the WS3 scope/cost/privacy
// consent records, the redacted mutation-plan preview and the expiry. This
// module builds it once so no per-service flow re-implements review copy.
//
// The review is a projection, never a decision. The owner's approval arrives
// separately (the WS2 envelope signed by the trusted server); this bundle is
// what the owner sees on screen and what the checkpoint later proves with the
// three consent digests.

import {
  buildApprovalRequest,
  deepFreeze,
  digestOf,
  getService,
  isDigest,
  manifestDigest,
  validateManifest
} from '../../src/ws2-provisioning/index.mjs';
import { assertNoCredentialMaterial } from '../../src/ws2-provisioning/manifest.mjs';
import {
  SERVICE_COST_POLICY,
  assertCostReviewReady,
  assertPrivacyReviewReady,
  costConsentCopy,
  evaluateCostReview,
  planPrivacyReview,
  planScopeRequest,
  privacyConsentCopy,
  scopeConsentCopy
} from '../../src/ws3-security/index.mjs';
import { previewMutationPlan, validateMutationPlan } from './plans.mjs';
import { fail } from './errors.mjs';

export const REVIEW_VERSION = 1;
export const REVIEW_KIND = 'launch-and-own-provisioning-review';
export const DEFAULT_APPROVAL_LIFETIME_SECONDS = 600;

const CONSENT_RECORD_KEYS = Object.freeze(['record', 'digest']);

const isPlainObject = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

export function buildConsentRecords({
  manifest, planEvidence = null, usage = {}, costAcknowledgement = false,
  privacyAcknowledgement = false, now
} = {}) {
  const normalized = validateManifest(manifest);
  const serviceId = normalized.service;
  getService(serviceId);
  if (!Number.isSafeInteger(now) || now < 1) {
    fail('invalid_review_time', 'now must be an epoch second');
  }

  const scope = scopeConsentCopy(serviceId, planScopeRequest({ serviceId }));
  const privacyReview = planPrivacyReview({
    serviceId,
    classification: normalized.facts.dataClassification,
    retentionDays: normalized.facts.retentionDays,
    deletionPlan: normalized.facts.deletionPlan ?? 'none',
    acknowledged: privacyAcknowledgement === true,
    now
  });
  const privacy = privacyConsentCopy(privacyReview);

  const costPolicy = SERVICE_COST_POLICY[serviceId];
  if (!costPolicy) fail('cost_policy_missing', 'No WS3 cost policy for ' + serviceId);
  let costReview;
  if (costPolicy.review === 'reviewed') {
    if (!planEvidence) {
      fail('cost_review_required', 'A reviewed service needs fresh plan evidence before review');
    }
    costReview = evaluateCostReview({
      serviceId,
      planEvidence,
      usage,
      acknowledgement: costAcknowledgement,
      expectedAccountId: normalized.fence.account.accountId,
      now
    });
  } else {
    costReview = evaluateCostReview({ serviceId, now });
  }
  const cost = costConsentCopy(costReview);

  const records = {
    scope: deepFreeze({ record: scope, digest: digestOf(scope) }),
    privacy: deepFreeze({ record: privacy, digest: digestOf(privacy) }),
    cost: deepFreeze({ record: cost, digest: digestOf(cost) })
  };
  for (const key of Object.keys(records)) {
    if (!isPlainObject(records[key]) ||
        Object.keys(records[key]).sort().join(',') !== CONSENT_RECORD_KEYS.slice().sort().join(',')) {
      fail('invalid_consent_record', 'A consent record is malformed');
    }
  }
  return deepFreeze({
    v: REVIEW_VERSION,
    records: deepFreeze({
      scope: records.scope,
      cost: records.cost,
      privacy: records.privacy
    }),
    reviews: deepFreeze({ cost: costReview, privacy: privacyReview })
  });
}

// The binding proof for finding "consent drafts with the right digest shape":
// consent is only usable when WS3 itself derives the exact records for the
// reviewed manifest, tenant and service. Scope and privacy copies are
// deterministic from the manifest, so they are recomputed here and must match
// byte for byte. The cost and privacy reviews are digest-verified envelopes
// (a tampered review cannot re-derive its own digest), the cost review names
// the executing account when a plan was measured, and every record must name
// the reviewed service. A consent bundle built for another manifest, tenant
// or service is refused before any review or authorization records it.
export function assertConsentBound(consent, manifest, { now } = {}) {
  const normalized = validateManifest(manifest);
  if (!isPlainObject(consent) || !isPlainObject(consent.records) || !isPlainObject(consent.reviews)) {
    fail('invalid_consent_record', 'Consent records with their reviews are required');
  }
  const at = now ?? Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(at) || at < 1) {
    fail('invalid_review_time', 'now must be an epoch second');
  }
  const serviceId = normalized.service;
  getService(serviceId);

  const scope = scopeConsentCopy(serviceId, planScopeRequest({ serviceId }));
  if (!isPlainObject(consent.records.scope?.record) ||
      digestOf(consent.records.scope.record) !== digestOf(scope) ||
      consent.records.scope.digest !== digestOf(scope)) {
    fail('consent_not_bound', 'The scope consent was not derived for this service');
  }

  const facts = normalized.facts;
  const privacyReview = planPrivacyReview({
    serviceId,
    classification: facts.dataClassification,
    retentionDays: facts.retentionDays,
    deletionPlan: facts.deletionPlan ?? 'none',
    acknowledged: consent.records.privacy?.record?.acknowledged === true,
    now: at
  });
  const privacy = privacyConsentCopy(privacyReview);
  if (!isPlainObject(consent.records.privacy?.record) ||
      digestOf(consent.records.privacy.record) !== digestOf(privacy) ||
      consent.records.privacy.digest !== digestOf(privacy)) {
    fail('consent_not_bound', 'The privacy consent was not derived for this manifest');
  }
  const recordedPrivacyReview = consent.reviews.privacy;
  if (!isPlainObject(recordedPrivacyReview) ||
      recordedPrivacyReview.serviceId !== serviceId ||
      recordedPrivacyReview.classification !== facts.dataClassification ||
      recordedPrivacyReview.retentionDays !== facts.retentionDays ||
      recordedPrivacyReview.deletionPlan !== (facts.deletionPlan ?? 'none')) {
    fail('consent_not_bound', 'The privacy review does not describe this manifest');
  }
  const { digest: privacyDigest, ...privacyPayload } = recordedPrivacyReview;
  if (!isDigest(privacyDigest) || digestOf(privacyPayload) !== privacyDigest) {
    fail('invalid_consent_record', 'The privacy review does not match its own digest');
  }

  const costRecord = consent.records.cost?.record;
  if (!isPlainObject(costRecord) || costRecord.serviceId !== serviceId ||
      consent.records.cost.digest !== digestOf(costRecord)) {
    fail('consent_not_bound', 'The cost consent was not derived for this service');
  }
  const costReview = consent.reviews.cost;
  if (!isPlainObject(costReview) || costReview.serviceId !== serviceId) {
    fail('consent_not_bound', 'The cost review does not describe this service');
  }
  const { digest: costDigest, ...costPayload } = costReview;
  if (!isDigest(costDigest) || digestOf(costPayload) !== costDigest) {
    fail('invalid_consent_record', 'The cost review does not match its own digest');
  }
  if (costReview.acknowledged !== costRecord.acknowledged) {
    fail('invalid_consent_record', 'The cost consent and its review disagree on acknowledgement');
  }
  if (costReview.plan && costReview.plan.accountId !== normalized.fence.account.accountId) {
    fail('consent_not_bound', 'The cost review measured another account than the manifest fence');
  }
  return true;
}

// The wiring stream calls this before accepting an owner decision: the consent
// records must be ready (acknowledged where the policy requires it) or the
// approval cannot start an execution.
export function assertConsentRecordsReady(consent) {
  if (!isPlainObject(consent) || !isPlainObject(consent.reviews)) {
    fail('invalid_consent_record', 'Consent records with their reviews are required');
  }
  assertCostReviewReady(consent.reviews.cost);
  assertPrivacyReviewReady(consent.reviews.privacy);
  return true;
}

export function consentDigestsOf(consent) {
  if (!isPlainObject(consent) || !isPlainObject(consent.records)) {
    fail('invalid_consent_record', 'Consent records are required');
  }
  for (const key of ['scope', 'cost', 'privacy']) {
    const entry = consent.records[key];
    if (!isPlainObject(entry) ||
        Object.keys(entry).sort().join(',') !== CONSENT_RECORD_KEYS.slice().sort().join(',') ||
        !isDigest(entry.digest) || !isPlainObject(entry.record)) {
      fail('invalid_consent_record', 'The ' + key + ' consent record is malformed');
    }
  }
  return deepFreeze({
    scope: consent.records.scope.digest,
    cost: consent.records.cost.digest,
    privacy: consent.records.privacy.digest
  });
}

export function buildReviewBundle({
  manifest, preflight, plan, consent, approvalId,
  issuedAt, lifetimeSeconds = DEFAULT_APPROVAL_LIFETIME_SECONDS, baseManifest
} = {}) {
  const normalized = validateManifest(manifest);
  if (typeof approvalId !== 'string' || !/^[a-f0-9]{32}$/.test(approvalId)) {
    fail('invalid_approval_id', 'approvalId must be 32 lowercase hex characters');
  }
  if (!Number.isSafeInteger(issuedAt) || issuedAt < 1) {
    fail('invalid_review_time', 'issuedAt must be an epoch second');
  }
  if (!Number.isSafeInteger(lifetimeSeconds) || lifetimeSeconds < 1 || lifetimeSeconds > 3600) {
    fail('invalid_review_time', 'An approval request may live at most one hour');
  }
  const checkedPlan = validateMutationPlan(plan);
  if (checkedPlan.manifestDigest !== manifestDigest(normalized)) {
    fail('plan_manifest_mismatch', 'The mutation plan belongs to another manifest');
  }
  if (!isPlainObject(consent) || !isPlainObject(consent.records)) {
    fail('invalid_consent_record', 'Consent records are required for a review bundle');
  }

  const approvalRequest = buildApprovalRequest({
    manifest: normalized,
    preflight,
    approvalId,
    issuedAt,
    expiresAt: issuedAt + lifetimeSeconds,
    baseManifest
  });

  const payload = deepFreeze({
    v: REVIEW_VERSION,
    kind: REVIEW_KIND,
    service: normalized.service,
    decision: normalized.kind,
    fenceDigest: checkedPlan.fenceDigest,
    siteId: checkedPlan.siteId,
    manifestDigest: manifestDigest(normalized),
    capabilityDigest: preflight.digest,
    approvalId,
    approvalDigest: approvalRequest.approvalDigest,
    expiresAt: approvalRequest.expiresAt,
    planPreview: previewMutationPlan(checkedPlan),
    consent: deepFreeze({
      scope: consent.records.scope.record,
      cost: consent.records.cost.record,
      privacy: consent.records.privacy.record
    }),
    manualSteps: approvalRequest.manualSteps
  });
  assertNoCredentialMaterial(payload, '$review');
  // The exact envelope the owner decided on travels with the bundle, so the
  // authorization phase can bind the accepted decision to the review that
  // showed it instead of accepting any other valid envelope for the same
  // manifest.
  return deepFreeze({
    bundle: deepFreeze({ ...payload, reviewDigest: digestOf(payload) }),
    approvalRequest
  });
}
