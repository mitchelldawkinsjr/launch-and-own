// WS4 orchestration — runnable end-to-end demonstration.
//
// Run: node tests/ws4-orchestration/demo-run.mjs
//
// Drives the shared provisioning job engine through the owner journeys the
// workstream exists for, against the truthful mock providers (no network, no
// credentials): a full provision to live, a crash and resume that proves
// terminal resources are never re-dispatched, an ambiguous provider response
// reconciled through observation, a replay refusal, and an uninstall that
// deletes only the approved dispositions. Every step asserts its honest
// outcome and the process exits non-zero on the first dishonest one.
//
// Every engine call is awaited (the engine persists through the injected
// store), and every authorization presents the exact approval envelope the
// job's recorded review built — the same envelope the owner decided on.

import {
  assertCheckpointRedacted
} from '../../onboarding/ws4-orchestration/index.mjs';
import {
  APPROVAL_IDS,
  JOB_IDS,
  createEngineHarness,
  createMockAdapter,
  formsConsentInputs
} from './scenario.mjs';
import {
  makeManifest,
  makeSnapshot,
  makeUninstallManifest
} from '../fixtures/ws2-provisioning/scenario.mjs';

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

// ---------------------------------------------------------------- full run
phase('a zip launch job runs the common phases to live');
{
  const h = createEngineHarness({});
  const manifest = makeManifest('zip_launch');
  const jobId = JOB_IDS.zip;

  const pre = await h.engine.preflightJob({ jobId, manifest, snapshot: makeSnapshot() });
  check('preflight is ready and the job seeds at preflight_ready',
    pre.report.status === 'ready' && pre.checkpoint.phase === 'preflight_ready',
    'phase ' + pre.checkpoint.phase);

  const consent = h.consentFor(manifest);
  const review = await h.engine.reviewJob({
    jobId, manifest, preflight: pre.report, approvalId: APPROVAL_IDS.zip, consent
  });
  check('review records the plan, consent and the exact envelope it built',
    review.checkpoint.planDigest === review.plan.planDigest &&
    review.checkpoint.consentDigests.scope === consent.records.scope.digest &&
    review.checkpoint.reviewApprovalId === APPROVAL_IDS.zip &&
    review.checkpoint.reviewApprovalDigest === review.approvalRequest.approvalDigest,
    review.checkpoint.phase);

  // The owner decision is accepted only as the envelope the review built.
  const approval = review.approvalRequest;
  const auth = await h.engine.authorizeJob({
    jobId, manifest, preflight: pre.report, approval, consent, expected: h.expected()
  });
  check('authorization binds the plan to the execution before consuming the approval',
    auth.binding.planDigest === review.plan.planDigest &&
    auth.checkpoint.executionId === auth.execution.executionId,
    auth.checkpoint.phase);

  const run = await h.engine.runJob({
    jobId, manifest, preflight: pre.report, approval,
    execution: auth.execution, expected: h.expected()
  });
  const receipts = h.store.receiptsForApproval(approval.approvalDigest);
  check('dispatch records one applied receipt per plan step',
    run.checkpoint.phase === 'pending_deployment' &&
    receipts.length === 4 && receipts.every(receipt => receipt.outcome === 'applied'),
    'dispatched ' + run.dispatched.join(', '));

  const verified = await h.engine.verifyJob({
    jobId, manifest, preflight: pre.report, approval
  });
  check('verification observes every resource before live',
    verified.verified === true && verified.checkpoint.phase === 'live',
    'observations ' + verified.observations.length);

  const stored = h.store.readJob(jobId);
  check('the persisted checkpoint is redacted',
    assertCheckpointRedacted(stored) === true &&
    !JSON.stringify(stored).includes('expectedHeadOid'),
    'phase ' + stored.phase + ', next ' + stored.nextAction);
}

// -------------------------------------------------------- crash and resume
phase('a crash mid-run resumes without re-dispatching terminal resources');
{
  const h = createEngineHarness({});
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-demo-crash-resume';
  const pre = await h.engine.preflightJob({ jobId, manifest, snapshot: makeSnapshot() });
  const consent = h.consentFor(manifest);
  const review = await h.engine.reviewJob({
    jobId, manifest, preflight: pre.report, approvalId: APPROVAL_IDS.alt, consent
  });
  const approval = review.approvalRequest;
  const auth = await h.engine.authorizeJob({
    jobId, manifest, preflight: pre.report, approval, consent, expected: h.expected()
  });

  const stopped = await h.engine.runJob({
    jobId, manifest, preflight: pre.report, approval,
    execution: auth.execution, expected: h.expected(), stopAfter: 2
  });
  check('the job stops mid-flight owing the rest of the plan',
    stopped.stopped === true && stopped.checkpoint.nextAction === 'resume',
    'dispatched ' + stopped.dispatched.join(', '));

  const resumed = await h.engine.resumeJob({
    jobId, manifest, preflight: pre.report, approval,
    execution: auth.execution, expected: h.expected()
  });
  const githubApplies = h.github.calls.filter(call => call.method === 'apply').length;
  check('resume finishes the plan and never re-dispatches terminal steps',
    resumed.checkpoint.phase === 'pending_deployment' && githubApplies === 2,
    'github applies ' + githubApplies + ', resumed ' + resumed.dispatched.join(', '));

  const receipts = h.store.receiptsForApproval(approval.approvalDigest);
  check('every resource has exactly one receipt with attempt 1',
    receipts.length === 4 && receipts.every(receipt => receipt.attempt === 1),
    'receipts ' + receipts.length);

  const verified = await h.engine.verifyJob({ jobId, manifest, preflight: pre.report, approval });
  check('the resumed job verifies live', verified.verified === true, verified.checkpoint.phase);
}

