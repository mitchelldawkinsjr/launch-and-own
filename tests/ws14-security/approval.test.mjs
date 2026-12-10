// WS14 — stale, replaced and replayed approvals.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  checkValue, countValue, refusalCodes, runProbe, statusValue
} from './assert-probes.mjs';

test('an expired approval is refused and nothing is written', async () => {
  const result = await runProbe('approval.expired');
  assert.equal(result.status, 'pass');
  assert.deepEqual(refusalCodes(result), ['approval_expired']);
  assert.equal(statusValue(result, 'job.phase'), 'awaiting_approval');
  assert.equal(countValue(result, 'provider.writes'), 0);
});

test('a replacement review binds only its own envelope', async () => {
  const result = await runProbe('approval.superseded-review');
  assert.equal(result.status, 'pass');
  assert.deepEqual(refusalCodes(result), ['review_binding_mismatch']);
  assert.equal(checkValue(result, 'approval.replaced'), true);
  assert.equal(countValue(result, 'provider.writes'), 0);
});

test('a consumed approval id cannot authorize a second job', async () => {
  const result = await runProbe('approval.consumed-by-second-job');
  assert.equal(result.status, 'pass');
  assert.deepEqual(refusalCodes(result), ['approval_consumed']);
  assert.equal(countValue(result, 'executions'), 1);
  assert.equal(countValue(result, 'approvals.consumed'), 1);
});

test('re-authorizing an executed job at the engine layer is refused', async () => {
  const result = await runProbe('approval.replayed-after-execution');
  assert.equal(result.status, 'pass');
  assert.deepEqual(refusalCodes(result), ['phase_mismatch']);
  assert.equal(countValue(result, 'provider.writes'), 1);
});
