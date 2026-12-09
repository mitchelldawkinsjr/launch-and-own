// WS9: revoke through the shared uninstall contract.
//
// Uninstall is planned by `buildUninstallPlan` (reverse order, retained
// repository, explicit private-data acknowledgement) and executed through the
// same typed adapters as provision. A failed provision state can never be
// uninstalled until it is reconciled, and a second uninstall cannot delete
// already-deleted provider resources.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { digestOf, verifyReceiptChain } from '../../src/ws2-provisioning/index.mjs';
import {
  reconcileAssistantAttempt,
  runAssistantProvisioning,
  runAssistantUninstall
} from '../../assistant/provisioning/run.mjs';
import {
  assistantFacts,
  assistantManifestDigest,
  buildAssistantManifest,
  buildAssistantReview
} from '../../assistant/provisioning/contract.mjs';
import {
  APPROVAL_IDS, NOW, UPSTREAM_SHA, createAdapters, makeAssistantManifest, preflightFor, reviewFor
} from './scenario.mjs';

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
  return { manifest, review, adapters, run };
}

function uninstallFor(base, baseReview, {
  deleteData = true, approvalId = APPROVAL_IDS.uninstall, now = NOW + 10, lifetimeSeconds = 600
} = {}) {
  const manifest = buildAssistantManifest({
    fence: base.fence,
    kind: 'uninstall',
    resources: {},
    facts: assistantFacts({ deleteData }),
    base: {
      manifestDigest: assistantManifestDigest(base),
      artifactDigest: digestOf(base.artifact),
      approvalDigest: baseReview.approval.approvalDigest,
      revision: 'rev-1'
    }
  });
  const preflight = preflightFor(manifest, { now });
  return {
    manifest,
    preflight,
    approval: buildAssistantReview({
      manifest,
      preflight,
      approvalId,
      now,
      lifetimeSeconds,
      baseManifest: base,
      upstreamSha: UPSTREAM_SHA
    }).approval
  };
}

test('deleting the private database needs an explicit data acknowledgement', async () => {
  const { manifest, review, adapters, run } = await provisioned();
  const uninstall = uninstallFor(manifest, review, { deleteData: false });
  await rejectsCode(runAssistantUninstall({
    baseManifest: manifest,
    baseApproval: review.approval,
    receipts: run.receipts,
    uninstall,
    adapters,
    now: NOW + 12
  }), 'data_deletion_acknowledgement_required');
});

test('an uninstall deletes only the approved resources, in reverse order, and keeps the repo', async () => {
  const { manifest, review, adapters, run } = await provisioned();
  const uninstall = uninstallFor(manifest, review);

  const result = await runAssistantUninstall({
    baseManifest: manifest,
    baseApproval: review.approval,
    receipts: run.receipts,
    uninstall,
    adapters,
    now: NOW + 12
  });

  assert.equal(result.lifecycle, 'uninstalled');
  assert.equal(result.plan.dataDeletion, true);
  assert.deepEqual(result.plan.deletions.map(item => item.resourceKey), ['worker', 'database']);
  assert.deepEqual(result.deletions.map(receipt => receipt.outcome), ['deleted', 'deleted']);
  assert.deepEqual(result.retained.map(item => item.resourceKey), ['repository']);
  assert.deepEqual(result.manualSteps.map(item => item.resourceKey).sort(),
    ['access_application', 'github_app']);
  assert.deepEqual(result.nextActions, []);

  // The repository is never deleted; only the Worker and the D1 database are.
  assert.equal(adapters.mocks.github.deletedCount(), 0);
  assert.equal(adapters.mocks.cloudflare.deletedCount(), 2);

  // The whole two-phase chain validates under the shared receipt contract.
  const chain = verifyReceiptChain({
    manifest: uninstall.manifest,
    approval: uninstall.approval,
    baseManifest: manifest,
    baseApproval: review.approval,
    receipts: [...run.receipts, ...result.deletions],
    now: NOW + 20
  });
  assert.equal(chain.ok, true, JSON.stringify(chain.codes));
  assert.equal(chain.complete, true);
  assert.equal(chain.resources.worker.state, 'deleted');
  assert.equal(chain.resources.repository.state, 'retained', 'the repository is retained, not deleted');
});

test('a repeated uninstall resumes from its receipts instead of deleting twice', async () => {
  const { manifest, review, adapters, run } = await provisioned();
  const uninstall = uninstallFor(manifest, review);
  const first = await runAssistantUninstall({
    baseManifest: manifest,
    baseApproval: review.approval,
    receipts: run.receipts,
    uninstall,
    adapters,
    now: NOW + 12
  });
  assert.equal(first.lifecycle, 'uninstalled');
  const repeated = await runAssistantUninstall({
    baseManifest: manifest,
    baseApproval: review.approval,
    receipts: first.receipts,
    uninstall,
    adapters,
    now: NOW + 20
  });
  assert.equal(repeated.lifecycle, 'uninstalled');
  assert.equal(repeated.deletions.length, 2, 'the recorded deletions are reused');
  assert.deepEqual(repeated.nextActions, []);
  assert.equal(adapters.mocks.cloudflare.deletedCount(), 2, 'no second provider deletion');
});

