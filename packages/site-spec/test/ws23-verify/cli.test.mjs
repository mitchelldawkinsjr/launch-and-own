// WS23 CLI tests (M5 hub #313, workstream BC). Runs the real Node CLI entry
// point offline for verify/map/adapter/rollback and exercises M2 proof/owner
// acceptance success and stale-substituted refusal through the CLI.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws23 from '../../src/ws23-verify/index.js';
import * as ws10 from '../../src/ws10-independent/index.mjs';
import { collectRepositorySnapshot, proofInputsFromSnapshot } from '../../src/ws10-independent/repository.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CLI = join(ROOT, 'packages/site-spec/src/ws23-verify/cli.js');
const COMMIT = 'a'.repeat(40);
const OTHER_COMMIT = 'b'.repeat(40);

function runCli(args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024
  });
}

let cachedProof = null;
function m2Proof() {
  if (cachedProof) return cachedProof;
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
  cachedProof = ws10.buildIntegrationProof({ commit: COMMIT, report });
  return cachedProof;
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

test('CLI help, verify, summary, map, adapter and rollback run offline with structured JSON', () => {
  const help = runCli(['--help']);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /verify/);
  assert.match(help.stdout, /map/);
  assert.match(help.stdout, /adapter/);
  assert.match(help.stdout, /rollback/);
  assert.match(help.stdout, /never records owner acceptance|no provider/i);

  const verify = runCli(['verify']);
  assert.equal(verify.status, 1, verify.stderr + verify.stdout);
  const report = JSON.parse(verify.stdout);
  assert.equal(report.schema, 'launch-and-own/ws23-verification-report');
  assert.equal(report.ok, false);
  assert.equal(report.diagnosticsOk, true);
  assert.equal(report.status, 'pending-acceptance');
  assert.equal(report.contractVersions.ok, true);
  assert.equal(report.contractVersions.checkedStreams, 22);
  assert.equal(report.contractVersions.checkedConstants, 67);
  assert.equal(report.boundaries.ok, true);
  assert.equal(report.boundaries.boundaryCount, 9);
  assert.equal(report.boundaries.boundaryFileCount, 21);
  assert.equal(report.acceptance.m2.status, 'pending-owner-acceptance');
  assert.equal(report.acceptance.m2.accepted, false);
  assert.equal(report.acceptance.m4.status, 'ready-for-owner-release-review');
  assert.equal(report.acceptance.m4.ok, true);
  assert.equal(report.acceptance.m4.accepted, false);
  assert.equal(report.acceptance.m4.acceptanceRecorded, false);
  assert.equal(report.acceptance.m4.handoffDigest, 'b650ba8dfd9d885d1ff72fe6adb95727fae698ae3015ae02375d5ee822c8c11a');
  assert.equal(report.nativeAdapter.defaultStatus, 'disabled');
  assert.equal(report.nativeAdapter.optInStatus, 'enabled-opt-in');
  assert.equal(report.nativeAdapter.importedZipStatus, 'refused');
  assert.equal(report.rollback.ok, true);
  assert.match(report.verificationDigest, /^[a-f0-9]{64}$/);

  const summary = runCli(['verify', '--summary']);
  assert.equal(summary.status, 1, summary.stderr + summary.stdout);
  assert.match(summary.stdout, /WS23 verification PENDING ACCEPTANCE/);
  assert.match(summary.stdout, /contract versions: 22 streams \/ 67 constants/);
  assert.match(summary.stdout, /M2 acceptance: pending-owner-acceptance/);
  assert.match(summary.stdout, /M4 acceptance: ready-for-owner-release-review/);

  const map = runCli(['map']);
  assert.equal(map.status, 0, map.stderr + map.stdout);
  const parsedMap = JSON.parse(map.stdout);
  assert.equal(parsedMap.ok, true);
  assert.equal(parsedMap.boundaryCount, 9);
  assert.equal(parsedMap.boundaryFileCount, 21);
  assert.equal(parsedMap.productionIsolation.ok, true);
  const zipBoundary = parsedMap.boundaries.find(entry => entry.id === 'zip-import');
  assert.equal(zipBoundary.ok, true);
  assert.ok(zipBoundary.files.some(file => file.path === 'onboarding/website-zip.mjs' && file.ok === true));

  const adapterDefault = runCli(['adapter']);
  assert.equal(adapterDefault.status, 0, adapterDefault.stderr + adapterDefault.stdout);
  const parsedDefault = JSON.parse(adapterDefault.stdout);
  assert.equal(parsedDefault.command, 'adapter');
  assert.equal(parsedDefault.ok, true);
  assert.equal(parsedDefault.active, false);
  assert.equal(parsedDefault.status, 'disabled');
  assert.equal(parsedDefault.productionWired, false);

  const adapterEnabled = runCli(['adapter', '--enable']);
  assert.equal(adapterEnabled.status, 0, adapterEnabled.stderr + adapterEnabled.stdout);
  const parsedEnabled = JSON.parse(adapterEnabled.stdout);
  assert.equal(parsedEnabled.ok, true);
  assert.equal(parsedEnabled.active, true);
  assert.equal(parsedEnabled.status, 'enabled-opt-in');
  assert.equal(parsedEnabled.productionWired, false);
  assert.equal(parsedEnabled.adapter.implemented, false);
  assert.equal(parsedEnabled.adapter.importedZipConversionAllowed, false);

  const adapterZip = runCli(['adapter', '--source', 'imported-zip']);
  assert.equal(adapterZip.status, 1);
  const parsedZip = JSON.parse(adapterZip.stdout);
  assert.equal(parsedZip.ok, false);
  assert.equal(parsedZip.active, false);
  assert.equal(parsedZip.status, 'refused');
  assert.ok(parsedZip.errors.some(error => error.code === 'imported_zip_separate'));

  const rollback = runCli(['rollback']);
  assert.equal(rollback.status, 0, rollback.stderr + rollback.stdout);
  const parsedRollback = JSON.parse(rollback.stdout);
  assert.equal(parsedRollback.ok, true);
  assert.equal(parsedRollback.validation.ok, true);
  assert.equal(parsedRollback.rollbackPlan.productionSideEffects, false);
  assert.equal(parsedRollback.rollbackPlan.productionRollbackRequired, false);
  assert.equal(parsedRollback.rollbackPlan.steps.length, 4);
  assert.equal(parsedRollback.boundaries.ok, true);
  assert.equal(parsedRollback.boundaries.boundaryFileCount, 21);
});

