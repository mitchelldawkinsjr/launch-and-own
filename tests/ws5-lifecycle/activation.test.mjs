// WS5 activation idempotency.
//
// Repeated and concurrent clicks are the normal case for a browser UI, not
// an attack: double-submits, two tabs, an impatient owner. These tests
// drive the lifecycle manager exactly as the browser shell will and prove
// one honest outcome per situation — one job per Add, one execution per
// approval, a serialized run per job, duplicates answered from the
// checkpoint without an engine call — plus the adversarial shapes: a
// replayed key naming a different intent, a cross-target key, a failed run
// blocking a second Add until the owner resolves it, and an expired
// checkpoint handing control back.
//
// No network, no credential, no secret material.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  APPROVAL_IDS,
  createLifecycleHarness,
  createMockAdapter,
  makeManifest,
  makeSnapshot
} from './scenario.mjs';
import { isOrchestrationError } from '../../onboarding/ws4-orchestration/errors.mjs';

function throwsCode(promise, code) {
  return assert.rejects(promise, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

const CLICK = 'click-0001';
const CLICK2 = 'click-0002';

// Drive a provision from one Add click to a completed, verified service.
async function provisioned(h, { jobId, clickKey, approvalId }) {
  const manifest = makeManifest('zip_launch');
  const begin = await h.manager.beginActivation({
    jobId, manifest, snapshot: makeSnapshot(), clickKey
  });
  const consent = await h.consentFor(manifest);
  const review = await h.manager.reviewJob({
    jobId, manifest, preflight: begin.report, approvalId, consent
  });
  const authorize = await h.manager.authorizeJob({
    jobId, manifest, preflight: begin.report,
    approval: review.result.approvalRequest, consent, expected: h.expected()
  });
  const run = await h.manager.runJob({
    jobId, manifest, preflight: begin.report,
    approval: review.result.approvalRequest,
    execution: authorize.result.execution, expected: h.expected()
  });
  const verify = await h.manager.verifyJob({
    jobId, manifest, preflight: begin.report, approval: review.result.approvalRequest
  });
  return { begin, review, authorize, run, verify, manifest, consent };
}

// Drive a provision that fails on the last (optional) resource after the
// earlier writes applied: the honest shape a rollback exists for.
async function failedRun(h, { jobId, clickKey, approvalId }) {
  const manifest = makeManifest('zip_launch');
  const begin = await h.manager.beginActivation({
    jobId, manifest, snapshot: makeSnapshot(), clickKey
  });
  const consent = await h.consentFor(manifest);
  const review = await h.manager.reviewJob({
    jobId, manifest, preflight: begin.report, approvalId, consent
  });
  const authorize = await h.manager.authorizeJob({
    jobId, manifest, preflight: begin.report,
    approval: review.result.approvalRequest, consent, expected: h.expected()
  });
  const run = await h.manager.runJob({
    jobId, manifest, preflight: begin.report,
    approval: review.result.approvalRequest,
    execution: authorize.result.execution, expected: h.expected()
  });
  return { begin, review, authorize, run, manifest, consent };
}

function failingCloudflare() {
  return createMockAdapter('cloudflare', {
    outcomes: { 'cloudflare.analytics.site.register': [{ code: 'quota_exhausted', retryable: false }] }
  });
}

test('a repeated Add click with the same key returns the same job', async () => {
  const h = createLifecycleHarness({});
  const manifest = makeManifest('zip_launch');
  const first = await h.manager.beginActivation({
    jobId: 'ws5-activation-replay', manifest, snapshot: makeSnapshot(), clickKey: CLICK
  });
  assert.equal(first.status, 'created');
  const second = await h.manager.beginActivation({
    jobId: 'ws5-activation-replay-b', manifest, snapshot: makeSnapshot(), clickKey: CLICK
  });
  assert.equal(second.status, 'existing');
  assert.equal(second.checkpoint.jobId, first.checkpoint.jobId);
  assert.ok(second.report, 'a replay inside the capability window returns the preflight report');
  assert.equal(h.store.snapshot().jobs.length, 1);
});

test('concurrent Add clicks with different keys create one job and refuse the loser honestly', async () => {
  const h = createLifecycleHarness({});
  const manifest = makeManifest('zip_launch');
  const outcomes = await Promise.allSettled([
    h.manager.beginActivation({ jobId: 'ws5-activation-race-a', manifest, snapshot: makeSnapshot(), clickKey: CLICK }),
    h.manager.beginActivation({ jobId: 'ws5-activation-race-b', manifest, snapshot: makeSnapshot(), clickKey: CLICK2 })
  ]);
  const created = outcomes.filter(entry => entry.status === 'fulfilled');
  const refused = outcomes.filter(entry => entry.status === 'rejected');
  assert.equal(created.length, 1);
  assert.equal(refused.length, 1);
  const error = refused[0].reason;
  assert.ok(isOrchestrationError(error));
  assert.equal(error.code, 'activation_active');
  assert.equal(error.details.existingJobId, created[0].value.checkpoint.jobId);
  assert.equal(h.store.snapshot().jobs.length, 1);
});

test('a click key replayed against a different intent is refused', async () => {
  const h = createLifecycleHarness({});
  const zip = makeManifest('zip_launch');
  await h.manager.beginActivation({
    jobId: 'ws5-activation-intent', manifest: zip, snapshot: makeSnapshot(), clickKey: CLICK
  });
  const forms = makeManifest('forms');
  await throwsCode(h.manager.beginActivation({
    jobId: 'ws5-activation-intent-b', manifest: forms, snapshot: makeSnapshot(), clickKey: CLICK
  }), 'click_key_reused');
});

test('a failed run blocks a new Add click until the owner resolves it', async () => {
  const cloudflare = failingCloudflare();
  const h = createLifecycleHarness({ cloudflare });
  const failed = await failedRun(h, {
    jobId: 'ws5-activation-failed', clickKey: CLICK, approvalId: APPROVAL_IDS.zip
  });
  assert.equal(failed.run.result.checkpoint.phase, 'failed');
  assert.equal(failed.run.result.checkpoint.lastCode, 'quota_exhausted');

  const blocked = await assert.rejects(h.manager.beginActivation({
    jobId: 'ws5-activation-failed-b', manifest: makeManifest('zip_launch'),
    snapshot: makeSnapshot(), clickKey: CLICK2
  }), error => {
    assert.equal(error.code, 'activation_failed_pending');
    assert.equal(error.details.existingJobId, 'ws5-activation-failed');
    return true;
  });
  void blocked;

  // The owner resolves the failed run (a rollback in the rollback tests;
  // here the resolution record alone unblocks the next honest Add).
  await h.manager.recordRollbackResolution({ jobId: 'ws5-activation-failed', code: 'rolled_back' });
  const resolved = h.store.readJob('ws5-activation-failed');
  assert.equal(resolved.lastCode, 'rolled_back');
  assert.equal(resolved.nextAction, 'none');

  const fresh = await h.manager.beginActivation({
    jobId: 'ws5-activation-failed-c', manifest: makeManifest('zip_launch'),
    snapshot: makeSnapshot(), clickKey: 'click-0003'
  });
  assert.equal(fresh.status, 'created');
});

test('an expired failed checkpoint hands control back to a fresh Add', async () => {
  const cloudflare = failingCloudflare();
  const h = createLifecycleHarness({ cloudflare });
  const failed = await failedRun(h, {
    jobId: 'ws5-activation-expired', clickKey: CLICK, approvalId: APPROVAL_IDS.zip
  });
  assert.equal(failed.run.result.checkpoint.phase, 'failed');
  // Move the clock past the checkpoint's lifetime.
  for (let index = 0; index < 4000; index += 1) h.now();
  const fresh = await h.manager.beginActivation({
    jobId: 'ws5-activation-expired-b', manifest: makeManifest('zip_launch'),
    snapshot: makeSnapshot(), clickKey: CLICK2
  });
  assert.equal(fresh.status, 'created');
});

test('a live service points a second Add at the update path instead of a new run', async () => {
  const h = createLifecycleHarness({});
  await provisioned(h, { jobId: 'ws5-activation-live', clickKey: CLICK, approvalId: APPROVAL_IDS.zip });
  await assert.rejects(h.manager.beginActivation({
    jobId: 'ws5-activation-live-b', manifest: makeManifest('zip_launch'),
    snapshot: makeSnapshot(), clickKey: CLICK2
  }), error => {
    assert.equal(error.code, 'activation_live');
    assert.equal(error.details.existingJobId, 'ws5-activation-live');
    return true;
  });
});

test('a repeated authorize click is answered as a duplicate without a second execution', async () => {
  const h = createLifecycleHarness({});
  const manifest = makeManifest('zip_launch');
  const begin = await h.manager.beginActivation({
    jobId: 'ws5-activation-authdup', manifest, snapshot: makeSnapshot(), clickKey: CLICK
  });
  const consent = await h.consentFor(manifest);
  const review = await h.manager.reviewJob({
    jobId: 'ws5-activation-authdup', manifest, preflight: begin.report,
    approvalId: APPROVAL_IDS.zip, consent
  });
  const approval = review.result.approvalRequest;
  const first = await h.manager.authorizeJob({
    jobId: 'ws5-activation-authdup', manifest, preflight: begin.report,
    approval, consent, expected: h.expected()
  });
  assert.equal(first.status, 'applied');
  const consumed = h.store.consumedApprovals().length;

  const second = await h.manager.authorizeJob({
    jobId: 'ws5-activation-authdup', manifest, preflight: begin.report,
    approval, consent, expected: h.expected()
  });
  assert.equal(second.status, 'duplicate');
  assert.equal(second.code, 'authorize_duplicate');
  assert.equal(second.checkpoint.phase, 'queued');
  assert.equal(h.store.consumedApprovals().length, consumed);
});

test('concurrent Apply clicks serialize; the second is a duplicate of the finished run', async () => {
  const h = createLifecycleHarness({});
  const manifest = makeManifest('zip_launch');
  const begin = await h.manager.beginActivation({
    jobId: 'ws5-activation-rundup', manifest, snapshot: makeSnapshot(), clickKey: CLICK
  });
  const consent = await h.consentFor(manifest);
  const review = await h.manager.reviewJob({
    jobId: 'ws5-activation-rundup', manifest, preflight: begin.report,
    approvalId: APPROVAL_IDS.zip, consent
  });
  const authorize = await h.manager.authorizeJob({
    jobId: 'ws5-activation-rundup', manifest, preflight: begin.report,
    approval: review.result.approvalRequest, consent, expected: h.expected()
  });
  const input = {
    jobId: 'ws5-activation-rundup', manifest, preflight: begin.report,
    approval: review.result.approvalRequest,
    execution: authorize.result.execution, expected: h.expected()
  };
  const outcomes = await Promise.all([
    h.manager.runJob(input),
    h.manager.runJob(input)
  ]);
  assert.equal(outcomes[0].status, 'applied');
  assert.equal(outcomes[0].result.checkpoint.phase, 'pending_deployment');
  assert.equal(outcomes[1].status, 'duplicate');
  assert.equal(outcomes[1].code, 'apply_duplicate');
  // One receipt per plan step — the provider saw each write exactly once.
  const receipts = h.store.receiptsForApproval(review.result.approvalRequest.approvalDigest);
  assert.equal(receipts.length, 4);
  assert.equal(receipts.filter(receipt => receipt.outcome === 'applied').length, 4);
});

test('an owner cancel closes a job that dispatched nothing', async () => {
  const h = createLifecycleHarness({});
  const manifest = makeManifest('zip_launch');
  await h.manager.beginActivation({
    jobId: 'ws5-activation-cancel', manifest, snapshot: makeSnapshot(), clickKey: CLICK
  });
  const cancelled = await h.manager.cancelActivation({ jobId: 'ws5-activation-cancel' });
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.checkpoint.phase, 'cancelled');
  assert.equal(cancelled.checkpoint.lastCode, 'owner_cancelled');

  const fresh = await h.manager.beginActivation({
    jobId: 'ws5-activation-cancel-b', manifest, snapshot: makeSnapshot(), clickKey: CLICK2
  });
  assert.equal(fresh.status, 'created');
});

test('a mid-run job cannot be cancelled — it recovers through its own path', async () => {
  const h = createLifecycleHarness({});
  const done = await provisioned(h, {
    jobId: 'ws5-activation-cancel-live', clickKey: CLICK, approvalId: APPROVAL_IDS.zip
  });
  void done;
  await assert.rejects(h.manager.cancelActivation({ jobId: 'ws5-activation-cancel-live' }),
    error => error.code === 'cancel_not_available');
});

test('malformed click keys, unknown jobs and missing injections are refused with stable codes', async () => {
  const h = createLifecycleHarness({});
  const manifest = makeManifest('zip_launch');
  await throwsCode(h.manager.beginActivation({
    jobId: 'ws5-activation-badkey', manifest, snapshot: makeSnapshot(), clickKey: 'x'
  }), 'invalid_click_key');
  await throwsCode(h.manager.beginActivation({
    jobId: 'ws5-activation-badsnap', manifest, snapshot: null, clickKey: CLICK
  }), 'invalid_snapshot');
  assert.equal(await h.manager.stateOf('ws5-activation-nope'), null);
  await throwsCode(h.manager.gateway.call('ws5-activation-nope', 'runJob', {}), 'job_unknown');
});
