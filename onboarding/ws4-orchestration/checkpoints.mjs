// Redacted job checkpoints.
//
// A checkpoint is the only job state this workstream persists, and it is
// redacted by construction: the manifest, the approval envelope, the
// capability snapshot, the live tenant evidence and every resource's params are
// never written. A checkpoint carries ids, digests, stable codes, per-step
// operational state and the owner-facing site id — exactly what a resume, an
// owner screen or a support conversation needs, and nothing a leak could use.
//
// Two guards make that claim testable instead of aspirational:
//   - exact-key validation (`validateCheckpoint`) rejects any extra field;
//   - `assertCheckpointRedacted` runs the WS2 credential/URL scan over the
//     whole envelope, the same scan receipts pass.
//
// The job phase is a WS2 lifecycle state and moves only through WS2-checked
// transitions (`advanceCheckpoint`), so the orchestration layer adds no second
// state machine to reinterpret.

import {
  LIFECYCLE_STATES,
  RESOURCE_STATES,
  assertNoCredentialMaterial,
  assertTransition,
  deepFreeze,
  digestOf,
  isDigest,
  validateFence
} from '../../src/ws2-provisioning/index.mjs';
import { manifestDigest as digestOfManifest } from '../../src/ws2-provisioning/index.mjs';
import { fail } from './errors.mjs';

export const CHECKPOINT_VERSION = 1;
export const CHECKPOINT_KIND = 'launch-and-own-provisioning-job-checkpoint';
export const JOB_ID = /^[a-z0-9][a-z0-9-]{7,63}$/;
export const NEXT_ACTIONS = Object.freeze([
  'await_approval', 'authorize', 'apply', 'resume', 'reconcile', 'verify',
  'reauthorize', 'owner_decision', 'none'
]);
export const DEFAULT_JOB_TTL_SECONDS = 60 * 60;

const CHECKPOINT_KEYS = Object.freeze([
  'v', 'kind', 'jobId', 'service', 'decision', 'fenceDigest', 'siteId', 'phase',
  'manifestDigest', 'approvalDigest', 'capabilityDigest', 'executionId',
  'sessionFacts', 'consentDigests', 'planDigest', 'steps',
  'reviewApprovalId', 'reviewApprovalDigest', 'reviewExpiresAt', 'priorApprovalDigests',
  'issuedAt', 'updatedAt', 'expiresAt', 'lastCode', 'nextAction'
]);
const STEP_KEYS = Object.freeze(['resourceKey', 'operationId', 'state', 'attempt', 'receiptId']);
const SESSION_FACTS_KEYS = Object.freeze(['epoch', 'sessionHash']);
const CONSENT_KEYS = Object.freeze(['scope', 'cost', 'privacy']);
const OPERATION_ID = /^[a-z][a-z0-9.]{3,80}$/;
const RECEIPT_ID = /^[a-z0-9-]{8,64}$/;
const SESSION_HASH = /^[a-f0-9]{64}$/;

const isPlainObject = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

function exactKeys(value, expected) {
  return isPlainObject(value) &&
    Object.keys(value).sort().join(',') === [...expected].sort().join(',');
}

function assertDigestField(value, code) {
  if (!isDigest(value)) fail(code, 'A checkpoint digest field is invalid');
  return value;
}

export function isJobId(jobId) {
  return typeof jobId === 'string' && JOB_ID.test(jobId);
}

