// WS5 lifecycle — runnable end-to-end demonstration.
//
// Run: node tests/ws5-lifecycle/demo-run.mjs
//
// Walks the owner journeys this workstream exists for, against the truthful
// mock providers (no network, no credentials): concurrent and repeated Add
// clicks resolving to one job; a failed run rolled back with only its own
// creations deleted while a customer's later change survives; an uninstall
// that refuses to destroy customer data before an explicit export; and a
// version-pinned update that stops honestly when the wiring changes under it.
// Every step asserts its honest outcome and the process exits non-zero on the
// first dishonest one.

import {
  APPROVAL_IDS,
  ARTIFACT,
  RESOURCE_PARAMS,
  commit,
  createLifecycleHarness,
  createMockAdapter,
  customerModifiesResource,
  file,
  identityFor,
  makeManifest,
  makeSnapshot,
  makeUninstallManifest
} from './scenario.mjs';
import { formsConsentInputs, mockRegistry } from '../ws4-orchestration/scenario.mjs';
import { assertCheckpointRedacted } from '../../onboarding/ws4-orchestration/index.mjs';
import { manifestDigest } from '../../src/ws2-provisioning/index.mjs';

const record = { passed: 0, failed: 0 };

function check(label, condition, detail = '') {
  if (condition) {
    record.passed += 1;
    console.log('  PASS  ' + label + (detail ? '  [' + detail + ']' : ''));
  } else {
    record.failed += 1;
    console.log('  FAIL  ' + label + (detail ? '  [' + detail + ']' : ''));
    throw new Error('demonstration check failed: ' + label);
  }
}

function phase(label) {
  console.log('\n== ' + label);
}

async function refuse(promise, code, label) {
  try {
    await promise;
    check(label, false, 'expected refusal ' + code);
  } catch (error) {
    check(label, error.code === code, 'refused with ' + error.code);
  }
}

// ------------------------------------------------------------ click idempotency
phase('one Add click is one job, however often it is clicked');
{
  const h = createLifecycleHarness({});
  const manifest = makeManifest('zip_launch');

  const first = await h.manager.beginActivation({
    jobId: 'ws5-demo-clicks', manifest, snapshot: makeSnapshot(), clickKey: 'demo-click-0001'
  });
  check('the first Add click creates the job',
    first.status === 'created' && first.checkpoint.phase === 'preflight_ready',
    'phase ' + first.checkpoint.phase);

  const replay = await h.manager.beginActivation({
    jobId: 'ws5-demo-clicks-other', manifest, snapshot: makeSnapshot(), clickKey: 'demo-click-0001'
  });
  check('a repeated click with the same key returns the same job',
    replay.status === 'existing' && replay.checkpoint.jobId === first.checkpoint.jobId,
    'job ' + replay.checkpoint.jobId);

  // The owner closes the screen; a job that dispatched nothing is cancellable.
  const cancelled = await h.manager.cancelActivation({ jobId: 'ws5-demo-clicks' });
  check('an owner cancel closes a job that dispatched nothing',
    cancelled.status === 'cancelled' && cancelled.checkpoint.phase === 'cancelled');

  const raced = await Promise.allSettled([
    h.manager.beginActivation({
      jobId: 'ws5-demo-clicks-a', manifest, snapshot: makeSnapshot(), clickKey: 'demo-click-0002'
    }),
    h.manager.beginActivation({
      jobId: 'ws5-demo-clicks-b', manifest, snapshot: makeSnapshot(), clickKey: 'demo-click-0003'
    })
  ]);
  const created = raced.filter(outcome => outcome.status === 'fulfilled');
  const refused = raced.filter(outcome => outcome.status === 'rejected');
  check('concurrent clicks with different keys create one job and refuse the loser honestly',
    created.length === 1 && refused.length === 1 && refused[0].reason.code === 'activation_active',
    refused[0].reason.details.existingJobId);
  check('the store holds exactly the jobs the clicks created',
    h.store.snapshot().jobs.length === 2,
    h.store.snapshot().jobs.length + ' jobs');
}

