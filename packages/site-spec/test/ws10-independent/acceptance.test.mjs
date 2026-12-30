// WS10 integration proof and owner acceptance exact-commit tests
// (M2 hub #313, work thread #336). The valid acceptance record here is a
// synthetic test fixture, not a real owner decision.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  WS10_ACCEPTANCE_NOTICE,
  WS10_OWNER_ACCEPTANCE_SCHEMA,
  WS10_OWNER_ACCEPTANCE_VERSION,
  WS10_REQUIRED_CHECK_COMMANDS,
  Ws10ProofError,
  buildCheckEvidence,
  buildIntegrationProof,
  buildOwnerAcceptanceRequirements,
  buildReviewReport,
  computeProofDigest,
  validateIntegrationProof,
  verifyOwnerAcceptance
} from '../../src/ws10-independent/index.mjs';
import {
  collectRepositorySnapshot,
  proofInputsFromSnapshot
} from '../../src/ws10-independent/repository.mjs';

const clone = value => JSON.parse(JSON.stringify(value));
const snapshot = collectRepositorySnapshot();
const COMMIT = 'a'.repeat(40);
const OTHER_COMMIT = 'b'.repeat(40);

function passingCheckEvidence(commit = COMMIT) {
  return buildCheckEvidence(WS10_REQUIRED_CHECK_COMMANDS.map(definition => ({
    id: definition.id,
    status: definition.required ? 'passed' : 'skipped',
    exitCode: definition.required ? 0 : 1,
    stdoutSha256: 'c'.repeat(64),
    stdoutBytes: 64,
    stderrSha256: 'd'.repeat(64),
    stderrBytes: 0,
    reason: definition.required ? null : 'Test-only skipped optional browser rerun'
  })), commit);
}

function buildReport({ commit = COMMIT, checkEvidence = passingCheckEvidence(), requireCheckEvidence = true } = {}) {
  return buildReviewReport({
    snapshot: { ...snapshot, commit },
    proofInputs: proofInputsFromSnapshot(snapshot),
    checkEvidence,
    requireCheckEvidence
  });
}

function buildTestProof(commit = COMMIT, checkEvidence = passingCheckEvidence(commit)) {
  return buildIntegrationProof({
    commit,
    report: buildReport({ commit, checkEvidence })
  });
}

function validAcceptance(proof) {
  return {
    schema: WS10_OWNER_ACCEPTANCE_SCHEMA,
    version: WS10_OWNER_ACCEPTANCE_VERSION,
    notice: WS10_ACCEPTANCE_NOTICE,
    reviewer: 'Synthetic Test Owner',
    role: 'Repository owner (test fixture)',
    decision: 'approved',
    recordedAt: '2026-12-30',
    commit: proof.commit,
    proofDigest: proof.proofDigest,
    notes: 'Test-only synthetic approval fixture; not a real owner acceptance.'
  };
}

function hasCode(result, code) {
  return result.errors.some(error => error.code === code);
}

test('proof binds review report and required check evidence to an exact commit and stays pending owner acceptance', () => {
  const report = buildReport();
  assert.equal(report.ok, true, JSON.stringify(report.summary));
  assert.equal(report.sections.checkEvidence.status, 'checks-passed');
  assert.equal(report.sections.checkEvidence.ok, true);

  const proof = buildTestProof();
  assert.equal(proof.schema, 'launch-and-own/ws10-integration-proof');
  assert.equal(proof.version, 1);
  assert.equal(proof.commit, COMMIT);
  assert.equal(proof.status, 'pending-owner-acceptance');
  assert.equal(proof.repository, 'mitchelldawkinsjr/launch-and-own');
  assert.match(proof.proofDigest, /^[a-f0-9]{64}$/);
  assert.equal(proof.proofDigest, computeProofDigest(proof));
  assert.equal(proof.proofDigest, computeProofDigest(clone(proof)));
  assert.equal(Object.isFrozen(proof), true);
  assert.equal(proof.review.sections.proofSites.proofs.nonprofit.evidenceMatched, true);
  assert.equal(proof.review.sections.proofSites.proofs['home-services'].evidenceMatched, true);

  const validated = validateIntegrationProof(proof, { expectedCommit: COMMIT, expectedProofDigest: proof.proofDigest });
  assert.equal(validated.ok, true, JSON.stringify(validated.errors));
  assert.equal(validated.status, 'proof-verified');
  assert.equal(validated.commit, COMMIT);
  assert.equal(validated.proofDigest, proof.proofDigest);

  const requirements = buildOwnerAcceptanceRequirements(proof);
  assert.equal(requirements.required, true);
  assert.equal(requirements.status, 'pending-owner-acceptance');
  assert.equal(requirements.commit, COMMIT);
  assert.equal(requirements.proofDigest, proof.proofDigest);
  assert.ok(requirements.requiredRecordFields.includes('commit'));
  assert.ok(requirements.requiredRecordFields.includes('proofDigest'));

  const other = buildTestProof(OTHER_COMMIT);
  assert.notEqual(other.proofDigest, proof.proofDigest);
  assert.equal(validateIntegrationProof(other, { expectedCommit: COMMIT }).ok, false);
  assert.ok(hasCode(validateIntegrationProof(other, { expectedCommit: COMMIT }), 'stale_or_substituted_commit'));
});

