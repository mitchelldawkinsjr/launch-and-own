// WS5 — rollback of a failed provisioning run.
//
// WS4 recovers a *complete* lifecycle: resume, reauthorization and
// reconciliation bring a job's own execution to a terminal state. What it
// deliberately does not do is undo a run that failed halfway — the WS2
// receipt chain refuses an uninstall whose base phase is incomplete, so the
// engine cannot express "delete the two resources this failed run created
// and keep everything else". That is this module's one job, under the same
// contracts:
//
//   classify  Every resource of the failed manifest is classified from the
//             run's own receipts plus a live read-back:
//               applied + unmodified since the receipt  -> delete (the run
//                                                         created it)
//               applied + modified or identity-drifted -> retain: never a
//                                                         destructive write
//               reused                                  -> retain: it
//                                                         pre-existed the run
//               never applied / failed attempts         -> untouched
//             An `unknown` receipt refuses the whole plan: reconcile first.
//   plan      The rollback plan is a redacted, digest-bound record that
//             cites, for every deletion, the exact source receipt that
//             proves the approved run created the resource and the exact
//             provider identity it will remove.
//   manifest  The deletions become a WS2 uninstall-kind manifest (the only
//             contract shape that can approve a removal), reviewed through
//             the WS4 review bundle and authorized through the same atomic
//             `startExecution` — a fresh owner approval, consumed once.
//   run       Deletes dispatch through the same discipline as the engine:
//             WS3 live fence, one single-use permit per operation attempt,
//             in-flight unknown receipt persisted before the adapter call,
//             immutable pre-bound removal target, reconciliation of an
//             ambiguous response before anything else moves.
//
// The failed job itself is never rewritten to claim success: after a
// completed rollback its checkpoint records `rolled_back` (nextAction
// `none`) so the activation gateway stops gating new Add clicks on it.

import {
  buildMutationPlan,
  bindMutationPlan,
  validateMutationPlan
} from '../ws4-orchestration/plans.mjs';
import {
  assertConsentBound,
  assertConsentRecordsReady,
  consentDigestsOf
} from '../ws4-orchestration/review.mjs';
import {
  advanceCheckpoint,
  isJobId,
  validateCheckpoint,
  stepStateFor
} from '../ws4-orchestration/checkpoints.mjs';
import {
  INFLIGHT_REASON,
  adapterContext,
  attemptNonce,
  attemptReceiptId,
  receiptEnvelope,
  refusalAction
} from '../ws4-orchestration/dispatch.mjs';
import { reconcileUnknownAttempt } from '../ws4-orchestration/reconcile.mjs';
import { fail } from '../ws4-orchestration/errors.mjs';
import {
  canTransition,
  createServiceManifest,
  deepFreeze,
  digestOf,
  fenceDigest,
  getOperation,
  getService,
  invokeAdapter,
  isDigest,
  manifestDigest,
  reverseOrder,
  buildResourceGraph,
  validateManifest,
  verifyApproval,
  verifyReceiptChain
} from '../../src/ws2-provisioning/index.mjs';
import { assertNoCredentialMaterial } from '../../src/ws2-provisioning/manifest.mjs';
import {
  SERVICE_COST_POLICY,
  assertExecutionIssuable,
  buildApprovedExecution,
  buildWritePermit,
  assertWritePermit,
  verifyLiveFence
} from '../../src/ws3-security/index.mjs';

export const ROLLBACK_VERSION = 1;
export const ROLLBACK_PLAN_KIND = 'launch-and-own-rollback-plan';
export const ROLLBACK_JOB_PHASE = 'failed';

const PLAN_KEYS = Object.freeze([
  'v', 'kind', 'service', 'siteId', 'fenceDigest', 'manifestDigest',
  'sourceApprovalDigest', 'planDigest', 'dispositions', 'deletions', 'cascaded',
  'retained', 'absent', 'untouched', 'order'
]);
const ENTRY_KEYS = Object.freeze([
  'resourceKey', 'action', 'reasonCode', 'sourceReceiptId', 'provider'
]);
const DELETION_KEYS = Object.freeze([
  'resourceKey', 'operationId', 'provider', 'targetProvider', 'sourceReceiptId'
]);
const REASON_CODES = Object.freeze([
  'created_unmodified', 'pre_existing', 'not_created', 'already_disposed',
  'modified_after_run', 'identity_drift', 'already_absent', 'observation_failed',
  'contract_retained', 'manual_resource', 'cascades_with_parent'
]);
const ACTIONS = Object.freeze(['delete', 'cascade', 'retain', 'none']);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function exactKeys(value, expected) {
  return isPlainObject(value) &&
    Object.keys(value).sort().join(',') === [...expected].sort().join(',');
}

function descriptorFor(service, key) {
  const descriptor = service.resources.find(resource => resource.key === key);
  if (!descriptor) fail('unknown_resource', 'Unknown resource ' + String(key));
  return descriptor;
}

function artifactDigestOf(manifest) {
  return manifest.artifact.digest ?? digestOf(manifest.artifact);
}

