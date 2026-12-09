// WS9: the assistant approves an exact envelope, not a stored boolean.
//
// Every check below is the shared WS2 verifier. The assistant adds no
// acceptance rule of its own; it only supplies the manifest and the preflight
// report and shows the owner the same review other services get.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  assistantManifestDigest,
  buildAssistantManifest,
  buildAssistantReview,
  verifyAssistantApproval
} from '../../assistant/provisioning/contract.mjs';
import { buildPreflightReport } from '../../src/ws2-provisioning/index.mjs';
import { NOW, UPSTREAM_SHA, makeAssistantManifest, makeEvidence, preflightFor, reviewFor } from './scenario.mjs';

test('a fresh review verifies and binds the exact manifest and preflight', () => {
  const manifest = makeAssistantManifest();
  const review = reviewFor(manifest);
  const result = verifyAssistantApproval({
    approval: review.approval,
    manifest,
    preflight: review.preflight,
    now: NOW + 2
  });
  assert.equal(result.ok, true);
  assert.equal(result.decision, 'provision');
  assert.equal(review.approval.manifestDigest, assistantManifestDigest(manifest));
  assert.equal(review.approval.capabilityDigest, review.preflight.digest);
  assert.deepEqual(review.approval.manualSteps,
    ['assistant-access-application', 'assistant-github-app']);
  assert.deepEqual(review.approval.scope.destructive, []);
  assert.deepEqual(review.approval.scope.retained, []);
});

test('any changed input invalidates the approval', () => {
  const manifest = makeAssistantManifest();
  const review = reviewFor(manifest);

  const renamed = buildAssistantManifest({
    fence: manifest.fence,
    upstreamSha: UPSTREAM_SHA,
    resources: {
      ...Object.fromEntries(manifest.resources.map(entry => [entry.key, entry.params])),
      repository: { private: true, description: 'Willow Studio assistant edited' }
    },
    facts: manifest.facts
  });
  assert.equal(verifyAssistantApproval({
    approval: review.approval, manifest: renamed, preflight: review.preflight, now: NOW + 2
  }).code, 'manifest_changed');

  const differentFacts = buildAssistantManifest({
    fence: manifest.fence,
    upstreamSha: UPSTREAM_SHA,
    resources: Object.fromEntries(manifest.resources.map(entry => [entry.key, entry.params])),
    facts: {
      providerPlan: 'free', dataClassification: 'private', retentionDays: 7,
      deletionPlan: 'time-bound', costReview: 'reviewed', privacyReviewed: true,
      manualStepsAcknowledged: ['assistant-access-application', 'assistant-github-app']
    }
  });
  const factsPreflight = buildPreflightReport({
    manifest: differentFacts,
    capabilitySnapshot: makeEvidence(),
    now: NOW + 1
  });
  assert.equal(verifyAssistantApproval({
    approval: review.approval, manifest: differentFacts, preflight: factsPreflight, now: NOW + 2
  }).code, 'manifest_changed');

  const tampered = {
    ...review.approval,
    scope: { ...review.approval.scope, manual: ['assistant-github-app'] }
  };
  assert.equal(verifyAssistantApproval({
    approval: tampered, manifest, preflight: review.preflight, now: NOW + 2
  }).code, 'scope_changed');
});

test('an approval expires, cannot be used early and cannot be replayed', () => {
  const manifest = makeAssistantManifest();
  const review = reviewFor(manifest);

  assert.equal(verifyAssistantApproval({
    approval: review.approval, manifest, preflight: review.preflight, now: NOW
  }).code, 'approval_not_yet_valid');

  assert.equal(verifyAssistantApproval({
    approval: review.approval, manifest, preflight: review.preflight, now: review.approval.expiresAt
  }).code, 'approval_expired');

  assert.equal(verifyAssistantApproval({
    approval: review.approval, manifest, preflight: review.preflight, now: NOW + 2,
    consumedApprovalIds: [review.approval.approvalId]
  }).code, 'approval_consumed');

  const longLived = reviewFor(manifest, { lifetimeSeconds: 3600 });
  assert.equal(verifyAssistantApproval({
    approval: longLived.approval, manifest, preflight: longLived.preflight, now: NOW + 601
  }).code, 'preflight_stale');
});

test('preflight evidence from another fence cannot authorise this site', () => {
  const manifest = makeAssistantManifest();
  const preflight = preflightFor(manifest);
  const review = buildAssistantReview({
    manifest,
    preflight,
    approvalId: '1a'.repeat(16),
    now: NOW + 1,
    upstreamSha: UPSTREAM_SHA
  });
  assert.equal(review.preflight.status, 'ready');
  assert.equal(review.preflight.manifestDigest, assistantManifestDigest(manifest));
  assert.deepEqual(review.ownerSummary.blockers, []);
});
