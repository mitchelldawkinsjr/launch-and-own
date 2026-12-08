// One accepted approval starts one exact execution.
//
// WS2 binds a single approval to every resource operation in the manifest. If
// WS3 treated that approval as one write permit, an approved ZIP launch would
// stop after its first resource. The approved execution is therefore the
// approval's one consumption; each operation inside it receives its own
// single-use permit. A second execution for the same approval is a replay.

import { deepFreeze, canonicalJson, digestOf, isDigest } from '../ws2-provisioning/canonical.mjs';
import { validateManifest } from '../ws2-provisioning/manifest.mjs';
import { verifyApproval } from '../ws2-provisioning/approval.mjs';
import { getService } from '../ws2-provisioning/services.mjs';
import { fenceDigest, resourceIdentity, sameFence } from '../ws2-provisioning/identity.mjs';
import { fail } from './errors.mjs';

export const EXECUTION_VERSION = 1;
export const EXECUTION_KIND = 'launch-and-own-approved-execution';
export const APPROVAL_ID = /^[a-f0-9]{32}$/;
export const EXECUTION_ID = /^[a-f0-9]{32}$/;
export const MAX_EXECUTION_LIFETIME_SECONDS = 60 * 60;
const EXECUTION_KEYS = Object.freeze([
  'approvalDigest', 'approvalId', 'capabilityDigest', 'decision', 'executionDigest',
  'executionId', 'expiresAt', 'fence', 'fenceDigest', 'issuedAt', 'kind',
  'manifestDigest', 'operations', 'service', 'singleUse', 'v'
]);
const OPERATION_KEYS = Object.freeze([
  'identityDigest', 'idempotencyKey', 'operationId', 'ownership', 'provider',
  'providerName', 'resourceKey', 'resourceKind'
]);

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exactKeys(value, expected) {
  if (!isPlainObject(value)) return false;
  return Object.keys(value).sort().join(',') === [...expected].sort().join(',');
}

function reject(code, detail) {
  return deepFreeze({ ok: false, code, detail: detail ?? null });
}

function operationsFor({ manifest, baseManifest, approval }) {
  const service = getService(manifest.service);
  const operations = [];
  for (const scoped of approval.scope.resources) {
    if (!scoped.operation) continue;
    const descriptor = service.resources.find(resource => resource.key === scoped.key);
    if (!descriptor || descriptor.manual) {
      fail('execution_resource_missing', 'The approval names unknown or manual resource ' + scoped.key);
    }
    const entry = manifest.kind === 'uninstall'
      ? baseManifest?.resources.find(resource => resource.key === scoped.key)
      : manifest.resources.find(resource => resource.key === scoped.key);
    if (!entry) fail('execution_resource_missing', 'The manifest has no resource ' + scoped.key);
    const expectedOperation = manifest.kind === 'uninstall'
      ? descriptor.operations.remove
      : descriptor.operations.apply;
    if (!expectedOperation || expectedOperation !== scoped.operation) {
      fail('execution_operation_mismatch',
        'The approval operation for ' + scoped.key + ' is not the ' + manifest.kind + ' operation');
    }
    const identity = resourceIdentity({
      fence: manifest.fence,
      serviceId: manifest.service,
      descriptor,
      params: entry.params
    });
    if (identity.identityDigest !== scoped.identityDigest ||
        identity.providerName !== scoped.providerName) {
      fail('execution_identity_mismatch', 'The approval identity for ' + scoped.key + ' changed');
    }
    operations.push(Object.freeze({
      resourceKey: descriptor.key,
      operationId: expectedOperation,
      identityDigest: identity.identityDigest,
      idempotencyKey: identity.idempotencyKey,
      provider: descriptor.provider,
      providerName: identity.providerName,
      resourceKind: descriptor.kind,
      ownership: descriptor.ownership
    }));
  }
  operations.sort((a, b) => a.resourceKey.localeCompare(b.resourceKey));
  if (operations.length === 0) fail('execution_empty', 'The approval covers no provider operation');
  return Object.freeze(operations);
}

export function buildApprovedExecution({
  approval,
  manifest,
  preflight,
  baseManifest,
  executionId,
  now = Math.floor(Date.now() / 1000)
} = {}) {
  if (!Number.isSafeInteger(now) || now < 1) fail('invalid_execution_time', 'now must be an epoch second');
  const normalized = validateManifest(manifest);
  const verified = verifyApproval({ approval, manifest: normalized, preflight, now, baseManifest });
  if (!verified.ok) {
    fail('execution_approval_invalid', 'The approval is not valid for this execution',
      { code: verified.code, detail: verified.detail });
  }
  const operations = operationsFor({ manifest: normalized, baseManifest, approval });
  const expiresAt = Math.min(
    now + MAX_EXECUTION_LIFETIME_SECONDS,
    approval.expiresAt,
    preflight.expiresAt
  );
  if (expiresAt <= now) fail('execution_expired', 'The approval or preflight expires before this execution');
  const derivedId = executionId ?? digestOf({
    v: EXECUTION_VERSION,
    kind: 'approved-execution-id',
    approvalId: approval.approvalId,
    manifestDigest: digestOf(normalized),
    decision: normalized.kind
  }).slice(0, 32);
  if (typeof derivedId !== 'string' || !EXECUTION_ID.test(derivedId)) {
    fail('invalid_execution_id', 'executionId must be 32 lowercase hex characters');
  }
  const payload = {
    v: EXECUTION_VERSION,
    kind: EXECUTION_KIND,
    executionId: derivedId,
    approvalId: approval.approvalId,
    approvalDigest: approval.approvalDigest,
    manifestDigest: digestOf(normalized),
    capabilityDigest: preflight.digest,
    decision: normalized.kind,
    fence: normalized.fence,
    fenceDigest: fenceDigest(normalized.fence),
    service: normalized.service,
    operations,
    issuedAt: now,
    expiresAt,
    singleUse: true
  };
  return deepFreeze({ ...payload, executionDigest: digestOf(payload) });
}

