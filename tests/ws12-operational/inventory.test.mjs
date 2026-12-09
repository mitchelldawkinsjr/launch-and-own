// WS12 installed-service inventory tests.
//
// Real WS5 lifecycle runs (offline mock providers) feed the inventory. The
// tests prove tenant fencing, cumulative update evidence, launch-only
// foundations, removed services, published limits and the verified
// open/manage links.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RECORD_KEYS,
  createOperationalInventory
} from '../../onboarding/ws12-operational/index.mjs';
import {
  advanceCheckpoint,
  newCheckpoint
} from '../../onboarding/ws4-orchestration/checkpoints.mjs';
import {
  APPROVAL_IDS,
  FENCE,
  LAUNCH_COMMIT,
  LAUNCH_EVIDENCE,
  LAUNCH_HREF,
  LAUNCH_SITE,
  NOW,
  checksFor,
  createUpdateController,
  makeManifest,
  makeSnapshot,
  provisionFixture,
  provisionZipLaunch,
  updateManifestFor,
  ws12Harness
} from './support.mjs';

test('the inventory lists installed services with separate levels, links and limits', async () => {
  const h = ws12Harness();
  await provisionZipLaunch(h.lifecycle);
  const { provisionFixture } = await import('./support.mjs');
  await provisionFixture(h, {
    jobId: 'ws12-analytics',
    clickKey: 'ws12-click-analytics-1',
    approvalId: 'ab'.repeat(16)
  });
  const inventory = h.inventory.list({ fence: FENCE, launchEvidence: LAUNCH_EVIDENCE });
  assert.equal(inventory.records.length, 2);
  assert.deepEqual(inventory.records.map(record => record.service), ['analytics', 'zip_launch']);

  const zip = inventory.records.find(record => record.service === 'zip_launch');
  assert.equal(zip.status, 'live_verified');
  assert.deepEqual(zip.levels.provisioned.resources,
    ['analytics_site', 'pages_project', 'repository']);
  assert.deepEqual(zip.levels.connected.resources, ['files']);
  assert.equal(zip.levels.live_verified.state, 'yes');
  assert.equal(zip.evidence.jobId, 'ws12-zip-launch');
  assert.equal(zip.evidence.source, 'lifecycle_job');
  assert.equal(zip.evidence.verification, 'verified');
  assert.equal(zip.releaseAvailability, 'not_available');
  assert.equal(zip.links.open.href, 'https://esp-willow-studio-site.pages.dev');
  assert.ok(zip.links.manage.some(link => link.href.includes('/pages/view/esp-willow-studio-site')));
  assert.ok(zip.links.manage.some(link => link.href === 'https://github.com/willow-owner/esp-willow-studio'));
  assert.equal(zip.limits.review, 'not_required');
  assert.equal(zip.limits.usage, null);
  assert.equal(zip.limits.limits.files, 128);
  assert.equal(zip.uninstall.destructive, false);

  const analytics = inventory.records.find(record => record.service === 'analytics');
  assert.equal(analytics.levels.provisioned.state, 'yes');
  assert.equal(analytics.levels.connected.state, 'no');
  assert.equal(analytics.levels.live_verified.state, 'yes');
  assert.ok(analytics.links.manage.some(link => link.href.endsWith('/web-analytics')));
});

