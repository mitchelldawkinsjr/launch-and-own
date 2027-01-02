// WS23 verification engine tests (M5 hub #313, workstream BC). Exercises the
// live M0-M4 contract versions, M2/M4 acceptance evidence, boundary map,
// production isolation, native adapter posture and rollback plan; proves stale,
// substituted, tampered, callback-bearing and self-approving evidence is
// refused without invoking callbacks.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as ws23 from '../../src/ws23-verify/index.js';
import { collectWs23Snapshot } from '../../src/ws23-verify/cli.js';
import * as ws10 from '../../src/ws10-independent/index.mjs';
import { collectRepositorySnapshot, proofInputsFromSnapshot } from '../../src/ws10-independent/repository.mjs';
import * as ws22 from '../../src/ws22-independent/index.mjs';
import * as ws22repo from '../../src/ws22-independent/repository.mjs';

const clone = value => JSON.parse(JSON.stringify(value));
const COMMIT = 'a'.repeat(40);
const OTHER_COMMIT = 'b'.repeat(40);

let cachedSnapshot = null;
let cachedReport = null;
function liveSnapshot() {
  if (!cachedSnapshot) cachedSnapshot = collectWs23Snapshot();
  return cachedSnapshot;
}
function liveReport() {
  if (!cachedReport) cachedReport = ws23.buildWs23VerificationReport({ snapshot: liveSnapshot() });
  return cachedReport;
}

let cachedM2Proof = null;
function m2TestProof() {
  if (cachedM2Proof) return cachedM2Proof;
  const snapshot = collectRepositorySnapshot();
  const checkEvidence = ws10.buildCheckEvidence(ws10.WS10_REQUIRED_CHECK_COMMANDS.map(definition => ({
    id: definition.id,
    status: definition.required ? 'passed' : 'skipped',
    exitCode: definition.required ? 0 : 1,
    stdoutSha256: 'c'.repeat(64),
    stdoutBytes: 64,
    stderrSha256: 'd'.repeat(64),
    stderrBytes: 0,
    reason: definition.required ? null : 'Test-only skipped optional browser rerun'
  })), COMMIT);
  const report = ws10.buildReviewReport({
    snapshot: { ...snapshot, commit: COMMIT },
    proofInputs: proofInputsFromSnapshot(snapshot),
    checkEvidence,
    requireCheckEvidence: true
  });
  assert.equal(report.ok, true, JSON.stringify(report.summary));
  cachedM2Proof = ws10.buildIntegrationProof({ commit: COMMIT, report });
  return cachedM2Proof;
}

function validAcceptance(proof) {
  return {
    schema: ws10.WS10_OWNER_ACCEPTANCE_SCHEMA,
    version: ws10.WS10_OWNER_ACCEPTANCE_VERSION,
    notice: ws10.WS10_ACCEPTANCE_NOTICE,
    reviewer: 'Synthetic Test Owner',
    role: 'Repository owner (test fixture)',
    decision: 'approved',
    recordedAt: '2026-12-30',
    commit: proof.commit,
    proofDigest: proof.proofDigest,
    notes: 'Test-only synthetic approval fixture; not a real owner acceptance.'
  };
}