function validateSteps(steps) {
  if (!Array.isArray(steps)) fail('invalid_checkpoint', 'Checkpoint steps must be an array');
  const seen = new Set();
  for (const step of steps) {
    if (!exactKeys(step, STEP_KEYS)) {
      fail('invalid_checkpoint', 'Checkpoint step has unexpected or missing fields');
    }
    if (typeof step.resourceKey !== 'string' || !step.resourceKey) {
      fail('invalid_checkpoint', 'Checkpoint step resourceKey is invalid');
    }
    if (seen.has(step.resourceKey)) {
      fail('invalid_checkpoint', 'Checkpoint lists ' + step.resourceKey + ' twice');
    }
    seen.add(step.resourceKey);
    if (typeof step.operationId !== 'string' || !OPERATION_ID.test(step.operationId)) {
      fail('invalid_checkpoint', 'Checkpoint step operationId is invalid');
    }
    if (!RESOURCE_STATES.includes(step.state)) {
      fail('invalid_checkpoint', 'Checkpoint step state ' + String(step.state) + ' is unknown');
    }
    if (!Number.isSafeInteger(step.attempt) || step.attempt < 0) {
      fail('invalid_checkpoint', 'Checkpoint step attempt must be a non-negative integer');
    }
    if (step.receiptId !== null && (typeof step.receiptId !== 'string' || !RECEIPT_ID.test(step.receiptId))) {
      fail('invalid_checkpoint', 'Checkpoint step receiptId is invalid');
    }
    if (step.attempt === 0 && step.state !== 'pending') {
      fail('invalid_checkpoint', 'A step with no attempt is pending');
    }
  }
  return Object.freeze(steps.map(step => deepFreeze(step)));
}

