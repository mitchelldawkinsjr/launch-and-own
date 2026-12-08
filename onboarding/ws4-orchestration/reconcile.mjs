// Read-back is sufficient to settle only the approved effect. A create
// additionally needs provider evidence linking that effect to this approval
// and idempotency key. An interrupted call needs evidence that it has settled
// before absence can authorize a retry.
import { deepFreeze, getOperation, invokeAdapter, validateReceipt, isDigest } from '../../src/ws2-provisioning/index.mjs';
import { adapterContext } from './dispatch.mjs';
import { expectedOutputDigest } from './published-effect.mjs';
import { fail } from './errors.mjs';

export const RECONCILE_VERSION = 1;

// Build the resolved replacement for an ambiguous receipt. Only the outcome
// becomes known: the receipt id, attempt and identity are carried over
// untouched, the reason moves into `reconcile.reason`, and the envelope is
// checked against the WS2 receipt contract here — a resolution that would
// produce an invalid receipt is refused at the source, not at the store.
function resolvedReceipt(receipt, { outcome, provider, output, error, reason }, observedAt) {
  const resolved = deepFreeze({
    ...receipt,
    outcome,
    provider,
    output,
    error,
    reconcile: { required: false, reason },
    finishedAt: observedAt
  });
  validateReceipt(resolved);
  return resolved;
}

function unresolvedResult(code) {
  return deepFreeze({
    v: RECONCILE_VERSION,
    status: 'unresolved',
    outcome: null,
    code,
    receipt: null
  });
}

function inconclusiveResult(code) {
  return deepFreeze({
    v: RECONCILE_VERSION,
    status: 'inconclusive',
    outcome: null,
    code,
    receipt: null
  });
}