test('live verification verifies exact M0-M4 contract versions, M2/M4 acceptance posture, boundaries, adapter and rollback', () => {
  const report = liveReport();
  assert.equal(report.schema, ws23.WS23_VERIFICATION_SCHEMA);
  assert.equal(report.version, ws23.WS23_VERIFICATION_VERSION);
  assert.equal(report.status, 'pending-acceptance');
  assert.equal(report.ok, false);
  assert.equal(report.prerequisitesAccepted, false);
  assert.equal(report.diagnosticsOk, true, JSON.stringify({
    contract: report.contractVersions.errors,
    boundaries: report.boundaries.errors,
    m2: report.acceptance.m2.errors,
    m4: report.acceptance.m4.errors,
    adapter: report.nativeAdapter.errors,
    rollback: report.rollback.errors
  }));
  assert.match(report.verificationDigest, /^[a-f0-9]{64}$/);
  assert.equal(report.verificationDigest, ws23.computeWs23VerificationDigest(report));

  // Exact M0/M2/M3/M4 contract versions.
  assert.equal(report.contractVersions.ok, true);
  assert.equal(report.contractVersions.checkedStreams, 22);
  assert.equal(report.contractVersions.checkedConstants, 67);
  assert.deepEqual(
    [...new Set(report.contractVersions.streams.map(entry => entry.stream.split('-')[0]))].sort(),
    ['M0', 'M1', 'M2', 'M3', 'M4']
  );
  assert.ok(report.contractVersions.streams.every(entry => entry.ok === true));

  // Boundary map: nine boundaries, 21 pinned files, isolated production.
  assert.equal(report.boundaries.ok, true);
  assert.equal(report.boundaries.boundaryCount, 9);
  assert.equal(report.boundaries.boundaryFileCount, 21);
  assert.equal(report.boundaries.boundaries.length, 9);
  assert.ok(report.boundaries.boundaries.every(entry => entry.ok === true));
  assert.equal(report.boundaries.productionIsolation.ok, true);
  assert.ok(report.boundaries.acceptanceDocs.every(entry => entry.ok === true));
  for (const expectedFile of ['site/render-site.mjs', 'onboarding/website-zip.mjs', 'pipeline/plan-customer.mjs', 'pipeline/provision-site.mjs', 'pipeline/propose-site-update.mjs']) {
    assert.match(report.boundaries.boundaries.flatMap(entry => entry.files).find(file => file.path === expectedFile)?.sha256 ?? '', /^[a-f0-9]{64}$/);
  }

  // M2 live posture: no committed proof/acceptance, never fabricates approval.
  assert.equal(report.acceptance.m2.ok, true);
  assert.equal(report.acceptance.m2.status, 'pending-owner-acceptance');
  assert.equal(report.acceptance.m2.accepted, false);
  assert.equal(report.acceptance.m2.acceptanceRecorded, false);
  assert.equal(report.acceptance.m2.proofPresent, false);
  assert.equal(report.acceptance.m2.ownerAcceptancePresent, false);

  // M4 live posture: committed evidence fresh and exact, never owner-accepted.
  const m4 = report.acceptance.m4;
  assert.equal(m4.ok, true, JSON.stringify(m4.errors));
  assert.equal(m4.status, 'ready-for-owner-release-review');
  assert.equal(m4.readyForOwnerReleaseReview, true);
  assert.equal(m4.accepted, false);
  assert.equal(m4.acceptanceRecorded, false);
  assert.equal(m4.selfApproved, false);
  assert.deepEqual(m4.freshness, { liveFresh: true, handoffFresh: true, markdownFresh: true });
  assert.equal(m4.reviewDigest, ws23.WS23_M4_ACTIVE_BASELINE.reviewDigest);
  assert.equal(m4.performanceDigest, ws23.WS23_M4_ACTIVE_BASELINE.performanceDigest);
  assert.equal(m4.handoffDigest, ws23.WS23_M4_ACTIVE_BASELINE.handoffDigest);
  assert.equal(m4.matrixDigest, ws23.WS23_M4_ACTIVE_BASELINE.matrixDigest);
  assert.deepEqual(m4.catalogRevision, ws23.WS23_M4_ACTIVE_BASELINE.catalogRevision);
  assert.equal(m4.baseline.handoffDigest, ws23.WS23_M4_ACTIVE_BASELINE.handoffDigest);

  // Native adapter default disabled/opt-in contract and rollback plan.
  assert.equal(report.nativeAdapter.ok, true);
  assert.equal(report.nativeAdapter.defaultStatus, 'disabled');
  assert.equal(report.nativeAdapter.optInStatus, 'enabled-opt-in');
  assert.equal(report.nativeAdapter.importedZipStatus, 'refused');
  assert.equal(report.nativeAdapter.productionWired, false);
  assert.equal(report.rollback.ok, true);
  assert.equal(report.summary.ok, false);
  assert.equal(report.summary.m4Accepted, false);
  assert.equal(report.summary.m4AcceptanceRecorded, false);

  const validation = ws23.validateWs23VerificationReport(report);
  assert.equal(validation.ok, true, validation.formattedErrors.join('\n'));
  assert.equal(validation.verificationDigest, report.verificationDigest);

  const summary = ws23.formatWs23VerificationSummary(report);
  assert.match(summary, /WS23 verification PENDING ACCEPTANCE/);
  assert.match(summary, /contract versions: 22 streams \/ 67 constants/);
  assert.match(summary, /M2 acceptance: pending-owner-acceptance/);
  assert.match(summary, /M4 acceptance: ready-for-owner-release-review/);
  assert.match(summary, /no provider/i);

  // Deterministic recomputation.
  const again = ws23.buildWs23VerificationReport({ snapshot: liveSnapshot() });
  assert.equal(again.verificationDigest, report.verificationDigest);
});

