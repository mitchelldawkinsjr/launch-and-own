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
//   dispatch       per step, at that step's own clock time: WS3
//                  `verifyLiveFence` -> `buildWritePermit` -> WS3
//                  `assertWritePermit` at fresh time over fresh evidence ->
//                  permit-id consumption -> one in-flight WS2 receipt persisted
//                  BEFORE the adapter call -> WS2 `invokeAdapter` -> the
//                  receipt resolved to the observed outcome
//   verification   every plan resource read back and compared against the
//                  terminal receipt of the approved run — immutable provider
//                  id, output digest and the pinned deployment revision —
//                  before `live`
//
// Nothing persisted is authority: the manifest, approval, preflight and
// execution envelopes are re-presented on every call and re-bound to the
// checkpoint's digests.
//
// Durable persistence is awaited through the store interface, so a wiring
// binding to real storage inherits the same recovery rules the memory
// implementation rehearses. Every adapter attempt is crash-safe in this
// order: the in-flight `unknown` receipt (carrying the pre-bound removal
// target for deletes) is persisted before the permit is issued and before the
// adapter is called, so a process that dies mid-write leaves a reconcilable
// receipt and no open permit — recovery is by observation, never a guess.
//
// Retry, resume, reauthorization and reconciliation are properties of one
// loop. A resume re-derives the receipt chain and dispatches only what it
// still owes; steps whose attempts ended terminal under a superseded approval
// of the same job are carried forward with their provenance instead of being
// re-dispatched. A retryable known failure re-attempts under a fresh permit
// as a new attempt number. An ambiguous (`unknown`) outcome blocks every
// further write until `reconcileJob` resolves it through the adapter's
// `observe`.
//
// Permit-ledger policy (the seam M0 leaves to this layer): one open permit
// per execution operation; a new permit only after the previous attempt's
// receipt records a known failed outcome; an unresolved `unknown` blocks
// re-issue absolutely. Open permits left by an interrupted process are healed
// from the persisted receipts before any dispatch.
//
// Job phases are WS2 lifecycle states and move only through WS2-checked
// transitions. A provision job seeds at `draft`; an update or uninstall job
// seeds at `live`. WS2's `reconciling` state cannot return to `uninstalling`,
// so an uninstall job records its reconciliation obligation in the receipt
// chain and `nextAction` while staying in `uninstalling`; the chain blocks
// further writes either way.