export function validateCheckpoint(checkpoint) {
  if (!exactKeys(checkpoint, CHECKPOINT_KEYS)) {
    fail('invalid_checkpoint', 'Checkpoint has unexpected or missing fields');
  }
  if (checkpoint.v !== CHECKPOINT_VERSION || checkpoint.kind !== CHECKPOINT_KIND) {
    fail('invalid_checkpoint', 'Unsupported checkpoint version or kind');
  }
  if (!isJobId(checkpoint.jobId)) fail('invalid_checkpoint', 'jobId is invalid');
  if (!LIFECYCLE_STATES.includes(checkpoint.phase)) {
    fail('invalid_checkpoint', 'Unknown checkpoint phase ' + String(checkpoint.phase));
  }
  if (!['provision', 'update', 'uninstall'].includes(checkpoint.decision)) {
    fail('invalid_checkpoint', 'Unknown checkpoint decision');
  }
  if (typeof checkpoint.service !== 'string' || !checkpoint.service) {
    fail('invalid_checkpoint', 'Checkpoint service is invalid');
  }
  assertDigestField(checkpoint.fenceDigest, 'invalid_checkpoint');
  assertDigestField(checkpoint.manifestDigest, 'invalid_checkpoint');
  assertDigestField(checkpoint.capabilityDigest, 'invalid_checkpoint');
  if (checkpoint.approvalDigest !== null) {
    assertDigestField(checkpoint.approvalDigest, 'invalid_checkpoint');
  }
  if (checkpoint.planDigest !== null) {
    assertDigestField(checkpoint.planDigest, 'invalid_checkpoint');
  }
  if (checkpoint.executionId !== null &&
      (typeof checkpoint.executionId !== 'string' || !/^[a-f0-9]{32}$/.test(checkpoint.executionId))) {
    fail('invalid_checkpoint', 'executionId must be 32 lowercase hex or null');
  }
  // The review binding: the exact approval request the owner decided on. An
  // authorized checkpoint must prove its approval is the one its review
  // built, so a stored row cannot claim an execution under an envelope no
  // review ever showed.
  if (checkpoint.reviewApprovalId !== null &&
      (typeof checkpoint.reviewApprovalId !== 'string' || !/^[a-f0-9]{32}$/.test(checkpoint.reviewApprovalId))) {
    fail('invalid_checkpoint', 'reviewApprovalId must be 32 lowercase hex or null');
  }
  if (checkpoint.reviewApprovalDigest !== null) {
    assertDigestField(checkpoint.reviewApprovalDigest, 'invalid_checkpoint');
    if (checkpoint.reviewApprovalId === null) {
      fail('invalid_checkpoint', 'A recorded review names its approval id');
    }
    if (!Number.isSafeInteger(checkpoint.reviewExpiresAt) || checkpoint.reviewExpiresAt < 1) {
      fail('invalid_checkpoint', 'A recorded review names its approval expiry');
    }
  } else if (checkpoint.reviewApprovalId !== null || checkpoint.reviewExpiresAt !== null) {
    fail('invalid_checkpoint', 'A review binding is all or nothing');
  }
  if (!Array.isArray(checkpoint.priorApprovalDigests) ||
      checkpoint.priorApprovalDigests.length > 16) {
    fail('invalid_checkpoint', 'priorApprovalDigests is a bounded array of digests');
  }
  for (const digest of checkpoint.priorApprovalDigests) {
    assertDigestField(digest, 'invalid_checkpoint');
  }
  if (!exactKeys(checkpoint.sessionFacts, SESSION_FACTS_KEYS) ||
      !Number.isSafeInteger(checkpoint.sessionFacts.epoch) ||
      checkpoint.sessionFacts.epoch < 0 ||
      typeof checkpoint.sessionFacts.sessionHash !== 'string' ||
      !SESSION_HASH.test(checkpoint.sessionFacts.sessionHash)) {
    fail('invalid_checkpoint', 'Checkpoint session facts need an epoch and a session hash');
  }
  if (!exactKeys(checkpoint.consentDigests, CONSENT_KEYS)) {
    fail('invalid_checkpoint', 'Checkpoint consent digests have unexpected or missing fields');
  }
  for (const key of CONSENT_KEYS) {
    const value = checkpoint.consentDigests[key];
    if (value !== null && !isDigest(value)) {
      fail('invalid_checkpoint', 'Checkpoint consent digest ' + key + ' is invalid');
    }
  }
  if (typeof checkpoint.siteId !== 'string' || !checkpoint.siteId) {
    fail('invalid_checkpoint', 'Checkpoint siteId is invalid');
  }
  const steps = validateSteps(checkpoint.steps);
  if (!Number.isSafeInteger(checkpoint.issuedAt) || checkpoint.issuedAt < 1 ||
      !Number.isSafeInteger(checkpoint.updatedAt) || checkpoint.updatedAt < checkpoint.issuedAt ||
      !Number.isSafeInteger(checkpoint.expiresAt) || checkpoint.expiresAt <= checkpoint.issuedAt) {
    fail('invalid_checkpoint', 'Checkpoint timestamps are invalid');
  }
  if (checkpoint.lastCode !== null &&
      (typeof checkpoint.lastCode !== 'string' || checkpoint.lastCode.length > 120)) {
    fail('invalid_checkpoint', 'Checkpoint lastCode is invalid');
  }
  if (!NEXT_ACTIONS.includes(checkpoint.nextAction)) {
    fail('invalid_checkpoint', 'Unknown checkpoint next action ' + String(checkpoint.nextAction));
  }
  if (checkpoint.executionId !== null && !checkpoint.consentDigests.scope) {
    // An authorized checkpoint proves its review: a stored row claiming an
    // execution without the consent digests the owner saw is refused here,
    // not only on the path that built it.
    fail('invalid_checkpoint', 'An authorized checkpoint records its consent digests');
  }
  if (checkpoint.executionId !== null && checkpoint.approvalDigest !== checkpoint.reviewApprovalDigest) {
    fail('invalid_checkpoint',
      'An authorized checkpoint was approved by the exact envelope its review built');
  }
  return deepFreeze({ ...checkpoint, steps });
}

// The redaction proof: exact keys plus the WS2 credential/URL scan. A
// checkpoint that smuggles a token, a provider URL or a fat envelope field is
// refused before it can reach storage.
export function assertCheckpointRedacted(checkpoint) {
  validateCheckpoint(checkpoint);
  assertNoCredentialMaterial(checkpoint, '$checkpoint');
  return true;
}