test('exact contract version evaluator refuses mismatched, missing or substituted live modules', () => {
  const snapshot = liveSnapshot();
  const report = ws23.buildWs23VerificationReport({ snapshot });
  const contract = report.contractVersions;
  assert.equal(contract.ok, true);

  const staleModules = {
    ...ws22repo.WS23_LIVE_CONTRACT_MODULES,
    ws22: { ...ws22, WS22_VERSION: 2 }
  };
  const stale = ws23.evaluateContractVersions(staleModules);
  assert.equal(stale.ok, false);
  assert.ok(stale.errors.some(error => error.code === 'contract_version_mismatch' && error.path.endsWith(':WS22_VERSION')));

  const missingModule = { ...ws22repo.WS23_LIVE_CONTRACT_MODULES, ws17: null };
  const missing = ws23.evaluateContractVersions(missingModule);
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.some(error => error.code === 'contract_module_missing'));

  const missingExport = {
    ...ws22repo.WS23_LIVE_CONTRACT_MODULES,
    ws20: { ...ws22repo.ws20 }
  };
  delete missingExport.ws20.WS20_SCHEMA;
  const missingResult = ws23.evaluateContractVersions(missingExport);
  assert.equal(missingResult.ok, false);
  assert.ok(missingResult.errors.some(error => error.code === 'contract_export_missing' && error.path.endsWith(':WS20_SCHEMA')));

  const substituted = {
    ...ws22repo.WS23_LIVE_CONTRACT_MODULES,
    ws18: { ...ws23repoWs18(), WS18_SCHEMA: 'stale/substituted' }
  };
  const substitutedResult = ws23.evaluateContractVersions(substituted);
  assert.equal(substitutedResult.ok, false);
  assert.ok(substitutedResult.errors.some(error => error.code === 'contract_version_mismatch'));

  // Build report with tampered live modules is blocked and digest changes.
  const blocked = ws23.buildWs23VerificationReport({ snapshot, liveModules: staleModules });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.status, 'blocked');
  assert.notEqual(blocked.verificationDigest, report.verificationDigest);
  assert.equal(ws23.validateWs23VerificationReport(blocked).ok, true);
});

function ws23repoWs18() {
  // Local helper avoids another large import list; ws22 repository exposes ws18.
  return ws22repo.ws18;
}

