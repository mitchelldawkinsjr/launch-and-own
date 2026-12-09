// WS9: update through the shared manifest and lifecycle contracts.
//
// The assistant's redeployment is a new pinned upstream revision: a new
// manifest that builds on the current one, planned by the shared update
// contract, executed through the same typed adapters, and verified with the
// update-phase receipt chain — unchanged resources carry their verified base
// state forward under the approval that created them, and an attempt outside
// the changed set invalidates the chain. Only a deployed revision that
// matches the newly approved pin reports `live` again, and uninstalling after
// an update uses the recorded history instead of deleting twice.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildApprovalRequest, buildUpdatePlan, digestOf, verifyReceiptChain } from '../../src/ws2-provisioning/index.mjs';
import {
  reconcileAssistantAttempt,
  runAssistantProvisioning,
  runAssistantUninstall,
  runAssistantUpdate,
  verifyAssistantUpdate
} from '../../assistant/provisioning/run.mjs';
import {
  assistantFacts,
  assistantManifestDigest,
  assistantPlan,
  buildAssistantManifest,
  buildAssistantReview,
  buildAssistantUpdate
} from '../../assistant/provisioning/contract.mjs';
import {
  APPROVAL_IDS, NOW, UPSTREAM_SHA, UPSTREAM_SHA_2, createAdapters,
  makeAssistantManifest, makeAssistantUpdate, preflightFor, provenanceFor, reviewFor, updateDeployment
} from './scenario.mjs';

const MANUAL_STEPS = ['assistant-access-application', 'assistant-github-app'];

