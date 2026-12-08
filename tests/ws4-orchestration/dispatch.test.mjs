// Common dispatch helpers (WS4).
//
// One place builds the WS2 adapter context and the receipt envelope, so
// provisioning, resume, uninstall and reconciliation record identical,
// contract-validated records. The adapter never sees anything but its own
// operation, identity and params.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildApprovalRequest,
  buildPreflightReport
} from '../../src/ws2-provisioning/index.mjs';
import {
  adapterContext,
  AMBIGUOUS_REASON,
  attemptNonce,
  attemptReceiptId,
  receiptEnvelope,
  refusalAction
} from '../../onboarding/ws4-orchestration/index.mjs';
import {
  NOW,
  makeManifest,
  makeSnapshot,
  makeUninstallManifest
} from '../fixtures/ws2-provisioning/scenario.mjs';

const APPROVAL_ID = '4e'.repeat(16);

function throwsCode(fn, code) {
  assert.throws(fn, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

function zipPieces() {
  const manifest = makeManifest('zip_launch');
  const preflight = buildPreflightReport({ manifest, capabilitySnapshot: makeSnapshot(), now: NOW + 1 });
  const approval = buildApprovalRequest({
    manifest, preflight, approvalId: APPROVAL_ID, issuedAt: NOW + 2, expiresAt: NOW + 600
  });
  return { manifest, preflight, approval };
}

test('an adapter context carries one operation, its identity and its own params only', () => {
  const { manifest, approval } = zipPieces();
  const context = adapterContext({ manifest, approval, resourceKey: 'files' });
  assert.equal(context.v, 1);
  assert.equal(context.operationId, 'github.files.commit');
  assert.equal(context.identity.resourceKey, 'files');
  assert.equal(context.identity.providerName, 'esp-willow-studio#main');
  assert.equal(context.params.branch, 'main');
  assert.equal(context.manifestDigest.length, 64);
  assert.equal(context.approvalDigest, approval.approvalDigest);
  assert.deepEqual(Object.keys(context).sort(),
    ['approvalDigest', 'identity', 'manifestDigest', 'operationId', 'params', 'v']);
  // The context never carries the whole manifest or another resource's params.
  assert.equal('repository' in context.params, false);
  assert.equal('fence' in context, false);
});

test('an uninstall adapter context derives its removal target from the base manifest', () => {
  const base = makeManifest('zip_launch');
  const manifest = makeUninstallManifest(base, {
    dispositions: { repository: 'retain', files: 'retain', pages_project: 'delete', analytics_site: 'delete' },
    approvalDigest: '9'.repeat(64)
  });
  const preflight = buildPreflightReport({ manifest, capabilitySnapshot: makeSnapshot(), now: NOW + 1 });
  const approval = buildApprovalRequest({
    manifest, preflight, approvalId: APPROVAL_ID, issuedAt: NOW + 2, expiresAt: NOW + 600, baseManifest: base
  });
  throwsCode(() => adapterContext({ manifest, approval, resourceKey: 'pages_project' }),
    'invalid_adapter_context');
  const context = adapterContext({
    manifest, approval, resourceKey: 'pages_project', baseManifest: base
  });
  assert.equal(context.operationId, 'cloudflare.pages.project.delete');
  assert.equal(context.identity.providerName, 'esp-willow-studio-site');
  assert.deepEqual(context.params, {});
  assert.equal(context.manifestDigest.length, 64);
});

test('a manual resource has no adapter context', () => {
  const { manifest, approval } = zipPieces();
  void manifest; void approval;
  const assistant = makeManifest('assistant');
  const preflight = buildPreflightReport({ manifest: assistant, capabilitySnapshot: makeSnapshot(), now: NOW + 1 });
  const approval2 = buildApprovalRequest({
    manifest: assistant, preflight, approvalId: APPROVAL_ID, issuedAt: NOW + 2, expiresAt: NOW + 600
  });
  throwsCode(() => adapterContext({ manifest: assistant, approval: approval2, resourceKey: 'github_app' }),
    'invalid_adapter_context');
  throwsCode(() => adapterContext({ manifest: assistant, approval: approval2, resourceKey: 'nonsense' }),
    'unknown_resource');
});

test('a receipt envelope records the attempt truthfully', () => {
  const { manifest, approval } = zipPieces();
  const applied = receiptEnvelope({
    manifest, approval, resourceKey: 'repository', operationId: 'github.repository.create',
    identityDigest: '1'.repeat(64), idempotencyKey: '2'.repeat(64),
    receiptId: 'ws4-receipt-0001', attempt: 1,
    result: {
      outcome: 'applied',
      provider: { provider: 'github', resourceId: 'res-1', resourceName: 'esp-willow-studio' },
      output: { digest: '3'.repeat(64), revision: 'rev-1' }, error: null
    },
    startedAt: NOW + 10, finishedAt: NOW + 20
  });
  assert.equal(applied.outcome, 'applied');
  assert.deepEqual(applied.reconcile, { required: false, reason: '' });

  const ambiguous = receiptEnvelope({
    manifest, approval, resourceKey: 'repository', operationId: 'github.repository.create',
    identityDigest: '1'.repeat(64), idempotencyKey: '2'.repeat(64),
    receiptId: 'ws4-receipt-0002', attempt: 2,
    result: { outcome: 'unknown', provider: null, output: null, error: null },
    startedAt: NOW + 30, finishedAt: NOW + 40
  });
  assert.equal(ambiguous.outcome, 'unknown');
  assert.equal(ambiguous.reconcile.required, true);
  assert.equal(ambiguous.reconcile.reason, AMBIGUOUS_REASON);

  throwsCode(() => receiptEnvelope({
    manifest, approval, resourceKey: 'repository', operationId: 'github.repository.create',
    identityDigest: '1'.repeat(64), idempotencyKey: '2'.repeat(64),
    receiptId: 'ws4-receipt-0003', attempt: 1,
    result: { outcome: 'applied', provider: null, output: null, error: null },
    startedAt: NOW + 10, finishedAt: NOW + 20
  }), 'invalid_receipt');
  throwsCode(() => receiptEnvelope({
    manifest, approval, resourceKey: 'repository', operationId: 'github.repository.create',
    identityDigest: '1'.repeat(64), idempotencyKey: '2'.repeat(64),
    receiptId: 'ws4-receipt-0004', attempt: 1,
    result: { outcome: 'applied', provider: { provider: 'github', resourceId: 'r', resourceName: 'n' }, output: { digest: '3'.repeat(64), revision: 'rev-1' }, error: null },
    startedAt: NOW + 30, finishedAt: NOW + 20
  }), 'invalid_receipt');
});

test('attempt ids are deterministic per execution, resource, operation and attempt', () => {
  const base = { executionId: 'e'.repeat(32), resourceKey: 'files', operationId: 'github.files.commit' };
  assert.equal(attemptNonce({ ...base, attempt: 1 }), attemptNonce({ ...base, attempt: 1 }));
  assert.notEqual(attemptNonce({ ...base, attempt: 1 }), attemptNonce({ ...base, attempt: 2 }));
  assert.equal(attemptReceiptId({ ...base, attempt: 1 }), attemptReceiptId({ ...base, attempt: 1 }));
  assert.notEqual(attemptReceiptId({ ...base, attempt: 1 }), attemptReceiptId({ ...base, attempt: 2 }));
  assert.notEqual(attemptReceiptId({ ...base, attempt: 1 }),
    attemptReceiptId({ ...base, attempt: 1, resourceKey: 'repository' }));
  assert.notEqual(attemptReceiptId({ ...base, attempt: 1 }),
    attemptReceiptId({ ...base, attempt: 1, executionId: 'f'.repeat(32) }));
  assert.match(attemptReceiptId({ ...base, attempt: 1 }), /^ws4-[a-f0-9]{16}$/);
  assert.match(attemptNonce({ ...base, attempt: 1 }), /^[a-f0-9]{32}$/);
});

test('attempt ids refuse malformed input with a stable code', () => {
  const base = { executionId: 'e'.repeat(32), resourceKey: 'files', operationId: 'github.files.commit' };
  throwsCode(() => attemptReceiptId(base), 'invalid_attempt');
  throwsCode(() => attemptNonce(base), 'invalid_attempt');
  throwsCode(() => attemptNonce({ ...base, attempt: 0 }), 'invalid_attempt');
  throwsCode(() => attemptNonce({ ...base, attempt: 1.5 }), 'invalid_attempt');
  throwsCode(() => attemptNonce({ ...base, attempt: 1, executionId: 'not-hex' }), 'invalid_attempt');
  throwsCode(() => attemptReceiptId({ ...base, attempt: 1, resourceKey: '' }), 'invalid_attempt');
  throwsCode(() => attemptReceiptId({ ...base, attempt: 1, operationId: 'github.repo.spawn' }),
    'unknown_operation');
});

test('refusals map to honest next actions', () => {
  // Session, tenant, grant and evidence problems need re-authorization.
  assert.equal(refusalAction('session_mismatch'), 'reauthorize');
  assert.equal(refusalAction('authorization_epoch_changed'), 'reauthorize');
  assert.equal(refusalAction('grant_scope_missing'), 'reauthorize');
  assert.equal(refusalAction('evidence_stale'), 'reauthorize');
  // World-divergence and replay problems stop for an owner decision.
  assert.equal(refusalAction('resource_identity_mismatch'), 'fail');
  assert.equal(refusalAction('approval_consumed'), 'fail');
  assert.equal(refusalAction('write_permit_consumed'), 'fail');
  assert.equal(refusalAction('nonsense_code'), 'fail');
});