test('boundary map refuses changed files, missing files, marker loss, production wiring and doc loss', () => {
  const snapshot = liveSnapshot();
  const baseline = ws23.evaluateBoundaryMap(snapshot);
  assert.equal(baseline.ok, true, JSON.stringify(baseline.errors));

  const tamperedFiles = {
    ...snapshot.files,
    'site/render-site.mjs': {
      ...snapshot.files['site/render-site.mjs'],
      sha256: '0'.repeat(64),
      text: snapshot.files['site/render-site.mjs'].text + '\n// changed'
    }
  };
  const changed = ws23.evaluateBoundaryMap({ ...snapshot, files: tamperedFiles });
  assert.equal(changed.ok, false);
  assert.ok(changed.errors.some(error => error.code === 'boundary_file_changed' && error.path === 'site/render-site.mjs'));

  const missingFiles = { ...snapshot.files };
  delete missingFiles['onboarding/website-zip.mjs'];
  const missing = ws23.evaluateBoundaryMap({ ...snapshot, files: missingFiles });
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.some(error => error.code === 'boundary_file_missing' && error.path === 'onboarding/website-zip.mjs'));

  const markerFiles = {
    ...snapshot.files,
    'site/draft-site.mjs': {
      ...snapshot.files['site/draft-site.mjs'],
      text: snapshot.files['site/draft-site.mjs'].text.replace('export function aiDraftConfigured', 'function aiDraftConfigured')
    }
  };
  const marker = ws23.evaluateBoundaryMap({ ...snapshot, files: markerFiles });
  assert.equal(marker.ok, false);
  assert.ok(marker.errors.some(error => error.code === 'boundary_marker_missing' && error.path === 'site/draft-site.mjs'));

  const wiredWorker = ws23.evaluateBoundaryMap({
    ...snapshot,
    production: {
      ...snapshot.production,
      worker: snapshot.production.worker + "\nimport '../packages/site-spec/src/ws23-verify/index.js'; // native-site-spec\n"
    }
  });
  assert.equal(wiredWorker.ok, false);
  assert.ok(wiredWorker.errors.some(error => error.code === 'production_native_adapter_wired' && error.path === 'onboarding/worker.mjs'));

  const wiredWrangler = ws23.evaluateBoundaryMap({
    ...snapshot,
    production: {
      ...snapshot.production,
      wranglerRaw: snapshot.production.wranglerRaw.replace('"workers_dev": false', '"workers_dev": false,\n  "WS23_NATIVE_SITE_SPEC": "true"'),
      wrangler: { ...snapshot.production.wrangler, vars: { ...snapshot.production.wrangler.vars, WS23_NATIVE_SITE_SPEC: 'true' } }
    }
  });
  assert.equal(wiredWrangler.ok, false);
  assert.ok(wiredWrangler.errors.some(error => error.code === 'production_native_adapter_wired' && error.path === 'onboarding/wrangler.jsonc'));

  const wiredMatrix = ws23.evaluateBoundaryMap({
    ...snapshot,
    production: {
      ...snapshot.production,
      releaseMatrixRaw: snapshot.production.releaseMatrixRaw + '\n// native-site-spec\n'
    }
  });
  assert.equal(wiredMatrix.ok, false);
  assert.ok(wiredMatrix.errors.some(error => error.code === 'production_native_adapter_wired' && error.path === 'distribution/release-matrix.json'));

  const missingDoc = ws23.evaluateBoundaryMap({
    ...snapshot,
    docs: { ...snapshot.docs, 'm2-wiring': '' }
  });
  assert.equal(missingDoc.ok, false);
  assert.ok(missingDoc.errors.some(error => error.code === 'acceptance_doc_missing' && error.path === 'docs/M2_ENGINE_WIRING.md'));
});