test('a verified launch record creates the foundation even without a WS4 job', async () => {
  const h = ws12Harness();
  const inventory = h.inventory.list({
    fence: FENCE, launchEvidence: LAUNCH_EVIDENCE, site: LAUNCH_SITE
  });
  assert.equal(inventory.records.length, 1);
  const foundation = inventory.records[0];
  assert.equal(foundation.service, 'zip_launch');
  assert.equal(foundation.status, 'live_verified');
  assert.equal(foundation.levels.provisioned.state, 'unknown');
  assert.equal(foundation.levels.connected.state, 'unknown');
  assert.equal(foundation.levels.live_verified.state, 'yes');
  assert.equal(foundation.evidence.source, 'verified_launch');
  assert.equal(foundation.evidence.commitSha, LAUNCH_COMMIT);
  assert.equal(foundation.links.open.href, LAUNCH_HREF);
  assert.equal(foundation.actions.update.code, 'no_lifecycle_job');
  assert.equal(foundation.actions.uninstall.code, 'no_lifecycle_job');
  assert.equal(foundation.jobId, null);

  const rejected = h.inventory.list({
    fence: FENCE,
    site: LAUNCH_SITE,
    launchEvidence: { ...LAUNCH_EVIDENCE, siteId: 'another-site' }
  });
  assert.equal(rejected.records.length, 0);
});

test('a launch is only evidence when WS6 verifies this exact tenant and site', async () => {
  const h = ws12Harness();
  const list = launchEvidence => h.inventory.list({
    fence: FENCE, launchEvidence, site: LAUNCH_SITE
  }).records;

  // The old fallback accepted any SHA-shaped string with a plausible time.
  assert.equal(list({
    siteId: FENCE.site.id, commitSha: LAUNCH_COMMIT, verifiedAt: NOW,
    href: 'https://attacker.example'
  }).length, 0);
  // A URL carried by the stored row never becomes the open link; it is
  // derived from the verified site identity instead.
  const [withHref] = list({ ...LAUNCH_EVIDENCE, href: 'https://attacker.example' });
  assert.equal(withHref.links.open.href, LAUNCH_HREF);
  assert.equal(list({ ...LAUNCH_EVIDENCE, githubUserId: 9999 }).length, 0);
  assert.equal(list({ ...LAUNCH_EVIDENCE, githubLogin: 'other-owner' }).length, 0);
  assert.equal(list({ ...LAUNCH_EVIDENCE, cloudflareAccountId: 'c'.repeat(32) }).length, 0);
  assert.equal(list({ ...LAUNCH_EVIDENCE, productionCommitSha: 'd'.repeat(40) }).length, 0);
  assert.equal(list({ ...LAUNCH_EVIDENCE, expectedCommitSha: 'not-a-sha' }).length, 0);
  assert.equal(list({ ...LAUNCH_EVIDENCE, status: 'provisioning' }).length, 0);
  assert.equal(list({ ...LAUNCH_EVIDENCE, verifiedAt: NOW + 10_000 }).length, 0);
  assert.equal(h.inventory.list({ fence: FENCE, launchEvidence: LAUNCH_EVIDENCE }).records.length, 0);

  // WS6 permits a verified launch whose verification time was never recorded.
  const [untimed] = list({ ...LAUNCH_EVIDENCE, verifiedAt: undefined });
  assert.equal(untimed.status, 'live_verified');
  assert.equal(untimed.evidence.verification, 'verified');
  assert.equal(untimed.levels.live_verified.state, 'yes');
  assert.equal(untimed.levels.live_verified.at, null);
  assert.equal(untimed.links.open.href, LAUNCH_HREF);
});

test('a job from another tenant is never listed, and a corrupt row is reported honestly', async () => {
  const h = ws12Harness();
  await provisionZipLaunch(h.lifecycle);
  const otherFence = {
    ...FENCE,
    owner: { ...FENCE.owner, id: 9999, login: 'other-owner' }
  };
  h.lifecycle.store.saveJob(newCheckpoint({
    jobId: 'ws12-other-tenant',
    service: 'analytics',
    decision: 'provision',
    fence: otherFence,
    manifest: makeManifest('analytics', { fence: otherFence }),
    capabilityDigest: 'a'.repeat(64),
    issuedAt: NOW
  }), { expected: null });

  const inventory = h.inventory.list({ fence: FENCE });
  assert.deepEqual(inventory.records.map(record => record.service), ['zip_launch']);

  const real = h.lifecycle.store;
  const wrapped = {
    readJob: jobId => real.readJob(jobId),
    receiptsForApproval: digest => real.receiptsForApproval(digest),
    snapshot: () => ({
      ...real.snapshot(),
      jobs: [...real.snapshot().jobs, { not: 'a checkpoint' }]
    })
  };
  const tolerant = createOperationalInventory({
    registry: h.registry,
    store: wrapped,
    now: h.lifecycle.now
  });
  const listed = tolerant.list({ fence: FENCE });
  assert.equal(listed.records.length, 1);
  assert.equal(listed.ignoredJobs, 1);
});

