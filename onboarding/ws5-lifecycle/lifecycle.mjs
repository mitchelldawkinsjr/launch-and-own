// WS5 — the lifecycle manager.
//
// One surface for the browser activation shell (WS6) and the wiring stream:
// the WS4 engine phases wrapped in the WS5 lifecycle guarantees, so a
// caller cannot reach the engine without them:
//
//   every call          serialized per job; duplicate clicks answered from
//                       the honest checkpoint (`activation.mjs`)
//   update decisions    gated on a verified-`live`, undrifted base
//                       (`versions.mjs`) at review AND authorization
//   every execution     pinned at authorization, re-asserted before any
//                       further dispatch (`versions.mjs`)
//   uninstall/rollback  destructive data disposal gated on a fresh export
//                       record or the explicit acknowledgement (`export.mjs`)
//   rollback            the WS5 rollback of a failed provision run, with the
//                       failed job annotated honestly when it resolves
//
// Nothing here owns a route, a credential or a provider call: the engine,
// registry, store, evidence collector, export function and clock are
// injected exactly as WS4 injects them.

import {
  buildMutationPlan,
  validateMutationPlan
} from '../ws4-orchestration/plans.mjs';
import {
  advanceCheckpoint,
  isJobId,
  newCheckpoint,
  validateCheckpoint
} from '../ws4-orchestration/checkpoints.mjs';
import {
  buildConsentRecords,
  buildReviewBundle,
  consentDigestsOf,
  assertConsentBound,
  assertConsentRecordsReady
} from '../ws4-orchestration/review.mjs';
import { createActivationGateway } from './activation.mjs';
import {
  assertRollbackEligible,
  buildRollbackPlan,
  classifyFailedRun,
  createRollbackRunner,
  rollbackManifestFromPlan,
  validateRollbackPlan
} from './rollback.mjs';
import {
  assertDataDisposalSafe,
  buildExportObligation,
  createExportLedger,
  runDataExport
} from './export.mjs';
import {
  assertBaseUndrifted,
  assertBaseVerifiedLive,
  createVersionLedger,
  executionPin,
  updateTouches
} from './versions.mjs';
import { fail } from '../ws4-orchestration/errors.mjs';
import {
  buildPreflightReport,
  deepFreeze,
  digestOf,
  manifestDigest,
  sameFence,
  validateManifest,
  verifyApproval
} from '../../src/ws2-provisioning/index.mjs';
import { invokeAdapter, getService } from '../../src/ws2-provisioning/index.mjs';
import { adapterContext } from '../ws4-orchestration/dispatch.mjs';
import { SERVICE_COST_POLICY } from '../../src/ws3-security/index.mjs';

