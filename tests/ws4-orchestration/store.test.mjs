// Job persistence (WS4): the store contract and its reference implementation.
//
// The engine owns no database; it calls this narrow store for everything it
// persists. These tests prove the store inherits the owning contracts' rules
// instead of re-implementing them: a checkpoint cannot reach storage unredacted,
// a receipt cannot be stored twice or resolved dishonestly, an approval cannot
// start two executions, a permit cannot be issued twice while open, and a
// consumed permit id cannot be reused.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildApprovalRequest,
  buildPreflightReport
} from '../../src/ws2-provisioning/index.mjs';
import { buildApprovedExecution, buildWritePermit } from '../../src/ws3-security/index.mjs';
import {
  adapterContext,
  advanceCheckpoint,
  assertCheckpointRedacted,
  attemptNonce,
  createMemoryJobStore,
  newCheckpoint,
  receiptEnvelope
} from '../../onboarding/ws4-orchestration/index.mjs';
import {
  FENCE,
  NOW,
  makeManifest,
  makeSnapshot
} from '../fixtures/ws2-provisioning/scenario.mjs';
import {
  AUTHORIZATION_EPOCH,
  SESSION_HASH,
  liveEvidenceFor
} from '../fixtures/ws3-security/scenario.mjs';

const APPROVAL_ID = '3b'.repeat(16);
const JOB_ID = 'ws4-store-job';

