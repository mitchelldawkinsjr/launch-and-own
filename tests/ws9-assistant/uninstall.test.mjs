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
  APPROVAL_IDS, NOW, createAdapters, makeAssistantManifest, preflightFor, reviewFor
} from './scenario.mjs';

async function rejectsCode(promise, code) {
  await assert.rejects(promise, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

async function provisioned() {
  const manifest = makeAssistantManifest();
  const review = reviewFor(manifest);
  const adapters = createAdapters();
  const run = await runAssistantProvisioning({
    manifest, approval: review.approval, preflight: review.preflight, adapters, now: NOW + 2
  });
  return { manifest, review, adapters, run };
}

function uninstallFor(base, baseReview, { deleteData = true, approvalId = APPROVAL_IDS.uninstall } = {}) {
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
  const preflight = preflightFor(manifest, { now: NOW + 10 });
  return {
    manifest,
    preflight,
    approval: buildAssistantReview({
      manifest,
      preflight,
      approvalId,
      now: NOW + 10,
      baseManifest: base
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

test('a second uninstall is refused instead of deleting twice', async () => {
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
  await rejectsCode(runAssistantUninstall({
    baseManifest: manifest,
    baseApproval: review.approval,
    receipts: [...run.receipts, ...first.deletions],
    uninstall,
    adapters,
    now: NOW + 20
  }), 'state_not_complete');
  assert.equal(adapters.mocks.cloudflare.deletedCount(), 2);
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
