// The WS4 provisioning job engine.
//
// One orchestration path for every catalogue service. Each phase — preflight,
// review, authorization, provisioning/integration dispatch and verification —
// is implemented once here and reuses the M0 contracts instead of re-deciding
// them:
//
//   preflight      WS2 `buildPreflightReport` over a fenced capability snapshot
//   review         WS2 approval request + WS3 scope/cost/privacy consent copy
//                  bound to the reviewed manifest + the redacted plan preview;
//                  the exact approval envelope the owner decided on is
//                  returned and its linkage persisted on the checkpoint
//   authorization  WS2 `verifyApproval`, WS3 `assertExecutionIssuable` and
//                  `buildApprovedExecution`; the presented envelope must be
//                  the one the recorded review built, the consent must be
//                  WS3-derived for this manifest and ready, and the exact
//                  owner-bound plan is bound to the execution before the
//                  approval is consumed atomically with the execution and
//                  checkpoint (`startExecution`)
//   dispatch       build a WS3 permit, atomically consume it with an in-flight
//                  receipt, then recheck the clock and fresh live evidence
//                  immediately before calling the WS2 adapter
//   verification   compare provider read-back with the approved effect and
//                  immutable resource identities, including the GitHub SHA
//                  that must be live on Pages
//
// The manifest, approval and preflight are presented again on each call and
// checked against the stored digests. An interrupted call leaves a durable
// receipt. Reconciliation waits until the call is no longer active and
// requires provider evidence before resolving an ambiguous effect. Replacing
// an approval preserves the original receipts within the same lifecycle phase.
//
//// Job phases are WS2 lifecycle states and move only through WS2-checked
// transitions. A provision job seeds at `draft`; an update or uninstall job
// seeds at `live`. WS2's `reconciling` state cannot return to `uninstalling`,
// so an uninstall job records its reconciliation obligation in the receipt
// chain and `nextAction` while staying in `uninstalling`; the chain blocks
// further writes either way.

import {
  buildPreflightReport,
  buildResourceGraph,
  canTransition,
  deepFreeze,
  digestOf,
  getOperation,
  getService,
  validateManifest,
  validateReceipt,
  verifyApproval,
  verifyReceiptChain,
  invokeAdapter
} from '../../src/ws2-provisioning/index.mjs';
import {
  SERVICE_COST_POLICY,
  assertExecutionIssuable,
  assertWritePermit,
  buildApprovedExecution,
  buildWritePermit,
  verifyLiveFence
} from '../../src/ws3-security/index.mjs';
import { advanceCheckpoint, newCheckpoint, isJobId, validateCheckpoint, stepStateFor } from './checkpoints.mjs';
import { buildMutationPlan, bindMutationPlan, validateMutationPlan, mutationStepFor } from './plans.mjs';
import {
  assertConsentBound,
  assertConsentRecordsReady,
  buildReviewBundle,
  consentDigestsOf
} from './review.mjs';
import {
  INFLIGHT_REASON,
  adapterContext,
  attemptNonce,
  attemptReceiptId,
  receiptEnvelope,
  refusalAction
} from './dispatch.mjs';
import { reconcileUnknownAttempt } from './reconcile.mjs';
import { expectedOutputDigest, isCommitSha } from './published-effect.mjs';
import { OrchestrationError, fail } from './errors.mjs';

export const ENGINE_VERSION = 1;

const DECISION_SEED_PHASES = Object.freeze({ provision: 'draft', update: 'live', uninstall: 'live' });
const RUNNABLE_FROM = Object.freeze(['queued', 'provisioning', 'uninstalling', 'updating', 'failed']);
// Reconciliation is owed wherever an interrupted write could have landed:
// the write phases themselves, not only the `reconciling` projection. The
// receipt chain — not the phase — decides whether anything is ambiguous.
const RECONCILE_FROM = Object.freeze(['reconciling', 'uninstalling', 'provisioning', 'updating']);
const TERMINAL_APPLY = Object.freeze(['applied', 'reused']);
const TERMINAL_UNINSTALL = Object.freeze(['deleted', 'retained', 'manual', 'cascade', 'skipped']);
const HISTORY_KEYS = Object.freeze(['manifest', 'approval']);

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function validateHistory(history) {
  if (history === undefined || history === null) return [];
  if (!Array.isArray(history)) fail('invalid_history', 'history must be an array of phases');
  const phases = [];
  for (const [index, entry] of history.entries()) {
    if (!isPlainObject(entry) ||
        Object.keys(entry).sort().join(',') !== [...HISTORY_KEYS].sort().join(',')) {
      fail('invalid_history', 'history[' + index + '] must be {manifest, approval}');
    }
    phases.push({ manifest: entry.manifest, approval: entry.approval });
  }
  return phases;
}