test('an applied-but-unverified service is never shown or offered as live', async () => {
  const h = ws12Harness();
  const manifest = makeManifest('analytics');
  const jobId = 'ws12-pending';
  const begun = await h.lifecycle.manager.beginActivation({
    jobId, manifest, snapshot: makeSnapshot(), clickKey: 'ws12-click-pending-1'
  });
  const consent = await h.lifecycle.consentFor(manifest);
  const review = await h.lifecycle.manager.reviewJob({
    jobId, manifest, preflight: begun.report, approvalId: APPROVAL_IDS.alt, consent
  });
  const authorized = await h.lifecycle.manager.authorizeJob({
    jobId, manifest, preflight: begun.report,
    approval: review.result.approvalRequest, consent, expected: h.expected()
  });
  await h.lifecycle.manager.runJob({
    jobId, manifest, preflight: begun.report,
    approval: review.result.approvalRequest,
    execution: authorized.result.execution, expected: h.expected()
  });

  const record = h.inventory.detail({ serviceId: 'analytics', fence: FENCE });
  assert.equal(record.status, 'provisioned');
  assert.equal(record.pendingVerification, true);
  assert.equal(record.levels.live_verified.state, 'no');
  assert.equal(record.evidence.verification, 'pending');
  assert.equal(record.attention.code, 'verification_pending');
  assert.equal(record.actions.update.code, 'verify_current_run_first');
  assert.equal(record.actions.uninstall.code, 'verify_current_run_first');
  assert.equal(record.links.open, null);
});

test('a completed update keeps the cumulative provisioned and connected facts', async () => {
  const h = ws12Harness();
  const zip = await provisionZipLaunch(h.lifecycle);
  const { completeStagedUpdate, updateManifestFor: updateFor } = await import('./support.mjs');
  Object.assign(h.controller, createUpdateController(h.lifecycle));
  const record = h.inventory.detail({ serviceId: 'zip_launch', fence: FENCE });
  assert.equal(record.actions.update.available, true);
  const staged = await h.actions.beginUpdate({
    record,
    input: {
      manifest: updateFor(zip.manifest, zip.authorization, { title: 'Second launch' }),
      snapshot: makeSnapshot(),
      baseManifest: zip.manifest,
      baseApproval: zip.authorization,
      currentManifest: zip.manifest,
      jobId: 'ws12-update',
      clickKey: 'ws12-click-update-1',
      approvalId: APPROVAL_IDS.updateAlt
    }
  });
  assert.deepEqual([...staged.updateTouches], ['files']);
  assert.equal(staged.wroteNothing, true);
  const busy = h.inventory.detail({ serviceId: 'zip_launch', fence: FENCE });
  assert.equal(busy.activity.awaitingDecision, true);
  assert.equal(busy.status, 'live_verified');
  assert.equal(busy.actions.update.code, 'service_busy');

  const completed = await completeStagedUpdate(h.lifecycle, staged, {
    baseManifest: zip.manifest,
    baseApproval: zip.authorization
  });
  assert.equal(completed.verified.result.verified, true);
  const after = h.inventory.detail({ serviceId: 'zip_launch', fence: FENCE });
  assert.equal(after.status, 'live_verified');
  assert.equal(after.evidence.liveJobId, 'ws12-update');
  assert.deepEqual(after.levels.provisioned.resources,
    ['analytics_site', 'pages_project', 'repository']);
  assert.deepEqual(after.levels.connected.resources, ['files']);
  assert.equal(after.levels.live_verified.state, 'yes');
  assert.equal(after.levels.live_verified.at, completed.verified.result.checkpoint.updatedAt);
});

