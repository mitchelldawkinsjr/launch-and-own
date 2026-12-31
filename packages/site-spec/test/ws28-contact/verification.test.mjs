// WS28 verification tests: correlate WS7 live evidence with an offline mock
// submission, refuse stale/substituted/tampered evidence, keep callbacks
// uninvoked and prove parity with the existing onboarding/ws7-forms proof
// verifier. No provider is called and no availability is promoted.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as ws28 from '../../src/ws28-contact/index.js';
import * as ws28Toolkit from '../../src/ws28-contact/toolkit.js';
import * as ws28Verify from '../../src/ws28-contact/verify.js';
import { verifyFormsLiveEvidence } from '../../../../onboarding/ws7-forms/proof.mjs';
import {
  NOW,
  SUBMITTED_AT,
  WORKER_URL,
  liveConfig,
  syntheticEvidenceBundle,
  syntheticReview,
  validFields
} from './fixtures.mjs';

function setup(overrides = {}) {
  const live = ws28.resolveContactIntegration({ config: liveConfig(overrides.config) });
  const submitted = ws28.simulateContactSubmission({
    integration: live,
    input: { fields: validFields(), turnstileToken: 'tok_valid_00000001' },
    now: SUBMITTED_AT
  });
  assert.equal(submitted.ok, true);
  const bundle = syntheticEvidenceBundle({ submission: submitted.submission, overrides: overrides.bundle });
  return { live, submitted, bundle };
}

function withNoFetch(fn) {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    throw new Error('network is forbidden in WS28 verification');
  };
  try {
    const value = fn();
    return { value, calls };
  } finally {
    globalThis.fetch = original;
  }
}

test('a mock submission is only submitted until correlated WS7 evidence verifies it; verified stays owner-acceptance-gated', () => {
  const { live, submitted, bundle } = setup();
  assert.equal(submitted.status, 'submitted');
  assert.equal(submitted.verified, false);
  assert.equal(submitted.simulated, true);

  const { value: verified, calls } = withNoFetch(() => ws28.verifyContactSubmission({
    integration: live,
    submission: submitted,
    ...bundle,
    now: NOW
  }));
  assert.equal(calls, 0);
  assert.equal(verified.ok, true);
  assert.equal(verified.status, 'verified');
  assert.equal(verified.verified, true);
  assert.equal(verified.promotion, 'requires_owner_acceptance');
  assert.equal(verified.simulated, true);
  assert.equal(verified.providerCalled, false);
  assert.equal(verified.externalSend, false);
  assert.equal(verified.submissionId, submitted.submission.id);
  assert.equal(verified.verification.kind, 'ws7-forms-live-evidence');
  assert.equal(verified.verification.reviewDigest, bundle.review.reviewDigest);
  assert.equal(verified.verification.promotion, 'requires_owner_acceptance');
  assert.match(verified.verification.note, /live service acceptance/i);

  // Accepting the submission record directly behaves identically.
  const direct = ws28.verifyContactSubmission({
    integration: live,
    submission: submitted.submission,
    ...bundle,
    now: NOW
  });
  assert.equal(direct.ok, true);
  assert.equal(direct.status, 'verified');

  // The existing WS7 verifier agrees on this exact evidence.
  const actual = verifyFormsLiveEvidence({ ...bundle, now: NOW });
  assert.equal(actual.ok, true);
  assert.equal(actual.promotion, 'requires_owner_acceptance');
  assert.equal(actual.submissionId, submitted.submission.id);

  // Toolkit bridge invokes the real WS7 verifier and reports agreement.
  const { value: viaToolkit, calls: toolkitCalls } = withNoFetch(() =>
    ws28Toolkit.verifyContactSubmissionWithApprovedToolkit({
      integration: live,
      submission: submitted,
      ...bundle,
      now: NOW
    }));
  assert.equal(toolkitCalls, 0);
  assert.equal(viaToolkit.ok, true);
  assert.equal(viaToolkit.status, 'verified');
  assert.equal(viaToolkit.verified, true);
  assert.equal(viaToolkit.promotion, 'requires_owner_acceptance');
  assert.equal(viaToolkit.verifiedBy, 'onboarding/ws7-forms/proof.mjs#verifyFormsLiveEvidence');
  assert.equal(viaToolkit.toolkitVerdict.ok, true);
  assert.equal(viaToolkit.toolkitVerdict.promotion, 'requires_owner_acceptance');
  assert.equal(viaToolkit.providerCalled, false);
});

