// WS12 staged operational actions.
//
// The inventory does not implement update, uninstall or revocation. It
// delegates to the shared lifecycle controller the wiring stream already
// uses — the WS10 adapter for an extension, or the platform controller for a
// catalogue service — and validates that the controller stopped where it must:
//
//   update      a reviewed update plan, no decision recorded yet
//   uninstall   a staged uninstall review, nothing deleted yet
//   revoke      the existing provider OAuth revocation, summarized only
//
// No method here creates a job, records a decision, authorizes an execution,
// writes a provider resource or reads a credential. A caller cannot use these
// helpers to skip the shared review/decision/apply stages because they never
// expose an authorize or apply call.

import { deepFreeze } from '../../src/ws2-provisioning/index.mjs';
import { fail } from './errors.mjs';
import {
  RECORD_KIND,
  RECORD_VERSION,
  assertRecord
} from './model.mjs';

const DIGEST = /^[a-f0-9]{64}$/;
const APPROVAL_ID = /^[a-f0-9]{32}$/;
const OUTCOMES = Object.freeze(['revoked', 'unconfirmed', 'not-connected']);

const isPlainObject = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

function requireRecord(record) {
  assertRecord(record);
  if (record.v !== RECORD_VERSION || record.kind !== RECORD_KIND) {
    fail('invalid_service_record', 'The record was not produced by the operational inventory');
  }
  return record;
}

function requireLiveIdle(record, action) {
  if (record.status !== 'live_verified') {
    fail(action + '_requires_verified_live',
      'This action only builds on a service the engine verified live for this site');
  }
  if (record.activity) {
    if (record.activity.failed) {
      fail('resolve_failed_run_first',
        'Resolve the open failed run before starting another change');
    }
    if (record.activity.pendingVerification) {
      fail('verify_current_run_first',
        'Finish verifying the current run before starting another change');
    }
    fail('service_busy', 'A change is already open for this service');
  }
  if (typeof record.liveJobId !== 'string' || !record.liveJobId) {
    fail('no_lifecycle_job',
      'This service has no provisioning job the shared lifecycle can build on');
  }
}

function requireInput(input) {
  if (!isPlainObject(input)) {
    fail('invalid_action_input', 'The action needs the wiring lifecycle input');
  }
  if (typeof input.jobId !== 'string' || !input.jobId) {
    fail('invalid_action_input', 'The action needs a job id');
  }
  return input;
}

function assertManifest(manifest, record, kind) {
  if (!isPlainObject(manifest) || manifest.kind !== kind) {
    fail('invalid_staged_manifest',
      'The controller must return the reviewed ' + kind + ' manifest');
  }
  if (manifest.service !== record.service) {
    fail('staged_service_mismatch', 'The staged manifest names another service');
  }
  if (!manifest.fence || !manifest.fence.site ||
      manifest.fence.site.id !== record.siteId) {
    fail('staged_site_mismatch', 'The staged manifest names another site');
  }
  return manifest;
}

function assertCheckpoint(checkpoint, record, decision) {
  if (!isPlainObject(checkpoint) || typeof checkpoint.jobId !== 'string' ||
      checkpoint.decision !== decision || checkpoint.siteId !== record.siteId) {
    fail('invalid_staged_checkpoint',
      'The controller returned no honest checkpoint for this site');
  }
  return checkpoint;
}