export function assertExecutionIssuable({ approval, consumedApprovalIds = [] } = {}) {
  if (!approval || typeof approval !== 'object' || !APPROVAL_ID.test(approval.approvalId ?? '')) {
    fail('invalid_approval', 'An approval is required before an execution');
  }
  if (!Array.isArray(consumedApprovalIds)) {
    fail('invalid_approval_ledger', 'The consumed approval list must be an array');
  }
  if (consumedApprovalIds.includes(approval.approvalId)) {
    fail('approval_consumed', 'This approval already started an execution');
  }
  return true;
}

export function verifyExecution({
  execution,
  approval,
  manifest,
  preflight,
  baseManifest,
  now = Math.floor(Date.now() / 1000)
} = {}) {
  if (!Number.isSafeInteger(now) || now < 1) return reject('invalid_execution_time');
  if (!exactKeys(execution, EXECUTION_KEYS)) return reject('invalid_execution', 'Unexpected or missing fields');
  if (execution.v !== EXECUTION_VERSION || execution.kind !== EXECUTION_KIND) {
    return reject('invalid_execution', 'Unsupported execution version or kind');
  }
  if (execution.singleUse !== true) return reject('invalid_execution', 'An execution must be single use');
  if (!EXECUTION_ID.test(execution.executionId ?? '') ||
      !APPROVAL_ID.test(execution.approvalId ?? '')) {
    return reject('invalid_execution', 'The execution or approval id is invalid');
  }
  if (!Number.isSafeInteger(execution.issuedAt) || !Number.isSafeInteger(execution.expiresAt) ||
      execution.expiresAt <= execution.issuedAt ||
      execution.expiresAt - execution.issuedAt > MAX_EXECUTION_LIFETIME_SECONDS) {
    return reject('invalid_execution_time');
  }
  if (now < execution.issuedAt) return reject('execution_not_yet_valid');
  if (now >= execution.expiresAt) return reject('execution_expired');
  if (!Array.isArray(execution.operations) || execution.operations.length === 0) {
    return reject('invalid_execution', 'An execution needs approved operations');
  }
  for (const operation of execution.operations) {
    if (!exactKeys(operation, OPERATION_KEYS)) {
      return reject('invalid_execution', 'An execution operation has unexpected fields');
    }
  }
  const { executionDigest, ...envelope } = execution;
  if (!isDigest(executionDigest) || digestOf(envelope) !== executionDigest) {
    return reject('execution_changed', 'The execution was modified');
  }
  if (!approval || approval.approvalId !== execution.approvalId ||
      approval.approvalDigest !== execution.approvalDigest) {
    return reject('execution_approval_mismatch');
  }

  // Rebuild from the original issue time. This proves every value, including
  // the operation set, came from the same accepted approval.
  let rebuilt;
  try {
    rebuilt = buildApprovedExecution({
      approval,
      manifest,
      preflight,
      baseManifest,
      executionId: execution.executionId,
      now: execution.issuedAt
    });
  } catch (error) {
    return reject(error.code ?? 'execution_changed', error.message);
  }
  if (canonicalJson(rebuilt) !== canonicalJson(execution)) {
    return reject('execution_changed', 'The execution no longer matches its approval and manifest');
  }
  return deepFreeze({
    ok: true,
    executionId: execution.executionId,
    approvalId: execution.approvalId,
    decision: execution.decision,
    operations: execution.operations,
    expiresAt: execution.expiresAt
  });
}

export function operationInExecution(execution, resourceKey, operationId) {
  if (!execution || !Array.isArray(execution.operations)) return null;
  return execution.operations.find(operation =>
    operation.resourceKey === resourceKey && operation.operationId === operationId) ?? null;
}

export function assertPermitIssuable({
  execution, resourceKey, operationId, issuedPermitKeys = []
} = {}) {
  if (!execution || execution.kind !== EXECUTION_KIND) {
    fail('invalid_execution', 'An approved execution is required before a write permit');
  }
  const operation = operationInExecution(execution, resourceKey, operationId);
  if (!operation) {
    fail('execution_operation_missing',
      'The execution does not approve ' + String(operationId) + ' for ' + String(resourceKey));
  }
  if (!Array.isArray(issuedPermitKeys)) {
    fail('invalid_permit_ledger', 'The issued permit list must be an array');
  }
  const key = execution.executionId + ':' + resourceKey + ':' + operationId;
  if (issuedPermitKeys.includes(key)) {
    fail('permit_already_issued', 'This execution operation already has an issued permit');
  }
  return true;
}

export function sameExecutionFence(execution, fence) {
  return Boolean(execution) && sameFence(execution.fence, fence) &&
    execution.fenceDigest === fenceDigest(fence);
}