export function createProvisioningEngine({
  registry, store, collectEvidence, collectConsentInputs, readAttemptEvidence, now
} = {}) {
  if (!registry || typeof registry.adapterFor !== 'function' ||
      typeof registry.assertOperationAllowed !== 'function' ||
      typeof registry.describe !== 'function') {
    fail('invalid_engine', 'A provider registry is required');
  }
  if (!store || ['saveJob', 'readJob', 'receiptsForApproval', 'resolveReceipt',
    'startExecution', 'consumedApprovals', 'beginPermitAttempt', 'endPermitAttempt',
    'attemptActive', 'jobForApproval'].some(method => typeof store[method] !== 'function')) {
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

  async function loadJob(jobId) {
    if (!isJobId(jobId)) fail('job_unknown', 'Unknown job ' + String(jobId));
    const checkpoint = await store.readJob(jobId);
    if (!checkpoint) fail('job_unknown', 'Unknown job ' + String(jobId));
    return validateCheckpoint(checkpoint);
  }

  async function saveProgress(checkpoint, progress) {
    const next = advanceCheckpoint(checkpoint, progress);
    await store.saveJob(next, { expected: checkpoint });
    return next;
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
  async function recordRefusal(checkpoint, error, at) {
    if (!checkpoint || ['checkpoint_changed', 'attempt_active', 'reconcile_required',
      'store_receipt_duplicate', 'store_receipt_not_ambiguous', 'permit_step_terminal']
      .includes(error.code)) throw error;
    try {
      const reauthorize = Boolean(error) && typeof error.code === 'string' &&
        refusalAction(error.code, error.details) === 'reauthorize';
      const target = reauthorize && canTransition(checkpoint.phase, 'needs_reauthorization')
        ? 'needs_reauthorization'
        : checkpoint.phase;
      await store.saveJob(advanceCheckpoint(checkpoint, {
        to: target, now: at, lastCode: error.code,
        nextAction: reauthorize ? 'reauthorize' : 'owner_decision'
      }), { expected: checkpoint });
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

  async function chainFor({ manifest, approval, baseManifest, baseApproval, history, at }) {
    const phases = history.length ? history : (baseApproval ? [{ approval: baseApproval }] : []);
    const receipts = [];
    const supersededApprovals = {};
    for (const phase of [...phases, { approval }]) {
      const { approvalDigest, manifestDigest } = phase.approval;
      const job = await store.jobForApproval(approvalDigest);
      if (job?.approvalDigest === approvalDigest && job.manifestDigest === manifestDigest) {
        supersededApprovals[approvalDigest] = job.priorApprovalDigests;
      }
      for (const digest of [...(supersededApprovals[approvalDigest] ?? []), approvalDigest]) {
        receipts.push(...await store.receiptsForApproval(digest));
      }
    }
    const chain = verifyReceiptChain({
      manifest, approval, receipts, baseManifest, baseApproval, supersededApprovals,
      ...(history.length ? { history } : {}), now: at
    });
    if (!chain.ok) {
      fail('receipt_chain_invalid',
        'The recorded receipts do not validate: ' + (chain.codes[0]?.code ?? 'unknown'),
        { codes: chain.codes });
    }
    if (!chain.historyComplete) {
      fail('receipt_chain_incomplete', 'The prior lifecycle operations have incomplete receipts');
    }
    return { chain, receipts };
  }

  // Verified attempts and ownership provenance carried forward from the
  // previous execution(s) of this same reviewed job: every terminal receipt
  // recorded under a superseded approval, re-validated against the manifest
  // it still belongs to. These steps are never re-dispatched.
  async function carriedFor({ checkpoint, manifest, baseManifest }) {
    const carried = new Map();
    for (const digest of checkpoint.priorApprovalDigests) {
      for (const receipt of await store.receiptsForApproval(digest)) {
        if (!['applied', 'reused', 'deleted'].includes(receipt.outcome)) continue;
        const validated = validateReceipt(receipt, { manifest, baseManifest });
        const existing = carried.get(receipt.resourceKey);
        if (!existing || receipt.startedAt > existing.startedAt ||
            (receipt.startedAt === existing.startedAt && receipt.attempt > existing.attempt)) {
          carried.set(receipt.resourceKey, validated);
        }
      }
    }
    return carried;
  }

  async function nextAttemptFor({ approval, resourceKey, operationId }) {
    let max = 0;
    for (const receipt of await store.receiptsForApproval(approval.approvalDigest)) {
      if (receipt.resourceKey === resourceKey && receipt.operationId === operationId &&
          receipt.attempt > max) {
        max = receipt.attempt;
      }
    }
    return max + 1;
  }

  function stepsFromReceipts(plan, chain, receipts) {
    const byId = new Map(receipts.map(receipt => [receipt.receiptId, receipt]));
    return plan.steps.map(step => {
      const state = chain.resources[step.resourceKey];
      const receipt = byId.get(state?.receipts.at(-1));
      return stepStateFor(step.resourceKey, step.operationId,
        state?.state ?? 'pending', receipt?.attempt ?? 0, receipt?.receiptId ?? null);
    });
  }

  function nextActionForReport(status) {
    if (status === 'ready') return 'authorize';
    if (status === 'needs_manual_step') return 'owner_decision';
    return 'reauthorize';
  }

  // ---------------------------------------------------------------- preflight

  async function preflightJob({ jobId, manifest, snapshot } = {}) {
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
    await store.saveJob(checkpoint, { expected: null });
    return deepFreeze({ checkpoint, report });
  }

  async function deriveConsent(consent, manifest) {
    let inputs;
    if (SERVICE_COST_POLICY[manifest.service]?.review === 'reviewed') {
      if (typeof collectConsentInputs !== 'function') {
        fail('cost_review_required', 'The server must collect cost evidence for this account');
      }
      inputs = await collectConsentInputs({ manifest });
    }
    return assertConsentBound(consent, manifest, {
      now: time(), planEvidence: inputs?.planEvidence, usage: inputs?.usage,
      budgetAcknowledged: inputs?.budgetAcknowledged
    });
  }

  // ------------------------------------------------------------------- review

  async function reviewJob({
    jobId, manifest, preflight, approvalId, consent, baseManifest, currentManifest,
    lifetimeSeconds
  } = {}) {
    const at = time();
    const reviewedCheckpoint = await loadJob(jobId);
    let checkpoint = reviewedCheckpoint;
    requireNotExpired(checkpoint, at);
    const normalized = bind(checkpoint, { manifest, preflight });
    // The consent must be WS3's own derivation for this exact manifest before
    // anything is recorded — a well-shaped bundle built for another service,
    // tenant or manifest is refused here, not at authorization time.
    const derived = await deriveConsent(consent, normalized);
    const digests = consentDigestsOf(derived);
    const reviewPhases = normalized.kind === 'provision'
      ? ['preflight_ready', 'awaiting_approval', 'needs_reauthorization']
      : ['live', 'needs_reauthorization'];
    if (!reviewPhases.includes(checkpoint.phase)) {
      fail('phase_mismatch', 'The job is not awaiting a review (phase ' + checkpoint.phase + ')');
    }
    const reReview = checkpoint.planDigest !== null;
    const plan = planFor({ manifest: normalized, preflight, baseManifest, currentManifest });
    if (reReview && plan.planDigest !== checkpoint.planDigest) {
      fail('plan_changed', 'A replacement decision must cover the plan the owner already reviewed');
    }
    const { bundle, approvalRequest } = buildReviewBundle({
      manifest: normalized, preflight, plan, consent: derived, approvalId, issuedAt: at,
      baseManifest, ...(lifetimeSeconds ? { lifetimeSeconds } : {})
    });
    // A replacement decision records a fresh review binding: the exact
    // envelope this review built replaces the previous one, and the consent
    // the owner re-saw replaces the recorded digests. When the job already
    // started an execution, that execution is dead the moment its decision is
    // replaced: its approval joins the carried history and the execution
    // binding clears, so a stored row never claims an execution under an
    // envelope no review of this job shows. A superseding provision review
    // keeps the recovery phase — it is a reauthorization, not a first review.
    const superseding = checkpoint.executionId !== null;
    checkpoint = advanceCheckpoint(checkpoint, {
      to: normalized.kind === 'provision' && !superseding
        ? 'awaiting_approval'
        : checkpoint.phase,
      now: at,
      nextAction: 'await_approval',
      planDigest: plan.planDigest,
      consentDigests: digests,
      reviewApprovalId: approvalRequest.approvalId,
      reviewApprovalDigest: approvalRequest.approvalDigest,
      reviewExpiresAt: approvalRequest.expiresAt,
      ...(superseding ? {
        executionId: null,
        approvalDigest: null,
        priorApprovalDigests: deepFreeze(
          [...checkpoint.priorApprovalDigests, checkpoint.approvalDigest])
      } : {})
    });
    await store.saveJob(checkpoint, { expected: reviewedCheckpoint });
    return deepFreeze({ checkpoint, bundle, plan, approvalRequest });
  }

  // ----------------------------------------------------------- authorization

  async function authorizeJob({
    jobId, manifest, preflight, approval, expected, consent,
    baseManifest, currentManifest
  } = {}) {
    const at = time();
    const reviewedCheckpoint = await loadJob(jobId);
    let checkpoint = reviewedCheckpoint;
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

      // Consent is required, trusted and ready: WS3 must have derived it for
      // this manifest and the owner must have acknowledged what the policy
      // demands. A saved scope digest alone can never authorize a write.
      if (!consent) {
        fail('consent_required', 'Authorization needs the consent records the owner reviewed');
      }
      const derived = await deriveConsent(consent, normalized);
      assertConsentRecordsReady(derived);
      const digests = consentDigestsOf(derived);
      if (digests.scope !== checkpoint.consentDigests.scope ||
          digests.cost !== checkpoint.consentDigests.cost ||
          digests.privacy !== checkpoint.consentDigests.privacy) {
        fail('consent_changed', 'The consent records differ from the ones the owner reviewed');
      }

      // The accepted decision is the one the recorded review built. Any other
      // valid WS2 envelope for the same manifest — however well-formed — was
      // never shown to this job's owner.
      if (checkpoint.reviewApprovalDigest === null) {
        fail('review_missing', 'This job has no recorded review to authorize');
      }
      if (approval.approvalId !== checkpoint.reviewApprovalId ||
          approval.approvalDigest !== checkpoint.reviewApprovalDigest) {
        fail('review_binding_mismatch',
          'The presented approval is not the envelope this job reviewed');
      }

      const verified = verifyApproval({
        approval, manifest: normalized, preflight, now: at,
        consumedApprovalIds: await store.consumedApprovals(), baseManifest
      });
      if (!verified.ok) {
        fail(verified.code, 'The owner approval was refused: ' + verified.code,
          { code: verified.code, detail: verified.detail });
      }
      assertExecutionIssuable({
        approval, consumedApprovalIds: await store.consumedApprovals()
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

      // Carried provenance: steps that ended terminal under a superseded
      // approval of this job keep their outcome, attempt and receipt instead
      // of being reset to pending; only the remaining writes are owed.
      const carried = await carriedFor({ checkpoint, manifest: normalized, baseManifest });
      const steps = plan.steps.map(step => {
        const carriedReceipt = carried.get(step.resourceKey);
        if (carriedReceipt) {
          return stepStateFor(step.resourceKey, step.operationId,
            carriedReceipt.outcome, carriedReceipt.attempt, carriedReceipt.receiptId);
        }
        return stepStateFor(step.resourceKey, step.operationId, 'pending', 0, null);
      });

      // Phase routing follows the WS2 machine exactly: a provision decision
      // moves awaiting_approval -> approved -> queued; an update or uninstall
      // decision starts from a live service and moves live -> updating /
      // live -> uninstalling. A re-authorization recovers through the WS2
      // recovery arcs, and the dead approval joins the carried history.
      const authorized = deepFreeze({
        approvalDigest: approval.approvalDigest,
        executionId: execution.executionId,
        sessionFacts: {
          epoch: expected.authorizationEpoch,
          sessionHash: expected.sessionHash
        },
        steps,
        ...(reauthorizing && checkpoint.approvalDigest !== null ? {
          priorApprovalDigests: deepFreeze([...checkpoint.priorApprovalDigests, checkpoint.approvalDigest])
        } : {})
      });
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

      // One atomic store operation consumes the approval, records the
      // execution and saves the authorized checkpoint — or nothing at all.
      await store.startExecution({
        approval, execution, checkpoint, reviewedCheckpoint,
        manifest: normalized, preflight, baseManifest, now: time()
      });
      return deepFreeze({ checkpoint, execution, plan, binding, reauthorizing });
    } catch (error) {
      await recordRefusal(reviewedCheckpoint, error, time());
    }
  }

  // ---------------------------------------------------------------- dispatch

  async function runJob({
    jobId, manifest, preflight, approval, execution, expected,
    baseManifest, baseApproval, currentManifest, history, stopAfter = null
  } = {}) {
    let checkpoint = await loadJob(jobId);
    requireNotExpired(checkpoint, time());
    try {
      bind(checkpoint, { manifest, preflight, approval, execution, expected });
      const normalized = validateManifest(manifest);
      const phases = validateHistory(history);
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
        checkpoint = await saveProgress(checkpoint, {
          to: startPhase, now: time(), nextAction: 'apply', lastCode: null
        });
      }

      const permitKey = step =>
        execution.executionId + ':' + step.resourceKey + ':' + step.operationId;

      const dispatch = async (step, chain) => {
        const collect = () => collectEvidence({
          manifest: normalized, baseManifest,
          resourceKey: step.resourceKey, operationId: step.operationId, at: time()
        });
        const adapter = registry.adapterFor(step.provider);
        registry.assertOperationAllowed(step.provider, step.operationId);
        const attempt = await nextAttemptFor({
          approval, resourceKey: step.resourceKey, operationId: step.operationId
        });
        const receiptId = attemptReceiptId({
          executionId: execution.executionId, resourceKey: step.resourceKey,
          operationId: step.operationId, attempt
        });
        // A removal attempt is bound to the immutable provider identity its
        // validated application receipt recorded, so a conclusive absence can
        // settle the attempt even if the transport died silently.
        const isDelete = getOperation(step.operationId).effect === 'delete';
        const boundTarget = isDelete ? chain.resources[step.resourceKey]?.provider : null;
        if (isDelete && !boundTarget) {
          fail('delete_target_unverified', 'A deletion needs the immutable target from its application receipt');
        }
        const evidence = await collect();
        const at = time();
        const authorization = verifyLiveFence({
          manifest: normalized, baseManifest, approval, expected, live: evidence,
          resourceKey: step.resourceKey, operationId: step.operationId, now: at
        });
        if (!authorization.ok) {
          fail(authorization.code, 'The live tenant fence was refused: ' + authorization.code,
            { code: authorization.code, detail: authorization.detail });
        }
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
        const inflight = receiptEnvelope({
          manifest: normalized, approval,
          resourceKey: step.resourceKey, operationId: step.operationId,
          identityDigest: step.identityDigest, idempotencyKey: step.idempotencyKey,
          receiptId, attempt,
          result: deepFreeze({ outcome: 'unknown', provider: boundTarget, output: null, error: null }),
          startedAt: at, finishedAt: at,
          ambiguousReason: INFLIGHT_REASON,
          ...(boundTarget ? { targetProvider: boundTarget } : {})
        });
        const context = adapterContext({
          manifest: normalized, approval, resourceKey: step.resourceKey, baseManifest
        });
        const token = Symbol();
        const receiptFor = (result, ambiguousReason = null) => receiptEnvelope({
          manifest: normalized, approval,
          resourceKey: step.resourceKey, operationId: step.operationId,
          identityDigest: step.identityDigest, idempotencyKey: step.idempotencyKey,
          receiptId, attempt, result,
          startedAt: at, finishedAt: time(), ambiguousReason, targetProvider: boundTarget
        });
        try {
          const consumedPermitIds = await store.beginPermitAttempt({
            jobId, key: permitKey(step), permit, receipt: inflight, token,
            manifest: normalized, baseManifest
          });
          try {
            const live = await collect();
            const dispatchTime = time();
            requireNotExpired(checkpoint, dispatchTime);
            assertWritePermit({
              permit, manifest: normalized, approval, preflight, execution,
              live, now: dispatchTime, consumedPermitIds, approvalConsumed: true, baseManifest
            });
            if (boundTarget && !live.resources.some(resource =>
              resource.key === step.resourceKey && resource.resourceId === boundTarget.resourceId)) {
              fail('delete_target_changed', 'The provider no longer reports the approved deletion target');
            }
          } catch (error) {
            // The adapter was never called. Persist a known, retryable refusal.
            const refused = receiptFor({
              outcome: 'failed', provider: null, output: null,
              error: { code: 'dispatch_refused', retryable: true }
            });
            await store.resolveReceipt(refused, { manifest: normalized, baseManifest, token });
            return { receipt: refused, refusal: error };
          }

          let result;
          let ambiguousReason = null;
          try {
            result = await invokeAdapter(adapter, {
              method: normalized.kind === 'uninstall' ? 'remove' : 'apply',
              context, manifest: normalized, baseManifest, approval, attemptId: receiptId,
              ...(boundTarget ? { targetProvider: boundTarget } : {})
            });
          } catch (error) {
            ambiguousReason = error && typeof error.code === 'string'
              ? 'the provider response was not observed: ' + error.code
              : null;
            result = deepFreeze({ outcome: 'unknown', provider: boundTarget, output: null, error: null });
          }
          const final = receiptFor(result, ambiguousReason);
          await store.resolveReceipt(final, { manifest: normalized, baseManifest, token });
          return { receipt: final, attempt };
        } finally {
          await store.endPermitAttempt({ receiptId, token });
        }
      };

      const dispatched = [];
      let { chain, receipts } = await chainFor({
        manifest: normalized, approval, baseManifest, baseApproval, history: phases, at: time()
      });
      if (chain.requiresReconciliation.length) {
        for (const key of chain.requiresReconciliation) {
          if (await store.attemptActive(chain.resources[key].receipts.at(-1))) {
            return deepFreeze({ checkpoint, chain, dispatched: [], blocked: 'reconcile' });
          }
        }
        checkpoint = await saveProgress(checkpoint, {
          to: normalized.kind === 'uninstall' ? 'uninstalling' : 'reconciling',
          now: time(), lastCode: 'reconcile_required', nextAction: 'reconcile',
          steps: stepsFromReceipts(plan, chain, receipts)
        });
        return deepFreeze({ checkpoint, chain, dispatched: [], blocked: 'reconcile' });
      }

      const blockedAt = async (blocked, lastCode, nextAction, freshChain) => {
        checkpoint = await saveProgress(checkpoint, {
          to: blocked, now: time(), lastCode, nextAction,
          steps: stepsFromReceipts(plan, freshChain, receipts)
        });
        return deepFreeze({ checkpoint, chain: freshChain, dispatched, blocked });
      };

      for (const step of plan.steps) {
        const state = chain.resources[step.resourceKey];
        if (state && TERMINAL_APPLY.includes(state.state)) continue;
        if (state && TERMINAL_UNINSTALL.includes(state.state)) continue;
        if (state?.state === 'unknown') {
          return await blockedAt(
            normalized.kind === 'uninstall' ? 'uninstalling' : 'reconciling',
            'reconcile_required', 'reconcile', chain);
        }
        if (state?.state === 'failed' && !state.retryable) {
          return await blockedAt('failed', 'step_not_retryable', 'owner_decision', chain);
        }
        const outcome = await dispatch(step, chain);
        if (!outcome.refusal) dispatched.push(step.resourceKey);
        const { receipt } = outcome;

        // The persisted step state is derived from the receipts as they now
        // stand — including the attempt just made — never from the chain as
        // it stood before the attempt.
        ({ chain, receipts } = await chainFor({
          manifest: normalized, approval, baseManifest, baseApproval,
          history: phases, at: time()
        }));
        checkpoint = await saveProgress(checkpoint, {
          to: startPhase, now: receipt.finishedAt, nextAction: 'apply',
          steps: stepsFromReceipts(plan, chain, receipts)
        });

        if (outcome.refusal) throw outcome.refusal;
        if (receipt.outcome === 'unknown') {
          return await blockedAt(
            normalized.kind === 'uninstall' ? 'uninstalling' : 'reconciling',
            'reconcile_required', 'reconcile', chain);
        }
        if (receipt.outcome === 'failed') {
          return await blockedAt('failed',
            receipt.error?.code ?? 'provider_write_failed',
            receipt.error?.retryable === true ? 'resume' : 'owner_decision', chain);
        }

        if (stopAfter !== null && dispatched.length >= stopAfter) {
          checkpoint = await saveProgress(checkpoint, {
            to: startPhase, now: time(), nextAction: 'resume'
          });
          return deepFreeze({ checkpoint, chain, dispatched, stopped: true });
        }
      }

      // The completion phase is only honest when every plan step is terminal
      // in the merged view of the chain and the carried provenance: an update
      // whose base receipts are absent, or a resource whose terminal outcome
      // never landed, refuses instead of "finishing".
      if (!chain.complete) {
        fail('receipt_chain_incomplete',
          'The receipt chain is not complete enough to finish this job',
          { codes: chain.codes, resumeFrom: chain.resumeFrom });
      }

      const completePhase = normalized.kind === 'uninstall' ? 'uninstalled' : 'pending_deployment';
      checkpoint = await saveProgress(checkpoint, {
        to: completePhase, now: time(),
        nextAction: normalized.kind === 'uninstall' ? 'none' : 'verify',
        lastCode: null,
        steps: stepsFromReceipts(plan, chain, receipts)
      });
      return deepFreeze({ checkpoint, chain, dispatched });
    } catch (error) {
      await recordRefusal(checkpoint, error, time());
    }
  }

  // A resume is a run: the same loop, the same chain-driven skips and the
  // same carried provenance. The name exists so callers and logs say what
  // they mean.
  function resumeJob(input) {
    return runJob(input);
  }

  // ------------------------------------------------------------ reconcile

  async function reconcileJob({
    jobId, manifest, preflight, approval, baseManifest, baseApproval, currentManifest, history
  } = {}) {
    let checkpoint = await loadJob(jobId);
    requireNotExpired(checkpoint, time());
    try {
      bind(checkpoint, { manifest, preflight, approval });
      const normalized = validateManifest(manifest);
      const phases = validateHistory(history);
      if (!RECONCILE_FROM.includes(checkpoint.phase)) {
        fail('reconcile_not_needed',
          'The job owes no reconciliation from phase ' + checkpoint.phase);
      }
      const { chain, receipts } = await chainFor({
        manifest: normalized, approval, baseManifest, baseApproval, history: phases, at: time()
      });
      if (!chain.requiresReconciliation.length) {
        fail('reconcile_not_needed', 'No recorded outcome is ambiguous');
      }
      const plan = requirePlanDigest(
        planFor({ manifest: normalized, preflight, baseManifest, currentManifest }), checkpoint);

      // Reconciliation is a read-back; it never dispatches a write, so no
      // permit and no live fence are involved.
      const resolved = [];
      const inconclusive = [];
      const unresolved = [];
      for (const key of chain.requiresReconciliation) {
        const step = mutationStepFor(plan, key);
        if (!step) fail('reconcile_step_unknown', 'No plan step for the ambiguous resource ' + key);
        const receipt = receipts.find(item => item.outcome === 'unknown' &&
          item.receiptId === chain.resources[key].receipts.at(-1));
        if (!receipt) fail('reconcile_not_needed', 'No ambiguous receipt for ' + key);
        if (await store.attemptActive(receipt.receiptId)) {
          return deepFreeze({ checkpoint, resolved: [], inconclusive: [key], unresolved: [] });
        }
        const adapter = registry.adapterFor(step.provider);
        // The last verified state before the attempt: the honest dividing
        // line between "the approved change is not in effect" and "someone
        // changed this resource, not provably this attempt".
        const priorReceipt = receipts.findLast(item => item.resourceKey === key &&
          TERMINAL_APPLY.includes(item.outcome));
        const outcome = await reconcileUnknownAttempt({
          manifest: normalized, approval, baseManifest, receipt, adapter, readAttemptEvidence,
          repositoryId: chain.resources.repository?.provider?.resourceId,
          observedAt: time(), ...(priorReceipt ? { priorReceipt } : {})
        });
        if (outcome.status === 'resolved') {
          await store.resolveReceipt(outcome.receipt, { manifest: normalized, baseManifest });
          resolved.push(key);
        } else if (outcome.status === 'unresolved') {
          unresolved.push(key);
        } else {
          inconclusive.push(key);
        }
      }
      const refreshed = await chainFor({
        manifest: normalized, approval, baseManifest, baseApproval, history: phases, at: time()
      });
      const steps = stepsFromReceipts(plan, refreshed.chain, refreshed.receipts);
      if (unresolved.length) {
        checkpoint = await saveProgress(checkpoint, {
          to: checkpoint.phase, now: time(),
          lastCode: 'reconcile_unresolved', nextAction: 'owner_decision', steps
        });
        return deepFreeze({ checkpoint, resolved, inconclusive, unresolved });
      }
      if (inconclusive.length) {
        checkpoint = await saveProgress(checkpoint, {
          to: checkpoint.phase, now: time(),
          lastCode: 'reconcile_inconclusive', nextAction: 'reconcile', steps
        });
        return deepFreeze({ checkpoint, resolved, inconclusive, unresolved });
      }
      const resumePhase = normalized.kind === 'uninstall' ? 'uninstalling' : 'provisioning';
      checkpoint = await saveProgress(checkpoint, {
        to: resumePhase, now: time(), lastCode: null, nextAction: 'resume', steps
      });
      return deepFreeze({ checkpoint, resolved, inconclusive, unresolved });
    } catch (error) {
      await recordRefusal(checkpoint, error, time());
    }
  }

  // ----------------------------------------------------------- verification

  async function verifyJob({
    jobId, manifest, preflight, approval, baseManifest, baseApproval, currentManifest, history
  } = {}) {
    let checkpoint = await loadJob(jobId);
    requireNotExpired(checkpoint, time());
    try {
      bind(checkpoint, { manifest, preflight, approval });
      const normalized = validateManifest(manifest);
      const phases = validateHistory(history);
      if (checkpoint.phase !== 'pending_deployment') {
        fail('phase_mismatch',
          'Only a job with every write applied can be verified (phase ' + checkpoint.phase + ')');
      }
      const { chain, receipts } = await chainFor({
        manifest: normalized, approval, baseManifest, baseApproval, history: phases, at: time()
      });
      const plan = requirePlanDigest(
        planFor({ manifest: normalized, preflight, baseManifest, currentManifest }), checkpoint);
      if (!chain.complete) {
        fail('receipt_chain_incomplete', 'The receipt chain is not complete enough to verify');
      }
      const provenanceFor = key => receipts.find(item =>
        item.receiptId === chain.resources[key]?.receipts.at(-1));
      const observations = [];
      const verifyKeys = new Set(plan.steps.map(step => step.resourceKey));
      if (normalized.service === 'zip_launch' &&
          (verifyKeys.has('files') || verifyKeys.has('pages_project'))) {
        for (const key of ['repository', 'files', 'pages_project']) verifyKeys.add(key);
      }
      const repository = provenanceFor('repository');
      let observedCommit;
      for (const resourceKey of buildResourceGraph(normalized).order) {
        if (!verifyKeys.has(resourceKey)) continue;
        const descriptor = getService(normalized.service).resources.find(item => item.key === resourceKey);
        const step = { resourceKey, provider: descriptor.provider, operationId: descriptor.operations.apply };
        const adapter = registry.adapterFor(step.provider);
        const context = adapterContext({
          manifest: normalized, approval, resourceKey: step.resourceKey, baseManifest
        });
        const observation = await invokeAdapter(adapter, {
          method: 'observe', context, manifest: normalized, baseManifest, approval
        });
        if (observation.error) {
          checkpoint = await saveProgress(checkpoint, {
            to: 'pending_deployment', now: time(),
            lastCode: 'verification_inconclusive', nextAction: 'verify'
          });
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
          checkpoint = await saveProgress(checkpoint, {
            to: 'failed', now: time(),
            lastCode: 'verification_not_observed', nextAction: 'owner_decision'
          });
          throw error;
        }
        // The read-back must match the exact resource the approved run
        // created: the immutable provider id, the recorded output digest and,
        // where the run pinned a deployment revision (a GitHub commit SHA),
        // that revision — presence alone proves nothing.
        const provenance = provenanceFor(step.resourceKey);
        const output = observation.output;
        let publishedEffectMatches = true;
        if (step.operationId === 'github.files.commit') {
          publishedEffectMatches = isCommitSha(output?.revision) &&
            output.revision !== context.params.expectedHeadOid &&
            output.digest === expectedOutputDigest(step.operationId, context.params) &&
            (!repository || observation.provider?.resourceId === repository.provider.resourceId);
          if (publishedEffectMatches) observedCommit = output.revision;
        } else if (step.operationId === 'cloudflare.pages.project.create') {
          const pinned = provenanceFor('files')?.output?.revision;
          publishedEffectMatches = isCommitSha(pinned) && observedCommit === pinned &&
            output?.revision === pinned &&
            output.digest === expectedOutputDigest(step.operationId, context.params,
              repository?.provider.resourceId) &&
            (!plan.steps.some(item => item.resourceKey === step.resourceKey) ||
              provenance?.output?.revision === pinned);
        }
        if (!provenance || !publishedEffectMatches ||
            !observation.provider ||
            observation.provider.resourceId !== provenance.provider.resourceId ||
            observation.provider.resourceName !== provenance.provider.resourceName ||
            !observation.output ||
            observation.output.digest !== provenance.output.digest ||
            (step.operationId !== 'cloudflare.pages.project.create' &&
              observation.output.revision !== provenance.output.revision)) {
          const error = new OrchestrationError('verification_mismatch',
            'The read-back of ' + step.resourceKey +
              ' does not match the resource and revision the approved run recorded',
            { resourceKey: step.resourceKey });
          checkpoint = await saveProgress(checkpoint, {
            to: 'failed', now: time(),
            lastCode: 'verification_mismatch', nextAction: 'owner_decision'
          });
          throw error;
        }
        observations.push(deepFreeze({
          resourceKey: step.resourceKey,
          found: true,
          providerResourceId: observation.provider.resourceId,
          outputDigest: observation.output.digest,
          ...(observation.output.revision !== null ? { revision: observation.output.revision } : {})
        }));
      }
      checkpoint = await saveProgress(checkpoint, {
        to: 'live', now: time(), nextAction: 'none', lastCode: null
      });
      return deepFreeze({ checkpoint, verified: true, observations });
    } catch (error) {
      await recordRefusal(checkpoint, error, time());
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
    readJob: async jobId => store.readJob(jobId)
  });
}
