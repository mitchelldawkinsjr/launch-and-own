import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCustomerFormDatabase,
  proveFormsSubmissionAndReadback,
  verifyFormsLiveEvidence
} from '../../onboarding/ws7-forms/proof.mjs';
import { buildFormsAdapterReview } from '../../onboarding/ws7-forms/review.mjs';
import {
  ACCOUNT,
  CONSENT,
  DBID,
  GATE,
  HOST,
  TURNSTILE_SECRET,
  WORKER_URL,
  reviewInput
} from './support.mjs';

function options(database, overrides = {}) {
  return {
    database,
    hostname: HOST,
    gateApprovalId: GATE,
    limits: CONSENT,
    turnstileSecret: TURNSTILE_SECRET,
    accountId: ACCOUNT,
    databaseId: DBID,
    ...overrides
  };
}

test('a real form submit is server-Siteverified, stored in the customer D1 and read back by the owner', async () => {
  const database = createCustomerFormDatabase();
  try {
    const evidence = await proveFormsSubmissionAndReadback(options(database));
    assert.equal(evidence.ok, true);
    assert.equal(evidence.source, 'injected-customer-d1');
    assert.equal(evidence.liveProvider, false, 'the evidence is not a live provider claim');
    assert.equal(evidence.serverSiteverify, true);
    assert.equal(evidence.siteverifyCalls, 1, 'one real Siteverify call');
    assert.equal(evidence.siteverifyCallsAfterReplay, 1, 'the replay never reached Siteverify');
    assert.equal(evidence.customerD1Bound, true);
    assert.equal(evidence.healthStatus, 200);
    assert.equal(evidence.acceptedStatus, 303);
    assert.match(evidence.acceptedLocation, /form=sent#form-sent$/);
    assert.equal(evidence.replayRejected, true);
    assert.match(evidence.replayLocation, /form=error.*turnstile_token_reuse.*#form-error$/);
    assert.equal(evidence.storedSubmissions, 1);
    assert.equal(evidence.ownerReadback.count, 1);
    assert.deepEqual(evidence.ownerReadback.firstEntries.map(entry => entry.key),
      ['name', 'email', 'message']);
    assert.match(evidence.ownerReadback.html, /Hello from the Launch &amp; Own forms acceptance probe\./);
    assert.match(evidence.ownerReadback.html, /customer-forms-database/);
    assert.equal(JSON.stringify(evidence).includes(TURNSTILE_SECRET), false);
    assert.equal(database.sqlite.prepare('SELECT COUNT(*) AS n FROM turnstile_token_uses').get().n, 1);
  } finally {
    database.close();
  }
});

test('a rejected Siteverify stores nothing and never claims the form works', async () => {
  const database = createCustomerFormDatabase();
  try {
    let calls = 0;
    await assert.rejects(proveFormsSubmissionAndReadback(options(database, {
      siteverifyFetch: async () => {
        calls += 1;
        return Response.json({ success: false, 'error-codes': ['invalid-input-response'] });
      }
    })), /forms_submission_not_accepted/);
    assert.equal(calls, 1);
    assert.equal(database.sqlite.prepare('SELECT COUNT(*) AS n FROM contact_submissions').get().n, 0);
    assert.equal(database.sqlite.prepare('SELECT COUNT(*) AS n FROM turnstile_token_uses').get().n, 0);
  } finally {
    database.close();
  }
});

test('the local proof is not accepted as live promotion evidence', async () => {
  const database = createCustomerFormDatabase();
  try {
    const review = buildFormsAdapterReview(reviewInput());
    const local = await proveFormsSubmissionAndReadback(options(database));
    const verdict = verifyFormsLiveEvidence({ evidence: local, review });
    assert.equal(verdict.ok, false);
    assert.equal(verdict.problems.includes('source_not_live'), true);
    assert.equal(local.kind, 'forms-local-contract-proof');
    assert.equal(local.promotionEligible, false);

    const missingConsent = {
      kind: 'launch-and-own-forms-live-evidence',
      source: 'live-cloudflare',
      liveProvider: true,
      reviewDigest: review.reviewDigest,
      siteUrl: 'https://' + HOST + '/contact',
      workerUrl: WORKER_URL,
      submission: { status: 303, submittedAt: Math.floor(Date.now() / 1000), submissionId: 'sub-1' },
      siteverify: { endpoint: 'https://challenges.cloudflare.com/turnstile/v0/siteverify', accepted: true },
      ownerReadback: { authenticated: true, accountId: ACCOUNT, databaseId: DBID, count: 1,
        submissionId: 'sub-1', readAt: Math.floor(Date.now() / 1000) }
    };
    assert.equal(verifyFormsLiveEvidence({ evidence: missingConsent, review }).ok, false);
    assert.equal(verifyFormsLiveEvidence({ evidence: missingConsent, review }).code, 'consent_mismatch');

    const { approvalId, approvalDigest, formsDigest } = review.gate;
    const productionSha = 'b'.repeat(40);
    const evidence = {
      ...missingConsent, deployedCommitSha: productionSha,
      consent: { approvalId, approvalDigest, formsDigest, approvedAt: missingConsent.submission.submittedAt }
    };
    const receipt = { gateApprovalId: approvalId, workerUrl: WORKER_URL, databaseId: DBID };
    const publication = {
      reviewDigest: review.reviewDigest, baseCommitSha: review.site.baseCommitSha,
      approvedCommitSha: productionSha, productionCommitSha: productionSha,
      submissionEndpoint: WORKER_URL + '/submit'
    };
    assert.equal(verifyFormsLiveEvidence({ evidence, review, receipt, publication }).promotion,
      'requires_owner_acceptance');
    assert.equal(verifyFormsLiveEvidence({ evidence, review }).ok, false);
    assert.equal(verifyFormsLiveEvidence({ evidence, review, receipt,
      publication: { ...publication, productionCommitSha: 'c'.repeat(40) }
    }).code, 'publication_mismatch');
    assert.equal(verifyFormsLiveEvidence({ evidence, review, publication,
      receipt: { ...receipt, databaseId: '22222222-3333-4444-5555-666666666666' }
    }).code, 'activation_receipt_mismatch');
  } finally {
    database.close();
  }
});
test('the probe refuses a platform database or missing limits before touching the Worker', async () => {
  const database = createCustomerFormDatabase();
  try {
    await assert.rejects(proveFormsSubmissionAndReadback(options(database, {
      databaseId: '11111111-2222-3333-4444-555555555555x'
    })), /customer_d1_required/);
    await assert.rejects(proveFormsSubmissionAndReadback(options(database, {
      limits: { retentionDays: 0, maxSubmissionsPerDay: 1, maxBodyBytes: 256 }
    })), /forms_limits_required/);
    await assert.rejects(proveFormsSubmissionAndReadback(options(database, {
      hostname: 'not a host'
    })), /forms_hostname_required/);
  } finally {
    database.close();
  }
});