test('M2 acceptance verifies exact proof/owner record and refuses stale, substituted, non-approved and callback evidence', () => {
  const proof = m2TestProof();
  const record = validAcceptance(proof);

  const proofOnly = ws23.verifyM2Acceptance({ proof, expectedCommit: COMMIT, expectedProofDigest: proof.proofDigest });
  assert.equal(proofOnly.ok, true, JSON.stringify(proofOnly.errors));
  assert.equal(proofOnly.status, 'proof-verified-pending-owner-acceptance');
  assert.equal(proofOnly.accepted, false);
  assert.equal(proofOnly.acceptanceRecorded, false);

  const accepted = ws23.verifyM2Acceptance({
    proof,
    ownerAcceptance: record,
    expectedCommit: COMMIT,
    expectedProofDigest: proof.proofDigest
  });
  assert.equal(accepted.ok, true, JSON.stringify(accepted.errors));
  assert.equal(accepted.status, 'owner-accepted');
  assert.equal(accepted.accepted, true);
  assert.equal(accepted.acceptanceRecorded, true);
  assert.equal(accepted.commit, COMMIT);
  assert.equal(accepted.proofDigest, proof.proofDigest);

  const staleCommit = ws23.verifyM2Acceptance({
    proof,
    ownerAcceptance: record,
    expectedCommit: OTHER_COMMIT,
    expectedProofDigest: proof.proofDigest
  });
  assert.equal(staleCommit.ok, false);
  assert.equal(staleCommit.status, 'refused');
  assert.equal(staleCommit.accepted, false);
  assert.ok(staleCommit.errors.some(error => error.code === 'stale_or_substituted_commit'));

  const otherProof = ws23.verifyM2Acceptance({
    proof: { ...clone(proof), commit: OTHER_COMMIT },
    ownerAcceptance: record,
    expectedCommit: COMMIT
  });
  assert.equal(otherProof.ok, false);
  assert.ok(otherProof.errors.some(error => error.code === 'stale_or_substituted_commit'));

  const wrongDigest = ws23.verifyM2Acceptance({
    proof,
    ownerAcceptance: { ...record, proofDigest: 'f'.repeat(64) },
    expectedCommit: COMMIT,
    expectedProofDigest: proof.proofDigest
  });
  assert.equal(wrongDigest.ok, false);
  assert.ok(wrongDigest.errors.some(error => error.code === 'stale_or_substituted_proof_digest'));

  const rejected = ws23.verifyM2Acceptance({
    proof,
    ownerAcceptance: { ...record, decision: 'rejected' },
    expectedCommit: COMMIT
  });
  assert.equal(rejected.ok, false);
  assert.ok(rejected.errors.some(error => error.code === 'owner_not_approved'));

  const missingProof = ws23.verifyM2Acceptance({ ownerAcceptance: record, expectedCommit: COMMIT });
  assert.equal(missingProof.ok, false);
  assert.equal(missingProof.status, 'refused');
  assert.ok(missingProof.errors.some(error => error.code === 'missing_proof'));

  const tamperedProof = clone(proof);
  tamperedProof.review.summary.failedChecks = 99;
  const tampered = ws23.verifyM2Acceptance({ proof: tamperedProof, ownerAcceptance: record, expectedCommit: COMMIT });
  assert.equal(tampered.ok, false);
  assert.ok(tampered.errors.some(error => error.code === 'stale_or_substituted_proof_digest'));

  let acceptanceCalls = 0;
  let proofCalls = 0;
  const callbackRecord = {
    ...record,
    onApprove: () => { acceptanceCalls += 1; }
  };
  const callbackResult = ws23.verifyM2Acceptance({ proof, ownerAcceptance: callbackRecord, expectedCommit: COMMIT });
  assert.equal(callbackResult.ok, false);
  assert.ok(callbackResult.errors.some(error => error.code === 'unknown_acceptance_field'));
  assert.equal(acceptanceCalls, 0, 'M2 acceptance verification must not invoke callbacks');

  const callbackProof = {
    ...clone(proof),
    onAccept: () => { proofCalls += 1; }
  };
  const callbackProofResult = ws23.verifyM2Acceptance({ proof: callbackProof, ownerAcceptance: record, expectedCommit: COMMIT });
  assert.equal(callbackProofResult.ok, false);
  assert.ok(callbackProofResult.errors.some(error => error.code === 'unknown_proof_field'));
  assert.equal(proofCalls, 0, 'M2 proof verification must not invoke callbacks');

  assert.throws(() => ws23.verifyM2Acceptance({ proof, onApprove: () => {} }), /Unknown verifyM2Acceptance option/);
  assert.equal(acceptanceCalls + proofCalls, 0);
});

