// Provisioning receipt schema and chain verification.
//
// One receipt records one adapter attempt for one resource operation: what was
// approved, which identity was attempted, what the provider returned, and
// whether the outcome is known. Receipts are how a retry resumes without making
// duplicates and how an ambiguous provider outcome stops the next write.
//
// A receipt never carries a credential or a provider URL. Provider identity is
// the returned id/name only.

import { digestOf, isDigest, deepFreeze } from './canonical.mjs';
import { fail } from './errors.mjs';
import { validateFence, sameFence, resourceIdentity } from './identity.mjs';
import { validateManifest, assertNoCredentialMaterial } from './manifest.mjs';
import { getService } from './services.mjs';
import { getOperation } from './operations.mjs';
import { buildResourceGraph } from './graph.mjs';

export const RECEIPT_VERSION = 1;
export const RECEIPT_KIND = 'launch-and-own-provisioning-receipt';
export const OUTCOMES = Object.freeze([
  'applied', 'reused', 'failed', 'unknown', 'deleted', 'retained'
]);

const RECEIPT_KEYS = Object.freeze([
  'approvalDigest', 'approvalId', 'attempt', 'error', 'fence', 'finishedAt',
  'identityDigest', 'idempotencyKey', 'kind', 'operationId', 'outcome', 'output',
  'provider', 'receiptId', 'reconcile', 'resourceKey', 'service', 'startedAt', 'v'
]);
const PROVIDER_KEYS = Object.freeze(['provider', 'resourceId', 'resourceName']);
const OUTPUT_KEYS = Object.freeze(['digest', 'revision']);
const ERROR_KEYS = Object.freeze(['code', 'retryable']);
const RECONCILE_KEYS = Object.freeze(['reason', 'required']);
const RECEIPT_ID = /^[a-z0-9-]{8,64}$/;
const APPROVAL_ID = /^[a-f0-9]{32}$/;
const OPAQUE = /^[A-Za-z0-9._:/#-]{1,200}$/;
const REVISION = /^[A-Za-z0-9._:-]{1,128}$/;

const isPlainObject = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

function exactKeys(value, expected) {
  return isPlainObject(value) &&
    Object.keys(value).sort().join(',') === [...expected].sort().join(',');
}

function expectedOperation(manifest, descriptor) {
  if (descriptor.manual) return null;
  if (manifest.kind === 'uninstall') {
    if (descriptor.uninstall.disposition === 'delete') return descriptor.operations.remove ?? null;
    return null;
  }
  return descriptor.operations.apply ?? null;
}

function identityFor(manifest, sourceManifest, descriptor, entry) {
  const source = manifest.kind === 'uninstall' ? sourceManifest : manifest;
  if (!source) return null;
  const sourceEntry = source.resources.find(resource => resource.key === descriptor.key);
  if (!sourceEntry) return null;
  if (descriptor.manual) return null;
  return resourceIdentity({
    fence: source.fence,
    serviceId: manifest.service,
    descriptor,
    params: sourceEntry.params
  });
}

export function validateReceipt(receipt, { manifest, baseManifest } = {}) {
  if (!exactKeys(receipt, RECEIPT_KEYS)) fail('invalid_receipt', 'Receipt has unexpected or missing fields');
  if (receipt.v !== RECEIPT_VERSION || receipt.kind !== RECEIPT_KIND) {
    fail('invalid_receipt', 'Unsupported receipt version or kind');
  }
  if (typeof receipt.receiptId !== 'string' || !RECEIPT_ID.test(receipt.receiptId)) {
    fail('invalid_receipt', 'receiptId is invalid');
  }
  if (typeof receipt.approvalId !== 'string' || !APPROVAL_ID.test(receipt.approvalId)) {
    fail('invalid_receipt', 'approvalId is invalid');
  }
  if (!isDigest(receipt.approvalDigest)) fail('invalid_receipt', 'approvalDigest is invalid');
  if (!isDigest(receipt.identityDigest) || !isDigest(receipt.idempotencyKey)) {
    fail('invalid_receipt', 'identity digests are invalid');
  }
  const fence = validateFence(receipt.fence);
  if (!Number.isSafeInteger(receipt.attempt) || receipt.attempt < 1) {
    fail('invalid_receipt', 'attempt must be a positive integer');
  }
  if (!Number.isSafeInteger(receipt.startedAt) || !Number.isSafeInteger(receipt.finishedAt) ||
      receipt.finishedAt < receipt.startedAt) {
    fail('invalid_receipt', 'Receipt timestamps are invalid');
  }
  if (!OUTCOMES.includes(receipt.outcome)) fail('invalid_receipt', 'Unknown receipt outcome');
  if (receipt.provider !== null && !exactKeys(receipt.provider, PROVIDER_KEYS)) {
    fail('invalid_receipt', 'provider must be null or {provider, resourceId, resourceName}');
  }
  if (receipt.output !== null && !exactKeys(receipt.output, OUTPUT_KEYS)) {
    fail('invalid_receipt', 'output must be null or {digest, revision}');
  }
  if (receipt.error !== null && !exactKeys(receipt.error, ERROR_KEYS)) {
    fail('invalid_receipt', 'error must be null or {code, retryable}');
  }
  if (!isPlainObject(receipt.reconcile) || !exactKeys(receipt.reconcile, RECONCILE_KEYS)) {
    fail('invalid_receipt', 'reconcile must be {required, reason}');
  }
  if (receipt.operationId !== null &&
      (typeof receipt.operationId !== 'string' || !/^[a-z][a-z0-9.]{3,80}$/.test(receipt.operationId))) {
    fail('invalid_receipt', 'operationId must be null or a registered operation id');
  }

  const terminal = ['applied', 'reused', 'deleted'].includes(receipt.outcome);
  if (terminal) {
    if (!isPlainObject(receipt.provider) ||
        !['github', 'cloudflare'].includes(receipt.provider.provider) ||
        typeof receipt.provider.resourceId !== 'string' || !receipt.provider.resourceId ||
        typeof receipt.provider.resourceName !== 'string' || !receipt.provider.resourceName) {
      fail('invalid_receipt', 'A terminal receipt records the provider resource identity');
    }
    if (receipt.outcome !== 'deleted') {
      if (!isPlainObject(receipt.output) || !isDigest(receipt.output.digest)) {
        fail('invalid_receipt', 'An applied or reused receipt records an output digest');
      }
    } else if (!isPlainObject(receipt.output) || receipt.output.digest !== null) {
      fail('invalid_receipt', 'A deleted receipt carries no new output digest');
    }
    if (receipt.error) fail('invalid_receipt', 'A terminal receipt cannot carry an error');
    if (receipt.reconcile.required) fail('invalid_receipt', 'A terminal receipt cannot require reconciliation');
  }
  if (receipt.outcome === 'retained') {
    if (!isPlainObject(receipt.provider) || typeof receipt.provider.resourceName !== 'string') {
      fail('invalid_receipt', 'A retained receipt records the retained provider resource');
    }
    if (receipt.error || receipt.reconcile.required) fail('invalid_receipt', 'A retained receipt is terminal');
  }
  if (receipt.outcome === 'failed') {
    if (!isPlainObject(receipt.error) || typeof receipt.error.code !== 'string' ||
        !/^[a-z][a-z0-9_:-]{2,80}$/.test(receipt.error.code) ||
        typeof receipt.error.retryable !== 'boolean') {
      fail('invalid_receipt', 'A failed receipt carries a stable error code and retryable flag');
    }
    if (receipt.output !== null) fail('invalid_receipt', 'A failed receipt cannot claim output');
    if (receipt.reconcile.required) fail('invalid_receipt', 'A failed receipt is known, not ambiguous');
  }
  if (receipt.outcome === 'unknown') {
    if (!receipt.reconcile.required || typeof receipt.reconcile.reason !== 'string' ||
        receipt.reconcile.reason.length < 4) {
      fail('unresolved_receipt', 'An unknown outcome must demand reconciliation with a reason');
    }
    if (receipt.output !== null) fail('invalid_receipt', 'An unknown outcome cannot claim output');
    if (receipt.error !== null) fail('invalid_receipt', 'An unknown outcome is not a provider failure');
  }
  if (receipt.output && receipt.output.revision !== null &&
      (typeof receipt.output.revision !== 'string' || !REVISION.test(receipt.output.revision))) {
    fail('invalid_receipt', 'output.revision is invalid');
  }
  if (receipt.provider && !['github', 'cloudflare'].includes(receipt.provider.provider)) {
    fail('invalid_receipt', 'Unknown provider in receipt');
  }
  if (receipt.provider && typeof receipt.provider.resourceId !== 'string') {
    fail('invalid_receipt', 'provider.resourceId is invalid');
  }
  if (receipt.provider && (typeof receipt.provider.resourceId !== 'string' ||
      !OPAQUE.test(receipt.provider.resourceId))) {
    fail('invalid_receipt', 'provider.resourceId contains unsafe characters');
  }
  if (receipt.provider && (typeof receipt.provider.resourceName !== 'string' ||
      !OPAQUE.test(receipt.provider.resourceName))) {
    fail('invalid_receipt', 'provider.resourceName contains unsafe characters');
  }

  if (manifest) {
    if (receipt.service !== manifest.service) fail('receipt_gate_changed', 'Receipt service differs from the manifest');
    if (!sameFence(fence, manifest.fence)) fail('receipt_fence_mismatch', 'Receipt belongs to another tenant');
    const service = getService(manifest.service);
    const descriptor = service.resources.find(resource => resource.key === receipt.resourceKey);
    if (!descriptor) fail('unknown_receipt_resource', 'Receipt names an unknown resource');
    const operation = expectedOperation(manifest, descriptor);
    if (receipt.operationId !== operation) {
      fail('receipt_operation_mismatch', 'Receipt operation does not match the approved operation');
    }
    if (operation) getOperation(operation);
    const identity = identityFor(manifest, baseManifest, descriptor);
    if (identity) {
      if (identity.identityDigest !== receipt.identityDigest ||
          identity.idempotencyKey !== receipt.idempotencyKey ||
          identity.providerName !== receipt.provider?.resourceName) {
        fail('receipt_identity_mismatch', 'Receipt does not match the deterministic resource identity');
      }
      if (receipt.provider && receipt.provider.provider !== descriptor.provider) {
        fail('receipt_identity_mismatch', 'Receipt provider differs from the resource provider');
      }
    }
  }
  assertNoCredentialMaterial(receipt, '$receipt');
  return deepFreeze({
    ...receipt,
    fence
  });
}

function receiptOrder(a, b) {
  if (a.startedAt !== b.startedAt) return a.startedAt - b.startedAt;
  if (a.attempt !== b.attempt) return a.attempt - b.attempt;
  return a.receiptId.localeCompare(b.receiptId);
}

export function verifyReceiptChain({
  manifest, approval, receipts, baseManifest, now = Math.floor(Date.now() / 1000)
} = {}) {
  const normalized = validateManifest(manifest);
  if (!Number.isSafeInteger(now) || now < 1) fail('invalid_receipt_time', 'now must be an epoch second');
  if (!Array.isArray(receipts)) fail('invalid_receipts', 'receipts must be an array');
  const encodedManifest = digestOf(normalized);
  if (approval?.manifestDigest !== encodedManifest) {
    fail('receipt_gate_changed', 'The approval does not match this manifest');
  }
  const service = getService(normalized.service);
  const graph = buildResourceGraph(normalized);
  const codes = [];
  const normalizedReceipts = [];
  const acceptedDigests = new Set([approval.approvalDigest]);
  if (normalized.kind === 'uninstall' && normalized.base?.approvalDigest) {
    acceptedDigests.add(normalized.base.approvalDigest);
  }

  receipts.forEach((receipt, index) => {
    try {
      normalizedReceipts.push(validateReceipt(receipt, { manifest: normalized, baseManifest }));
    } catch (error) {
      codes.push(Object.freeze({
        code: error.code ?? 'invalid_receipt',
        detail: 'receipt[' + index + ']: ' + error.message
      }));
    }
  });
  normalizedReceipts.sort(receiptOrder);
  const seenReceiptIds = new Set();
  for (const receipt of normalizedReceipts) {
    if (seenReceiptIds.has(receipt.receiptId)) {
      codes.push(Object.freeze({ code: 'duplicate_receipt_id', detail: receipt.receiptId }));
    }
    seenReceiptIds.add(receipt.receiptId);
  }

  const byResource = new Map();
  for (const receipt of normalizedReceipts) {
    if (!acceptedDigests.has(receipt.approvalDigest)) {
      codes.push(Object.freeze({
        code: 'receipt_gate_changed',
        detail: receipt.resourceKey + ': receipt belongs to an earlier approval'
      }));
      continue;
    }
    if (receipt.startedAt > now) {
      codes.push(Object.freeze({ code: 'receipt_time_invalid', detail: receipt.resourceKey }));
      continue;
    }
    if (!byResource.has(receipt.resourceKey)) byResource.set(receipt.resourceKey, []);
    byResource.get(receipt.resourceKey).push(receipt);
  }

  const resources = {};
  for (const key of graph.order) {
    const descriptor = service.resources.find(resource => resource.key === key);
    const entry = normalized.resources.find(resource => resource.key === key);
    if (descriptor.manual) {
      resources[key] = Object.freeze({
        state: normalized.kind === 'uninstall' ? 'manual' : 'manual',
        receipts: Object.freeze([]),
        providerName: null,
        unknown: false,
        retryable: false
      });
      continue;
    }
    if (normalized.kind === 'uninstall' && entry.disposition === 'retain') {
      resources[key] = Object.freeze({
        state: 'retained', receipts: Object.freeze([]), providerName: null,
        unknown: false, retryable: false
      });
      continue;
    }
    if (normalized.kind === 'uninstall' && entry.disposition === 'cascade') {
      resources[key] = Object.freeze({
        state: 'cascade', receipts: Object.freeze([]), providerName: null,
        unknown: false, retryable: false
      });
      continue;
    }

    const list = byResource.get(key) ?? [];
    const terminal = list.filter(receipt =>
      ['applied', 'reused', 'deleted', 'retained'].includes(receipt.outcome));
    if (terminal.length > 1) {
      codes.push(Object.freeze({ code: 'duplicate_application', detail: key }));
    }
    const unknown = list.filter(receipt => receipt.outcome === 'unknown');
    const failed = list.filter(receipt => receipt.outcome === 'failed');
    const latest = list.at(-1);
    let state;
    if (unknown.length) state = 'unknown';
    else if (latest?.outcome === 'failed') state = 'failed';
    else if (terminal.length) state = terminal.at(-1).outcome;
    else if (list.length) state = 'partial';
    else state = 'pending';

    const attempts = list.map(receipt => receipt.attempt);
    if (new Set(attempts).size !== attempts.length) {
      codes.push(Object.freeze({ code: 'duplicate_attempt', detail: key }));
    }
    if (unknown.length && latest && !['unknown', 'deleted', 'retained'].includes(latest.outcome)) {
      codes.push(Object.freeze({ code: 'unresolved_unknown', detail: key }));
    }
    if (list.some(receipt => receipt.outcome === 'deleted') &&
        !list.some(receipt => ['applied', 'reused', 'retained'].includes(receipt.outcome))) {
      codes.push(Object.freeze({ code: 'delete_before_apply', detail: key }));
    }

    resources[key] = Object.freeze({
      state,
      receipts: Object.freeze(list.map(receipt => receipt.receiptId)),
      providerName: terminal.at(-1)?.provider?.resourceName ?? latest?.provider?.resourceName ?? null,
      unknown: unknown.length > 0,
      retryable: latest?.outcome === 'failed' && latest.error?.retryable === true
    });
  }

  const required = graph.order.filter(key => {
    const descriptor = service.resources.find(resource => resource.key === key);
    const entry = normalized.resources.find(resource => resource.key === key);
    if (descriptor.manual) return false;
    if (normalized.kind === 'uninstall' && ['retain', 'manual', 'cascade'].includes(entry.disposition)) return false;
    return true;
  });
  const completeStates = normalized.kind === 'uninstall'
    ? ['deleted']
    : ['applied', 'reused'];
  const resumeFrom = required.filter(key => !completeStates.includes(resources[key].state));
  const requiresReconciliation = required.filter(key => resources[key].unknown);
  const complete = resumeFrom.length === 0 && requiresReconciliation.length === 0;

  return deepFreeze({
    v: RECEIPT_VERSION,
    service: normalized.service,
    decision: normalized.kind,
    ok: codes.length === 0,
    complete,
    codes: Object.freeze(codes),
    resources: Object.freeze(resources),
    resumeFrom: Object.freeze(resumeFrom),
    requiresReconciliation: Object.freeze(requiresReconciliation),
    nextActions: Object.freeze(required.map(key => Object.freeze({
      resourceKey: key,
      action: requiresReconciliation.includes(key) ? 'reconcile'
        : resources[key].state === 'failed' ? 'resume'
          : resources[key].state === 'unknown' ? 'reconcile'
            : completeStates.includes(resources[key].state) ? 'none' : 'apply'
    }))),
    receiptCount: normalizedReceipts.length
  });
}

export const RECEIPT_ENVELOPE_KEYS = RECEIPT_KEYS;