test('proof cannot be built from missing, failed or incomplete review evidence', () => {
  const withoutChecks = buildReviewReport({
    snapshot,
    proofInputs: proofInputsFromSnapshot(snapshot),
    checkEvidence: null,
    requireCheckEvidence: false
  });
  assert.equal(withoutChecks.ok, true);
  assert.throws(
    () => buildIntegrationProof({ commit: COMMIT, report: withoutChecks }),
    error => error instanceof Ws10ProofError && error.code === 'check_evidence_incomplete'
  );

  const failedChecks = buildCheckEvidence(WS10_REQUIRED_CHECK_COMMANDS.map(definition => ({
    id: definition.id,
    status: definition.id === 'full-existing-suite' ? 'failed' : definition.required ? 'passed' : 'skipped',
    exitCode: definition.id === 'full-existing-suite' ? 1 : definition.required ? 0 : 1,
    stdoutSha256: 'c'.repeat(64),
    stdoutBytes: 64,
    stderrSha256: 'd'.repeat(64),
    stderrBytes: 0,
    reason: definition.id === 'full-existing-suite' ? 'Command exited with code 1' : definition.required ? null : 'skipped'
  })), COMMIT);
  assert.equal(failedChecks.ok, false);
  const failedReport = buildReport({ checkEvidence: failedChecks });
  assert.equal(failedReport.ok, false);
  assert.equal(failedReport.sections.checkEvidence.ok, false);
  assert.throws(
    () => buildIntegrationProof({ commit: COMMIT, report: failedReport }),
    error => error instanceof Ws10ProofError && (error.code === 'review_not_ok' || error.code === 'check_evidence_incomplete')
  );

  const missingChecksReport = buildReport({ requireCheckEvidence: true, checkEvidence: null });
  assert.equal(missingChecksReport.ok, false);
  assert.throws(
    () => buildIntegrationProof({ commit: COMMIT, report: missingChecksReport }),
    error => error instanceof Ws10ProofError && error.code === 'review_not_ok'
  );

  assert.throws(
    () => buildIntegrationProof({ commit: 'main', report: buildReport() }),
    error => error instanceof Ws10ProofError && error.code === 'invalid_commit'
  );
  assert.throws(
    () => buildIntegrationProof({ commit: COMMIT, report: null }),
    error => error instanceof Ws10ProofError && error.code === 'invalid_review_report'
  );
});

test('owner acceptance accepts only an approved record matching the exact proof digest and commit', () => {
  const proof = buildTestProof();
  const record = validAcceptance(proof);
  const verified = verifyOwnerAcceptance(record, {
    proof,
    expectedCommit: COMMIT,
    expectedProofDigest: proof.proofDigest
  });
  assert.equal(verified.ok, true, JSON.stringify(verified.errors));
  assert.equal(verified.status, 'owner-accepted');
  assert.equal(verified.commit, COMMIT);
  assert.equal(verified.proofDigest, proof.proofDigest);

  const acceptedAsWritten = verifyOwnerAcceptance(record, { proof });
  assert.equal(acceptedAsWritten.ok, true);
});

