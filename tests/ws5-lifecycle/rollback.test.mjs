// WS5 rollback of a failed provisioning run.
//
// The promise under test: a rollback deletes exactly the resources the
// approved run created, and nothing else. Everything the run did not create —
// a resource that pre-existed it, a customer's later change, a resource the
// customer already removed or replaced, or one the catalogue reserves to the
// owner — is retained with a reason, never destructively written. The rollback
// itself is a reviewed uninstall under a fresh single-use approval, dispatched
// with the same permit/receipt discipline as the engine, and repeated or
// concurrent rollback clicks resolve to one honest outcome.
//
// No network, no credential, no secret material.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  APPROVAL_IDS,
  ARTIFACT,
  createLifecycleHarness,
  createMockAdapter,
  customerDeletesResource,
  customerModifiesResource,
  customerReplacesResource,
  identityFor,
  makeManifest,
  makeSnapshot,
  preExistingResource
} from './scenario.mjs';
import { formsConsentInputs } from '../ws4-orchestration/scenario.mjs';
import { isOrchestrationError } from '../../onboarding/ws4-orchestration/errors.mjs';
import { receiptEnvelope } from '../../onboarding/ws4-orchestration/dispatch.mjs';
import {
  buildRollbackPlan,
  classifyFailedRun,
  validateRollbackPlan
} from '../../onboarding/ws5-lifecycle/rollback.mjs';
import { appliedReceipts } from '../fixtures/ws2-provisioning/scenario.mjs';
import { digestOf } from '../../src/ws2-provisioning/index.mjs';