export function createOperationalActions({ controller = null } = {}) {
  async function beginUpdate({ record, input } = {}) {
    const checked = requireRecord(record);
    requireLiveIdle(checked, 'update');
    if (typeof controller?.beginUpdate !== 'function') {
      fail('update_path_not_wired',
        'This build has no shared update controller for the service');
    }
    const staged = await controller.beginUpdate(requireInput(input));
    if (!isPlainObject(staged)) {
      fail('invalid_staged_update', 'The update controller returned no staged review');
    }
    assertManifest(staged.manifest, checked, 'update');
    const checkpoint = assertCheckpoint(staged.checkpoint, checked, 'update');
    const review = staged.review ?? staged.reviewed ?? null;
    const approval = review?.approvalRequest;
    if (!isPlainObject(review) || typeof review.reviewDigest !== 'string' ||
        !DIGEST.test(review.reviewDigest) || !isPlainObject(approval) ||
        typeof approval.approvalId !== 'string' || !APPROVAL_ID.test(approval.approvalId) ||
        typeof approval.approvalDigest !== 'string' || !DIGEST.test(approval.approvalDigest)) {
      fail('invalid_staged_update',
        'The update path must stop at a reviewed approval, not a decision');
    }
    if (checkpoint.nextAction !== 'await_approval' || checkpoint.executionId !== null ||
        checkpoint.reviewApprovalId !== approval.approvalId ||
        checkpoint.reviewApprovalDigest !== approval.approvalDigest) {
      fail('invalid_staged_update',
        'The staged update is not the review the owner still has to decide');
    }
    if ('decision' in staged || 'decisionId' in staged) {
      fail('invalid_staged_update',
        'The operational path never records the owner decision itself');
    }
    return deepFreeze({
      v: 1,
      kind: 'launch-and-own-staged-update',
      service: checked.service,
      siteId: checked.siteId,
      jobId: checkpoint.jobId,
      manifest: staged.manifest,
      checkpoint,
      report: staged.report ?? null,
      site: staged.site ?? null,
      baseManifest: staged.baseManifest ?? null,
      review,
      approvalRequest: approval,
      updateTouches: Object.freeze([...(staged.updateTouches ?? [])]),
      requiresOwnerDecision: true,
      wroteNothing: true
    });
  }

  async function beginUninstall({ record, input } = {}) {
    const checked = requireRecord(record);
    requireLiveIdle(checked, 'uninstall');
    if (typeof controller?.beginUninstall !== 'function') {
      fail('uninstall_path_not_wired',
        'This build has no shared uninstall controller for the service');
    }
    const staged = await controller.beginUninstall(requireInput(input));
    if (!isPlainObject(staged)) {
      fail('invalid_staged_uninstall', 'The uninstall controller returned no staged review');
    }
    assertManifest(staged.manifest, checked, 'uninstall');
    const checkpoint = assertCheckpoint(staged.checkpoint, checked, 'uninstall');
    if (checkpoint.phase === 'uninstalled') {
      fail('invalid_staged_uninstall',
        'A staged uninstall must not have deleted anything yet');
    }
    if ('decision' in staged || 'decisionId' in staged) {
      fail('invalid_staged_uninstall',
        'The operational path never records the owner decision itself');
    }
    const review = staged.review ?? staged.reviewed ?? null;
    const approval = review?.approvalRequest;
    if (!isPlainObject(review) || typeof review.reviewDigest !== 'string' ||
        !DIGEST.test(review.reviewDigest) || !isPlainObject(approval) ||
        typeof approval.approvalId !== 'string' || !APPROVAL_ID.test(approval.approvalId) ||
        typeof approval.approvalDigest !== 'string' || !DIGEST.test(approval.approvalDigest)) {
      fail('invalid_staged_uninstall',
        'The uninstall path must stop at a reviewed approval, not a deletion');
    }
    if (checkpoint.nextAction !== 'await_approval' || checkpoint.executionId !== null ||
        checkpoint.reviewApprovalId !== approval.approvalId ||
        checkpoint.reviewApprovalDigest !== approval.approvalDigest) {
      fail('invalid_staged_uninstall',
        'The staged uninstall is not the review the owner still has to decide');
    }
    const destructive = staged.exportObligation?.destructive === true ||
      checked.uninstall?.destructive === true;
    return deepFreeze({
      v: 1,
      kind: 'launch-and-own-staged-uninstall',
      service: checked.service,
      siteId: checked.siteId,
      jobId: checkpoint.jobId,
      manifest: staged.manifest,
      checkpoint,
      report: staged.report ?? null,
      site: staged.site ?? null,
      baseManifest: staged.baseManifest ?? null,
      exportObligation: staged.exportObligation ?? null,
      review,
      approvalRequest: approval,
      dataAtRisk: Object.freeze([...(staged.exportObligation?.resourceKeys ??
        checked.uninstall?.dataAtRisk ?? [])]),
      destructive,
      requiresOwnerDecision: true,
      wroteNothing: true
    });
  }

  async function revokeAccess({ record, input = {} } = {}) {
    const checked = requireRecord(record);
    if (typeof controller?.revokeAccess !== 'function') {
      fail('revoke_path_not_wired', 'This build has no provider revocation path');
    }
    if (!Array.isArray(checked.providers) || checked.providers.length === 0) {
      fail('no_provider_connection', 'This service records no provider connection to disconnect');
    }
    if (!isPlainObject(input)) {
      fail('invalid_action_input', 'The revocation input must be an object');
    }
    const result = await controller.revokeAccess(input);
    if (!isPlainObject(result) || !OUTCOMES.includes(result.github) ||
        !OUTCOMES.includes(result.cloudflare) || typeof result.fullyRevoked !== 'boolean') {
      fail('invalid_revocation_result',
        'Provider revocation must report one summarized outcome per provider');
    }
    // Only the summary leaves this function. Tokens, provider responses and
    // exception bodies never do.
    return deepFreeze({
      v: 1,
      kind: 'launch-and-own-provider-revocation',
      service: checked.service,
      siteId: checked.siteId,
      statuses: deepFreeze({ github: result.github, cloudflare: result.cloudflare }),
      fullyRevoked: result.fullyRevoked,
      deletesResources: false,
      note: 'Disconnecting access deletes nothing; it stops Launch & Own verifying or managing these services until you reconnect.'
    });
  }

  return deepFreeze({
    v: 1,
    kind: 'launch-and-own-operational-actions',
    supports: deepFreeze({
      update: typeof controller?.beginUpdate === 'function',
      uninstall: typeof controller?.beginUninstall === 'function',
      revoke: typeof controller?.revokeAccess === 'function'
    }),
    beginUpdate,
    beginUninstall,
    revokeAccess
  });
}
