// WS12 status and evidence model.
//
// One installed service is described by three **separate** facts, never one
// blended badge:
//
//   provisioned   a create-effect resource was recorded as applied/reused, so
//                 something new exists in the owner's own account;
//   connected     an integration step (a reviewed file commit, a schema apply,
//                 a domain attach, a read-only policy verification) was
//                 recorded against the site or a resource the owner already
//                 had;
//   live verified the same run finished with a provider read-back that matched
//                 the approved resource, and the job reached `live`.
//
// A service can be provisioned without being connected, connected without
// being live verified, or live verified after either. Collapsing those into
// "active" is exactly what this workstream exists to prevent.
//
// Evidence comes only from the redacted WS4 checkpoint and the WS2 receipts
// bound to its approval. Nothing is inferred from a branch head, a project id
// or the fact that a provider resource happens to exist.

import {
  deepFreeze,
  digestOf
} from '../../src/ws2-provisioning/index.mjs';
import {
  operationEffect,
  resourceDescriptor,
  serviceDescriptor
} from './catalog.mjs';

export const STATUS_VERSION = 1;

export const EVIDENCE_LEVELS = Object.freeze(['provisioned', 'connected', 'live_verified']);
export const EVIDENCE_STATES = Object.freeze(['yes', 'no', 'unknown']);
export const VERIFICATION_STATES = Object.freeze([
  'verified', 'pending', 'failed', 'not_started', 'not_recorded'
]);

export const INSTANCE_STATUSES = Object.freeze([
  'live_verified',
  'connected',
  'provisioned',
  'in_flight',
  'failed',
  'removed',
  'not_installed'
]);

// Phases where an owner action is already open. `pending_deployment` is not
// here: every write is applied and the only remaining step is the provider
// read-back, which the inventory reports as pending verification.
export const OPEN_PHASES = Object.freeze([
  'preflight_ready',
  'awaiting_approval',
  'approved',
  'queued',
  'provisioning',
  'updating',
  'uninstalling',
  'needs_reauthorization',
  'reconciling'
]);

export const TERMINAL_PHASES = Object.freeze(['uninstalled', 'cancelled', 'expired']);

// WS4 records every failed provider read-back with one of these codes. A
// mismatch is an executed read-back that disagreed with the approved resource
// or revision, which is a failed verification — never "not started".
const VERIFICATION_FAILURE_CODES = Object.freeze([
  'verification_inconclusive',
  'verification_mismatch',
  'verification_not_observed'
]);

const POSITIVE_STATES = Object.freeze(['applied', 'reused']);
const REMOVED_STATES = Object.freeze(['deleted', 'retained', 'skipped']);

const isPlainObject = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

function receiptMatchesJob(receipt, checkpoint) {
  if (!isPlainObject(receipt)) return false;
  const approvals = new Set([
    checkpoint.approvalDigest,
    ...(checkpoint.priorApprovalDigests ?? [])
  ].filter(Boolean));
  if (!approvals.has(receipt.approvalDigest)) return false;
  try {
    return digestOf(receipt.fence) === checkpoint.fenceDigest;
  } catch {
    return false;
  }
}

function latestReceipt(receipts) {
  let found = null;
  for (const receipt of receipts) {
    if (!found || receipt.finishedAt >= found.finishedAt) found = receipt;
  }
  return found;
}

// `live` is also the seed phase for an update or uninstall review: those
// jobs base themselves on a live service. Only a job whose verification
// finished has no further owner action, an execution and a verified read-back.
export function isVerifiedLive(checkpoint) {
  return checkpoint.phase === 'live' && checkpoint.nextAction === 'none' &&
    typeof checkpoint.executionId === 'string' && checkpoint.executionId.length > 0;
}

// A terminal removal means the provider confirmed the deletion (or the run was
// rolled back to nothing). It is the boundary after which an earlier install
// can no longer be the current live base.
export function isRemovalEvent(summary) {
  return Boolean(summary) && summary.decision === 'uninstall' &&
    (summary.phase === 'uninstalled' ||
      (summary.phase === 'failed' && summary.lastCode === 'rolled_back'));
}

