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

import {
  deepFreeze,
  digestOf,
  manifestDigest
} from '../../src/ws2-provisioning/index.mjs';
import { fail } from './errors.mjs';
import {
  RECORD_KIND,
  RECORD_VERSION,
  assertRecord
} from './model.mjs';
import { normalizeProviderConnections } from './paths.mjs';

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

function manifestDigestOf(manifest) {
  try {
    return manifestDigest(manifest);
  } catch {
    fail('invalid_staged_manifest',
      'The controller returned a manifest the reviewed catalogue cannot validate');
  }
}

// The staged manifest must be the reviewed change for this exact inventory
// record: the same service, site and tenant fence, and one manifest digest.
function assertManifest(manifest, record, kind) {
  if (!isPlainObject(manifest) || manifest.kind !== kind) {
    fail('invalid_staged_manifest',
      'The controller must return the reviewed ' + kind + ' manifest');
  }
  if (manifest.service !== record.service) {
    fail('staged_service_mismatch', 'The staged manifest names another service');
  }
  if (!isPlainObject(manifest.fence) || !isPlainObject(manifest.fence.site) ||
      manifest.fence.site.id !== record.siteId) {
    fail('staged_site_mismatch', 'The staged manifest names another site');
  }
  if (digestOf(manifest.fence) !== record.fenceDigest) {
    fail('staged_fence_mismatch',
      'The staged manifest names another tenant for this site');
  }
  return manifestDigestOf(manifest);
}

// The checkpoint must be the lifecycle job the review was expected to open,
// under the same fence, for the same reviewed manifest. A same-site job from
// another tenant, a different job, or a checkpoint for something else is
// refused before its payload is ever shown as this record's review.
function assertCheckpoint(checkpoint, record, {
  decision, jobId, manifestDigest: reviewedDigest
}) {
  if (!isPlainObject(checkpoint) || typeof checkpoint.jobId !== 'string' ||
      checkpoint.decision !== decision || checkpoint.siteId !== record.siteId) {
    fail('invalid_staged_checkpoint',
      'The controller returned no honest checkpoint for this site');
  }
  if (checkpoint.jobId !== jobId) {
    fail('staged_job_mismatch',
      'The staged checkpoint belongs to another lifecycle job');
  }
  if (checkpoint.fenceDigest !== record.fenceDigest) {
    fail('staged_fence_mismatch',
      'The staged checkpoint belongs to another tenant fence');
  }
  if (checkpoint.manifestDigest !== reviewedDigest) {
    fail('staged_manifest_mismatch',
      'The staged checkpoint belongs to another reviewed manifest');
  }
  return checkpoint;
}

function assertReport(report, checkpoint) {
  if (isPlainObject(report) && typeof report.digest === 'string' &&
      report.digest !== checkpoint.capabilityDigest) {
    fail('staged_report_mismatch',
      'The staged preflight report belongs to another run');
  }
  return report;
}

// The review the owner is shown must be the one that produced the approval
// and the exact reviewed manifest. When the controller returns the WS4 review
// bundle, its own digest is recomputed as well.
function assertReview(review, record, {
  decision, manifestDigest: reviewedDigest, approval
}) {
  if (!isPlainObject(review)) {
    fail('invalid_staged_review', 'The controller returned no reviewed approval');
  }
  const bundle = isPlainObject(review.bundle) ? review.bundle : review;
  if (bundle.service !== record.service || bundle.decision !== decision) {
    fail('staged_review_mismatch', 'The review names another service or change');
  }
  if (bundle.siteId !== record.siteId) {
    fail('staged_review_mismatch', 'The review names another site');
  }
  // The WS4 review bundle records the WS2 envelope fence digest, which is a
  // different derivation from the checkpoint/inventory fence digest. Binding
  // the review to the reviewed manifest — and the manifest to this exact
  // fence in assertManifest — proves the same tenant without comparing two
  // differently-derived digests.
  if (bundle.manifestDigest !== reviewedDigest) {
    fail('staged_review_mismatch', 'The review names another reviewed manifest');
  }
  if (bundle.approvalId !== approval.approvalId ||
      bundle.approvalDigest !== approval.approvalDigest) {
    fail('staged_review_mismatch', 'The review and the approval request disagree');
  }
  if (isPlainObject(review.bundle)) {
    const { reviewDigest, ...payload } = review.bundle;
    if (review.reviewDigest !== reviewDigest || digestOf(payload) !== reviewDigest) {
      fail('staged_review_mismatch', 'The review digest does not match the review it shows');
    }
  }
  return review;
}

