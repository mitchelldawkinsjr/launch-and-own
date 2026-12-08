// The WS4 provisioning job engine.
//
// One orchestration path for every catalogue service: preflight, review,
// authorization, dispatch and verification, with retry, resume,
// reauthorization and reconciliation as properties of the same loop. These
// tests run the engine exactly as the wiring stream will (injected registry,
// store, clock and evidence collector) against mock providers that keep
// truthful state, and attack it: replays, tampered envelopes, session re-keys,
// expired mid-run authorizations, ambiguous provider responses, lost removal
// responses, non-retryable failures, interrupted persistence and multi-phase
// receipt history.
//
// No network, no credential, no secret material.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  buildApprovalRequest,
  buildPreflightReport,
  digestOf,
  manifestDigest
} from '../../src/ws2-provisioning/index.mjs';
import {
  assertCheckpointRedacted,
  buildConsentRecords,
  createMemoryJobStore,
  createProviderRegistry,
  createProvisioningEngine
} from '../../onboarding/ws4-orchestration/index.mjs';
import { openSqliteJobStore } from '../../onboarding/ws4-orchestration/sqlite-store.mjs';
import {
  APPROVAL_IDS,
  JOB_IDS,
  NOW,
  createEngineHarness,
  createMockAdapter,
  createMockEvidenceCollector,
  formsConsentInputs,
  mockAttemptEvidence,
  mockRegistry
} from './scenario.mjs';
import {
  ARTIFACT,
  RESOURCE_PARAMS,
  commit,
  file,
  makeManifest,
  makeSnapshot,
  makeUninstallManifest
} from '../fixtures/ws2-provisioning/scenario.mjs';

function throwsCode(fn, code) {
  assert.throws(fn, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

async function rejectsCode(promise, code) {
  await assert.rejects(promise, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

const SESSION = { authorizationEpoch: 7, sessionHash: 'b'.repeat(64) };

// Drive one provision decision through preflight, review and authorization.
// The approval envelope is always the exact one the recorded review built.
async function authorized(harness, {
  jobId, manifest, approvalId, consent = null, baseManifest = null, currentManifest = null
} = {}) {
  const pre = await harness.engine.preflightJob({ jobId, manifest, snapshot: makeSnapshot() });
  const useConsent = consent ?? harness.consentFor(manifest);
  const review = await harness.engine.reviewJob({
    jobId, manifest, preflight: pre.report, approvalId, consent: useConsent,
    ...(baseManifest ? { baseManifest } : {}),
    ...(currentManifest ? { currentManifest } : {})
  });
  const result = await harness.engine.authorizeJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest,
    consent: useConsent, expected: harness.expected(),
    ...(baseManifest ? { baseManifest } : {}),
    ...(currentManifest ? { currentManifest } : {})
  });
  return {
    preflight: pre.report, approval: review.approvalRequest,
    consent: useConsent, review, ...result
  };
}

// Drive one provision decision through its first run to pending_deployment.
async function completed(harness, { jobId, manifest, approvalId } = {}) {
  const base = await authorized(harness, { jobId, manifest, approvalId });
  const run = await harness.engine.runJob({
    jobId, manifest, preflight: base.preflight, approval: base.approval,
    execution: base.execution, expected: harness.expected()
  });
  return { ...base, run };
}

// A store wrapper whose every method is asynchronous, proving the engine
// awaits durable persistence instead of assuming synchronous storage.
function asyncStore(base) {
  const wrapped = {};
  for (const key of Object.keys(base)) {
    const value = base[key];
    if (typeof value !== 'function') continue;
    wrapped[key] = async (...args) => {
      await Promise.resolve();
      return value.apply(base, args);
    };
  }
  return wrapped;
}

// A store wrapper that interrupts one specific method once, at the call the
// test names — exactly where a durable write would land after the provider
// call already succeeded.
function interruptingStore(base, { method, when = () => true }) {
  let armed = true;
  const wrapped = {};
  for (const key of Object.keys(base)) {
    const value = base[key];
    if (typeof value !== 'function') continue;
    wrapped[key] = key === method
      ? async (...args) => {
        if (armed && when(...args)) {
          armed = false;
          throw new Error('mock storage interruption during ' + method);
        }
        return value.apply(base, args);
      }
      : (...args) => value.apply(base, args);
  }
  return wrapped;
}

// An adapter whose observation lies in one specific way, with the WS2 shape
// intact: the read-back evidence must be refused, not trusted.
function tamperObserve(adapter, operationId, override) {
  const implementation = adapter.adapter.implementations[operationId];
  return Object.freeze({
    ...adapter.adapter,
    implementations: Object.freeze({
      ...adapter.adapter.implementations,
      [operationId]: Object.freeze({ ...implementation, observe: async () => override })
    })
  });
}

test('a zip launch job runs the common phases to live with one receipt per plan step', async () => {
  const h = createEngineHarness({});
  const manifest = makeManifest('zip_launch');
  const jobId = JOB_IDS.zip;

  const pre = await h.engine.preflightJob({ jobId, manifest, snapshot: makeSnapshot() });
  assert.equal(pre.report.status, 'ready');
  assert.equal(pre.checkpoint.phase, 'preflight_ready');
  assert.equal(pre.checkpoint.nextAction, 'authorize');

  const consent = h.consentFor(manifest);
  const review = await h.engine.reviewJob({
    jobId, manifest, preflight: pre.report, approvalId: APPROVAL_IDS.zip, consent
  });
  assert.equal(review.checkpoint.phase, 'awaiting_approval');
  assert.equal(review.checkpoint.planDigest, review.plan.planDigest);
  // The review persisted its approval linkage: the exact envelope the owner
  // decided on, by id and digest.
  assert.equal(review.checkpoint.reviewApprovalId, APPROVAL_IDS.zip);
  assert.equal(review.checkpoint.reviewApprovalDigest, review.approvalRequest.approvalDigest);
  assert.deepEqual(review.checkpoint.consentDigests, {
    scope: consent.records.scope.digest,
    cost: consent.records.cost.digest,
    privacy: consent.records.privacy.digest
  });

  const auth = await h.engine.authorizeJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest,
    consent, expected: h.expected()
  });
  assert.equal(auth.checkpoint.phase, 'queued');
  assert.equal(auth.checkpoint.executionId, auth.execution.executionId);
  assert.equal(auth.binding.planDigest, review.plan.planDigest);
  assert.deepEqual(auth.checkpoint.steps.map(step => step.state),
    ['pending', 'pending', 'pending', 'pending']);

  const run = await h.engine.runJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest,
    execution: auth.execution, expected: h.expected()
  });
  assert.equal(run.checkpoint.phase, 'pending_deployment');
  assert.deepEqual(run.dispatched, ['repository', 'files', 'pages_project', 'analytics_site']);
  assert.equal(run.blocked, undefined);
  const receipts = h.store.receiptsForApproval(review.approvalRequest.approvalDigest);
  assert.equal(receipts.length, 4);
  for (const receipt of receipts) {
    assert.equal(receipt.outcome, 'applied');
    assert.equal(receipt.attempt, 1);
    assert.deepEqual(receipt.reconcile, { required: false, reason: '' });
  }

  const verified = await h.engine.verifyJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest
  });
  assert.equal(verified.verified, true);
  assert.equal(verified.checkpoint.phase, 'live');
  assert.equal(verified.checkpoint.nextAction, 'none');
  assert.equal(verified.observations.length, 4);
  // The read-back matched the exact resource and revision the approved run
  // recorded, including the pinned commit revision of the deployment.
  const filesObservation = verified.observations.find(o => o.resourceKey === 'files');
  assert.match(filesObservation.revision, /^[0-9a-f]{40}$/);

  // The persisted job state is redacted at every phase it passed through, and
  // every step shows the attempt and receipt that produced its outcome.
  const stored = h.store.readJob(jobId);
  assert.equal(assertCheckpointRedacted(stored), true);
  const serialized = JSON.stringify(stored);
  assert.equal(serialized.includes('expectedHeadOid'), false);
  assert.equal(serialized.includes('willow-owner'), false);
  assert.equal(serialized.includes('https://'), false);
  for (const step of stored.steps) {
    assert.equal(step.attempt, 1);
    assert.equal(step.state, 'applied');
    assert.ok(step.receiptId);
  }
});