function terminalReceiptFor(receipts, resourceKey) {
  return receipts.findLast(receipt => receipt.resourceKey === resourceKey &&
    ['applied', 'reused'].includes(receipt.outcome)) ?? null;
}

function revisionOf(receipts, resourceKey) {
  const receipt = terminalReceiptFor(receipts, resourceKey);
  return receipt?.output.revision ?? 'none';
}

// ---------------------------------------------------------------- eligibility

export function assertRollbackEligible({ checkpoint, at } = {}) {
  const normalized = validateCheckpoint(checkpoint);
  if (normalized.decision !== 'provision') {
    fail('rollback_not_applicable', 'Only a failed provision run can be rolled back');
  }
  if (normalized.phase !== 'failed') {
    fail('rollback_not_applicable',
      'Rollback is for a failed run (phase ' + normalized.phase + '); ' +
        'resume, reconcile or reauthorize it instead');
  }
  if (normalized.executionId === null || normalized.approvalDigest === null) {
    fail('rollback_not_applicable', 'The failed run never started an execution');
  }
  if (at >= normalized.expiresAt) {
    fail('checkpoint_expired', 'The job checkpoint has expired; it needs a fresh review');
  }
  return normalized;
}

// ---------------------------------------------------------------- classification

// `observe({ resourceKey })` returns the WS2 observation shape
// { found, provider, output, error } for the live resource, read through the
// provider registry by the lifecycle manager. Nothing here calls a provider
// itself.
export async function classifyFailedRun({ manifest, approval, receipts, observe } = {}) {
  const normalized = validateManifest(manifest);
  if (normalized.kind !== 'provision') {
    fail('invalid_rollback_source', 'Rollback classifies a provision manifest');
  }
  if (typeof observe !== 'function') {
    fail('invalid_rollback_observer', 'A live read-back function is required');
  }
  const chain = verifyReceiptChain({ manifest: normalized, approval, receipts });
  if (!chain.ok) {
    fail('receipt_chain_invalid',
      'The failed run\'s receipts do not validate: ' + (chain.codes[0]?.code ?? 'unknown'),
      { codes: chain.codes });
  }
  // An ambiguous outcome anywhere in the failed run is unresolved history:
  // the rollback must not plan around it (WS2 §15 — reconcile first).
  if (chain.requiresReconciliation.length) {
    fail('reconcile_required_before_rollback',
      'Reconcile the ambiguous outcome of ' + chain.requiresReconciliation.join(', ') +
        ' before planning a rollback',
      { resources: chain.requiresReconciliation });
  }

  const service = getService(normalized.service);
  const entries = [];

  for (const key of buildResourceGraph(normalized).order) {
    const descriptor = descriptorFor(service, key);
    if (descriptor.manual) {
      entries.push({ resourceKey: key, action: 'none', reasonCode: 'manual_resource',
        sourceReceiptId: null, provider: null });
      continue;
    }
    const state = chain.resources[key];
    const receipt = terminalReceiptFor(receipts, key);

    if (descriptor.uninstall.disposition === 'cascade') {
      // A cascaded resource is destroyed with its parent, if the parent is
      // being deleted at all. It has no remove operation of its own.
      entries.push({ resourceKey: key, action: 'cascade', reasonCode: 'cascades_with_parent',
        sourceReceiptId: receipt?.receiptId ?? null, provider: receipt?.provider ?? null });
      continue;
    }

    if (state?.state === 'reused') {
      entries.push({ resourceKey: key, action: 'retain', reasonCode: 'pre_existing',
        sourceReceiptId: receipt?.receiptId ?? null, provider: receipt?.provider ?? null });
      continue;
    }
    if (state?.state !== 'applied' || !receipt) {
      // pending, failed attempts, partial: the run never recorded a terminal
      // application, so it created nothing at the provider for this key.
      entries.push({ resourceKey: key, action: 'none', reasonCode: 'not_created',
        sourceReceiptId: null, provider: null });
      continue;
    }

    // The run created this resource. A delete is only safe when the live
    // read-back still matches the receipt exactly; every divergence — the
    // customer changed it, removed it, or the provider identity moved —
    // keeps it out of destructive scope.
    const observation = await observe({ resourceKey: key });
    if (observation.error) {
      entries.push({ resourceKey: key, action: 'retain', reasonCode: 'observation_failed',
        sourceReceiptId: receipt.receiptId, provider: receipt.provider });
      continue;
    }
    if (!observation.found) {
      entries.push({ resourceKey: key, action: 'none', reasonCode: 'already_absent',
        sourceReceiptId: receipt.receiptId, provider: receipt.provider });
      continue;
    }
    if (!observation.provider || observation.provider.resourceId !== receipt.provider.resourceId) {
      entries.push({ resourceKey: key, action: 'retain', reasonCode: 'identity_drift',
        sourceReceiptId: receipt.receiptId, provider: receipt.provider });
      continue;
    }
    if (!observation.output || observation.output.digest !== receipt.output.digest ||
        (receipt.output.revision !== null &&
          observation.output.revision !== receipt.output.revision)) {
      entries.push({ resourceKey: key, action: 'retain', reasonCode: 'modified_after_run',
        sourceReceiptId: receipt.receiptId, provider: receipt.provider });
      continue;
    }

    // The contract, not the rollback, decides what may ever be deleted: a
    // resource the catalogue reserves to the owner (git history, the
    // repository) is retained even when the failed run created it.
    if (descriptor.uninstall.disposition !== 'delete') {
      entries.push({ resourceKey: key, action: 'retain', reasonCode: 'contract_retained',
        sourceReceiptId: receipt.receiptId, provider: receipt.provider });
      continue;
    }
    if (!descriptor.operations.remove) {
      fail('delete_operation_missing', 'Resource ' + key + ' has no delete operation');
    }
    entries.push({ resourceKey: key, action: 'delete', reasonCode: 'created_unmodified',
      sourceReceiptId: receipt.receiptId, provider: receipt.provider });
  }

  // Cascade entries follow their parent: the cascade only applies when the
  // resource it is destroyed with is actually being deleted.
  const byKey = new Map(entries.map(entry => [entry.resourceKey, entry]));
  for (const entry of entries) {
    if (entry.action !== 'cascade') continue;
    const descriptor = descriptorFor(service, entry.resourceKey);
    const parent = byKey.get(descriptor.uninstall.cascadeWith);
    if (parent?.action !== 'delete') {
      entry.action = 'none';
    }
  }
  return deepFreeze({
    entries: Object.freeze(entries.map(entry => deepFreeze({ ...entry }))),
    chain
  });
}