test('removal is hidden by default and shown honestly when requested', async () => {
  const h = ws12Harness();
  const { provisionFixture } = await import('./support.mjs');
  const provisioned = await provisionFixture(h, {
    jobId: 'ws12-analytics',
    clickKey: 'ws12-click-analytics-1',
    approvalId: 'ab'.repeat(16)
  });
  const record = h.inventory.detail({ serviceId: 'analytics', fence: FENCE });
  const staged = await h.actions.beginUninstall({
    record,
    input: {
      jobId: 'ws12-uninstall',
      clickKey: 'ws12-click-uninstall-1',
      site: h.site,
      baseManifest: provisioned.started.manifest,
      baseApproval: provisioned.reviewed.approvalRequest,
      snapshot: h.snapshot,
      checks: checksFor()
    }
  });
  assert.equal(staged.wroteNothing, true);
  const { completeStagedUninstall } = await import('./support.mjs');
  const completed = await completeStagedUninstall(h, staged, {
    baseManifest: provisioned.started.manifest,
    baseApproval: provisioned.reviewed.approvalRequest
  });
  assert.equal(completed.ran.checkpoint.phase, 'uninstalled');

  const active = h.inventory.list({ fence: FENCE });
  assert.equal(active.records.length, 0);
  const withRemoved = h.inventory.list({ fence: FENCE, includeRemoved: true });
  assert.equal(withRemoved.records.length, 1);
  const removed = withRemoved.records[0];
  assert.equal(removed.status, 'removed');
  assert.equal(removed.statusLabel, 'Removed');
  assert.equal(removed.levels.provisioned.state, 'yes');
  assert.equal(removed.levels.live_verified.state, 'yes');
  assert.equal(removed.evidence.verification, 'previously_verified');
  assert.equal(removed.actions.update.code, 'service_removed');
  assert.equal(removed.actions.uninstall.code, 'service_removed');
  assert.equal(removed.resources[0].state, 'deleted');
});

test('a same-second install and confirmed uninstall stay in lifecycle order', async () => {
  const h = ws12Harness();
  const provisioned = await provisionFixture(h, {
    jobId: 'ws12-analytics',
    clickKey: 'ws12-click-analytics-1',
    approvalId: 'ab'.repeat(16)
  });
  const record = h.inventory.detail({ serviceId: 'analytics', fence: FENCE });
  const staged = await h.actions.beginUninstall({
    record,
    input: {
      jobId: 'ws12-uninstall',
      clickKey: 'ws12-click-uninstall-1',
      site: h.site,
      baseManifest: provisioned.started.manifest,
      baseApproval: provisioned.reviewed.approvalRequest,
      snapshot: h.snapshot,
      checks: checksFor()
    }
  });
  const { completeStagedUninstall, retime } = await import('./support.mjs');
  await completeStagedUninstall(h, staged, {
    baseManifest: provisioned.started.manifest,
    baseApproval: provisioned.reviewed.approvalRequest
  });

  // Both jobs now recorded in the same second. The install's job id sorts
  // before the uninstall's, which used to make the install the "latest" job.
  const at = NOW + 500;
  retime(h.lifecycle.store, 'ws12-analytics', at);
  retime(h.lifecycle.store, 'ws12-uninstall', at);

  const active = h.inventory.list({ fence: FENCE });
  assert.equal(active.records.some(item => item.service === 'analytics'), false);
  const removed = h.inventory.list({ fence: FENCE, includeRemoved: true })
    .records.find(item => item.service === 'analytics');
  assert.equal(removed.status, 'removed');
  assert.equal(removed.actions.update.code, 'service_removed');
  assert.equal(removed.actions.uninstall.code, 'service_removed');
  assert.equal(removed.evidence.verification, 'previously_verified');
  assert.equal(removed.levels.live_verified.state, 'yes');
  assert.equal(removed.jobId, 'ws12-uninstall');
});

