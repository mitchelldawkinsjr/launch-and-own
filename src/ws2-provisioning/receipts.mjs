// Provisioning receipt schema and chain verification.
//
// One receipt records one adapter attempt for one resource operation: what was
// approved, which identity was attempted, what the provider returned, and
// whether the outcome is known. Receipts are how a retry resumes without making
// duplicates and how an ambiguous provider outcome stops the next write.
//
// A receipt never carries a credential or a provider URL. Provider identity is
// the returned id/name only.

import { digestOf, canonicalJson, isDigest, deepFreeze } from './canonical.mjs';
import { fail } from './errors.mjs';
import {
  validateFence, sameFence, resourceIdentity,
  PROVIDER_RESOURCE_ID, PROVIDER_RESOURCE_NAME
} from './identity.mjs';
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
const REVISION = /^[A-Za-z0-9._:-]{1,128}$/;

function artifactDigestOf(manifest) {
  return manifest.artifact.digest ?? digestOf(manifest.artifact);
}

const isPlainObject = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

function exactKeys(value, expected) {
  return isPlainObject(value) &&
    Object.keys(value).sort().join(',') === [...expected].sort().join(',');
}

function expectedOperation(manifest, descriptor, entry) {
  if (descriptor.manual) return null;
  // A receipt may only name a resource the manifest actually carries. An
  // attempt against an absent resource is outside the approval, never a
  // pending step the chain should wait for.
  if (!entry) return null;
  if (manifest.kind === 'uninstall') {
    if (entry.disposition !== 'delete') return null;
    return descriptor.operations.remove ?? null;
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
      !PROVIDER_RESOURCE_ID.test(receipt.provider.resourceId))) {
    fail('invalid_receipt', 'provider.resourceId contains unsafe characters');
  }
  if (receipt.provider && (typeof receipt.provider.resourceName !== 'string' ||
      !PROVIDER_RESOURCE_NAME.test(receipt.provider.resourceName))) {
    fail('invalid_receipt', 'provider.resourceName contains unsafe characters');
  }

  if (manifest) {
    if (receipt.service !== manifest.service) fail('receipt_gate_changed', 'Receipt service differs from the manifest');
    if (!sameFence(fence, manifest.fence)) fail('receipt_fence_mismatch', 'Receipt belongs to another tenant');
    const service = getService(manifest.service);
    const descriptor = service.resources.find(resource => resource.key === receipt.resourceKey);
    if (!descriptor) fail('unknown_receipt_resource', 'Receipt names an unknown resource');
    const entry = manifest.resources.find(resource => resource.key === receipt.resourceKey);
    // Reject before comparing operation IDs: an optional resource left out of
    // the manifest makes expectedOperation null, and a null operationId would
    // otherwise look like a match and be dropped from the chain without error.
    if (!entry) {
      fail('unknown_receipt_resource', 'Receipt names a resource absent from the manifest');
    }
    const operation = expectedOperation(manifest, descriptor, entry);
    if (receipt.operationId !== operation) {
      fail('receipt_operation_mismatch', 'Receipt operation does not match the approved operation');
    }
    if (operation) getOperation(operation);
    const identity = identityFor(manifest, baseManifest, descriptor);
    if (identity) {
      if (identity.identityDigest !== receipt.identityDigest ||
          identity.idempotencyKey !== receipt.idempotencyKey) {
        fail('receipt_identity_mismatch', 'Receipt does not match the deterministic resource identity');
      }
      // An unknown outcome may legitimately lack a provider identity: the write
      // may have timed out before a response was observed. Its approval, fence,
      // operation and deterministic digests still have to match, and the chain
      // demands reconciliation before any retry.
      if (receipt.provider !== null && identity.providerName !== receipt.provider.resourceName) {
        fail('receipt_identity_mismatch', 'Receipt provider name does not match the deterministic identity');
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

const APPLY_COMPLETE_STATES = Object.freeze(['applied', 'reused']);

function blankState(state) {
  return {
    state,
    receipts: [],
    provider: null,
    providerName: null,
    unknown: state === 'unknown',
    retryable: false
  };
}

function sameParams(a, b) {
  try {
    return canonicalJson(a) === canonicalJson(b);
  } catch {
    return false;
  }
}

function updateTargets(manifest, previousManifest) {
  const targets = new Set();
  if (!previousManifest) return targets;
  for (const entry of manifest.resources) {
    const descriptor = getService(manifest.service).resources
      .find(resource => resource.key === entry.key);
    if (!descriptor || descriptor.manual) continue;
    const previousEntry = previousManifest.resources
      .find(resource => resource.key === entry.key);
    if (!previousEntry || !sameParams(previousEntry.params, entry.params)) targets.add(entry.key);
  }
  return targets;
}

function resolvePhases({ normalized, approval, baseManifest, baseApproval, history }) {
  const phases = [];
  if (history !== undefined) {
    if (!Array.isArray(history)) fail('invalid_history', 'history must be an array of phases');
    for (const [index, entry] of history.entries()) {
      if (!isPlainObject(entry)) fail('invalid_history', 'history[' + index + '] must be an object');
      const keys = Object.keys(entry).sort().join(',');
      if (keys !== 'approval,manifest' && keys !== 'approval,manifest,receipts') {
        fail('invalid_history', 'history[' + index + '] has unexpected fields');
      }
      const manifest = validateManifest(entry.manifest);
      if (manifest.kind === 'uninstall') {
        fail('invalid_history', 'An uninstall is the last phase, never history');
      }
      if (!isPlainObject(entry.approval) || !isDigest(entry.approval.approvalDigest) ||
          entry.approval.manifestDigest !== digestOf(manifest)) {
        fail('receipt_gate_changed', 'history[' + index + '] approval does not match its manifest');
      }
      if (entry.approval.decision !== manifest.kind) {
        fail('receipt_gate_changed',
          'history[' + index + '] approval decision does not match its manifest kind');
      }
      if (entry.receipts !== undefined && !Array.isArray(entry.receipts)) {
        fail('invalid_history', 'history[' + index + '].receipts must be an array');
      }
      phases.push({
        manifest,
        approval: entry.approval,
        receipts: entry.receipts ?? [],
        explicit: entry.receipts !== undefined
      });
    }
    // Every adjacent link is re-derived from the phase before it. A contiguous
    // manifest chain alone proves nothing: an update whose base approval
    // digest matches no preceding approval was never approved on top of that
    // state, and its carried-forward resource state is unverified.
    for (let index = 1; index < phases.length; index += 1) {
      const previous = phases[index - 1];
      const current = phases[index];
      if (current.manifest.base?.manifestDigest !== digestOf(previous.manifest)) {
        fail('base_changed', 'history is not a contiguous manifest chain');
      }
      if (current.manifest.base?.approvalDigest !== previous.approval.approvalDigest) {
        fail('base_changed',
          'history[' + index + '] does not build on the approval before it');
      }
      if (current.manifest.base?.artifactDigest !== artifactDigestOf(previous.manifest)) {
        fail('base_changed',
          'history[' + index + '] does not build on the artifact before it');
      }
      if (current.manifest.service !== previous.manifest.service) {
        fail('base_changed', 'history[' + index + '] changes service');
      }
      if (!sameFence(current.manifest.fence, previous.manifest.fence)) {
        fail('receipt_fence_mismatch', 'history[' + index + '] changes the tenant fence');
      }
    }
    if (normalized.kind !== 'provision') {
      const last = phases.at(-1);
      if (!last || normalized.base?.manifestDigest !== digestOf(last.manifest) ||
          normalized.base?.approvalDigest !== last.approval.approvalDigest) {
        fail('base_changed', 'The current manifest does not build on the supplied history');
      }
      if (normalized.base?.artifactDigest !== artifactDigestOf(last.manifest)) {
        fail('base_changed',
          'The current manifest does not build on the artifact of the supplied history');
      }
      if (normalized.service !== last.manifest.service) {
        fail('base_changed', 'The current manifest changes service');
      }
      if (!sameFence(normalized.fence, last.manifest.fence)) {
        fail('receipt_fence_mismatch', 'The current manifest changes the tenant fence');
      }
    }
    if (baseManifest) {
      const last = phases.at(-1);
      const base = validateManifest(baseManifest);
      if (!last || digestOf(base) !== digestOf(last.manifest)) {
        fail('base_changed', 'The base manifest does not match the supplied history');
      }
      if (baseApproval && (baseApproval.approvalDigest !== last.approval.approvalDigest ||
          baseApproval.manifestDigest !== digestOf(base) || baseApproval.decision !== base.kind)) {
        fail('base_changed', 'The base approval does not match the supplied history');
      }
    }
  } else if (baseManifest) {
    const base = validateManifest(baseManifest);
    if (base.kind === 'uninstall') fail('invalid_history', 'A base cannot be an uninstall manifest');
    if (!baseApproval) fail('base_required', 'A base manifest needs the approval that created it');
    if (baseApproval.manifestDigest !== digestOf(base) ||
        baseApproval.approvalDigest !== normalized.base?.approvalDigest ||
        baseApproval.decision !== base.kind) {
      fail('base_changed', 'The base approval no longer matches');
    }
    if (normalized.service !== base.service) {
      fail('base_changed', 'The manifest chain changes service');
    }
    if (!sameFence(normalized.fence, base.fence)) {
      fail('receipt_fence_mismatch', 'The manifest chain changes the tenant fence');
    }
    if (normalized.base?.manifestDigest !== digestOf(base)) {
      fail('base_changed', 'The base manifest no longer matches');
    }
    if (normalized.base?.artifactDigest !== artifactDigestOf(base)) {
      fail('base_changed', 'The base artifact no longer matches');
    }
    phases.push({ manifest: base, approval: baseApproval, receipts: [], explicit: false });
  }
  phases.push({ manifest: normalized, approval, receipts: [], explicit: false });
  return phases;
}

function analyzePhase({
  manifest, approval, receipts, previousManifest, priorStates, approvalOrder, now
}) {
  const service = getService(manifest.service);
  const graph = buildResourceGraph(manifest);
  const codes = [];
  const normalizedReceipts = [];

  if (!isPlainObject(approval) || approval.manifestDigest !== digestOf(manifest) ||
      !isDigest(approval.approvalDigest)) {
    fail('receipt_gate_changed', 'The approval does not match this manifest');
  }
  if (approval.decision !== manifest.kind) {
    fail('receipt_gate_changed', 'The approval decision does not match this manifest kind');
  }
  if (manifest.kind === 'uninstall' && !previousManifest) {
    fail('base_required', 'An uninstall receipt chain needs the base manifest');
  }

  receipts.forEach((receipt, index) => {
    try {
      normalizedReceipts.push(validateReceipt(receipt, {
        manifest,
        baseManifest: manifest.kind === 'uninstall' ? previousManifest : undefined
      }));
    } catch (error) {
      codes.push(Object.freeze({
        code: error.code ?? 'invalid_receipt',
        detail: 'receipt[' + index + ']: ' + error.message
      }));
    }
  });
  normalizedReceipts.sort((a, b) =>
    approvalOrder.indexOf(a.approvalDigest) - approvalOrder.indexOf(b.approvalDigest) ||
    receiptOrder(a, b));

  const seenReceiptIds = new Set();
  for (const receipt of normalizedReceipts) {
    if (seenReceiptIds.has(receipt.receiptId)) {
      codes.push(Object.freeze({ code: 'duplicate_receipt_id', detail: receipt.receiptId }));
    }
    seenReceiptIds.add(receipt.receiptId);
  }

  const byResource = new Map();
  for (const receipt of normalizedReceipts) {
    if (!approvalOrder.includes(receipt.approvalDigest)) {
      codes.push(Object.freeze({
        code: 'receipt_gate_changed',
        detail: receipt.resourceKey + ': receipt belongs to another approval'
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

  const targets = manifest.kind === 'update' ? updateTargets(manifest, previousManifest) : null;
  if (manifest.kind === 'update' && !previousManifest) {
    codes.push(Object.freeze({
      code: 'base_required',
      detail: 'An update receipt chain needs the manifest it builds on'
    }));
  }

  const states = {};
  for (const key of graph.order) {
    const descriptor = service.resources.find(resource => resource.key === key);
    const entry = manifest.resources.find(resource => resource.key === key);
    if (descriptor.manual) {
      states[key] = blankState('manual');
      continue;
    }
    if (manifest.kind === 'uninstall' && entry.disposition === 'retain') {
      states[key] = blankState('retained');
      continue;
    }
    if (manifest.kind === 'uninstall' && entry.disposition === 'cascade') {
      states[key] = blankState('cascade');
      continue;
    }
    if (manifest.kind === 'update' && targets && !targets.has(key)) {
      // Unchanged resources carry the verified base state under the original
      // approval. The update approval only covers the resources it changed,
      // and the dispatch plan only contains those. A current-phase receipt for
      // an unchanged resource is therefore an attempt outside the approval:
      // it invalidates the chain instead of being silently dropped, so an
      // unresolved outcome there can never look like a valid, complete base.
      const stray = byResource.get(key) ?? [];
      if (stray.length) {
        codes.push(Object.freeze({
          code: 'receipt_outside_update_scope',
          detail: key + ': update attempt outside the changed and added resources'
        }));
      }
      const prior = priorStates.get(key);
      if (prior && APPLY_COMPLETE_STATES.includes(prior.state)) {
        states[key] = { ...prior, carriedForward: true };
      } else {
        states[key] = blankState(prior?.state ?? 'pending');
        codes.push(Object.freeze({
          code: 'carried_state_incomplete',
          detail: key + ': unchanged resource has no verified base state'
        }));
      }
      continue;
    }

    const list = byResource.get(key) ?? [];
    const attempts = list.map(receipt => receipt.approvalDigest + ':' + receipt.attempt);
    if (new Set(attempts).size !== attempts.length) {
      codes.push(Object.freeze({ code: 'duplicate_attempt', detail: key }));
    }
    const unknown = list.filter(receipt => receipt.outcome === 'unknown');
    const latest = list.at(-1);

    if (manifest.kind === 'uninstall') {
      const deleted = list.filter(receipt => receipt.outcome === 'deleted');
      // Terminal outcomes are counted per phase: an earlier application is not
      // a duplicate of today's deletion.
      if (deleted.length > 1) {
        codes.push(Object.freeze({ code: 'duplicate_application', detail: key }));
      }
      const prior = priorStates.get(key);
      const priorApplied = prior && APPLY_COMPLETE_STATES.includes(prior.state);
      if (deleted.length && !priorApplied) {
        codes.push(Object.freeze({ code: 'delete_before_apply', detail: key }));
      }
      const deletion = deleted.at(-1);
      if (deletion && priorApplied &&
          (!deletion.provider || deletion.provider.provider !== prior.provider?.provider ||
           deletion.provider.resourceId !== prior.provider?.resourceId)) {
        codes.push(Object.freeze({ code: 'receipt_resource_mismatch', detail: key }));
      }
      if (unknown.length && latest && !['unknown', 'deleted', 'retained'].includes(latest.outcome)) {
        codes.push(Object.freeze({ code: 'unresolved_unknown', detail: key }));
      }
      let state;
      if (unknown.length) state = 'unknown';
      else if (latest?.outcome === 'failed') state = 'failed';
      else if (deleted.length) state = 'deleted';
      else if (list.length) state = 'partial';
      else state = 'pending';
      const provider = deletion?.provider ?? prior?.provider ?? latest?.provider ?? null;
      states[key] = {
        state,
        receipts: Object.freeze(list.map(receipt => receipt.receiptId)),
        provider,
        providerName: provider?.resourceName ?? null,
        unknown: state === 'unknown',
        retryable: latest?.outcome === 'failed' && latest.error?.retryable === true
      };
      continue;
    }

    const applied = list.filter(receipt => APPLY_COMPLETE_STATES.includes(receipt.outcome));
    if (applied.length > 1) {
      codes.push(Object.freeze({ code: 'duplicate_application', detail: key }));
    }
    if (unknown.length && latest && !['unknown', 'deleted', 'retained'].includes(latest.outcome)) {
      codes.push(Object.freeze({ code: 'unresolved_unknown', detail: key }));
    }
    let state;
    if (unknown.length) state = 'unknown';
    else if (latest?.outcome === 'failed') state = 'failed';
    else if (applied.length) state = applied.at(-1).outcome;
    else if (list.length) state = 'partial';
    else state = 'pending';
    const provider = applied.at(-1)?.provider ?? latest?.provider ?? null;
    states[key] = {
      state,
      receipts: Object.freeze(list.map(receipt => receipt.receiptId)),
      provider,
      providerName: provider?.resourceName ?? null,
      unknown: state === 'unknown',
      retryable: latest?.outcome === 'failed' && latest.error?.retryable === true
    };
  }

  const required = graph.order.filter(key => {
    const descriptor = service.resources.find(resource => resource.key === key);
    const entry = manifest.resources.find(resource => resource.key === key);
    if (descriptor.manual) return false;
    if (manifest.kind === 'uninstall') return entry.disposition === 'delete';
    if (manifest.kind === 'update') return targets?.has(key) === true;
    return true;
  });
  const completeStates = manifest.kind === 'uninstall'
    ? ['deleted']
    : ['applied', 'reused'];
  const requiresReconciliation = required.filter(key => states[key].state === 'unknown');
  const resumeFrom = required.filter(key =>
    !completeStates.includes(states[key].state) && states[key].state !== 'unknown');
  const complete = resumeFrom.length === 0 && requiresReconciliation.length === 0 && codes.length === 0;

  return {
    codes,
    complete,
    states,
    resumeFrom,
    requiresReconciliation,
    nextActions: required.map(key => Object.freeze({
      resourceKey: key,
      action: requiresReconciliation.includes(key) ? 'reconcile'
        : states[key].state === 'failed' ? 'resume'
          : states[key].state === 'unknown' ? 'reconcile'
            : completeStates.includes(states[key].state) ? 'none' : 'apply'
    })),
    receiptCount: normalizedReceipts.length
  };
}

export function verifyReceiptChain({
  manifest, approval, receipts, baseManifest, baseApproval, history, supersededApprovals = {},
  now = Math.floor(Date.now() / 1000)
} = {}) {
  const normalized = validateManifest(manifest);
  if (!Number.isSafeInteger(now) || now < 1) fail('invalid_receipt_time', 'now must be an epoch second');
  if (!Array.isArray(receipts)) fail('invalid_receipts', 'receipts must be an array');
  if (!isPlainObject(approval) || approval.manifestDigest !== digestOf(normalized) ||
      !isDigest(approval.approvalDigest)) {
    fail('receipt_gate_changed', 'The approval does not match this manifest');
  }
  const phases = resolvePhases({ normalized, approval, baseManifest, baseApproval, history });

  // A trusted execution ledger may supply earlier approvals of the same
  // logical phase. Keep the original receipt provenance and attempt numbers.
  const phaseByApproval = new Map();
  const approvalOrderByPhase = new Map();
  for (const phase of phases) {
    const digest = phase.approval.approvalDigest;
    const order = [...(supersededApprovals[digest] ?? []), digest];
    for (const attemptApproval of order) {
      if (!isDigest(attemptApproval) || phaseByApproval.has(attemptApproval)) {
        fail('invalid_history', 'An approval can belong to only one receipt history phase');
      }
      phaseByApproval.set(attemptApproval, phase);
    }
    approvalOrderByPhase.set(phase, order);
  }
  const phaseReceipts = new Map(phases.map(phase => [phase, [...phase.receipts]]));
  const codes = [];
  for (const receipt of receipts) {
    const digest = isPlainObject(receipt) ? receipt.approvalDigest : null;
    const phase = phaseByApproval.get(digest);
    if (!phase) {
      codes.push(Object.freeze({
        code: 'receipt_gate_changed',
        detail: 'receipt belongs to an approval outside this history'
      }));
      continue;
    }
    if (phase.explicit) {
      const known = phase.receipts.some(candidate => candidate === receipt ||
        (candidate?.receiptId && receipt?.receiptId && candidate.receiptId === receipt.receiptId));
      if (known) continue;
    }
    phaseReceipts.get(phase).push(receipt);
  }

  let priorStates = new Map();
  let allComplete = true;
  let receiptCount = 0;
  let final = null;
  let historyComplete = true;
  for (const [index, phase] of phases.entries()) {
    const result = analyzePhase({
      manifest: phase.manifest,
      approval: phase.approval,
      receipts: phaseReceipts.get(phase),
      previousManifest: index > 0 ? phases[index - 1].manifest : null,
      priorStates,
      approvalOrder: approvalOrderByPhase.get(phase),
      now
    });
    codes.push(...result.codes);
    allComplete = allComplete && result.complete;
    if (index < phases.length - 1) historyComplete &&= result.complete;
    receiptCount += result.receiptCount;
    priorStates = new Map(Object.entries(result.states));
    final = result;
  }

  return deepFreeze({
    v: RECEIPT_VERSION,
    service: normalized.service,
    decision: normalized.kind,
    ok: codes.length === 0,
    complete: allComplete && codes.length === 0,
    historyComplete,
    codes: Object.freeze(codes),
    resources: Object.freeze(final.states),
    resumeFrom: Object.freeze(final.resumeFrom),
    requiresReconciliation: Object.freeze(final.requiresReconciliation),
    nextActions: Object.freeze(final.nextActions),
    receiptCount
  });
}

export const RECEIPT_ENVELOPE_KEYS = RECEIPT_KEYS;
