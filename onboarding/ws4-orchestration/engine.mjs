// The WS4 provisioning job engine.
//
// One orchestration path for every catalogue service. Each phase — preflight,
// review, authorization, provisioning/integration dispatch and verification —
// is implemented once here and reuses the M0 contracts instead of re-deciding
// them:
//
//   preflight      WS2 `buildPreflightReport` over a fenced capability snapshot
//   review         WS2 approval request + WS3 scope/cost/privacy consent copy
//                  + the redacted mutation-plan preview
//   authorization  WS2 `verifyApproval`, WS3 `assertExecutionIssuable` and
//                  `buildApprovedExecution`; the exact owner-bound plan is
//                  bound to that execution before the approval is consumed
//   dispatch       WS3 `verifyLiveFence` -> `buildWritePermit` (one open permit
//                  per operation) -> WS2 `invokeAdapter` -> one WS2 receipt per
//                  attempt, persisted through the store
//   verification   `verifyReceiptChain` complete + an adapter `observe`
//                  read-back of every plan resource before `live`
//
// Retry, resume and reconciliation are properties of that loop, not separate
// code paths: a resume re-derives the receipt chain and dispatches only what
// the chain still owes; a retryable known failure re-attempts under a fresh
// permit; an ambiguous (`unknown`) outcome blocks every further write until
// `reconcileJob` resolves it through the adapter's `observe`. An adapter call
// that throws — transport drop, evicted worker, or a result the WS2 validator
// refuses — is recorded `unknown`, never `failed`: the provider state is
// genuinely unobserved.
//
// Permit-ledger policy (the seam M0 leaves to this layer, documented here so
// no other stream has to re-decide it): WS3 issues one permit per operation
// while an attempt is unresolved — two open permits for the same execution
// operation are a replay and are refused. A new permit for the same operation
// may be minted only after the previous attempt's receipt records a KNOWN
// failed outcome, and each re-issue is a new attempt number in the receipt
// chain, where WS2's `duplicate_application` guard keeps at most one terminal
// application. A receipt that is still `unknown` blocks re-issue absolutely.
//
// Job phases are WS2 lifecycle states and move only through WS2-checked
// transitions. A provision job seeds at `draft`; an update or uninstall job
// seeds at `live` (its service is live) and moves `live -> updating ->
// provisioning -> pending_deployment -> live` or `live -> uninstalling ->
// uninstalled`. WS2's `reconciling` state cannot return to `uninstalling`, so
// an uninstall job records its reconciliation obligation in the receipt chain
// and `nextAction` while staying in `uninstalling`; the chain blocks further
// writes either way.
//
// The engine holds no authority of its own: the manifest, approval, preflight
// and execution envelopes are passed in on every call and re-bound to the
// checkpoint's digests, so nothing persisted is ever trusted as authority.

import {
  buildPreflightReport,
  canTransition,
  deepFreeze,
  digestOf,
  getService,
  manifestDigest,
  validateManifest,
  verifyApproval,
  verifyReceiptChain,
  invokeAdapter
} from '../../src/ws2-provisioning/index.mjs';
import {
  assertExecutionIssuable,
  assertPermitIssuable,
  buildApprovedExecution,
  buildWritePermit,
  verifyLiveFence
} from '../../src/ws3-security/index.mjs';
import { advanceCheckpoint, newCheckpoint, isJobId, validateCheckpoint } from './checkpoints.mjs';
import { buildMutationPlan, bindMutationPlan, validateMutationPlan, mutationStepFor } from './plans.mjs';
import { assertConsentRecordsReady, buildReviewBundle, consentDigestsOf } from './review.mjs';
import {
  adapterContext,
  attemptNonce,
  attemptReceiptId,
  receiptEnvelope,
  refusalAction
} from './dispatch.mjs';
import { reconcileUnknownAttempt } from './reconcile.mjs';
import { OrchestrationError, fail } from './errors.mjs';

export const ENGINE_VERSION = 1;

