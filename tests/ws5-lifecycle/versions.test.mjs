// WS5 version pinning and safe update approvals.
//
// The promise under test: what the owner approved is not only a manifest —
// it is that manifest interpreted by a specific catalogue, schema, engine and
// adapter set, moving between two exact artifact digests. That context is
// pinned when the approval is consumed and re-derived before any further
// dispatch: a mid-flight wiring change stops the run honestly instead of
// finishing with different code. An update is a destructive overwrite of
// customer-owned resources, so it is only safe on top of a base the receipts
// actually verified `live` and that has not drifted since — checked at review
// AND again at authorization, because the world moves between the two.
//
// No network, no credential, no secret material.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  APPROVAL_IDS,
  ARTIFACT,
  RESOURCE_PARAMS,
  commit,
  createLifecycleHarness,
  createMockAdapter,
  customerDeletesResource,
  customerModifiesResource,
  customerReplacesResource,
  file,
  makeManifest,
  makeSnapshot
} from './scenario.mjs';
import { mockRegistry } from '../ws4-orchestration/scenario.mjs';
import { ENGINE_VERSION } from '../../onboarding/ws4-orchestration/engine.mjs';
import {
  PIN_KIND,
  PIN_VERSION,
  assertBaseUndrifted,
  assertBaseVerifiedLive,
  createVersionLedger,
  executionPin,
  updateTouches,
  validateExecutionPin
} from '../../onboarding/ws5-lifecycle/versions.mjs';
import { appliedReceipts } from '../fixtures/ws2-provisioning/scenario.mjs';
import {
  ADAPTER_VERSION,
  MANIFEST_VERSION,
  digestOf,
  getService,
  manifestDigest
} from '../../src/ws2-provisioning/index.mjs';

