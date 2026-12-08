// Common dispatch helpers.
//
// One place builds the WS2 adapter context and the WS2 receipt envelope from a
// plan step, so provisioning, resume, uninstall and reconciliation all record
// identical, contract-validated records. The adapter never sees anything but
// its own operation, identity and params (WS2 §5), and the receipt never
// carries anything the adapter did not report.

import {
  ADAPTER_VERSION,
  deepFreeze,
  digestOf,
  getOperation,
  getService,
  manifestDigest,
  resourceIdentity,
  validateManifest,
  validateReceipt,
  RECEIPT_VERSION
} from '../../src/ws2-provisioning/index.mjs';
import { fail } from './errors.mjs';

export const RECEIPT_KIND = 'launch-and-own-provisioning-receipt';
export const AMBIGUOUS_REASON = 'the provider response was not observed';
export const INFLIGHT_REASON = 'the adapter call was in flight when the process stopped';

// Refusals that mean "the owner must re-authorize" (session, tenant, grant or
// evidence problems) are distinguished from refusals that mean "the world
// diverged from the approval" (resource/identity/fence mismatches). The first
// set moves a job to needs_reauthorization; the second fails it.
const REAUTHORIZE_CODES = new Set([
  'session_unauthenticated', 'session_expired', 'session_mismatch',
  'authorization_epoch_changed', 'tenant_owner_mismatch', 'tenant_account_mismatch',
  'tenant_site_mismatch', 'grant_not_connected', 'grant_expired', 'grant_scope_missing',
  'evidence_stale', 'evidence_expired', 'evidence_from_future', 'service_state_missing',
  'service_dependency_missing', 'approval_expired', 'execution_expired',
  'preflight_stale', 'capability_changed', 'permit_expired'
]);

export function refusalAction(code, details = undefined) {
  if (REAUTHORIZE_CODES.has(code)) return 'reauthorize';
  // WS3 wraps some refusals (permit/execution validation) with its own code
  // while naming the underlying condition in details.code — an expired
  // execution or approval inside a refused permit is still a reauthorization
  // problem, not a job failure.
  if (details && [details.code, details.detail].some(value => REAUTHORIZE_CODES.has(value))) {
    return 'reauthorize';
  }
  return 'fail';
}

export function adapterContext({ manifest, approval, resourceKey, baseManifest } = {}) {
  const normalized = validateManifest(manifest);
  const service = getService(normalized.service);
  const descriptor = service.resources.find(resource => resource.key === resourceKey);
  if (!descriptor) fail('unknown_resource', 'Unknown resource ' + String(resourceKey));
  if (descriptor.manual) fail('invalid_adapter_context', 'Manual resources have no adapter context');

  let source = normalized;
  if (normalized.kind === 'uninstall') {
    if (!baseManifest) {
      fail('invalid_adapter_context', 'An uninstall adapter context needs the base manifest');
    }
    source = validateManifest(baseManifest);
    if (source.kind === 'uninstall') {
      fail('invalid_adapter_context', 'An uninstall base manifest cannot itself be an uninstall');
    }
  }
  const entry = source.resources.find(resource => resource.key === resourceKey);
  if (!entry) {
    fail('invalid_adapter_context', 'Resource ' + resourceKey + ' is absent from its source manifest');
  }
  const operation = normalized.kind === 'uninstall'
    ? descriptor.operations.remove
    : descriptor.operations.apply;
  if (!operation) {
    fail('invalid_adapter_context', 'Resource ' + resourceKey + ' has no operation for a ' +
      normalized.kind + ' dispatch');
  }
  const identity = resourceIdentity({
    fence: source.fence,
    serviceId: normalized.service,
    descriptor,
    params: entry.params
  });
  return deepFreeze({
    v: ADAPTER_VERSION,
    operationId: operation,
    identity,
    params: normalized.kind === 'uninstall' ? {} : entry.params,
    manifestDigest: manifestDigest(normalized),
    approvalDigest: approval.approvalDigest
  });
}

export function receiptEnvelope({
  manifest, approval, resourceKey, operationId, identityDigest, idempotencyKey,
  receiptId, attempt, result, startedAt, finishedAt, ambiguousReason = null,
  targetProvider = null
} = {}) {
  const normalized = validateManifest(manifest);
  if (!Number.isSafeInteger(startedAt) || !Number.isSafeInteger(finishedAt) ||
      finishedAt < startedAt) {
    fail('invalid_receipt', 'Receipt timestamps are invalid');
  }
  const outcome = result.outcome;
  // An ambiguous removal may still name its target: `targetProvider` is the
  // immutable provider identity of the validated application receipt for this
  // resource, recorded before dispatch so a conclusive absence can settle the
  // attempt even when the transport died before any response was observed.
  const provider = outcome === 'unknown' && result.provider === null && targetProvider
    ? targetProvider
    : result.provider;
  const reason = outcome === 'unknown'
    ? (typeof ambiguousReason === 'string' && ambiguousReason.length >= 4
        ? ambiguousReason
        : AMBIGUOUS_REASON)
    : '';
  const receipt = {
    v: RECEIPT_VERSION,
    kind: RECEIPT_KIND,
    receiptId,
    approvalId: approval.approvalId,
    approvalDigest: approval.approvalDigest,
    fence: normalized.fence,
    service: normalized.service,
    resourceKey,
    operationId,
    attempt,
    identityDigest,
    idempotencyKey,
    provider,
    outcome,
    output: result.output,
    error: result.error,
    reconcile: outcome === 'unknown'
      ? { required: true, reason }
      : { required: false, reason: '' },
    startedAt,
    finishedAt
  };
  // The builder never emits an envelope the WS2 receipt contract would
  // refuse: shape-level validation (outcome/provider/output/error honesty)
  // runs here without the manifest, so a terminal outcome without a provider
  // identity or an `unknown` claiming output cannot even be constructed.
  // Manifest-bound validation (fence, operation, deterministic identity) stays
  // with the store, which owns persistence.
  validateReceipt(receipt);
  return deepFreeze(receipt);
}

// Attempt ids are contract material: the permit nonce and the receipt id name
// one attempt of one operation of one execution. Refuse malformed input with a
// stable code instead of letting a missing field surface as a canonical-JSON
// encoding error deep inside WS2.
function assertAttemptInputs({ executionId, resourceKey, operationId, attempt } = {}) {
  if (typeof executionId !== 'string' || !/^[a-f0-9]{32}$/.test(executionId)) {
    fail('invalid_attempt', 'An attempt id names a 32-hex execution id');
  }
  if (typeof resourceKey !== 'string' || !resourceKey) {
    fail('invalid_attempt', 'An attempt id names a resource key');
  }
  getOperation(operationId);
  if (!Number.isSafeInteger(attempt) || attempt < 1) {
    fail('invalid_attempt', 'An attempt number is a positive integer');
  }
}

export function attemptNonce({ executionId, resourceKey, operationId, attempt } = {}) {
  assertAttemptInputs({ executionId, resourceKey, operationId, attempt });
  const digest = digestOf({
    kind: 'ws4-attempt-nonce-v1',
    executionId,
    resourceKey,
    operationId,
    attempt
  });
  return digest.slice(0, 32);
}

export function attemptReceiptId({ executionId, resourceKey, operationId, attempt } = {}) {
  assertAttemptInputs({ executionId, resourceKey, operationId, attempt });
  const digest = digestOf({
    kind: 'ws4-attempt-receipt-v1',
    executionId,
    resourceKey,
    operationId,
    attempt
  });
  return 'ws4-' + digest.slice(0, 16);
}