// ---------------------------------------------------------------------- plan

export function buildRollbackPlan({ manifest, approval, classification } = {}) {
  const normalized = validateManifest(manifest);
  const service = getService(normalized.service);
  if (!Array.isArray(classification?.entries)) {
    fail('invalid_classification', 'A rollback plan needs the run classification');
  }
  const dispositions = {};
  const deletions = [];
  const cascaded = [];
  const retained = [];
  const absent = [];
  const untouched = [];

  for (const entry of classification.entries) {
    if (!exactKeys(entry, ENTRY_KEYS)) {
      fail('invalid_classification', 'A classification entry has unexpected fields');
    }
    if (!ACTIONS.includes(entry.action) || !REASON_CODES.includes(entry.reasonCode)) {
      fail('invalid_classification', 'Unknown classification action or reason');
    }
    const descriptor = descriptorFor(service, entry.resourceKey);
    if (entry.action === 'delete') {
      if (entry.reasonCode !== 'created_unmodified' ||
          typeof entry.sourceReceiptId !== 'string' || !entry.sourceReceiptId ||
          !isPlainObject(entry.provider) ||
          !['github', 'cloudflare'].includes(entry.provider.provider) ||
          typeof entry.provider.resourceId !== 'string' || !entry.provider.resourceId ||
          typeof entry.provider.resourceName !== 'string' || !entry.provider.resourceName) {
        fail('invalid_classification',
          'A deletion must cite the receipt and provider identity that prove the run created it');
      }
      dispositions[entry.resourceKey] = 'delete';
      deletions.push(deepFreeze({
        resourceKey: entry.resourceKey,
        operationId: descriptor.operations.remove,
        provider: descriptor.provider,
        targetProvider: deepFreeze({ ...entry.provider }),
        sourceReceiptId: entry.sourceReceiptId
      }));
      continue;
    }
    if (entry.action === 'cascade') {
      dispositions[entry.resourceKey] = 'cascade';
      cascaded.push(deepFreeze({
        resourceKey: entry.resourceKey, cascadedBy: descriptor.uninstall.cascadeWith
      }));
      continue;
    }
    if (entry.reasonCode === 'already_absent') absent.push(entry.resourceKey);
    else if (['not_created', 'manual_resource', 'cascades_with_parent'].includes(entry.reasonCode)) {
      untouched.push(entry.resourceKey);
    } else {
      retained.push(deepFreeze({
        resourceKey: entry.resourceKey, reasonCode: entry.reasonCode
      }));
    }
    dispositions[entry.resourceKey] = descriptor.uninstall.disposition === 'manual'
      ? 'manual' : 'retain';
  }

  const order = reverseOrder(buildResourceGraph(normalized).order)
    .filter(key => dispositions[key] === 'delete');
  const payload = deepFreeze({
    v: ROLLBACK_VERSION,
    kind: ROLLBACK_PLAN_KIND,
    service: normalized.service,
    siteId: normalized.fence.site.id,
    fenceDigest: fenceDigest(normalized.fence),
    manifestDigest: manifestDigest(normalized),
    sourceApprovalDigest: approval.approvalDigest,
    dispositions: deepFreeze({ ...dispositions }),
    deletions: Object.freeze(deletions),
    cascaded: Object.freeze(cascaded),
    retained: Object.freeze(retained),
    absent: Object.freeze(absent),
    untouched: Object.freeze(untouched),
    order: Object.freeze(order)
  });
  assertNoCredentialMaterial(payload, '$rollbackPlan');
  return deepFreeze({ ...payload, planDigest: digestOf(payload) });
}

