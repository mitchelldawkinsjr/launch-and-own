// WS5 — activation idempotency gateway.
//
// The engine (WS4) already refuses replays at the ledger level: one approval
// starts one execution, one open permit per operation, one terminal
// application per resource. What the owner's browser still needs is a
// click-level contract on top of that, so repeated and concurrent clicks
// produce one honest answer instead of a second job or an error storm:
//
//   begin   One Add click = one job. A repeated click with the same
//           idempotency key returns the same job. A second click with a
//           different key while an activation is open is refused with the
//           existing job's id and phase (`activation_active`) — never a
//           second provisioning path for the same site and service. A
//           failed run blocks new Add clicks until the owner resolves it
//           (rollback or resume); a verified `live` service points at the
//           update path instead.
//   call    Every engine phase call is serialized per job. A click that
//           arrives while another is running waits its turn and then sees
//           the freshest checkpoint; a click that asks for a phase the job
//           has already passed is answered `duplicate` with the honest
//           current state, without touching the engine or the store.
//   cancel  An owner cancel closes a job that has not dispatched anything.
//
// The gateway owns no provider call, no credential and no approval decision.
// It reads the same redacted checkpoints the engine persists, so a hosted
// binding re-derives gating from the store: `store.snapshot()` is used when
// the binding exposes it.

import {
  deepFreeze,
  digestOf,
  fenceDigest,
  manifestDigest,
  validateManifest
} from '../../src/ws2-provisioning/index.mjs';
import { buildPreflightReport } from '../../src/ws2-provisioning/capabilities.mjs';
import { advanceCheckpoint, isJobId, validateCheckpoint } from '../ws4-orchestration/checkpoints.mjs';
import { fail } from '../ws4-orchestration/errors.mjs';

export const GATEWAY_VERSION = 1;
export const DEFAULT_CLICK_TTL_SECONDS = 600;

// A click key is client-supplied and untrusted: it names one intent. Keys are
// scoped to the tenant fence, so one tenant can never replay another
// tenant's binding.
const CLICK_KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;

// Phases that block a new activation for the same site, service and
// decision. Terminal states never gate; `failed` gates only while its
// checkpoint is alive and unresolved (the owner must roll back or resume,
// not stack a second run on top of a half-applied one); `live` always gates
// a second provision — the honest path for an existing service is update.
const RESOLUTION_NEXT_ACTION = 'none';

const DUPLICATE_AUTHORIZE_PHASES = Object.freeze([
  'approved', 'queued', 'provisioning', 'pending_deployment', 'reconciling',
  'updating', 'uninstalling', 'uninstalled'
]);
const DUPLICATE_APPLY_PHASES = Object.freeze(['pending_deployment', 'uninstalled']);
const RECONCILE_OWED_PHASES = Object.freeze(['reconciling', 'uninstalling', 'provisioning', 'updating']);