function throwsCode(fn, code) {
  assert.throws(fn, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

function pieces() {
  const manifest = makeManifest('zip_launch');
  const preflight = buildPreflightReport({
    manifest, capabilitySnapshot: makeSnapshot(), now: NOW + 1
  });
  const approval = buildApprovalRequest({
    manifest, preflight, approvalId: APPROVAL_ID, issuedAt: NOW + 2, expiresAt: NOW + 600
  });
  const execution = buildApprovedExecution({
    approval, manifest, preflight, now: NOW + 3
  });
  const context = adapterContext({ manifest, approval, resourceKey: 'repository' });
  return { manifest, preflight, approval, execution, context };
}

function permitFor({ manifest, preflight, approval, execution }, attempt = 1) {
  return buildWritePermit({
    manifest,
    approval,
    preflight,
    execution,
    live: liveEvidenceFor(manifest),
    expected: { authorizationEpoch: AUTHORIZATION_EPOCH, sessionHash: SESSION_HASH },
    resourceKey: 'repository',
    operationId: 'github.repository.create',
    nonce: attemptNonce({
      executionId: execution.executionId,
      resourceKey: 'repository',
      operationId: 'github.repository.create',
      attempt
    }),
    now: NOW + 4
  });
}

function appliedReceipt({ manifest, approval, context }, { receiptId = 'ws4-store-0001', attempt = 1 } = {}) {
  return receiptEnvelope({
    manifest,
    approval,
    resourceKey: 'repository',
    operationId: context.operationId,
    identityDigest: context.identity.identityDigest,
    idempotencyKey: context.identity.idempotencyKey,
    receiptId,
    attempt,
    result: {
      outcome: 'applied',
      provider: {
        provider: 'github',
        resourceId: 'res-repository',
        resourceName: context.identity.providerName
      },
      output: { digest: '9'.repeat(64), revision: 'rev-1' },
      error: null
    },
    startedAt: NOW + 10,
    finishedAt: NOW + 20
  });
}

function unknownReceipt({ manifest, approval, context }, {
  receiptId = 'ws4-store-0002', attempt = 1, provider = null
} = {}) {
  return receiptEnvelope({
    manifest,
    approval,
    resourceKey: 'repository',
    operationId: context.operationId,
    identityDigest: context.identity.identityDigest,
    idempotencyKey: context.identity.idempotencyKey,
    receiptId,
    attempt,
    result: { outcome: 'unknown', provider, output: null, error: null },
    startedAt: NOW + 30,
    finishedAt: NOW + 40
  });
}

function checkpoint() {
  const manifest = makeManifest('zip_launch');
  return newCheckpoint({
    jobId: JOB_ID,
    service: 'zip_launch',
    decision: 'provision',
    fence: FENCE,
    manifest,
    capabilityDigest: 'a'.repeat(64),
    issuedAt: NOW
  });
}

test('a redacted checkpoint saves and reads back unchanged', () => {
  const store = createMemoryJobStore();
  const saved = store.saveJob(checkpoint());
  assert.equal(saved.jobId, JOB_ID);
  assert.equal(store.readJob(JOB_ID).jobId, JOB_ID);
  assert.equal(store.readJob('ws4-no-such-job'), null);
  assert.equal(store.readJob(JOB_ID).v, 1);
});

test('an unredacted checkpoint never reaches storage', () => {
  const store = createMemoryJobStore();
  throwsCode(() => store.saveJob({ ...checkpoint(), lastCode: 'https://api.github.com/repositories' }),
    'manifest_provider_call_forbidden');
  // The refused write left nothing behind.
  assert.equal(store.readJob(JOB_ID), null);
});

test('an invalid checkpoint never reaches storage', () => {
  const store = createMemoryJobStore();
  throwsCode(() => store.saveJob({ ...checkpoint(), surprise: 1 }), 'invalid_checkpoint');
  assert.equal(store.readJob(JOB_ID), null);
});

test('a receipt validates against its manifest before it is stored', () => {
  const store = createMemoryJobStore();
  const parts = pieces();
  const receipt = appliedReceipt(parts);
  const stored = store.appendReceipt(receipt, { manifest: parts.manifest });
  assert.equal(stored.receiptId, 'ws4-store-0001');
  assert.equal(store.receiptsForApproval(parts.approval.approvalDigest).length, 1);
  // A receipt the WS2 contract refuses never lands.
  throwsCode(() => store.appendReceipt(appliedReceipt(parts, { receiptId: 'ws4-store-000x', attempt: 0 })),
    'invalid_receipt');
  throwsCode(() => store.appendReceipt(appliedReceipt(parts, { receiptId: 'ws4-store-0001' })),
    'store_receipt_duplicate');
  assert.equal(store.receiptsForApproval(parts.approval.approvalDigest).length, 1);
  // A different approval id cannot index this approval's receipts.
  const otherApproval = buildApprovalRequest({
    manifest: parts.manifest,
    preflight: parts.preflight,
    approvalId: '4c'.repeat(16),
    issuedAt: NOW + 2,
    expiresAt: NOW + 600
  });
  assert.equal(store.receiptsForApproval(otherApproval.approvalDigest).length, 0);
});

test('an ambiguous receipt resolves in place and only in place', () => {
  const store = createMemoryJobStore();
  const parts = pieces();
  const receipt = unknownReceipt(parts);
  store.appendReceipt(receipt, { manifest: parts.manifest });

  const resolved = {
    ...receipt,
    outcome: 'applied',
    provider: {
      provider: 'github',
      resourceId: 'res-repository',
      resourceName: parts.context.identity.providerName
    },
    output: { digest: '9'.repeat(64), revision: 'rev-observed' },
    error: null,
    reconcile: { required: false, reason: 'observation confirmed the write landed' },
    finishedAt: NOW + 50
  };

  // Honesty guards, while the stored attempt is still ambiguous: a resolution
  // may not swap the resource it names, change the attempt it resolves, or
  // claim to have happened before the attempt itself.
  const filesContext = adapterContext({ manifest: parts.manifest, approval: parts.approval, resourceKey: 'files' });
  throwsCode(() => store.resolveReceipt({
    ...resolved,
    resourceKey: 'files',
    operationId: filesContext.operationId,
    identityDigest: filesContext.identity.identityDigest,
    idempotencyKey: filesContext.identity.idempotencyKey,
    provider: {
      provider: 'github',
      resourceId: 'res-files',
      resourceName: filesContext.identity.providerName
    }
  }, { manifest: parts.manifest }), 'store_receipt_resolution_mismatch');
  throwsCode(() => store.resolveReceipt({
    ...resolved, attempt: 2
  }, { manifest: parts.manifest }), 'store_receipt_resolution_mismatch');
  throwsCode(() => store.resolveReceipt({
    ...resolved, finishedAt: NOW + 39
  }, { manifest: parts.manifest }), 'store_receipt_resolution_mismatch');
  // A resolution for a receipt that was never recorded is refused outright.
  const missing = unknownReceipt(parts, { receiptId: 'ws4-store-missing', attempt: 2 });
  throwsCode(() => store.resolveReceipt({
    ...missing,
    outcome: 'failed',
    provider: null,
    output: null,
    error: { code: 'provider_write_absent', retryable: true },
    reconcile: { required: false, reason: 'observation confirmed the write did not land' }
  }, { manifest: parts.manifest }), 'store_receipt_missing');

  // The honest resolution lands in place: same receipt id, same attempt, same
  // identity — only the outcome became known.
  const stored = store.resolveReceipt(resolved, { manifest: parts.manifest });
  assert.equal(stored.receiptId, receipt.receiptId);
  assert.equal(stored.attempt, receipt.attempt);
  assert.equal(stored.outcome, 'applied');
  assert.equal(store.receiptsForApproval(parts.approval.approvalDigest).length, 1);
  // A known receipt cannot be resolved again.
  throwsCode(() => store.resolveReceipt(resolved, { manifest: parts.manifest }),
    'store_receipt_not_ambiguous');
});

test('one approval id starts at most one execution', () => {
  const store = createMemoryJobStore();
  store.consumeApproval(APPROVAL_ID);
  assert.deepEqual([...store.consumedApprovals()], [APPROVAL_ID]);
  throwsCode(() => store.consumeApproval(APPROVAL_ID), 'approval_consumed');
  throwsCode(() => store.consumeApproval('not-hex'), 'invalid_approval');
});

test('only a verifiable approved execution can be recorded', () => {
  const store = createMemoryJobStore();
  const parts = pieces();
  const recorded = store.recordExecution(parts.execution, {
    approval: parts.approval, manifest: parts.manifest, preflight: parts.preflight, now: NOW + 5
  });
  assert.equal(recorded.executionId, parts.execution.executionId);
  assert.equal(store.findExecution(parts.execution.executionId).executionId,
    parts.execution.executionId);
  assert.equal(store.findExecution('f'.repeat(32)), null);
  // A tampered execution envelope cannot be recorded even by a trusting caller.
  throwsCode(() => store.recordExecution({
    ...parts.execution, executionDigest: '0'.repeat(64)
  }, { approval: parts.approval, manifest: parts.manifest, preflight: parts.preflight, now: NOW + 6 }),
    'invalid_execution');
  throwsCode(() => store.recordExecution(parts.execution, {
    approval: parts.approval, manifest: parts.manifest, preflight: parts.preflight, now: NOW + 7
  }), 'store_execution_duplicate');
  throwsCode(() => store.recordExecution({ kind: 'nonsense' }, { now: NOW + 8 }), 'invalid_execution');
});

test('the permit ledger issues one open permit per execution operation', () => {
  const store = createMemoryJobStore();
  const parts = pieces();
  const key = parts.execution.executionId + ':repository:github.repository.create';
  const permit = permitFor(parts);

  const issued = store.issuePermit({ key, permit, attempt: 1 });
  assert.equal(issued.attempt, 1);
  assert.deepEqual([...store.openPermitKeys()], [key]);
  // A second open permit for the same operation is a replay, not a retry.
  throwsCode(() => store.issuePermit({ key, permit: permitFor(parts, 2), attempt: 2 }),
    'permit_already_issued');
  // Malformed keys, permits and attempts are refused with stable codes.
  throwsCode(() => store.issuePermit({ key: 'bogus', permit, attempt: 1 }), 'invalid_permit_ledger');
  throwsCode(() => store.issuePermit({ key: key + ':more', permit, attempt: 1 }), 'invalid_permit_ledger');
  throwsCode(() => store.issuePermit({ key: 'f'.repeat(32) + ':repository:github.repository.create',
    permit: { ...permit, permitId: 'nope' }, attempt: 1 }), 'invalid_permit');
  throwsCode(() => store.issuePermit({ key, permit, attempt: 0 }), 'invalid_permit_ledger');

  const recorded = store.completePermitAttempt({
    key, receiptId: 'ws4-store-0001', outcome: 'applied'
  });
  assert.equal(recorded.receiptId, 'ws4-store-0001');
  assert.equal(store.permitEntry(key).outcome, 'applied');
  assert.deepEqual([...store.openPermitKeys()], []);
  // A terminal attempt never re-issues.
  throwsCode(() => store.issuePermit({ key, permit: permitFor(parts, 2), attempt: 2 }),
    'permit_step_terminal');
  // The attempt record is write-once.
  throwsCode(() => store.completePermitAttempt({
    key, receiptId: 'ws4-store-0002', outcome: 'failed'
  }), 'invalid_permit_ledger');
  throwsCode(() => store.completePermitAttempt({
    key: 'f'.repeat(32) + ':files:github.files.commit', receiptId: 'ws4-x', outcome: 'applied'
  }), 'invalid_permit_ledger');
});

test('an unresolved outcome blocks re-issue; a known failure allows one retry', () => {
  const store = createMemoryJobStore();
  const parts = pieces();
  const key = parts.execution.executionId + ':repository:github.repository.create';
  store.issuePermit({ key, permit: permitFor(parts, 1), attempt: 1 });
  store.completePermitAttempt({ key, receiptId: 'ws4-store-0001', outcome: 'unknown' });
  // Never write over an unresolved outcome.
  throwsCode(() => store.issuePermit({ key, permit: permitFor(parts, 2), attempt: 2 }),
    'reconcile_required');
  // Reconciliation resolves the ledger too: a retryable failure may re-issue.
  const receipt = unknownReceipt(parts, { receiptId: 'ws4-store-0001' });
  store.appendReceipt(receipt, { manifest: parts.manifest });
  store.resolveReceipt({
    ...receipt,
    outcome: 'failed',
    provider: null,
    output: null,
    error: { code: 'provider_write_absent', retryable: true },
    reconcile: { required: false, reason: 'observation confirmed the write did not land' },
    finishedAt: NOW + 50
  }, { manifest: parts.manifest });
  assert.equal(store.permitEntry(key).outcome, 'failed');
  const retried = store.issuePermit({ key, permit: permitFor(parts, 2), attempt: 2 });
  assert.equal(retried.attempt, 2);
});

test('a consumed permit id is consumed exactly once', () => {
  const store = createMemoryJobStore();
  const parts = pieces();
  const permit = permitFor(parts);
  store.consumePermitId(permit.permitId);
  assert.deepEqual([...store.consumedPermitIds()], [permit.permitId]);
  throwsCode(() => store.consumePermitId(permit.permitId), 'write_permit_consumed');
  throwsCode(() => store.consumePermitId('not-hex'), 'invalid_permit');
});

test('the snapshot exposes every ledger for rehearsal inspection', () => {
  const store = createMemoryJobStore();
  const parts = pieces();
  store.saveJob(advanceCheckpoint(checkpoint(), { to: 'preflight_ready', now: NOW + 1 }));
  store.appendReceipt(appliedReceipt(parts), { manifest: parts.manifest });
  store.consumeApproval(APPROVAL_ID);
  const key = parts.execution.executionId + ':repository:github.repository.create';
  store.issuePermit({ key, permit: permitFor(parts), attempt: 1 });
  const snapshot = store.snapshot();
  assert.equal(snapshot.jobs.length, 1);
  assert.equal(snapshot.receipts.length, 1);
  assert.deepEqual(snapshot.consumedApprovals, [APPROVAL_ID]);
  assert.equal(snapshot.permits[key].attempt, 1);
  assert.equal(store.v, 1);
  assert.equal(store.implementation, 'memory');
});

test('the saved checkpoint is redacted by the checkpoint contract', () => {
  const store = createMemoryJobStore();
  const manifest = makeManifest('zip_launch');
  const authorized = advanceCheckpoint(advanceCheckpoint(checkpoint(), {
    to: 'preflight_ready', now: NOW + 1
  }), {
    to: 'awaiting_approval', now: NOW + 2,
    planDigest: '4'.repeat(64),
    consentDigests: { scope: '1'.repeat(64), cost: '2'.repeat(64), privacy: '3'.repeat(64) }
  });
  const saved = store.saveJob(advanceCheckpoint(authorized, {
    to: 'approved', now: NOW + 3, executionId: 'e'.repeat(32)
  }));
  assert.equal(assertCheckpointRedacted(saved), true);
  const serialized = JSON.stringify(saved);
  assert.equal(serialized.includes('expectedHeadOid'), false);
  assert.equal(serialized.includes('willow-owner'), false);
});

test('starting an approved execution is atomic: approval, execution and checkpoint together', () => {
  const store = createMemoryJobStore();
  const { manifest, preflight, approval, execution } = pieces();
  const checkpoint = newCheckpoint({
    jobId: JOB_ID + '-atomic',
    service: manifest.service,
    decision: 'provision',
    fence: manifest.fence,
    manifest,
    capabilityDigest: preflight.digest,
    phase: 'preflight_ready',
    issuedAt: NOW + 2
  });
  const awaiting = advanceCheckpoint(checkpoint, {
    to: 'awaiting_approval', now: NOW + 2, nextAction: 'await_approval',
    consentDigests: { scope: 'a'.repeat(64), cost: 'b'.repeat(64), privacy: 'c'.repeat(64) },
    reviewApprovalId: approval.approvalId,
    reviewApprovalDigest: approval.approvalDigest,
    reviewExpiresAt: approval.expiresAt
  });
  const authorized = advanceCheckpoint(awaiting, {
    to: 'approved', now: NOW + 3, nextAction: 'apply',
    approvalDigest: approval.approvalDigest,
    executionId: execution.executionId
  });
  const queued = advanceCheckpoint(authorized, { to: 'queued', now: NOW + 3, nextAction: 'apply' });

  store.saveJob(awaiting);
  store.startExecution({
    approval, execution, checkpoint: queued, reviewedCheckpoint: awaiting,
    manifest, preflight, now: NOW + 3
  });
  assert.equal(store.consumedApprovals().includes(APPROVAL_ID), true);
  assert.equal(store.findExecution(execution.executionId) !== null, true);
  assert.equal(store.readJob(queued.jobId).phase, 'queued');

  // A second start of the same approval consumes nothing and records nothing.
  throwsCode(() => store.startExecution({
    approval, execution, checkpoint: queued, manifest, preflight, now: NOW + 4
  }), 'approval_consumed');
  assert.equal(store.consumedApprovals().length, 1);
  assert.equal([...store.consumedApprovals()].filter(id => id === APPROVAL_ID).length, 1);

  // A foreign execution starts nothing: no consumption, no row.
  const foreign = { ...execution, executionId: 'e'.repeat(32) };
  throwsCode(() => store.startExecution({
    approval, execution: foreign, checkpoint: queued, manifest, preflight, now: NOW + 4
  }), 'invalid_execution');
  assert.equal(store.findExecution(foreign.executionId), null);
  assert.equal(store.consumedApprovals().length, 1);
});
