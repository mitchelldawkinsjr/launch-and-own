// WS14 — rollback safety.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  checkValue, countValue, refusalCodes, runProbe, statusValue
} from './assert-probes.mjs';

test('rollback deletes only the resources the failed run created', async () => {
  const result = await runProbe('rollback.deletes-only-created');
  assert.equal(result.status, 'pass');
  assert.equal(statusValue(result, 'rollback.phase'), 'uninstalled');
  assert.equal(statusValue(result, 'source.lastCode'), 'rolled_back');
  assert.equal(countValue(result, 'rollback.removes'), 2);
  assert.equal(countValue(result, 'deletions.planned'), 2);
});

test('a customer-modified resource is retained, never deleted', async () => {
  const result = await runProbe('rollback.retains-customer-modified');
  assert.equal(result.status, 'pass');
  assert.equal(statusValue(result, 'database.disposition'), 'retain');
  assert.equal(statusValue(result, 'database.reason'), 'modified_after_run');
  assert.equal(countValue(result, 'deletions'), 1);
});

test('a pre-existing resource reused by the run is retained', async () => {
  const result = await runProbe('rollback.retains-pre-existing');
  assert.equal(result.status, 'pass');
  assert.equal(statusValue(result, 'database.reason'), 'pre_existing');
  assert.equal(countValue(result, 'deletions.planned'), 1);
});

test('a replaced deletion target is refused with nothing deleted', async () => {
  const result = await runProbe('rollback.refuses-replaced-target');
  assert.equal(result.status, 'pass');
  assert.deepEqual(refusalCodes(result), ['delete_target_changed']);
  assert.equal(countValue(result, 'rollback.removes'), 0);
});

test('an uninstall that would destroy customer data needs a fresh export', async () => {
  const result = await runProbe('rollback.uninstall-data-gate');
  assert.equal(result.status, 'pass');
  assert.deepEqual(refusalCodes(result), ['export_or_acknowledgement_required']);
  assert.equal(checkValue(result, 'export_obligation'), true);
  assert.equal(countValue(result, 'provider.writes.added'), 0);
});

test('a run with an ambiguous outcome cannot be rolled back', async () => {
  const result = await runProbe('rollback.ambiguous-run-not-planned');
  assert.equal(result.status, 'pass');
  assert.deepEqual(refusalCodes(result), ['rollback_not_applicable']);
  assert.equal(countValue(result, 'rollback.removes'), 0);
});