test('unconfigured/demo integrations and mismatched submission records cannot reach verified', () => {
  const unconfigured = ws28.resolveContactIntegration();
  const demo = ws28.resolveContactIntegration({ config: { enabled: true, mode: 'demo' } });
  const { live, submitted, bundle } = setup();

  for (const integration of [unconfigured, demo]) {
    const result = ws28.verifyContactSubmission({
      integration,
      submission: submitted,
      ...bundle,
      now: NOW
    });
    assert.equal(result.ok, false);
    assert.equal(result.verified, false);
    assert.equal(result.code, 'contact_not_configured');
    assert.equal(result.status, integration.state);
  }

  const otherWorker = ws28.resolveContactIntegration({
    config: liveConfig({
      contactForm: { workerUrl: 'https://other-form.acct.workers.dev', sitekey: 'sitekey-12345678' }
    })
  });
  const wrongWorker = ws28.verifyContactSubmission({
    integration: otherWorker,
    submission: submitted,
    ...bundle,
    now: NOW
  });
  assert.equal(wrongWorker.ok, false);
  assert.equal(wrongWorker.verified, false);
  assert.equal(wrongWorker.status, 'rejected');
  assert.equal(wrongWorker.code, 'worker_mismatch');

  const wrongSitekey = ws28.verifyContactSubmission({
    integration: ws28.resolveContactIntegration({
      config: liveConfig({ contactForm: { workerUrl: WORKER_URL, sitekey: 'sitekey-99999999' } })
    }),
    submission: submitted,
    ...bundle,
    now: NOW
  });
  assert.equal(wrongSitekey.ok, false);
  assert.equal(wrongSitekey.code, 'sitekey_mismatch');

  const badRecord = ws28.verifyContactSubmission({
    integration: live,
    submission: { ...submitted.submission, fieldsDigest: 'not-a-digest' },
    ...bundle,
    now: NOW
  });
  assert.equal(badRecord.ok, false);
  assert.equal(badRecord.code, 'invalid_submission');

  const missingRecord = ws28.verifyContactSubmission({ integration: live, ...bundle, now: NOW });
  assert.equal(missingRecord.ok, false);
  assert.equal(missingRecord.code, 'invalid_submission');
});