test('CLI verify accepts exact separate M2 proof/acceptance and refuses stale or substituted evidence via the real entry point', () => {
  const proof = m2Proof();
  const record = validAcceptance(proof);
  const dir = mkdtempSync(join(tmpdir(), 'ws23-verify-'));
  try {
    const proofPath = join(dir, 'proof.json');
    const acceptancePath = join(dir, 'acceptance.json');
    const staleAcceptancePath = join(dir, 'acceptance-stale.json');
    const callbackAcceptancePath = join(dir, 'acceptance-callback.json');
    writeFileSync(proofPath, JSON.stringify(proof, null, 2) + '\n', 'utf8');
    writeFileSync(acceptancePath, JSON.stringify(record, null, 2) + '\n', 'utf8');
    writeFileSync(staleAcceptancePath, JSON.stringify({ ...record, commit: OTHER_COMMIT }, null, 2) + '\n', 'utf8');
    writeFileSync(callbackAcceptancePath, JSON.stringify({ ...record, onApprove: 'must-be-refused' }, null, 2) + '\n', 'utf8');

    const accepted = runCli([
      'verify',
      '--m2-proof', proofPath,
      '--m2-acceptance', acceptancePath,
      '--commit', COMMIT,
      '--digest', proof.proofDigest
    ]);
    // M2 alone does not open the gate; M4 approval is still missing.
    assert.equal(accepted.status, 1, accepted.stderr + accepted.stdout);
    const acceptedReport = JSON.parse(accepted.stdout);
    assert.equal(acceptedReport.status, 'pending-acceptance');
    assert.equal(acceptedReport.acceptance.m2.status, 'owner-accepted');
    assert.equal(acceptedReport.acceptance.m2.accepted, true);
    assert.equal(acceptedReport.acceptance.m2.acceptanceRecorded, true);
    assert.equal(acceptedReport.acceptance.m2.commit, COMMIT);
    assert.equal(acceptedReport.acceptance.m2.proofDigest, proof.proofDigest);
    // M4 posture remains independently verified and never self-accepted.
    assert.equal(acceptedReport.acceptance.m4.status, 'ready-for-owner-release-review');
    assert.equal(acceptedReport.acceptance.m4.accepted, false);

    const stale = runCli([
      'verify',
      '--m2-proof', proofPath,
      '--m2-acceptance', staleAcceptancePath,
      '--commit', COMMIT,
      '--digest', proof.proofDigest
    ]);
    assert.equal(stale.status, 1);
    const staleReport = JSON.parse(stale.stdout);
    assert.equal(staleReport.ok, false);
    assert.equal(staleReport.status, 'blocked');
    assert.equal(staleReport.acceptance.m2.status, 'refused');
    assert.equal(staleReport.acceptance.m2.accepted, false);
    assert.ok(staleReport.acceptance.m2.errors.some(error => error.code === 'commit_mismatch' || error.code === 'stale_or_substituted_commit'));
    // Protected sections remain unchanged and no evidence was mutated by CLI.
    assert.equal(staleReport.acceptance.m4.ok, true);
    assert.equal(staleReport.boundaries.ok, true);

    const staleDigest = runCli([
      'verify',
      '--m2-proof', proofPath,
      '--m2-acceptance', acceptancePath,
      '--commit', COMMIT,
      '--digest', 'f'.repeat(64)
    ]);
    assert.equal(staleDigest.status, 1);
    const staleDigestReport = JSON.parse(staleDigest.stdout);
    assert.equal(staleDigestReport.acceptance.m2.status, 'refused');
    assert.ok(staleDigestReport.acceptance.m2.errors.some(error => error.code === 'stale_or_substituted_proof_digest'));

    const callback = runCli([
      'verify',
      '--m2-proof', proofPath,
      '--m2-acceptance', callbackAcceptancePath,
      '--commit', COMMIT,
      '--digest', proof.proofDigest
    ]);
    assert.equal(callback.status, 1);
    const callbackReport = JSON.parse(callback.stdout);
    assert.equal(callbackReport.acceptance.m2.status, 'refused');
    assert.ok(callbackReport.acceptance.m2.errors.some(error => error.code === 'unknown_acceptance_field'));

    const missing = runCli(['verify', '--m2-proof', join(dir, 'missing.json')]);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /Cannot read M2 proof file/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F-001: CLI verify passes only with exact M2 and M4 owner records', () => {
  const proof = m2Proof();
  const m4 = {
    schema: 'launch-and-own/ws23-m4-owner-release-approval',
    version: 1,
    reviewer: 'Synthetic Test Owner',
    role: 'Repository owner (test fixture)',
    decision: 'approved',
    recordedAt: '2026-12-31',
    handoffDigest: ws23.WS23_M4_ACTIVE_BASELINE.handoffDigest,
    catalogRevision: ws23.WS23_M4_ACTIVE_BASELINE.catalogRevision,
    notes: 'Test-only synthetic approval fixture; not a real owner approval.'
  };
  const dir = mkdtempSync(join(tmpdir(), 'ws23-f001-'));
  let count = 0;
  const file = value => {
    const path = join(dir, (count += 1) + '.json');
    writeFileSync(path, JSON.stringify(value), 'utf8');
    return path;
  };
  try {
    const binding = ['--commit', COMMIT, '--digest', proof.proofDigest];
    const m2Args = ['--m2-proof', file(proof), '--m2-acceptance', file(validAcceptance(proof))];
    const m4Args = record => ['--m4-approval', file(record)];
    const verify = (label, args) => {
      const run = runCli(['verify', ...args]);
      assert.ok(run.stdout.startsWith('{'), label + ': ' + run.stderr);
      const report = JSON.parse(run.stdout);
      assert.equal(ws23.validateWs23VerificationReport(report).ok, true, label);
      return { exit: run.status, report };
    };

    const pending = {
      'no records': [],
      'M2 only': [...m2Args, ...binding],
      'M4 only': m4Args(m4)
    };
    for (const [label, args] of Object.entries(pending)) {
      const { exit, report } = verify(label, args);
      assert.equal(exit, 1, label);
      assert.equal(report.ok, false, label);
      assert.equal(report.status, 'pending-acceptance', label);
      assert.equal(report.diagnosticsOk, true, label);
      assert.equal(report.prerequisitesAccepted, false, label);
    }

    const refused = {
      'M2 without expected binding': [...m2Args, ...m4Args(m4)],
      'stale M2 commit': [...m2Args, '--commit', OTHER_COMMIT, '--digest', proof.proofDigest, ...m4Args(m4)],
      'substituted M2 digest': [...m2Args, '--commit', COMMIT, '--digest', 'f'.repeat(64), ...m4Args(m4)],
      'substituted handoff digest': [...m2Args, ...binding, ...m4Args({ ...m4, handoffDigest: 'f'.repeat(64) })],
      'historical pre-WS35 handoff approval': [...m2Args, ...binding, ...m4Args({
        ...m4,
        handoffDigest: ws23.WS23_M4_ACCEPTED_BASELINE.handoffDigest,
        catalogRevision: ws23.WS23_M4_ACCEPTED_BASELINE.catalogRevision
      })],
      'WS35 handoff approval': [...m2Args, ...binding, ...m4Args({
        ...m4,
        handoffDigest: ws23.WS23_M4_WS35_CANDIDATE.handoffDigest,
        catalogRevision: ws23.WS23_M4_WS35_CANDIDATE.catalogRevision
      })],
      'stale catalog revision': [...m2Args, ...binding, ...m4Args({ ...m4, catalogRevision: { ...m4.catalogRevision, ws20PreviewDigest: '0'.repeat(64) } })],
      'rejected M4': [...m2Args, ...binding, ...m4Args({ ...m4, decision: 'rejected' })],
      'automated self-approval': [...m2Args, ...binding, ...m4Args({ ...m4, reviewer: 'ws22-independent-integration-reviewer (automated read-only gate)' })],
      'unknown field': [...m2Args, ...binding, ...m4Args({ ...m4, onApprove: 'x' })]
    };
    for (const [label, args] of Object.entries(refused)) {
      const { exit, report } = verify(label, args);
      assert.equal(exit, 1, label);
      assert.equal(report.ok, false, label);
      assert.equal(report.prerequisitesAccepted, false, label);
    }

    const { exit, report } = verify('both records', [...m2Args, ...binding, ...m4Args(m4)]);
    assert.equal(exit, 0, JSON.stringify(report.acceptance));
    assert.equal(report.ok, true);
    assert.equal(report.status, 'verified-offline');
    assert.equal(report.prerequisitesAccepted, true);
    assert.equal(report.acceptance.m4.status, 'owner-accepted');
    assert.equal(report.acceptance.m4.accepted, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