test('M4 acceptance verifies live fresh evidence and refuses tampered, stale, self-approving and callback evidence', () => {
  const snapshot = liveSnapshot();
  const evidence = snapshot.m4;
  const valid = ws23.verifyM4Acceptance({
    performanceReport: evidence.performanceReport,
    reviewReport: evidence.reviewReport,
    handoff: evidence.handoff,
    handoffMarkdown: evidence.handoffMarkdown,
    ws22Snapshot: snapshot.ws22Snapshot
  });
  assert.equal(valid.ok, true, JSON.stringify(valid.errors));
  assert.equal(valid.status, 'ready-for-owner-release-review');
  assert.equal(valid.accepted, false);
  assert.equal(valid.acceptanceRecorded, false);
  assert.equal(valid.selfApproved, false);
  assert.deepEqual(valid.freshness, { liveFresh: true, handoffFresh: true, markdownFresh: true });

  const tamperedPerformance = clone(evidence.performanceReport);
  tamperedPerformance.pages[0].metrics.lighthousePerformanceScore = 1;
  const performanceResult = ws23.verifyM4Acceptance({
    performanceReport: tamperedPerformance,
    reviewReport: evidence.reviewReport,
    handoff: evidence.handoff,
    handoffMarkdown: evidence.handoffMarkdown,
    ws22Snapshot: snapshot.ws22Snapshot
  });
  assert.equal(performanceResult.ok, false);
  assert.equal(performanceResult.status, 'refused');
  assert.ok(performanceResult.errors.length > 0);

  const substitutedReview = clone(evidence.reviewReport);
  substitutedReview.reviewDigest = '0'.repeat(64);
  const reviewResult = ws23.verifyM4Acceptance({
    performanceReport: evidence.performanceReport,
    reviewReport: substitutedReview,
    handoff: evidence.handoff,
    handoffMarkdown: evidence.handoffMarkdown,
    ws22Snapshot: snapshot.ws22Snapshot
  });
  assert.equal(reviewResult.ok, false);
  assert.ok(reviewResult.errors.some(error => error.code === 'review_digest_mismatch' || error.code === 'stale_review_report'));

  const selfApprovingHandoff = { ...clone(evidence.handoff), acceptanceRecorded: true };
  const selfApproving = ws23.verifyM4Acceptance({
    performanceReport: evidence.performanceReport,
    reviewReport: evidence.reviewReport,
    handoff: selfApprovingHandoff,
    handoffMarkdown: evidence.handoffMarkdown,
    ws22Snapshot: snapshot.ws22Snapshot
  });
  assert.equal(selfApproving.ok, false);
  assert.ok(selfApproving.errors.some(error => error.code === 'handoff_records_acceptance' || error.code === 'acceptance_claim_not_allowed'));

  const staleHandoff = clone(evidence.handoff);
  staleHandoff.releaseSections.commands = ['echo stale'];
  const stale = ws23.verifyM4Acceptance({
    performanceReport: evidence.performanceReport,
    reviewReport: evidence.reviewReport,
    handoff: staleHandoff,
    handoffMarkdown: evidence.handoffMarkdown,
    ws22Snapshot: snapshot.ws22Snapshot
  });
  assert.equal(stale.ok, false);
  assert.ok(stale.errors.some(error => error.code === 'handoff_digest_mismatch' || error.code === 'stale_release_handoff' || error.code === 'handoff_release_sections_mismatch'));

  const staleMarkdown = ws23.verifyM4Acceptance({
    performanceReport: evidence.performanceReport,
    reviewReport: evidence.reviewReport,
    handoff: evidence.handoff,
    handoffMarkdown: evidence.handoffMarkdown + '\nstale',
    ws22Snapshot: snapshot.ws22Snapshot
  });
  assert.equal(staleMarkdown.ok, false);
  assert.ok(staleMarkdown.errors.some(error => error.code === 'stale_release_handoff_markdown'));

  const staleRevision = ws23.verifyM4Acceptance({
    performanceReport: evidence.performanceReport,
    reviewReport: evidence.reviewReport,
    handoff: evidence.handoff,
    handoffMarkdown: evidence.handoffMarkdown,
    ws22Snapshot: snapshot.ws22Snapshot,
    expectedCatalogRevision: { ...ws23.WS23_M4_ACTIVE_BASELINE.catalogRevision, ws20PreviewDigest: '0'.repeat(64) }
  });
  assert.equal(staleRevision.ok, false);
  assert.ok(staleRevision.errors.some(error => /stale_catalog_revision|baseline_catalog_revision_mismatch/.test(error.code)));

  const missing = ws23.verifyM4Acceptance({});
  assert.equal(missing.ok, false);
  assert.equal(missing.status, 'missing-evidence');
  assert.ok(missing.errors.some(error => error.code === 'missing_m4_evidence'));

  let callbackCalls = 0;
  const callbackHandoff = {
    ...clone(evidence.handoff),
    onPublish: () => { callbackCalls += 1; }
  };
  const callbackPerformance = {
    ...clone(evidence.performanceReport),
    onExport: () => { callbackCalls += 1; }
  };
  const callbackResult = ws23.verifyM4Acceptance({
    performanceReport: callbackPerformance,
    reviewReport: evidence.reviewReport,
    handoff: callbackHandoff,
    handoffMarkdown: evidence.handoffMarkdown,
    ws22Snapshot: snapshot.ws22Snapshot
  });
  assert.equal(callbackResult.ok, false);
  assert.ok(callbackResult.errors.some(error => error.code === 'callback_not_accepted'));
  assert.equal(callbackCalls, 0, 'M4 verification must not invoke callbacks');

  assert.throws(() => ws23.verifyM4Acceptance({ handoff: evidence.handoff, onPublish: () => {} }), /Unknown verifyM4Acceptance option/);
  assert.equal(callbackCalls, 0);
});

