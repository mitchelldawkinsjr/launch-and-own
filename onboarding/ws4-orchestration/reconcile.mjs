// Reconciliation of ambiguous provider responses.
//
// A provider write that times out, drops its connection or returns something
// unreadable is recorded as `unknown` (WS2 §10) — including the in-flight
// receipt the engine persists before every adapter call, which is how an
// interrupted process leaves an honest reconcilable state behind. An unknown
// outcome stops the next write until it is reconciled. Reconciliation is a
// read, never a guess: the adapter's `observe` reads the resource back, and
// the ambiguous receipt is resolved in place — same receipt id, same attempt,
// same identity — with the observed truth.
//
// The direction comes from the WS2 operation registry, never from input, and
// the observed evidence must match the exact expected resource and the
// approved effect:
//
//   create attempt
//     absent           → the write did not land: `failed`, retryable
//                        (`provider_write_absent`).
//     found, the exact
//     deterministic
//     name, and an
//     output digest   → `applied` with the observed provider identity and
//                       output. Preflight confirmed the target absent, so a
//                       found resource with this deterministic name and a
//                       readable state is this job's write.
//     found without a
//     readable output → nothing is resolved. The observation cannot prove
//                      the exact expected state, so no digest is manufactured
//                      from the provider identity.
//
//   mutate attempt
//     absent           → `failed`, retryable (`provider_write_absent`).
//     found, observed
//     output equal to
//     the last verified
//     state           → the approved change is not in effect: `failed`,
//                       retryable (`provider_write_unchanged`).
//     found, output
//     different from
//     the last verified
//     state           → unresolved (`reconcile_unresolved`). Something changed
//                       the resource, but a mutation target exists before the
//                       attempt, so read-back cannot attribute the change to
//                       this attempt rather than any other writer. The owner
//                       decides; the receipt stays unknown.
//
//   delete attempt
//     found            → the removal did not land: `failed` with
//                        `provider_delete_absent` and `retryable: true`.
//     absent           → the removal landed. The terminal `deleted` receipt
//                        reuses the immutable provider identity the engine
//                        bound to the attempt before dispatch (the validated
//                        application receipt). An ambiguous delete that never
//                        learned its target identity cannot be resolved into a
//                        terminal receipt and is recorded as a non-retryable
//                        `provider_delete_unconfirmed` failure — the job
//                        refuses to claim a deletion it cannot receipt.
//
//   any attempt, observation itself failed
//     Nothing is resolved. The receipt stays `unknown` and the job stays in
//     `reconciling`; the owner sees `reconcile_inconclusive`, never a
//     manufactured outcome.

import { deepFreeze, getOperation, invokeAdapter, validateReceipt, isDigest } from '../../src/ws2-provisioning/index.mjs';
import { adapterContext } from './dispatch.mjs';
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
  manifest, approval, baseManifest, receipt, adapter, observedAt, priorReceipt = null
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
    approval
  });

  if (observation.error) {
    return inconclusiveResult(observation.error.code);
  }

  if (removal) {
    // A delete attempt: `found` means the removal did not land.
    if (observation.found) {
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

  // A create or mutate attempt. Absence is conclusive either way.
  if (!observation.found) {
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
    // Preflight confirmed the create target absent in the fenced namespace;
    // a found resource carrying the deterministic name and a readable state
    // is this job's write.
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
  if (observation.output.digest === priorReceipt.output.digest) {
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
