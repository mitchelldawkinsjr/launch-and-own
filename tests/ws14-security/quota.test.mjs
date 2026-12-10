// WS14 — quota exhaustion.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  checkValue, countValue, refusalCodes, runProbe, statusValue
} from './assert-probes.mjs';

test('an over-limit plan is blocked before the execution is issued', async () => {
  const result = await runProbe('quota.plan-limit-blocked');
  assert.equal(result.status, 'pass');
  assert.deepEqual(refusalCodes(result), ['cost_review_not_ready']);
  assert.equal(statusValue(result, 'cost.review'), 'over_limit');
  assert.equal(checkValue(result, 'plan_limit_finding'), true);
  assert.equal(countValue(result, 'provider.writes'), 0);
});

test('a provider quota failure is recorded as a failure for the owner', async () => {
  const result = await runProbe('quota.provider-failure-honest');
  assert.equal(result.status, 'pass');
  assert.equal(statusValue(result, 'job.phase'), 'failed');
  assert.equal(statusValue(result, 'job.lastCode'), 'provider_quota_exhausted');
  assert.equal(statusValue(result, 'job.nextAction'), 'owner_decision');
});
