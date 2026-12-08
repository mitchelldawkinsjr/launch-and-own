// Reconciliation of ambiguous provider responses (WS4).
//
// An ambiguous (`unknown`) receipt is resolved only by reading the resource
// back through the adapter's `observe`. These tests prove every direction is
// derived from the WS2 operation registry (create/mutate vs delete), that the
// resolution lands in place (same receipt id, same attempt), and that an
// observation which itself fails resolves nothing.
//
// No network, no credential, no secret material.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildApprovalRequest,
  buildPreflightReport,
  invokeAdapter
} from '../../src/ws2-provisioning/index.mjs';
import {
  adapterContext,
  receiptEnvelope,
  reconcileUnknownAttempt
} from '../../onboarding/ws4-orchestration/index.mjs';
import { createMockAdapter, mockAttemptEvidence } from './scenario.mjs';
import {
  NOW,
  makeManifest,
  makeSnapshot,
  makeUninstallManifest
} from '../fixtures/ws2-provisioning/scenario.mjs';

const PROVISION_APPROVAL_ID = '6b'.repeat(16);
const UNINSTALL_APPROVAL_ID = '7c'.repeat(16);

function throwsCode(fn, code) {
  assert.throws(fn, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

function provisionPieces() {
  const manifest = makeManifest('zip_launch');
  const preflight = buildPreflightReport({
    manifest, capabilitySnapshot: makeSnapshot(), now: NOW + 1
  });
  const approval = buildApprovalRequest({
    manifest, preflight, approvalId: PROVISION_APPROVAL_ID,
    issuedAt: NOW + 2, expiresAt: NOW + 600
  });
  return { manifest, preflight, approval };
}

function uninstallPieces() {
  const base = makeManifest('zip_launch');
  const baseApproval = buildApprovalRequest({
    manifest: base,
    preflight: buildPreflightReport({ manifest: base, capabilitySnapshot: makeSnapshot(), now: NOW + 1 }),
    approvalId: '5a'.repeat(16), issuedAt: NOW + 2, expiresAt: NOW + 600
  });
  const manifest = makeUninstallManifest(base, {
    dispositions: {
      repository: 'retain', files: 'retain',
      pages_project: 'delete', analytics_site: 'delete'
    },
    approvalDigest: baseApproval.approvalDigest
  });
  const preflight = buildPreflightReport({
    manifest, capabilitySnapshot: makeSnapshot(), now: NOW + 3
  });
  const approval = buildApprovalRequest({
    manifest, preflight, approvalId: UNINSTALL_APPROVAL_ID,
    issuedAt: NOW + 4, expiresAt: NOW + 600, baseManifest: base
  });
  return { base, baseApproval, manifest, preflight, approval };
}

// Run one ambiguous apply exactly as the engine records it, and return the
// receipt plus the mock provider.
async function ambiguousProvision({ operationOutcomes } = {}) {
  const pieces = provisionPieces();
  const cloudflare = createMockAdapter('cloudflare', { outcomes: operationOutcomes });
  const context = adapterContext({
    manifest: pieces.manifest, approval: pieces.approval, resourceKey: 'pages_project'
  });
  const result = await invokeAdapter(cloudflare.adapter, {
    method: 'apply', context, manifest: pieces.manifest, approval: pieces.approval
  });
  const receipt = receiptEnvelope({
    manifest: pieces.manifest,
    approval: pieces.approval,
    resourceKey: 'pages_project',
    operationId: context.operationId,
    identityDigest: context.identity.identityDigest,
    idempotencyKey: context.identity.idempotencyKey,
    receiptId: 'ws4-reconcile-0001',
    attempt: 1,
    result,
    startedAt: NOW + 10,
    finishedAt: NOW + 20
  });
  return { ...pieces, cloudflare, context, receipt };
}

test('a create that landed before an ambiguous response reconciles as applied in place', async () => {
  const { manifest, approval, cloudflare, receipt } = await ambiguousProvision({
    operationOutcomes: { 'cloudflare.pages.project.create': ['unknown_applied'] }
  });
  assert.equal(receipt.outcome, 'unknown');
  assert.equal(receipt.provider, null);

  const outcome = await reconcileUnknownAttempt({
    manifest, approval, receipt, adapter: cloudflare.adapter, observedAt: NOW + 60,
    repositoryId: 'repo-for-unit-test', readAttemptEvidence: mockAttemptEvidence({ cloudflare })
  });
  assert.equal(outcome.v, 1);
  assert.equal(outcome.status, 'resolved');
  assert.equal(outcome.outcome, 'applied');
  const resolved = outcome.receipt;
  // In place: the same receipt id, the same attempt, the same identity.
  assert.equal(resolved.receiptId, receipt.receiptId);
  assert.equal(resolved.attempt, receipt.attempt);
  assert.equal(resolved.identityDigest, receipt.identityDigest);
  assert.equal(resolved.operationId, receipt.operationId);
  assert.equal(resolved.outcome, 'applied');
  assert.equal(resolved.provider.provider, 'cloudflare');
  assert.equal(resolved.provider.resourceName, 'esp-willow-studio-site');
  assert.equal(typeof resolved.output.digest, 'string');
  assert.equal(resolved.error, null);
  assert.deepEqual(resolved.reconcile, { required: false, reason: 'observation confirmed the write landed with the expected resource state' });
  assert.equal(resolved.finishedAt, NOW + 60);
  assert.equal(resolved.startedAt, receipt.startedAt);
});

test('a create that never reached the provider reconciles as a retryable absent write', async () => {
  const { manifest, approval, cloudflare, receipt } = await ambiguousProvision({
    operationOutcomes: { 'cloudflare.pages.project.create': ['unknown'] }
  });
  const outcome = await reconcileUnknownAttempt({
    manifest, approval, receipt, adapter: cloudflare.adapter, observedAt: NOW + 60,
    repositoryId: 'repo-for-unit-test', readAttemptEvidence: mockAttemptEvidence({ cloudflare })
  });
  assert.equal(outcome.status, 'resolved');
  assert.equal(outcome.outcome, 'failed');
  const resolved = outcome.receipt;
  assert.equal(resolved.receiptId, receipt.receiptId);
  assert.equal(resolved.attempt, 1);
  assert.equal(resolved.provider, null);
  assert.equal(resolved.output, null);
  assert.deepEqual(resolved.error, { code: 'provider_write_absent', retryable: true });
  assert.equal(resolved.reconcile.required, false);
});

test('a failed observation resolves nothing and manufactures no outcome', async () => {
  const { manifest, approval, cloudflare, receipt } = await ambiguousProvision({
    operationOutcomes: { 'cloudflare.pages.project.create': ['unknown', 'error'] }
  });
  const outcome = await reconcileUnknownAttempt({
    manifest, approval, receipt, adapter: cloudflare.adapter, observedAt: NOW + 60,
    repositoryId: 'repo-for-unit-test', readAttemptEvidence: mockAttemptEvidence({ cloudflare })
  });
  assert.equal(outcome.status, 'inconclusive');
  assert.equal(outcome.outcome, null);
  assert.equal(outcome.receipt, null);
  assert.equal(outcome.code, 'observe_transport_failed');
  // The ambiguous receipt itself is untouched: no resolution was recorded.
  assert.equal(receipt.outcome, 'unknown');
  assert.equal(receipt.reconcile.required, true);
});

test('an ambiguous delete whose removal landed resolves to a terminal deleted receipt', async () => {
  const { base, baseApproval, manifest, approval } = uninstallPieces();
  const cloudflare = createMockAdapter('cloudflare', {
    outcomes: { 'cloudflare.pages.project.delete': ['unknown_applied'] }
  });
  // The base run created the pages project, so the provider holds it.
  const baseContext = adapterContext({
    manifest: base, approval: baseApproval, resourceKey: 'pages_project'
  });
  await invokeAdapter(cloudflare.adapter, {
    method: 'apply', context: baseContext, manifest: base, approval: baseApproval
  });

  const context = adapterContext({
    manifest, approval, resourceKey: 'pages_project', baseManifest: base
  });
  const result = await invokeAdapter(cloudflare.adapter, {
    method: 'remove', context, manifest, baseManifest: base, approval
  });
  assert.equal(result.outcome, 'unknown');
  assert.equal(result.provider.provider, 'cloudflare');

  const receipt = receiptEnvelope({
    manifest,
    approval,
    resourceKey: 'pages_project',
    operationId: context.operationId,
    identityDigest: context.identity.identityDigest,
    idempotencyKey: context.identity.idempotencyKey,
    receiptId: 'ws4-reconcile-delete1',
    attempt: 1,
    result,
    startedAt: NOW + 30,
    finishedAt: NOW + 40
  });
  const outcome = await reconcileUnknownAttempt({
    manifest, approval, baseManifest: base, receipt, adapter: cloudflare.adapter, observedAt: NOW + 60,
    readAttemptEvidence: mockAttemptEvidence({ cloudflare })
  });
  assert.equal(outcome.status, 'resolved');
  assert.equal(outcome.outcome, 'deleted');
  const resolved = outcome.receipt;
  assert.equal(resolved.receiptId, receipt.receiptId);
  // WS2 requires a deleted receipt to name the provider resource; the identity
  // comes from the ambiguous attempt itself, never re-derived from input.
  assert.deepEqual(resolved.provider, receipt.provider);
  assert.deepEqual(resolved.output, { digest: null, revision: null });
  assert.equal(resolved.error, null);
  assert.equal(resolved.reconcile.required, false);
});

test('an ambiguous delete that did not land resolves as a retryable present resource', async () => {
  const { base, baseApproval, manifest, approval } = uninstallPieces();
  const cloudflare = createMockAdapter('cloudflare', {
    outcomes: { 'cloudflare.pages.project.delete': ['unknown'] }
  });
  const baseContext = adapterContext({
    manifest: base, approval: baseApproval, resourceKey: 'pages_project'
  });
  await invokeAdapter(cloudflare.adapter, {
    method: 'apply', context: baseContext, manifest: base, approval: baseApproval
  });

  const context = adapterContext({
    manifest, approval, resourceKey: 'pages_project', baseManifest: base
  });
  const result = await invokeAdapter(cloudflare.adapter, {
    method: 'remove', context, manifest, baseManifest: base, approval
  });
  const receipt = receiptEnvelope({
    manifest,
    approval,
    resourceKey: 'pages_project',
    operationId: context.operationId,
    identityDigest: context.identity.identityDigest,
    idempotencyKey: context.identity.idempotencyKey,
    receiptId: 'ws4-reconcile-delete2',
    attempt: 1,
    result,
    startedAt: NOW + 30,
    finishedAt: NOW + 40
  });
  const outcome = await reconcileUnknownAttempt({
    manifest, approval, baseManifest: base, receipt, adapter: cloudflare.adapter, observedAt: NOW + 60,
    readAttemptEvidence: mockAttemptEvidence({ cloudflare })
  });
  assert.equal(outcome.status, 'resolved');
  assert.equal(outcome.outcome, 'failed');
  const resolved = outcome.receipt;
  assert.deepEqual(resolved.error, { code: 'provider_delete_absent', retryable: true });
  assert.equal(resolved.provider, null);
  assert.equal(resolved.reconcile.required, false);
});

test('an ambiguous delete that never learned its target cannot claim the deletion', async () => {
  const { base, manifest, approval } = uninstallPieces();
  // The provider never held the resource: the ambiguous remove could not have
  // recorded a provider identity to receipt the deletion with.
  const cloudflare = createMockAdapter('cloudflare', {
    outcomes: { 'cloudflare.pages.project.delete': ['unknown'] }
  });
  const context = adapterContext({
    manifest, approval, resourceKey: 'pages_project', baseManifest: base
  });
  const result = await invokeAdapter(cloudflare.adapter, {
    method: 'remove', context, manifest, baseManifest: base, approval
  });
  assert.equal(result.provider, null);
  const receipt = receiptEnvelope({
    manifest,
    approval,
    resourceKey: 'pages_project',
    operationId: context.operationId,
    identityDigest: context.identity.identityDigest,
    idempotencyKey: context.identity.idempotencyKey,
    receiptId: 'ws4-reconcile-delete3',
    attempt: 1,
    result,
    startedAt: NOW + 30,
    finishedAt: NOW + 40
  });
  const outcome = await reconcileUnknownAttempt({
    manifest, approval, baseManifest: base, receipt, adapter: cloudflare.adapter, observedAt: NOW + 60,
    readAttemptEvidence: mockAttemptEvidence({ cloudflare })
  });
  assert.equal(outcome.status, 'resolved');
  assert.equal(outcome.outcome, 'failed');
  const resolved = outcome.receipt;
  assert.deepEqual(resolved.error, { code: 'provider_delete_unconfirmed', retryable: false });
  assert.equal(resolved.reconcile.required, false);
  assert.equal(resolved.provider, null);
});

test('reconciliation refuses receipts that are not the ambiguity they claim', async () => {
  const { manifest, approval, cloudflare, receipt } = await ambiguousProvision({
    operationOutcomes: { 'cloudflare.pages.project.create': ['unknown'] }
  });
  // A known outcome is not reconcilable.
  await assert.rejects(() => reconcileUnknownAttempt({
    manifest, approval, adapter: cloudflare.adapter, observedAt: NOW + 60,
    receipt: { ...receipt, outcome: 'applied' }
  }), error => {
    assert.equal(error.code, 'reconcile_not_needed');
    return true;
  });
  // A receipt that stopped demanding reconciliation is not ambiguous.
  await assert.rejects(() => reconcileUnknownAttempt({
    manifest, approval, adapter: cloudflare.adapter, observedAt: NOW + 60,
    receipt: { ...receipt, reconcile: { required: false, reason: '' } }
  }), error => {
    assert.equal(error.code, 'reconcile_not_needed');
    return true;
  });
  // An observation may not happen before the attempt it claims to resolve.
  await assert.rejects(() => reconcileUnknownAttempt({
    manifest, approval, receipt, adapter: cloudflare.adapter, observedAt: NOW + 5
  }), error => {
    assert.equal(error.code, 'invalid_receipt_time');
    return true;
  });
});

test('reconciliation refuses a receipt that names another operation or identity', async () => {
  const { manifest, approval, cloudflare, receipt } = await ambiguousProvision({
    operationOutcomes: { 'cloudflare.pages.project.create': ['unknown'] }
  });
  // The receipt names the create operation while its resource's removal is
  // what the uninstall context derives.
  const { base, manifest: uninstall, approval: uninstallApproval } = uninstallPieces();
  await assert.rejects(() => reconcileUnknownAttempt({
    manifest: uninstall, approval: uninstallApproval, baseManifest: base,
    adapter: cloudflare.adapter, observedAt: NOW + 60,
    receipt: { ...receipt, fence: uninstall.fence, service: uninstall.service }
  }), error => {
    assert.equal(error.code, 'receipt_operation_mismatch');
    return true;
  });
  // A receipt whose deterministic identity differs from its manifest's.
  await assert.rejects(() => reconcileUnknownAttempt({
    manifest, approval, receipt: {
      ...receipt, identityDigest: '0'.repeat(64), idempotencyKey: '1'.repeat(64)
    }, adapter: cloudflare.adapter, observedAt: NOW + 60
  }), error => {
    assert.equal(error.code, 'receipt_identity_mismatch');
    return true;
  });
});

// A tampered observation: the same WS2 adapter shape, an observe that does not
// tell the truth a reconciliation can act on.
function tamperObserve(adapter, operationId, override) {
  const implementation = adapter.adapter.implementations[operationId];
  return Object.freeze({
    ...adapter.adapter,
    implementations: Object.freeze({
      ...adapter.adapter.implementations,
      [operationId]: Object.freeze({ ...implementation, observe: async () => override })
    })
  });
}

test('a create whose read-back cannot prove the expected state stays unresolved', async () => {
  const pieces = provisionPieces();
  const cloudflare = createMockAdapter('cloudflare', {
    outcomes: { 'cloudflare.pages.project.create': ['unknown_applied'] }
  });
  const context = adapterContext({
    manifest: pieces.manifest, approval: pieces.approval, resourceKey: 'pages_project'
  });
  const result = await invokeAdapter(cloudflare.adapter, {
    method: 'apply', context, manifest: pieces.manifest, approval: pieces.approval
  });
  const receipt = receiptEnvelope({
    manifest: pieces.manifest, approval: pieces.approval,
    resourceKey: 'pages_project', operationId: context.operationId,
    identityDigest: context.identity.identityDigest,
    idempotencyKey: context.identity.idempotencyKey,
    receiptId: 'ws4-reconcile-noout', attempt: 1,
    result, startedAt: NOW + 10, finishedAt: NOW + 20
  });

  // Found, but with no readable output: no digest may be manufactured from
  // the provider identity, so nothing is resolved.
  const noOutput = await reconcileUnknownAttempt({
    manifest: pieces.manifest, approval: pieces.approval, receipt,
    adapter: tamperObserve(cloudflare, context.operationId, {
      found: true,
      provider: { provider: 'cloudflare', resourceId: 'res-x', resourceName: context.identity.providerName },
      output: null, error: null
    }), observedAt: NOW + 60
  });
  assert.equal(noOutput.status, 'unresolved');
  assert.equal(noOutput.receipt, null);

  // Found under another name: the WS2 adapter validator refuses the
  // observation before reconciliation can even consider it — a mis-named
  // read-back is never usable evidence.
  await assert.rejects(reconcileUnknownAttempt({
    manifest: pieces.manifest, approval: pieces.approval, receipt,
    adapter: tamperObserve(cloudflare, context.operationId, {
      found: true,
      provider: { provider: 'cloudflare', resourceId: 'res-x', resourceName: 'another-tenant-site' },
      output: { digest: 'a'.repeat(64), revision: null }, error: null
    }), observedAt: NOW + 60
  }), error => {
    assert.equal(error.code, 'invalid_adapter_result');
    return true;
  });
});

test('a mutation whose read-back shows the pre-attempt state resolves as a retryable unchanged write', async () => {
  const pieces = provisionPieces();
  const github = createMockAdapter('github', {
    outcomes: { 'github.files.commit': ['applied', 'unknown'] }
  });
  const context = adapterContext({
    manifest: pieces.manifest, approval: pieces.approval, resourceKey: 'files'
  });
  // The last verified state: one applied commit before the ambiguous attempt.
  const first = await invokeAdapter(github.adapter, {
    method: 'apply', context, manifest: pieces.manifest, approval: pieces.approval
  });
  const priorReceipt = receiptEnvelope({
    manifest: pieces.manifest, approval: pieces.approval,
    resourceKey: 'files', operationId: context.operationId,
    identityDigest: context.identity.identityDigest,
    idempotencyKey: context.identity.idempotencyKey,
    receiptId: 'ws4-reconcile-prior1', attempt: 1,
    result: first, startedAt: NOW + 5, finishedAt: NOW + 8
  });
  // The ambiguous attempt: the transport died before the provider responded,
  // and the read-back still shows the pre-attempt commit.
  const second = await invokeAdapter(github.adapter, {
    method: 'apply', context, manifest: pieces.manifest, approval: pieces.approval
  });
  assert.equal(second.outcome, 'unknown');
  const receipt = receiptEnvelope({
    manifest: pieces.manifest, approval: pieces.approval,
    resourceKey: 'files', operationId: context.operationId,
    identityDigest: context.identity.identityDigest,
    idempotencyKey: context.identity.idempotencyKey,
    receiptId: 'ws4-reconcile-mut1', attempt: 2,
    result: second, startedAt: NOW + 10, finishedAt: NOW + 20
  });

  const outcome = await reconcileUnknownAttempt({
    manifest: pieces.manifest, approval: pieces.approval, receipt,
    adapter: github.adapter, observedAt: NOW + 60, priorReceipt,
    readAttemptEvidence: mockAttemptEvidence({ github })
  });
  assert.equal(outcome.status, 'resolved');
  assert.equal(outcome.outcome, 'failed');
  assert.deepEqual(outcome.receipt.error, { code: 'provider_write_unchanged', retryable: true });
  assert.equal(outcome.receipt.outcome, 'failed');
});

test('a mutation whose read-back moved past the prior state stays unresolved', async () => {
  const pieces = provisionPieces();
  const github = createMockAdapter('github', {
    outcomes: { 'github.files.commit': ['applied', 'unknown'] }
  });
  const context = adapterContext({
    manifest: pieces.manifest, approval: pieces.approval, resourceKey: 'files'
  });
  const first = await invokeAdapter(github.adapter, {
    method: 'apply', context, manifest: pieces.manifest, approval: pieces.approval
  });
  const priorReceipt = receiptEnvelope({
    manifest: pieces.manifest, approval: pieces.approval,
    resourceKey: 'files', operationId: context.operationId,
    identityDigest: context.identity.identityDigest,
    idempotencyKey: context.identity.idempotencyKey,
    receiptId: 'ws4-reconcile-prior2', attempt: 1,
    result: first, startedAt: NOW + 5, finishedAt: NOW + 8
  });
  const second = await invokeAdapter(github.adapter, {
    method: 'apply', context, manifest: pieces.manifest, approval: pieces.approval
  });
  const receipt = receiptEnvelope({
    manifest: pieces.manifest, approval: pieces.approval,
    resourceKey: 'files', operationId: context.operationId,
    identityDigest: context.identity.identityDigest,
    idempotencyKey: context.identity.idempotencyKey,
    receiptId: 'ws4-reconcile-mut2', attempt: 2,
    result: second, startedAt: NOW + 10, finishedAt: NOW + 20
  });

  // Someone changed the resource — a mutation target exists before the
  // attempt, so read-back cannot attribute the change to this attempt.
  const outcome = await reconcileUnknownAttempt({
    manifest: pieces.manifest, approval: pieces.approval, receipt,
    adapter: tamperObserve(github, context.operationId, {
      found: true,
      provider: { provider: 'github', resourceId: 'res-y', resourceName: context.identity.providerName },
      output: { digest: 'b'.repeat(64), revision: 'rev-someone-else' }, error: null
    }), observedAt: NOW + 60, priorReceipt
  });
  assert.equal(outcome.status, 'unresolved');
  assert.equal(outcome.code, 'reconcile_unresolved');
  assert.equal(outcome.receipt, null);
});

test('a mutation with no verified prior state stays unresolved even when found', async () => {
  const pieces = provisionPieces();
  const github = createMockAdapter('github', {
    outcomes: { 'github.files.commit': ['unknown_applied'] }
  });
  const context = adapterContext({
    manifest: pieces.manifest, approval: pieces.approval, resourceKey: 'files'
  });
  const result = await invokeAdapter(github.adapter, {
    method: 'apply', context, manifest: pieces.manifest, approval: pieces.approval
  });
  const receipt = receiptEnvelope({
    manifest: pieces.manifest, approval: pieces.approval,
    resourceKey: 'files', operationId: context.operationId,
    identityDigest: context.identity.identityDigest,
    idempotencyKey: context.identity.idempotencyKey,
    receiptId: 'ws4-reconcile-mut3', attempt: 1,
    result, startedAt: NOW + 10, finishedAt: NOW + 20
  });
  const outcome = await reconcileUnknownAttempt({
    manifest: pieces.manifest, approval: pieces.approval, receipt,
    adapter: github.adapter, observedAt: NOW + 60
  });
  assert.equal(outcome.status, 'unresolved');
  assert.equal(outcome.receipt, null);
});


test('a same-name resource cannot settle a create without proof from its attempt', async () => {
  const { manifest, approval, cloudflare, receipt } = await ambiguousProvision({
    operationOutcomes: { 'cloudflare.pages.project.create': ['unknown_applied'] }
  });
  const read = mockAttemptEvidence({ cloudflare });
  const result = await reconcileUnknownAttempt({
    manifest, approval, receipt, adapter: cloudflare.adapter, observedAt: NOW + 60,
    repositoryId: 'repo-for-unit-test',
    readAttemptEvidence: args => ({ ...read(args), attemptId: 'previous-attempt' })
  });
  assert.equal(result.status, 'unresolved');
  assert.equal(result.receipt, null);
});

test('absence cannot authorize a retry while provider settlement is unconfirmed', async () => {
  const { manifest, approval, cloudflare, receipt } = await ambiguousProvision({
    operationOutcomes: { 'cloudflare.pages.project.create': ['unknown'] }
  });
  const result = await reconcileUnknownAttempt({
    manifest, approval, receipt, adapter: cloudflare.adapter, observedAt: NOW + 60
  });
  assert.equal(result.status, 'inconclusive');
  assert.equal(result.code, 'attempt_settlement_unconfirmed');
});
