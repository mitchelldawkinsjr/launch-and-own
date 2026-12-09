// WS12 status and evidence tests.
//
// Proves the three facts are derived from real checkpoints and receipts:
// created resources are provisioned, integration steps are connected, and
// only a finished provider read-back is live verified. A `live` seed phase
// (an update/uninstall review) is never mistaken for a verified live run.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceCheckpoint,
  newCheckpoint
} from '../../onboarding/ws4-orchestration/checkpoints.mjs';
import {
  activityFor,
  levelsFor,
  summarizeJob
} from '../../onboarding/ws12-operational/index.mjs';
import {
  APPROVAL_IDS,
  FENCE,
  NOW,
  createLifecycleHarness,
  makeManifest,
  makeSnapshot,
  provisionZipLaunch,
  ws12Harness
} from './support.mjs';

test('a verified launch run records provisioned and connected as separate facts', async () => {
  const h = ws12Harness();
  await provisionZipLaunch(h.lifecycle);
  const checkpoint = h.lifecycle.store.readJob('ws12-zip-launch');
  const summary = summarizeJob({
    checkpoint,
    receipts: h.lifecycle.store.receiptsForApproval(checkpoint.approvalDigest),
    now: checkpoint.updatedAt
  });
  assert.equal(summary.status, 'live_verified');
  assert.equal(summary.liveVerified, true);
  assert.equal(summary.verificationState, 'verified');
  assert.ok(summary.verifiedAt >= checkpoint.issuedAt);
  assert.deepEqual([...summary.provisionedKeys],
    ['analytics_site', 'pages_project', 'repository']);
  assert.deepEqual([...summary.connectedKeys], ['files']);
  assert.ok(summary.receiptCount >= 4);
  const files = summary.resources.find(resource => resource.resourceKey === 'files');
  assert.equal(files.effect, 'mutate');
  assert.equal(files.outcome, 'applied');
  assert.ok(files.providerName);
  assert.equal(files.ownership, 'customer');
});

test('a created service is provisioned without pretending it is connected', async () => {
  const { provisionFixture } = await import('./support.mjs');
  const h = ws12Harness();
  await provisionFixture(h, {
    jobId: 'ws12-analytics',
    clickKey: 'ws12-click-analytics-1',
    approvalId: 'ab'.repeat(16)
  });
  const checkpoint = h.lifecycle.store.readJob('ws12-analytics');
  const summary = summarizeJob({
    checkpoint,
    receipts: h.lifecycle.store.receiptsForApproval(checkpoint.approvalDigest),
    now: checkpoint.updatedAt
  });
  assert.deepEqual([...summary.provisionedKeys], ['analytics_site']);
  assert.deepEqual([...summary.connectedKeys], []);
  assert.equal(summary.status, 'live_verified');
});

test('an applied run waiting for provider verification is never live verified', async () => {
  const lifecycle = createLifecycleHarness({});
  const manifest = makeManifest('analytics');
  const jobId = 'ws12-pending-analytics';
  const begun = await lifecycle.manager.beginActivation({
    jobId,
    manifest,
    snapshot: makeSnapshot(),
    clickKey: 'ws12-click-pending-1'
  });
  const consent = await lifecycle.consentFor(manifest);
  const review = await lifecycle.manager.reviewJob({
    jobId, manifest, preflight: begun.report, approvalId: APPROVAL_IDS.alt, consent
  });
  const authorized = await lifecycle.manager.authorizeJob({
    jobId, manifest, preflight: begun.report,
    approval: review.result.approvalRequest, consent, expected: lifecycle.expected()
  });
  await lifecycle.manager.runJob({
    jobId, manifest, preflight: begun.report,
    approval: review.result.approvalRequest,
    execution: authorized.result.execution, expected: lifecycle.expected()
  });
  const checkpoint = lifecycle.store.readJob(jobId);
  assert.equal(checkpoint.phase, 'pending_deployment');
  const summary = summarizeJob({ checkpoint, receipts: [], now: checkpoint.updatedAt });
  assert.equal(summary.status, 'provisioned');
  assert.equal(summary.liveVerified, false);
  assert.equal(summary.verificationState, 'pending');
  assert.equal(summary.pendingVerification, true);
  assert.equal(summary.verifiedAt, null);
  const levels = levelsFor({ resources: summary.resources, liveBase: null });
  assert.equal(levels.live_verified.state, 'no');
  assert.equal(levels.provisioned.state, 'yes');
});

test('a live seed phase from an update review is not a verified live run', async () => {
  const h = ws12Harness();
  await provisionZipLaunch(h.lifecycle);
  const manifest = makeManifest('zip_launch');
  const checkpoint = newCheckpoint({
    jobId: 'ws12-seeded-update-review',
    service: 'zip_launch',
    decision: 'update',
    fence: FENCE,
    manifest,
    capabilityDigest: 'a'.repeat(64),
    phase: 'live',
    issuedAt: NOW,
    nextAction: 'await_approval'
  });
  const summary = summarizeJob({ checkpoint, receipts: [], now: NOW });
  assert.equal(summary.phase, 'live');
  assert.equal(summary.liveVerified, false);
  assert.equal(summary.status, 'in_flight');
  assert.equal(summary.verifiedAt, null);
  const activity = activityFor({ latest: summary, liveBase: null, at: NOW });
  assert.equal(activity.awaitingDecision, true);
  assert.equal(activity.busy, true);
});