test('a live base from before a removal is never reused by a later attempt', async () => {
  const h = ws12Harness();
  const provisioned = await provisionFixture(h, {
    jobId: 'ws12-analytics',
    clickKey: 'ws12-click-analytics-1',
    approvalId: 'ab'.repeat(16)
  });
  const record = h.inventory.detail({ serviceId: 'analytics', fence: FENCE });
  const staged = await h.actions.beginUninstall({
    record,
    input: {
      jobId: 'ws12-uninstall',
      clickKey: 'ws12-click-uninstall-1',
      site: h.site,
      baseManifest: provisioned.started.manifest,
      baseApproval: provisioned.reviewed.approvalRequest,
      snapshot: h.snapshot,
      checks: checksFor()
    }
  });
  const { completeStagedUninstall, retime } = await import('./support.mjs');
  await completeStagedUninstall(h, staged, {
    baseManifest: provisioned.started.manifest,
    baseApproval: provisioned.reviewed.approvalRequest
  });

  // A new install attempt follows the removal and is applied but not verified.
  const at = NOW + 500;
  retime(h.lifecycle.store, 'ws12-analytics', at);
  retime(h.lifecycle.store, 'ws12-uninstall', at);
  const manifest = makeManifest('analytics');
  const jobId = 'ws12-reinstall';
  let reinstall = newCheckpoint({
    jobId,
    service: 'analytics',
    decision: 'provision',
    fence: FENCE,
    manifest,
    capabilityDigest: 'a'.repeat(64),
    phase: 'provisioning',
    issuedAt: at + 10,
    nextAction: 'apply'
  });
  reinstall = advanceCheckpoint(reinstall, {
    to: 'pending_deployment',
    now: at + 11,
    nextAction: 'verify',
    steps: [{
      resourceKey: 'analytics_site',
      operationId: 'cloudflare.analytics.site.register',
      state: 'applied',
      attempt: 1,
      receiptId: null
    }]
  });
  h.lifecycle.store.saveJob(reinstall, { expected: null });

  const current = h.inventory.detail({ serviceId: 'analytics', fence: FENCE });
  assert.equal(current.status, 'provisioned');
  assert.equal(current.liveJobId, null);
  assert.equal(current.evidence.liveJobId, null);
  assert.equal(current.levels.live_verified.state, 'no');
  assert.equal(current.actions.update.code, 'verify_current_run_first');
  // The pre-removal install's resources are history, not current evidence.
  assert.equal(current.levels.provisioned.resources.includes('analytics_site'), true);
  assert.equal(current.resources.every(resource => resource.jobId === jobId), true);
});

test('an unverified run never unlocks a service-specific manage link', async () => {
  const h = ws12Harness();
  const manifest = makeManifest('analytics');
  const jobId = 'ws12-pending-links';
  const begun = await h.lifecycle.manager.beginActivation({
    jobId, manifest, snapshot: makeSnapshot(), clickKey: 'ws12-click-pending-links-1'
  });
  const consent = await h.lifecycle.consentFor(manifest);
  const review = await h.lifecycle.manager.reviewJob({
    jobId, manifest, preflight: begun.report, approvalId: APPROVAL_IDS.alt, consent
  });
  const authorized = await h.lifecycle.manager.authorizeJob({
    jobId, manifest, preflight: begun.report,
    approval: review.result.approvalRequest, consent, expected: h.expected()
  });
  await h.lifecycle.manager.runJob({
    jobId, manifest, preflight: begun.report,
    approval: review.result.approvalRequest,
    execution: authorized.result.execution, expected: h.expected()
  });

  const record = h.inventory.detail({ serviceId: 'analytics', fence: FENCE });
  assert.equal(record.status, 'provisioned');
  assert.ok(!record.links.manage.some(link => link.href.endsWith('/web-analytics')));
  assert.ok(record.links.manage.some(link =>
    link.href === 'https://dash.cloudflare.com/' + FENCE.account.accountId));

  // The verified analytics install in another harness does get the link.
  const verified = ws12Harness();
  await provisionFixture(verified, {
    jobId: 'ws12-analytics',
    clickKey: 'ws12-click-analytics-1',
    approvalId: 'ab'.repeat(16)
  });
  const verifiedRecord = verified.inventory.detail({ serviceId: 'analytics', fence: FENCE });
  assert.ok(verifiedRecord.links.manage.some(link => link.href.endsWith('/web-analytics')));
});