test('a reviewed service (forms) runs the same common path with its cost consent', async () => {
  const h = createEngineHarness({});
  const manifest = makeManifest('forms');

  // Evidence and usage without the two acknowledgements: the review can be
  // shown, but the consent is not ready and authorization must refuse it.
  const refusedJob = JOB_IDS.forms + '-unacknowledged';
  const refused = await h.engine.preflightJob({ jobId: refusedJob, manifest, snapshot: makeSnapshot() });
  const unacknowledged = h.consentFor(manifest, formsConsentInputs());
  await h.engine.reviewJob({
    jobId: refusedJob, manifest, preflight: refused.report,
    approvalId: APPROVAL_IDS.alt, consent: unacknowledged
  });
  const refusedReview = await h.engine.reviewJob({
    jobId: refusedJob, manifest, preflight: refused.report,
    approvalId: APPROVAL_IDS.alt, consent: unacknowledged
  });
  await rejectsCode(h.engine.authorizeJob({
    jobId: refusedJob, manifest, preflight: refused.report,
    approval: refusedReview.approvalRequest, consent: unacknowledged, expected: h.expected()
  }), 'cost_review_not_ready');
  assert.equal(h.store.readJob(refusedJob).phase, 'awaiting_approval');
  assert.equal(h.store.readJob(refusedJob).lastCode, 'cost_review_not_ready');

  // The acknowledged review authorizes and runs the same common path.
  const jobId = JOB_IDS.forms;
  const pre = await h.engine.preflightJob({ jobId, manifest, snapshot: makeSnapshot() });
  const consent = h.consentFor(manifest, {
    ...formsConsentInputs(), costAcknowledgement: true, privacyAcknowledgement: true
  });
  const review = await h.engine.reviewJob({
    jobId, manifest, preflight: pre.report, approvalId: APPROVAL_IDS.forms, consent
  });
  assert.equal(review.plan.steps.length, 5);
  const auth = await h.engine.authorizeJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest,
    consent, expected: h.expected()
  });
  const run = await h.engine.runJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest,
    execution: auth.execution, expected: h.expected()
  });
  assert.equal(run.checkpoint.phase, 'pending_deployment');
  assert.equal(h.store.receiptsForApproval(review.approvalRequest.approvalDigest).length, 5);
  const verified = await h.engine.verifyJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest
  });
  assert.equal(verified.verified, true);
  assert.equal(verified.checkpoint.phase, 'live');
});

test('authorization without consent records is refused, whatever the checkpoint remembers', async () => {
  const h = createEngineHarness({});
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-test-consent-required';
  const pre = await h.engine.preflightJob({ jobId, manifest, snapshot: makeSnapshot() });
  const consent = h.consentFor(manifest);
  const review = await h.engine.reviewJob({
    jobId, manifest, preflight: pre.report, approvalId: APPROVAL_IDS.zip, consent
  });
  // A saved review with its consent digests is not enough: the consent
  // records themselves must be re-presented and re-verified at authorization.
  await rejectsCode(h.engine.authorizeJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest,
    expected: h.expected()
  }), 'consent_required');
  assert.equal(h.store.readJob(jobId).lastCode, 'consent_required');

  // Consent derived for another service has the right shape and valid
  // digests, and still cannot authorize a zip review.
  const foreignConsent = h.consentFor(makeManifest('forms'), {
    ...formsConsentInputs(), costAcknowledgement: true, privacyAcknowledgement: true
  });
  await rejectsCode(h.engine.reviewJob({
    jobId: jobId + '-foreign', manifest, preflight: pre.report,
    approvalId: APPROVAL_IDS.alt, consent: foreignConsent
  }), 'job_unknown');
  const foreignJob = await h.engine.preflightJob({
    jobId: jobId + '-foreign', manifest, snapshot: makeSnapshot()
  });
  await rejectsCode(h.engine.reviewJob({
    jobId: jobId + '-foreign', manifest, preflight: foreignJob.report,
    approvalId: APPROVAL_IDS.alt, consent: foreignConsent
  }), 'consent_not_bound');
  assert.equal(h.store.readJob(jobId + '-foreign').phase, 'preflight_ready');

  // The reviewed consent authorizes; consent with different content than the
  // one the owner saw is refused even when it is ready and bound.
  const auth = await h.engine.authorizeJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest,
    consent, expected: h.expected()
  });
  assert.equal(auth.checkpoint.phase, 'queued');
});

test('authorization accepts only the approval envelope the recorded review built', async () => {
  const h = createEngineHarness({});
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-test-review-binding';
  const pre = await h.engine.preflightJob({ jobId, manifest, snapshot: makeSnapshot() });
  const consent = h.consentFor(manifest);
  const review = await h.engine.reviewJob({
    jobId, manifest, preflight: pre.report, approvalId: APPROVAL_IDS.zip, consent
  });

  // A different, perfectly valid WS2 envelope for the same manifest and
  // preflight was never shown to this job's owner.
  const otherEnvelope = buildApprovalRequest({
    manifest, preflight: pre.report, approvalId: APPROVAL_IDS.alt,
    issuedAt: NOW + 40, expiresAt: NOW + 600
  });
  await rejectsCode(h.engine.authorizeJob({
    jobId, manifest, preflight: pre.report, approval: otherEnvelope,
    consent, expected: h.expected()
  }), 'review_binding_mismatch');
  const stored = h.store.readJob(jobId);
  assert.equal(stored.phase, 'awaiting_approval');
  assert.equal(stored.lastCode, 'review_binding_mismatch');
  assert.equal(stored.approvalDigest, null);

  // The envelope the review built still authorizes.
  const auth = await h.engine.authorizeJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest,
    consent, expected: h.expected()
  });
  assert.equal(auth.checkpoint.phase, 'queued');
});

test('a crash mid-run resumes without re-dispatching terminal resources', async () => {
  const h = createEngineHarness({});
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-test-crash-resume';
  const { preflight, approval, execution } = await authorized(h, {
    jobId, manifest, approvalId: APPROVAL_IDS.zip
  });

  const stopped = await h.engine.runJob({
    jobId, manifest, preflight, approval, execution, expected: h.expected(), stopAfter: 2
  });
  assert.equal(stopped.stopped, true);
  assert.equal(stopped.checkpoint.phase, 'provisioning');
  assert.equal(stopped.checkpoint.nextAction, 'resume');
  assert.deepEqual(stopped.dispatched, ['repository', 'files']);
  assert.equal(h.github.calls.filter(call => call.method === 'apply').length, 2);

  const resumed = await h.engine.resumeJob({
    jobId, manifest, preflight, approval, execution, expected: h.expected()
  });
  assert.equal(resumed.checkpoint.phase, 'pending_deployment');
  assert.deepEqual(resumed.dispatched, ['pages_project', 'analytics_site']);
  // The terminal resources were never re-dispatched: same two applies.
  assert.equal(h.github.calls.filter(call => call.method === 'apply').length, 2);
  assert.equal(h.cloudflare.calls.filter(call => call.method === 'apply').length, 2);
  // One receipt per resource, each with attempt 1 only.
  const receipts = h.store.receiptsForApproval(approval.approvalDigest);
  assert.equal(receipts.length, 4);
  assert.ok(receipts.every(receipt => receipt.attempt === 1));

  const verified = await h.engine.verifyJob({ jobId, manifest, preflight, approval });
  assert.equal(verified.verified, true);
});

test('an ambiguous provider response blocks every further write until reconciled', async () => {
  const h = createEngineHarness({
    cloudflare: createMockAdapter('cloudflare', {
      outcomes: { 'cloudflare.pages.project.create': ['unknown', 'applied'] }
    })
  });
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-test-ambiguous-absent';
  const { preflight, approval, execution } = await authorized(h, {
    jobId, manifest, approvalId: APPROVAL_IDS.zip
  });

  const run = await h.engine.runJob({
    jobId, manifest, preflight, approval, execution, expected: h.expected()
  });
  assert.equal(run.blocked, 'reconciling');
  assert.equal(run.checkpoint.phase, 'reconciling');
  assert.equal(run.checkpoint.lastCode, 'reconcile_required');
  assert.equal(run.checkpoint.nextAction, 'reconcile');
  assert.deepEqual(run.dispatched, ['repository', 'files', 'pages_project']);
  const ambiguous = h.store.receiptsForApproval(approval.approvalDigest)
    .find(receipt => receipt.resourceKey === 'pages_project');
  assert.equal(ambiguous.outcome, 'unknown');
  assert.equal(ambiguous.reconcile.required, true);
  // The persisted step shows the attempt's honest state and its receipt.
  const storedStep = h.store.readJob(jobId).steps
    .find(step => step.resourceKey === 'pages_project');
  assert.equal(storedStep.state, 'unknown');
  assert.equal(storedStep.attempt, 1);
  assert.equal(storedStep.receiptId, ambiguous.receiptId);

  // A further write is refused outright while an outcome is unresolved.
  await rejectsCode(h.engine.runJob({
    jobId, manifest, preflight, approval, execution, expected: h.expected()
  }), 'reconcile_required');

  // Reconciliation observes the truth: the write did not land.
  const reconciled = await h.engine.reconcileJob({ jobId, manifest, preflight, approval });
  assert.deepEqual(reconciled.resolved, ['pages_project']);
  assert.deepEqual(reconciled.inconclusive, []);
  assert.deepEqual(reconciled.unresolved, []);
  assert.equal(reconciled.checkpoint.phase, 'provisioning');
  assert.equal(reconciled.checkpoint.nextAction, 'resume');
  const resolved = h.store.receiptsForApproval(approval.approvalDigest)
    .find(receipt => receipt.resourceKey === 'pages_project');
  assert.equal(resolved.outcome, 'failed');
  assert.deepEqual(resolved.error, { code: 'provider_write_absent', retryable: true });
  assert.equal(resolved.attempt, 1);

  // The retry is a new attempt under a fresh permit, and it lands.
  const resumed = await h.engine.resumeJob({
    jobId, manifest, preflight, approval, execution, expected: h.expected()
  });
  assert.equal(resumed.checkpoint.phase, 'pending_deployment');
  const pagesReceipts = h.store.receiptsForApproval(approval.approvalDigest)
    .filter(receipt => receipt.resourceKey === 'pages_project');
  assert.equal(pagesReceipts.length, 2);
  assert.deepEqual(pagesReceipts.map(receipt => receipt.attempt).sort(), [1, 2]);
  assert.ok(pagesReceipts.some(receipt => receipt.outcome === 'applied' && receipt.attempt === 2));

  const verified = await h.engine.verifyJob({ jobId, manifest, preflight, approval });
  assert.equal(verified.verified, true);
});