// Lifecycle rank, not spelling. An uninstall can only exist after the install
// it removes, so within the same recorded second a removal sorts after the
// attempt it deletes; a terminal removal sorts last. The job id is never used
// as an order: two jobs recorded in one second used to be ordered by how their
// ids happened to be spelled, which could resurrect a removed service.
function removalRank(summary) {
  if (!summary || summary.decision !== 'uninstall') return 0;
  return isRemovalEvent(summary) ? 2 : 1;
}

function textOrder(left, right) {
  if (left === right) return 0;
  if (left === null || left === undefined) return 1;
  if (right === null || right === undefined) return -1;
  return left < right ? -1 : 1;
}

/**
 * Order this service's attempts oldest first. `issuedAt`/`updatedAt` are
 * second-resolution, so ties are broken by the lifecycle meaning of the job
 * (removal after install) and then by recorded digests — never by the job id.
 */
export function compareJobs(left, right) {
  return (left.issuedAt ?? 0) - (right.issuedAt ?? 0) ||
    (left.updatedAt ?? 0) - (right.updatedAt ?? 0) ||
    removalRank(left) - removalRank(right) ||
    textOrder(left.approvalDigest, right.approvalDigest) ||
    textOrder(left.manifestDigest, right.manifestDigest);
}

export function orderSummaries(summaries = []) {
  return [...summaries].sort(compareJobs);
}

function verificationStateOf(checkpoint) {
  if (isVerifiedLive(checkpoint)) return 'verified';
  if (checkpoint.phase === 'pending_deployment') return 'pending';
  if (checkpoint.phase === 'failed' &&
      VERIFICATION_FAILURE_CODES.includes(checkpoint.lastCode)) return 'failed';
  return 'not_started';
}

function statusOf(checkpoint, { provisionedKeys, connectedKeys }) {
  if (checkpoint.decision === 'uninstall') {
    if (checkpoint.phase === 'uninstalled') return 'removed';
    if (checkpoint.phase === 'failed') {
      return checkpoint.lastCode === 'rolled_back' ? 'removed' : 'failed';
    }
    if (checkpoint.phase === 'cancelled' || checkpoint.phase === 'expired') {
      return 'not_installed';
    }
    return 'in_flight';
  }
  if (isVerifiedLive(checkpoint)) return 'live_verified';
  if (checkpoint.phase === 'live') return 'in_flight';
  if (checkpoint.phase === 'pending_deployment') {
    if (connectedKeys.length > 0) return 'connected';
    if (provisionedKeys.length > 0) return 'provisioned';
    return 'in_flight';
  }
  if (checkpoint.phase === 'failed') {
    return checkpoint.lastCode === 'rolled_back' ? 'removed' : 'failed';
  }
  if (checkpoint.phase === 'cancelled' || checkpoint.phase === 'expired') {
    return 'not_installed';
  }
  return 'in_flight';
}

/**
 * Normalise one redacted checkpoint plus its own receipts into the evidence
 * row the inventory and screens use. `receipts` may be empty (a job that has
 * not dispatched yet); a positive step state without a receipt is still
 * reported, with `outcome: null`, rather than silently upgraded.
 */