export function createOperationalActions({
  controller = null, providerConnections: boundConnections = null
} = {}) {
  async function beginUpdate({ record, input } = {}) {
    const checked = requireRecord(record);
    requireLiveIdle(checked, 'update');
    if (typeof controller?.beginUpdate !== 'function') {
      fail('update_path_not_wired',
        'This build has no shared update controller for the service');
    }
    const expected = requireInput(input);
    const staged = await controller.beginUpdate(expected);
    if (!isPlainObject(staged)) {
      fail('invalid_staged_update', 'The update controller returned no staged review');
    }
    if ('decision' in staged || 'decisionId' in staged) {
      fail('invalid_staged_update',
        'The operational path never records the owner decision itself');
    }
    const reviewedDigest = assertManifest(staged.manifest, checked, 'update');
    const checkpoint = assertCheckpoint(staged.checkpoint, checked, {
      decision: 'update', jobId: expected.jobId, manifestDigest: reviewedDigest
    });
    assertReport(staged.report, checkpoint);
    const review = staged.review ?? staged.reviewed ?? null;
    const approval = review?.approvalRequest;
    if (!isPlainObject(review) || typeof review.reviewDigest !== 'string' ||
        !DIGEST.test(review.reviewDigest) || !isPlainObject(approval) ||
        typeof approval.approvalId !== 'string' || !APPROVAL_ID.test(approval.approvalId) ||
        typeof approval.approvalDigest !== 'string' || !DIGEST.test(approval.approvalDigest)) {
      fail('invalid_staged_update',
        'The update path must stop at a reviewed approval, not a decision');
    }
    assertReview(review, checked, {
      decision: 'update', manifestDigest: reviewedDigest, approval
    });
    if (checkpoint.nextAction !== 'await_approval' || checkpoint.executionId !== null ||
        checkpoint.reviewApprovalId !== approval.approvalId ||
        checkpoint.reviewApprovalDigest !== approval.approvalDigest) {
      fail('invalid_staged_update',
        'The staged update is not the review the owner still has to decide');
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
    const expected = requireInput(input);
    const staged = await controller.beginUninstall(expected);
    if (!isPlainObject(staged)) {
      fail('invalid_staged_uninstall', 'The uninstall controller returned no staged review');
    }
    if ('decision' in staged || 'decisionId' in staged) {
      fail('invalid_staged_uninstall',
        'The operational path never records the owner decision itself');
    }
    const reviewedDigest = assertManifest(staged.manifest, checked, 'uninstall');
    const checkpoint = assertCheckpoint(staged.checkpoint, checked, {
      decision: 'uninstall', jobId: expected.jobId, manifestDigest: reviewedDigest
    });
    assertReport(staged.report, checkpoint);
    if (checkpoint.phase === 'uninstalled') {
      fail('invalid_staged_uninstall',
        'A staged uninstall must not have deleted anything yet');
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
    assertReview(review, checked, {
      decision: 'uninstall', manifestDigest: reviewedDigest, approval
    });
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

  async function revokeAccess({
    record, input = {}, providerConnections: connections = boundConnections
  } = {}) {
    const checked = requireRecord(record);
    if (typeof controller?.revokeAccess !== 'function') {
      fail('revoke_path_not_wired', 'This build has no provider revocation path');
    }
    // The descriptor and this action must agree about what may be
    // disconnected, and that answer comes from the signed-in owner's current
    // provider connections — not from the resources a lifecycle run recorded.
    const connected = normalizeProviderConnections(connections);
    if (connected === null) {
      fail('provider_connections_unavailable',
        'Sign in again so this action can read your provider connections');
    }
    if (connected.length === 0) {
      fail('no_provider_connection', 'You have no connected provider account to disconnect');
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
      providers: connected,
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