test('stale, tampered or substituted evidence is refused and never upgrades the submission', () => {
  const { live, submitted, bundle } = setup();
  const base = { integration: live, submission: submitted, now: NOW };

  // Each case matches the existing WS7 verifier's primary problem code.
  const parityCases = [
    ['not live evidence', { evidence: { ...bundle.evidence, kind: 'forms-local-contract-proof', source: 'injected-customer-d1', liveProvider: false } }, 'source_not_live'],
    ['changed review digest', { evidence: { ...bundle.evidence, reviewDigest: 'c'.repeat(64) } }, 'review_changed'],
    ['changed consent digest', { evidence: { ...bundle.evidence, consent: { ...bundle.evidence.consent, approvalDigest: 'd'.repeat(64) } } }, 'consent_mismatch'],
    ['future consent time', { evidence: { ...bundle.evidence, consent: { ...bundle.evidence.consent, approvedAt: NOW + 100 } } }, 'consent_time_invalid'],
    ['wrong site origin', { evidence: { ...bundle.evidence, siteUrl: 'https://evil.example/contact' } }, 'site_url_invalid'],
    ['rejected Siteverify', { evidence: { ...bundle.evidence, siteverify: { ...bundle.evidence.siteverify, accepted: false } } }, 'siteverify_not_accepted'],
    ['unauthenticated owner readback', { evidence: { ...bundle.evidence, ownerReadback: { ...bundle.evidence.ownerReadback, authenticated: false } } }, 'owner_readback_invalid'],
    ['platform or wrong database readback', { evidence: { ...bundle.evidence, ownerReadback: { ...bundle.evidence.ownerReadback, databaseId: 'b89fb8aa-67a2-49fa-b48c-584e305b5bb2' } } }, 'owner_readback_invalid'],
    ['bad submission status', { evidence: { ...bundle.evidence, submission: { ...bundle.evidence.submission, status: 500 } } }, 'submission_invalid'],
    ['receipt mismatch', { receipt: { ...bundle.receipt, databaseId: '22222222-3333-4444-5555-666666666666' } }, 'activation_receipt_mismatch'],
    ['receipt worker mismatch', { receipt: { ...bundle.receipt, workerUrl: 'https://other-form.acct.workers.dev' } }, 'activation_receipt_mismatch'],
    ['publication commit mismatch', { publication: { ...bundle.publication, productionCommitSha: 'c'.repeat(40) } }, 'publication_mismatch'],
    ['publication endpoint mismatch', { publication: { ...bundle.publication, submissionEndpoint: 'https://elsewhere.example/submit' } }, 'publication_mismatch'],
    ['missing review', { review: undefined }, 'review_changed']
  ];

  for (const [label, changes, expectedCode] of parityCases) {
    const input = { ...base, ...bundle, ...changes };
    const pureResult = ws28.verifyContactSubmission(input);
    assert.equal(pureResult.ok, false, label);
    assert.equal(pureResult.status, 'submitted', label);
    assert.equal(pureResult.verified, false, label);
    assert.equal(pureResult.promotion, null, label);
    assert.equal(pureResult.code, expectedCode, label + ': ' + JSON.stringify(pureResult.problems));

    const actual = verifyFormsLiveEvidence({
      evidence: input.evidence,
      review: input.review,
      receipt: input.receipt,
      publication: input.publication,
      now: NOW
    });
    assert.equal(pureResult.ok, actual.ok, label + ' parity ok');
    assert.equal(pureResult.code, actual.code, label + ' parity code');

    const toolkitResult = ws28Toolkit.verifyContactSubmissionWithApprovedToolkit(input);
    assert.equal(toolkitResult.ok, false, label);
    assert.equal(toolkitResult.verified, false, label);
    assert.equal(toolkitResult.code, expectedCode, label + ' toolkit');
  }
});