// -------------------------------------------- ambiguity, reconcile, resume
phase('an ambiguous provider response is reconciled by observation, not guesswork');
{
  const h = createEngineHarness({
    cloudflare: createMockAdapter('cloudflare', {
      outcomes: { 'cloudflare.pages.project.create': ['unknown', 'applied'] }
    })
  });
  const manifest = makeManifest('zip_launch');
  const jobId = 'ws4-demo-ambiguous';
  const pre = await h.engine.preflightJob({ jobId, manifest, snapshot: makeSnapshot() });
  const consent = h.consentFor(manifest);
  const review = await h.engine.reviewJob({
    jobId, manifest, preflight: pre.report, approvalId: APPROVAL_IDS.zip, consent
  });
  const approval = review.approvalRequest;
  const auth = await h.engine.authorizeJob({
    jobId, manifest, preflight: pre.report, approval, consent, expected: h.expected()
  });

  const blocked = await h.engine.runJob({
    jobId, manifest, preflight: pre.report, approval,
    execution: auth.execution, expected: h.expected()
  });
  const ambiguous = h.store.receiptsForApproval(approval.approvalDigest)
    .find(receipt => receipt.resourceKey === 'pages_project');
  check('the timeout is recorded unknown and blocks every further write',
    blocked.blocked === 'reconciling' &&
    ambiguous.outcome === 'unknown' && ambiguous.reconcile.required === true,
    'phase ' + blocked.checkpoint.phase);

  await refuse(h.engine.runJob({
    jobId, manifest, preflight: pre.report, approval,
    execution: auth.execution, expected: h.expected()
  }), 'reconcile_required', 'a further write is refused until the outcome is known');

  const reconciled = await h.engine.reconcileJob({
    jobId, manifest, preflight: pre.report, approval
  });
  const resolved = h.store.receiptsForApproval(approval.approvalDigest)
    .find(receipt => receipt.resourceKey === 'pages_project');
  check('observation proves the write did not land and resolves the receipt in place',
    reconciled.resolved.includes('pages_project') &&
    resolved.outcome === 'failed' &&
    resolved.error.code === 'provider_write_absent' && resolved.attempt === 1,
    'resolved ' + reconciled.resolved.join(', '));

  const resumed = await h.engine.resumeJob({
    jobId, manifest, preflight: pre.report, approval,
    execution: auth.execution, expected: h.expected()
  });
  const pagesReceipts = h.store.receiptsForApproval(approval.approvalDigest)
    .filter(receipt => receipt.resourceKey === 'pages_project');
  check('the retry is a new attempt that lands and the job finishes',
    resumed.checkpoint.phase === 'pending_deployment' &&
    pagesReceipts.length === 2 &&
    pagesReceipts.some(receipt => receipt.attempt === 2 && receipt.outcome === 'applied'),
    'attempts ' + pagesReceipts.map(receipt => receipt.attempt).join(','));

  const verified = await h.engine.verifyJob({ jobId, manifest, preflight: pre.report, approval });
  check('the reconciled job verifies live', verified.verified === true, verified.checkpoint.phase);
}

// ------------------------------------------------------------ replay refusal
phase('one approval cannot start a second execution');
{
  const h = createEngineHarness({});
  const manifest = makeManifest('zip_launch');
  const first = 'ws4-demo-replay-a';
  const pre = await h.engine.preflightJob({ jobId: first, manifest, snapshot: makeSnapshot() });
  const consent = h.consentFor(manifest);
  const review = await h.engine.reviewJob({
    jobId: first, manifest, preflight: pre.report, approvalId: APPROVAL_IDS.zip, consent
  });
  const approval = review.approvalRequest;
  const auth = await h.engine.authorizeJob({
    jobId: first, manifest, preflight: pre.report, approval, consent, expected: h.expected()
  });

  const second = 'ws4-demo-replay-b';
  const pre2 = await h.engine.preflightJob({ jobId: second, manifest, snapshot: makeSnapshot() });
  const review2 = await h.engine.reviewJob({
    jobId: second, manifest, preflight: pre2.report, approvalId: APPROVAL_IDS.zip, consent
  });
  // The second job reviews the same decision, but its review built its own
  // envelope: the first job's envelope was never shown to this owner.
  await refuse(h.engine.authorizeJob({
    jobId: second, manifest, preflight: pre2.report, approval, consent, expected: h.expected()
  }), 'review_binding_mismatch', 'the replayed envelope is not the one this review built');
  check('the refusal is recorded on the second job and nothing was consumed',
    h.store.readJob(second).lastCode === 'review_binding_mismatch' &&
    h.store.readJob(second).approvalDigest === null,
    'phase ' + h.store.readJob(second).phase);
  void review2;

  const run = await h.engine.runJob({
    jobId: first, manifest, preflight: pre.report, approval,
    execution: auth.execution, expected: h.expected()
  });
  check('the first job still runs under its own execution',
    run.checkpoint.phase === 'pending_deployment', run.dispatched.join(', '));
}