// ------------------------------------------------------------------- rollback
phase('a failed run rolls back exactly what it created — and nothing else');
{
  // First failure shape: the customer changed the created resource after the
  // run failed. The rollback must retain it, not delete it.
  const cloudflare = createMockAdapter('cloudflare', {
    outcomes: {
      'cloudflare.analytics.site.register': [{ code: 'quota_exhausted', retryable: false }]
    }
  });
  const h = createLifecycleHarness({ cloudflare });
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws5-demo-failed';

  const begin = await h.manager.beginActivation({
    jobId, manifest, snapshot: makeSnapshot(), clickKey: 'demo-click-0010'
  });
  const consent = await h.consentFor(manifest);
  const review = await h.manager.reviewJob({
    jobId, manifest, preflight: begin.report, approvalId: APPROVAL_IDS.zip, consent
  });
  const authorize = await h.manager.authorizeJob({
    jobId, manifest, preflight: begin.report,
    approval: review.result.approvalRequest, consent, expected: h.expected()
  });
  const failed = await h.manager.runJob({
    jobId, manifest, preflight: begin.report,
    approval: review.result.approvalRequest,
    execution: authorize.result.execution, expected: h.expected()
  });
  check('the run fails honestly on the optional analytics registration',
    failed.result.checkpoint.phase === 'failed' &&
    failed.result.checkpoint.lastCode === 'quota_exhausted',
    failed.result.checkpoint.lastCode);

  // The customer edited the Pages project through their own Cloudflare access
  // while deciding what to do with the failed run.
  customerModifiesResource(h.cloudflare, 'pages_project');
  const modified = await h.manager.prepareRollback({
    jobId, manifest, approval: review.result.approvalRequest, snapshot: makeSnapshot(),
    rollbackJobId: 'ws5-demo-rollback-modified', approvalId: APPROVAL_IDS.rollback
  });
  check('a customer-modified resource is retained, never deleted',
    modified.noWritesNeeded === true &&
    modified.rollbackPlan.retained.find(entry => entry.resourceKey === 'pages_project')
      .reasonCode === 'modified_after_run',
    'no provider writes needed');
  const pages = identityFor({ manifest, service: 'zip_launch', resourceKey: 'pages_project' });
  check("the customer's change survives untouched",
    h.cloudflare.holds(pages.idempotencyKey) === true &&
    h.cloudflare.calls.filter(call => call.method === 'remove').length === 0);
  check('the failed run stops gating a fresh Add once resolved',
    modified.checkpoint.nextAction === 'none' &&
    h.store.readJob(jobId).lastCode === 'rolled_back',
    'lastCode ' + h.store.readJob(jobId).lastCode);

  // Second failure shape: nobody touched the created resource. The rollback
  // deletes exactly it, under a fresh single-use approval.
  const h2 = createLifecycleHarness({
    cloudflare: createMockAdapter('cloudflare', {
      outcomes: {
        'cloudflare.analytics.site.register': [{ code: 'quota_exhausted', retryable: false }]
      }
    })
  });
  const jobId2 = 'ws5-demo-failed-clean';
  const begin2 = await h2.manager.beginActivation({
    jobId: jobId2, manifest, snapshot: makeSnapshot(), clickKey: 'demo-click-0020'
  });
  const review2 = await h2.manager.reviewJob({
    jobId: jobId2, manifest, preflight: begin2.report,
    approvalId: APPROVAL_IDS.zip, consent: await h2.consentFor(manifest)
  });
  const authorize2 = await h2.manager.authorizeJob({
    jobId: jobId2, manifest, preflight: begin2.report,
    approval: review2.result.approvalRequest, consent: await h2.consentFor(manifest),
    expected: h2.expected()
  });
  await h2.manager.runJob({
    jobId: jobId2, manifest, preflight: begin2.report,
    approval: review2.result.approvalRequest,
    execution: authorize2.result.execution, expected: h2.expected()
  });

  const prepared = await h2.manager.prepareRollback({
    jobId: jobId2, manifest, approval: review2.result.approvalRequest,
    snapshot: makeSnapshot(),
    rollbackJobId: 'ws5-demo-rollback-clean', approvalId: APPROVAL_IDS.rollbackAlt
  });
  check('the rollback plan deletes only the resource the run created',
    prepared.rollbackPlan.deletions.length === 1 &&
    prepared.rollbackPlan.deletions[0].resourceKey === 'pages_project',
    'deletions: ' + prepared.rollbackPlan.deletions.map(entry => entry.resourceKey).join(', '));
  check('the owner review shows the owner-retained repository and files',
    prepared.rollbackPlan.retained.length === 2 &&
    prepared.rollbackManifest.facts.deleteData === false);

  const rollbackAuthorized = await h2.manager.authorizeRollback({
    jobId: 'ws5-demo-rollback-clean', manifest: prepared.rollbackManifest,
    preflight: prepared.preflight, approval: prepared.approvalRequest,
    consent: prepared.consent, expected: h2.expected(), baseManifest: manifest
  });
  await refuse(h2.manager.authorizeRollback({
    jobId: 'ws5-demo-rollback-clean', manifest: prepared.rollbackManifest,
    preflight: prepared.preflight, approval: prepared.approvalRequest,
    consent: prepared.consent, expected: h2.expected(), baseManifest: manifest
  }), 'rollback_not_applicable', 'a repeated authorize click cannot start a second execution');

  const rollback = await h2.manager.runRollback({
    jobId: 'ws5-demo-rollback-clean', manifest: prepared.rollbackManifest,
    preflight: prepared.preflight, approval: prepared.approvalRequest,
    execution: rollbackAuthorized.execution, expected: h2.expected(),
    baseManifest: manifest, baseApproval: review2.result.approvalRequest,
    sourceJobId: jobId2
  });
  check('the rollback completes as an honest uninstall',
    rollback.checkpoint.phase === 'uninstalled',
    'phase ' + rollback.checkpoint.phase);
  const pagesIdentity = identityFor({ manifest, service: 'zip_launch', resourceKey: 'pages_project' });
  const repository = identityFor({ manifest, service: 'zip_launch', resourceKey: 'repository' });
  check('the created Pages project is gone, the owner repository stays',
    h2.cloudflare.holds(pagesIdentity.idempotencyKey) === false &&
    h2.github.holds(repository.idempotencyKey) === true);
  check('the failed job records its resolution without claiming success',
    h2.store.readJob(jobId2).phase === 'failed' &&
    h2.store.readJob(jobId2).lastCode === 'rolled_back' &&
    h2.store.readJob(jobId2).nextAction === 'none');
}