export function summarizeJob({ checkpoint, receipts = [], now = null } = {}) {
  if (!isPlainObject(checkpoint) || typeof checkpoint.jobId !== 'string') {
    throw new TypeError('summarizeJob needs a checkpoint');
  }
  if (!Array.isArray(receipts)) throw new TypeError('receipts must be an array');
  const service = serviceDescriptor(checkpoint.service);
  const jobReceipts = receipts.filter(receipt => receiptMatchesJob(receipt, checkpoint));
  const byId = new Map(jobReceipts.map(receipt => [receipt.receiptId, receipt]));

  const resources = (checkpoint.steps ?? []).map(step => {
    const descriptor = service?.resources.find(resource => resource.key === step.resourceKey) ?? null;
    const receipt = step.receiptId ? byId.get(step.receiptId) ?? null : null;
    const uninstall = descriptor?.uninstall ?? {};
    const effect = checkpoint.decision === 'uninstall'
      ? 'delete'
      : operationEffect(step.operationId);
    const recorded = checkpoint.decision === 'uninstall'
      ? REMOVED_STATES.includes(step.state)
      : POSITIVE_STATES.includes(step.state);
    return deepFreeze({
      resourceKey: step.resourceKey,
      kind: descriptor?.kind ?? null,
      provider: descriptor?.provider ?? null,
      ownership: descriptor?.ownership ?? 'unknown',
      effect,
      state: step.state,
      attempt: step.attempt,
      receiptId: step.receiptId ?? null,
      recorded,
      outcome: receipt?.outcome ?? null,
      providerName: receipt?.provider?.resourceName ?? null,
      outputDigest: receipt?.output?.digest ?? null,
      outputRevision: receipt?.output?.revision ?? null,
      finishedAt: receipt?.finishedAt ?? null,
      jobId: checkpoint.jobId,
      jobPhase: checkpoint.phase,
      jobDecision: checkpoint.decision,
      uninstall: deepFreeze({
        disposition: uninstall.disposition ?? null,
        requiresDataDeletionAcknowledgement:
          uninstall.requiresDataDeletionAcknowledgement === true,
        reason: uninstall.reason ?? null
      })
    });
  });

  const provisionedKeys = [];
  const connectedKeys = [];
  for (const resource of resources) {
    if (!resource.recorded) continue;
    if (resource.effect === 'create') provisionedKeys.push(resource.resourceKey);
    if (resource.effect === 'mutate' || resource.effect === 'read') {
      connectedKeys.push(resource.resourceKey);
    }
  }
  const status = statusOf(checkpoint, { provisionedKeys, connectedKeys });
  const at = Number.isSafeInteger(now) ? now : null;
  return deepFreeze({
    v: STATUS_VERSION,
    kind: 'launch-and-own-job-evidence',
    jobId: checkpoint.jobId,
    service: checkpoint.service,
    serviceKnown: Boolean(service),
    decision: checkpoint.decision,
    phase: checkpoint.phase,
    lastCode: checkpoint.lastCode,
    nextAction: checkpoint.nextAction,
    issuedAt: checkpoint.issuedAt,
    updatedAt: checkpoint.updatedAt,
    expiresAt: checkpoint.expiresAt,
    expired: at !== null && at >= checkpoint.expiresAt,
    manifestDigest: checkpoint.manifestDigest,
    approvalDigest: checkpoint.approvalDigest,
    executionId: checkpoint.executionId,
    status,
    liveVerified: isVerifiedLive(checkpoint),
    verificationState: verificationStateOf(checkpoint),
    verifiedAt: isVerifiedLive(checkpoint) ? checkpoint.updatedAt : null,
    pendingVerification: checkpoint.phase === 'pending_deployment',
    provisionedKeys: Object.freeze([...new Set(provisionedKeys)].sort()),
    connectedKeys: Object.freeze([...new Set(connectedKeys)].sort()),
    recordedKeys: Object.freeze([...new Set([
      ...provisionedKeys, ...connectedKeys
    ])].sort()),
    resources: Object.freeze(resources),
    receiptCount: jobReceipts.length
  });
}

export function evidenceLevel(keys) {
  return Object.freeze({
    state: keys.length > 0 ? 'yes' : 'no',
    resources: Object.freeze([...keys])
  });
}

/**
 * Merge a live base job and the latest attempt into one resource view for an
 * installed service. The latest attempt wins per resource key, so a deleted
 * resource is not still counted as provisioned and a newer receipt is shown.
 */