const DECISION_SEED_PHASES = Object.freeze({ provision: 'draft', update: 'live', uninstall: 'live' });
const RUNNABLE_FROM = Object.freeze(['queued', 'provisioning', 'uninstalling', 'updating', 'failed']);
const TERMINAL_APPLY = Object.freeze(['applied', 'reused']);
const TERMINAL_UNINSTALL = Object.freeze(['deleted', 'retained', 'manual', 'cascade', 'skipped']);

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function createProvisioningEngine({ registry, store, collectEvidence, now } = {}) {
  if (!registry || typeof registry.adapterFor !== 'function' ||
      typeof registry.assertOperationAllowed !== 'function' ||
      typeof registry.describe !== 'function') {
    fail('invalid_engine', 'A provider registry is required');
  }
  if (!store || typeof store.saveJob !== 'function' || typeof store.appendReceipt !== 'function') {
    fail('invalid_engine', 'A job store is required');
  }
  if (typeof collectEvidence !== 'function') {
    fail('invalid_engine', 'A server-side evidence collector is required');
  }
  if (typeof now !== 'function') {
    fail('invalid_engine', 'A clock function is required');
  }

  const time = () => {
    const value = now();
    if (!Number.isSafeInteger(value) || value < 1) {
      fail('invalid_engine_time', 'The clock must return epoch seconds');
    }
    return value;
  };

  function loadJob(jobId) {
    if (!isJobId(jobId)) fail('job_unknown', 'Unknown job ' + String(jobId));
    const checkpoint = store.readJob(jobId);
    if (!checkpoint) fail('job_unknown', 'Unknown job ' + String(jobId));
    return validateCheckpoint(checkpoint);
  }

  function requireNotExpired(checkpoint, at) {
    if (at >= checkpoint.expiresAt) {
      fail('checkpoint_expired', 'The job checkpoint has expired; it needs a fresh review');
    }
  }

  // Bind every passed envelope to the persisted digests. Nothing stored is
  // authority; the caller re-presents the envelopes and the checkpoint proves
  // they are the same ones.
  function bind(checkpoint, { manifest, preflight, approval, execution, expected }) {
    const normalized = validateManifest(manifest);
    if (digestOf(normalized) !== checkpoint.manifestDigest) {
      fail('checkpoint_binding_mismatch', 'The manifest differs from the one this job reviewed');
    }
    if (preflight && preflight.digest !== checkpoint.capabilityDigest) {
      fail('checkpoint_binding_mismatch', 'The preflight report differs from the approved one');
    }
    if (approval && checkpoint.approvalDigest !== null &&
        approval.approvalDigest !== checkpoint.approvalDigest) {
      fail('checkpoint_binding_mismatch', 'The approval differs from the one this job recorded');
    }
    if (execution && execution.executionId !== checkpoint.executionId) {
      fail('checkpoint_binding_mismatch', 'The execution differs from the one this job started');
    }
    if (expected && checkpoint.executionId !== null &&
        (expected.authorizationEpoch !== checkpoint.sessionFacts.epoch ||
        expected.sessionHash !== checkpoint.sessionFacts.sessionHash)) {
      fail('authorization_binding_mismatch',
        'The session or authorization epoch differs from the approving session');
    }
    return normalized;
  }

  // Persist a refusal code on the checkpoint before rethrowing, so an owner
  // screen shows the honest last state. A session, tenant, grant or evidence
  // refusal moves the job to the WS2 recovery state `needs_reauthorization`;
  // every other refusal keeps its phase and stops for an owner decision.
  function recordRefusal(checkpoint, error, at) {
    if (!checkpoint) throw error;
    try {
      const reauthorize = Boolean(error) && typeof error.code === 'string' &&
        refusalAction(error.code) === 'reauthorize';
      const target = reauthorize && canTransition(checkpoint.phase, 'needs_reauthorization')
        ? 'needs_reauthorization'
        : checkpoint.phase;
      store.saveJob(advanceCheckpoint(checkpoint, {
        to: target, now: at, lastCode: error.code,
        nextAction: reauthorize ? 'reauthorize' : 'owner_decision'
      }));
    } catch {
      // Recording must never mask the original refusal.
    }
    throw error;
  }

  function planFor({ manifest, preflight, baseManifest, currentManifest }) {
    return buildMutationPlan({ manifest, preflight, baseManifest, currentManifest });
  }

  function requirePlanDigest(plan, checkpoint) {
    if (plan.planDigest !== checkpoint.planDigest) {
      fail('plan_changed', 'The mutation plan changed after the owner approved this job');
    }
    return validateMutationPlan(plan);
  }

  // The receipt chain spans the base phase too (update/uninstall), so base
  // receipts are routed in beside the current approval's receipts; the chain
  // itself sorts each receipt to the approval it names.
  function chainFor({ manifest, approval, baseManifest, baseApproval, at }) {
    const receipts = [
      ...(baseApproval ? store.receiptsForApproval(baseApproval.approvalDigest) : []),
      ...store.receiptsForApproval(approval.approvalDigest)
    ];
    return verifyReceiptChain({
      manifest, approval, receipts, baseManifest, baseApproval, now: at
    });
  }

  function stepsFromChain(plan, chain, permitAttempts) {
    return plan.steps.map(step => {
      const state = chain.resources[step.resourceKey];
      const entry = permitAttempts(step.resourceKey, step.operationId);
      return deepFreeze({
        resourceKey: step.resourceKey,
        operationId: step.operationId,
        state: state?.state ?? 'pending',
        attempt: entry?.attempt ?? 0,
        receiptId: state?.receipts?.at(-1) ?? null
      });
    });
  }

  function nextActionForReport(status) {
    if (status === 'ready') return 'authorize';
    if (status === 'needs_manual_step') return 'owner_decision';
    return 'reauthorize';
  }

  // ---------------------------------------------------------------- preflight

  function preflightJob({ jobId, manifest, snapshot } = {}) {
    const at = time();
    const normalized = validateManifest(manifest);
    getService(normalized.service);
    const seed = DECISION_SEED_PHASES[normalized.kind];
    const report = buildPreflightReport({
      manifest: normalized, capabilitySnapshot: snapshot, now: at
    });
    let checkpoint = newCheckpoint({
      jobId,
      service: normalized.service,
      decision: normalized.kind,
      fence: normalized.fence,
      manifest: normalized,
      capabilityDigest: report.digest,
      phase: seed,
      issuedAt: at,
      nextAction: nextActionForReport(report.status)
    });
    if (seed === 'draft' && ['ready', 'needs_manual_step'].includes(report.status)) {
      checkpoint = advanceCheckpoint(checkpoint, { to: 'preflight_ready', now: at });
    }
    store.saveJob(checkpoint);
    return deepFreeze({ checkpoint, report });
  }

  // ------------------------------------------------------------------- review

  function reviewJob({
    jobId, manifest, preflight, approvalId, consent, baseManifest, currentManifest,
    lifetimeSeconds
  } = {}) {
    const at = time();
    let checkpoint = loadJob(jobId);
    requireNotExpired(checkpoint, at);
    const normalized = bind(checkpoint, { manifest, preflight });
    const expectedPhase = normalized.kind === 'provision' ? 'preflight_ready' : 'live';
    if (checkpoint.phase !== expectedPhase) {
      fail('phase_mismatch', 'The job is not awaiting a review (phase ' + checkpoint.phase + ')');
    }
    const digests = consentDigestsOf(consent);
    const plan = planFor({ manifest: normalized, preflight, baseManifest, currentManifest });
    const bundle = buildReviewBundle({
      manifest: normalized, preflight, plan, consent, approvalId, issuedAt: at,
      baseManifest, ...(lifetimeSeconds ? { lifetimeSeconds } : {})
    });
    checkpoint = advanceCheckpoint(checkpoint, {
      to: normalized.kind === 'provision' ? 'awaiting_approval' : 'live',
      now: at,
      nextAction: 'await_approval',
      planDigest: plan.planDigest,
      consentDigests: digests
    });
    store.saveJob(checkpoint);
    return deepFreeze({ checkpoint, bundle, plan });
  }

  // ----------------------------------------------------------- authorization

  function authorizeJob({
    jobId, manifest, preflight, approval, expected, consent,
    baseManifest, currentManifest
  } = {}) {
    const at = time();
    let checkpoint = loadJob(jobId);
    requireNotExpired(checkpoint, at);
    try {
      // The approval and session are not bound here: at authorization time
      // they are the NEW ones being recorded. bind() compares them against
      // the recorded digests on run/verify/reconcile, where a stale approval
      // or a changed session must be refused.
      bind(checkpoint, { manifest, preflight });
      const normalized = validateManifest(manifest);
      const reauthorizing = checkpoint.phase === 'needs_reauthorization';
      if (normalized.kind === 'provision' &&
          !['awaiting_approval', 'needs_reauthorization'].includes(checkpoint.phase)) {
        fail('phase_mismatch', 'The job is not awaiting an owner decision');
      }
      if (normalized.kind !== 'provision' &&
          !['live', 'needs_reauthorization'].includes(checkpoint.phase)) {
        fail('phase_mismatch', 'Only a live service can be updated or uninstalled');
      }
      if (consent) {
        assertConsentRecordsReady(consent);
        const digests = consentDigestsOf(consent);
        if (digests.scope !== checkpoint.consentDigests.scope ||
            digests.cost !== checkpoint.consentDigests.cost ||
            digests.privacy !== checkpoint.consentDigests.privacy) {
          fail('consent_changed', 'The consent records differ from the ones the owner reviewed');
        }
      } else if (checkpoint.consentDigests.scope === null) {
        fail('consent_required', 'This job never completed a review; there is nothing to authorize');
      }

      const verified = verifyApproval({
        approval, manifest: normalized, preflight, now: at,
        consumedApprovalIds: store.consumedApprovals(), baseManifest
      });
      if (!verified.ok) {
        fail(verified.code, 'The owner approval was refused: ' + verified.code,
          { code: verified.code, detail: verified.detail });
      }
      assertExecutionIssuable({
        approval, consumedApprovalIds: store.consumedApprovals()
      });
      const execution = buildApprovedExecution({
        approval, manifest: normalized, preflight, baseManifest, now: at
      });

      // Bind the exact plan to the execution and prove it is the plan the
      // owner reviewed, before the approval is consumed. On a re-authorization
      // this is also what pins the new execution to the same owner-approved
      // write set as the dead one.
      const plan = planFor({ manifest: normalized, preflight, baseManifest, currentManifest });
      const binding = bindMutationPlan(plan, { approval, execution });
      requirePlanDigest(plan, checkpoint);

      store.consumeApproval(approval.approvalId);
      store.recordExecution(execution, {
        approval, manifest: normalized, preflight, baseManifest, now: at
      });

      const authorized = deepFreeze({
        approvalDigest: approval.approvalDigest,
        executionId: execution.executionId,
        sessionFacts: {
          epoch: expected.authorizationEpoch,
          sessionHash: expected.sessionHash
        },
        steps: plan.steps.map(step => deepFreeze({
          resourceKey: step.resourceKey,
          operationId: step.operationId,
          state: 'pending',
          attempt: 0,
          receiptId: null
        }))
      });

      // Phase routing follows the WS2 machine exactly: a provision decision
      // moves awaiting_approval -> approved -> queued; an update or uninstall
      // decision starts from a live service and moves live -> updating /
      // live -> uninstalling (the `approved` review state is only reachable
      // from `awaiting_approval`). A re-authorization recovers through the
      // WS2 recovery arcs: needs_reauthorization -> awaiting_approval ->
      // approved -> queued, or directly back to uninstalling.
      if (reauthorizing) {
        if (normalized.kind === 'uninstall') {
          checkpoint = advanceCheckpoint(checkpoint, {
            to: 'uninstalling', now: at, nextAction: 'apply', ...authorized
          });
        } else {
          checkpoint = advanceCheckpoint(checkpoint, { to: 'awaiting_approval', now: at });
          checkpoint = advanceCheckpoint(checkpoint, {
            to: 'approved', now: at, nextAction: 'apply', ...authorized
          });
          checkpoint = advanceCheckpoint(checkpoint, { to: 'queued', now: at, nextAction: 'apply' });
        }
      } else if (normalized.kind === 'provision') {
        checkpoint = advanceCheckpoint(checkpoint, {
          to: 'approved', now: at, nextAction: 'apply', ...authorized
        });
        checkpoint = advanceCheckpoint(checkpoint, { to: 'queued', now: at, nextAction: 'apply' });
      } else {
        checkpoint = advanceCheckpoint(checkpoint, {
          to: normalized.kind === 'update' ? 'updating' : 'uninstalling',
          now: at, nextAction: 'apply', ...authorized
        });
      }
      store.saveJob(checkpoint);
      return deepFreeze({ checkpoint, execution, plan, binding, reauthorizing });
    } catch (error) {
      recordRefusal(checkpoint, error, at);
    }
  }

  // ---------------------------------------------------------------- dispatch

  async function runJob({
    jobId, manifest, preflight, approval, execution, expected,
    baseManifest, baseApproval, currentManifest, stopAfter = null
  } = {}) {
    const at = time();
    let checkpoint = loadJob(jobId);
    requireNotExpired(checkpoint, at);
    try {
      bind(checkpoint, { manifest, preflight, approval, execution, expected });
      const normalized = validateManifest(manifest);
      if (checkpoint.executionId === null) {
        fail('job_not_authorized', 'The job has no approved execution to run');
      }
      if (checkpoint.phase === 'reconciling') {
        fail('reconcile_required', 'The job owes a reconciliation before any further write');
      }
      if (!RUNNABLE_FROM.includes(checkpoint.phase)) {
        fail('job_not_runnable', 'The job is not runnable from phase ' + checkpoint.phase);
      }
      const plan = requirePlanDigest(
        planFor({ manifest: normalized, preflight, baseManifest, currentManifest }), checkpoint);

      const startPhase = normalized.kind === 'uninstall' ? 'uninstalling' : 'provisioning';
      if (checkpoint.phase !== startPhase) {
        checkpoint = advanceCheckpoint(checkpoint, {
          to: startPhase, now: at, nextAction: 'apply', lastCode: null
        });
      }

      const permitKey = step =>
        execution.executionId + ':' + step.resourceKey + ':' + step.operationId;
      const permitAttempts = (resourceKey, operationId) =>
        store.permitEntry(execution.executionId + ':' + resourceKey + ':' + operationId);

      const dispatch = async (step, chain) => {
        const state = chain.resources[step.resourceKey];
        if (state && (TERMINAL_APPLY.includes(state.state) ||
            TERMINAL_UNINSTALL.includes(state.state))) {
          return { skipped: true };
        }
        if (state?.state === 'unknown') {
          return { blocked: 'reconcile' };
        }
        if (state?.state === 'failed' && !state.retryable) {
          return { blocked: 'not_retryable' };
        }
        const entry = permitAttempts(step.resourceKey, step.operationId);
        if (entry && !entry.receiptId) {
          fail('permit_already_issued',
            'An attempt for ' + step.resourceKey + ' is still open; this is a replay, not a retry');
        }
        const attempt = entry ? entry.attempt + 1 : 1;

        const evidence = await collectEvidence({
          manifest: normalized, baseManifest,
          resourceKey: step.resourceKey, operationId: step.operationId, at
        });
        const authorization = verifyLiveFence({
          manifest: normalized, baseManifest, approval, expected, live: evidence,
          resourceKey: step.resourceKey, operationId: step.operationId, now: at
        });
        if (!authorization.ok) {
          fail(authorization.code,
            'The live tenant fence was refused: ' + authorization.code,
            { code: authorization.code, detail: authorization.detail });
        }

        const adapter = registry.adapterFor(step.provider);
        registry.assertOperationAllowed(step.provider, step.operationId);
        assertPermitIssuable({
          execution, resourceKey: step.resourceKey, operationId: step.operationId,
          issuedPermitKeys: store.openPermitKeys()
        });
        const permit = buildWritePermit({
          manifest: normalized, approval, preflight, execution,
          live: evidence, expected, resourceKey: step.resourceKey,
          operationId: step.operationId,
          nonce: attemptNonce({
            executionId: execution.executionId, resourceKey: step.resourceKey,
            operationId: step.operationId, attempt
          }),
          now: at, baseManifest
        });
        store.issuePermit({ key: permitKey(step), permit, attempt });
        store.consumePermitId(permit.permitId);

        const context = adapterContext({
          manifest: normalized, approval, resourceKey: step.resourceKey, baseManifest
        });
        const startedAt = time();
        let result;
        let ambiguousReason = null;
        try {
          result = await invokeAdapter(adapter, {
            method: normalized.kind === 'uninstall' ? 'remove' : 'apply',
            context, manifest: normalized, baseManifest, approval
          });
        } catch (error) {
          // A transport failure (dropped connection, evicted worker) or a
          // result the WS2 validator refuses leaves the provider state
          // genuinely unknown. Record `unknown`, never `failed`: the chain
          // then blocks the next write until reconciliation observes truth.
          ambiguousReason = error && typeof error.code === 'string'
            ? 'the provider response was not observed: ' + error.code
            : null;
          result = deepFreeze({ outcome: 'unknown', provider: null, output: null, error: null });
        }
        const finishedAt = time();
        const receipt = receiptEnvelope({
          manifest: normalized, approval,
          resourceKey: step.resourceKey, operationId: step.operationId,
          identityDigest: step.identityDigest, idempotencyKey: step.idempotencyKey,
          receiptId: attemptReceiptId({
            executionId: execution.executionId, resourceKey: step.resourceKey,
            operationId: step.operationId, attempt
          }),
          attempt, result, startedAt, finishedAt, ambiguousReason
        });
        store.appendReceipt(receipt, { manifest: normalized, baseManifest });
        store.completePermitAttempt({
          key: permitKey(step), receiptId: receipt.receiptId, outcome: receipt.outcome
        });
        return { receipt, attempt };
      };

      const dispatched = [];
      let chain = chainFor({ manifest: normalized, approval, baseManifest, baseApproval, at });
      if (!chain.ok) {
        fail('receipt_chain_invalid',
          'The recorded receipts do not validate: ' + (chain.codes[0]?.code ?? 'unknown'),
          { codes: chain.codes });
      }
      if (chain.requiresReconciliation.length) {
        checkpoint = advanceCheckpoint(checkpoint, {
          to: normalized.kind === 'uninstall' ? 'uninstalling' : 'reconciling',
          now: at, lastCode: 'reconcile_required', nextAction: 'reconcile',
          steps: stepsFromChain(plan, chain, permitAttempts)
        });
        store.saveJob(checkpoint);
        return deepFreeze({ checkpoint, chain, dispatched: [], blocked: 'reconcile' });
      }

      const blockedAt = (blocked, lastCode, nextAction) => {
        checkpoint = advanceCheckpoint(checkpoint, {
          to: blocked, now: time(), lastCode, nextAction,
          steps: stepsFromChain(plan, chain, permitAttempts)
        });
        store.saveJob(checkpoint);
        return deepFreeze({ checkpoint, chain, dispatched, blocked });
      };

      for (const step of plan.steps) {
        const outcome = await dispatch(step, chain);
        if (outcome.skipped) continue;
        if (outcome.blocked) {
          if (outcome.blocked === 'reconcile') {
            return blockedAt(
              normalized.kind === 'uninstall' ? 'uninstalling' : 'reconciling',
              'reconcile_required', 'reconcile');
          }
          return blockedAt('failed', 'step_not_retryable', 'owner_decision');
        }

        const { receipt, attempt } = outcome;
        checkpoint = advanceCheckpoint(checkpoint, {
          to: startPhase, now: receipt.finishedAt, nextAction: 'apply',
          steps: checkpoint.steps.map(existing =>
            existing.resourceKey === step.resourceKey
              ? deepFreeze({
                resourceKey: step.resourceKey,
                operationId: step.operationId,
                state: receipt.outcome,
                attempt,
                receiptId: receipt.receiptId
              })
              : existing)
        });
        store.saveJob(checkpoint);
        dispatched.push(step.resourceKey);

        if (receipt.outcome === 'unknown') {
          return blockedAt(
            normalized.kind === 'uninstall' ? 'uninstalling' : 'reconciling',
            'reconcile_required', 'reconcile');
        }
        if (receipt.outcome === 'failed') {
          return blockedAt('failed',
            receipt.error?.code ?? 'provider_write_failed',
            receipt.error?.retryable === true ? 'resume' : 'owner_decision');
        }

        chain = chainFor({
          manifest: normalized, approval, baseManifest, baseApproval, at: receipt.finishedAt
        });
        if (!chain.ok) {
          fail('receipt_chain_invalid',
            'The recorded receipts do not validate: ' + (chain.codes[0]?.code ?? 'unknown'),
            { codes: chain.codes });
        }

        if (stopAfter !== null && dispatched.length >= stopAfter) {
          checkpoint = advanceCheckpoint(checkpoint, {
            to: startPhase, now: time(), nextAction: 'resume'
          });
          store.saveJob(checkpoint);
          return deepFreeze({ checkpoint, chain, dispatched, stopped: true });
        }
      }

      // The completion phase is only honest when the chain itself is
      // complete: an update whose base receipts are absent, or a resource
      // whose terminal outcome never landed, refuses instead of "finishing".
      if (!chain.complete) {
        fail('receipt_chain_incomplete',
          'The receipt chain is not complete enough to finish this job',
          { codes: chain.codes, resumeFrom: chain.resumeFrom });
      }

      const completePhase = normalized.kind === 'uninstall' ? 'uninstalled' : 'pending_deployment';
      checkpoint = advanceCheckpoint(checkpoint, {
        to: completePhase, now: time(),
        nextAction: normalized.kind === 'uninstall' ? 'none' : 'verify',
        lastCode: null,
        steps: stepsFromChain(plan, chain, permitAttempts)
      });
      store.saveJob(checkpoint);
      return deepFreeze({ checkpoint, chain, dispatched });
    } catch (error) {
      recordRefusal(checkpoint, error, time());
    }
  }

  // A resume is a run: the same loop, the same chain-driven skips. The name
  // exists so callers and logs say what they mean.
  function resumeJob(input) {
    return runJob(input);
  }

  // ------------------------------------------------------------ reconcile

  async function reconcileJob({
    jobId, manifest, preflight, approval, baseManifest, baseApproval, currentManifest
  } = {}) {
    const at = time();
    let checkpoint = loadJob(jobId);
    requireNotExpired(checkpoint, at);
    try {
      bind(checkpoint, { manifest, preflight, approval });
      const normalized = validateManifest(manifest);
      if (checkpoint.phase !== 'reconciling' && checkpoint.phase !== 'uninstalling') {
        fail('reconcile_not_needed', 'The job is not reconciling (phase ' + checkpoint.phase + ')');
      }
      const chain = chainFor({ manifest: normalized, approval, baseManifest, baseApproval, at });
      if (!chain.requiresReconciliation.length) {
        fail('reconcile_not_needed', 'No recorded outcome is ambiguous');
      }
      const plan = requirePlanDigest(
        planFor({ manifest: normalized, preflight, baseManifest, currentManifest }), checkpoint);

      // Reconciliation is a read-back; it never dispatches a write, so no
      // permit and no live fence are involved.
      const resolved = [];
      const inconclusive = [];
      for (const key of chain.requiresReconciliation) {
        const step = mutationStepFor(plan, key);
        if (!step) fail('reconcile_step_unknown', 'No plan step for the ambiguous resource ' + key);
        const receipts = store.receiptsForApproval(approval.approvalDigest)
          .filter(receipt => receipt.resourceKey === key && receipt.outcome === 'unknown');
        const receipt = receipts.at(-1);
        if (!receipt) fail('reconcile_not_needed', 'No ambiguous receipt for ' + key);
        const adapter = registry.adapterFor(step.provider);
        const outcome = await reconcileUnknownAttempt({
          manifest: normalized, approval, baseManifest, receipt, adapter, observedAt: time()
        });
        if (outcome.status === 'resolved') {
          store.resolveReceipt(outcome.receipt, { manifest: normalized, baseManifest });
          resolved.push(key);
        } else {
          inconclusive.push(key);
        }
      }
      if (inconclusive.length) {
        checkpoint = advanceCheckpoint(checkpoint, {
          to: checkpoint.phase, now: time(),
          lastCode: 'reconcile_inconclusive', nextAction: 'reconcile'
        });
        store.saveJob(checkpoint);
        return deepFreeze({ checkpoint, resolved, inconclusive });
      }
      const resumePhase = normalized.kind === 'uninstall' ? 'uninstalling' : 'provisioning';
      checkpoint = advanceCheckpoint(checkpoint, {
        to: resumePhase, now: time(), lastCode: null, nextAction: 'resume'
      });
      store.saveJob(checkpoint);
      return deepFreeze({ checkpoint, resolved, inconclusive });
    } catch (error) {
      recordRefusal(checkpoint, error, time());
    }
  }

  // ----------------------------------------------------------- verification

  async function verifyJob({
    jobId, manifest, preflight, approval, baseManifest, baseApproval, currentManifest
  } = {}) {
    const at = time();
    let checkpoint = loadJob(jobId);
    requireNotExpired(checkpoint, at);
    try {
      bind(checkpoint, { manifest, preflight, approval });
      const normalized = validateManifest(manifest);
      if (checkpoint.phase !== 'pending_deployment') {
        fail('phase_mismatch',
          'Only a job with every write applied can be verified (phase ' + checkpoint.phase + ')');
      }
      const chain = chainFor({ manifest: normalized, approval, baseManifest, baseApproval, at });
      if (!chain.complete) {
        fail('receipt_chain_incomplete', 'The receipt chain is not complete enough to verify');
      }
      const plan = requirePlanDigest(
        planFor({ manifest: normalized, preflight, baseManifest, currentManifest }), checkpoint);

      const observations = [];
      for (const step of plan.steps) {
        const adapter = registry.adapterFor(step.provider);
        const context = adapterContext({
          manifest: normalized, approval, resourceKey: step.resourceKey, baseManifest
        });
        const observation = await invokeAdapter(adapter, {
          method: 'observe', context, manifest: normalized, baseManifest, approval
        });
        if (observation.error) {
          checkpoint = advanceCheckpoint(checkpoint, {
            to: 'pending_deployment', now: time(),
            lastCode: 'verification_inconclusive', nextAction: 'verify'
          });
          store.saveJob(checkpoint);
          return deepFreeze({
            checkpoint, verified: false, code: 'verification_inconclusive', observations
          });
        }
        if (!observation.found) {
          // The public result was not observed: the job fails honestly
          // instead of claiming live.
          const error = new OrchestrationError('verification_not_observed',
            'The provider reports ' + step.resourceKey + ' was not created by this job',
            { resourceKey: step.resourceKey });
          checkpoint = advanceCheckpoint(checkpoint, {
            to: 'failed', now: time(),
            lastCode: 'verification_not_observed', nextAction: 'owner_decision'
          });
          store.saveJob(checkpoint);
          throw error;
        }
        observations.push(deepFreeze({ resourceKey: step.resourceKey, found: true }));
      }
      checkpoint = advanceCheckpoint(checkpoint, {
        to: 'live', now: time(), nextAction: 'none', lastCode: null
      });
      store.saveJob(checkpoint);
      return deepFreeze({ checkpoint, verified: true, observations });
    } catch (error) {
      recordRefusal(checkpoint, error, time());
    }
  }

  return deepFreeze({
    v: ENGINE_VERSION,
    preflightJob,
    reviewJob,
    authorizeJob,
    runJob,
    resumeJob,
    reconcileJob,
    verifyJob,
    readJob: jobId => store.readJob(jobId)
  });
}