export async function reconcileUnknownAttempt({
  manifest, approval, baseManifest, receipt, adapter, observedAt, priorReceipt = null,
  readAttemptEvidence, repositoryId
} = {}) {
  if (!receipt || receipt.outcome !== 'unknown' || receipt.reconcile?.required !== true) {
    fail('reconcile_not_needed', 'Only an ambiguous (unknown) receipt can be reconciled');
  }
  if (!Number.isSafeInteger(observedAt) || observedAt < receipt.startedAt) {
    fail('invalid_receipt_time', 'An observation happens after the attempt it resolves');
  }
  const context = adapterContext({
    manifest,
    approval,
    resourceKey: receipt.resourceKey,
    baseManifest
  });
  if (context.operationId !== receipt.operationId) {
    fail('receipt_operation_mismatch',
      'The ambiguous receipt names another operation than its resource');
  }
  if (context.identity.identityDigest !== receipt.identityDigest ||
      context.identity.idempotencyKey !== receipt.idempotencyKey) {
    fail('receipt_identity_mismatch', 'The ambiguous receipt does not match its manifest identity');
  }

  const operation = getOperation(receipt.operationId);
  const removal = operation.effect === 'delete';
  const observation = await invokeAdapter(adapter, {
    method: 'observe',
    context,
    manifest,
    baseManifest,
    approval,
    ...(removal && receipt.provider ? { targetProvider: receipt.provider } : {})
  });

  if (observation.error) {
    return inconclusiveResult(observation.error.code);
  }

  let proof = null;
  if (typeof readAttemptEvidence === 'function') {
    const candidate = await readAttemptEvidence({ manifest, context, receipt });
    if (candidate?.settled === true && candidate.attemptId === receipt.receiptId &&
        candidate.approvalDigest === receipt.approvalDigest &&
        candidate.idempotencyKey === receipt.idempotencyKey) {
      proof = candidate;
    }
  }

  if (removal) {
    if (receipt.provider && (!proof || proof.providerResourceId !== receipt.provider.resourceId)) {
      return inconclusiveResult('attempt_settlement_unconfirmed');
    }
    // A delete attempt: `found` means the removal did not land.
    if (observation.found) {
      if (!proof) return inconclusiveResult('attempt_settlement_unconfirmed');
      if (receipt.provider && observation.provider?.resourceId !== receipt.provider.resourceId) {
        return unresolvedResult('reconcile_unresolved');
      }
      return deepFreeze({
        v: RECONCILE_VERSION,
        status: 'resolved',
        outcome: 'failed',
        receipt: resolvedReceipt(receipt, {
          outcome: 'failed',
          provider: null,
          output: null,
          error: { code: 'provider_delete_absent', retryable: true },
          reason: 'observation confirmed the resource is still present'
        }, observedAt)
      });
    }
    // `absent` means the removal landed. WS2 requires a deleted receipt to
    // name the provider resource, so the resolution reuses the identity the
    // engine bound to the attempt before dispatch; without one the deletion
    // stays unconfirmed.
    if (receipt.provider === null) {
      return deepFreeze({
        v: RECONCILE_VERSION,
        status: 'resolved',
        outcome: 'failed',
        receipt: resolvedReceipt(receipt, {
          outcome: 'failed',
          provider: null,
          output: null,
          error: { code: 'provider_delete_unconfirmed', retryable: false },
          reason: 'the resource is absent but the attempt recorded no provider identity'
        }, observedAt)
      });
    }
    return deepFreeze({
      v: RECONCILE_VERSION,
      status: 'resolved',
      outcome: 'deleted',
      receipt: resolvedReceipt(receipt, {
        outcome: 'deleted',
        provider: receipt.provider,
        output: { digest: null, revision: null },
        error: null,
        reason: 'observation confirmed the removal landed'
      }, observedAt)
    });
  }

  // Absence alone can race a provider request that is still pending.
  if (!observation.found) {
    if (!proof) return inconclusiveResult('attempt_settlement_unconfirmed');
    return deepFreeze({
      v: RECONCILE_VERSION,
      status: 'resolved',
      outcome: 'failed',
      receipt: resolvedReceipt(receipt, {
        outcome: 'failed',
        provider: null,
        output: null,
        error: { code: 'provider_write_absent', retryable: true },
        reason: 'observation confirmed the write did not land'
      }, observedAt)
    });
  }

  // The read-back must match the exact expected resource before anything can
  // be concluded from presence.
  if (!observation.provider ||
      observation.provider.resourceName !== context.identity.providerName ||
      (observation.output === null || !isDigest(observation.output?.digest))) {
    return unresolvedResult('reconcile_unresolved');
  }

  if (operation.effect === 'create') {
    const expected = expectedOutputDigest(receipt.operationId, context.params, repositoryId);
    if (!proof || proof.providerResourceId !== observation.provider.resourceId ||
        proof.outputDigest !== observation.output.digest || observation.output.digest !== expected) {
      return unresolvedResult('reconcile_unresolved');
    }
    return deepFreeze({
      v: RECONCILE_VERSION,
      status: 'resolved',
      outcome: 'applied',
      receipt: resolvedReceipt(receipt, {
        outcome: 'applied',
        provider: observation.provider,
        output: observation.output,
        error: null,
        reason: 'observation confirmed the write landed with the expected resource state'
      }, observedAt)
    });
  }

  // A mutation target exists before the attempt, so presence alone cannot
  // attribute the change. The last verified state is the honest dividing
  // line: equal means the approved change is not in effect; different means
  // someone changed it, not provably this attempt.
  if (!priorReceipt || !priorReceipt.output || !isDigest(priorReceipt.output?.digest)) {
    return unresolvedResult('reconcile_unresolved');
  }
  if (observation.provider.resourceId === priorReceipt.provider?.resourceId &&
      observation.output.digest === priorReceipt.output.digest &&
      observation.output.revision === priorReceipt.output.revision) {
    if (!proof) return inconclusiveResult('attempt_settlement_unconfirmed');
    return deepFreeze({
      v: RECONCILE_VERSION,
      status: 'resolved',
      outcome: 'failed',
      receipt: resolvedReceipt(receipt, {
        outcome: 'failed',
        provider: null,
        output: null,
        error: { code: 'provider_write_unchanged', retryable: true },
        reason: 'observation confirmed the approved change is not in effect'
      }, observedAt)
    });
  }
  // The state moved, but a mutation target pre-exists the attempt: read-back
  // cannot distinguish this attempt's change from any other writer's.
  return unresolvedResult('reconcile_unresolved');
}