test('verification report validator refuses tampered, substituted, self-approving and callback-bearing reports', () => {
  const report = liveReport();
  assert.equal(ws23.validateWs23VerificationReport(report).ok, true);

  const tamperedSummary = { ...clone(report), summary: { ...clone(report).summary, contractStreams: 21 } };
  const tamperedSummaryResult = ws23.validateWs23VerificationReport(tamperedSummary);
  assert.equal(tamperedSummaryResult.ok, false);
  assert.ok(tamperedSummaryResult.errors.some(error => error.code === 'verification_summary_mismatch'));
  assert.ok(tamperedSummaryResult.errors.some(error => error.code === 'verification_digest_mismatch'));

  const changedDigest = { ...clone(report), verificationDigest: '0'.repeat(64) };
  const digestResult = ws23.validateWs23VerificationReport(changedDigest);
  assert.equal(digestResult.ok, false);
  assert.ok(digestResult.errors.some(error => error.code === 'verification_digest_mismatch'));

  const forgedAcceptance = clone(report);
  forgedAcceptance.acceptance.m4.accepted = true;
  forgedAcceptance.acceptance.m4.acceptanceRecorded = true;
  forgedAcceptance.summary.m4Accepted = true;
  forgedAcceptance.summary.m4AcceptanceRecorded = true;
  const forgedResult = ws23.validateWs23VerificationReport(forgedAcceptance);
  assert.equal(forgedResult.ok, false);
  assert.ok(forgedResult.errors.some(error => error.code === 'acceptance_claim_not_allowed'));

  const staleStatus = { ...clone(report), status: 'blocked' };
  const statusResult = ws23.validateWs23VerificationReport(staleStatus);
  assert.equal(statusResult.ok, false);
  assert.ok(statusResult.errors.some(error => error.code === 'verification_status_mismatch'));

  let callbackCalls = 0;
  const callbackReport = { ...clone(report), onPublish: () => { callbackCalls += 1; } };
  const callbackResult = ws23.validateWs23VerificationReport(callbackReport);
  assert.equal(callbackResult.ok, false);
  assert.ok(callbackResult.errors.some(error => error.code === 'callback_not_accepted'));
  assert.equal(callbackCalls, 0, 'report validation must not invoke callbacks');

  assert.throws(() => ws23.validateWs23VerificationReport(report, { extra: true }), /Unknown validateWs23VerificationReport option/);
  assert.equal(callbackCalls, 0);
});