test('a write that landed before an ambiguous response is reconciled as applied, never re-dispatched', async () => {
  const h = createEngineHarness({
    cloudflare: createMockAdapter('cloudflare', {
      outcomes: { 'cloudflare.pages.project.create': ['unknown_applied'] }
    })
  });
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-test-ambiguous-applied';
  const { preflight, approval, execution } = await authorized(h, {
    jobId, manifest, approvalId: APPROVAL_IDS.zip
  });

  const run = await h.engine.runJob({
    jobId, manifest, preflight, approval, execution, expected: h.expected()
  });
  assert.equal(run.blocked, 'reconciling');
  assert.deepEqual(run.dispatched, ['repository', 'files', 'pages_project']);
  const pagesApplies = h.cloudflare.calls.filter(call =>
    call.method === 'apply' && call.operationId === 'cloudflare.pages.project.create').length;
  assert.equal(pagesApplies, 1);

  const reconciled = await h.engine.reconcileJob({ jobId, manifest, preflight, approval });
  assert.deepEqual(reconciled.resolved, ['pages_project']);
  const resolved = h.store.receiptsForApproval(approval.approvalDigest)
    .find(receipt => receipt.resourceKey === 'pages_project');
  assert.equal(resolved.outcome, 'applied');
  assert.equal(resolved.attempt, 1);
  assert.equal(resolved.provider.resourceName, 'esp-willow-studio-site');
  assert.deepEqual(resolved.reconcile, {
    required: false, reason: 'observation confirmed the write landed with the expected resource state'
  });

  // The resume skips the reconciled step: terminal resources are never
  // re-dispatched, so the provider still saw exactly one apply.
  const resumed = await h.engine.resumeJob({
    jobId, manifest, preflight, approval, execution, expected: h.expected()
  });
  assert.equal(resumed.checkpoint.phase, 'pending_deployment');
  assert.deepEqual(resumed.dispatched, ['analytics_site']);
  assert.equal(h.cloudflare.calls.filter(call =>
    call.method === 'apply' && call.operationId === 'cloudflare.pages.project.create').length, 1);

  const verified = await h.engine.verifyJob({ jobId, manifest, preflight, approval });
  assert.equal(verified.verified, true);
});

test('an inconclusive reconciliation never manufactures an outcome', async () => {
  const h = createEngineHarness({
    cloudflare: createMockAdapter('cloudflare', {
      outcomes: { 'cloudflare.pages.project.create': ['unknown', 'error', 'absent', 'applied'] }
    })
  });
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-test-reconcile-inconclusive';
  const { preflight, approval, execution } = await authorized(h, {
    jobId, manifest, approvalId: APPROVAL_IDS.zip
  });
  const run = await h.engine.runJob({
    jobId, manifest, preflight, approval, execution, expected: h.expected()
  });
  assert.equal(run.blocked, 'reconciling');

  // The observation itself fails: nothing is resolved, nothing manufactured.
  const inconclusive = await h.engine.reconcileJob({ jobId, manifest, preflight, approval });
  assert.deepEqual(inconclusive.resolved, []);
  assert.deepEqual(inconclusive.inconclusive, ['pages_project']);
  assert.equal(inconclusive.checkpoint.phase, 'reconciling');
  assert.equal(inconclusive.checkpoint.lastCode, 'reconcile_inconclusive');
  assert.equal(inconclusive.checkpoint.nextAction, 'reconcile');
  const stillUnknown = h.store.receiptsForApproval(approval.approvalDigest)
    .find(receipt => receipt.resourceKey === 'pages_project');
  assert.equal(stillUnknown.outcome, 'unknown');
  assert.equal(stillUnknown.reconcile.required, true);

  // A later observation that succeeds resolves the attempt and the job
  // recovers through the same resume path.
  const resolved = await h.engine.reconcileJob({ jobId, manifest, preflight, approval });
  assert.deepEqual(resolved.resolved, ['pages_project']);
  assert.deepEqual(resolved.inconclusive, []);
  const resumed = await h.engine.resumeJob({
    jobId, manifest, preflight, approval, execution, expected: h.expected()
  });
  assert.equal(resumed.checkpoint.phase, 'pending_deployment');
  const verified = await h.engine.verifyJob({ jobId, manifest, preflight, approval });
  assert.equal(verified.verified, true);
});

test('a retryable known failure resumes under a fresh permit as a new attempt', async () => {
  const h = createEngineHarness({
    github: createMockAdapter('github', {
      outcomes: {
        'github.repository.create': [{ code: 'provider_rate_limited', retryable: true }, 'applied']
      }
    })
  });
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-test-retryable-failure';
  const { preflight, approval, execution } = await authorized(h, {
    jobId, manifest, approvalId: APPROVAL_IDS.zip
  });

  const run = await h.engine.runJob({
    jobId, manifest, preflight, approval, execution, expected: h.expected()
  });
  assert.equal(run.blocked, 'failed');
  assert.equal(run.checkpoint.phase, 'failed');
  assert.equal(run.checkpoint.lastCode, 'provider_rate_limited');
  assert.equal(run.checkpoint.nextAction, 'resume');
  assert.deepEqual(run.dispatched, ['repository']);
  const failed = h.store.receiptsForApproval(approval.approvalDigest).at(-1);
  assert.equal(failed.outcome, 'failed');
  assert.deepEqual(failed.error, { code: 'provider_rate_limited', retryable: true });
  // The persisted step shows the failure and its receipt, not a stale pending.
  const failedStep = h.store.readJob(jobId).steps.find(step => step.resourceKey === 'repository');
  assert.equal(failedStep.state, 'failed');
  assert.equal(failedStep.attempt, 1);
  assert.equal(failedStep.receiptId, failed.receiptId);

  const resumed = await h.engine.resumeJob({
    jobId, manifest, preflight, approval, execution, expected: h.expected()
  });
  assert.equal(resumed.checkpoint.phase, 'pending_deployment');
  assert.deepEqual(resumed.dispatched, ['repository', 'files', 'pages_project', 'analytics_site']);
  const repositoryReceipts = h.store.receiptsForApproval(approval.approvalDigest)
    .filter(receipt => receipt.resourceKey === 'repository');
  assert.equal(repositoryReceipts.length, 2);
  assert.deepEqual(repositoryReceipts.map(receipt => receipt.attempt).sort(), [1, 2]);
  assert.ok(repositoryReceipts.some(receipt => receipt.outcome === 'applied' && receipt.attempt === 2));

  const verified = await h.engine.verifyJob({ jobId, manifest, preflight, approval });
  assert.equal(verified.verified, true);
});

test('a non-retryable failure stops for an owner decision and stays stopped', async () => {
  const h = createEngineHarness({
    github: createMockAdapter('github', {
      outcomes: { 'github.repository.create': [{ code: 'provider_refused_policy', retryable: false }] }
    })
  });
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-test-not-retryable';
  const { preflight, approval, execution } = await authorized(h, {
    jobId, manifest, approvalId: APPROVAL_IDS.zip
  });
  const run = await h.engine.runJob({
    jobId, manifest, preflight, approval, execution, expected: h.expected()
  });
  assert.equal(run.blocked, 'failed');
  assert.equal(run.checkpoint.lastCode, 'provider_refused_policy');
  assert.equal(run.checkpoint.nextAction, 'owner_decision');
  // Nothing after the failed step was dispatched.
  assert.deepEqual(run.dispatched, ['repository']);
  assert.equal(h.cloudflare.calls.filter(call => call.method === 'apply').length, 0);

  // A resume does not manufacture a retry of a non-retryable failure.
  const resumed = await h.engine.resumeJob({
    jobId, manifest, preflight, approval, execution, expected: h.expected()
  });
  assert.equal(resumed.blocked, 'failed');
  assert.equal(resumed.checkpoint.lastCode, 'step_not_retryable');
  assert.equal(resumed.checkpoint.nextAction, 'owner_decision');
  assert.equal(h.github.calls.filter(call => call.method === 'apply').length, 1);
});

