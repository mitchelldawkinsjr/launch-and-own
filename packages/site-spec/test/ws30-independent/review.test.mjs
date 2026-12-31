import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditApprovalBoundary, auditStandaloneArtifacts, auditUnavailableContact } from '../../src/ws30-independent/review.js';
import { runProbe, countValue, refusalCodes, statusValue } from '../../../../tests/ws14-security/assert-probes.mjs';

test('WS30 requires authenticated exports and zero refusal side effects across WS29 probes', auditApprovalBoundary);
test('WS30 checks archive privacy, preview provenance and isolated rebuild', auditStandaloneArtifacts);
test('WS30 unavailable contact integrations cannot send or verify', auditUnavailableContact);

test('WS30 rejects substituted provider identity before writes', async () => {
  for (const [id, code] of [
    ['tenant.foreign-approval-envelope', 'checkpoint_binding_mismatch'],
    ['tenant.other-account-evidence', 'tenant_account_mismatch'],
    ['tenant.other-owner-evidence', 'tenant_owner_mismatch']
  ]) {
    const result = await runProbe(id);
    assert.equal(result.status, 'pass', id);
    assert.deepEqual(refusalCodes(result), [code]);
    assert.equal(countValue(result, 'provider.writes'), 0);
  }
});

test('WS30 duplicate confirmation cannot execute or write twice', async () => {
  const authorization = await runProbe('clicks.duplicate-authorize');
  assert.equal(authorization.status, 'pass');
  assert.equal(statusValue(authorization, 'second_authorize.code'), 'authorize_duplicate');
  assert.equal(countValue(authorization, 'executions'), 1);
  const apply = await runProbe('clicks.duplicate-apply');
  assert.equal(apply.status, 'pass');
  assert.equal(statusValue(apply, 'second_apply.code'), 'apply_duplicate');
  assert.equal(countValue(apply, 'provider.writes'), 1);
});