test('an unverified update keeps exactly the verified base links', async () => {
  const h = ws12Harness();
  const zip = await provisionZipLaunch(h.lifecycle);
  Object.assign(h.controller, createUpdateController(h.lifecycle));
  const record = h.inventory.detail({ serviceId: 'zip_launch', fence: FENCE });
  const staged = await h.actions.beginUpdate({
    record,
    input: {
      manifest: updateManifestFor(zip.manifest, zip.authorization),
      snapshot: makeSnapshot(),
      baseManifest: zip.manifest,
      baseApproval: zip.authorization,
      currentManifest: zip.manifest,
      jobId: 'ws12-update',
      clickKey: 'ws12-click-update-1',
      approvalId: APPROVAL_IDS.updateAlt
    }
  });
  const consent = await h.lifecycle.consentFor(staged.manifest);
  const authorized = await h.lifecycle.manager.authorizeJob({
    jobId: staged.jobId,
    manifest: staged.manifest,
    preflight: staged.report,
    approval: staged.approvalRequest,
    consent,
    expected: h.expected(),
    baseManifest: zip.manifest,
    baseApproval: zip.authorization,
    currentManifest: zip.manifest
  });
  await h.lifecycle.manager.runJob({
    jobId: staged.jobId,
    manifest: staged.manifest,
    preflight: staged.report,
    approval: staged.approvalRequest,
    execution: authorized.result.execution,
    expected: h.expected(),
    baseManifest: zip.manifest,
    baseApproval: zip.authorization,
    currentManifest: zip.manifest
  });

  const applied = h.inventory.detail({ serviceId: 'zip_launch', fence: FENCE });
  assert.equal(applied.pendingVerification, true);
  assert.equal(applied.status, 'live_verified');
  assert.equal(applied.evidence.liveJobId, 'ws12-zip-launch');
  assert.ok(applied.links.manage.some(link =>
    link.href.includes('/pages/view/esp-willow-studio-site')));
  assert.ok(applied.links.manage.some(link =>
    link.href === 'https://github.com/willow-owner/esp-willow-studio'));
});

test('a record exposes only the reviewed keys and carries no provider secret', async () => {
  const h = ws12Harness();
  await provisionZipLaunch(h.lifecycle);
  const record = h.inventory.detail({ serviceId: 'zip_launch', fence: FENCE });
  assert.deepEqual(Object.keys(record).sort(), [...RECORD_KEYS].sort());
  const json = JSON.stringify(record);
  assert.ok(!/access_?token|client_?secret|refresh_?token|bearer /i.test(json));
  assert.ok(!/"(password|credential)":/i.test(json));
  assert.equal(h.inventory.detail({ serviceId: 'forms', fence: FENCE }), null);
});

test('the inventory refuses to build against a drifted registry', async () => {
  const h = ws12Harness();
  const drifted = {
    get: (...args) => h.registry.get(...args),
    digest: h.registry.digest,
    assertAligned: () => {
      const error = new Error('catalogue moved');
      error.code = 'registry_drift';
      throw error;
    }
  };
  assert.throws(() => createOperationalInventory({
    registry: drifted,
    store: h.lifecycle.store,
    now: h.lifecycle.now
  }), /catalogue moved/);
});