test('the session that authorized the run is the session that must finish it', async () => {
  const h = createEngineHarness({});
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-test-session-rekey';
  const { preflight, approval, consent, execution } = await authorized(h, {
    jobId, manifest, approvalId: APPROVAL_IDS.zip
  });
  const partial = await h.engine.runJob({
    jobId, manifest, preflight, approval, execution, expected: h.expected(), stopAfter: 2
  });
  assert.equal(partial.stopped, true);
  assert.deepEqual(partial.dispatched, ['repository', 'files']);

  // The account re-keys between runs. The resume under the old approving
  // session must be refused...
  h.session.authorizationEpoch = 8;
  h.session.sessionHash = 'c'.repeat(64);
  await rejectsCode(h.engine.resumeJob({
    jobId, manifest, preflight, approval, execution, expected: SESSION
  }), 'session_mismatch');
  const refused = h.store.readJob(jobId);
  assert.equal(refused.phase, 'needs_reauthorization');
  assert.equal(refused.lastCode, 'session_mismatch');
  assert.equal(refused.nextAction, 'reauthorize');

  // ...and even the new session cannot continue the dead execution.
  await rejectsCode(h.engine.runJob({
    jobId, manifest, preflight, approval, execution, expected: h.expected()
  }), 'authorization_binding_mismatch');

  // A fresh approval envelope cannot be authorized without a fresh review
  // binding it to this job.
  const unreviewed = buildApprovalRequest({
    manifest, preflight, approvalId: APPROVAL_IDS.alt,
    issuedAt: NOW + 40, expiresAt: NOW + 600
  });
  await rejectsCode(h.engine.authorizeJob({
    jobId, manifest, preflight, approval: unreviewed, consent, expected: h.expected()
  }), 'review_binding_mismatch');

  // The owner re-reviews under the new session; the replacement decision is
  // bound to the same owner-approved plan.
  const reReview = await h.engine.reviewJob({
    jobId, manifest, preflight, approvalId: APPROVAL_IDS.alt, consent
  });
  assert.equal(reReview.checkpoint.planDigest, h.store.readJob(jobId).planDigest);
  assert.equal(reReview.checkpoint.reviewApprovalId, APPROVAL_IDS.alt);
  const reauthorized = await h.engine.authorizeJob({
    jobId, manifest, preflight, approval: reReview.approvalRequest,
    consent, expected: h.expected()
  });
  assert.equal(reauthorized.reauthorizing, true);
  assert.equal(reauthorized.checkpoint.phase, 'queued');
  assert.equal(reauthorized.plan.planDigest, h.store.readJob(jobId).planDigest);
  // The dead approval joined the carried history, and the verified attempts
  // keep their provenance: nothing was reset to pending.
  assert.deepEqual(reauthorized.checkpoint.priorApprovalDigests, [approval.approvalDigest]);
  const carriedSteps = reauthorized.checkpoint.steps.filter(step => step.state === 'applied');
  assert.deepEqual(carriedSteps.map(step => step.resourceKey).sort(), ['files', 'repository']);
  const oldReceipts = h.store.receiptsForApproval(approval.approvalDigest);
  assert.ok(carriedSteps.every(step =>
    oldReceipts.some(receipt => receipt.receiptId === step.receiptId)));

  // The resume under the new authorization dispatches only what it still
  // owes: the provider never sees a second apply for repository or files.
  const finish = await h.engine.runJob({
    jobId, manifest, preflight, approval: reReview.approvalRequest,
    execution: reauthorized.execution, expected: h.expected()
  });
  assert.equal(finish.checkpoint.phase, 'pending_deployment');
  assert.deepEqual(finish.dispatched, ['pages_project', 'analytics_site']);
  assert.equal(h.github.calls.filter(call => call.method === 'apply').length, 2);
  const newReceipts = h.store.receiptsForApproval(reReview.approvalRequest.approvalDigest);
  assert.deepEqual(newReceipts.map(receipt => receipt.resourceKey).sort(),
    ['analytics_site', 'pages_project']);

  // Verification reads every resource back against the receipt of the
  // approved run that created it — whichever approval that was.
  const verified = await h.engine.verifyJob({
    jobId, manifest, preflight, approval: reReview.approvalRequest
  });
  assert.equal(verified.verified, true);
  assert.equal(verified.checkpoint.phase, 'live');
  assert.equal(verified.observations.length, 4);

  // A later update uses the replacement approval as its base and still
  // sees the immutable repository that the original approval created.
  const replacement = reReview.approvalRequest;
  const update = makeManifest('zip_launch', {
    kind: 'update',
    base: { manifestDigest: manifestDigest(manifest), artifactDigest: manifest.artifact.digest,
      approvalDigest: replacement.approvalDigest, revision: verified.observations[1].revision },
    artifact: { ...ARTIFACT, digest: 'b'.repeat(64) },
    resources: { ...RESOURCE_PARAMS.zip_launch,
      files: commit('Update after re-key', [file('public/index.html', '8')]) }
  });
  const updateId = 'ws4-test-rekey-update';
  const scope = { baseManifest: manifest, currentManifest: manifest };
  const next = await authorized(h, {
    jobId: updateId, manifest: update, approvalId: APPROVAL_IDS.forms, ...scope
  });
  const run = await h.engine.runJob({
    jobId: updateId, manifest: update, preflight: next.preflight, approval: next.approval,
    execution: next.execution, expected: h.expected(), baseApproval: replacement, ...scope
  });
  assert.deepEqual(run.dispatched, ['files']);
  const repository = oldReceipts.find(receipt => receipt.resourceKey === 'repository');
  assert.deepEqual(run.chain.resources.repository.receipts, [repository.receiptId]);
  assert.equal(run.chain.complete, true);
});

test('an authorization that expires mid-run is refused at the next step, not the entry check', async () => {
  const github = createMockAdapter('github');
  const cloudflare = createMockAdapter('cloudflare');
  let current = NOW;
  let step = 1;
  const now = () => {
    current += step;
    return current;
  };
  const store = createMemoryJobStore();
  const engine = createProvisioningEngine({
    registry: mockRegistry({ github, cloudflare }),
    store,
    now,
    collectEvidence: createMockEvidenceCollector({
      github, cloudflare,
      overrides: {
        authorizationEpoch: 1, sessionHash: 'd'.repeat(64),
        sessionExpiresAt: NOW + 100000, grantExpiresAt: NOW + 100000
      }
    })
  });
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-test-midrun-expiry';
  const pre = await engine.preflightJob({ jobId, manifest, snapshot: makeSnapshot() });
  const consent = buildConsentRecords({ manifest, now: now() });
  const review = await engine.reviewJob({
    jobId, manifest, preflight: pre.report, approvalId: APPROVAL_IDS.zip, consent
  });
  const auth = await engine.authorizeJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest,
    consent, expected: { authorizationEpoch: 1, sessionHash: 'd'.repeat(64) }
  });
  const first = await engine.runJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest,
    execution: auth.execution, expected: { authorizationEpoch: 1, sessionHash: 'd'.repeat(64) },
    stopAfter: 1
  });
  assert.equal(first.stopped, true);

  // The clock jumps past the approval's lifetime (but stays inside the
  // checkpoint's TTL, so the refusal itself can still be recorded). The next
  // dispatch must re-verify at its own current time and refuse honestly.
  step = 700;
  const refused = await assert.rejects(engine.resumeJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest,
    execution: auth.execution, expected: { authorizationEpoch: 1, sessionHash: 'd'.repeat(64) }
  }), error => {
    assert.equal(error.code, 'evidence_expired');
    assert.equal(error.details.code, 'evidence_expired');
    return true;
  });
  void refused;
  const stored = store.readJob(jobId);
  assert.equal(stored.phase, 'needs_reauthorization');
  assert.equal(stored.lastCode, 'evidence_expired');
  assert.equal(stored.nextAction, 'reauthorize');
});

test('an uninstall job deletes only approved dispositions in reverse order', async () => {
  const h = createEngineHarness({});
  const base = makeManifest('zip_launch');
  const baseRun = await completed(h, {
    jobId: 'ws4-test-uninstall-base', manifest: base, approvalId: APPROVAL_IDS.zip
  });
  const baseVerified = await h.engine.verifyJob({
    jobId: 'ws4-test-uninstall-base', manifest: base,
    preflight: baseRun.preflight, approval: baseRun.approval
  });
  assert.equal(baseVerified.verified, true);

  const uninstall = makeUninstallManifest(base, {
    dispositions: {
      repository: 'retain', files: 'retain',
      pages_project: 'delete', analytics_site: 'delete'
    },
    approvalDigest: baseRun.approval.approvalDigest
  });
  const jobId = JOB_IDS.uninstall;
  const pre = await h.engine.preflightJob({ jobId, manifest: uninstall, snapshot: makeSnapshot() });
  assert.equal(pre.checkpoint.phase, 'live');
  assert.equal(pre.checkpoint.decision, 'uninstall');
  const consent = h.consentFor(uninstall);
  const review = await h.engine.reviewJob({
    jobId, manifest: uninstall, preflight: pre.report,
    approvalId: APPROVAL_IDS.uninstall, consent, baseManifest: base
  });
  assert.deepEqual(review.plan.steps.map(step => step.resourceKey),
    ['analytics_site', 'pages_project']);
  assert.deepEqual([...review.plan.retained], ['files', 'repository']);
  assert.ok(review.plan.steps.every(step => step.destructive === true));

  const auth = await h.engine.authorizeJob({
    jobId, manifest: uninstall, preflight: pre.report, approval: review.approvalRequest,
    consent, expected: h.expected(), baseManifest: base
  });
  assert.equal(auth.checkpoint.phase, 'uninstalling');

  const run = await h.engine.runJob({
    jobId, manifest: uninstall, preflight: pre.report, approval: review.approvalRequest,
    execution: auth.execution, expected: h.expected(),
    baseManifest: base, baseApproval: baseRun.approval
  });
  assert.equal(run.checkpoint.phase, 'uninstalled');
  assert.equal(run.checkpoint.nextAction, 'none');
  assert.deepEqual(run.dispatched, ['analytics_site', 'pages_project']);
  // Only the two approved deletions reached the provider.
  assert.equal(h.cloudflare.calls.filter(call => call.method === 'remove').length, 2);
  assert.equal(h.github.calls.filter(call => call.method === 'remove').length, 0);
  const receipts = h.store.receiptsForApproval(review.approvalRequest.approvalDigest);
  assert.equal(receipts.length, 2);
  assert.ok(receipts.every(receipt => receipt.outcome === 'deleted'));
  assert.deepEqual(receipts.map(receipt => receipt.resourceKey).sort(),
    ['analytics_site', 'pages_project']);
});