test('a failed update after a live base keeps the live fact and records the failed attempt', async () => {
  const h = ws12Harness();
  await provisionZipLaunch(h.lifecycle);
  const base = h.lifecycle.store.readJob('ws12-zip-launch');
  let checkpoint = newCheckpoint({
    jobId: 'ws12-failed-update',
    service: 'zip_launch',
    decision: 'update',
    fence: FENCE,
    manifest: makeManifest('zip_launch'),
    capabilityDigest: 'b'.repeat(64),
    phase: 'live',
    issuedAt: base.updatedAt + 1,
    nextAction: 'none'
  });
  checkpoint = advanceCheckpoint(checkpoint, {
    to: 'updating', now: base.updatedAt + 2, nextAction: 'apply'
  });
  checkpoint = advanceCheckpoint(checkpoint, {
    to: 'provisioning', now: base.updatedAt + 3, nextAction: 'resume'
  });
  checkpoint = advanceCheckpoint(checkpoint, {
    to: 'failed', now: base.updatedAt + 4, nextAction: 'owner_decision',
    lastCode: 'provider_failed'
  });
  h.lifecycle.store.saveJob(checkpoint, { expected: null });

  const summary = summarizeJob({ checkpoint, receipts: [], now: checkpoint.updatedAt });
  assert.equal(summary.status, 'failed');
  assert.equal(summary.liveVerified, false);
  const record = h.inventory.detail({ serviceId: 'zip_launch', fence: FENCE });
  assert.equal(record.status, 'live_verified');
  assert.equal(record.activity.failed, true);
  assert.equal(record.attention.code, 'last_run_failed');
  assert.match(record.attention.message, /previously verified version is still recorded live/);
  assert.equal(record.evidence.latestJobId, 'ws12-failed-update');
  assert.equal(record.evidence.liveJobId, 'ws12-zip-launch');
});

test('a read-back mismatch is reported as failed verification, not not_started', async () => {
  const h = ws12Harness();
  await provisionZipLaunch(h.lifecycle);
  const base = h.lifecycle.store.readJob('ws12-zip-launch');
  let checkpoint = newCheckpoint({
    jobId: 'ws12-verification-mismatch',
    service: 'zip_launch',
    decision: 'update',
    fence: FENCE,
    manifest: makeManifest('zip_launch'),
    capabilityDigest: 'b'.repeat(64),
    phase: 'provisioning',
    issuedAt: base.updatedAt + 1,
    nextAction: 'apply'
  });
  checkpoint = advanceCheckpoint(checkpoint, {
    to: 'failed',
    now: base.updatedAt + 2,
    nextAction: 'owner_decision',
    lastCode: 'verification_mismatch'
  });
  h.lifecycle.store.saveJob(checkpoint, { expected: null });

  const summary = summarizeJob({ checkpoint, receipts: [], now: checkpoint.updatedAt });
  assert.equal(summary.status, 'failed');
  assert.equal(summary.verificationState, 'failed');
  assert.equal(summary.liveVerified, false);

  const record = h.inventory.detail({ serviceId: 'zip_launch', fence: FENCE });
  assert.equal(record.status, 'live_verified');
  assert.equal(record.evidence.latestVerification, 'failed');
  assert.equal(record.evidence.latestJobId, 'ws12-verification-mismatch');
  assert.equal(record.activity.failed, true);
  assert.equal(record.attention.code, 'last_run_failed');
});

test('a cancelled preflight job creates no installed service', async () => {
  const { fixtureHarness } = await import('./support.mjs');
  const f = fixtureHarness();
  await f.adapter.begin({
    jobId: 'ws12-cancelled',
    clickKey: 'ws12-click-cancelled-1',
    site: f.site,
    snapshot: f.snapshot,
    checks: f.checks
  });
  await f.lifecycle.manager.cancelActivation({ jobId: 'ws12-cancelled' });
  const checkpoint = f.lifecycle.store.readJob('ws12-cancelled');
  const summary = summarizeJob({ checkpoint, receipts: [], now: checkpoint.updatedAt });
  assert.equal(summary.status, 'not_installed');
  const { createOperationalInventory } = await import('../../onboarding/ws12-operational/index.mjs');
  const inventory = createOperationalInventory({
    registry: f.registry,
    store: f.lifecycle.store,
    now: f.lifecycle.now
  });
  const list = inventory.list({ fence: FENCE });
  assert.equal(list.records.length, 0);
});

test('receipts from another tenant never become this job\'s evidence', async () => {
  const h = ws12Harness();
  await provisionZipLaunch(h.lifecycle);
  const checkpoint = h.lifecycle.store.readJob('ws12-zip-launch');
  const receipts = h.lifecycle.store.receiptsForApproval(checkpoint.approvalDigest)
    .map(receipt => ({
      ...receipt,
      fence: {
        ...receipt.fence,
        owner: { ...receipt.fence.owner, id: 9999, login: 'other-owner' }
      }
    }));
  const summary = summarizeJob({ checkpoint, receipts, now: checkpoint.updatedAt });
  assert.equal(summary.receiptCount, 0);
  assert.equal(summary.status, 'live_verified');
  assert.ok(summary.resources.every(resource => resource.outcome === null));
});