function throwsCode(promise, code) {
  return assert.rejects(promise, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

function throwsCodeSync(fn, code) {
  assert.throws(fn, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

// Drive a zip launch from one Add click to a verified live service.
async function provisionedLive(h, { jobId, clickKey, approvalId }) {
  const manifest = makeManifest('zip_launch');
  const begin = await h.manager.beginActivation({ jobId, manifest, snapshot: makeSnapshot(), clickKey });
  const consent = await h.consentFor(manifest);
  const review = await h.manager.reviewJob({
    jobId, manifest, preflight: begin.report, approvalId, consent
  });
  const authorize = await h.manager.authorizeJob({
    jobId, manifest, preflight: begin.report,
    approval: review.result.approvalRequest, consent, expected: h.expected()
  });
  await h.manager.runJob({
    jobId, manifest, preflight: begin.report,
    approval: review.result.approvalRequest,
    execution: authorize.result.execution, expected: h.expected()
  });
  const verify = await h.manager.verifyJob({
    jobId, manifest, preflight: begin.report, approval: review.result.approvalRequest
  });
  assert.equal(verify.result.checkpoint.phase, 'live', 'the base service must be verified live');
  return { begin, review, manifest, consent };
}

// The reviewed update the WS4 contract allows: a new artifact digest carried
// by exactly one new files commit, building on the verified base.
function updateTo(current, baseApprovalDigest) {
  return makeManifest('zip_launch', {
    kind: 'update',
    base: {
      manifestDigest: manifestDigest(current),
      artifactDigest: ARTIFACT.digest,
      approvalDigest: baseApprovalDigest,
      revision: 'rev-1'
    },
    artifact: { ...ARTIFACT, digest: 'b'.repeat(64) },
    resources: {
      ...RESOURCE_PARAMS.zip_launch,
      files: commit('Update Willow Studio', [file('public/index.html', '9')])
    }
  });
}

test('an execution pin binds the whole context the owner approved', () => {
  const h = createLifecycleHarness({});
  const manifest = makeManifest('zip_launch');
  const pin = executionPin({ manifest, registry: h.registry });

  assert.equal(pin.v, PIN_VERSION);
  assert.equal(pin.kind, PIN_KIND);
  assert.equal(pin.decision, 'provision');
  assert.equal(pin.manifestDigest, manifestDigest(manifest));
  assert.equal(pin.manifestVersion, MANIFEST_VERSION);
  assert.equal(pin.catalogueVersion, getService('zip_launch').v);
  assert.equal(pin.engineVersion, ENGINE_VERSION);
  assert.equal(pin.adapterVersion, ADAPTER_VERSION);
  assert.equal(pin.artifactDigest, ARTIFACT.digest);
  assert.equal(pin.baseArtifactDigest, null);
  assert.equal(pin.baseRevision, null);
  assert.equal(pin.providers.github.wired, true);
  assert.equal(pin.providers.github.adapterId, 'mock-github');
  assert.equal(pin.providers.cloudflare.adapterId, 'mock-cloudflare');
  assert.ok(validateExecutionPin(pin));

  // Pure derivation: the same world pins the same way; a different artifact
  // is a different execution context.
  assert.equal(executionPin({ manifest, registry: h.registry }).pinDigest, pin.pinDigest);
  const changed = executionPin({
    manifest: makeManifest('zip_launch', { artifact: { ...ARTIFACT, digest: 'c'.repeat(64) } }),
    registry: h.registry
  });
  assert.notEqual(changed.pinDigest, pin.pinDigest);
  assert.equal(changed.artifactDigest, 'c'.repeat(64));

  // A pin that does not digest to itself is refused.
  throwsCodeSync(() => validateExecutionPin({ ...pin, catalogueVersion: 99 }), 'invalid_pin');
  throwsCodeSync(() => validateExecutionPin({ ...pin, extra: 'field' }), 'invalid_pin');
});

test('the version ledger records one pin per execution and re-derives it on demand', () => {
  const h = createLifecycleHarness({});
  const manifest = makeManifest('zip_launch');
  const pin = executionPin({ manifest, registry: h.registry });
  const ledger = createVersionLedger();
  ledger.record({ executionId: 'a'.repeat(32), pin });

  assert.equal(ledger.pinFor('a'.repeat(32)).pinDigest, pin.pinDigest);
  throwsCodeSync(() => ledger.record({ executionId: 'a'.repeat(32), pin }),
    'pin_already_recorded');
  throwsCodeSync(() => ledger.assertCurrent({
    executionId: 'b'.repeat(32), manifest, registry: h.registry
  }), 'pin_missing');
  assert.equal(ledger.assertCurrent({
    executionId: 'a'.repeat(32), manifest, registry: h.registry
  }).pinDigest, pin.pinDigest);
});

test('an update builds only on a base the engine verified live', async () => {
  const h = createLifecycleHarness({});
  // Run the base but stop short of verification: dispatching is not living.
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws5-versions-unverified-base';
  const begin = await h.manager.beginActivation({
    jobId, manifest, snapshot: makeSnapshot(), clickKey: 'click-0001'
  });
  const consent = await h.consentFor(manifest);
  const review = await h.manager.reviewJob({
    jobId, manifest, preflight: begin.report, approvalId: APPROVAL_IDS.zip, consent
  });
  const authorize = await h.manager.authorizeJob({
    jobId, manifest, preflight: begin.report,
    approval: review.result.approvalRequest, consent, expected: h.expected()
  });
  await h.manager.runJob({
    jobId, manifest, preflight: begin.report,
    approval: review.result.approvalRequest,
    execution: authorize.result.execution, expected: h.expected()
  });
  assert.equal(h.store.readJob(jobId).phase, 'pending_deployment');

  const update = updateTo(manifest, review.result.approvalRequest.approvalDigest);
  const updateJobId = 'ws5-versions-unverified-update';
  const updateBegin = await h.manager.beginActivation({
    jobId: updateJobId, manifest: update, snapshot: makeSnapshot(), clickKey: 'click-0002'
  });
  await throwsCode(h.manager.reviewJob({
    jobId: updateJobId, manifest: update, preflight: updateBegin.report,
    approvalId: APPROVAL_IDS.update, consent: await h.consentFor(update),
    baseManifest: manifest, baseApproval: review.result.approvalRequest,
    currentManifest: manifest
  }), 'base_not_verified');

  // The gate refused before any engine call: the update job is untouched.
  assert.equal(h.store.readJob(updateJobId).phase, 'live');

  // A base approval no verified job owns is refused the same way.
  const orphan = { ...review.result.approvalRequest, approvalDigest: digestOf({ orphan: true }) };
  throwsCodeSync(() => assertBaseVerifiedLive({
    store: h.store, baseManifest: manifest, baseApproval: orphan
  }), 'base_not_verified');
});

test('a safe update touches only its reviewed files and keeps its execution pinned', async () => {
  const h = createLifecycleHarness({});
  const base = await provisionedLive(h, {
    jobId: 'ws5-versions-safe-base', clickKey: 'click-0001', approvalId: APPROVAL_IDS.zip
  });
  const update = updateTo(base.manifest, base.review.result.approvalRequest.approvalDigest);
  assert.deepEqual(updateTouches({
    currentManifest: base.manifest, nextManifest: update
  }), ['files']);

  const jobId = 'ws5-versions-safe-update';
  const begin = await h.manager.beginActivation({
    jobId, manifest: update, snapshot: makeSnapshot(), clickKey: 'click-0002'
  });
  const consent = await h.consentFor(update);
  const input = {
    jobId, manifest: update, preflight: begin.report,
    approvalId: APPROVAL_IDS.update, consent,
    baseManifest: base.manifest, baseApproval: base.review.result.approvalRequest,
    currentManifest: base.manifest
  };
  const review = await h.manager.reviewJob(input);
  assert.deepEqual(review.updateTouches, ['files']);
  assert.equal(review.result.plan.steps.length, 1);
  assert.equal(review.result.plan.steps[0].resourceKey, 'files');

  const authorize = await h.manager.authorizeJob({
    ...input, approval: review.result.approvalRequest, expected: h.expected()
  });
  assert.equal(authorize.status, 'applied');
  // The approval was consumed: the execution context is pinned now, exactly
  // once, before anything can dispatch under it.
  const pin = h.manager.versionLedger.pinFor(authorize.result.execution.executionId);
  assert.ok(pin, 'the execution is pinned at authorization');
  assert.equal(pin.decision, 'update');
  assert.equal(pin.baseRevision, 'rev-1');
  assert.equal(pin.baseArtifactDigest, ARTIFACT.digest);

  const run = await h.manager.runJob({
    jobId, manifest: update, preflight: begin.report,
    approval: review.result.approvalRequest,
    execution: authorize.result.execution, expected: h.expected(),
    baseManifest: base.manifest, baseApproval: base.review.result.approvalRequest,
    currentManifest: base.manifest
  });
  assert.equal(run.result.checkpoint.phase, 'pending_deployment');
  assert.deepEqual(run.result.dispatched, ['files']);

  const verify = await h.manager.verifyJob({
    jobId, manifest: update, preflight: begin.report,
    approval: review.result.approvalRequest,
    baseManifest: base.manifest, baseApproval: base.review.result.approvalRequest,
    currentManifest: base.manifest
  });
  assert.equal(verify.result.verified, true);
  assert.equal(verify.result.checkpoint.phase, 'live');

  // The update touched exactly the reviewed resource: same provider resource,
  // a new revision — never a second creation.
  const receipts = h.store.receiptsForApproval(review.result.approvalRequest.approvalDigest);
  assert.deepEqual(receipts.map(receipt => receipt.resourceKey), ['files']);
  const baseFiles = h.store.receiptsForApproval(base.review.result.approvalRequest.approvalDigest)
    .find(receipt => receipt.resourceKey === 'files');
  assert.equal(receipts[0].provider.resourceId, baseFiles.provider.resourceId);
  assert.notEqual(receipts[0].output.revision, baseFiles.output.revision);
});

test('a customer change after verification refuses the update instead of overwriting it', async () => {
  const h = createLifecycleHarness({});
  const base = await provisionedLive(h, {
    jobId: 'ws5-versions-drifted-base', clickKey: 'click-0001', approvalId: APPROVAL_IDS.zip
  });
  // The owner committed over the verified files through their own GitHub
  // access after the service went live.
  customerModifiesResource(h.github, 'files');

  const update = updateTo(base.manifest, base.review.result.approvalRequest.approvalDigest);
  const jobId = 'ws5-versions-drifted-update';
  const begin = await h.manager.beginActivation({
    jobId, manifest: update, snapshot: makeSnapshot(), clickKey: 'click-0002'
  });
  const input = {
    jobId, manifest: update, preflight: begin.report,
    approvalId: APPROVAL_IDS.update, consent: await h.consentFor(update),
    baseManifest: base.manifest, baseApproval: base.review.result.approvalRequest,
    currentManifest: base.manifest
  };
  await assert.rejects(h.manager.reviewJob(input), error => {
    assert.equal(error.code, 'base_drifted');
    assert.equal(error.details.resourceKey, 'files');
    assert.equal(error.details.reasonCode, 'modified_after_verify');
    return true;
  });
  // The gate refused before any engine call: the update job never started.
  assert.equal(h.store.readJob(jobId).phase, 'live');
  assert.equal(h.store.readJob(jobId).executionId, null);
});

test('the drift gate re-runs at authorization: the world moves between review and decision', async () => {
  const h = createLifecycleHarness({});
  const base = await provisionedLive(h, {
    jobId: 'ws5-versions-authdrift-base', clickKey: 'click-0001', approvalId: APPROVAL_IDS.zip
  });
  const update = updateTo(base.manifest, base.review.result.approvalRequest.approvalDigest);
  const jobId = 'ws5-versions-authdrift-update';
  const begin = await h.manager.beginActivation({
    jobId, manifest: update, snapshot: makeSnapshot(), clickKey: 'click-0002'
  });
  const consent = await h.consentFor(update);
  const input = {
    jobId, manifest: update, preflight: begin.report,
    baseManifest: base.manifest, baseApproval: base.review.result.approvalRequest,
    currentManifest: base.manifest
  };
  // The review passes on an undrifted base...
  const review = await h.manager.reviewJob({ ...input, approvalId: APPROVAL_IDS.update, consent });

  // ...then the customer changes the very resource the update overwrites.
  customerModifiesResource(h.github, 'files');
  await assert.rejects(h.manager.authorizeJob({
    ...input, approval: review.result.approvalRequest, consent, expected: h.expected()
  }), error => {
    assert.equal(error.code, 'base_drifted');
    assert.equal(error.details.reasonCode, 'modified_after_verify');
    return true;
  });
  // No execution started and the approval was never consumed.
  const checkpoint = h.store.readJob(jobId);
  assert.equal(checkpoint.executionId, null);
  assert.equal(h.store.consumedApprovals().includes(APPROVAL_IDS.update), false);
});

test('a deleted or replaced base resource refuses the update honestly', async () => {
  const h = createLifecycleHarness({});
  const base = await provisionedLive(h, {
    jobId: 'ws5-versions-absent-base', clickKey: 'click-0001', approvalId: APPROVAL_IDS.zip
  });
  customerDeletesResource(h.github, 'files');
  const update = updateTo(base.manifest, base.review.result.approvalRequest.approvalDigest);
  const begin = await h.manager.beginActivation({
    jobId: 'ws5-versions-absent-update', manifest: update,
    snapshot: makeSnapshot(), clickKey: 'click-0002'
  });
  await assert.rejects(h.manager.reviewJob({
    jobId: 'ws5-versions-absent-update', manifest: update, preflight: begin.report,
    approvalId: APPROVAL_IDS.update, consent: await h.consentFor(update),
    baseManifest: base.manifest, baseApproval: base.review.result.approvalRequest,
    currentManifest: base.manifest
  }), error => {
    assert.equal(error.code, 'base_drifted');
    assert.equal(error.details.reasonCode, 'absent');
    return true;
  });

  // A replaced identity (same name, a new provider resource) is a replacement
  // the update must not silently adopt.
  const h2 = createLifecycleHarness({});
  const base2 = await provisionedLive(h2, {
    jobId: 'ws5-versions-replaced-base', clickKey: 'click-0001', approvalId: APPROVAL_IDS.zip
  });
  customerReplacesResource(h2.github, 'files');
  const update2 = updateTo(base2.manifest, base2.review.result.approvalRequest.approvalDigest);
  const begin2 = await h2.manager.beginActivation({
    jobId: 'ws5-versions-replaced-update', manifest: update2,
    snapshot: makeSnapshot(), clickKey: 'click-0002'
  });
  await assert.rejects(h2.manager.reviewJob({
    jobId: 'ws5-versions-replaced-update', manifest: update2, preflight: begin2.report,
    approvalId: APPROVAL_IDS.update, consent: await h2.consentFor(update2),
    baseManifest: base2.manifest, baseApproval: base2.review.result.approvalRequest,
    currentManifest: base2.manifest
  }), error => {
    assert.equal(error.code, 'base_drifted');
    assert.equal(error.details.reasonCode, 'identity_drift');
    return true;
  });
});

test('an inconclusive or missing base observation refuses the update rather than guessing', async () => {
  const manifest = makeManifest('zip_launch');
  const approval = {
    approvalId: 'ab'.repeat(16),
    approvalDigest: 'cd'.repeat(32),
    manifestDigest: digestOf(manifest),
    decision: 'provision'
  };
  const receipts = appliedReceipts({ manifest, approval });

  // The provider cannot be observed right now: the update is refused, not
  // guessed from stale receipts.
  const blindGithub = createMockAdapter('github', {
    outcomes: { 'github.files.commit': ['error'] }
  });
  const blind = mockRegistry({ github: blindGithub });
  await throwsCode(assertBaseUndrifted({
    baseManifest: manifest, baseApproval: approval, receipts,
    registry: blind, resourceKeys: ['files']
  }), 'base_observation_inconclusive');

  // No terminal receipt for a touched resource: there is nothing verified to
  // build the update on.
  const h = createLifecycleHarness({});
  await throwsCode(assertBaseUndrifted({
    baseManifest: manifest, baseApproval: approval, receipts: [],
    registry: h.registry, resourceKeys: ['files']
  }), 'base_receipt_missing');
  await throwsCode(assertBaseUndrifted({
    baseManifest: manifest, baseApproval: approval, receipts,
    registry: h.registry, resourceKeys: []
  }), 'invalid_update_gate');
});

test('a mid-flight wiring change stops the run honestly and resumes when restored', async () => {
  const h = createLifecycleHarness({});
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws5-versions-wiring';
  const begin = await h.manager.beginActivation({
    jobId, manifest, snapshot: makeSnapshot(), clickKey: 'click-0001'
  });
  const consent = await h.consentFor(manifest);
  const review = await h.manager.reviewJob({
    jobId, manifest, preflight: begin.report, approvalId: APPROVAL_IDS.zip, consent
  });
  const authorize = await h.manager.authorizeJob({
    jobId, manifest, preflight: begin.report,
    approval: review.result.approvalRequest, consent, expected: h.expected()
  });
  assert.ok(h.manager.versionLedger.pinFor(authorize.result.execution.executionId));

  // Between authorization and dispatch, the server is redeployed with
  // different adapter builds. The pinned execution refuses to run under them.
  h.swapRegistry(mockRegistry({
    github: createMockAdapter('github', { id: 'mock-github-v2' }),
    cloudflare: createMockAdapter('cloudflare', { id: 'mock-cloudflare-v2' })
  }));
  const callsBefore = h.github.calls.length + h.cloudflare.calls.length;
  await assert.rejects(h.manager.runJob({
    jobId, manifest, preflight: begin.report,
    approval: review.result.approvalRequest,
    execution: authorize.result.execution, expected: h.expected()
  }), error => {
    assert.equal(error.code, 'version_drift');
    assert.deepEqual(error.details.drifted, ['providers.cloudflare', 'providers.github']);
    return true;
  });
  // Nothing was dispatched under the drifted wiring, and the job keeps its
  // honest phase: still authorized, resumable once the wiring is itself again.
  assert.equal(h.github.calls.length + h.cloudflare.calls.length, callsBefore);
  assert.equal(h.store.readJob(jobId).phase, 'queued');

  // The wiring returns to what the owner approved: the same execution runs.
  h.swapRegistry(mockRegistry({ github: h.github, cloudflare: h.cloudflare }));
  const run = await h.manager.runJob({
    jobId, manifest, preflight: begin.report,
    approval: review.result.approvalRequest,
    execution: authorize.result.execution, expected: h.expected()
  });
  assert.equal(run.result.checkpoint.phase, 'pending_deployment');
  assert.equal(run.result.dispatched.length, 4);
});