test('a removal whose response was lost settles to deleted through its pre-bound identity', async () => {
  const h = createEngineHarness({
    cloudflare: createMockAdapter('cloudflare', {
      outcomes: { 'cloudflare.pages.project.delete': ['throw_after_delete'] }
    })
  });
  const base = makeManifest('zip_launch');
  const baseRun = await completed(h, {
    jobId: 'ws4-test-lost-remove-base', manifest: base, approvalId: APPROVAL_IDS.zip
  });
  const uninstall = makeUninstallManifest(base, {
    dispositions: {
      repository: 'retain', files: 'retain',
      pages_project: 'delete', analytics_site: 'delete'
    },
    approvalDigest: baseRun.approval.approvalDigest
  });
  const jobId = 'ws4-test-lost-remove';
  const pre = await h.engine.preflightJob({ jobId, manifest: uninstall, snapshot: makeSnapshot() });
  const consent = h.consentFor(uninstall);
  const review = await h.engine.reviewJob({
    jobId, manifest: uninstall, preflight: pre.report,
    approvalId: APPROVAL_IDS.uninstall, consent, baseManifest: base
  });
  const auth = await h.engine.authorizeJob({
    jobId, manifest: uninstall, preflight: pre.report, approval: review.approvalRequest,
    consent, expected: h.expected(), baseManifest: base
  });
  const run = await h.engine.runJob({
    jobId, manifest: uninstall, preflight: pre.report, approval: review.approvalRequest,
    execution: auth.execution, expected: h.expected(),
    baseManifest: base, baseApproval: baseRun.approval
  });
  // The removal of pages_project landed and its response was lost: the
  // attempt is ambiguous, and its receipt already names the immutable
  // provider identity the validated application receipt recorded.
  assert.equal(run.blocked, 'uninstalling');
  assert.deepEqual(run.dispatched, ['analytics_site', 'pages_project']);
  const ambiguous = h.store.receiptsForApproval(review.approvalRequest.approvalDigest)
    .find(receipt => receipt.resourceKey === 'pages_project');
  assert.equal(ambiguous.outcome, 'unknown');
  assert.equal(ambiguous.provider.resourceName, 'esp-willow-studio-site');
  assert.equal(ambiguous.provider.provider, 'cloudflare');

  const reconciled = await h.engine.reconcileJob({
    jobId, manifest: uninstall, preflight: pre.report, approval: review.approvalRequest,
    baseManifest: base, baseApproval: baseRun.approval
  });
  assert.deepEqual(reconciled.resolved, ['pages_project']);
  const resolved = h.store.receiptsForApproval(review.approvalRequest.approvalDigest)
    .find(receipt => receipt.resourceKey === 'pages_project');
  assert.equal(resolved.outcome, 'deleted');
  assert.equal(resolved.provider.resourceId, ambiguous.provider.resourceId);
  // The deletion was claimed once; the resume has nothing left to remove.
  const resumed = await h.engine.resumeJob({
    jobId, manifest: uninstall, preflight: pre.report, approval: review.approvalRequest,
    execution: auth.execution, expected: h.expected(),
    baseManifest: base, baseApproval: baseRun.approval
  });
  assert.equal(resumed.checkpoint.phase, 'uninstalled');
  assert.deepEqual(resumed.dispatched, []);
  assert.equal(h.cloudflare.calls.filter(call => call.method === 'remove').length, 2);
});

test('an update changes only the reviewed files and verifies the new deployment', async () => {
  const h = createEngineHarness({});
  const current = makeManifest('zip_launch');
  const baseRun = await completed(h, {
    jobId: 'ws4-test-update-base', manifest: current, approvalId: APPROVAL_IDS.zip
  });
  await h.engine.verifyJob({
    jobId: 'ws4-test-update-base', manifest: current,
    preflight: baseRun.preflight, approval: baseRun.approval
  });

  const next = makeManifest('zip_launch', {
    kind: 'update',
    base: {
      manifestDigest: manifestDigest(current),
      artifactDigest: ARTIFACT.digest,
      approvalDigest: baseRun.approval.approvalDigest,
      revision: 'rev-1'
    },
    artifact: { ...ARTIFACT, digest: 'b'.repeat(64) },
    resources: {
      ...RESOURCE_PARAMS.zip_launch,
      files: commit('Update Willow Studio', [file('public/index.html', '9')])
    }
  });
  const jobId = 'ws4-test-update';
  const pre = await h.engine.preflightJob({ jobId, manifest: next, snapshot: makeSnapshot() });
  assert.equal(pre.checkpoint.phase, 'live');
  assert.equal(pre.checkpoint.decision, 'update');
  const consent = h.consentFor(next);
  const review = await h.engine.reviewJob({
    jobId, manifest: next, preflight: pre.report, approvalId: APPROVAL_IDS.alt,
    consent, baseManifest: current, currentManifest: current
  });
  assert.deepEqual(review.plan.steps.map(step => step.resourceKey), ['files']);

  const auth = await h.engine.authorizeJob({
    jobId, manifest: next, preflight: pre.report, approval: review.approvalRequest,
    consent, expected: h.expected(), baseManifest: current, currentManifest: current
  });
  assert.equal(auth.checkpoint.phase, 'updating');
  const run = await h.engine.runJob({
    jobId, manifest: next, preflight: pre.report, approval: review.approvalRequest,
    execution: auth.execution, expected: h.expected(),
    baseManifest: current, baseApproval: baseRun.approval, currentManifest: current
  });
  assert.equal(run.checkpoint.phase, 'pending_deployment');
  assert.deepEqual(run.dispatched, ['files']);
  const receipts = h.store.receiptsForApproval(review.approvalRequest.approvalDigest);
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].outcome, 'applied');
  const original = h.store.receiptsForApproval(baseRun.approval.approvalDigest)
    .find(receipt => receipt.resourceKey === 'files');
  assert.equal(receipts[0].provider.resourceId, original.provider.resourceId);
  assert.notEqual(receipts[0].output.revision, original.output.revision);

  const verified = await h.engine.verifyJob({
    jobId, manifest: next, preflight: pre.report, approval: review.approvalRequest,
    baseManifest: current, baseApproval: baseRun.approval, currentManifest: current
  });
  assert.equal(verified.verified, true);
  assert.equal(verified.checkpoint.phase, 'live');
});