// ----------------------------------------------------- reviewed-cost service
phase('a reviewed-cost service runs the same path with its cost consent');
{
  const h = createEngineHarness({});
  const manifest = makeManifest('forms');
  const jobId = JOB_IDS.forms;
  const pre = await h.engine.preflightJob({ jobId, manifest, snapshot: makeSnapshot() });
  const consent = h.consentFor(manifest, {
    ...formsConsentInputs(), costAcknowledgement: true, privacyAcknowledgement: true
  });
  const review = await h.engine.reviewJob({
    jobId, manifest, preflight: pre.report, approvalId: APPROVAL_IDS.forms, consent
  });
  const approval = review.approvalRequest;
  const auth = await h.engine.authorizeJob({
    jobId, manifest, preflight: pre.report, approval, consent, expected: h.expected()
  });
  const run = await h.engine.runJob({
    jobId, manifest, preflight: pre.report, approval,
    execution: auth.execution, expected: h.expected()
  });
  const verified = await h.engine.verifyJob({
    jobId, manifest, preflight: pre.report, approval
  });
  check('the forms service provisions all five writes and verifies live',
    run.checkpoint.phase === 'pending_deployment' &&
    verified.verified === true &&
    h.store.receiptsForApproval(approval.approvalDigest).length === 5,
    'phase ' + verified.checkpoint.phase);
}

// ---------------------------------------------------------------- uninstall
phase('an uninstall deletes only the approved dispositions, in reverse order');
{
  const h = createEngineHarness({});
  const base = makeManifest('zip_launch');
  const baseJob = 'ws4-demo-uninstall-base';
  const basePre = await h.engine.preflightJob({
    jobId: baseJob, manifest: base, snapshot: makeSnapshot()
  });
  const baseConsent = h.consentFor(base);
  const baseReview = await h.engine.reviewJob({
    jobId: baseJob, manifest: base, preflight: basePre.report,
    approvalId: APPROVAL_IDS.zip, consent: baseConsent
  });
  const baseApproval = baseReview.approvalRequest;
  const baseAuth = await h.engine.authorizeJob({
    jobId: baseJob, manifest: base, preflight: basePre.report,
    approval: baseApproval, consent: baseConsent, expected: h.expected()
  });
  await h.engine.runJob({
    jobId: baseJob, manifest: base, preflight: basePre.report,
    approval: baseApproval, execution: baseAuth.execution, expected: h.expected()
  });
  await h.engine.verifyJob({
    jobId: baseJob, manifest: base, preflight: basePre.report, approval: baseApproval
  });

  const uninstall = makeUninstallManifest(base, {
    dispositions: {
      repository: 'retain', files: 'retain',
      pages_project: 'delete', analytics_site: 'delete'
    },
    approvalDigest: baseApproval.approvalDigest
  });
  const jobId = JOB_IDS.uninstall;
  const pre = await h.engine.preflightJob({ jobId, manifest: uninstall, snapshot: makeSnapshot() });
  const consent = h.consentFor(uninstall);
  const review = await h.engine.reviewJob({
    jobId, manifest: uninstall, preflight: pre.report,
    approvalId: APPROVAL_IDS.uninstall, consent, baseManifest: base
  });
  check('the uninstall plan reviews exactly the two deletions and the retained facts',
    review.plan.steps.length === 2 &&
    review.plan.steps.every(step => step.destructive === true) &&
    [...review.plan.retained].join(',') === 'files,repository',
    'steps ' + review.plan.steps.map(step => step.resourceKey).join(', '));

  const approval = review.approvalRequest;
  const auth = await h.engine.authorizeJob({
    jobId, manifest: uninstall, preflight: pre.report, approval, consent,
    expected: h.expected(), baseManifest: base
  });
  const run = await h.engine.runJob({
    jobId, manifest: uninstall, preflight: pre.report, approval,
    execution: auth.execution, expected: h.expected(),
    baseManifest: base, baseApproval
  });
  const cfRemoves = h.cloudflare.calls.filter(call => call.method === 'remove').length;
  const receipts = h.store.receiptsForApproval(approval.approvalDigest);
  check('only the approved deletions reached the provider and the job ends uninstalled',
    run.checkpoint.phase === 'uninstalled' &&
    cfRemoves === 2 &&
    h.github.calls.filter(call => call.method === 'remove').length === 0 &&
    receipts.every(receipt => receipt.outcome === 'deleted'),
    'removed ' + run.dispatched.join(', '));
}

// ------------------------------------------------------------------ summary
console.log('\nWS4 orchestration demonstration: ' +
  record.passed + ' checks passed, ' + record.failed + ' failed.');
if (record.failed > 0) process.exitCode = 1;