export function validateRollbackPlan(plan) {
  if (!exactKeys(plan, PLAN_KEYS)) {
    fail('invalid_rollback_plan', 'Rollback plan has unexpected or missing fields');
  }
  if (plan.v !== ROLLBACK_VERSION || plan.kind !== ROLLBACK_PLAN_KIND) {
    fail('invalid_rollback_plan', 'Unsupported rollback plan version or kind');
  }
  for (const deletion of plan.deletions) {
    if (!exactKeys(deletion, DELETION_KEYS)) {
      fail('invalid_rollback_plan', 'A deletion has unexpected fields');
    }
    getOperation(deletion.operationId);
    if (typeof deletion.sourceReceiptId !== 'string' || !deletion.sourceReceiptId) {
      fail('invalid_rollback_plan', 'A deletion cites its source receipt');
    }
    if (!isPlainObject(deletion.targetProvider) ||
        !['github', 'cloudflare'].includes(deletion.targetProvider.provider) ||
        typeof deletion.targetProvider.resourceId !== 'string' ||
        typeof deletion.targetProvider.resourceName !== 'string') {
      fail('invalid_rollback_plan', 'A deletion names its immutable removal target');
    }
  }
  const { planDigest, ...envelope } = plan;
  if (!isDigest(planDigest) || digestOf(envelope) !== planDigest) {
    fail('invalid_rollback_plan', 'The rollback plan digest does not match its contents');
  }
  assertNoCredentialMaterial(plan, '$rollbackPlan');
  return deepFreeze(plan);
}

// ------------------------------------------------------- rollback manifest

// The rollback executes as a WS2 uninstall-kind manifest — the only contract
// shape that can approve a removal — built entirely from the classification.
export function rollbackManifestFromPlan({ plan, baseManifest } = {}) {
  const normalized = validateRollbackPlan(plan);
  const base = validateManifest(baseManifest);
  if (base.kind !== 'provision') {
    fail('invalid_rollback_source', 'The rollback base is the failed provision manifest');
  }
  if (base.service !== normalized.service) {
    fail('invalid_rollback_source', 'The rollback plan belongs to another service');
  }
  if (manifestDigest(base) !== normalized.manifestDigest) {
    fail('invalid_rollback_source', 'The rollback plan belongs to another manifest');
  }
  const service = getService(base.service);
  const dataKeys = Object.entries(normalized.dispositions)
    .filter(([, disposition]) => disposition === 'delete' || disposition === 'cascade')
    .map(([key]) => key)
    .filter(key => descriptorFor(service, key).uninstall.requiresDataDeletionAcknowledgement === true);
  const manifest = createServiceManifest({
    service: base.service,
    kind: 'uninstall',
    fence: base.fence,
    resources: { ...normalized.dispositions },
    facts: {
      ...base.facts,
      deleteData: dataKeys.length > 0
    },
    base: {
      manifestDigest: manifestDigest(base),
      artifactDigest: artifactDigestOf(base),
      approvalDigest: normalized.sourceApprovalDigest,
      revision: 'none'
    }
  });
  return deepFreeze({ manifest, dataKeys: Object.freeze(dataKeys.sort()) });
}

// -------------------------------------------------------------------- runner