// -------------------------------------------------------------- data export
phase('uninstall refuses to destroy customer data before an export');
{
  const h = createLifecycleHarness({});
  const manifest = makeManifest('forms');
  const jobId = 'ws5-demo-forms';

  const begin = await h.manager.beginActivation({
    jobId, manifest, snapshot: makeSnapshot(), clickKey: 'demo-click-0030'
  });
  const consent = await h.consentFor(manifest, formsConsentInputs());
  const review = await h.manager.reviewJob({
    jobId, manifest, preflight: begin.report, approvalId: APPROVAL_IDS.forms, consent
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
  const verified = await h.manager.verifyJob({
    jobId, manifest, preflight: begin.report, approval: review.result.approvalRequest
  });
  check('the forms service is live',
    verified.result.checkpoint.phase === 'live');

  const uninstall = makeUninstallManifest(manifest, {
    dispositions: {
      turnstile_widget: 'delete', database: 'delete', schema: 'cascade',
      worker: 'delete', site_connection: 'retain'
    },
    facts: { deleteData: false },
    approvalDigest: review.result.approvalRequest.approvalDigest
  });
  const uninstallJobId = 'ws5-demo-uninstall';
  const uninstallBegin = await h.manager.beginActivation({
    jobId: uninstallJobId, manifest: uninstall,
    snapshot: makeSnapshot(), clickKey: 'demo-click-0031'
  });
  const uninstallConsent = await h.consentFor(uninstall, formsConsentInputs());
  const uninstallReview = await h.manager.reviewJob({
    jobId: uninstallJobId, manifest: uninstall, preflight: uninstallBegin.report,
    approvalId: APPROVAL_IDS.uninstall, consent: uninstallConsent, baseManifest: manifest
  });
  check('the uninstall review names the destructive data disposal',
    uninstallReview.exportObligation.destructive === true &&
    uninstallReview.exportObligation.resourceKeys.includes('database'),
    'data resources: ' + uninstallReview.exportObligation.resourceKeys.join(', '));

  await refuse(h.manager.authorizeJob({
    jobId: uninstallJobId, manifest: uninstall, preflight: uninstallBegin.report,
    approval: uninstallReview.result.approvalRequest, consent: uninstallConsent,
    expected: h.expected(), baseManifest: manifest
  }), 'export_or_acknowledgement_required',
  'authorization is refused until the owner exports or acknowledges data deletion');

  const exported = await h.manager.runExport({
    manifest: uninstall, baseManifest: manifest, resourceKeys: ['database']
  });
  check('the owner exports their own data first',
    exported.record.resourceKeys.includes('database') &&
    exported.record.delivery === 'Downloaded from your own provider account',
    'digest ' + exported.record.digest.slice(0, 8) + '…');

  const uninstallAuthorize = await h.manager.authorizeJob({
    jobId: uninstallJobId, manifest: uninstall, preflight: uninstallBegin.report,
    approval: uninstallReview.result.approvalRequest, consent: uninstallConsent,
    expected: h.expected(), baseManifest: manifest
  });
  const uninstallRun = await h.manager.runJob({
    jobId: uninstallJobId, manifest: uninstall, preflight: uninstallBegin.report,
    approval: uninstallReview.result.approvalRequest,
    execution: uninstallAuthorize.result.execution, expected: h.expected(),
    baseManifest: manifest, baseApproval: review.result.approvalRequest
  });
  check('the export satisfies the gate and the uninstall completes',
    uninstallRun.result.checkpoint.phase === 'uninstalled');

  const receipts = h.store.receiptsForApproval(uninstallReview.result.approvalRequest.approvalDigest);
  check('only the approved deletions were dispatched',
    receipts.length === 3 && receipts.every(receipt => receipt.outcome === 'deleted') &&
    receipts.every(receipt => receipt.resourceKey !== 'site_connection'),
    receipts.map(receipt => receipt.resourceKey).sort().join(', '));
  check('the persisted checkpoints are redacted',
    h.store.snapshot().jobs.every(job => assertCheckpointRedacted(job) === true));
}

// ------------------------------------------------------------ version pinning
phase('an update is pinned to the exact world the owner approved');
{
  const h = createLifecycleHarness({});
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws5-demo-update-base';

  const begin = await h.manager.beginActivation({
    jobId, manifest, snapshot: makeSnapshot(), clickKey: 'demo-click-0040'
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
  await h.manager.verifyJob({
    jobId, manifest, preflight: begin.report, approval: review.result.approvalRequest
  });
  check('the base service is verified live', h.store.readJob(jobId).phase === 'live');

  const update = makeManifest('zip_launch', {
    kind: 'update',
    base: {
      manifestDigest: manifestDigest(manifest),
      artifactDigest: ARTIFACT.digest,
      approvalDigest: review.result.approvalRequest.approvalDigest,
      revision: 'rev-1'
    },
    artifact: { ...ARTIFACT, digest: 'b'.repeat(64) },
    resources: {
      ...RESOURCE_PARAMS.zip_launch,
      files: commit('Update Willow Studio', [file('public/index.html', '9')])
    }
  });
  const updateJobId = 'ws5-demo-update';
  const updateBegin = await h.manager.beginActivation({
    jobId: updateJobId, manifest: update, snapshot: makeSnapshot(), clickKey: 'demo-click-0041'
  });
  const updateConsent = await h.consentFor(update);
  const updateReview = await h.manager.reviewJob({
    jobId: updateJobId, manifest: update, preflight: updateBegin.report,
    approvalId: APPROVAL_IDS.update, consent: updateConsent,
    baseManifest: manifest, baseApproval: review.result.approvalRequest,
    currentManifest: manifest
  });
  check('the safe update review touches only the changed files',
    updateReview.updateTouches.length === 1 && updateReview.updateTouches[0] === 'files');

  const updateAuthorize = await h.manager.authorizeJob({
    jobId: updateJobId, manifest: update, preflight: updateBegin.report,
    approval: updateReview.result.approvalRequest, consent: updateConsent,
    expected: h.expected(), baseManifest: manifest,
    baseApproval: review.result.approvalRequest, currentManifest: manifest
  });
  const pin = h.manager.versionLedger.pinFor(updateAuthorize.result.execution.executionId);
  check('the approved execution is pinned to the exact catalogue, engine and adapters',
    Boolean(pin) && pin.decision === 'update' && pin.artifactDigest === 'b'.repeat(64),
    'pin ' + (pin ? pin.pinDigest.slice(0, 8) + '…' : 'missing'));

  // The server is redeployed with different adapter builds mid-flight.
  h.swapRegistry(mockRegistry({
    github: createMockAdapter('github', { id: 'mock-github-v2' }),
    cloudflare: createMockAdapter('cloudflare', { id: 'mock-cloudflare-v2' })
  }));
  const callsBefore = h.github.calls.length + h.cloudflare.calls.length;
  await refuse(h.manager.runJob({
    jobId: updateJobId, manifest: update, preflight: updateBegin.report,
    approval: updateReview.result.approvalRequest,
    execution: updateAuthorize.result.execution, expected: h.expected(),
    baseManifest: manifest, baseApproval: review.result.approvalRequest,
    currentManifest: manifest
  }), 'version_drift', 'a drifted wiring stops the run before any dispatch');
  check('nothing was dispatched under the drifted wiring',
    h.github.calls.length + h.cloudflare.calls.length === callsBefore);

  // The wiring is restored to what the owner approved; the same execution
  // runs to a verified live update.
  h.swapRegistry(mockRegistry({ github: h.github, cloudflare: h.cloudflare }));
  const run = await h.manager.runJob({
    jobId: updateJobId, manifest: update, preflight: updateBegin.report,
    approval: updateReview.result.approvalRequest,
    execution: updateAuthorize.result.execution, expected: h.expected(),
    baseManifest: manifest, baseApproval: review.result.approvalRequest,
    currentManifest: manifest
  });
  const updateVerified = await h.manager.verifyJob({
    jobId: updateJobId, manifest: update, preflight: updateBegin.report,
    approval: updateReview.result.approvalRequest,
    baseManifest: manifest, baseApproval: review.result.approvalRequest,
    currentManifest: manifest
  });
  check('the restored wiring completes the reviewed update',
    run.result.checkpoint.phase === 'pending_deployment' &&
    updateVerified.result.verified === true &&
    updateVerified.result.checkpoint.phase === 'live',
    'dispatched ' + run.result.dispatched.join(', '));
}

console.log('\nWS5 lifecycle demonstration: ' + record.passed + ' passed, ' + record.failed + ' failed');
if (record.failed > 0) process.exitCode = 1;