export function mergeEvidence(base, latest) {
  const merged = new Map();
  for (const resource of base?.resources ?? []) merged.set(resource.resourceKey, resource);
  for (const resource of latest?.resources ?? []) merged.set(resource.resourceKey, resource);
  return Object.freeze([...merged.values()].sort((a, b) =>
    a.resourceKey.localeCompare(b.resourceKey)));
}

/**
 * Merge every install attempt for a service into one cumulative resource
 * view. An update only carries the resources it changed, so collapsing to the
 * newest job alone would make a provisioned resource disappear from the
 * inventory after a one-file update. Oldest first, newest wins per key.
 */
export function mergeInstallEvidence(summaries = []) {
  const merged = new Map();
  const ordered = orderSummaries(summaries);
  for (const summary of ordered) {
    for (const resource of summary.resources ?? []) merged.set(resource.resourceKey, resource);
  }
  return Object.freeze([...merged.values()].sort((a, b) =>
    a.resourceKey.localeCompare(b.resourceKey)));
}

export function levelsFor({ resources, liveBase = null, launchVerified = null } = {}) {
  const provisioned = [];
  const connected = [];
  for (const resource of resources ?? []) {
    if (!resource.recorded) continue;
    if (resource.effect === 'create') provisioned.push(resource.resourceKey);
    if (resource.effect === 'mutate' || resource.effect === 'read') {
      connected.push(resource.resourceKey);
    }
  }
  if (launchVerified) {
    return deepFreeze({
      provisioned: Object.freeze({
        state: 'unknown',
        resources: Object.freeze([]),
        note: 'The launch flow did not record per-resource provisioning detail here.'
      }),
      connected: Object.freeze({
        state: 'unknown',
        resources: Object.freeze([]),
        note: 'The launch flow did not record per-resource connection detail here.'
      }),
      live_verified: deepFreeze({
        state: 'yes',
        at: launchVerified.verifiedAt,
        resources: Object.freeze([]),
        note: 'Recorded as a verified launch from the existing onboarding launch flow.'
      })
    });
  }
  return deepFreeze({
    provisioned: deepFreeze({
      ...evidenceLevel([...new Set(provisioned.sort())]),
      note: null
    }),
    connected: deepFreeze({
      ...evidenceLevel([...new Set(connected.sort())]),
      note: null
    }),
    live_verified: deepFreeze({
      state: liveBase ? 'yes' : 'no',
      at: liveBase?.verifiedAt ?? null,
      resources: Object.freeze([...(liveBase?.recordedKeys ?? [])]),
      note: liveBase
        ? 'The provider was read back after the run and matched the approved resource.'
        : null
    })
  });
}

export function isOpenPhase(phase) {
  return OPEN_PHASES.includes(phase);
}

export function isTerminalPhase(phase) {
  return TERMINAL_PHASES.includes(phase);
}

/**
 * An activity row is the current owner-visible attempt when it is not the
 * verified base itself. It is descriptive only: it never promotes a state.
 */
export function activityFor({ latest, liveBase = null, at = null } = {}) {
  if (!latest) return null;
  if (latest.jobId === liveBase?.jobId) return null;
  if (latest.status === 'not_installed' || latest.status === 'removed') return null;
  const awaitingDecision = latest.phase === 'live' && latest.nextAction === 'await_approval';
  const scheduled = isOpenPhase(latest.phase) || latest.phase === 'pending_deployment' ||
    latest.phase === 'failed' || awaitingDecision;
  if (!scheduled) return null;
  return deepFreeze({
    kind: latest.decision,
    phase: latest.phase,
    jobId: latest.jobId,
    nextAction: latest.nextAction,
    lastCode: latest.lastCode,
    updatedAt: latest.updatedAt,
    pendingVerification: latest.pendingVerification,
    failed: latest.status === 'failed',
    awaitingDecision,
    busy: isOpenPhase(latest.phase) || awaitingDecision,
    expired: at !== null && at >= latest.expiresAt &&
      !TERMINAL_PHASES.includes(latest.phase)
  });
}