export const LIFECYCLE_VERSION = 1;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function createLifecycleManager({
  engine, store, registry, now, collectEvidence, collectConsentInputs,
  readAttemptEvidence, exportData, clickTtlSeconds, exportTtlSeconds
} = {}) {
  if (!engine || typeof engine.preflightJob !== 'function') {
    fail('invalid_lifecycle', 'The lifecycle manager wraps a provisioning engine');
  }
  if (typeof now !== 'function') fail('invalid_lifecycle', 'A clock function is required');

  const time = () => {
    const value = now();
    if (!Number.isSafeInteger(value) || value < 1) {
      fail('invalid_lifecycle_time', 'The clock must return epoch seconds');
    }
    return value;
  };

  const gateway = createActivationGateway({ engine, store, now, ...(clickTtlSeconds ? { ttlSeconds: clickTtlSeconds } : {}) });
  const rollbackRunner = createRollbackRunner({
    store, registry, now, collectEvidence, readAttemptEvidence, collectConsentInputs
  });
  const exportLedger = createExportLedger();
  const versionLedger = createVersionLedger();

  async function loadJob(jobId) {
    if (!isJobId(jobId)) fail('job_unknown', 'Unknown job ' + String(jobId));
    const checkpoint = store.readJob(jobId);
    if (!checkpoint) fail('job_unknown', 'Unknown job ' + String(jobId));
    return validateCheckpoint(checkpoint);
  }

  async function deriveConsent(manifest) {
    let inputs;
    if (SERVICE_COST_POLICY[manifest.service]?.review === 'reviewed') {
      if (typeof collectConsentInputs !== 'function') {
        fail('cost_review_required', 'The server must collect cost evidence for this account');
      }
      inputs = await collectConsentInputs({ manifest });
    }
    return buildConsentRecords({
      manifest, now: time(),
      planEvidence: inputs?.planEvidence, usage: inputs?.usage,
      budgetAcknowledged: inputs?.budgetAcknowledged,
      costAcknowledgement: true, privacyAcknowledgement: true
    });
  }

  // ------------------------------------------------------------- click entry

  async function beginActivation({ jobId, manifest, snapshot, clickKey } = {}) {
    return gateway.begin({ jobId, manifest, snapshot, clickKey });
  }

  async function cancelActivation({ jobId } = {}) {
    return gateway.cancel({ jobId });
  }

  // ----------------------------------------------------------- update gates

  // A safe update builds on a verified, undrifted base. Run at review and
  // again at authorization — the world may move between the two.
  async function safeUpdateGates({ manifest, baseManifest, baseApproval, currentManifest }) {
    const normalized = validateManifest(manifest);
    if (normalized.kind !== 'update') return null;
    if (!baseManifest || !isPlainObject(baseApproval)) {
      fail('invalid_update_input', 'A safe update names its base manifest and approval');
    }
    assertBaseVerifiedLive({ store, baseManifest, baseApproval });
    const baseJob = store.jobForApproval(baseApproval.approvalDigest);
    const digests = [baseApproval.approvalDigest, ...(baseJob?.priorApprovalDigests ?? [])];
    const receipts = [];
    for (const digest of digests) {
      receipts.push(...store.receiptsForApproval(digest));
    }
    const touches = updateTouches({
      currentManifest: currentManifest ?? baseManifest, nextManifest: normalized
    });
    await assertBaseUndrifted({
      baseManifest, baseApproval, receipts, registry, resourceKeys: touches
    });
    return deepFreeze({ touches });
  }

  // ------------------------------------------------------- engine wrappers

  async function reviewJob(input = {}) {
    const gates = await safeUpdateGates(input);
    const outcome = await gateway.call(input.jobId, 'reviewJob', input);
    if (validateManifest(input.manifest).kind === 'uninstall') {
      const obligation = buildExportObligation({
        manifest: input.manifest, ...(input.baseManifest ? { baseManifest: input.baseManifest } : {})
      });
      return deepFreeze({ ...outcome, ...(gates ? { updateTouches: gates.touches } : {}),
        exportObligation: obligation });
    }
    return deepFreeze({ ...outcome, ...(gates ? { updateTouches: gates.touches } : {}) });
  }

  async function authorizeJob(input = {}) {
    await safeUpdateGates(input);
    if (validateManifest(input.manifest).kind === 'uninstall') {
      assertDataDisposalSafe({
        manifest: input.manifest, ...(input.baseManifest ? { baseManifest: input.baseManifest } : {}),
        ledger: exportLedger, now: time()
      });
    }
    const outcome = await gateway.call(input.jobId, 'authorizeJob', input);
    if (outcome.status !== 'applied') return outcome;
    // The approval was consumed atomically: pin the execution context now.
    versionLedger.record({
      executionId: outcome.result.execution.executionId,
      pin: executionPin({ manifest: input.manifest, registry })
    });
    return outcome;
  }

  async function assertRunnableUnderPin(input) {
    const executionId = input.execution?.executionId;
    if (typeof executionId !== 'string') {
      fail('invalid_run_input', 'A run presents its approved execution');
    }
    versionLedger.assertCurrent({ executionId, manifest: input.manifest, registry });
    const normalized = validateManifest(input.manifest);
    if (normalized.kind === 'uninstall') {
      assertDataDisposalSafe({
        manifest: normalized, ...(input.baseManifest ? { baseManifest: input.baseManifest } : {}),
        ledger: exportLedger, now: time()
      });
    }
  }

  async function runJob(input = {}) {
    await assertRunnableUnderPin(input);
    return gateway.call(input.jobId, 'runJob', input);
  }

  async function resumeJob(input = {}) {
    await assertRunnableUnderPin(input);
    return gateway.call(input.jobId, 'resumeJob', input);
  }

  async function verifyJob(input = {}) {
    return gateway.call(input.jobId, 'verifyJob', input);
  }

  async function reconcileJob(input = {}) {
    return gateway.call(input.jobId, 'reconcileJob', input);
  }

  // ------------------------------------------------------------- data export

  async function runExport({ manifest, baseManifest = null, resourceKeys } = {}) {
    const record = await runDataExport({
      manifest, ...(baseManifest ? { baseManifest } : {}), resourceKeys,
      exportData, now: time(), ...(exportTtlSeconds ? { ttlSeconds: exportTtlSeconds } : {})
    });
    exportLedger.save(record);
    return deepFreeze({ record });
  }

  async function runReviewedExport({
    jobId, manifest, preflight, approval, baseManifest, baseApproval, reviewedCheckpoint, isCurrent
  } = {}) {
    return gateway.locked(jobId, async () => {
      const normalized = validateManifest(manifest);
      const base = validateManifest(baseManifest);
      const obligation = buildExportObligation({ manifest: normalized, baseManifest: base });
      if (!obligation.destructive || !sameFence(normalized.fence, base.fence) ||
          normalized.base.manifestDigest !== manifestDigest(base) ||
          normalized.base.approvalDigest !== baseApproval?.approvalDigest ||
          normalized.base.artifactDigest !== (base.artifact.digest ?? digestOf(base.artifact))) {
        fail('invalid_export_manifest', 'The export must cover the exact reviewed uninstall and its base');
      }

      const consent = await deriveConsent(normalized);
      assertConsentRecordsReady(consent);
      const consumedApprovalIds = await store.consumedApprovals();
      const checkpoint = await loadJob(jobId);
      const at = time();
      if (typeof isCurrent !== 'function' || !isCurrent() || !reviewedCheckpoint ||
          digestOf(checkpoint) !== digestOf(reviewedCheckpoint) ||
          checkpoint.executionId !== null || checkpoint.decision !== 'uninstall' ||
          checkpoint.manifestDigest !== manifestDigest(normalized) ||
          checkpoint.reviewApprovalId !== approval?.approvalId ||
          checkpoint.reviewApprovalDigest !== approval?.approvalDigest || at >= checkpoint.expiresAt ||
          digestOf(checkpoint.consentDigests) !== digestOf(consentDigestsOf(consent))) {
        fail('export_review_changed', 'The export needs the current reviewed uninstall and consent');
      }
      const verified = verifyApproval({
        approval, manifest: normalized, preflight, baseManifest: base, consumedApprovalIds, now: at
      });
      if (!verified.ok) fail(verified.code, 'The reviewed export approval is no longer valid');
      assertBaseVerifiedLive({ store, baseManifest: base, baseApproval });
      if (store.jobForApproval(baseApproval.approvalDigest)?.approvalDigest !== baseApproval.approvalDigest) {
        fail('base_not_verified', 'The export must use the active verified base approval');
      }

      return runExport({ manifest: normalized, baseManifest: base, resourceKeys: obligation.resourceKeys });
    });
  }

  function exportObligationFor({ manifest, baseManifest = null }) {
    return buildExportObligation({
      manifest, ...(baseManifest ? { baseManifest } : {})
    });
  }

  // ---------------------------------------------------------------- rollback

  // Classify a failed run and stage its rollback: the WS5 rollback plan the
  // owner sees, the WS2 uninstall-kind manifest that carries their decision,
  // a fresh job checkpoint seeded at `failed`, and the review bundle whose
  // exact approval envelope the owner decides on.
  async function prepareRollback({
    jobId, manifest, approval, snapshot, rollbackJobId, approvalId
  } = {}) {
    const at = time();
    const source = await loadJob(jobId);
    assertRollbackEligible({ checkpoint: source, at });
    const normalized = validateManifest(manifest);
    if (manifestDigest(normalized) !== source.manifestDigest ||
        approval.approvalDigest !== source.approvalDigest) {
      fail('checkpoint_binding_mismatch',
        'The presented manifest or approval differs from the failed job\'s');
    }
    if (!isJobId(rollbackJobId)) fail('invalid_checkpoint', 'rollbackJobId is invalid');
    if (!isPlainObject(snapshot)) fail('invalid_snapshot', 'A capability snapshot is required');

    const receipts = [];
    for (const digest of [source.approvalDigest, ...source.priorApprovalDigests]) {
      receipts.push(...store.receiptsForApproval(digest));
    }

    const service = getService(normalized.service);
    const observe = async ({ resourceKey }) => {
      const descriptor = service.resources.find(resource => resource.key === resourceKey);
      const adapter = registry.adapterFor(descriptor.provider);
      const context = adapterContext({ manifest: normalized, approval, resourceKey });
      return invokeAdapter(adapter, {
        method: 'observe', context, manifest: normalized, approval
      });
    };

    const classification = await classifyFailedRun({
      manifest: normalized, approval, receipts, observe
    });
    const rollbackPlan = buildRollbackPlan({
      manifest: normalized, approval, classification
    });
    validateRollbackPlan(rollbackPlan);

    // A run whose created resources were all customer-modified, already
    // removed, or reserved to the owner by the catalogue has nothing this
    // rollback may write. No manifest, no approval, no execution: the honest
    // resolution is the record itself, annotated on the failed job.
    if (rollbackPlan.deletions.length === 0) {
      const annotated = await recordRollbackResolution({ jobId, code: 'rolled_back' });
      return deepFreeze({
        noWritesNeeded: true, sourceJobId: jobId, rollbackPlan,
        checkpoint: annotated
      });
    }

    const { manifest: rollbackManifest, dataKeys } = rollbackManifestFromPlan({
      plan: rollbackPlan, baseManifest: normalized
    });

    const preflight = buildPreflightReport({
      manifest: rollbackManifest, capabilitySnapshot: snapshot, now: time()
    });
    const checkpoint = newCheckpoint({
      jobId: rollbackJobId,
      service: rollbackManifest.service,
      decision: 'uninstall',
      fence: rollbackManifest.fence,
      manifest: rollbackManifest,
      capabilityDigest: preflight.digest,
      phase: 'failed',
      issuedAt: time()
    });
    await store.saveJob(checkpoint, { expected: null });

    const plan = buildMutationPlan({
      manifest: rollbackManifest, preflight, baseManifest: normalized
    });
    validateMutationPlan(plan);
    const consent = await deriveConsent(rollbackManifest);
    const digests = consentDigestsOf(consent);
    const { bundle, approvalRequest } = buildReviewBundle({
      manifest: rollbackManifest, preflight, plan, consent,
      approvalId, issuedAt: time(), baseManifest: normalized
    });

    const reviewed = advanceCheckpoint(await loadJob(rollbackJobId), {
      to: 'failed', now: time(), nextAction: 'await_approval',
      planDigest: plan.planDigest,
      consentDigests: digests,
      reviewApprovalId: approvalRequest.approvalId,
      reviewApprovalDigest: approvalRequest.approvalDigest,
      reviewExpiresAt: approvalRequest.expiresAt
    });
    await store.saveJob(reviewed, { expected: checkpoint });

    return deepFreeze({
      sourceJobId: jobId,
      rollbackJobId,
      rollbackPlan,
      rollbackManifest,
      preflight,
      plan,
      review: bundle,
      approvalRequest,
      consent,
      dataKeys,
      checkpoint: reviewed
    });
  }

  async function authorizeRollback(input = {}) {
    return gateway.locked(input.jobId, async () => {
      const outcome = await rollbackRunner.authorizeRollback(input);
      versionLedger.record({
        executionId: outcome.execution.executionId,
        pin: executionPin({ manifest: input.manifest, registry })
      });
      return outcome;
    });
  }

  async function runRollback(input = {}) {
    return gateway.locked(input.jobId, async () => {
      const outcome = await rollbackRunner.runRollback({
        ...input,
        onStepStart: async () => {
          // Per-step gates: the pin and the data disposal are re-asserted
          // before every destructive dispatch, at that step's own clock.
          versionLedger.assertCurrent({
            executionId: input.execution.executionId, manifest: input.manifest, registry
          });
          assertDataDisposalSafe({
            manifest: input.manifest,
            ...(input.baseManifest ? { baseManifest: input.baseManifest } : {}),
            ledger: exportLedger, now: time()
          });
        }
      });
      // The failed job's own checkpoint records how it was resolved — it
      // is never rewritten to claim success.
      if (input.sourceJobId && ['uninstalled', 'failed'].includes(outcome.checkpoint.phase)) {
        await recordRollbackResolution({
          jobId: input.sourceJobId,
          code: outcome.checkpoint.phase === 'uninstalled' ? 'rolled_back' : 'rollback_failed'
        });
      }
      return outcome;
    });
  }

  async function reconcileRollback(input = {}) {
    return gateway.locked(input.jobId, () => rollbackRunner.reconcileRollback(input));
  }

  // Rollback resolution, recorded honestly on the failed job: the run's own
  // checkpoint (never rewritten to claim success) carries `rolled_back` so
  // the activation gateway stops gating new Add clicks on it.
  async function recordRollbackResolution({ jobId, code }) {
    const source = await loadJob(jobId);
    if (source.phase !== 'failed') return source;
    const at = time();
    if (at >= source.expiresAt) return source;
    const annotated = advanceCheckpoint(source, {
      to: 'failed', now: at, lastCode: code, nextAction: 'none'
    });
    await store.saveJob(annotated, { expected: source });
    return annotated;
  }

  async function stateOf(jobId) {
    return gateway.stateOf(jobId);
  }

  return deepFreeze({
    v: LIFECYCLE_VERSION,
    gateway,
    exportLedger,
    versionLedger,
    beginActivation,
    cancelActivation,
    reviewJob,
    authorizeJob,
    runJob,
    resumeJob,
    verifyJob,
    reconcileJob,
    runExport,
    runReviewedExport,
    exportObligationFor,
    prepareRollback,
    authorizeRollback,
    runRollback,
    reconcileRollback,
    recordRollbackResolution,
    stateOf
  });
}
