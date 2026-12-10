// WS14 — interrupted execution and recovery.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  checkValue, countValue, runProbe, statusValue
} from './assert-probes.mjs';

test('a dropped response blocks writes until reconciliation, then resume verifies', async () => {
  const result = await runProbe('interruption.dropped-response');
  assert.equal(result.status, 'pass');
  assert.equal(statusValue(result, 'after_run'), 'reconciling');
  assert.equal(statusValue(result, 'after_resume'), 'pending_deployment');
  assert.equal(checkValue(result, 'verified_live'), true);
  // The dropped repository attempt plus its retry, and one apply each for the
  // resources that completed: a re-dispatch of completed steps would show here.
  assert.equal(countValue(result, 'repository.applies'), 2);
  assert.equal(countValue(result, 'completed_resources.applies'), 3);
});

test('a committed write with a lost response is reconciled without a duplicate', async () => {
  const result = await runProbe('interruption.committed-lost-response');
  assert.equal(result.status, 'pass');
  assert.equal(statusValue(result, 'reconcile'), 'resolved');
  assert.equal(countValue(result, 'repository.applies'), 1);
  assert.equal(checkValue(result, 'verified_live'), true);
});

test('a process restart resumes from the durable store and verifies', async () => {
  const result = await runProbe('interruption.process-restart');
  assert.equal(result.status, 'pass');
  assert.equal(statusValue(result, 'after_restart_resume'), 'pending_deployment');
  assert.equal(checkValue(result, 'verified_live'), true);
  assert.equal(countValue(result, 'repository.applies'), 2);
  assert.equal(countValue(result, 'completed_resources.applies'), 3);
});
