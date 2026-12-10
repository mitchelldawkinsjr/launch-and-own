// WS15 — release-matrix proposal and orchestration review tests.

import test from 'node:test';
import assert from 'node:assert/strict';
import { validateDistributionMatrix } from '../../distribution/release-gates.mjs';
import {
  applyMatrixProposal,
  formatMatrixPatch,
  matrixDigest,
  proposeMatrixUpdate,
  reviewMatrixProposal,
  validateMatrixProposal,
  validateMatrixReview
} from '../../onboarding/ws15-release/index.mjs';
import {
  NOW,
  PUBLIC_EVIDENCE,
  matrixReview,
  proposal,
  realInputs
} from './support.mjs';

function refuses(fn, code) {
  assert.throws(fn, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

test('a new surface proposal is exact, digest-bound and requires review', async () => {
  const { matrix } = await realInputs();
  const built = proposal(matrix);
  assert.equal(built.surface, 'service_activation');
  assert.equal(built.before, null);
  assert.equal(built.after.access, 'hosted_beta');
  assert.equal(built.requiresReview, true);
  assert.match(built.baseDigest, /^[a-f0-9]{64}$/);
  assert.match(built.digest, /^[a-f0-9]{64}$/);
  assert.equal(validateMatrixProposal(built).digest, built.digest);
  assert.equal(built.baseDigest, matrixDigest(matrix));
});

test('the proposal refuses illegal, incomplete or no-op promotions', async () => {
  const { matrix } = await realInputs();
  refuses(() => proposal(matrix, { label: null }), 'invalid_surface_label');
  refuses(() => proposal(matrix, {
    target: { implementation: 'deployed', access: 'hosted_beta', verification: 'ci_only' }
  }), 'matrix_verification_too_weak');
  refuses(() => proposal(matrix, {
    target: { implementation: 'merged', access: 'external_beta', verification: 'independent_live' }
  }), 'matrix_access_before_deployment');
  refuses(() => proposal(matrix, { evidenceRefs: [] }), 'evidence_refs_missing');
  refuses(() => proposal(matrix, {
    surface: 'browser_zip',
    target: { implementation: 'deployed', access: 'hosted_beta', verification: 'owner_live' }
  }), 'matrix_update_noop');
  refuses(() => proposal(matrix, {
    surface: 'browser_zip',
    target: { implementation: 'deployed', access: 'not_available', verification: 'ci_only' }
  }), 'matrix_access_downgrade');
  refuses(() => proposal(matrix, { rationale: 'short' }), 'invalid_text');
});

test('a tampered proposal no longer matches its digest', async () => {
  const { matrix } = await realInputs();
  const built = proposal(matrix);
  refuses(() => validateMatrixProposal({ ...built, rationale: 'A different rationale entirely.' }),
    'matrix_proposal_tampered');
});

test('an approved review needs the orchestration owner and public repo evidence', async () => {
  const { matrix } = await realInputs();
  const built = proposal(matrix);
  refuses(() => reviewMatrixProposal({
    proposal: built,
    reviewer: { role: 'implementer', independent: true },
    decision: 'approved',
    decidedAt: NOW,
    rationale: 'The implementer proposes and approves its own release.',
    publicEvidence: PUBLIC_EVIDENCE
  }), 'review_role_not_allowed');
  refuses(() => reviewMatrixProposal({
    proposal: built,
    reviewer: { role: 'orchestration', independent: false },
    decision: 'approved',
    decidedAt: NOW,
    rationale: 'The reviewer does not attest independence from the implementation.',
    publicEvidence: PUBLIC_EVIDENCE
  }), 'review_role_not_allowed');
  refuses(() => reviewMatrixProposal({
    proposal: built,
    reviewer: { role: 'orchestration', independent: true },
    decision: 'approved',
    decidedAt: NOW,
    rationale: 'Reviewed the exact proposal and its evidence.',
    publicEvidence: ['https://example.test/not-the-product-repo']
  }), 'invalid_public_evidence');
  refuses(() => reviewMatrixProposal({
    proposal: built,
    reviewer: { role: 'orchestration', independent: true },
    decision: 'approved',
    decidedAt: NOW,
    rationale: 'Reviewed the exact proposal and its evidence.',
    publicEvidence: []
  }), 'invalid_public_evidence');
});

test('the matrix changes only in memory after an approved exact review', async () => {
  const { matrix } = await realInputs();
  const built = proposal(matrix);
  const review = matrixReview(built);
  assert.equal(validateMatrixReview(review).proposalDigest, built.digest);

  const application = applyMatrixProposal({ proposal: built, review, matrix });
  assert.equal(application.applied, true);
  assert.equal(application.wrote, false);
  assert.equal(application.verification.valid, true);
  assert.equal(application.matrix.surfaces.service_activation.access, 'hosted_beta');
  assert.equal(application.matrix.surfaces.service_activation.verification, 'owner_live');
  assert.deepEqual(application.matrix.surfaces.service_activation.evidence, [...PUBLIC_EVIDENCE]);
  assert.equal(matrix.surfaces.service_activation, undefined, 'the input matrix is not mutated');
  assert.deepEqual(validateDistributionMatrix(application.matrix), []);
  assert.match(formatMatrixPatch(application), /wrote = false/);
});

test('a rejected, mismatched or stale review cannot apply', async () => {
  const { matrix } = await realInputs();
  const built = proposal(matrix);

  refuses(() => applyMatrixProposal({ proposal: built, review: null, matrix }),
    'invalid_matrix_review');

  const rejected = matrixReview(built, {
    decision: 'rejected',
    publicEvidence: []
  });
  refuses(() => applyMatrixProposal({ proposal: built, review: rejected, matrix }),
    'matrix_review_rejected');

  const other = proposal(matrix, {
    service: 'forms',
    rationale: 'A separate proposal for another service in the same surface.'
  });
  const otherReview = matrixReview(other);
  refuses(() => applyMatrixProposal({ proposal: built, review: otherReview, matrix }),
    'matrix_review_binding_mismatch');

  const stale = structuredClone(matrix);
  stale.surfaces.browser_zip.access = 'not_available';
  refuses(() => applyMatrixProposal({ proposal: built, review: matrixReview(built), matrix: stale }),
    'matrix_base_stale');
});

test('a public promotion is refused without a separate owner release approval', async () => {
  const { matrix } = await realInputs();
  const built = proposal(matrix, {
    surface: 'browser_zip',
    target: { implementation: 'deployed', access: 'public', verification: 'independent_live' },
    rationale: 'Independent evidence and explicit owner approval support public access.'
  });
  const review = matrixReview(built);
  // The orchestration review's public evidence is not owner release approval.
  refuses(() => applyMatrixProposal({ proposal: built, review, matrix }),
    'owner_release_approval_missing');
  refuses(() => applyMatrixProposal({
    proposal: built,
    review,
    matrix,
    ownerReleaseApproval: {
      evidence: PUBLIC_EVIDENCE[0],
      approvedAt: NOW,
      proposalDigest: 'a'.repeat(64)
    }
  }), 'owner_release_approval_binding_mismatch');
  refuses(() => applyMatrixProposal({
    proposal: built,
    review,
    matrix,
    ownerReleaseApproval: {
      evidence: 'https://example.test/not-the-product-repo',
      approvedAt: NOW,
      proposalDigest: built.digest
    }
  }), 'invalid_owner_release_approval');
});

test('a public promotion records the explicit owner release approval', async () => {
  const { matrix } = await realInputs();
  const built = proposal(matrix, {
    surface: 'browser_zip',
    target: { implementation: 'deployed', access: 'public', verification: 'independent_live' },
    rationale: 'Independent evidence and explicit owner approval support public access.'
  });
  const review = matrixReview(built);
  const approval = {
    evidence: PUBLIC_EVIDENCE[0],
    approvedAt: NOW,
    proposalDigest: built.digest
  };
  const application = applyMatrixProposal({
    proposal: built,
    review,
    matrix,
    ownerReleaseApproval: approval
  });
  assert.equal(application.matrix.surfaces.browser_zip.access, 'public');
  assert.equal(application.matrix.surfaces.browser_zip.releaseApproval.status, 'approved');
  assert.equal(application.matrix.surfaces.browser_zip.releaseApproval.evidence,
    approval.evidence);
  assert.deepEqual(validateDistributionMatrix(application.matrix), []);
});

test('a non-public promotion does not accept an owner release approval', async () => {
  const { matrix } = await realInputs();
  const built = proposal(matrix);
  refuses(() => applyMatrixProposal({
    proposal: built,
    review: matrixReview(built),
    matrix,
    ownerReleaseApproval: {
      evidence: PUBLIC_EVIDENCE[0],
      approvedAt: NOW,
      proposalDigest: built.digest
    }
  }), 'unexpected_owner_release_approval');
});
