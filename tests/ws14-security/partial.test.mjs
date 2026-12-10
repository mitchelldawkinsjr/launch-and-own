// WS14 — provider partial success.

import assert from 'node:assert/strict';
import test from 'node:test';

import { checkValue, runProbe, statusValue } from './assert-probes.mjs';

test('a non-retryable mid-run failure stops honestly and never claims live', async () => {
  const result = await runProbe('partial.non-retryable-failure');
  assert.equal(result.status, 'pass');
  assert.equal(statusValue(result, 'job.phase'), 'failed');
  assert.equal(statusValue(result, 'job.lastCode'), 'quota_exhausted');
  assert.equal(statusValue(result, 'job.nextAction'), 'owner_decision');
});

test('a retryable failure resumes and completes verification', async () => {
  const result = await runProbe('partial.retryable-then-complete');
  assert.equal(result.status, 'pass');
  assert.equal(statusValue(result, 'after_resume'), 'pending_deployment');
  assert.equal(checkValue(result, 'verified_live'), true);
});
