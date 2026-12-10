// WS14 — wrong tenant or account.
//
// A job, envelope, session or live read-back from another owner/account/site
// must be refused before the provider boundary.

import assert from 'node:assert/strict';
import test from 'node:test';

import { countValue, refusalCodes, runProbe, statusValue } from './assert-probes.mjs';

test('a foreign fence cannot review another tenant\'s job', async () => {
  const result = await runProbe('tenant.foreign-fence-review');
  assert.equal(result.status, 'pass');
  assert.deepEqual(refusalCodes(result), ['checkpoint_binding_mismatch']);
  assert.equal(countValue(result, 'provider.writes'), 0);
});

test('live evidence from another Cloudflare account is refused', async () => {
  const result = await runProbe('tenant.other-account-evidence');
  assert.equal(result.status, 'pass');
  assert.deepEqual(refusalCodes(result), ['tenant_account_mismatch']);
  assert.equal(statusValue(result, 'job.phase'), 'needs_reauthorization');
  assert.equal(countValue(result, 'provider.writes'), 0);
});

test('live evidence from another GitHub owner is refused', async () => {
  const result = await runProbe('tenant.other-owner-evidence');
  assert.equal(result.status, 'pass');
  assert.deepEqual(refusalCodes(result), ['tenant_owner_mismatch']);
  assert.equal(countValue(result, 'provider.writes'), 0);
});

test('an approval envelope for another tenant cannot authorize this job', async () => {
  const result = await runProbe('tenant.foreign-approval-envelope');
  assert.equal(result.status, 'pass');
  assert.deepEqual(refusalCodes(result), ['checkpoint_binding_mismatch']);
  assert.equal(countValue(result, 'provider.writes'), 0);
});