test('an update that builds on an update validates the full contiguous history', async () => {
  const h = createEngineHarness({});
  const zip = makeManifest('zip_launch');
  const provision = await completed(h, {
    jobId: 'ws4-test-history-provision', manifest: zip, approvalId: APPROVAL_IDS.zip
  });
  await h.engine.verifyJob({
    jobId: 'ws4-test-history-provision', manifest: zip,
    preflight: provision.preflight, approval: provision.approval
  });

  const update1 = makeManifest('zip_launch', {
    kind: 'update',
    base: {
      manifestDigest: manifestDigest(zip),
      artifactDigest: ARTIFACT.digest,
      approvalDigest: provision.approval.approvalDigest,
      revision: 'rev-1'
    },
    artifact: { ...ARTIFACT, digest: 'b'.repeat(64) },
    resources: {
      ...RESOURCE_PARAMS.zip_launch,
      files: commit('Update Willow Studio', [file('public/index.html', '9')])
    }
  });
  const pre1 = await h.engine.preflightJob({
    jobId: 'ws4-test-history-update1', manifest: update1, snapshot: makeSnapshot()
  });
  const consent1 = h.consentFor(update1);
  const review1 = await h.engine.reviewJob({
    jobId: 'ws4-test-history-update1', manifest: update1, preflight: pre1.report,
    approvalId: APPROVAL_IDS.forms, consent: consent1,
    baseManifest: zip, currentManifest: zip
  });
  const auth1 = await h.engine.authorizeJob({
    jobId: 'ws4-test-history-update1', manifest: update1, preflight: pre1.report,
    approval: review1.approvalRequest, consent: consent1, expected: h.expected(),
    baseManifest: zip, currentManifest: zip
  });
  const run1 = await h.engine.runJob({
    jobId: 'ws4-test-history-update1', manifest: update1, preflight: pre1.report,
    approval: review1.approvalRequest, execution: auth1.execution, expected: h.expected(),
    baseManifest: zip, baseApproval: provision.approval, currentManifest: zip
  });
  assert.equal(run1.checkpoint.phase, 'pending_deployment');
  await h.engine.verifyJob({
    jobId: 'ws4-test-history-update1', manifest: update1, preflight: pre1.report,
    approval: review1.approvalRequest,
    baseManifest: zip, baseApproval: provision.approval, currentManifest: zip
  });

  // The second update builds on the first: its chain spans three approvals,
  // and the engine passes the whole contiguous history to the WS2 verifier.
  const update2 = makeManifest('zip_launch', {
    kind: 'update',
    base: {
      manifestDigest: manifestDigest(update1),
      artifactDigest: 'b'.repeat(64),
      approvalDigest: review1.approvalRequest.approvalDigest,
      revision: 'rev-2'
    },
    artifact: { ...ARTIFACT, digest: 'c'.repeat(64) },
    resources: {
      ...RESOURCE_PARAMS.zip_launch,
      files: commit('Update Willow Studio again', [file('public/index.html', '10')])
    }
  });
  const jobId = 'ws4-test-history-update2';
  const pre2 = await h.engine.preflightJob({ jobId, manifest: update2, snapshot: makeSnapshot() });
  const consent2 = h.consentFor(update2);
  const review2 = await h.engine.reviewJob({
    jobId, manifest: update2, preflight: pre2.report, approvalId: APPROVAL_IDS.uninstall,
    consent: consent2, baseManifest: update1, currentManifest: update1
  });
  const auth2 = await h.engine.authorizeJob({
    jobId, manifest: update2, preflight: pre2.report, approval: review2.approvalRequest,
    consent: consent2, expected: h.expected(), baseManifest: update1, currentManifest: update1
  });
  const history = [
    { manifest: zip, approval: provision.approval },
    { manifest: update1, approval: review1.approvalRequest }
  ];
  // A history with a gap is refused while the job is still runnable: update2
  // builds on update1, and a chain that skips the approval it builds on was
  // never approved on top of that state. The base envelopes stay consistent
  // so it is the WS2 history validation that refuses the gap.
  await rejectsCode(h.engine.runJob({
    jobId, manifest: update2, preflight: pre2.report, approval: review2.approvalRequest,
    execution: auth2.execution, expected: h.expected(),
    baseManifest: update1, baseApproval: review1.approvalRequest,
    currentManifest: update1, history: [{ manifest: zip, approval: provision.approval }]
  }), 'base_changed');

  const run2 = await h.engine.runJob({
    jobId, manifest: update2, preflight: pre2.report, approval: review2.approvalRequest,
    execution: auth2.execution, expected: h.expected(),
    baseManifest: update1, baseApproval: review1.approvalRequest,
    currentManifest: update1, history
  });
  assert.equal(run2.checkpoint.phase, 'pending_deployment');
  assert.deepEqual(run2.dispatched, ['files']);
  assert.ok(run2.chain.receiptCount >= 3, 'the chain saw receipts from every phase');

  const verified = await h.engine.verifyJob({
    jobId, manifest: update2, preflight: pre2.report, approval: review2.approvalRequest,
    baseManifest: update1, baseApproval: review1.approvalRequest,
    currentManifest: update1, history
  });
  assert.equal(verified.verified, true);
  assert.equal(verified.checkpoint.phase, 'live');
});

test('one approval envelope starts at most one execution, on any job', async () => {
  const h = createEngineHarness({});
  const manifest = makeManifest('zip_launch');
  const first = await authorized(h, {
    jobId: 'ws4-test-replay-a', manifest, approvalId: APPROVAL_IDS.zip
  });
  // The replay: a second job reviews the same decision and presents the
  // envelope the first job's review built.
  const secondJob = 'ws4-test-replay-b';
  const pre = await h.engine.preflightJob({ jobId: secondJob, manifest, snapshot: makeSnapshot() });
  const consent = h.consentFor(manifest);
  await h.engine.reviewJob({
    jobId: secondJob, manifest, preflight: pre.report, approvalId: APPROVAL_IDS.zip, consent
  });
  await rejectsCode(h.engine.authorizeJob({
    jobId: secondJob, manifest, preflight: pre.report, approval: first.approval,
    consent, expected: h.expected()
  }), 'review_binding_mismatch');
  const stored = h.store.readJob(secondJob);
  assert.equal(stored.phase, 'awaiting_approval');
  assert.equal(stored.lastCode, 'review_binding_mismatch');
  assert.equal(stored.nextAction, 'owner_decision');
  // The first job still runs to completion under its own execution.
  const run = await h.engine.runJob({
    jobId: 'ws4-test-replay-a', manifest, preflight: first.preflight,
    approval: first.approval, execution: first.execution, expected: h.expected()
  });
  assert.equal(run.checkpoint.phase, 'pending_deployment');
});

test('tampered envelopes are refused against the persisted digests', async () => {
  const h = createEngineHarness({});
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-test-tamper';
  const { preflight, approval, execution } = await authorized(h, {
    jobId, manifest, approvalId: APPROVAL_IDS.zip
  });

  // A different manifest than the one this job reviewed.
  const otherManifest = makeManifest('zip_launch', {
    resources: {
      ...RESOURCE_PARAMS.zip_launch,
      files: commit('Tampered', [file('public/index.html', '7')])
    }
  });
  await rejectsCode(h.engine.runJob({
    jobId, manifest: otherManifest, preflight, approval, execution, expected: h.expected()
  }), 'checkpoint_binding_mismatch');
  // A preflight report from another snapshot.
  const otherPreflight = buildPreflightReport({
    manifest, capabilitySnapshot: makeSnapshot({ observedAt: NOW + 30 }), now: NOW + 31
  });
  await rejectsCode(h.engine.runJob({
    jobId, manifest, preflight: otherPreflight, approval, execution, expected: h.expected()
  }), 'checkpoint_binding_mismatch');
  // An approval the job never recorded.
  const otherApproval = buildApprovalRequest({
    manifest, preflight, approvalId: APPROVAL_IDS.alt,
    issuedAt: NOW + 40, expiresAt: NOW + 600
  });
  await rejectsCode(h.engine.runJob({
    jobId, manifest, preflight, approval: otherApproval, execution, expected: h.expected()
  }), 'checkpoint_binding_mismatch');
  // An execution the job never started.
  await rejectsCode(h.engine.runJob({
    jobId, manifest, preflight, approval,
    execution: { ...execution, executionId: 'f'.repeat(32) }, expected: h.expected()
  }), 'checkpoint_binding_mismatch');
  // A session other than the approving one.
  await rejectsCode(h.engine.runJob({
    jobId, manifest, preflight, approval, execution,
    expected: { authorizationEpoch: 7, sessionHash: 'c'.repeat(64) }
  }), 'authorization_binding_mismatch');
  // Every refusal is recorded on the checkpoint without moving the phase.
  const stored = h.store.readJob(jobId);
  assert.equal(stored.phase, 'queued');
  assert.equal(stored.lastCode, 'authorization_binding_mismatch');
  assert.equal(stored.nextAction, 'owner_decision');

  // The untampered envelopes still run.
  const run = await h.engine.runJob({
    jobId, manifest, preflight, approval, execution, expected: h.expected()
  });
  assert.equal(run.checkpoint.phase, 'pending_deployment');
});

test('an update refuses a current manifest that drifted from the approved base', async () => {
  const h = createEngineHarness({});
  const current = makeManifest('zip_launch');
  const baseRun = await completed(h, {
    jobId: 'ws4-test-plan-tamper-base', manifest: current, approvalId: APPROVAL_IDS.zip
  });
  await h.engine.verifyJob({
    jobId: 'ws4-test-plan-tamper-base', manifest: current,
    preflight: baseRun.preflight, approval: baseRun.approval
  });
  const next = makeManifest('zip_launch', {
    kind: 'update',
    base: {
      manifestDigest: manifestDigest(current),
      artifactDigest: ARTIFACT.digest,
      approvalDigest: baseRun.approval.approvalDigest,
      revision: 'rev-1'
    },
    artifact: { ...ARTIFACT, digest: 'b'.repeat(64) },
    resources: {
      ...RESOURCE_PARAMS.zip_launch,
      files: commit('Update Willow Studio', [file('public/index.html', '9')])
    }
  });
  const jobId = 'ws4-test-plan-tamper';
  const pre = await h.engine.preflightJob({ jobId, manifest: next, snapshot: makeSnapshot() });
  const consent = h.consentFor(next);
  const review = await h.engine.reviewJob({
    jobId, manifest: next, preflight: pre.report, approvalId: APPROVAL_IDS.alt,
    consent, baseManifest: current, currentManifest: current
  });
  const auth = await h.engine.authorizeJob({
    jobId, manifest: next, preflight: pre.report, approval: review.approvalRequest,
    consent, expected: h.expected(), baseManifest: current, currentManifest: current
  });
  // The current manifest drifted from the base the update was approved
  // against. The WS2 update contract refuses the drift itself (`stale_base`)
  // before any write is considered, and the refusal is recorded for the owner.
  const driftedCurrent = makeManifest('zip_launch', {
    resources: {
      ...RESOURCE_PARAMS.zip_launch,
      files: commit('Drifted elsewhere', [file('public/index.html', '5')])
    }
  });
  await rejectsCode(h.engine.runJob({
    jobId, manifest: next, preflight: pre.report, approval: review.approvalRequest,
    execution: auth.execution, expected: h.expected(),
    baseManifest: current, baseApproval: baseRun.approval, currentManifest: driftedCurrent
  }), 'stale_base');
  const stored = h.store.readJob(jobId);
  assert.equal(stored.phase, 'updating');
  assert.equal(stored.lastCode, 'stale_base');
  assert.equal(stored.nextAction, 'owner_decision');
  // The honest update against the true current manifest still runs.
  const honest = await h.engine.runJob({
    jobId, manifest: next, preflight: pre.report, approval: review.approvalRequest,
    execution: auth.execution, expected: h.expected(),
    baseManifest: current, baseApproval: baseRun.approval, currentManifest: current
  });
  assert.equal(honest.checkpoint.phase, 'pending_deployment');
});

