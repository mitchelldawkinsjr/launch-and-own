// WS14 — duplicate and concurrent clicks.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  checkValue, countValue, refusalCodes, runProbe, statusValue
} from './assert-probes.mjs';

test('the same idempotency key returns the same job', async () => {
  const result = await runProbe('clicks.same-idempotency-key');
  assert.equal(result.status, 'pass');
  assert.equal(statusValue(result, 'first'), 'created');
  assert.equal(statusValue(result, 'second'), 'existing');
  assert.equal(countValue(result, 'jobs'), 1);
});

test('concurrent adds with different keys create one job and refuse the second', async () => {
  const result = await runProbe('clicks.concurrent-different-keys');
  assert.equal(result.status, 'pass');
  assert.equal(checkValue(result, 'one_job'), true);
  assert.equal(countValue(result, 'jobs'), 1);
  assert.equal(countValue(result, 'provider.writes'), 0);
});

test('a duplicate authorize is answered from the checkpoint', async () => {
  const result = await runProbe('clicks.duplicate-authorize');
  assert.equal(result.status, 'pass');
  assert.equal(statusValue(result, 'second_authorize'), 'duplicate');
  assert.equal(statusValue(result, 'second_authorize.code'), 'authorize_duplicate');
  assert.equal(countValue(result, 'executions'), 1);
});

test('a duplicate apply never reaches the provider twice', async () => {
  const result = await runProbe('clicks.duplicate-apply');
  assert.equal(result.status, 'pass');
  assert.equal(statusValue(result, 'second_apply.code'), 'apply_duplicate');
  assert.equal(countValue(result, 'provider.writes'), 1);
});

test('adding a service that is already live is refused', async () => {
  const result = await runProbe('clicks.add-after-live');
  assert.equal(result.status, 'pass');
  assert.deepEqual(refusalCodes(result), ['activation_live']);
  assert.equal(countValue(result, 'jobs'), 1);
});
