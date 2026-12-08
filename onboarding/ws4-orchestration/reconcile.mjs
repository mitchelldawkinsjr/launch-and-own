// Reconciliation of ambiguous provider responses.
//
// A provider write that times out, drops its connection or returns something
// unreadable is recorded as `unknown` (WS2 §10). An unknown outcome stops the
// next write until it is reconciled. Reconciliation is a read, never a guess:
// the adapter's `observe` reads the resource back, and the ambiguous receipt is
// resolved in place — same receipt id, same attempt, same identity — with the
// observed truth.
//
// The direction comes from the WS2 operation registry, never from input:
//
//   create/mutate attempt
//     found   → the attempt is recorded `applied` with the observed provider
//               identity and output.
//     absent  → the attempt is recorded `failed` with `provider_write_absent`
//               and `retryable: true`: a re-dispatch of the same deterministic
//               identity is safe.
//
//   delete attempt
//     found   → the removal did not land: `failed` with
//               `provider_delete_absent` and `retryable: true`.
//     absent  → the removal landed. The terminal `deleted` receipt reuses the
//               provider identity the ambiguous attempt itself recorded (WS2
//               requires a deleted receipt to name the provider resource, and
//               the live fence had verified that target before the remove). An
//               ambiguous delete that never learned its target identity cannot
//               be resolved into a terminal receipt and is recorded as a
//               non-retryable `provider_delete_unconfirmed` failure — the job
//               refuses to claim a deletion it cannot receipt.
//
//   any attempt, observation itself failed
//     Nothing is resolved. The receipt stays `unknown` and the job stays in
//     `reconciling`; the owner sees `reconcile_inconclusive`, never a
//     manufactured outcome.
//
// If a found observation returns no output digest, the receipt records the
// digest of the observed provider identity: the observation itself is the state
// the attempt ended in, and digesting it is stable and reproducible.

import { deepFreeze, digestOf, getOperation, invokeAdapter, validateReceipt } from '../../src/ws2-provisioning/index.mjs';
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

export async function reconcileUnknownAttempt({
  manifest, approval, baseManifest, receipt, adapter, observedAt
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

  const removal = getOperation(receipt.operationId).effect === 'delete';
  const observation = await invokeAdapter(adapter, {
    method: 'observe',
    context,
    manifest,
    baseManifest,
    approval
  });

  if (observation.error) {
    return deepFreeze({
      v: RECONCILE_VERSION,
      status: 'inconclusive',
      outcome: null,
      code: observation.error.code,
      receipt: null
    });
  }

  if (!removal) {
    if (observation.found) {
      const output = observation.output ?? deepFreeze({
        digest: digestOf(observation.provider),
        revision: null
      });
      return deepFreeze({
        v: RECONCILE_VERSION,
        status: 'resolved',
        outcome: 'applied',
        receipt: resolvedReceipt(receipt, {
          outcome: 'applied',
          provider: observation.provider,
          output,
          error: null,
          reason: 'observation confirmed the write landed'
        }, observedAt)
      });
    }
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
  // `absent` means the removal landed. WS2 requires a deleted receipt to name
  // the provider resource, so the resolution reuses the identity the ambiguous
  // attempt recorded; without one the deletion stays unconfirmed.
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
