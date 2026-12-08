// The common review bundle (WS4).
//
// Every service shows the owner the same review shape before any provider
// write: the exact WS2 approval envelope, the three WS3 consent records, the
// redacted mutation-plan preview and the expiry. The bundle is a projection —
// the approval envelope the owner signs is built by the trusted server, and
// its digest must equal what the bundle showed.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildApprovalRequest,
  buildPreflightReport,
  manifestDigest,
  validateManifest
} from '../../src/ws2-provisioning/index.mjs';
import {
  assertConsentRecordsReady,
  buildConsentRecords,
  buildReviewBundle,
  consentDigestsOf
} from '../../onboarding/ws4-orchestration/index.mjs';
import {
  buildMutationPlan
} from '../../onboarding/ws4-orchestration/index.mjs';
import {
  FENCE,
  NOW,
  makeManifest,
  makeSnapshot,
  makeUninstallManifest
} from '../fixtures/ws2-provisioning/scenario.mjs';
import { FORMS_USAGE, planEvidence } from './scenario.mjs';

const APPROVAL_ID = '7e'.repeat(16);

function throwsCode(fn, code) {
  assert.throws(fn, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

function zipReviewPieces() {
  const manifest = makeManifest('zip_launch');
  const preflight = buildPreflightReport({ manifest, capabilitySnapshot: makeSnapshot(), now: NOW + 1 });
  const plan = buildMutationPlan({ manifest, preflight });
  return { manifest, preflight, plan };
}

test('a zip review builds the three consent records without extra evidence', () => {
  const { manifest } = zipReviewPieces();
  const consent = buildConsentRecords({ manifest, now: NOW + 2 });
  assert.deepEqual(Object.keys(consent.records).sort(), ['cost', 'privacy', 'scope']);
  for (const key of Object.keys(consent.records)) {
    assert.equal(typeof consent.records[key].digest, 'string');
    assert.equal(consent.records[key].digest.length, 64);
    assert.equal(typeof consent.records[key].record, 'object');
    assert.equal(typeof consent.records[key].record.kind, 'string');
  }
  assert.equal(assertConsentRecordsReady(consent), true);
  const digests = consentDigestsOf(consent);
  assert.deepEqual(Object.keys(digests).sort(), ['cost', 'privacy', 'scope']);
});

test('a reviewed service cannot reach a ready consent record without evidence and acknowledgement', () => {
  const manifest = makeManifest('forms');
  // No plan evidence at all: the review cannot even be built.
  throwsCode(() => buildConsentRecords({ manifest, now: NOW + 2 }), 'cost_review_required');
  // Plan evidence without current usage measurements blocks the cost review.
  const missingUsage = buildConsentRecords({
    manifest, now: NOW + 2, planEvidence: planEvidence()
  });
  throwsCode(() => assertConsentRecordsReady(missingUsage), 'cost_review_not_ready');
  // A reviewed service also needs the cost acknowledgement itself.
  const unacknowledgedCost = buildConsentRecords({
    manifest, now: NOW + 2, planEvidence: planEvidence(), usage: FORMS_USAGE
  });
  throwsCode(() => assertConsentRecordsReady(unacknowledgedCost), 'cost_review_not_ready');
  // Personal data needs an explicit privacy acknowledgement too.
  const unacknowledgedPrivacy = buildConsentRecords({
    manifest, now: NOW + 2, planEvidence: planEvidence(), usage: FORMS_USAGE,
    costAcknowledgement: true
  });
  throwsCode(() => assertConsentRecordsReady(unacknowledgedPrivacy), 'privacy_review_not_ready');
  const acknowledged = buildConsentRecords({
    manifest, now: NOW + 2, planEvidence: planEvidence(), usage: FORMS_USAGE,
    costAcknowledgement: true, privacyAcknowledgement: true
  });
  assert.equal(assertConsentRecordsReady(acknowledged), true);
});

test('a consent record with the wrong shape is refused', () => {
  throwsCode(() => consentDigestsOf({ records: { scope: {} } }), 'invalid_consent_record');
  throwsCode(() => consentDigestsOf(null), 'invalid_consent_record');
});

test('the review bundle shows exactly the envelope the server will build', () => {
  const { manifest, preflight, plan } = zipReviewPieces();
  const consent = buildConsentRecords({ manifest, now: NOW + 2 });
  const bundle = buildReviewBundle({
    manifest, preflight, plan, consent, approvalId: APPROVAL_ID, issuedAt: NOW + 2
  });
  assert.equal(bundle.kind, 'launch-and-own-provisioning-review');
  assert.equal(bundle.approvalId, APPROVAL_ID);
  assert.equal(bundle.expiresAt, NOW + 2 + 600);
  assert.ok(bundle.planPreview.steps.length === 4);
  assert.deepEqual(Object.keys(bundle.consent).sort(), ['cost', 'privacy', 'scope']);
  // The owner approves the exact envelope: same manifest, preflight and id
  // produce the same approval digest the bundle displayed.
  const approval = buildApprovalRequest({
    manifest, preflight, approvalId: APPROVAL_ID, issuedAt: NOW + 2, expiresAt: NOW + 2 + 600
  });
  assert.equal(bundle.approvalDigest, approval.approvalDigest);
  assert.equal(bundle.reviewDigest.length, 64);
});

test('a review bundle refuses mismatched plans, ids and lifetimes', () => {
  const { manifest, preflight, plan } = zipReviewPieces();
  const consent = buildConsentRecords({ manifest, now: NOW + 2 });
  const otherPlan = buildMutationPlan({
    manifest: makeManifest('forms'),
    preflight: buildPreflightReport({
      manifest: makeManifest('forms'), capabilitySnapshot: makeSnapshot(), now: NOW + 1
    })
  });
  throwsCode(() => buildReviewBundle({
    manifest, preflight, plan: otherPlan, consent, approvalId: APPROVAL_ID, issuedAt: NOW + 2
  }), 'plan_manifest_mismatch');
  throwsCode(() => buildReviewBundle({
    manifest, preflight, plan, consent, approvalId: 'not-hex', issuedAt: NOW + 2
  }), 'invalid_approval_id');
  throwsCode(() => buildReviewBundle({
    manifest, preflight, plan, consent, approvalId: APPROVAL_ID, issuedAt: NOW + 2,
    lifetimeSeconds: 3601
  }), 'invalid_review_time');
  throwsCode(() => buildReviewBundle({
    manifest, preflight, plan, consent, approvalId: APPROVAL_ID, issuedAt: 0
  }), 'invalid_review_time');
});

test('an uninstall review threads the base manifest into its approval scope', () => {
  const base = makeManifest('zip_launch');
  const manifest = makeUninstallManifest(base, {
    dispositions: { repository: 'retain', files: 'retain', pages_project: 'delete', analytics_site: 'delete' },
    approvalDigest: '9'.repeat(64)
  });
  const preflight = buildPreflightReport({ manifest, capabilitySnapshot: makeSnapshot(), now: NOW + 1 });
  const plan = buildMutationPlan({ manifest, preflight, baseManifest: base });
  const consent = buildConsentRecords({ manifest, now: NOW + 2 });
  const bundle = buildReviewBundle({
    manifest, preflight, plan, consent, approvalId: APPROVAL_ID, issuedAt: NOW + 2, baseManifest: base
  });
  assert.equal(bundle.decision, 'uninstall');
  assert.equal(bundle.planPreview.steps.length, 2);
  // Without the base the bundle cannot even build the approval scope.
  throwsCode(() => buildReviewBundle({
    manifest, preflight, plan, consent, approvalId: APPROVAL_ID, issuedAt: NOW + 2
  }), 'base_required');
});

test('the bundle never carries manifest params or fence identities', () => {
  const { manifest, preflight, plan } = zipReviewPieces();
  const consent = buildConsentRecords({ manifest, now: NOW + 2 });
  const bundle = buildReviewBundle({
    manifest, preflight, plan, consent, approvalId: APPROVAL_ID, issuedAt: NOW + 2
  });
  const serialized = JSON.stringify(bundle);
  assert.equal(serialized.includes('expectedHeadOid'), false);
  assert.equal(serialized.includes('"fence"'), false);
  assert.equal(validateManifest(manifest).fence.site.slug, 'willow-studio');
  assert.equal(serialized.includes('willow-owner'), false);
});