function targetOf(manifest) {
  return manifest.fence.site.id + ':' + manifest.service + ':' + manifest.kind;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function createActivationGateway({ engine, store, now, ttlSeconds = DEFAULT_CLICK_TTL_SECONDS } = {}) {
  if (!engine || typeof engine.preflightJob !== 'function') {
    fail('invalid_gateway', 'The gateway wraps a provisioning engine');
  }
  if (!store || typeof store.readJob !== 'function') {
    fail('invalid_gateway', 'The gateway reads job checkpoints from a store');
  }
  if (typeof now !== 'function') fail('invalid_gateway', 'A clock function is required');
  if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds < 1) {
    fail('invalid_gateway', 'The click idempotency window must be positive');
  }

  const time = () => {
    const value = now();
    if (!Number.isSafeInteger(value) || value < 1) {
      fail('invalid_gateway_time', 'The clock must return epoch seconds');
    }
    return value;
  };

  // Click bindings and per-key/per-target serialization are in-process. The
  // durable truth is the store; every gating decision re-reads it.
  const clicks = new Map();     // fenceDigest:clickKey -> binding
  const targetLocks = new Map(); // target -> promise tail
  const jobLocks = new Map();    // jobId -> promise tail

  function lock(map, key, operation) {
    const tail = map.get(key) ?? Promise.resolve();
    const turn = tail.then(operation, operation);
    map.set(key, turn.catch(() => {}));
    return turn;
  }

  function readCheckpoint(jobId) {
    if (!isJobId(jobId)) fail('job_unknown', 'Unknown job ' + String(jobId));
    const checkpoint = store.readJob(jobId);
    if (!checkpoint) fail('job_unknown', 'Unknown job ' + String(jobId));
    return validateCheckpoint(checkpoint);
  }

  // Does this checkpoint block a new activation for its target?
  function gatesNewActivation(checkpoint, at) {
    if (['uninstalled', 'cancelled', 'expired'].includes(checkpoint.phase)) return false;
    if (checkpoint.phase === 'live') return true;
    if (checkpoint.phase === 'failed') {
      // A failed run stops blocking once the owner resolved it (the
      // rollback records `rolled_back` by moving nextAction to `none`).
      // After its checkpoint expires, a fresh Add is honest instead: the
      // deterministic resource identity makes a new run reuse whatever the
      // failed run left at the provider, never duplicate it.
      return at < checkpoint.expiresAt && checkpoint.nextAction !== RESOLUTION_NEXT_ACTION;
    }
    return at < checkpoint.expiresAt;
  }

  function snapshotJobs() {
    if (typeof store.snapshot !== 'function') return [];
    const snapshot = store.snapshot();
    return Array.isArray(snapshot?.jobs) ? snapshot.jobs : [];
  }

  // The gating job for one target, derived from the store itself so a
  // restarted process (or a job created by another worker) still gates.
  function gatingJobFor(manifest, at) {
    const siteId = manifest.fence.site.id;
    for (const job of snapshotJobs()) {
      let checkpoint;
      try {
        checkpoint = validateCheckpoint(job);
      } catch {
        continue;
      }
      if (checkpoint.siteId !== siteId || checkpoint.service !== manifest.service ||
          checkpoint.decision !== manifest.kind) continue;
      if (gatesNewActivation(checkpoint, at)) return checkpoint;
    }
    return null;
  }

  function refusalForBlocked(checkpoint) {
    if (checkpoint.phase === 'failed') {
      return ['activation_failed_pending',
        'A failed run is open for this site and service. Roll it back or resume it before starting another.',
        'Roll back the failed run, resume it, or cancel it from its own screen.'];
    }
    if (checkpoint.phase === 'live') {
      return ['activation_live',
        'This service is already live for the selected site. Use update or uninstall, not a second Add.',
        'Open the installed service to update or uninstall it.'];
    }
    return ['activation_active',
      'An activation is already open for this site and service.',
      'Open the in-flight activation to review, authorize or cancel it.'];
  }

  async function begin({ jobId, manifest, snapshot, clickKey } = {}) {
    const normalized = validateManifest(manifest);
    if (!isJobId(jobId)) fail('invalid_checkpoint', 'jobId is invalid');
    if (typeof clickKey !== 'string' || !CLICK_KEY.test(clickKey)) {
      fail('invalid_click_key',
        'A click idempotency key is 8-128 letters, digits, dots, dashes or colons');
    }
    if (!isPlainObject(snapshot)) fail('invalid_snapshot', 'A capability snapshot is required');
    const at = time();
    const fence = fenceDigest(normalized.fence);
    const bindingKey = digestOf({ kind: 'ws5-click-binding-v1', fence, clickKey });
    const target = targetOf(normalized);

    return lock(targetLocks, target, async () => {
      const replay = clicks.get(bindingKey);
      if (replay && at < replay.expiresAt) {
        if (replay.target !== target || replay.manifestDigest !== manifestDigest(normalized)) {
          fail('click_key_reused',
            'This click key was already used for a different intent; present a fresh key');
        }
        const checkpoint = store.readJob(replay.jobId);
        if (checkpoint) {
          const validated = validateCheckpoint(checkpoint);
          const report = buildPreflightReport({
            manifest: normalized, capabilitySnapshot: snapshot, now: time()
          });
          // The stored capability digest decides whether the caller may
          // continue from this job with the snapshot it just presented.
          const capabilityChanged = report.digest !== validated.capabilityDigest;
          return deepFreeze({
            status: 'existing',
            checkpoint: validated,
            ...(capabilityChanged ? { code: 'capability_changed' } : { report })
          });
        }
        clicks.delete(bindingKey);
      }

      const blocking = gatingJobFor(normalized, time());
      if (blocking) {
        const [code, message, ownerAction] = refusalForBlocked(blocking);
        fail(code, message, { existingJobId: blocking.jobId, phase: blocking.phase, ownerAction });
      }

      const created = await engine.preflightJob({ jobId, manifest: normalized, snapshot });
      clicks.set(bindingKey, deepFreeze({
        jobId,
        target,
        manifestDigest: manifestDigest(normalized),
        expiresAt: time() + ttlSeconds
      }));
      return deepFreeze({ status: 'created', checkpoint: created.checkpoint, report: created.report });
    });
  }

  // Is a phase one this operation has already moved past? Such a click is a
  // duplicate, answered from the checkpoint without an engine call — the
  // engine's own refusals stay for genuinely out-of-order calls.
  // `live` is decision-dependent: a provision job at `live` has finished,
  // but an update or uninstall job *seeds* at `live` and has not started.
  function duplicateFor(operation, checkpoint) {
    const phase = checkpoint.phase;
    if (operation === 'authorizeJob' && (DUPLICATE_AUTHORIZE_PHASES.includes(phase) ||
        (phase === 'live' && checkpoint.decision === 'provision'))) {
      return 'authorize_duplicate';
    }
    if ((operation === 'runJob' || operation === 'resumeJob') &&
        (DUPLICATE_APPLY_PHASES.includes(phase) ||
         (phase === 'live' && checkpoint.decision === 'provision'))) {
      return 'apply_duplicate';
    }
    if (operation === 'verifyJob' && ['live', 'uninstalled'].includes(phase)) {
      return 'verify_duplicate';
    }
    if (operation === 'reconcileJob' && RECONCILE_OWED_PHASES.includes(phase)) {
      const digests = [checkpoint.approvalDigest, ...checkpoint.priorApprovalDigests]
        .filter(value => value !== null);
      const owed = digests.some(digest =>
        store.receiptsForApproval(digest).some(receipt => receipt.outcome === 'unknown'));
      if (!owed) return 'reconcile_duplicate';
    }
    return null;
  }

  async function call(jobId, operation, input) {
    if (typeof operation !== 'string' || typeof engine[operation] !== 'function') {
      fail('invalid_gateway_operation', 'Unknown engine operation ' + String(operation));
    }
    return lock(jobLocks, jobId, async () => {
      const checkpoint = readCheckpoint(jobId);
      const duplicate = duplicateFor(operation, checkpoint);
      if (duplicate) {
        return deepFreeze({ status: 'duplicate', code: duplicate, checkpoint });
      }
      const result = await engine[operation]({ ...input, jobId });
      return deepFreeze({ status: 'applied', result });
    });
  }

  // An owner cancel is honest only before anything was dispatched: the
  // pre-execution phases, or an authorized job that has not run yet. A job
  // mid-run cannot be cancelled — it resumes, reconciles or fails.
  async function cancel({ jobId } = {}) {
    return lock(jobLocks, jobId, async () => {
      const checkpoint = readCheckpoint(jobId);
      const cancellable = ['draft', 'preflight_ready', 'awaiting_approval'].includes(checkpoint.phase) &&
        checkpoint.executionId === null;
      const queuedNotRun = ['approved', 'queued'].includes(checkpoint.phase);
      if (!cancellable && !queuedNotRun) {
        fail('cancel_not_available',
          'A job that already dispatched cannot be cancelled; resume it, reconcile it or roll it back',
          { phase: checkpoint.phase });
      }
      const at = time();
      const cancelled = advanceCheckpoint(checkpoint, {
        to: 'cancelled', now: at, nextAction: 'none', lastCode: 'owner_cancelled'
      });
      await store.saveJob(cancelled, { expected: checkpoint });
      return deepFreeze({ status: 'cancelled', checkpoint: cancelled });
    });
  }

  function stateOf(jobId) {
    const checkpoint = store.readJob(jobId);
    return checkpoint ? validateCheckpoint(checkpoint) : null;
  }

  return deepFreeze({
    v: GATEWAY_VERSION,
    begin,
    call,
    cancel,
    stateOf,
    // Serialize any caller operation on the same per-job lock the engine
    // calls use (the rollback runner's calls, for example).
    locked: (jobId, operation) => lock(jobLocks, jobId, operation),
    gatingJobFor: manifest => gatingJobFor(validateManifest(manifest), time())
  });
}