test('evidence substituted to another worker or submission is refused by WS28 binding checks', () => {
  const { live, submitted, bundle } = setup();
  const base = { integration: live, submission: submitted, now: NOW };

  // A syntactically valid worker URL that does not match this integration.
  const wrongWorker = ws28.verifyContactSubmission({
    ...base,
    ...bundle,
    evidence: { ...bundle.evidence, workerUrl: 'https://other-form.acct.workers.dev' }
  });
  assert.equal(wrongWorker.ok, false);
  assert.equal(wrongWorker.code, 'worker_mismatch');

  // Same worker but another submission id.
  const otherId = 'sub-other-submission';
  const wrongSubmission = ws28.verifyContactSubmission({
    ...base,
    ...bundle,
    evidence: {
      ...bundle.evidence,
      submission: { ...bundle.evidence.submission, submissionId: otherId },
      ownerReadback: { ...bundle.evidence.ownerReadback, submissionId: otherId }
    }
  });
  assert.equal(wrongSubmission.ok, false);
  assert.equal(wrongSubmission.code, 'submission_mismatch');
  // Existing WS7 verifier alone cannot bind the submission to our record.
  assert.equal(verifyFormsLiveEvidence({
    evidence: {
      ...bundle.evidence,
      submission: { ...bundle.evidence.submission, submissionId: otherId },
      ownerReadback: { ...bundle.evidence.ownerReadback, submissionId: otherId }
    },
    review: bundle.review,
    receipt: bundle.receipt,
    publication: bundle.publication,
    now: NOW
  }).ok, true);

  // Stale timestamp/readback windows fail closed.
  for (const [changes, code] of [
    [{ evidence: { ...bundle.evidence, submission: { ...bundle.evidence.submission, submittedAt: SUBMITTED_AT - 1000 } } }, 'submission_invalid'],
    [{ evidence: { ...bundle.evidence, ownerReadback: { ...bundle.evidence.ownerReadback, readAt: SUBMITTED_AT - 1 } } }, 'owner_readback_invalid'],
    [{ evidence: { ...bundle.evidence, ownerReadback: { ...bundle.evidence.ownerReadback, readAt: NOW + 1 } } }, 'owner_readback_invalid'],
    [{ evidence: { ...bundle.evidence, ownerReadback: { ...bundle.evidence.ownerReadback, count: 0 } } }, 'owner_readback_invalid']
  ]) {
    const result = ws28.verifyContactSubmission({ ...base, ...bundle, ...changes });
    assert.equal(result.ok, false, code);
    assert.equal(result.code, code, JSON.stringify(result.problems));
  }

  // Simple synthetic local proof (the WS7 proof's own shape) is never accepted.
  const localProof = {
    ok: true,
    kind: 'forms-local-contract-proof',
    source: 'injected-customer-d1',
    liveProvider: false,
    promotionEligible: false,
    serverSiteverify: true,
    customerD1Bound: true
  };
  const localVerdict = ws28.verifyContactSubmission({
    ...base,
    ...bundle,
    evidence: localProof
  });
  assert.equal(localVerdict.ok, false);
  assert.equal(localVerdict.code, 'source_not_live');

  // A review created for another site/review digest does not verify this one.
  const otherReview = syntheticReview();
  assert.equal(otherReview.reviewDigest, bundle.review.reviewDigest);
  const mismatchedReview = {
    ...bundle.review,
    reviewDigest: 'e'.repeat(64)
  };
  const reviewMismatch = ws28.verifyContactSubmission({
    ...base,
    ...bundle,
    review: mismatchedReview
  });
  assert.equal(reviewMismatch.ok, false);
  assert.equal(reviewMismatch.code, 'review_changed');
});

test('verification refuses callbacks without invoking them and performs no network/provider action', () => {
  const { live, submitted, bundle } = setup();
  let callbacks = 0;
  const base = { integration: live, submission: submitted, ...bundle, now: NOW };

  for (const options of [
    { ...base, onVerified: () => callbacks++ },
    { ...base, evidence: { ...bundle.evidence, callback: () => callbacks++ } },
    { ...base, review: { ...bundle.review, then: () => callbacks++ } },
    { ...base, submission: { ...submitted, callback: () => callbacks++ } }
  ]) {
    assert.throws(
      () => ws28.verifyContactSubmission(options),
      error => error.code === 'callback_not_accepted' || error.code === 'unknown_option'
    );
  }
  assert.equal(callbacks, 0);

  const { calls } = withNoFetch(() => {
    ws28.verifyContactSubmission(base);
    ws28Toolkit.verifyContactSubmissionWithApprovedToolkit(base);
  });
  assert.equal(calls, 0);

  // Invalid timestamps and options are explicit.
  assert.throws(
    () => ws28.verifyContactSubmission({ ...base, now: -1 }),
    error => error.code === 'invalid_now'
  );
  assert.throws(
    () => ws28.verifyContactSubmission({ ...base, extra: true }),
    error => error.code === 'unknown_option'
  );
  assert.throws(
    () => ws28.verifyContactSubmission(null),
    error => error.code === 'invalid_options'
  );
});