test('jobs refuse wrong phases and unknown jobs honestly', async () => {
  const h = createEngineHarness({});
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-test-phase-guards';

  // Nothing to run before authorization.
  const pre = await h.engine.preflightJob({ jobId, manifest, snapshot: makeSnapshot() });
  const consent = h.consentFor(manifest);
  const review = await h.engine.reviewJob({
    jobId, manifest, preflight: pre.report, approvalId: APPROVAL_IDS.zip, consent
  });
  await rejectsCode(h.engine.runJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest, expected: h.expected()
  }), 'job_not_authorized');
  // Reconciliation is only owed when an outcome is ambiguous.
  await rejectsCode(h.engine.reconcileJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest
  }), 'reconcile_not_needed');
  // Verification only runs on a job whose every write is applied.
  await rejectsCode(h.engine.verifyJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest
  }), 'phase_mismatch');
  // A job that was never created is unknown, never fabricated.
  await rejectsCode(h.engine.reviewJob({
    jobId: 'ws4-never-created', manifest, preflight: pre.report,
    approvalId: APPROVAL_IDS.zip, consent
  }), 'job_unknown');
  // A re-review may replace the binding, but the stale envelope it replaced
  // can no longer authorize anything.
  const reReview = await h.engine.reviewJob({
    jobId, manifest, preflight: pre.report, approvalId: APPROVAL_IDS.zip, consent
  });
  await rejectsCode(h.engine.authorizeJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest,
    consent, expected: h.expected()
  }), 'review_binding_mismatch');
  assert.equal(reReview.checkpoint.reviewApprovalDigest, reReview.approvalRequest.approvalDigest);
});

test('verification tells the truth when the provider does not hold the resource', async () => {
  const h = createEngineHarness({
    cloudflare: createMockAdapter('cloudflare', {
      outcomes: { 'cloudflare.pages.project.create': ['applied', 'absent'] }
    })
  });
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-test-verify-not-observed';
  const { preflight, approval, execution } = await completed(h, {
    jobId, manifest, approvalId: APPROVAL_IDS.zip
  });
  assert.equal(h.store.readJob(jobId).phase, 'pending_deployment');
  void execution;
  // The run completed, but the read-back of the pages project reports the
  // provider does not hold it: the job fails instead of claiming live.
  await rejectsCode(h.engine.verifyJob({ jobId, manifest, preflight, approval }),
    'verification_not_observed');
  const stored = h.store.readJob(jobId);
  assert.equal(stored.phase, 'failed');
  assert.equal(stored.lastCode, 'verification_not_observed');
  assert.equal(stored.nextAction, 'owner_decision');
});

test('verification refuses a read-back that does not match the approved run', async () => {
  const h = createEngineHarness({});
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-test-verify-mismatch';
  const { preflight, approval, execution } = await completed(h, {
    jobId, manifest, approvalId: APPROVAL_IDS.zip
  });
  void execution;
  const applied = h.store.receiptsForApproval(approval.approvalDigest)
    .find(receipt => receipt.resourceKey === 'pages_project');
  const identityName = applied.provider.resourceName;

  // Another immutable provider id under the same name: not the resource this
  // run created, and verification must refuse to call it live.
  const imposter = tamperObserve(h.cloudflare, 'cloudflare.pages.project.create', {
    found: true,
    provider: { provider: 'cloudflare', resourceId: 'res-imposter', resourceName: identityName },
    output: applied.output, error: null
  });
  const engineWithImposter = createProvisioningEngine({
    registry: createProviderRegistry({
      adapters: { github: h.github.adapter, cloudflare: imposter }
    }),
    store: h.store,
    now: h.now,
    collectEvidence: createMockEvidenceCollector({ github: h.github, cloudflare: h.cloudflare })
  });
  await rejectsCode(engineWithImposter.verifyJob({
    jobId, manifest, preflight, approval
  }), 'verification_mismatch');
  assert.equal(h.store.readJob(jobId).phase, 'failed');
  assert.equal(h.store.readJob(jobId).lastCode, 'verification_mismatch');

  // A moved revision is refused the same way: the pinned deployment revision
  // of the approved run is part of the truth verification checks.
  const driftJob = 'ws4-test-verify-drift';
  const driftRun = await completed(h, {
    jobId: driftJob, manifest, approvalId: APPROVAL_IDS.alt
  });
  const driftApplied = h.store.receiptsForApproval(driftRun.approval.approvalDigest)
    .find(receipt => receipt.resourceKey === 'pages_project');
  const moved = tamperObserve(h.cloudflare, 'cloudflare.pages.project.create', {
    found: true,
    provider: {
      provider: 'cloudflare',
      resourceId: driftApplied.provider.resourceId,
      resourceName: driftApplied.provider.resourceName
    },
    output: { digest: driftApplied.output.digest, revision: 'rev-someone-else' }, error: null
  });
  const engineWithDrift = createProvisioningEngine({
    registry: createProviderRegistry({
      adapters: { github: h.github.adapter, cloudflare: moved }
    }),
    store: h.store,
    now: h.now,
    collectEvidence: createMockEvidenceCollector({ github: h.github, cloudflare: h.cloudflare })
  });
  await rejectsCode(engineWithDrift.verifyJob({
    jobId: driftJob, manifest,
    preflight: driftRun.preflight, approval: driftRun.approval
  }), 'verification_mismatch');
  assert.equal(h.store.readJob(driftJob).lastCode, 'verification_mismatch');
});

test('an interrupted write survives SQLite reopen and is recovered by observation', async t => {
  const harness = createEngineHarness({
    cloudflare: createMockAdapter('cloudflare', {
      outcomes: { 'cloudflare.pages.project.create': ['unknown_applied'] }
    })
  });
  const directory = mkdtempSync(join(tmpdir(), 'ws4-store-'));
  const path = join(directory, 'jobs.db');
  const baseStore = openSqliteJobStore(path);
  let restarted;
  t.after(() => {
    restarted?.close();
    baseStore.close();
    rmSync(directory, { recursive: true, force: true });
  });
  assert.throws(() => openSqliteJobStore(path), /locked/);
  const store = interruptingStore(baseStore, {
    method: 'resolveReceipt',
    when: receipt => receipt.resourceKey === 'pages_project'
  });
  const makeEngine = store => createProvisioningEngine({
    registry: mockRegistry({ github: harness.github, cloudflare: harness.cloudflare }),
    store,
    now: harness.now,
    readAttemptEvidence: mockAttemptEvidence(harness),
    collectEvidence: createMockEvidenceCollector({
      github: harness.github, cloudflare: harness.cloudflare,
      overrides: { authorizationEpoch: 1, sessionHash: 'e'.repeat(64) }
    })
  });
  const engine = makeEngine(store);
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-test-interrupted-write';
  const pre = await engine.preflightJob({ jobId, manifest, snapshot: makeSnapshot() });
  const consent = buildConsentRecords({ manifest, now: harness.now() });
  const review = await engine.reviewJob({
    jobId, manifest, preflight: pre.report, approvalId: APPROVAL_IDS.zip, consent
  });
  const auth = await engine.authorizeJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest,
    consent, expected: { authorizationEpoch: 1, sessionHash: 'e'.repeat(64) }
  });

  // The provider committed the pages project and then the receipt write was
  // interrupted: the run refuses, and the persisted state is an in-flight
  // attempt with its permit closed — not an open permit pretending nothing
  // happened.
  await assert.rejects(engine.runJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest,
    execution: auth.execution, expected: { authorizationEpoch: 1, sessionHash: 'e'.repeat(64) }
  }), error => /storage interruption/.test(error.message));
  const ambiguous = baseStore.receiptsForApproval(review.approvalRequest.approvalDigest)
    .find(receipt => receipt.resourceKey === 'pages_project');
  assert.equal(ambiguous.outcome, 'unknown');
  assert.equal(ambiguous.reconcile.required, true);
  const openKeys = baseStore.openPermitKeys()
    .filter(key => key.startsWith(auth.execution.executionId));
  assert.deepEqual(openKeys, []);

  // Recovery is by observation: the read-back proves the write landed, the
  // resume never re-dispatches it, and the job finishes honestly.
  baseStore.close();
  restarted = openSqliteJobStore(path);
  assert.equal(restarted.findExecution(auth.execution.executionId).executionDigest, auth.execution.executionDigest);
  assert.deepEqual(restarted.consumedApprovals(), [review.approvalRequest.approvalId]);
  const recoveredEngine = makeEngine(restarted);
  const reconciled = await recoveredEngine.reconcileJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest
  });
  assert.deepEqual(reconciled.resolved, ['pages_project']);
  const resumed = await recoveredEngine.resumeJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest,
    execution: auth.execution, expected: { authorizationEpoch: 1, sessionHash: 'e'.repeat(64) }
  });
  assert.equal(resumed.checkpoint.phase, 'pending_deployment');
  assert.deepEqual(resumed.dispatched, ['analytics_site']);
  assert.equal(harness.cloudflare.calls.filter(call =>
    call.method === 'apply' && call.operationId === 'cloudflare.pages.project.create').length, 1);
  const verified = await recoveredEngine.verifyJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest
  });
  assert.equal(verified.verified, true);
});

