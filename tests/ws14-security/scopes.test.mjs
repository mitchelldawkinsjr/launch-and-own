// WS14 — revoked scopes, expired grants, disconnected providers and re-keyed
// sessions stop the run before the provider call.

import assert from 'node:assert/strict';
import test from 'node:test';

import { countValue, refusalCodes, runProbe, statusValue } from './assert-probes.mjs';

test('a revoked scope refuses dispatch and asks for reauthorization', async () => {
  const result = await runProbe('scope.grant-scope-missing');
  assert.equal(result.status, 'pass');
  assert.deepEqual(refusalCodes(result), ['grant_scope_missing']);
  assert.equal(statusValue(result, 'job.nextAction'), 'reauthorize');
  assert.equal(countValue(result, 'provider.writes'), 0);
});

test('an expired grant refuses dispatch', async () => {
  const result = await runProbe('scope.grant-expired');
  assert.equal(result.status, 'pass');
  assert.deepEqual(refusalCodes(result), ['grant_expired']);
  assert.equal(countValue(result, 'provider.writes'), 0);
});

test('a disconnected provider grant refuses dispatch', async () => {
  const result = await runProbe('scope.provider-disconnected');
  assert.equal(result.status, 'pass');
  assert.deepEqual(refusalCodes(result), ['grant_not_connected']);
  assert.equal(countValue(result, 'provider.writes'), 0);
});

test('a re-keyed session cannot continue the approved execution', async () => {
  const result = await runProbe('scope.session-rekeyed');
  assert.equal(result.status, 'pass');
  assert.deepEqual(refusalCodes(result), ['authorization_binding_mismatch']);
  assert.equal(countValue(result, 'provider.writes'), 0);
});