test('F-001: the verified view refuses anything but a verification result for this integration', () => {
  const { live, submitted, bundle } = setup();
  const verified = ws28.verifyContactSubmission({ integration: live, submission: submitted, ...bundle, now: NOW });
  const other = ws28.resolveContactIntegration({
    config: liveConfig({ contactForm: { workerUrl: 'https://other-form.acct.workers.dev', sitekey: 'sitekey-12345678' } })
  });
  for (const [label, integration, submission] of [
    ['bare object', live, { status: 'verified', verified: true }],
    ['serialized copy', live, JSON.parse(JSON.stringify(verified))],
    ['other integration', other, verified]
  ]) {
    assert.throws(
      () => ws28.renderContactPage({ integration, view: 'verified', submission }),
      error => error.code === 'invalid_view',
      label
    );
  }
  const viaToolkit = ws28Toolkit.verifyContactSubmissionWithApprovedToolkit(
    { integration: live, submission: submitted, ...bundle, now: NOW });
  for (const result of [verified, viaToolkit]) {
    const page = ws28.renderContactPage({ integration: live, view: 'verified', submission: result });
    assert.match(page.html, /Simulation only/);
    assert.match(page.html, /Offline mock only/);
  }
});

test('F-002: a record whose content or time differs from what was submitted is refused', () => {
  const { live, submitted, bundle } = setup();
  const record = submitted.submission;
  const base = { integration: live, submission: record, ...bundle, now: NOW };
  const late = { ...bundle.evidence.submission, submittedAt: SUBMITTED_AT + 1 };
  for (const [label, changes] of [
    ['substituted fieldsDigest', { submission: { ...record, fieldsDigest: 'f'.repeat(64) } }],
    ['changed submittedAt', { submission: { ...record, submittedAt: SUBMITTED_AT + 1 } }],
    ['stripped mock provenance', { submission: { ...record, simulated: false } }],
    ['missing derivation inputs', { submission: { ...record, day: undefined, sequence: undefined } }],
    ['evidence reports another time', { evidence: { ...bundle.evidence, submission: late } }]
  ]) {
    for (const verify of [ws28.verifyContactSubmission, ws28Toolkit.verifyContactSubmissionWithApprovedToolkit]) {
      const result = verify({ ...base, ...changes });
      assert.equal(result.verified, false, label);
      assert.equal(result.code, 'submission_mismatch', label);
    }
  }
});

test('verification metadata and errors never echo caller-controlled values', () => {
  const { live, submitted, bundle } = setup();
  const canary = 'ghp_' + 'a'.repeat(36);
  const refused = ws28.verifyContactSubmission({
    integration: live,
    submission: submitted,
    ...bundle,
    evidence: { ...bundle.evidence, workerUrl: canary, siteUrl: canary, reviewDigest: canary },
    now: NOW
  });
  assert.equal(refused.ok, false);
  const serialized = JSON.stringify(refused);
  assert.equal(serialized.includes(canary), false);
  assert.equal(serialized.includes('ghp_'), false);
  // The public verification schema is stable and marked unverified.
  assert.equal(refused.schema, ws28.WS28_VERIFICATION_SCHEMA);
  assert.equal(refused.verified, false);
  assert.equal(refused.status, 'submitted');
});

test('F-003: no verify.js export turns a caller-supplied object into a verified result', () => {
  const { live, submitted, bundle } = setup();
  const options = { integration: live, submission: submitted, ...bundle, now: NOW };
  const genuine = ws28.verifyContactSubmission(options);
  const refused = submission => assert.throws(
    () => ws28.renderContactPage({ integration: live, view: 'verified', submission }),
    error => error.code === 'invalid_view'
  );
  for (const [name, fn] of Object.entries(ws28Verify)) {
    const target = {};
    try { fn(genuine, target); } catch { /* refusing the call is fine */ }
    assert.doesNotThrow(() => refused(target), name);
  }
  // Extra metadata never issues a result for failing evidence or rewrites the verdict.
  const extra = { ok: true, status: 'verified', verified: true, simulated: false };
  refused(ws28Verify.verifyContactSubmission({ ...options, evidence: {} }, extra));
  assert.equal(ws28Verify.verifyContactSubmission(options, extra).simulated, true);
});