test('the engine awaits an asynchronous durable store end to end', async () => {
  const harness = createEngineHarness({});
  const store = asyncStore(createMemoryJobStore());
  const engine = createProvisioningEngine({
    registry: mockRegistry({ github: harness.github, cloudflare: harness.cloudflare }),
    store,
    now: harness.now,
    readAttemptEvidence: mockAttemptEvidence(harness),
    collectEvidence: createMockEvidenceCollector({
      github: harness.github, cloudflare: harness.cloudflare,
      overrides: { authorizationEpoch: 1, sessionHash: 'f'.repeat(64) }
    })
  });
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-test-async-store';
  const pre = await engine.preflightJob({ jobId, manifest, snapshot: makeSnapshot() });
  const consent = buildConsentRecords({ manifest, now: harness.now() });
  const review = await engine.reviewJob({
    jobId, manifest, preflight: pre.report, approvalId: APPROVAL_IDS.zip, consent
  });
  const auth = await engine.authorizeJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest,
    consent, expected: { authorizationEpoch: 1, sessionHash: 'f'.repeat(64) }
  });
  const run = await engine.runJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest,
    execution: auth.execution, expected: { authorizationEpoch: 1, sessionHash: 'f'.repeat(64) }
  });
  assert.equal(run.checkpoint.phase, 'pending_deployment');
  const verified = await engine.verifyJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest
  });
  assert.equal(verified.verified, true);
  assert.equal(verified.checkpoint.phase, 'live');
});

test('an expired checkpoint refuses to move and needs a fresh review', async () => {
  const github = createMockAdapter('github');
  const cloudflare = createMockAdapter('cloudflare');
  let current = NOW;
  let step = 1;
  const now = () => (current += step);
  const store = createMemoryJobStore();
  const engine = createProvisioningEngine({
    registry: mockRegistry({ github, cloudflare }),
    store,
    now,
    collectEvidence: createMockEvidenceCollector({ github, cloudflare })
  });
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-test-expiry';
  const pre = await engine.preflightJob({ jobId, manifest, snapshot: makeSnapshot() });
  const consent = buildConsentRecords({ manifest, now: now() });
  const review = await engine.reviewJob({
    jobId, manifest, preflight: pre.report, approvalId: APPROVAL_IDS.zip, consent
  });
  // The clock jumps past the checkpoint's TTL.
  step = 5000;
  now();
  await rejectsCode(engine.authorizeJob({
    jobId, manifest, preflight: pre.report, approval: review.approvalRequest,
    consent, expected: SESSION
  }), 'checkpoint_expired');
  const stored = store.readJob(jobId);
  assert.equal(stored.phase, 'awaiting_approval');
  // The expired checkpoint is still redacted, honest state.
  assert.equal(assertCheckpointRedacted(stored), true);
});

test('the engine assembly refuses missing injections', async () => {
  const github = createMockAdapter('github');
  const cloudflare = createMockAdapter('cloudflare');
  throwsCode(() => createProvisioningEngine({}), 'invalid_engine');
  throwsCode(() => createProvisioningEngine({
    registry: mockRegistry({ github, cloudflare })
  }), 'invalid_engine');
  throwsCode(() => createProvisioningEngine({
    registry: mockRegistry({ github, cloudflare }),
    store: createMemoryJobStore()
  }), 'invalid_engine');
  throwsCode(() => createProvisioningEngine({
    registry: mockRegistry({ github, cloudflare }),
    store: createMemoryJobStore(),
    collectEvidence: () => {}
  }), 'invalid_engine');
  // A clock that does not return epoch seconds is refused at call time.
  const engine = createProvisioningEngine({
    registry: mockRegistry({ github, cloudflare }),
    store: createMemoryJobStore(),
    collectEvidence: () => {},
    now: () => 'not-a-time'
  });
  await rejectsCode(engine.preflightJob({
    jobId: 'ws4-test-bad-clock', manifest: makeManifest('zip_launch'), snapshot: makeSnapshot()
  }), 'invalid_engine_time');
});


test('reconciliation leaves a concurrent provider call active', async () => {
  const h = createEngineHarness({});
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const original = h.github.adapter.implementations['github.repository.create'];
  const github = {
    ...h.github,
    adapter: {
      ...h.github.adapter,
      implementations: {
        ...h.github.adapter.implementations,
        'github.repository.create': {
          ...original,
          async apply(context) {
            started.resolve();
            await finish.promise;
            return original.apply(context);
          }
        }
      }
    }
  };
  const engine = createProvisioningEngine({
    store: h.store, now: h.now,
    registry: mockRegistry({ github, cloudflare: h.cloudflare }),
    collectEvidence: createMockEvidenceCollector({ github, cloudflare: h.cloudflare, overrides: h.session })
  });
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-active-provider';
  const { preflight, approval, execution } = await authorized({ ...h, engine }, {
    jobId, manifest, approvalId: APPROVAL_IDS.zip
  });
  const input = { jobId, manifest, preflight, approval, execution, expected: h.expected() };
  const pending = engine.runJob(input);
  try {
    await Promise.race([started.promise, pending]);
    const concurrent = await engine.reconcileJob(input);
    assert.deepEqual(concurrent.inconclusive, ['repository']);
    assert.equal(h.github.calls.some(call => call.method === 'observe'), false);
    assert.equal(h.store.receiptsForApproval(approval.approvalDigest)[0].outcome, 'unknown');
  } finally {
    finish.resolve();
    await pending;
  }
  assert.equal(h.store.readJob(jobId).phase, 'pending_deployment');
});

test('an expiry during attempt persistence records a refusal without dispatching', async () => {
  const h = createEngineHarness({});
  let current = NOW + 5;
  let expiresAt;
  const engine = createProvisioningEngine({
    store: { ...h.store, async beginPermitAttempt(input) {
      const result = h.store.beginPermitAttempt(input);
      current = expiresAt;
      return result;
    } },
    now: () => current,
    registry: mockRegistry(h),
    collectEvidence: createMockEvidenceCollector({ ...h, overrides: h.session })
  });
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-expire-during-attempt';
  const { preflight, approval, execution } = await authorized({ ...h, engine }, {
    jobId, manifest, approvalId: APPROVAL_IDS.zip
  });
  expiresAt = approval.expiresAt;
  await rejectsCode(engine.runJob({ jobId, manifest, preflight, approval, execution,
    expected: h.expected() }), 'write_permit_refused');
  assert.equal(h.github.calls.length, 0);
  const checkpoint = h.store.readJob(jobId);
  assert.equal(checkpoint.nextAction, 'reauthorize');
  const [receipt] = h.store.receiptsForApproval(approval.approvalDigest);
  assert.deepEqual(receipt.error, { code: 'dispatch_refused', retryable: true });
  assert.equal(checkpoint.steps[0].receiptId, receipt.receiptId);
});

test('a concurrent re-review wins over authorization of the previous envelope', async () => {
  const h = createEngineHarness({});
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-rereview-race';
  const { report: preflight } = await h.engine.preflightJob({ jobId, manifest, snapshot: makeSnapshot() });
  const consent = h.consentFor(manifest);
  const old = await h.engine.reviewJob({ jobId, manifest, preflight, consent, approvalId: APPROVAL_IDS.zip });
  let latest;
  const engine = createProvisioningEngine({
    store: { ...h.store, async startExecution(input) {
      latest = await h.engine.reviewJob({ jobId, manifest, preflight, consent, approvalId: APPROVAL_IDS.alt });
      return h.store.startExecution(input);
    } },
    now: h.now, registry: mockRegistry(h),
    collectEvidence: createMockEvidenceCollector({ ...h, overrides: h.session })
  });
  await rejectsCode(engine.authorizeJob({
    jobId, manifest, preflight, consent, approval: old.approvalRequest, expected: h.expected()
  }), 'checkpoint_changed');
  assert.deepEqual(h.store.consumedApprovals(), []);
  assert.equal(h.store.readJob(jobId).reviewApprovalDigest, latest.approvalRequest.approvalDigest);
});

test('caller-supplied readiness cannot replace owner acknowledgements', async () => {
  const h = createEngineHarness({});
  const manifest = makeManifest('forms');
  const jobId = 'ws4-forged-consent';
  const { report: preflight } = await h.engine.preflightJob({ jobId, manifest, snapshot: makeSnapshot() });
  const consent = h.consentFor(manifest, formsConsentInputs());
  const forged = structuredClone(consent);
  for (const key of ['cost', 'privacy']) {
    const { digest, ...review } = forged.reviews[key];
    const payload = { ...review, status: 'ready', canProvision: true };
    forged.reviews[key] = { ...payload, digest: digestOf(payload) };
  }
  const { approvalRequest: approval } = await h.engine.reviewJob({
    jobId, manifest, preflight, consent: forged, approvalId: APPROVAL_IDS.forms
  });
  await rejectsCode(h.engine.authorizeJob({
    jobId, manifest, preflight, consent: forged, approval, expected: h.expected()
  }), 'cost_review_not_ready');
  assert.deepEqual(h.store.consumedApprovals(), []);
});