test('an incomplete or ambiguous provision cannot be uninstalled', async () => {
  const { manifest, review, adapters, run } = await provisioned();
  const uninstall = uninstallFor(manifest, review);

  await rejectsCode(runAssistantUninstall({
    baseManifest: manifest,
    baseApproval: review.approval,
    receipts: [],
    uninstall,
    adapters,
    now: NOW + 12
  }), 'state_not_complete');

  const ambiguous = run.receipts.map(receipt => receipt.resourceKey === 'worker'
    ? { ...receipt, outcome: 'unknown', provider: null, output: null,
      reconcile: { required: true, reason: 'the provider response was not observed' } }
    : receipt);
  await rejectsCode(runAssistantUninstall({
    baseManifest: manifest,
    baseApproval: review.approval,
    receipts: ambiguous,
    uninstall,
    adapters,
    now: NOW + 12
  }), 'state_not_complete');
});

test('an ambiguous deletion is reconciled against its approved target and resumed', async () => {
  const adapters = createAdapters({
    outcomes: { 'cloudflare.workers.script.delete': ['unknown_applied'] }
  });
  const { manifest, review, run } = await provisioned({ adapters });
  const uninstall = uninstallFor(manifest, review);
  const first = await runAssistantUninstall({
    baseManifest: manifest,
    baseApproval: review.approval,
    receipts: run.receipts,
    uninstall,
    adapters,
    now: NOW + 12
  });
  assert.equal(first.lifecycle, 'uninstalling');
  assert.deepEqual(first.nextActions, [{ action: 'reconcile', resourceKey: 'worker' }]);
  assert.equal(first.deletions.length, 1);
  assert.equal(first.deletions[0].outcome, 'unknown');

  const { resolved, receipts } = await reconcileAssistantAttempt({
    manifest: uninstall.manifest,
    approval: uninstall.approval,
    baseManifest: manifest,
    baseApproval: review.approval,
    adapters,
    receipts: first.receipts,
    resourceKey: 'worker',
    now: NOW + 14
  });
  assert.equal(resolved.outcome, 'deleted');
  assert.equal(resolved.provider.resourceName, 'lo-assistant-willow-studio');

  const resumed = await runAssistantUninstall({
    baseManifest: manifest,
    baseApproval: review.approval,
    receipts,
    uninstall,
    adapters,
    now: NOW + 16
  });
  assert.equal(resumed.lifecycle, 'uninstalled');
  assert.deepEqual(resumed.deletions.map(receipt => receipt.outcome).sort(),
    ['deleted', 'deleted']);
  assert.equal(adapters.mocks.cloudflare.deletedCount(), 1, 'the worker deletion was not repeated');
});

test('an uninstall stops before a write whose approval expired and resumes after re-approval', async () => {
  const { manifest, review, adapters, run } = await provisioned();
  const uninstall = uninstallFor(manifest, review, { lifetimeSeconds: 5, now: NOW + 2 });
  let advanced = false;
  // The base receipts were written at NOW+2, so the uninstall starts at NOW+3.
  const clock = () => (advanced ? NOW + 100 : NOW + 3);

  const first = await runAssistantUninstall({
    baseManifest: manifest,
    baseApproval: review.approval,
    receipts: run.receipts,
    uninstall,
    adapters,
    now: clock,
    onStep: () => { advanced = true; }
  });
  assert.equal(first.lifecycle, 'needs_reauthorization');
  assert.deepEqual(first.nextActions, [{ action: 'reauthorize' }]);
  assert.deepEqual(first.deletions.map(receipt => receipt.resourceKey), ['worker']);
  assert.equal(adapters.mocks.cloudflare.deletedCount(), 1);

  // A fresh approval over the same uninstall manifest re-authorizes the rest.
  const fresh = uninstallFor(manifest, review, {
    lifetimeSeconds: 600, now: NOW + 101, approvalId: '4d'.repeat(16)
  });
  await rejectsCode(runAssistantUninstall({
    baseManifest: manifest, baseApproval: review.approval, receipts: first.receipts,
    uninstall: fresh, adapters, now: NOW + 101
  }), 'assistant_receipt_chain_invalid');
  const supersededApprovals = {
    [fresh.approval.approvalDigest]: [uninstall.approval.approvalDigest]
  };
  const staleTarget = first.receipts.map(receipt => receipt.outcome === 'deleted'
    ? { ...receipt, provider: { ...receipt.provider, resourceId: 'another-worker' } } : receipt);
  await rejectsCode(runAssistantUninstall({
    baseManifest: manifest, baseApproval: review.approval, receipts: staleTarget,
    uninstall: fresh, adapters, supersededApprovals, now: NOW + 101
  }), 'assistant_receipt_chain_invalid');
  const resumed = await runAssistantUninstall({
    baseManifest: manifest,
    baseApproval: review.approval,
    receipts: first.receipts,
    uninstall: fresh,
    adapters,
    supersededApprovals,
    now: NOW + 101
  });
  assert.equal(resumed.lifecycle, 'uninstalled');
  assert.deepEqual(resumed.deletions.map(receipt => receipt.resourceKey).sort(),
    ['database', 'worker']);
  assert.equal(adapters.mocks.cloudflare.deletedCount(), 2, 'the recorded deletion was not repeated');
});
