// WS10 required check evidence contract tests (M2 hub #313, work thread #336).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  WS10_CHECK_EVIDENCE_SCHEMA,
  WS10_CHECK_EVIDENCE_VERSION,
  WS10_REQUIRED_CHECK_COMMANDS,
  WS10_REQUIRED_CHECK_IDS,
  buildCheckEvidence as makeEvidence,
  summarizeCheckEvidence,
  validateCheckEvidence
} from '../../src/ws10-independent/index.mjs';

const clone = value => JSON.parse(JSON.stringify(value));

const buildCheckEvidence = results => makeEvidence(results, 'a'.repeat(40));

function passingResults() {
  return WS10_REQUIRED_CHECK_COMMANDS.map(definition => ({
    id: definition.id,
    status: definition.required ? 'passed' : 'skipped',
    exitCode: definition.required ? 0 : 1,
    stdoutSha256: 'a'.repeat(64),
    stdoutBytes: 128,
    stderrSha256: 'b'.repeat(64),
    stderrBytes: 0,
    reason: definition.required ? null : 'Playwright devDependencies or Chromium are not installed'
  }));
}

test('passing required check evidence validates and summarizes all command kinds', () => {
  const evidence = buildCheckEvidence(passingResults());
  assert.equal(evidence.schema, WS10_CHECK_EVIDENCE_SCHEMA);
  assert.equal(evidence.version, WS10_CHECK_EVIDENCE_VERSION);
  assert.equal(evidence.ok, true);
  assert.equal(evidence.checks.length, WS10_REQUIRED_CHECK_COMMANDS.length);
  assert.equal(evidence.checks.filter(entry => entry.required).length, 9);
  const validation = validateCheckEvidence(evidence);
  assert.equal(validation.ok, true, validation.errors.map(error => error.code + '@' + error.path).join(', '));
  assert.equal(validation.status, 'checks-passed');
  assert.deepEqual(
    { ...validation.summary },
    {
      total: 10,
      requiredTotal: 9,
      requiredPresent: 9,
      passed: 9,
      failed: 0,
      skipped: 1
    }
  );
  const summary = summarizeCheckEvidence(evidence);
  assert.equal(summary.requiredPresent, WS10_REQUIRED_CHECK_IDS.length);

  const order = evidence.checks.map(entry => entry.id);
  assert.deepEqual(order, WS10_REQUIRED_CHECK_COMMANDS.map(entry => entry.id));
  assert.equal(evidence.checks.find(entry => entry.id === 'full-existing-suite').command, 'npm test');
  assert.equal(evidence.checks.find(entry => entry.id === 'distribution-gate').command, 'npm run qa:distribution');
  assert.equal(evidence.checks.find(entry => entry.id === 'ws9-browser-evidence-committed').kind, 'browser-evidence');
});

test('failed, missing, tampered or secret-bearing check evidence is refused', () => {
  const base = buildCheckEvidence(passingResults());

  const failedRequired = clone(base);
  const suite = failedRequired.checks.find(entry => entry.id === 'full-existing-suite');
  suite.status = 'failed';
  suite.exitCode = 1;
  suite.reason = 'Command exited with code 1';
  failedRequired.ok = false;
  const failedCheck = validateCheckEvidence(failedRequired);
  assert.equal(failedCheck.ok, false);
  assert.ok(failedCheck.errors.some(error => error.code === 'required_check_failed'));

  const missing = clone(base);
  missing.checks = missing.checks.filter(entry => entry.id !== 'distribution-gate');
  const missingCheck = validateCheckEvidence(missing);
  assert.equal(missingCheck.ok, false);
  assert.ok(missingCheck.errors.some(error => error.code === 'missing_required_check'));

  const tamperedCommand = clone(base);
  tamperedCommand.checks[0].command = 'npm run something-else';
  const tamperedCheck = validateCheckEvidence(tamperedCommand);
  assert.equal(tamperedCheck.ok, false);
  assert.ok(tamperedCheck.errors.some(error => error.code === 'check_command_mismatch'));

  const unknownEntry = clone(base);
  unknownEntry.checks.push({
    id: 'extra-unreviewed-check',
    command: 'true',
    kind: 'full-suite',
    required: false,
    status: 'passed',
    exitCode: 0,
    stdoutSha256: 'a'.repeat(64),
    stdoutBytes: 0,
    stderrSha256: 'b'.repeat(64),
    stderrBytes: 0,
    reason: null
  });
  const unknownCheck = validateCheckEvidence(unknownEntry);
  assert.equal(unknownCheck.ok, false);
  assert.ok(unknownCheck.errors.some(error => error.code === 'unknown_check_id'));

  const duplicate = clone(base);
  duplicate.checks.push(clone(duplicate.checks[0]));
  assert.ok(validateCheckEvidence(duplicate).errors.some(error => error.code === 'duplicate_check_id'));

  const skippedRequired = clone(base);
  const nodeCheck = skippedRequired.checks.find(entry => entry.id === 'm0-ws2-define-check');
  nodeCheck.status = 'skipped';
  nodeCheck.exitCode = 1;
  nodeCheck.reason = 'skipped';
  skippedRequired.ok = false;
  assert.ok(validateCheckEvidence(skippedRequired).errors.some(error => error.code === 'required_check_skipped'));

  const passedNonZero = clone(base);
  passedNonZero.checks[0].exitCode = 2;
  assert.ok(validateCheckEvidence(passedNonZero).errors.some(error => error.code === 'check_passed_with_nonzero_exit'));

  const secretReason = clone(base);
  secretReason.checks[0].status = 'failed';
  secretReason.checks[0].exitCode = 1;
  secretReason.checks[0].reason = 'token ghp_' + 'q'.repeat(36);
  secretReason.ok = false;
  const secretCheck = validateCheckEvidence(secretReason);
  assert.equal(secretCheck.ok, false);
  assert.ok(secretCheck.errors.some(error => /secret|token/i.test(error.code)));

  const extraField = clone(base);
  extraField.checks[0].approved = true;
  assert.ok(validateCheckEvidence(extraField).errors.some(error => error.code === 'unknown_check_entry_field'));

  let callbackCalls = 0;
  const callback = clone(base);
  callback.onApprove = () => { callbackCalls += 1; };
  assert.ok(validateCheckEvidence(callback).errors.some(error => error.code === 'unknown_check_evidence_field'));
  assert.equal(callbackCalls, 0);

  const okMismatch = clone(base);
  okMismatch.ok = false;
  assert.ok(validateCheckEvidence(okMismatch).errors.some(error => error.code === 'check_evidence_ok_mismatch'));

  assert.equal(validateCheckEvidence(null).ok, false);
  assert.ok(validateCheckEvidence(null).errors.some(error => error.code === 'invalid_check_evidence'));
});

test('buildCheckEvidence marks unexecuted required commands as failed and refuses unknown ids', () => {
  const missing = buildCheckEvidence(passingResults().filter(entry => entry.id !== 'full-existing-suite'));
  assert.equal(missing.ok, false);
  const suite = missing.checks.find(entry => entry.id === 'full-existing-suite');
  assert.equal(suite.status, 'failed');
  assert.equal(suite.reason, 'Command was not executed');
  assert.equal(validateCheckEvidence(missing).ok, false);

  assert.throws(() => buildCheckEvidence([{ id: 'nope' }]), /Unknown check id/);
  assert.throws(() => buildCheckEvidence([{ id: 'full-existing-suite' }, { id: 'full-existing-suite' }]), /Duplicate check id/);
  assert.throws(() => buildCheckEvidence([null]), /must be an object/);
});