export function createRollbackRunner({
  store, registry, now, collectEvidence, readAttemptEvidence, collectConsentInputs
} = {}) {
  if (!store || typeof store.readJob !== 'function') {
    fail('invalid_rollback_runner', 'A job store is required');
  }
  if (!registry || typeof registry.adapterFor !== 'function' ||
      typeof registry.assertOperationAllowed !== 'function') {
    fail('invalid_rollback_runner', 'A provider registry is required');
  }
  if (typeof collectEvidence !== 'function') {
    fail('invalid_rollback_runner', 'A server evidence collector is required');
  }
  if (typeof readAttemptEvidence !== 'function') {
    fail('invalid_rollback_runner', 'Attempt evidence is required for reconciliation');
  }
  if (typeof now !== 'function') fail('invalid_rollback_runner', 'A clock is required');

  const time = () => {
    const value = now();
    if (!Number.isSafeInteger(value) || value < 1) {
      fail('invalid_rollback_time', 'The clock must return epoch seconds');
    }
    return value;
  };

  async function loadJob(jobId) {
    if (!isJobId(jobId)) fail('job_unknown', 'Unknown job ' + String(jobId));
    const checkpoint = store.readJob(jobId);
    if (!checkpoint) fail('job_unknown', 'Unknown job ' + String(jobId));
    return validateCheckpoint(checkpoint);
  }

  async function saveProgress(checkpoint, progress) {
    const next = advanceCheckpoint(checkpoint, progress);
    await store.saveJob(next, { expected: checkpoint });
    return next;
  }

  // The receipt chain of a rollback: the failed base phase plus this
  // rollback's own deletions. `historyComplete` is deliberately NOT
  // required — the base phase is incomplete because the run failed; that is
  // exactly the situation the rollback exists for. Every other WS2 rule
  // still applies, including `delete_before_apply`: a deletion is only
  // chain-valid on top of the base's applied receipt for the same resource.
  async function chainFor({ manifest, approval, baseManifest, baseApproval, sourceJob, at }) {
    const superseded = {};
    const digests = [];
    if (sourceJob) {
      superseded[baseApproval.approvalDigest] = sourceJob.priorApprovalDigests;
      digests.push(...sourceJob.priorApprovalDigests);
    }
    digests.push(baseApproval.approvalDigest, approval.approvalDigest);
    const receipts = [];
    for (const digest of digests) {
      receipts.push(...store.receiptsForApproval(digest));
    }
    const chain = verifyReceiptChain({
      manifest, approval, receipts, baseManifest, baseApproval,
      supersededApprovals: superseded, now: at
    });
    if (!chain.ok) {
      fail('receipt_chain_invalid',
        'The rollback receipts do not validate: ' + (chain.codes[0]?.code ?? 'unknown'),
        { codes: chain.codes });
    }
    return { chain, receipts };
  }

  function stepsFromChain(plan, chain, receipts) {
    const byId = new Map(receipts.map(receipt => [receipt.receiptId, receipt]));
    return plan.steps.map(step => {
      const state = chain.resources[step.resourceKey];
      const receiptId = state?.receipts.at(-1) ?? null;
      const receipt = byId.get(receiptId);
      return stepStateFor(step.resourceKey, step.operationId,
        state?.state ?? 'pending', receipt?.attempt ?? 0, receiptId);
    });
  }

  async function recordRefusal(checkpoint, error, at) {
    if (!checkpoint || ['checkpoint_changed', 'attempt_active', 'reconcile_required',
      'store_receipt_duplicate', 'store_receipt_not_ambiguous', 'permit_step_terminal']
      .includes(error.code)) throw error;
    try {
      const reauthorize = typeof error.code === 'string' &&
        refusalAction(error.code, error.details) === 'reauthorize';
      const target = reauthorize && canTransition(checkpoint.phase, 'needs_reauthorization')
        ? 'needs_reauthorization' : checkpoint.phase;
      await store.saveJob(advanceCheckpoint(checkpoint, {
        to: target, now: at, lastCode: error.code,
        nextAction: reauthorize ? 'reauthorize' : 'owner_decision'
      }), { expected: checkpoint });
    } catch {
      // Recording must never mask the original refusal.
    }
    throw error;
  }

  // ---------------------------------------------------------------- authorize

  async function authorizeRollback({
    jobId, manifest, preflight, approval, consent, expected, baseManifest
  } = {}) {
    const at = time();
    const reviewed = await loadJob(jobId);
    let checkpoint = reviewed;
    try {
      if (at >= checkpoint.expiresAt) {
        fail('checkpoint_expired', 'The rollback review has expired; review it again');
      }
      const normalized = validateManifest(manifest);
      if (normalized.kind !== 'uninstall') {
        fail('invalid_rollback_manifest', 'A rollback executes an uninstall-kind manifest');
      }
      if (manifestDigest(normalized) !== checkpoint.manifestDigest ||
          preflight.digest !== checkpoint.capabilityDigest) {
        fail('checkpoint_binding_mismatch',
          'The rollback manifest or preflight differs from the reviewed one');
      }
      if (checkpoint.phase !== ROLLBACK_JOB_PHASE) {
        fail('rollback_not_applicable',
          'The rollback job is not awaiting its decision (phase ' + checkpoint.phase + ')');
      }
      if (checkpoint.reviewApprovalDigest === null) {
        fail('review_missing', 'This rollback has no recorded review to authorize');
      }
      if (approval.approvalId !== checkpoint.reviewApprovalId ||
          approval.approvalDigest !== checkpoint.reviewApprovalDigest) {
        fail('review_binding_mismatch',
          'The presented approval is not the envelope this rollback reviewed');
      }

      // Consent is re-derived from the current evidence, never a saved digest.
      if (!consent) fail('consent_required', 'Authorization needs the consent records the owner reviewed');
      let inputs;
      if (SERVICE_COST_POLICY[normalized.service]?.review === 'reviewed') {
        if (typeof collectConsentInputs !== 'function') {
          fail('cost_review_required', 'The server must collect cost evidence for this account');
        }
        inputs = await collectConsentInputs({ manifest: normalized });
      }
      const derived = assertConsentBound(consent, normalized, {
        now: at, planEvidence: inputs?.planEvidence, usage: inputs?.usage,
        budgetAcknowledged: inputs?.budgetAcknowledged
      });
      assertConsentRecordsReady(derived);
      const digests = consentDigestsOf(derived);
      if (digests.scope !== checkpoint.consentDigests.scope ||
          digests.cost !== checkpoint.consentDigests.cost ||
          digests.privacy !== checkpoint.consentDigests.privacy) {
        fail('consent_changed', 'The consent records differ from the ones the owner reviewed');
      }

      const verified = verifyApproval({
        approval, manifest: normalized, preflight, now: at,
        consumedApprovalIds: store.consumedApprovals(), baseManifest
      });
      if (!verified.ok) {
        fail(verified.code, 'The rollback approval was refused: ' + verified.code,
          { code: verified.code, detail: verified.detail });
      }
      assertExecutionIssuable({ approval, consumedApprovalIds: store.consumedApprovals() });
      const execution = buildApprovedExecution({
        approval, manifest: normalized, preflight, baseManifest, now: at
      });

      const plan = buildMutationPlan({ manifest: normalized, preflight, baseManifest });
      if (plan.planDigest !== checkpoint.planDigest) {
        fail('plan_changed', 'The rollback plan changed after the owner approved it');
      }
      validateMutationPlan(plan);
      const binding = bindMutationPlan(plan, { approval, execution });
      const steps = plan.steps.map(step =>
        stepStateFor(step.resourceKey, step.operationId, 'pending', 0, null));

      checkpoint = advanceCheckpoint(checkpoint, {
        to: 'uninstalling', now: at, nextAction: 'apply',
        approvalDigest: approval.approvalDigest,
        executionId: execution.executionId,
        sessionFacts: { epoch: expected.authorizationEpoch, sessionHash: expected.sessionHash },
        steps
      });
      // One atomic operation consumes the approval, records the execution and
      // saves the authorized checkpoint — or nothing at all.
      await store.startExecution({
        approval, execution, checkpoint, reviewedCheckpoint: reviewed,
        manifest: normalized, preflight, baseManifest, now: time()
      });
      return deepFreeze({ checkpoint, execution, plan, binding });
    } catch (error) {
      await recordRefusal(reviewed, error, time());
    }
  }

  // --------------------------------------------------------------------- run

  async function runRollback({
    jobId, manifest, preflight, approval, execution, expected,
    baseManifest, baseApproval, onStepStart = null
  } = {}) {
    let checkpoint = await loadJob(jobId);
    try {
      const at = time();
      if (at >= checkpoint.expiresAt) {
        fail('checkpoint_expired', 'The rollback checkpoint has expired; it needs a fresh review');
      }
      const normalized = validateManifest(manifest);
      if (manifestDigest(normalized) !== checkpoint.manifestDigest ||
          preflight.digest !== checkpoint.capabilityDigest ||
          approval.approvalDigest !== checkpoint.approvalDigest ||
          execution.executionId !== checkpoint.executionId) {
        fail('checkpoint_binding_mismatch',
          'The presented envelopes differ from the ones this rollback recorded');
      }
      if (expected.authorizationEpoch !== checkpoint.sessionFacts.epoch ||
          expected.sessionHash !== checkpoint.sessionFacts.sessionHash) {
        fail('authorization_binding_mismatch',
          'The session differs from the one that authorized this rollback');
      }
      if (!['uninstalling', 'failed'].includes(checkpoint.phase)) {
        fail('rollback_not_runnable',
          'The rollback is not runnable from phase ' + checkpoint.phase);
      }
      if (checkpoint.phase === 'failed') {
        // A retryable delete failure left the job at `failed`; a resume moves
        // it back to its write phase under the same execution.
        checkpoint = await saveProgress(checkpoint, {
          to: 'uninstalling', now: at, nextAction: 'apply', lastCode: null
        });
      }
      const plan = buildMutationPlan({ manifest: normalized, preflight, baseManifest });
      if (plan.planDigest !== checkpoint.planDigest) {
        fail('plan_changed', 'The mutation plan changed after the owner approved this rollback');
      }
      validateMutationPlan(plan);
      const sourceJob = store.jobForApproval(baseApproval.approvalDigest);

      let { chain, receipts } = await chainFor({
        manifest: normalized, approval, baseManifest, baseApproval, sourceJob, at: time()
      });
      const dispatched = [];

      for (const step of plan.steps) {
        const state = chain.resources[step.resourceKey];
        if (state?.state === 'deleted') continue;
        if (state?.state === 'unknown') {
          checkpoint = await saveProgress(checkpoint, {
            to: 'uninstalling', now: time(), lastCode: 'reconcile_required',
            nextAction: 'reconcile', steps: stepsFromChain(plan, chain, receipts)
          });
          return deepFreeze({ checkpoint, chain, dispatched, blocked: 'reconcile' });
        }

        // The immutable removal target: the provider identity the failed
        // run's own applied receipt recorded. A rollback never deletes a
        // resource it cannot prove this run created.
        const sourceReceipt = terminalReceiptFor(
          receipts.filter(receipt => receipt.approvalDigest === baseApproval.approvalDigest ||
            (sourceJob?.priorApprovalDigests ?? []).includes(receipt.approvalDigest)),
          step.resourceKey);
        if (!sourceReceipt || sourceReceipt.outcome !== 'applied') {
          fail('delete_target_unverified',
            'The deletion of ' + step.resourceKey + ' has no applied receipt from the failed run');
        }
        const boundTarget = sourceReceipt.provider;

        if (typeof onStepStart === 'function') {
          await onStepStart({ step, checkpoint });
        }

        const collect = () => collectEvidence({
          manifest: normalized, baseManifest,
          resourceKey: step.resourceKey, operationId: step.operationId, at: time()
        });
        const adapter = registry.adapterFor(step.provider);
        registry.assertOperationAllowed(step.provider, step.operationId);

        let attempt = 0;
        for (const receipt of store.receiptsForApproval(approval.approvalDigest)) {
          if (receipt.resourceKey === step.resourceKey &&
              receipt.operationId === step.operationId && receipt.attempt > attempt) {
            attempt = receipt.attempt;
          }
        }
        attempt += 1;
        const receiptId = attemptReceiptId({
          executionId: execution.executionId, resourceKey: step.resourceKey,
          operationId: step.operationId, attempt
        });
        const evidence = await collect();
        const dispatchAt = time();
        const authorization = verifyLiveFence({
          manifest: normalized, baseManifest, approval, expected, live: evidence,
          resourceKey: step.resourceKey, operationId: step.operationId, now: dispatchAt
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
          now: dispatchAt, baseManifest
        });
        const inflight = receiptEnvelope({
          manifest: normalized, approval,
          resourceKey: step.resourceKey, operationId: step.operationId,
          identityDigest: step.identityDigest, idempotencyKey: step.idempotencyKey,
          receiptId, attempt,
          result: deepFreeze({ outcome: 'unknown', provider: boundTarget, output: null, error: null }),
          startedAt: dispatchAt, finishedAt: dispatchAt,
          ambiguousReason: INFLIGHT_REASON, targetProvider: boundTarget
        });
        const token = Symbol();
        const receiptFor = (result, ambiguousReason = null) => receiptEnvelope({
          manifest: normalized, approval,
          resourceKey: step.resourceKey, operationId: step.operationId,
          identityDigest: step.identityDigest, idempotencyKey: step.idempotencyKey,
          receiptId, attempt, result,
          startedAt: dispatchAt, finishedAt: time(), ambiguousReason, targetProvider: boundTarget
        });

        let refusal = null;
        let final = null;
        try {
          const consumedPermitIds = await store.beginPermitAttempt({
            jobId,
            key: execution.executionId + ':' + step.resourceKey + ':' + step.operationId,
            permit, receipt: inflight, token, manifest: normalized, baseManifest
          });
          try {
            const live = await collect();
            const callAt = time();
            if (callAt >= checkpoint.expiresAt) {
              fail('checkpoint_expired', 'The rollback checkpoint expired mid-run');
            }
            assertWritePermit({
              permit, manifest: normalized, approval, preflight, execution,
              live, now: callAt, consumedPermitIds, approvalConsumed: true, baseManifest
            });
            const liveTarget = live.resources.find(resource =>
              resource.key === step.resourceKey && resource.resourceId === boundTarget.resourceId);
            if (!liveTarget) {
              fail('delete_target_changed',
                'The provider no longer reports the resource this run created; nothing is deleted');
            }
          } catch (error) {
            // The adapter was never called: a known, retryable refusal.
            const refused = receiptFor({
              outcome: 'failed', provider: null, output: null,
              error: { code: 'dispatch_refused', retryable: true }
            });
            await store.resolveReceipt(refused, { manifest: normalized, baseManifest, token });
            final = refused;
            refusal = error;
          }

          if (!refusal) {
            let result;
            let ambiguousReason = null;
            try {
              const context = adapterContext({
                manifest: normalized, approval, resourceKey: step.resourceKey, baseManifest
              });
              result = await invokeAdapter(adapter, {
                method: 'remove', context, manifest: normalized, baseManifest,
                approval, attemptId: receiptId, targetProvider: boundTarget
              });
            } catch (error) {
              ambiguousReason = error && typeof error.code === 'string'
                ? 'the provider response was not observed: ' + error.code
                : null;
              result = deepFreeze({ outcome: 'unknown', provider: boundTarget, output: null, error: null });
            }
            final = receiptFor(result, ambiguousReason);
            await store.resolveReceipt(final, { manifest: normalized, baseManifest, token });
            dispatched.push(step.resourceKey);
          }
        } finally {
          await store.endPermitAttempt({ receiptId, token });
        }

        // The persisted step state comes from the receipts as they now
        // stand — including the attempt just made.
        ({ chain, receipts } = await chainFor({
          manifest: normalized, approval, baseManifest, baseApproval, sourceJob, at: time()
        }));
        checkpoint = await saveProgress(checkpoint, {
          to: 'uninstalling', now: final.finishedAt, nextAction: 'apply',
          steps: stepsFromChain(plan, chain, receipts)
        });

        if (refusal) throw refusal;
        if (final.outcome === 'unknown') {
          checkpoint = await saveProgress(checkpoint, {
            to: 'uninstalling', now: time(), lastCode: 'reconcile_required',
            nextAction: 'reconcile'
          });
          return deepFreeze({ checkpoint, chain, dispatched, blocked: 'reconcile' });
        }
        if (final.outcome === 'failed') {
          checkpoint = await saveProgress(checkpoint, {
            to: 'failed', now: time(),
            lastCode: final.error?.code ?? 'provider_write_failed',
            nextAction: final.error?.retryable === true ? 'resume' : 'owner_decision',
            steps: stepsFromChain(plan, chain, receipts)
          });
          return deepFreeze({ checkpoint, chain, dispatched, blocked: 'failed' });
        }
      }

      const allDeleted = plan.steps.every(step =>
        chain.resources[step.resourceKey]?.state === 'deleted');
      if (!allDeleted) {
        fail('rollback_incomplete', 'Not every approved deletion settled; resume the rollback');
      }
      checkpoint = await saveProgress(checkpoint, {
        to: 'uninstalled', now: time(), nextAction: 'none', lastCode: null,
        steps: stepsFromChain(plan, chain, receipts)
      });
      return deepFreeze({ checkpoint, chain, dispatched });
    } catch (error) {
      await recordRefusal(checkpoint, error, time());
    }
  }

  // --------------------------------------------------------------- reconcile

  // A rollback reconciliation resolves this rollback's own ambiguous delete
  // receipts in place, through the same WS4 logic the engine uses. The
  // failed base phase is history the rollback already classified; it is not
  // re-litigated here.
  async function reconcileRollback({
    jobId, manifest, preflight, approval, baseManifest, baseApproval
  } = {}) {
    const checkpoint = await loadJob(jobId);
    const at = time();
    if (at >= checkpoint.expiresAt) {
      fail('checkpoint_expired', 'The rollback checkpoint has expired; it needs a fresh review');
    }
    const normalized = validateManifest(manifest);
    if (manifestDigest(normalized) !== checkpoint.manifestDigest ||
        preflight.digest !== checkpoint.capabilityDigest ||
        approval.approvalDigest !== checkpoint.approvalDigest) {
      fail('checkpoint_binding_mismatch', 'The presented envelopes differ from the recorded ones');
    }
    if (!['uninstalling', 'failed'].includes(checkpoint.phase)) {
      fail('reconcile_not_needed',
        'The rollback owes no reconciliation from phase ' + checkpoint.phase);
    }
    const sourceJob = store.jobForApproval(baseApproval.approvalDigest);
    const { chain, receipts } = await chainFor({
      manifest: normalized, approval, baseManifest, baseApproval, sourceJob, at: time()
    });
    const plan = buildMutationPlan({ manifest: normalized, preflight, baseManifest });
    if (plan.planDigest !== checkpoint.planDigest) {
      fail('plan_changed', 'The mutation plan changed after the owner approved this rollback');
    }
    if (!chain.requiresReconciliation.length) {
      fail('reconcile_not_needed', 'No recorded rollback outcome is ambiguous');
    }
    const resolved = [];
    const inconclusive = [];
    const unresolved = [];
    for (const key of chain.requiresReconciliation) {
      const step = plan.steps.find(candidate => candidate.resourceKey === key);
      if (!step) fail('reconcile_step_unknown', 'No rollback step for the ambiguous resource ' + key);
      const receipt = receipts.find(item => item.outcome === 'unknown' &&
        item.receiptId === chain.resources[key].receipts.at(-1));
      if (!receipt) fail('reconcile_not_needed', 'No ambiguous receipt for ' + key);
      if (store.attemptActive(receipt.receiptId)) {
        return deepFreeze({ checkpoint, resolved, inconclusive, unresolved });
      }
      const adapter = registry.adapterFor(step.provider);
      const outcome = await reconcileUnknownAttempt({
        manifest: normalized, approval, baseManifest, receipt, adapter,
        readAttemptEvidence, observedAt: time()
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
      manifest: normalized, approval, baseManifest, baseApproval, sourceJob, at: time()
    });
    const steps = stepsFromChain(plan, refreshed.chain, refreshed.receipts);
    if (unresolved.length) {
      const next = await saveProgress(checkpoint, {
        to: checkpoint.phase, now: time(),
        lastCode: 'reconcile_unresolved', nextAction: 'owner_decision', steps
      });
      return deepFreeze({ checkpoint: next, resolved, inconclusive, unresolved });
    }
    if (inconclusive.length) {
      const next = await saveProgress(checkpoint, {
        to: checkpoint.phase, now: time(),
        lastCode: 'reconcile_inconclusive', nextAction: 'reconcile', steps
      });
      return deepFreeze({ checkpoint: next, resolved, inconclusive, unresolved });
    }
    const next = await saveProgress(checkpoint, {
      to: 'uninstalling', now: time(), lastCode: null, nextAction: 'resume', steps
    });
    return deepFreeze({ checkpoint: next, resolved, inconclusive, unresolved });
  }

  return deepFreeze({
    v: ROLLBACK_VERSION,
    authorizeRollback,
    runRollback,
    reconcileRollback
  });
}
