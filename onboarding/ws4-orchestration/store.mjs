// Reference job store and validation shared by the local SQLite binding.
// The engine awaits store operations. Starting an execution and starting a
// provider attempt each update their related records in one operation.
import { deepFreeze, digestOf, validateReceipt } from '../../src/ws2-provisioning/index.mjs';
import { EXECUTION_KIND, isWritePermit, verifyExecution } from '../../src/ws3-security/index.mjs';
import { assertCheckpointRedacted, validateCheckpoint } from './checkpoints.mjs';
import { fail } from './errors.mjs';

export const STORE_VERSION = 1;

const PERMIT_ID = /^[a-f0-9]{64}$/;
const PERMIT_KEY = /^[a-f0-9]{32}:[a-z0-9_]+:[a-z][a-z0-9.]{3,80}$/;

export function createMemoryJobStore() {
  return restoreJobStore(undefined, new Map());
}

export function restoreJobStore(snapshot, activity) {
  const jobs = new Map((snapshot?.jobs ?? []).map(job => [job.jobId, deepFreeze(job)]));
  const receipts = new Map((snapshot?.receipts ?? []).map(receipt => [receipt.receiptId, deepFreeze(receipt)]));
  const receiptIndex = new Map(); // approvalDigest -> Set(receiptId)
  const consumedApprovals = [...(snapshot?.consumedApprovals ?? [])];
  const executions = new Map((snapshot?.executions ?? []).map(execution => [execution.executionId, deepFreeze(execution)]));
  const permits = new Map(Object.entries(snapshot?.permits ?? {}));
  const consumedPermitIds = [...(snapshot?.consumedPermitIds ?? [])];
  const approvalJobs = new Map(Object.entries(snapshot?.approvalJobs ?? {}));
  for (const receipt of receipts.values()) {
    const index = receiptIndex.get(receipt.approvalDigest) ?? new Set();
    index.add(receipt.receiptId);
    receiptIndex.set(receipt.approvalDigest, index);
  }

  function assertCurrent(jobId, expected) {
    const current = jobs.get(jobId) ?? null;
    if (expected !== undefined && digestOf(current) !== digestOf(expected)) {
      fail('checkpoint_changed', 'The job changed during this operation');
    }
    return current;
  }

  function saveJob(checkpoint, { expected } = {}) {
    const normalized = validateCheckpoint(checkpoint);
    assertCheckpointRedacted(normalized);
    const current = assertCurrent(normalized.jobId, expected);
    if (current?.executionId && normalized.executionId !== current.executionId &&
        receiptsForApproval(current.approvalDigest).some(receipt => receipt.outcome === 'unknown')) {
      fail('reconcile_required', 'Settle the current execution before replacing its approval');
    }
    jobs.set(normalized.jobId, normalized);
    return normalized;
  }

  function readJob(jobId) {
    return jobs.get(jobId) ?? null;
  }

  function appendReceipt(receipt, { manifest, baseManifest } = {}) {
    const normalized = validateReceipt(receipt, { manifest, baseManifest });
    if (receipts.has(normalized.receiptId)) {
      fail('store_receipt_duplicate', 'Receipt ' + normalized.receiptId + ' already exists');
    }
    receipts.set(normalized.receiptId, normalized);
    const index = receiptIndex.get(normalized.approvalDigest) ?? new Set();
    index.add(normalized.receiptId);
    receiptIndex.set(normalized.approvalDigest, index);
    return normalized;
  }

  function receiptsForApproval(approvalDigest) {
    const ids = receiptIndex.get(approvalDigest) ?? new Set();
    return Object.freeze([...ids].sort().map(id => receipts.get(id)));
  }

  // Reconciliation resolves an ambiguous attempt in place: the same receipt id,
  // the same attempt, the same identity — only the outcome becomes known. A
  // receipt that was not ambiguous refuses resolution, and a resolution that
  // tries to change anything but the outcome refuses too.
  function resolveReceipt(receipt, { manifest, baseManifest, token } = {}) {
    const normalized = validateReceipt(receipt, { manifest, baseManifest });
    const active = activity.get(normalized.receiptId);
    if (active !== undefined && active !== token) {
      fail('attempt_active', 'The provider attempt is still running');
    }
    const existing = receipts.get(normalized.receiptId);
    if (!existing) fail('store_receipt_missing', 'Receipt ' + normalized.receiptId + ' does not exist');
    if (existing.outcome !== 'unknown' || !existing.reconcile.required) {
      fail('store_receipt_not_ambiguous',
        'Receipt ' + existing.receiptId + ' is not ambiguous; it cannot be resolved');
    }
    for (const field of ['approvalId', 'approvalDigest', 'resourceKey', 'operationId',
      'identityDigest', 'idempotencyKey', 'attempt', 'startedAt']) {
      if (normalized[field] !== existing[field]) {
        fail('store_receipt_resolution_mismatch',
          'A reconciliation may not change ' + field + ' on ' + existing.receiptId);
      }
    }
    if (normalized.finishedAt < existing.finishedAt) {
      fail('store_receipt_resolution_mismatch', 'A reconciliation happens after the attempt');
    }
    receipts.set(normalized.receiptId, normalized);
    // Keep the permit ledger in step with the reconciled truth, so a resolved
    // attempt no longer blocks re-issue and a newly failed one can.
    for (const [key, entry] of permits.entries()) {
      if (entry.receiptId === normalized.receiptId) {
        permits.set(key, deepFreeze({ ...entry, outcome: normalized.outcome }));
      }
    }
    return normalized;
  }

  function consumeApproval(approvalId) {
    if (typeof approvalId !== 'string' || !/^[a-f0-9]{32}$/.test(approvalId)) {
      fail('invalid_approval', 'approvalId must be 32 lowercase hex characters');
    }
    if (consumedApprovals.includes(approvalId)) {
      fail('approval_consumed', 'This approval already started an execution');
    }
    consumedApprovals.push(approvalId);
    return deepFreeze([...consumedApprovals]);
  }

  function consumedApprovalList() {
    return deepFreeze([...consumedApprovals]);
  }

  function recordExecution(execution, { approval, manifest, preflight, baseManifest, now } = {}) {
    if (!execution || execution.kind !== EXECUTION_KIND) {
      fail('invalid_execution', 'Only an approved execution can be recorded');
    }
    if (!Number.isSafeInteger(now) || now < 1) {
      fail('invalid_execution', 'Recording an execution needs the current epoch second');
    }
    if (!verifyExecution({ execution, approval, manifest, preflight, baseManifest, now }).ok) {
      // verifyExecution rebuilds the envelope from the approval it names; a
      // tampered or foreign execution cannot be recorded even if the caller
      // trusts it.
      fail('invalid_execution', 'Only a verifiable approved execution can be recorded');
    }
    if (executions.has(execution.executionId)) {
      fail('store_execution_duplicate', 'Execution ' + execution.executionId + ' already exists');
    }
    executions.set(execution.executionId, deepFreeze(execution));
    return executions.get(execution.executionId);
  }

  function findExecution(executionId) {
    return executions.get(executionId) ?? null;
  }

  // Start an approved execution atomically: consume the approval, record the
  // execution and save the authorized checkpoint in ONE store operation, or
  // nothing at all. The memory implementation validates all three writes
  // before mutating any state; a durable binding performs them in a single
  // transaction, so a crash can never leave a consumed approval without its
  // execution and checkpoint (or the reverse).
  function startExecution({ approval, execution, checkpoint, reviewedCheckpoint, manifest, preflight, baseManifest, now } = {}) {
    if (!execution || execution.kind !== EXECUTION_KIND) {
      fail('invalid_execution', 'Only an approved execution can start');
    }
    if (typeof approval?.approvalId !== 'string' || !/^[a-f0-9]{32}$/.test(approval.approvalId)) {
      fail('invalid_approval', 'approvalId must be 32 lowercase hex characters');
    }
    if (!Number.isSafeInteger(now) || now < 1) {
      fail('invalid_execution', 'Starting an execution needs the current epoch second');
    }
    const normalizedCheckpoint = validateCheckpoint(checkpoint);
    assertCheckpointRedacted(normalizedCheckpoint);
    if (!verifyExecution({ execution, approval, manifest, preflight, baseManifest, now }).ok) {
      // verifyExecution rebuilds the envelope from the approval it names; a
      // tampered or foreign execution cannot be recorded even if the caller
      // trusts it.
      fail('invalid_execution', 'Only a verifiable approved execution can start');
    }
    if (consumedApprovals.includes(approval.approvalId)) {
      fail('approval_consumed', 'This approval already started an execution');
    }
    if (executions.has(execution.executionId)) {
      fail('store_execution_duplicate', 'Execution ' + execution.executionId + ' already exists');
    }
    const current = assertCurrent(normalizedCheckpoint.jobId, reviewedCheckpoint);
    if (!reviewedCheckpoint || current.reviewApprovalId !== approval.approvalId ||
        current.reviewApprovalDigest !== approval.approvalDigest ||
        normalizedCheckpoint.reviewApprovalDigest !== approval.approvalDigest ||
        normalizedCheckpoint.approvalDigest !== approval.approvalDigest ||
        normalizedCheckpoint.executionId !== execution.executionId) {
      fail('review_binding_mismatch', 'The stored review does not authorize this execution');
    }
    // Every check passed: mutate.
    consumedApprovals.push(approval.approvalId);
    executions.set(execution.executionId, deepFreeze(execution));
    jobs.set(normalizedCheckpoint.jobId, normalizedCheckpoint);
    approvalJobs.set(approval.approvalDigest, normalizedCheckpoint.jobId);
    return deepFreeze({
      checkpoint: jobs.get(normalizedCheckpoint.jobId),
      execution: executions.get(execution.executionId),
      consumedApprovals: deepFreeze([...consumedApprovals])
    });
  }

  function issuePermit({ key, permit, attempt }) {
    if (typeof key !== 'string' || !PERMIT_KEY.test(key)) {
      fail('invalid_permit_ledger', 'The permit ledger key is malformed');
    }
    if (!isWritePermit(permit) || !PERMIT_ID.test(permit.permitId)) {
      fail('invalid_permit', 'A valid write permit is required');
    }
    if (!Number.isSafeInteger(attempt) || attempt < 1) {
      fail('invalid_permit_ledger', 'A permit attempt must be a positive integer');
    }
    const current = permits.get(key);
    if (current && !current.receiptId) {
      // A permit with no recorded outcome is still in flight; a second one for
      // the same execution operation is a replay, not a retry (WS3 §9).
      fail('permit_already_issued', 'This execution operation already has an open permit');
    }
    if (current && ['applied', 'reused', 'deleted', 'retained'].includes(current.outcome)) {
      fail('permit_step_terminal',
        'The attempt for this operation already ended in ' + current.outcome);
    }
    if (current && current.outcome === 'unknown') {
      // Never write over an unresolved outcome (WS2 §15 step 7).
      fail('reconcile_required', 'This operation has an unresolved outcome; reconcile it first');
    }
    permits.set(key, deepFreeze({ permitId: permit.permitId, attempt, receiptId: null, outcome: null }));
    return permits.get(key);
  }

  function completePermitAttempt({ key, receiptId, outcome }) {
    const current = permits.get(key);
    if (!current) fail('invalid_permit_ledger', 'No permit is issued for ' + key);
    if (current.receiptId !== null) {
      fail('invalid_permit_ledger', 'The attempt for ' + key + ' is already recorded');
    }
    if (typeof receiptId !== 'string' || !receiptId) {
      fail('invalid_permit_ledger', 'A permit attempt records its receipt id');
    }
    permits.set(key, deepFreeze({ ...current, receiptId, outcome }));
    return permits.get(key);
  }

  function beginPermitAttempt({ jobId, key, permit, receipt, token, manifest, baseManifest }) {
    const current = jobs.get(jobId);
    const execution = executions.get(permit.executionId);
    if (!current || current.executionId !== permit.executionId ||
        current.approvalDigest !== permit.approvalDigest ||
        execution?.executionDigest !== permit.executionDigest ||
        !['provisioning', 'updating', 'uninstalling'].includes(current.phase)) {
      fail('checkpoint_changed', 'The job no longer has this runnable execution');
    }
    if (key !== [permit.executionId, permit.resourceKey, permit.operationId].join(':') ||
        receipt.approvalDigest !== permit.approvalDigest || receipt.approvalId !== permit.approvalId ||
        receipt.resourceKey !== permit.resourceKey || receipt.operationId !== permit.operationId ||
        receipt.identityDigest !== permit.identityDigest || receipt.idempotencyKey !== permit.idempotencyKey ||
        receipt.outcome !== 'unknown' || typeof token !== 'symbol') {
      fail('invalid_permit_ledger', 'The attempt does not match its execution permit');
    }
    const recorded = validateReceipt(receipt, { manifest, baseManifest });
    const prior = receiptsForApproval(permit.approvalDigest);
    if (prior.some(entry => entry.outcome === 'unknown')) {
      fail('reconcile_required', 'Settle the current attempt before writing again');
    }
    if (receipts.has(recorded.receiptId)) {
      fail('store_receipt_duplicate', 'This attempt already exists');
    }
    if (consumedPermitIds.includes(permit.permitId)) {
      fail('write_permit_consumed', 'This permit was already used');
    }

    // Validate first, then persist the permit consumption and in-flight
    // receipt as one transaction. A duplicate caller can never acquire it.
    issuePermit({ key, permit, attempt: recorded.attempt });
    appendReceipt(recorded, { manifest, baseManifest });
    const previousPermitIds = consumedPermitIdList();
    consumePermitId(permit.permitId);
    completePermitAttempt({ key, receiptId: recorded.receiptId, outcome: 'unknown' });
    activity.set(recorded.receiptId, token);
    return previousPermitIds;
  }

  function endPermitAttempt({ receiptId, token }) {
    if (activity.get(receiptId) === token) activity.delete(receiptId);
  }

  function openPermitKeys() {
    return Object.freeze([...permits.entries()]
      .filter(([, entry]) => entry.receiptId === null)
      .map(([key]) => key));
  }

  function permitEntry(key) {
    const entry = permits.get(key);
    return entry ? deepFreeze(entry) : null;
  }

  function consumePermitId(permitId) {
    if (typeof permitId !== 'string' || !PERMIT_ID.test(permitId)) {
      fail('invalid_permit', 'A valid permit id is required');
    }
    if (consumedPermitIds.includes(permitId)) {
      fail('write_permit_consumed', 'This permit was already used');
    }
    consumedPermitIds.push(permitId);
    return deepFreeze([...consumedPermitIds]);
  }

  function consumedPermitIdList() {
    return deepFreeze([...consumedPermitIds]);
  }

  return deepFreeze({
    v: STORE_VERSION,
    kind: 'launch-and-own-job-store',
    implementation: 'memory',
    saveJob, readJob,
    appendReceipt, receiptsForApproval, resolveReceipt,
    consumeApproval, consumedApprovals: consumedApprovalList,
    recordExecution, findExecution, startExecution,
    issuePermit, completePermitAttempt, openPermitKeys, permitEntry,
    beginPermitAttempt, endPermitAttempt,
    attemptActive: receiptId => activity.has(receiptId),
    jobForApproval: approvalDigest => jobs.get(approvalJobs.get(approvalDigest)) ?? null,
    consumePermitId, consumedPermitIds: consumedPermitIdList,
    snapshot() {
      return deepFreeze({
        jobs: [...jobs.values()].map(job => ({ ...job })),
        receipts: [...receipts.values()].map(receipt => ({ ...receipt })),
        consumedApprovals: [...consumedApprovals],
        executions: [...executions.values()].map(execution => ({ ...execution })),
        permits: Object.fromEntries([...permits.entries()].map(([key, entry]) => [key, { ...entry }])),
        consumedPermitIds: [...consumedPermitIds],
        approvalJobs: Object.fromEntries(approvalJobs)
      });
    }
  });
}
