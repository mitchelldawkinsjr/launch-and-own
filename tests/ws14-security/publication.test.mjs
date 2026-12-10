// WS14 — publication SHA and operational truth.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  checkValue, countValue, refusalCodes, runProbe, statusValue
} from './assert-probes.mjs';

test('a matching GitHub commit and Pages deployment verifies live', async () => {
  const result = await runProbe('publication.verified-match');
  assert.equal(result.status, 'pass');
  assert.equal(checkValue(result, 'verified_live'), true);
  assert.equal(statusValue(result, 'job.phase'), 'live');
  assert.ok(countValue(result, 'observations.with_revision') >= 2);
});

test('a changed GitHub commit revision fails verification', async () => {
  const result = await runProbe('publication.github-revision-changed');
  assert.equal(result.status, 'pass');
  assert.deepEqual(refusalCodes(result), ['verification_mismatch']);
  assert.equal(statusValue(result, 'job.phase'), 'failed');
});

test('a stale Pages deployed revision fails verification', async () => {
  const result = await runProbe('publication.pages-revision-stale');
  assert.equal(result.status, 'pass');
  assert.deepEqual(refusalCodes(result), ['verification_mismatch']);
  assert.equal(statusValue(result, 'job.phase'), 'failed');
});

test('existing-toolkit evidence requires the reviewed published head', async () => {
  const result = await runProbe('publication.existing-toolkit-evidence');
  assert.equal(result.status, 'pass');
  assert.equal(checkValue(result, 'matching_evidence'), true);
  assert.equal(checkValue(result, 'stale_head_refused'), true);
  assert.equal(checkValue(result, 'stale_deploy_refused'), true);
  assert.equal(checkValue(result, 'foreign_tenant_refused'), true);
});

test('operational status keeps pending verification separate from live', async () => {
  const result = await runProbe('publication.operational-status-truth');
  assert.equal(result.status, 'pass');
  assert.equal(checkValue(result, 'before_verify.not_live'), true);
  assert.equal(checkValue(result, 'after_verify.live'), true);
});