async function rejectsCode(promise, code) {
  await assert.rejects(promise, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

async function provisioned({ adapters = createAdapters() } = {}) {
  const manifest = makeAssistantManifest();
  const review = reviewFor(manifest);
  const run = await runAssistantProvisioning({
    manifest, approval: review.approval, preflight: review.preflight, adapters, now: NOW + 2
  });
  assert.equal(run.lifecycle, 'pending_deployment');
  return { manifest, review, adapters, run };
}

test('an update is a new pinned revision of the same resources', async () => {
  const { manifest, review } = await provisioned();
  const { manifest: update, review: updateReview } = makeAssistantUpdate(manifest, review.approval);

  assert.equal(update.kind, 'update');
  assert.notEqual(assistantManifestDigest(update), assistantManifestDigest(manifest));
  assert.equal(update.base.manifestDigest, assistantManifestDigest(manifest));
  assert.equal(update.base.approvalDigest, review.approval.approvalDigest);

  // The shared plan owns the change set: only the Worker's pinned source moved.
  const plan = buildUpdatePlan({
    currentManifest: manifest, nextManifest: update, currentApproval: review.approval
  });
  assert.deepEqual(plan.changed, ['worker']);
  assert.deepEqual(plan.order, ['worker']);
  assert.equal(plan.artifactChanged, false);

  // Identities are stable: the update reuses the logical resource, it never
  // creates a second provider object.
  const baseSteps = Object.fromEntries(assistantPlan({ manifest }).steps
    .map(step => [step.resourceKey, step]));
  const updateSteps = Object.fromEntries(assistantPlan({ manifest: update }).steps
    .map(step => [step.resourceKey, step]));
  for (const key of ['repository', 'database', 'worker']) {
    assert.equal(updateSteps[key].identity.identityDigest, baseSteps[key].identity.identityDigest);
    assert.equal(updateSteps[key].identity.providerName, baseSteps[key].identity.providerName);
  }

  // The review shows the exact mutation, what it builds on, and nothing else.
  assert.equal(updateReview.ownerSummary.resources.length, 1);
  assert.equal(updateReview.ownerSummary.resources[0].resourceKey, 'worker');
  assert.equal(updateReview.ownerSummary.resources[0].action, 'cloudflare.workers.script.upload');
  assert.deepEqual(updateReview.ownerSummary.unchanged, ['database', 'repository']);
  assert.equal(updateReview.ownerSummary.source.upstreamSha, UPSTREAM_SHA_2);
  assert.equal(updateReview.ownerSummary.base.revision, 'rev-1');
  assert.equal(updateReview.ownerSummary.base.manifestDigest, assistantManifestDigest(manifest));
  assert.equal(updateReview.plan.kind, 'update-plan');

  // The upstream pin is bound to the manifest the approval digests.
  const worker = update.resources.find(entry => entry.key === 'worker');
  assert.equal(worker.params.sourceSha256, updateReview.ownerSummary.source.sourceSha256);
  assert.notEqual(worker.params.sourceSha256,
    update.resources.length && provenanceFor(UPSTREAM_SHA).sourceSha256);
});

test('an update that changes nothing is refused', async () => {
  const { manifest, review, adapters, run } = await provisioned();
  // The pinned revision is the only thing an update may change; re-pinning the
  // same revision is not an update. The shared plan refuses it at review time,
  // so no approval envelope for an empty change set can exist.
  const baseWorker = manifest.resources.find(entry => entry.key === 'worker');
  const same = buildAssistantUpdate({
    base: manifest, baseApproval: review.approval, upstreamSha: UPSTREAM_SHA
  });
  const sameWorker = same.resources.find(entry => entry.key === 'worker');
  assert.deepEqual(sameWorker.params, baseWorker.params);
  assert.throws(() => makeAssistantUpdate(manifest, review.approval, {
    upstreamSha: UPSTREAM_SHA
  }), error => {
    assert.equal(error.code, 'no_change', 'expected no_change, got ' + error.code);
    return true;
  });

  // Defence in depth: a hand-crafted approval for the empty change set still
  // meets the shared plan inside the runner and is refused before any write.
  const preflight = preflightFor(same, { now: NOW + 9 });
  const handCrafted = buildApprovalRequest({
    manifest: same,
    preflight,
    approvalId: APPROVAL_IDS.update,
    issuedAt: NOW + 9,
    expiresAt: NOW + 609,
    baseManifest: manifest
  });
  await rejectsCode(runAssistantUpdate({
    baseManifest: manifest, baseApproval: review.approval,
    manifest: same, approval: handCrafted, preflight,
    adapters, receipts: run.receipts, now: NOW + 9
  }), 'no_change');
});

test('an update writes only the changed resource and is not live until verified', async () => {
  const { manifest, review, adapters, run } = await provisioned();
  const { manifest: update, review: updateReview } = makeAssistantUpdate(manifest, review.approval);
  const githubCalls = adapters.mocks.github.calls.length;
  const cloudflareCalls = adapters.mocks.cloudflare.calls.length;

  const result = await runAssistantUpdate({
    baseManifest: manifest, baseApproval: review.approval,
    manifest: update, approval: updateReview.approval, preflight: updateReview.preflight,
    adapters, receipts: run.receipts, now: NOW + 9
  });

  assert.equal(result.lifecycle, 'pending_deployment');
  assert.deepEqual(result.nextActions, [{ action: 'verify-source' }]);
  assert.deepEqual(result.writes.map(write => write.resourceKey), ['worker']);
  assert.deepEqual(result.writes.map(write => write.outcome), ['applied']);
  assert.deepEqual(result.receipts.at(-1).provider, run.receipts.at(-1).provider);
  assert.equal(adapters.mocks.github.calls.length, githubCalls, 'no GitHub write is repeated');
  assert.equal(adapters.mocks.cloudflare.calls.length, cloudflareCalls + 1);

  // Unchanged resources carry their verified base state forward.
  assert.equal(result.resources.repository.state, 'applied');
  assert.equal(result.resources.repository.carriedForward, true);
  assert.equal(result.resources.database.state, 'applied');
  assert.equal(result.resources.database.carriedForward, true);

  // A repeated run resumes from its receipts and writes nothing again.
  const repeated = await runAssistantUpdate({
    baseManifest: manifest, baseApproval: review.approval,
    manifest: update, approval: updateReview.approval, preflight: updateReview.preflight,
    adapters, receipts: result.receipts, now: NOW + 10
  });
  assert.equal(repeated.lifecycle, 'pending_deployment');
  assert.equal(repeated.writes.length, 0);
  assert.equal(adapters.mocks.cloudflare.calls.length, cloudflareCalls + 1);
});

test('only a deployed revision that matches the new pin reports live again', async () => {
  const { manifest, review, adapters, run } = await provisioned();
  const { manifest: update, review: updateReview } = makeAssistantUpdate(manifest, review.approval);
  const result = await runAssistantUpdate({
    baseManifest: manifest, baseApproval: review.approval,
    manifest: update, approval: updateReview.approval, preflight: updateReview.preflight,
    adapters, receipts: run.receipts, now: NOW + 9
  });
  const shared = {
    manifest: update, approval: updateReview.approval, preflight: updateReview.preflight,
    baseManifest: manifest, baseApproval: review.approval, receipts: result.receipts
  };

  // The upload receipt alone cannot prove what is serving traffic.
  const stale = verifyAssistantUpdate({
    ...shared, now: NOW + 10, manualStepsConfirmed: MANUAL_STEPS,
    selfCheck: { ok: true }, deployedSource: provenanceFor(UPSTREAM_SHA)
  });
  assert.equal(stale.lifecycle, 'pending_deployment');
  assert.equal(stale.sourceVerified, false);
  assert.equal(stale.sourceError, 'upstream_not_pinned');
  assert.deepEqual(stale.nextActions, [{ action: 'verify-source' }]);

  const unconfirmed = verifyAssistantUpdate({ ...shared, now: NOW + 10 });
  assert.equal(unconfirmed.lifecycle, 'pending_deployment');
  assert.deepEqual(unconfirmed.missingManualSteps, MANUAL_STEPS);

  const evidence = updateDeployment(result, UPSTREAM_SHA_2);
  for (const observed of [
    { ...evidence, accountId: '0'.repeat(32) },
    { ...evidence, workerId: 'different-worker' },
    { ...evidence, artifactDigest: run.receipts.at(-1).output.digest }
  ]) {
    const mismatch = verifyAssistantUpdate({
      ...shared, now: NOW + 10, manualStepsConfirmed: MANUAL_STEPS,
      selfCheck: { ok: true }, deployedSource: observed
    });
    assert.equal(mismatch.lifecycle, 'pending_deployment');
    assert.equal(mismatch.sourceError, 'deployment_evidence_mismatch');
  }

  const live = verifyAssistantUpdate({
    ...shared, now: NOW + 10, manualStepsConfirmed: MANUAL_STEPS,
    selfCheck: { ok: true }, deployedSource: evidence
  });
  assert.equal(live.lifecycle, 'live');
  assert.equal(live.sourceVerified, true);
  assert.equal(live.summary.ownerObservable, true);
});

test('a provider failure mid-update stops the run and resumes', async () => {
  const { manifest, review, run } = await provisioned();
  const { manifest: update, review: updateReview } = makeAssistantUpdate(manifest, review.approval);
  const failing = createAdapters({
    outcomes: { 'cloudflare.workers.script.upload': [{ code: 'script_too_large', retryable: true }] }
  });

  const failed = await runAssistantUpdate({
    baseManifest: manifest, baseApproval: review.approval,
    manifest: update, approval: updateReview.approval, preflight: updateReview.preflight,
    adapters: failing, receipts: run.receipts, now: NOW + 9
  });
  assert.equal(failed.lifecycle, 'failed');
  assert.deepEqual(failed.nextActions, [{ action: 'resume', resourceKey: 'worker' }]);
  assert.equal(failed.receipts.at(-1).outcome, 'failed');
  assert.equal(failed.receipts.at(-1).error.code, 'script_too_large');

  // The scripted outcome list repeats its last value, so a retry against a
  // healthy provider succeeds — which is exactly what resume means.
  const healthy = createAdapters();
  const resumed = await runAssistantUpdate({
    baseManifest: manifest, baseApproval: review.approval,
    manifest: update, approval: updateReview.approval, preflight: updateReview.preflight,
    adapters: healthy, receipts: failed.receipts, now: NOW + 10
  });
  assert.equal(resumed.lifecycle, 'pending_deployment');
  assert.deepEqual(resumed.writes.map(write => write.resourceKey), ['worker']);
});

test('a failed update under an expired approval needs a fresh, declared approval', async () => {
  const { manifest, review, adapters, run } = await provisioned();
  const failing = createAdapters({
    outcomes: { 'cloudflare.workers.script.upload': [{ code: 'script_too_large', retryable: true }] }
  });
  const short = makeAssistantUpdate(manifest, review.approval, {
    now: NOW + 3, lifetimeSeconds: 5
  });
  const failed = await runAssistantUpdate({
    baseManifest: manifest, baseApproval: review.approval,
    manifest: short.manifest, approval: short.approval, preflight: short.preflight,
    adapters: failing, receipts: run.receipts, now: NOW + 4
  });
  assert.equal(failed.lifecycle, 'failed');

  // Time has moved past the update approval's five-second lifetime. A fresh
  // approval of the same update re-authorizes the retry, but the recorded
  // attempt belongs to the expired approval: it must be declared superseded or
  // the chain is foreign and refused before any write.
  const fresh = makeAssistantUpdate(manifest, review.approval, {
    now: NOW + 100, approvalId: APPROVAL_IDS.provisionAlt
  });
  const githubCalls = adapters.mocks.github.calls.length;
  const cloudflareCalls = adapters.mocks.cloudflare.calls.length;
  await rejectsCode(runAssistantUpdate({
    baseManifest: manifest, baseApproval: review.approval,
    manifest: fresh.manifest, approval: fresh.approval, preflight: fresh.preflight,
    adapters, receipts: failed.receipts, now: NOW + 100
  }), 'assistant_receipt_chain_invalid');
  assert.equal(adapters.mocks.github.calls.length, githubCalls);
  assert.equal(adapters.mocks.cloudflare.calls.length, cloudflareCalls);

  const supersededApprovals = {
    [fresh.approval.approvalDigest]: [short.approval.approvalDigest]
  };
  const resumed = await runAssistantUpdate({
    baseManifest: manifest, baseApproval: review.approval,
    manifest: fresh.manifest, approval: fresh.approval, preflight: fresh.preflight,
    adapters, receipts: failed.receipts, supersededApprovals, now: NOW + 100
  });
  assert.equal(resumed.lifecycle, 'pending_deployment');
  assert.deepEqual(resumed.writes.map(write => write.resourceKey), ['worker']);
  assert.equal(resumed.writes[0].attempt, 2, 'the failed attempt is not repeated as attempt 1');
});

test('an ambiguous update write is reconciled against the new pinned revision', async () => {
  const { manifest, review, run } = await provisioned();
  const ambiguousAdapters = createAdapters({
    outcomes: { 'cloudflare.workers.script.upload': ['unknown_applied'] }
  });
  const { manifest: update, review: updateReview } = makeAssistantUpdate(manifest, review.approval);

  const ambiguous = await runAssistantUpdate({
    baseManifest: manifest, baseApproval: review.approval,
    manifest: update, approval: updateReview.approval, preflight: updateReview.preflight,
    adapters: ambiguousAdapters, receipts: run.receipts, now: NOW + 9
  });
  assert.equal(ambiguous.lifecycle, 'reconciling');
  assert.deepEqual(ambiguous.nextActions, [{ action: 'reconcile', resourceKey: 'worker' }]);
  assert.equal(ambiguous.writes[0].outcome, 'unknown');

  const { resolved, receipts } = await reconcileAssistantAttempt({
    manifest: update, approval: updateReview.approval,
    baseManifest: manifest, baseApproval: review.approval,
    adapters: ambiguousAdapters, receipts: ambiguous.receipts,
    resourceKey: 'worker', now: NOW + 10
  });
  // The observation returns the digest of the update's own params, so the
  // resolved receipt proves the newly pinned write is what landed.
  assert.equal(resolved.outcome, 'applied');
  const worker = update.resources.find(entry => entry.key === 'worker');
  assert.equal(resolved.output.digest, digestOf(worker.params));

  const resumed = await runAssistantUpdate({
    baseManifest: manifest, baseApproval: review.approval,
    manifest: update, approval: updateReview.approval, preflight: updateReview.preflight,
    adapters: ambiguousAdapters, receipts, now: NOW + 11
  });
  assert.equal(resumed.lifecycle, 'pending_deployment');
  assert.equal(resumed.writes.length, 0, 'the reconciled write is not repeated');
});

test('a receipt outside the update scope invalidates the chain before any write', async () => {
  const { manifest, review, adapters, run } = await provisioned();
  const { manifest: update, review: updateReview } = makeAssistantUpdate(manifest, review.approval);
  const githubCalls = adapters.mocks.github.calls.length;
  const cloudflareCalls = adapters.mocks.cloudflare.calls.length;
  // A current-phase attempt against an unchanged resource is outside the
  // update approval and must never look like valid carried state.
  const repositoryReceipt = run.receipts.find(receipt => receipt.resourceKey === 'repository');
  const stray = {
    ...repositoryReceipt,
    receiptId: 'assistant-stray-repository-1',
    approvalId: updateReview.approval.approvalId,
    approvalDigest: updateReview.approval.approvalDigest
  };
  await rejectsCode(runAssistantUpdate({
    baseManifest: manifest, baseApproval: review.approval,
    manifest: update, approval: updateReview.approval, preflight: updateReview.preflight,
    adapters, receipts: [...run.receipts, stray], now: NOW + 9
  }), 'assistant_receipt_chain_invalid');
  assert.equal(adapters.mocks.github.calls.length, githubCalls);
  assert.equal(adapters.mocks.cloudflare.calls.length, cloudflareCalls);
});

test('an update cannot run on an unproven base', async () => {
  const { manifest: base, review: baseReview, adapters, run } = await provisioned();
  const { manifest: update, review: updateReview } = makeAssistantUpdate(base, baseReview.approval);
  const cloudflareCalls = adapters.mocks.cloudflare.calls.length;
  await rejectsCode(runAssistantUpdate({
    baseManifest: base, baseApproval: baseReview.approval,
    manifest: update, approval: updateReview.approval, preflight: updateReview.preflight,
    adapters, receipts: run.receipts.filter(receipt => receipt.resourceKey !== 'worker'), now: NOW + 9
  }), 'assistant_receipt_chain_invalid');
  assert.equal(adapters.mocks.cloudflare.calls.length, cloudflareCalls);
});

test('current update authority is checked after recording the attempt and before dispatch', async () => {
  const { manifest, review, adapters, run } = await provisioned();
  const update = makeAssistantUpdate(manifest, review.approval, { now: NOW + 3, lifetimeSeconds: 5 });
  const cloudflareCalls = adapters.mocks.cloudflare.calls.length;
  let now = NOW + 4;
  let recorded = false;
  const target = run.receipts.at(-1).provider;
  await rejectsCode(runAssistantUpdate({
    baseManifest: manifest, baseApproval: review.approval,
    manifest: update.manifest, approval: update.approval, preflight: update.preflight,
    adapters: {
      ...adapters,
      assertCurrentUpdateAuthorization: async input => {
        assert.equal(recorded, true);
        assert.deepEqual(input.targetProvider, target);
        await Promise.resolve();
        now = NOW + 9;
        return true;
      }
    },
    receipts: run.receipts, now: () => now,
    onAttempt: async ({ receipt }) => {
      assert.deepEqual(receipt.provider, target);
      recorded = true;
    }
  }), 'approval_expired');
  assert.equal(adapters.mocks.cloudflare.calls.length, cloudflareCalls);
});

test('a second update keeps both phases distinct with a stable provider ID', async () => {
  const { manifest, review, adapters, run } = await provisioned();
  const first = makeAssistantUpdate(manifest, review.approval);
  const firstRun = await runAssistantUpdate({
    baseManifest: manifest, baseApproval: review.approval,
    manifest: first.manifest, approval: first.approval, preflight: first.preflight,
    adapters, receipts: run.receipts, now: NOW + 9
  });
  const second = makeAssistantUpdate(first.manifest, first.approval, {
    upstreamSha: UPSTREAM_SHA, approvalId: APPROVAL_IDS.provisionAlt, now: NOW + 10
  });
  const secondRun = await runAssistantUpdate({
    baseManifest: first.manifest, baseApproval: first.approval,
    manifest: second.manifest, approval: second.approval, preflight: second.preflight,
    history: [{ manifest, approval: review.approval, receipts: run.receipts }],
    adapters, receipts: firstRun.receipts, now: NOW + 10
  });
  const workers = secondRun.receipts.filter(receipt => receipt.resourceKey === 'worker');
  assert.equal(secondRun.lifecycle, 'pending_deployment');
  assert.equal(workers.length, 3);
  assert.equal(new Set(workers.map(receipt => receipt.receiptId)).size, 3);
  assert.equal(new Set(workers.map(receipt => receipt.provider.resourceId)).size, 1);
});

test('an update accepts a base that was re-approved mid-run', async () => {
  // A provision that lost authorization mid-run records receipts under two
  // approvals of the same phase. The update consumes both through the
  // superseded-approval mapping instead of refusing its own base.
  const manifest = makeAssistantManifest();
  const expiring = reviewFor(manifest, { now: NOW, lifetimeSeconds: 5 });
  const adapters = createAdapters();
  let reads = 0;
  const clock = () => (reads++ < 4 ? NOW + 1 : NOW + 100);
  const stopped = await runAssistantProvisioning({
    manifest, approval: expiring.approval, preflight: expiring.preflight, adapters, now: clock
  });
  assert.equal(stopped.lifecycle, 'needs_reauthorization');

  const fresh = reviewFor(manifest, { now: NOW + 100, approvalId: APPROVAL_IDS.provisionAlt });
  const provisionSuperseded = {
    [fresh.approval.approvalDigest]: [expiring.approval.approvalDigest]
  };
  const completed = await runAssistantProvisioning({
    manifest, approval: fresh.approval, preflight: fresh.preflight, adapters,
    receipts: stopped.receipts, supersededApprovals: provisionSuperseded, now: NOW + 100
  });
  assert.equal(completed.lifecycle, 'pending_deployment');

  const { manifest: update, review: updateReview } = makeAssistantUpdate(manifest, fresh.approval, {
    now: NOW + 101
  });
  const result = await runAssistantUpdate({
    baseManifest: manifest, baseApproval: fresh.approval,
    manifest: update, approval: updateReview.approval, preflight: updateReview.preflight,
    adapters, receipts: completed.receipts, supersededApprovals: provisionSuperseded, now: NOW + 101
  });
  assert.equal(result.lifecycle, 'pending_deployment');
  assert.deepEqual(result.writes.map(write => write.resourceKey), ['worker']);
  assert.equal(result.resources.database.state, 'applied');
});

test('uninstall after an update needs the recorded history and keeps the repository', async () => {
  const { manifest, review, adapters, run } = await provisioned();
  const { manifest: update, review: updateReview } = makeAssistantUpdate(manifest, review.approval);
  const updated = await runAssistantUpdate({
    baseManifest: manifest, baseApproval: review.approval,
    manifest: update, approval: updateReview.approval, preflight: updateReview.preflight,
    adapters, receipts: run.receipts, now: NOW + 9
  });
  assert.equal(updated.lifecycle, 'pending_deployment');

  const uninstallManifest = buildAssistantManifest({
    fence: update.fence,
    kind: 'uninstall',
    resources: {},
    facts: assistantFacts({ deleteData: true }),
    base: {
      manifestDigest: assistantManifestDigest(update),
      artifactDigest: digestOf(update.artifact),
      approvalDigest: updateReview.approval.approvalDigest,
      revision: 'rev-1'
    }
  });
  const uninstallPreflight = preflightFor(uninstallManifest, { now: NOW + 10 });
  const uninstall = {
    manifest: uninstallManifest,
    preflight: uninstallPreflight,
    approval: buildAssistantReview({
      manifest: uninstallManifest,
      preflight: uninstallPreflight,
      approvalId: APPROVAL_IDS.uninstall,
      now: NOW + 10,
      baseManifest: update,
      upstreamSha: UPSTREAM_SHA_2
    }).approval
  };

  // The base is an update: without the phase history it builds on, the current
  // state cannot be proven and the uninstall is refused.
  await rejectsCode(runAssistantUninstall({
    baseManifest: update, baseApproval: updateReview.approval,
    receipts: updated.receipts, uninstall, adapters, now: NOW + 12
  }), 'base_required');

  const history = [{ manifest, approval: review.approval, receipts: run.receipts }];
  const result = await runAssistantUninstall({
    baseManifest: update, baseApproval: updateReview.approval,
    receipts: updated.receipts, uninstall, adapters, history, now: NOW + 12
  });
  assert.equal(result.lifecycle, 'uninstalled');
  assert.deepEqual(result.plan.deletions.map(item => item.resourceKey), ['worker', 'database']);
  assert.deepEqual(result.deletions.map(receipt => receipt.outcome), ['deleted', 'deleted']);
  assert.deepEqual(result.retained.map(item => item.resourceKey), ['repository']);
  assert.deepEqual(result.manualSteps.map(item => item.resourceKey).sort(),
    ['access_application', 'github_app']);
  assert.equal(adapters.mocks.github.deletedCount(), 0, 'the repository is retained');
  assert.equal(adapters.mocks.cloudflare.deletedCount(), 2);

  // The whole three-phase chain — install, update, uninstall — validates under
  // the shared receipt contract with each receipt in its own phase.
  const chain = verifyReceiptChain({
    manifest: uninstall.manifest,
    approval: uninstall.approval,
    receipts: [...updated.receipts, ...result.deletions],
    history: [
      ...history,
      {
        manifest: update,
        approval: updateReview.approval,
        receipts: updated.receipts.filter(receipt =>
          receipt.approvalDigest === updateReview.approval.approvalDigest)
      }
    ],
    now: NOW + 20
  });
  assert.equal(chain.ok, true, JSON.stringify(chain.codes));
  assert.equal(chain.complete, true);
  assert.equal(chain.resources.worker.state, 'deleted');
  assert.equal(chain.resources.repository.state, 'retained');
});