export function newCheckpoint({
  jobId, service, decision, fence, manifest, capabilityDigest,
  phase = 'draft', issuedAt, ttlSeconds = DEFAULT_JOB_TTL_SECONDS,
  nextAction = 'await_approval', lastCode = null
} = {}) {
  if (!isJobId(jobId)) fail('invalid_checkpoint', 'jobId is invalid');
  const checkedFence = validateFence(fence);
  if (!Number.isSafeInteger(issuedAt) || issuedAt < 1) {
    fail('invalid_checkpoint', 'issuedAt must be an epoch second');
  }
  if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds < 1) {
    fail('invalid_checkpoint', 'ttlSeconds must be positive');
  }
  const checkpoint = deepFreeze({
    v: CHECKPOINT_VERSION,
    kind: CHECKPOINT_KIND,
    jobId,
    service,
    decision,
    fenceDigest: digestOf(checkedFence),
    siteId: checkedFence.site.id,
    phase,
    manifestDigest: digestOfManifest(manifest),
    approvalDigest: null,
    capabilityDigest,
    executionId: null,
    sessionFacts: { epoch: 0, sessionHash: '0'.repeat(64) },
    consentDigests: { scope: null, cost: null, privacy: null },
    planDigest: null,
    steps: [],
    reviewApprovalId: null,
    reviewApprovalDigest: null,
    reviewExpiresAt: null,
    priorApprovalDigests: [],
    issuedAt,
    updatedAt: issuedAt,
    expiresAt: issuedAt + ttlSeconds,
    lastCode,
    nextAction
  });
  return validateCheckpoint(checkpoint);
}

// Move a checkpoint through the WS2-checked lifecycle. Every field change is
// explicit; nothing is copied from untrusted input.
export function advanceCheckpoint(checkpoint, {
  to, now, nextAction = null, lastCode = undefined, steps = null,
  approvalDigest = undefined, executionId = undefined, planDigest = undefined,
  sessionFacts = undefined, consentDigests = undefined,
  reviewApprovalId = undefined, reviewApprovalDigest = undefined,
  reviewExpiresAt = undefined, priorApprovalDigests = undefined
} = {}) {
  const current = validateCheckpoint(checkpoint);
  if (!Number.isSafeInteger(now) || now < 1) {
    fail('invalid_checkpoint', 'now must be an epoch second');
  }
  if (now >= current.expiresAt) {
    fail('checkpoint_expired', 'The job checkpoint has expired; it needs a fresh review');
  }
  if (to !== current.phase) assertTransition(current.phase, to);
  const updated = deepFreeze({
    ...current,
    phase: to,
    updatedAt: now,
    ...(nextAction !== null ? { nextAction } : {}),
    ...(lastCode !== undefined ? { lastCode } : {}),
    ...(steps !== null ? { steps } : {}),
    ...(approvalDigest !== undefined ? { approvalDigest } : {}),
    ...(executionId !== undefined ? { executionId } : {}),
    ...(planDigest !== undefined ? { planDigest } : {}),
    ...(sessionFacts !== undefined ? { sessionFacts } : {}),
    ...(consentDigests !== undefined ? { consentDigests } : {}),
    ...(reviewApprovalId !== undefined ? { reviewApprovalId } : {}),
    ...(reviewApprovalDigest !== undefined ? { reviewApprovalDigest } : {}),
    ...(reviewExpiresAt !== undefined ? { reviewExpiresAt } : {}),
    ...(priorApprovalDigests !== undefined ? { priorApprovalDigests } : {})
  });
  return validateCheckpoint(updated);
}

export function stepStateFor(resourceKey, operationId, state, attempt, receiptId = null) {
  if (!['pending', 'unknown'].includes(state) && attempt < 1) {
    fail('invalid_checkpoint', 'A step with an outcome has at least one attempt');
  }
  return deepFreeze({ resourceKey, operationId, state, attempt, receiptId });
}