function throwsCode(promise, code) {
  return assert.rejects(promise, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

// A zip launch that fails on the optional analytics registration after the
// repository, files and Pages project applied: the honest shape a rollback
// exists for.
function failingZipCloudflare() {
  return createMockAdapter('cloudflare', {
    outcomes: {
      'cloudflare.analytics.site.register': [{ code: 'quota_exhausted', retryable: false }]
    }
  });
}

// The truthful mock cannot script a *known* removal failure (only ambiguous
// or absent shapes), so this wrapper makes one remove implementation fail
// once with a retryable provider error and then delegate to the mock's own
// stateful behaviour. The rehearsal surface (calls, state, holds) stays the
// mock's, so evidence and read-backs keep telling the truth.
function failsOnceOnRemove(base, operationId, failure) {
  let failed = false;
  const implementation = base.adapter.implementations[operationId];
  const flaky = Object.freeze({
    ...implementation,
    remove: Object.freeze(async (context, meta = {}) => {
      if (!failed) {
        failed = true;
        // A known provider failure is still a provider call: keep the mock's
        // truthful invocation log in step for the intercepted attempt. The
        // delegated attempts log themselves.
        base.calls.push({
          method: 'remove',
          operationId: context.operationId,
          resourceKey: context.identity.resourceKey
        });
        return { outcome: 'failed', provider: null, output: null, error: failure };
      }
      return implementation.remove(context, meta);
    })
  });
  return Object.freeze({
    ...base,
    adapter: Object.freeze({
      ...base.adapter,
      implementations: Object.freeze({
        ...base.adapter.implementations,
        [operationId]: flaky
      })
    })
  });
}

async function failedZipRun(h, { jobId, clickKey, approvalId, manifest = makeManifest('zip_launch') }) {
  const begin = await h.manager.beginActivation({ jobId, manifest, snapshot: makeSnapshot(), clickKey });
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
  assert.equal(run.result.checkpoint.phase, 'failed', 'the staged run must fail honestly');
  return { begin, review, authorize, run, manifest, consent };
}

// A forms launch that fails on the Worker upload after the widget, the
// customer D1 and its schema applied: a rollback that must handle a
// data-holding resource and a cascaded one.
async function failedFormsRun(h, { jobId, clickKey, approvalId }) {
  const manifest = makeManifest('forms');
  const begin = await h.manager.beginActivation({ jobId, manifest, snapshot: makeSnapshot(), clickKey });
  const consent = await h.consentFor(manifest, formsConsentInputs());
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
  assert.equal(run.result.checkpoint.phase, 'failed', 'the staged run must fail honestly');
  return { begin, review, authorize, run, manifest, consent };
}

test('a rollback deletes exactly what the failed run created and retains the rest', async () => {
  const h = createLifecycleHarness({ cloudflare: failingZipCloudflare() });
  const source = await failedZipRun(h, {
    jobId: 'ws5-rollback-run', clickKey: 'click-0001', approvalId: APPROVAL_IDS.zip
  });

  const prepared = await h.manager.prepareRollback({
    jobId: 'ws5-rollback-run', manifest: source.manifest,
    approval: source.review.result.approvalRequest, snapshot: makeSnapshot(),
    rollbackJobId: 'ws5-rollback-job', approvalId: APPROVAL_IDS.rollback
  });

  // The plan is honest about every resource: only the Pages project was
  // created by this run and deletable; the repository and files belong to the
  // owner by catalogue; analytics never landed.
  assert.deepEqual(prepared.rollbackPlan.deletions.map(entry => entry.resourceKey),
    ['pages_project']);
  assert.deepEqual(prepared.rollbackPlan.retained.map(entry => entry.resourceKey).sort(),
    ['files', 'repository']);
  assert.ok(prepared.rollbackPlan.retained.every(entry => entry.reasonCode === 'contract_retained'),
    'the catalogue reserves owner resources even from a rollback');
  assert.deepEqual(prepared.rollbackPlan.untouched, ['analytics_site']);
  assert.deepEqual(prepared.dataKeys, []);

  // Every deletion cites the receipt and provider identity that prove the
  // approved run created the resource it will remove.
  const deletion = prepared.rollbackPlan.deletions[0];
  assert.equal(deletion.operationId, 'cloudflare.pages.project.delete');
  assert.equal(deletion.provider, 'cloudflare');
  assert.ok(deletion.sourceReceiptId, 'a deletion cites its source receipt');
  assert.equal(deletion.targetProvider.provider, 'cloudflare');
  assert.equal(deletion.targetProvider.resourceName, 'esp-willow-studio-site');
  validateRollbackPlan(prepared.rollbackPlan);

  const authorized = await h.manager.authorizeRollback({
    jobId: 'ws5-rollback-job', manifest: prepared.rollbackManifest,
    preflight: prepared.preflight, approval: prepared.approvalRequest,
    consent: prepared.consent, expected: h.expected(), baseManifest: source.manifest
  });
  assert.equal(authorized.checkpoint.phase, 'uninstalling');

  const run = await h.manager.runRollback({
    jobId: 'ws5-rollback-job', manifest: prepared.rollbackManifest,
    preflight: prepared.preflight, approval: prepared.approvalRequest,
    execution: authorized.execution, expected: h.expected(),
    baseManifest: source.manifest, baseApproval: source.review.result.approvalRequest,
    sourceJobId: 'ws5-rollback-run'
  });
  assert.equal(run.checkpoint.phase, 'uninstalled');
  assert.deepEqual(run.dispatched, ['pages_project']);

  // Provider truth: the Pages project the run created is gone; the owner's
  // repository and files are untouched.
  const pages = identityFor({ manifest: source.manifest, service: 'zip_launch', resourceKey: 'pages_project' });
  const repository = identityFor({ manifest: source.manifest, service: 'zip_launch', resourceKey: 'repository' });
  const files = identityFor({ manifest: source.manifest, service: 'zip_launch', resourceKey: 'files' });
  assert.equal(h.cloudflare.holds(pages.idempotencyKey), false);
  assert.equal(h.github.holds(repository.idempotencyKey), true);
  assert.equal(h.github.holds(files.idempotencyKey), true);
  assert.equal(h.cloudflare.calls.filter(call => call.method === 'remove').length, 1,
    'exactly one provider removal happened');

  // The failed job is annotated with its resolution — never rewritten to
  // claim success — and stops gating new Add clicks.
  const sourceJob = h.store.readJob('ws5-rollback-run');
  assert.equal(sourceJob.phase, 'failed');
  assert.equal(sourceJob.lastCode, 'rolled_back');
  assert.equal(sourceJob.nextAction, 'none');
});

test('a customer-modified resource is never deleted by a rollback', async () => {
  const h = createLifecycleHarness({ cloudflare: failingZipCloudflare() });
  const source = await failedZipRun(h, {
    jobId: 'ws5-rollback-modified', clickKey: 'click-0001', approvalId: APPROVAL_IDS.zip
  });
  // The customer changed the Pages project through their own provider access
  // after the run created it.
  customerModifiesResource(h.cloudflare, 'pages_project');

  const prepared = await h.manager.prepareRollback({
    jobId: 'ws5-rollback-modified', manifest: source.manifest,
    approval: source.review.result.approvalRequest, snapshot: makeSnapshot(),
    rollbackJobId: 'ws5-rollback-modified-job', approvalId: APPROVAL_IDS.rollback
  });

  // Nothing this rollback may write: the honest resolution is the record.
  assert.equal(prepared.noWritesNeeded, true);
  assert.equal(prepared.rollbackPlan.deletions.length, 0);
  const retained = prepared.rollbackPlan.retained
    .find(entry => entry.resourceKey === 'pages_project');
  assert.equal(retained.reasonCode, 'modified_after_run');

  // The customer's change survives untouched.
  const pages = identityFor({ manifest: source.manifest, service: 'zip_launch', resourceKey: 'pages_project' });
  assert.equal(h.cloudflare.holds(pages.idempotencyKey), true);
  assert.equal(h.cloudflare.calls.filter(call => call.method === 'remove').length, 0);

  // And the failed job is resolved honestly, so a fresh Add is possible.
  assert.equal(prepared.checkpoint.lastCode, 'rolled_back');
  assert.equal(prepared.checkpoint.nextAction, 'none');
});

test('a resource that pre-existed the run is retained, not deleted', async () => {
  const cloudflare = failingZipCloudflare();
  const h = createLifecycleHarness({ cloudflare });
  const manifest = makeManifest('zip_launch');
  preExistingResource({ adapter: cloudflare, manifest, service: 'zip_launch', resourceKey: 'pages_project' });

  const source = await failedZipRun(h, {
    jobId: 'ws5-rollback-reused', clickKey: 'click-0001', approvalId: APPROVAL_IDS.zip, manifest
  });
  // The run reported `reused` for the Pages project: it pre-existed the
  // approved run, so the rollback has no claim on it.
  const reused = h.store.receiptsForApproval(source.review.result.approvalRequest.approvalDigest)
    .find(receipt => receipt.resourceKey === 'pages_project');
  assert.equal(reused.outcome, 'reused');

  const prepared = await h.manager.prepareRollback({
    jobId: 'ws5-rollback-reused', manifest: source.manifest,
    approval: source.review.result.approvalRequest, snapshot: makeSnapshot(),
    rollbackJobId: 'ws5-rollback-reused-job', approvalId: APPROVAL_IDS.rollback
  });
  assert.equal(prepared.noWritesNeeded, true);
  assert.equal(prepared.rollbackPlan.deletions.length, 0);
  assert.equal(prepared.rollbackPlan.retained
    .find(entry => entry.resourceKey === 'pages_project').reasonCode, 'pre_existing');

  const pages = identityFor({ manifest: source.manifest, service: 'zip_launch', resourceKey: 'pages_project' });
  assert.equal(h.cloudflare.holds(pages.idempotencyKey), true,
    'the pre-existing resource is still at the provider');
});

test('a resource the customer already removed needs no destructive write', async () => {
  const h = createLifecycleHarness({ cloudflare: failingZipCloudflare() });
  const source = await failedZipRun(h, {
    jobId: 'ws5-rollback-absent', clickKey: 'click-0001', approvalId: APPROVAL_IDS.zip
  });
  customerDeletesResource(h.cloudflare, 'pages_project');

  const prepared = await h.manager.prepareRollback({
    jobId: 'ws5-rollback-absent', manifest: source.manifest,
    approval: source.review.result.approvalRequest, snapshot: makeSnapshot(),
    rollbackJobId: 'ws5-rollback-absent-job', approvalId: APPROVAL_IDS.rollback
  });
  assert.equal(prepared.noWritesNeeded, true);
  assert.deepEqual(prepared.rollbackPlan.absent, ['pages_project']);
  assert.equal(h.cloudflare.calls.filter(call => call.method === 'remove').length, 0);
});

test('a replaced resource identity keeps the replacement out of scope', async () => {
  const h = createLifecycleHarness({ cloudflare: failingZipCloudflare() });
  const source = await failedZipRun(h, {
    jobId: 'ws5-rollback-drift', clickKey: 'click-0001', approvalId: APPROVAL_IDS.zip
  });
  // The customer deleted the project and created their own with the same name.
  customerReplacesResource(h.cloudflare, 'pages_project');

  const prepared = await h.manager.prepareRollback({
    jobId: 'ws5-rollback-drift', manifest: source.manifest,
    approval: source.review.result.approvalRequest, snapshot: makeSnapshot(),
    rollbackJobId: 'ws5-rollback-drift-job', approvalId: APPROVAL_IDS.rollback
  });
  assert.equal(prepared.noWritesNeeded, true);
  assert.equal(prepared.rollbackPlan.retained
    .find(entry => entry.resourceKey === 'pages_project').reasonCode, 'identity_drift');

  const pages = identityFor({ manifest: source.manifest, service: 'zip_launch', resourceKey: 'pages_project' });
  assert.equal(h.cloudflare.holds(pages.idempotencyKey), true,
    'the customer-made replacement survives');
});

test('the removal target is pre-bound; a replacement between approval and run refuses to delete', async () => {
  const h = createLifecycleHarness({ cloudflare: failingZipCloudflare() });
  const source = await failedZipRun(h, {
    jobId: 'ws5-rollback-target', clickKey: 'click-0001', approvalId: APPROVAL_IDS.zip
  });
  const prepared = await h.manager.prepareRollback({
    jobId: 'ws5-rollback-target', manifest: source.manifest,
    approval: source.review.result.approvalRequest, snapshot: makeSnapshot(),
    rollbackJobId: 'ws5-rollback-target-job', approvalId: APPROVAL_IDS.rollback
  });
  const authorized = await h.manager.authorizeRollback({
    jobId: 'ws5-rollback-target-job', manifest: prepared.rollbackManifest,
    preflight: prepared.preflight, approval: prepared.approvalRequest,
    consent: prepared.consent, expected: h.expected(), baseManifest: source.manifest
  });

  // Between the owner's approval and the dispatch, the customer replaces the
  // project with their own. The rollback must refuse, not delete it.
  customerReplacesResource(h.cloudflare, 'pages_project');
  await throwsCode(h.manager.runRollback({
    jobId: 'ws5-rollback-target-job', manifest: prepared.rollbackManifest,
    preflight: prepared.preflight, approval: prepared.approvalRequest,
    execution: authorized.execution, expected: h.expected(),
    baseManifest: source.manifest, baseApproval: source.review.result.approvalRequest,
    sourceJobId: 'ws5-rollback-target'
  }), 'delete_target_changed');

  const pages = identityFor({ manifest: source.manifest, service: 'zip_launch', resourceKey: 'pages_project' });
  assert.equal(h.cloudflare.holds(pages.idempotencyKey), true,
    'the customer-made replacement survives the refused rollback');
  assert.equal(h.cloudflare.calls.filter(call => call.method === 'remove').length, 0,
    'the adapter was never called with the drifted target');
  const rollbackJob = h.store.readJob('ws5-rollback-target-job');
  assert.equal(rollbackJob.phase, 'uninstalling');
  assert.equal(rollbackJob.lastCode, 'delete_target_changed');
  assert.equal(rollbackJob.nextAction, 'owner_decision');
});

test('one fresh approval starts one rollback execution; repeats and foreign envelopes are refused', async () => {
  const h = createLifecycleHarness({ cloudflare: failingZipCloudflare() });
  const source = await failedZipRun(h, {
    jobId: 'ws5-rollback-once', clickKey: 'click-0001', approvalId: APPROVAL_IDS.zip
  });
  const prepared = await h.manager.prepareRollback({
    jobId: 'ws5-rollback-once', manifest: source.manifest,
    approval: source.review.result.approvalRequest, snapshot: makeSnapshot(),
    rollbackJobId: 'ws5-rollback-once-job', approvalId: APPROVAL_IDS.rollback
  });

  // A foreign approval envelope — however well-formed — was never shown by
  // this rollback's review.
  await throwsCode(h.manager.authorizeRollback({
    jobId: 'ws5-rollback-once-job', manifest: prepared.rollbackManifest,
    preflight: prepared.preflight,
    approval: { approvalId: APPROVAL_IDS.rollbackAlt, approvalDigest: digestOf({ foreign: true }) },
    consent: prepared.consent, expected: h.expected(), baseManifest: source.manifest
  }), 'review_binding_mismatch');

  const authorized = await h.manager.authorizeRollback({
    jobId: 'ws5-rollback-once-job', manifest: prepared.rollbackManifest,
    preflight: prepared.preflight, approval: prepared.approvalRequest,
    consent: prepared.consent, expected: h.expected(), baseManifest: source.manifest
  });
  const consumed = h.store.consumedApprovals().length;

  // A repeated authorize click cannot start a second execution.
  await throwsCode(h.manager.authorizeRollback({
    jobId: 'ws5-rollback-once-job', manifest: prepared.rollbackManifest,
    preflight: prepared.preflight, approval: prepared.approvalRequest,
    consent: prepared.consent, expected: h.expected(), baseManifest: source.manifest
  }), 'rollback_not_applicable');
  assert.equal(h.store.consumedApprovals().length, consumed);
  void authorized;
});

test('concurrent rollback clicks resolve to one completed run', async () => {
  const h = createLifecycleHarness({ cloudflare: failingZipCloudflare() });
  const source = await failedZipRun(h, {
    jobId: 'ws5-rollback-race', clickKey: 'click-0001', approvalId: APPROVAL_IDS.zip
  });
  const prepared = await h.manager.prepareRollback({
    jobId: 'ws5-rollback-race', manifest: source.manifest,
    approval: source.review.result.approvalRequest, snapshot: makeSnapshot(),
    rollbackJobId: 'ws5-rollback-race-job', approvalId: APPROVAL_IDS.rollback
  });
  const authorized = await h.manager.authorizeRollback({
    jobId: 'ws5-rollback-race-job', manifest: prepared.rollbackManifest,
    preflight: prepared.preflight, approval: prepared.approvalRequest,
    consent: prepared.consent, expected: h.expected(), baseManifest: source.manifest
  });
  const input = {
    jobId: 'ws5-rollback-race-job', manifest: prepared.rollbackManifest,
    preflight: prepared.preflight, approval: prepared.approvalRequest,
    execution: authorized.execution, expected: h.expected(),
    baseManifest: source.manifest, baseApproval: source.review.result.approvalRequest,
    sourceJobId: 'ws5-rollback-race'
  };

  const outcomes = await Promise.allSettled([
    h.manager.runRollback(input),
    h.manager.runRollback(input)
  ]);
  const completed = outcomes.filter(outcome => outcome.status === 'fulfilled');
  const refused = outcomes.filter(outcome => outcome.status === 'rejected');
  assert.equal(completed.length, 1);
  assert.equal(refused.length, 1);
  assert.ok(isOrchestrationError(refused[0].reason));
  assert.equal(refused[0].reason.code, 'rollback_not_runnable');
  assert.equal(completed[0].value.checkpoint.phase, 'uninstalled');
  assert.equal(h.cloudflare.calls.filter(call => call.method === 'remove').length, 1,
    'the provider saw the deletion exactly once');
  assert.equal(h.store.readJob('ws5-rollback-race').lastCode, 'rolled_back');
});

test('a retryable delete failure resumes under the same execution and attempt numbering', async () => {
  const cloudflare = failsOnceOnRemove(failingZipCloudflare(),
    'cloudflare.pages.project.delete', { code: 'provider_delete_failed', retryable: true });
  const h = createLifecycleHarness({ cloudflare });
  const source = await failedZipRun(h, {
    jobId: 'ws5-rollback-resume', clickKey: 'click-0001', approvalId: APPROVAL_IDS.zip
  });
  const prepared = await h.manager.prepareRollback({
    jobId: 'ws5-rollback-resume', manifest: source.manifest,
    approval: source.review.result.approvalRequest, snapshot: makeSnapshot(),
    rollbackJobId: 'ws5-rollback-resume-job', approvalId: APPROVAL_IDS.rollback
  });
  const authorized = await h.manager.authorizeRollback({
    jobId: 'ws5-rollback-resume-job', manifest: prepared.rollbackManifest,
    preflight: prepared.preflight, approval: prepared.approvalRequest,
    consent: prepared.consent, expected: h.expected(), baseManifest: source.manifest
  });
  const input = {
    jobId: 'ws5-rollback-resume-job', manifest: prepared.rollbackManifest,
    preflight: prepared.preflight, approval: prepared.approvalRequest,
    execution: authorized.execution, expected: h.expected(),
    baseManifest: source.manifest, baseApproval: source.review.result.approvalRequest,
    sourceJobId: 'ws5-rollback-resume'
  };

  const failed = await h.manager.runRollback(input);
  assert.equal(failed.blocked, 'failed');
  assert.equal(failed.checkpoint.phase, 'failed');
  assert.equal(failed.checkpoint.nextAction, 'resume');
  assert.equal(failed.checkpoint.lastCode, 'provider_delete_failed');

  // The retry is the same reviewed job, the same execution, a new attempt.
  const resumed = await h.manager.runRollback(input);
  assert.equal(resumed.checkpoint.phase, 'uninstalled');

  const receipts = h.store.receiptsForApproval(prepared.approvalRequest.approvalDigest)
    .filter(receipt => receipt.resourceKey === 'pages_project');
  assert.equal(receipts.length, 2);
  assert.deepEqual(receipts.map(receipt => receipt.attempt), [1, 2]);
  assert.equal(receipts[0].outcome, 'failed');
  assert.equal(receipts[1].outcome, 'deleted');
  assert.equal(h.cloudflare.calls.filter(call => call.method === 'remove').length, 2);
  assert.equal(h.store.readJob('ws5-rollback-resume').lastCode, 'rolled_back');
});

test('a rollback that must delete a data-holding resource says so and stays gated', async () => {
  const cloudflare = createMockAdapter('cloudflare', {
    outcomes: {
      'cloudflare.workers.script.upload': [{ code: 'deploy_failed', retryable: false }]
    }
  });
  const h = createLifecycleHarness({ cloudflare });
  const source = await failedFormsRun(h, {
    jobId: 'ws5-rollback-forms', clickKey: 'click-0001', approvalId: APPROVAL_IDS.forms
  });

  const prepared = await h.manager.prepareRollback({
    jobId: 'ws5-rollback-forms', manifest: source.manifest,
    approval: source.review.result.approvalRequest, snapshot: makeSnapshot(),
    rollbackJobId: 'ws5-rollback-forms-job', approvalId: APPROVAL_IDS.rollback
  });

  // The failed run created the customer D1 and the widget; the schema cascades
  // with its database; the Worker and site connection never landed.
  assert.deepEqual([...prepared.rollbackPlan.deletions.map(entry => entry.resourceKey)].sort(),
    ['database', 'turnstile_widget']);
  assert.deepEqual(prepared.rollbackPlan.cascaded.map(entry => entry.resourceKey), ['schema']);
  assert.deepEqual([...prepared.rollbackPlan.untouched].sort(), ['site_connection', 'worker']);
  assert.deepEqual(prepared.dataKeys, ['database'], 'the destructive data fact is explicit');
  assert.equal(prepared.rollbackManifest.facts.deleteData, true,
    'the rollback manifest states the data deletion the owner is approving');
  assert.ok(prepared.review.planPreview.destructive.includes('database'),
    'the review the owner decides on shows the destructive step');

  const authorized = await h.manager.authorizeRollback({
    jobId: 'ws5-rollback-forms-job', manifest: prepared.rollbackManifest,
    preflight: prepared.preflight, approval: prepared.approvalRequest,
    consent: prepared.consent, expected: h.expected(), baseManifest: source.manifest
  });
  const run = await h.manager.runRollback({
    jobId: 'ws5-rollback-forms-job', manifest: prepared.rollbackManifest,
    preflight: prepared.preflight, approval: prepared.approvalRequest,
    execution: authorized.execution, expected: h.expected(),
    baseManifest: source.manifest, baseApproval: source.review.result.approvalRequest,
    sourceJobId: 'ws5-rollback-forms'
  });
  assert.equal(run.checkpoint.phase, 'uninstalled');

  const database = identityFor({ manifest: source.manifest, service: 'forms', resourceKey: 'database' });
  const widget = identityFor({ manifest: source.manifest, service: 'forms', resourceKey: 'turnstile_widget' });
  assert.equal(h.cloudflare.holds(database.idempotencyKey), false, 'the run-created D1 was removed');
  assert.equal(h.cloudflare.holds(widget.idempotencyKey), false, 'the run-created widget was removed');
  const deletes = h.store.receiptsForApproval(prepared.approvalRequest.approvalDigest);
  assert.deepEqual(deletes.map(receipt => receipt.resourceKey).sort(), ['database', 'turnstile_widget']);
});

test('no rollback is planned around an ambiguous provider outcome', async () => {
  const cloudflare = createMockAdapter('cloudflare', {
    outcomes: { 'cloudflare.analytics.site.register': ['unknown'] }
  });
  const h = createLifecycleHarness({ cloudflare });
  const manifest = makeManifest('zip_launch');
  const begin = await h.manager.beginActivation({
    jobId: 'ws5-rollback-ambiguous', manifest, snapshot: makeSnapshot(), clickKey: 'click-0001'
  });
  const consent = await h.consentFor(manifest);
  const review = await h.manager.reviewJob({
    jobId: 'ws5-rollback-ambiguous', manifest, preflight: begin.report,
    approvalId: APPROVAL_IDS.zip, consent
  });
  const authorize = await h.manager.authorizeJob({
    jobId: 'ws5-rollback-ambiguous', manifest, preflight: begin.report,
    approval: review.result.approvalRequest, consent, expected: h.expected()
  });
  const run = await h.manager.runJob({
    jobId: 'ws5-rollback-ambiguous', manifest, preflight: begin.report,
    approval: review.result.approvalRequest,
    execution: authorize.result.execution, expected: h.expected()
  });
  // The run owes a reconciliation, not a rollback.
  assert.equal(run.result.checkpoint.phase, 'reconciling');
  assert.equal(run.result.checkpoint.nextAction, 'reconcile');

  await throwsCode(h.manager.prepareRollback({
    jobId: 'ws5-rollback-ambiguous', manifest,
    approval: review.result.approvalRequest, snapshot: makeSnapshot(),
    rollbackJobId: 'ws5-rollback-ambiguous-job', approvalId: APPROVAL_IDS.rollback
  }), 'rollback_not_applicable');
});

test('classification itself refuses a history with an unresolved ambiguous receipt', async () => {
  const manifest = makeManifest('zip_launch');
  const approval = {
    approvalId: 'ab'.repeat(16),
    approvalDigest: 'cd'.repeat(32),
    manifestDigest: digestOf(manifest),
    decision: 'provision'
  };
  const receipts = appliedReceipts({ manifest, approval });
  const last = receipts.find(receipt => receipt.resourceKey === 'analytics_site');
  // The analytics attempt died ambiguously: nothing about it is known.
  const unknown = receiptEnvelope({
    manifest, approval,
    resourceKey: 'analytics_site', operationId: last.operationId,
    identityDigest: last.identityDigest, idempotencyKey: last.idempotencyKey,
    receiptId: 'ws5-unknown-0001', attempt: 1,
    result: { outcome: 'unknown', provider: null, output: null, error: null },
    startedAt: last.startedAt, finishedAt: last.finishedAt,
    ambiguousReason: 'the provider response was not observed'
  });
  const history = receipts
    .filter(receipt => receipt.resourceKey !== 'analytics_site')
    .concat([unknown]);
  const observe = async () => ({
    found: true,
    provider: { provider: 'cloudflare', resourceId: 'x', resourceName: 'y' },
    output: { digest: 'z'.repeat(64), revision: null },
    error: null
  });
  await throwsCode(classifyFailedRun({ manifest, approval, receipts: history, observe }),
    'reconcile_required_before_rollback');
});

test('rollback eligibility is narrow: live jobs, foreign manifests and expired checkpoints are refused', async () => {
  const h = createLifecycleHarness({});
  // A completed, verified service is not a rollback candidate.
  const manifest = makeManifest('zip_launch');
  const begin = await h.manager.beginActivation({
    jobId: 'ws5-rollback-live', manifest, snapshot: makeSnapshot(), clickKey: 'click-0001'
  });
  const consent = await h.consentFor(manifest);
  const review = await h.manager.reviewJob({
    jobId: 'ws5-rollback-live', manifest, preflight: begin.report,
    approvalId: APPROVAL_IDS.zip, consent
  });
  const authorize = await h.manager.authorizeJob({
    jobId: 'ws5-rollback-live', manifest, preflight: begin.report,
    approval: review.result.approvalRequest, consent, expected: h.expected()
  });
  await h.manager.runJob({
    jobId: 'ws5-rollback-live', manifest, preflight: begin.report,
    approval: review.result.approvalRequest,
    execution: authorize.result.execution, expected: h.expected()
  });
  await h.manager.verifyJob({
    jobId: 'ws5-rollback-live', manifest, preflight: begin.report,
    approval: review.result.approvalRequest
  });
  assert.equal(h.store.readJob('ws5-rollback-live').phase, 'live');
  await throwsCode(h.manager.prepareRollback({
    jobId: 'ws5-rollback-live', manifest,
    approval: review.result.approvalRequest, snapshot: makeSnapshot(),
    rollbackJobId: 'ws5-rollback-live-job', approvalId: APPROVAL_IDS.rollback
  }), 'rollback_not_applicable');

  // A failed run presented with a different manifest or approval than its own
  // checkpoint recorded is refused.
  const failed = createLifecycleHarness({ cloudflare: failingZipCloudflare() });
  const source = await failedZipRun(failed, {
    jobId: 'ws5-rollback-binding', clickKey: 'click-0001', approvalId: APPROVAL_IDS.zip
  });
  await throwsCode(failed.manager.prepareRollback({
    jobId: 'ws5-rollback-binding',
    manifest: makeManifest('zip_launch', { artifact: { ...ARTIFACT, digest: 'b'.repeat(64) } }),
    approval: source.review.result.approvalRequest, snapshot: makeSnapshot(),
    rollbackJobId: 'ws5-rollback-binding-job', approvalId: APPROVAL_IDS.rollback
  }), 'checkpoint_binding_mismatch');

  // Once the failed job's checkpoint expires, rollback defers to a fresh
  // review instead of planning on stale authority.
  for (let index = 0; index < 4000; index += 1) failed.now();
  await throwsCode(failed.manager.prepareRollback({
    jobId: 'ws5-rollback-binding', manifest: source.manifest,
    approval: source.review.result.approvalRequest, snapshot: makeSnapshot(),
    rollbackJobId: 'ws5-rollback-binding-job2', approvalId: APPROVAL_IDS.rollback
  }), 'checkpoint_expired');
});

test('forged rollback material is refused before it can reach an owner screen', async () => {
  const h = createLifecycleHarness({ cloudflare: failingZipCloudflare() });
  const source = await failedZipRun(h, {
    jobId: 'ws5-rollback-forged', clickKey: 'click-0001', approvalId: APPROVAL_IDS.zip
  });
  const prepared = await h.manager.prepareRollback({
    jobId: 'ws5-rollback-forged', manifest: source.manifest,
    approval: source.review.result.approvalRequest, snapshot: makeSnapshot(),
    rollbackJobId: 'ws5-rollback-forged-job', approvalId: APPROVAL_IDS.rollback
  });

  // A classification entry claiming a deletion without the receipt and
  // provider identity that prove it cannot become a plan.
  assert.throws(() => buildRollbackPlan({
    manifest: source.manifest,
    approval: source.review.result.approvalRequest,
    classification: {
      entries: [{
        resourceKey: 'pages_project', action: 'delete', reasonCode: 'created_unmodified',
        sourceReceiptId: null, provider: null
      }]
    }
  }), error => error.code === 'invalid_classification');

  // A tampered plan fails its own digest.
  assert.throws(() => validateRollbackPlan({
    ...prepared.rollbackPlan, order: [...prepared.rollbackPlan.order, 'repository']
  }), error => error.code === 'invalid_rollback_plan');
  assert.throws(() => validateRollbackPlan({ ...prepared.rollbackPlan, v: 2 }),
    error => error.code === 'invalid_rollback_plan');
});