test('owner acceptance refuses missing proof, non-approval, stale/substituted commit or proof evidence and secrets', () => {
  const proof = buildTestProof();
  const record = validAcceptance(proof);

  const missingProof = verifyOwnerAcceptance(record, {});
  assert.equal(missingProof.ok, false);
  assert.ok(hasCode(missingProof, 'missing_proof'));

  for (const decision of ['changes-requested', 'rejected']) {
    const refused = verifyOwnerAcceptance({ ...record, decision }, { proof, expectedCommit: COMMIT });
    assert.equal(refused.ok, false);
    assert.ok(hasCode(refused, 'owner_not_approved'));
  }
  const invalidDecision = verifyOwnerAcceptance({ ...record, decision: 'pending-owner-acceptance' }, { proof, expectedCommit: COMMIT });
  assert.equal(invalidDecision.ok, false);
  assert.ok(hasCode(invalidDecision, 'invalid_acceptance_decision'));

  const wrongCommit = verifyOwnerAcceptance({ ...record, commit: OTHER_COMMIT }, { proof, expectedCommit: COMMIT });
  assert.equal(wrongCommit.ok, false);
  assert.ok(hasCode(wrongCommit, 'commit_mismatch'));
  assert.ok(hasCode(wrongCommit, 'stale_or_substituted_commit'));

  const expectedCommitMismatch = verifyOwnerAcceptance(record, { proof, expectedCommit: OTHER_COMMIT });
  assert.equal(expectedCommitMismatch.ok, false);
  assert.ok(hasCode(expectedCommitMismatch, 'stale_or_substituted_commit'));

  const wrongDigest = verifyOwnerAcceptance({ ...record, proofDigest: 'f'.repeat(64) }, { proof, expectedCommit: COMMIT });
  assert.equal(wrongDigest.ok, false);
  assert.ok(hasCode(wrongDigest, 'stale_or_substituted_proof_digest'));

  const expectedDigestMismatch = verifyOwnerAcceptance(record, {
    proof,
    expectedCommit: COMMIT,
    expectedProofDigest: 'f'.repeat(64)
  });
  assert.equal(expectedDigestMismatch.ok, false);
  assert.ok(hasCode(expectedDigestMismatch, 'stale_or_substituted_proof_digest'));

  const tamperedProof = clone(proof);
  tamperedProof.review.summary.failedChecks = 99;
  const tamperedValidation = validateIntegrationProof(tamperedProof, { expectedCommit: COMMIT });
  assert.equal(tamperedValidation.ok, false);
  assert.ok(hasCode(tamperedValidation, 'stale_or_substituted_proof_digest'));
  assert.equal(verifyOwnerAcceptance(record, { proof: tamperedProof, expectedCommit: COMMIT }).ok, false);

  const substitutedProof = buildTestProof(OTHER_COMMIT);
  const substitutedResult = verifyOwnerAcceptance(record, { proof: substitutedProof, expectedCommit: COMMIT });
  assert.equal(substitutedResult.ok, false);
  assert.ok(hasCode(substitutedResult, 'stale_or_substituted_commit'));
  assert.ok(hasCode(substitutedResult, 'commit_mismatch'));

  const tamperedCommit = { ...clone(proof), commit: OTHER_COMMIT };
  const tamperedCommitResult = validateIntegrationProof(tamperedCommit, { expectedCommit: COMMIT });
  assert.equal(tamperedCommitResult.ok, false);
  assert.ok(hasCode(tamperedCommitResult, 'stale_or_substituted_commit'));
  assert.ok(hasCode(tamperedCommitResult, 'stale_or_substituted_proof_digest'));

  const approvedStatusProof = { ...clone(proof), status: 'owner-approved' };
  assert.ok(hasCode(validateIntegrationProof(approvedStatusProof), 'invalid_proof_status'));
  assert.ok(hasCode(validateIntegrationProof({ ...clone(proof), notice: 'approved' }), 'invalid_proof_notice'));

  const badDate = verifyOwnerAcceptance({ ...record, recordedAt: '30-12-2026' }, { proof });
  assert.equal(badDate.ok, false);
  assert.ok(hasCode(badDate, 'invalid_acceptance_date'));

  const missingField = clone(record);
  delete missingField.notes;
  assert.ok(hasCode(verifyOwnerAcceptance(missingField, { proof }), 'missing_acceptance_field'));

  const secretRecord = { ...record, notes: 'token ghp_' + 'q'.repeat(36) };
  const secretResult = verifyOwnerAcceptance(secretRecord, { proof });
  assert.equal(secretResult.ok, false);
  assert.ok(secretResult.errors.some(error => /secret|token/i.test(error.code)));

  assert.equal(verifyOwnerAcceptance(null, { proof }).ok, false);
  assert.ok(hasCode(verifyOwnerAcceptance(null, { proof }), 'invalid_owner_acceptance'));
});

test('verification never invokes callback-like fields on acceptance or proof objects', () => {
  const proof = buildTestProof();
  const record = validAcceptance(proof);
  let acceptanceCalls = 0;
  let proofCalls = 0;

  const callbackRecord = {
    ...record,
    onApprove: () => { acceptanceCalls += 1; }
  };
  const recordResult = verifyOwnerAcceptance(callbackRecord, { proof, expectedCommit: COMMIT });
  assert.equal(recordResult.ok, false);
  assert.ok(hasCode(recordResult, 'unknown_acceptance_field'));
  assert.equal(acceptanceCalls, 0);

  const callbackProof = {
    ...clone(proof),
    onAccept: () => { proofCalls += 1; }
  };
  const proofValidation = validateIntegrationProof(callbackProof, { expectedCommit: COMMIT });
  assert.equal(proofValidation.ok, false);
  assert.ok(hasCode(proofValidation, 'unknown_proof_field'));
  const proofAcceptance = verifyOwnerAcceptance(record, { proof: callbackProof, expectedCommit: COMMIT });
  assert.equal(proofAcceptance.ok, false);
  assert.equal(proofCalls, 0);
});

test('proof builder rejects a passing review relabeled with another commit', () => {
  const report = buildReport();
  assert.throws(() => buildIntegrationProof({ commit: OTHER_COMMIT, report }), Ws10ProofError);
  const substituted = clone(report);
  substituted.sections.checkEvidence.commit = OTHER_COMMIT;
  assert.throws(() => buildIntegrationProof({ commit: COMMIT, report: substituted }), Ws10ProofError);
});