import {
  buildPreflightReport,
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
  assertExecutionIssuable,
  assertPermitIssuable,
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
const COMPLETE_APPLY = Object.freeze(['applied', 'reused']);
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

  async function loadJob(jobId) {
    if (!isJobId(jobId)) fail('job_unknown', 'Unknown job ' + String(jobId));
    const checkpoint = await store.readJob(jobId);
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
  async function recordRefusal(checkpoint, error, at) {
    if (!checkpoint) throw error;
    try {
      const reauthorize = Boolean(error) && typeof error.code === 'string' &&
        refusalAction(error.code, error.details) === 'reauthorize';
      const target = reauthorize && canTransition(checkpoint.phase, 'needs_reauthorization')
        ? 'needs_reauthorization'
        : checkpoint.phase;
      await store.saveJob(advanceCheckpoint(checkpoint, {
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

  // The approvals whose receipts one chain view covers: the current approval,
  // the optional lifecycle base and every supplied history phase. The job's
  // own superseded approvals are deliberately absent — their receipts are
  // carried state, not chain phases, and the WS2 verifier would refuse them.
  function chainApprovalDigests({ approval, baseApproval, history }) {
    const digests = [approval.approvalDigest];
    if (baseApproval) digests.push(baseApproval.approvalDigest);
    for (const phase of history) digests.push(phase.approval.approvalDigest);
    return [...new Set(digests)];
  }

  async function chainFor({ manifest, approval, baseManifest, baseApproval, history, at }) {
    const phases = history ?? [];
    const receipts = [];
    for (const digest of chainApprovalDigests({ approval, baseApproval, history: phases })) {
      receipts.push(...await store.receiptsForApproval(digest));
    }
    // An empty history is the absence of one. WS2's verifier treats a
    // supplied history as the whole chain, so a base-only update or uninstall
    // must pass no history at all, not `[]`.
    return verifyReceiptChain({
      manifest, approval, receipts, baseManifest, baseApproval,
      ...(phases.length ? { history: phases } : {}), now: at
    });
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

  // An open permit whose attempt already persisted a receipt is the residue
  // of an interrupted process, not an in-flight attempt: complete it from the
  // receipt's truth so the ledger no longer blocks recovery.
  async function healOpenPermits({ checkpoint, approval, baseApproval, history }) {
    const openKeys = await store.openPermitKeys();
    if (!openKeys.length) return;
    const digests = [
      ...chainApprovalDigests({ approval, baseApproval, history }),
      ...checkpoint.priorApprovalDigests
    ];
    const receipts = [];
    for (const digest of [...new Set(digests)]) {
      receipts.push(...await store.receiptsForApproval(digest));
    }
    for (const key of openKeys) {
      const entry = await store.permitEntry(key);
      if (!entry || entry.receiptId !== null) continue;
      const [, resourceKey, operationId] = key.split(':');
      const receipt = receipts.find(candidate =>
        candidate.resourceKey === resourceKey && candidate.operationId === operationId &&
        candidate.attempt === entry.attempt);
      if (receipt) {
        await store.completePermitAttempt({ key, receiptId: receipt.receiptId, outcome: receipt.outcome });
      }
    }
  }

  // The latest terminal receipt for a resource across every approval this
  // job's evidence covers — the provenance a verification or a reauthorization
  // carries forward.
  async function terminalReceiptFor({ digestSet, resourceKey, before = undefined }) {
    let best = null;
    for (const digest of digestSet) {
      for (const receipt of await store.receiptsForApproval(digest)) {
        if (receipt.resourceKey !== resourceKey) continue;
        if (!TERMINAL_APPLY.includes(receipt.outcome)) continue;
        if (before !== undefined && receipt.startedAt >= before) continue;
        if (!best || receipt.startedAt > best.startedAt ||
            (receipt.startedAt === best.startedAt && receipt.attempt > best.attempt)) {
          best = receipt;
        }
      }
    }
    return best;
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

  // The highest recorded attempt per plan resource under the current approval:
  // the persisted receipts are the attempt ledger, so a stored step always
  // shows the attempt that actually produced its outcome.
  async function attemptMapFor({ approval, plan }) {
    const attempts = {};
    for (const receipt of await store.receiptsForApproval(approval.approvalDigest)) {
      const current = attempts[receipt.resourceKey] ?? 0;
      if (receipt.attempt > current) attempts[receipt.resourceKey] = receipt.attempt;
    }
    return attempts;
  }

  // The owner-facing step view: carried provenance first, then the chain's
  // own state, with attempt numbers from the persisted receipts.
  function mergedSteps({ plan, chain, carried, attempts }) {
    return plan.steps.map(step => {
      const carriedReceipt = carried.get(step.resourceKey);
      if (carriedReceipt) {
        return stepStateFor(step.resourceKey, step.operationId,
          carriedReceipt.outcome, carriedReceipt.attempt, carriedReceipt.receiptId);
      }
      const state = chain.resources[step.resourceKey];
      return stepStateFor(step.resourceKey, step.operationId,
        state?.state ?? 'pending', attempts[step.resourceKey] ?? 0,
        state?.receipts?.at(-1) ?? null);
    });
  }

  function mergedComplete({ plan, chain, carried }) {
    if (!chain.ok || chain.requiresReconciliation.length) return false;
    const completeStates = chain.decision === 'uninstall' ? ['deleted'] : COMPLETE_APPLY;
    return plan.steps.every(step => {
      if (carried.has(step.resourceKey)) return true;
      const state = chain.resources[step.resourceKey];
      return Boolean(state) && completeStates.includes(state.state);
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
    await store.saveJob(checkpoint);
    return deepFreeze({ checkpoint, report });
  }

  // ------------------------------------------------------------------- review

  async function reviewJob({
    jobId, manifest, preflight, approvalId, consent, baseManifest, currentManifest,
    lifetimeSeconds
  } = {}) {
    const at = time();
    let checkpoint = await loadJob(jobId);
    requireNotExpired(checkpoint, at);
    const normalized = bind(checkpoint, { manifest, preflight });
    // The consent must be WS3's own derivation for this exact manifest before
    // anything is recorded — a well-shaped bundle built for another service,
    // tenant or manifest is refused here, not at authorization time.
    assertConsentBound(consent, normalized, { now: at });
    const digests = consentDigestsOf(consent);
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
      manifest: normalized, preflight, plan, consent, approvalId, issuedAt: at,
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
    await store.saveJob(checkpoint);
    return deepFreeze({ checkpoint, bundle, plan, approvalRequest });
  }

  // ----------------------------------------------------------- authorization

  async function authorizeJob({
    jobId, manifest, preflight, approval, expected, consent,
    baseManifest, currentManifest
  } = {}) {
    const at = time();
    let checkpoint = await loadJob(jobId);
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
      assertConsentBound(consent, normalized, { now: at });
      assertConsentRecordsReady(consent);
      const digests = consentDigestsOf(consent);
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
        approval, execution, checkpoint,
        manifest: normalized, preflight, baseManifest, now: at
      });
      return deepFreeze({ checkpoint, execution, plan, binding, reauthorizing });
    } catch (error) {
      await recordRefusal(checkpoint, error, time());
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
      const carried = await carriedFor({ checkpoint, manifest: normalized, baseManifest });
      await healOpenPermits({ checkpoint, approval, baseApproval, history: phases });

      const startPhase = normalized.kind === 'uninstall' ? 'uninstalling' : 'provisioning';
      if (checkpoint.phase !== startPhase) {
        checkpoint = advanceCheckpoint(checkpoint, {
          to: startPhase, now: time(), nextAction: 'apply', lastCode: null
        });
        await store.saveJob(checkpoint);
      }

      const permitKey = step =>
        execution.executionId + ':' + step.resourceKey + ':' + step.operationId;

      // One adapter attempt, safe to interrupt at any point. The in-flight
      // receipt is persisted before the permit and before the call, so a
      // process death leaves a reconcilable receipt — never a stranded open
      // permit pretending an attempt never happened.
      const dispatch = async (step, chain) => {
        const at = time();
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
          issuedPermitKeys: await store.openPermitKeys()
        });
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
        const boundTarget = getOperation(step.operationId).effect === 'delete'
          ? chain.resources[step.resourceKey]?.provider ?? null
          : null;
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
        await store.appendReceipt(inflight, { manifest: normalized, baseManifest });
        await store.issuePermit({ key: permitKey(step), permit, attempt });

        // Verified single-use consumption at the current clock, over the
        // evidence just collected: an approval or live fence that expired
        // while earlier steps ran cannot pass a stale entry-time check.
        assertWritePermit({
          permit, manifest: normalized, approval, preflight, execution,
          live: evidence, now: time(),
          consumedPermitIds: await store.consumedPermitIds(),
          approvalConsumed: true, baseManifest
        });
        await store.consumePermitId(permit.permitId);
        await store.completePermitAttempt({
          key: permitKey(step), receiptId, outcome: 'unknown'
        });

        const context = adapterContext({
          manifest: normalized, approval, resourceKey: step.resourceKey, baseManifest
        });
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
          result = deepFreeze({ outcome: 'unknown', provider: boundTarget, output: null, error: null });
        }
        const final = receiptEnvelope({
          manifest: normalized, approval,
          resourceKey: step.resourceKey, operationId: step.operationId,
          identityDigest: step.identityDigest, idempotencyKey: step.idempotencyKey,
          receiptId, attempt, result,
          startedAt: at, finishedAt: time(), ambiguousReason,
          ...(boundTarget ? { targetProvider: boundTarget } : {})
        });
        await store.resolveReceipt(final, { manifest: normalized, baseManifest });
        return { receipt: final, attempt };
      };

      const dispatched = [];
      let chain = await chainFor({
        manifest: normalized, approval, baseManifest, baseApproval, history: phases, at: time()
      });
      if (!chain.ok) {
        fail('receipt_chain_invalid',
          'The recorded receipts do not validate: ' + (chain.codes[0]?.code ?? 'unknown'),
          { codes: chain.codes });
      }
      if (chain.requiresReconciliation.length) {
        checkpoint = advanceCheckpoint(checkpoint, {
          to: normalized.kind === 'uninstall' ? 'uninstalling' : 'reconciling',
          now: time(), lastCode: 'reconcile_required', nextAction: 'reconcile',
          steps: mergedSteps({ plan, chain, carried,
            attempts: await attemptMapFor({ approval, plan }) })
        });
        await store.saveJob(checkpoint);
        return deepFreeze({ checkpoint, chain, dispatched: [], blocked: 'reconcile' });
      }

      const blockedAt = async (blocked, lastCode, nextAction, freshChain) => {
        checkpoint = advanceCheckpoint(checkpoint, {
          to: blocked, now: time(), lastCode, nextAction,
          steps: mergedSteps({ plan, chain: freshChain, carried,
            attempts: await attemptMapFor({ approval, plan }) })
        });
        await store.saveJob(checkpoint);
        return deepFreeze({ checkpoint, chain: freshChain, dispatched, blocked });
      };

      for (const step of plan.steps) {
        const carriedReceipt = carried.get(step.resourceKey);
        if (carriedReceipt) continue;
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
        const openEntry = await store.permitEntry(permitKey(step));
        if (openEntry && !openEntry.receiptId) {
          fail('permit_already_issued',
            'An attempt for ' + step.resourceKey + ' is still open; this is a replay, not a retry');
        }

        const outcome = await dispatch(step, chain);
        dispatched.push(step.resourceKey);
        const { receipt } = outcome;

        // The persisted step state is derived from the receipts as they now
        // stand — including the attempt just made — never from the chain as
        // it stood before the attempt.
        chain = await chainFor({
          manifest: normalized, approval, baseManifest, baseApproval,
          history: phases, at: receipt.finishedAt
        });
        if (!chain.ok) {
          fail('receipt_chain_invalid',
            'The recorded receipts do not validate: ' + (chain.codes[0]?.code ?? 'unknown'),
            { codes: chain.codes });
        }
        checkpoint = advanceCheckpoint(checkpoint, {
          to: startPhase, now: receipt.finishedAt, nextAction: 'apply',
          steps: mergedSteps({ plan, chain, carried,
            attempts: await attemptMapFor({ approval, plan }) })
        });
        await store.saveJob(checkpoint);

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
          checkpoint = advanceCheckpoint(checkpoint, {
            to: startPhase, now: time(), nextAction: 'resume'
          });
          await store.saveJob(checkpoint);
          return deepFreeze({ checkpoint, chain, dispatched, stopped: true });
        }
      }

      // The completion phase is only honest when every plan step is terminal
      // in the merged view of the chain and the carried provenance: an update
      // whose base receipts are absent, or a resource whose terminal outcome
      // never landed, refuses instead of "finishing".
      if (!mergedComplete({ plan, chain, carried })) {
        fail('receipt_chain_incomplete',
          'The receipt chain is not complete enough to finish this job',
          { codes: chain.codes, resumeFrom: chain.resumeFrom });
      }

      const completePhase = normalized.kind === 'uninstall' ? 'uninstalled' : 'pending_deployment';
      checkpoint = advanceCheckpoint(checkpoint, {
        to: completePhase, now: time(),
        nextAction: normalized.kind === 'uninstall' ? 'none' : 'verify',
        lastCode: null,
        steps: mergedSteps({ plan, chain, carried,
          attempts: await attemptMapFor({ approval, plan }) })
      });
      await store.saveJob(checkpoint);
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
      const chain = await chainFor({
        manifest: normalized, approval, baseManifest, baseApproval, history: phases, at: time()
      });
      if (!chain.requiresReconciliation.length) {
        fail('reconcile_not_needed', 'No recorded outcome is ambiguous');
      }
      const plan = requirePlanDigest(
        planFor({ manifest: normalized, preflight, baseManifest, currentManifest }), checkpoint);

      // Reconciliation is a read-back; it never dispatches a write, so no
      // permit and no live fence are involved.
      const digestSet = [
        ...chainApprovalDigests({ approval, baseApproval, history: phases }),
        ...checkpoint.priorApprovalDigests
      ];
      const resolved = [];
      const inconclusive = [];
      const unresolved = [];
      for (const key of chain.requiresReconciliation) {
        const step = mutationStepFor(plan, key);
        if (!step) fail('reconcile_step_unknown', 'No plan step for the ambiguous resource ' + key);
        const receipts = (await store.receiptsForApproval(approval.approvalDigest))
          .filter(receipt => receipt.resourceKey === key && receipt.outcome === 'unknown');
        const receipt = receipts.at(-1);
        if (!receipt) fail('reconcile_not_needed', 'No ambiguous receipt for ' + key);
        const adapter = registry.adapterFor(step.provider);
        // The last verified state before the attempt: the honest dividing
        // line between "the approved change is not in effect" and "someone
        // changed this resource, not provably this attempt".
        const priorReceipt = await terminalReceiptFor({
          digestSet: [...new Set(digestSet)], resourceKey: key, before: receipt.startedAt
        });
        const outcome = await reconcileUnknownAttempt({
          manifest: normalized, approval, baseManifest, receipt, adapter,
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
      if (unresolved.length) {
        checkpoint = advanceCheckpoint(checkpoint, {
          to: checkpoint.phase, now: time(),
          lastCode: 'reconcile_unresolved', nextAction: 'owner_decision'
        });
        await store.saveJob(checkpoint);
        return deepFreeze({ checkpoint, resolved, inconclusive, unresolved });
      }
      if (inconclusive.length) {
        checkpoint = advanceCheckpoint(checkpoint, {
          to: checkpoint.phase, now: time(),
          lastCode: 'reconcile_inconclusive', nextAction: 'reconcile'
        });
        await store.saveJob(checkpoint);
        return deepFreeze({ checkpoint, resolved, inconclusive, unresolved });
      }
      const resumePhase = normalized.kind === 'uninstall' ? 'uninstalling' : 'provisioning';
      checkpoint = advanceCheckpoint(checkpoint, {
        to: resumePhase, now: time(), lastCode: null, nextAction: 'resume'
      });
      await store.saveJob(checkpoint);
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
      const chain = await chainFor({
        manifest: normalized, approval, baseManifest, baseApproval, history: phases, at: time()
      });
      if (!chain.ok) {
        fail('receipt_chain_invalid', 'The recorded receipts do not validate');
      }
      const plan = requirePlanDigest(
        planFor({ manifest: normalized, preflight, baseManifest, currentManifest }), checkpoint);
      const carried = await carriedFor({ checkpoint, manifest: normalized, baseManifest });
      if (!mergedComplete({ plan, chain, carried })) {
        fail('receipt_chain_incomplete', 'The receipt chain is not complete enough to verify');
      }
      const digestSet = [
        ...chainApprovalDigests({ approval, baseApproval, history: phases }),
        ...checkpoint.priorApprovalDigests
      ];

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
          await store.saveJob(checkpoint);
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
          await store.saveJob(checkpoint);
          throw error;
        }
        // The read-back must match the exact resource the approved run
        // created: the immutable provider id, the recorded output digest and,
        // where the run pinned a deployment revision (a GitHub commit SHA),
        // that revision — presence alone proves nothing.
        const provenance = await terminalReceiptFor({
          digestSet: [...new Set(digestSet)], resourceKey: step.resourceKey
        });
        if (!provenance ||
            !observation.provider ||
            observation.provider.resourceId !== provenance.provider.resourceId ||
            observation.provider.resourceName !== provenance.provider.resourceName ||
            !observation.output ||
            observation.output.digest !== provenance.output.digest ||
            (provenance.output.revision !== null &&
              observation.output.revision !== provenance.output.revision)) {
          const error = new OrchestrationError('verification_mismatch',
            'The read-back of ' + step.resourceKey +
              ' does not match the resource and revision the approved run recorded',
            { resourceKey: step.resourceKey });
          checkpoint = advanceCheckpoint(checkpoint, {
            to: 'failed', now: time(),
            lastCode: 'verification_mismatch', nextAction: 'owner_decision'
          });
          await store.saveJob(checkpoint);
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
      checkpoint = advanceCheckpoint(checkpoint, {
        to: 'live', now: time(), nextAction: 'none', lastCode: null
      });
      await store.saveJob(checkpoint);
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
