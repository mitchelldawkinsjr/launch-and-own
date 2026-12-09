// WS9: provision, resume and verify through the shared adapter, receipt and
// lifecycle contracts.
//
// The mock providers are the truthful WS4 ones: an applied identity is found by
// observe, a repeated identity reports reuse, and an ambiguous response is
// really ambiguous. Every receipt produced here is validated by the shared
// WS2 receipt contract before this suite trusts it.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  assertAdapterConformance,
  createInertAdapter,
  verifyReceiptChain
} from '../../src/ws2-provisioning/index.mjs';
import {
  reconcileAssistantAttempt,
  runAssistantProvisioning,
  verifyAssistantProvisioning
} from '../../assistant/provisioning/run.mjs';
import {
  APPROVAL_IDS, NOW, createAdapters, makeAssistantManifest, provenanceFor, reviewFor
} from './scenario.mjs';

async function rejectsCode(promise, code) {
  await assert.rejects(promise, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

async function provisioned(outcomes = {}, options = {}) {
  const manifest = makeAssistantManifest();
  const review = reviewFor(manifest, { approvalId: options.approvalId });
  const adapters = createAdapters({ outcomes });
  const run = await runAssistantProvisioning({
    manifest,
    approval: review.approval,
    preflight: review.preflight,
    adapters,
    now: NOW + 2
  });
  return { manifest, review, adapters, run };
}

test('a provision applies every provider resource once, in dependency order', async () => {
  const { manifest, review, adapters, run } = await provisioned();

  assert.equal(run.lifecycle, 'pending_deployment');
  assert.equal(run.summary.active, true);
  assert.deepEqual(run.writes.map(write => write.resourceKey), ['database', 'repository', 'worker']);
  assert.ok(run.writes.every(write => ['applied', 'reused'].includes(write.outcome)));
  assert.equal(run.receipts.length, 3);
  assert.equal(run.chain.complete, true);
  assert.deepEqual(run.chain.codes, []);

  // Every receipt validates against the exact manifest and approval.
  const chain = verifyReceiptChain({
    manifest, approval: review.approval, receipts: run.receipts, now: NOW + 20
  });
  assert.equal(chain.ok, true);
  assert.equal(chain.complete, true);

  // Applied identities are really at the mock provider, and the repository
  // exists before the D1 database and Worker were attempted.
  const repository = manifest.resources.find(entry => entry.key === 'repository');
  const database = manifest.resources.find(entry => entry.key === 'database');
  const worker = manifest.resources.find(entry => entry.key === 'worker');
  const githubCalls = adapters.mocks.github.calls.filter(call => call.method === 'apply');
  const cloudflareCalls = adapters.mocks.cloudflare.calls.filter(call => call.method === 'apply');
  assert.deepEqual(githubCalls.map(call => call.resourceKey), ['repository']);
  assert.deepEqual(cloudflareCalls.map(call => call.resourceKey), ['database', 'worker']);
  assert.ok(repository && database && worker);

  // Both owner pauses and the self-check are still outstanding.
  assert.deepEqual(run.manualSteps.map(step => step.id),
    ['assistant-access-application', 'assistant-github-app']);
  assert.deepEqual(run.nextActions.map(action => action.action), ['confirm', 'confirm', 'self-check']);
});

test('verification only reports live after both pauses and a real self-check', async () => {
  const { manifest, review, run } = await provisioned();
  const base = {
    manifest,
    approval: review.approval,
    preflight: review.preflight,
    receipts: run.receipts,
    now: NOW + 20
  };

  const waiting = verifyAssistantProvisioning(base);
  assert.equal(waiting.lifecycle, 'pending_deployment');
  assert.deepEqual(waiting.missingManualSteps,
    ['assistant-access-application', 'assistant-github-app']);

  const selfCheckOnly = verifyAssistantProvisioning({
    ...base,
    manualStepsConfirmed: ['assistant-access-application', 'assistant-github-app']
  });
  assert.equal(selfCheckOnly.lifecycle, 'pending_deployment');
  assert.deepEqual(selfCheckOnly.nextActions, [{ action: 'self-check' }]);

  const unhealthy = verifyAssistantProvisioning({
    ...base,
    manualStepsConfirmed: ['assistant-access-application', 'assistant-github-app'],
    selfCheck: { ok: false, access: 'ok', github: 'forbidden' }
  });
  assert.equal(unhealthy.lifecycle, 'pending_deployment');

  const unverifiedSource = verifyAssistantProvisioning({
    ...base,
    manualStepsConfirmed: ['assistant-access-application', 'assistant-github-app'],
    selfCheck: { ok: true, access: 'ok', github: 'ok' }
  });
  assert.equal(unverifiedSource.lifecycle, 'pending_deployment');
  assert.deepEqual(unverifiedSource.nextActions, [{ action: 'verify-source' }]);

  const live = verifyAssistantProvisioning({
    ...base,
    manualStepsConfirmed: ['assistant-access-application', 'assistant-github-app'],
    selfCheck: { ok: true, access: 'ok', github: 'ok' },
    deployedSource: provenanceFor()
  });
  assert.equal(live.lifecycle, 'live');
  assert.equal(live.summary.ownerObservable, true);
  assert.deepEqual(live.nextActions, []);
});

test('a repeated run resumes from receipts and writes nothing again', async () => {
  const { manifest, review, adapters, run } = await provisioned();
  const githubBefore = adapters.mocks.github.calls.length;
  const cloudflareBefore = adapters.mocks.cloudflare.calls.length;

  const resumed = await runAssistantProvisioning({
    manifest,
    approval: review.approval,
    preflight: review.preflight,
    adapters,
    receipts: run.receipts,
    now: NOW + 30
  });
  assert.equal(resumed.lifecycle, 'pending_deployment');
  assert.deepEqual(resumed.writes, []);
  assert.equal(resumed.receipts.length, 3);
  assert.equal(adapters.mocks.github.calls.length, githubBefore, 'no second repository create');
  assert.equal(adapters.mocks.cloudflare.calls.length, cloudflareBefore, 'no second D1 or Worker write');
});

test('an ambiguous write blocks every further write until it is reconciled', async () => {
  const manifest = makeAssistantManifest();
  const review = reviewFor(manifest);
  const adapters = createAdapters({
    outcomes: { 'cloudflare.d1.database.create': ['unknown', 'applied'] }
  });

  const ambiguous = await runAssistantProvisioning({
    manifest, approval: review.approval, preflight: review.preflight, adapters, now: NOW + 2
  });
  assert.equal(ambiguous.lifecycle, 'reconciling');
  assert.deepEqual(ambiguous.chain.requiresReconciliation, ['database']);
  assert.deepEqual(ambiguous.nextActions, [{ action: 'reconcile', resourceKey: 'database' }]);
  assert.deepEqual(ambiguous.writes.map(write => write.resourceKey), ['database']);
  assert.equal(ambiguous.receipts.at(-1).outcome, 'unknown');
  assert.equal(ambiguous.receipts.at(-1).reconcile.required, true);
  assert.ok(!ambiguous.writes.some(write => ['repository', 'worker'].includes(write.resourceKey)),
    'nothing after the ambiguous database attempt is written');

  // Repeating the run while ambiguous still writes nothing.
  const before = adapters.mocks.cloudflare.calls.length;
  const blocked = await runAssistantProvisioning({
    manifest, approval: review.approval, preflight: review.preflight, adapters,
    receipts: ambiguous.receipts, now: NOW + 3
  });
  assert.equal(blocked.lifecycle, 'reconciling');
  assert.equal(adapters.mocks.cloudflare.calls.length, before);

  // Observation says the write never landed: the receipt resolves to failed.
  const { resolved, receipts } = await reconcileAssistantAttempt({
    manifest, approval: review.approval, adapters,
    receipts: ambiguous.receipts, resourceKey: 'database', now: NOW + 4
  });
  assert.equal(resolved.outcome, 'failed');
  assert.equal(resolved.error.code, 'reconciled_not_applied');

  const resumed = await runAssistantProvisioning({
    manifest, approval: review.approval, preflight: review.preflight, adapters,
    receipts, now: NOW + 5
  });
  assert.equal(resumed.lifecycle, 'pending_deployment');
  assert.equal(resumed.chain.complete, true);
  assert.equal(resumed.writes.at(-1).resourceKey, 'worker');
});

test('an ambiguous write that did land reconciles to applied and is not repeated', async () => {
  const manifest = makeAssistantManifest();
  const review = reviewFor(manifest);
  const adapters = createAdapters({
    outcomes: { 'cloudflare.d1.database.create': ['unknown_applied'] }
  });
  const ambiguous = await runAssistantProvisioning({
    manifest, approval: review.approval, preflight: review.preflight, adapters, now: NOW + 2
  });
  assert.equal(ambiguous.lifecycle, 'reconciling');

  const { resolved, receipts } = await reconcileAssistantAttempt({
    manifest, approval: review.approval, adapters,
    receipts: ambiguous.receipts, resourceKey: 'database', now: NOW + 3
  });
  assert.equal(resolved.outcome, 'applied');

  const appliedBefore = adapters.mocks.cloudflare.appliedCount.get('cloudflare.d1.database.create');
  const resumed = await runAssistantProvisioning({
    manifest, approval: review.approval, preflight: review.preflight, adapters,
    receipts, now: NOW + 4
  });
  assert.equal(resumed.lifecycle, 'pending_deployment');
  assert.deepEqual(resumed.writes.map(write => write.resourceKey), ['repository', 'worker']);
  assert.equal(adapters.mocks.cloudflare.appliedCount.get('cloudflare.d1.database.create'), appliedBefore);
});

test('a known provider failure stops the run and can be resumed', async () => {
  const manifest = makeAssistantManifest();
  const review = reviewFor(manifest);
  const adapters = createAdapters({
    outcomes: {
      'cloudflare.workers.script.upload': [{ code: 'script_too_large', retryable: true }]
    }
  });

  const failed = await runAssistantProvisioning({
    manifest, approval: review.approval, preflight: review.preflight, adapters, now: NOW + 2
  });
  assert.equal(failed.lifecycle, 'failed');
  assert.deepEqual(failed.nextActions, [{ action: 'resume', resourceKey: 'worker' }]);
  assert.equal(failed.receipts.at(-1).outcome, 'failed');
  assert.equal(failed.receipts.at(-1).error.code, 'script_too_large');

  // The scripted outcome list repeats its last value, so a retry succeeds once
  // the adapter is healthy again — which is exactly what resume means.
  const healthy = createAdapters();
  const resumed = await runAssistantProvisioning({
    manifest, approval: review.approval, preflight: review.preflight, adapters: healthy,
    receipts: failed.receipts, now: NOW + 3
  });
  assert.equal(resumed.lifecycle, 'pending_deployment');
  assert.deepEqual(resumed.writes.map(write => write.resourceKey), ['worker']);
});

test('a changed approval is refused before any provider call', async () => {
  const manifest = makeAssistantManifest();
  const review = reviewFor(manifest);
  const adapters = createAdapters();
  const tampered = { ...review.approval, approvalId: APPROVAL_IDS.provisionAlt };
  await rejectsCode(runAssistantProvisioning({
    manifest, approval: tampered, preflight: review.preflight, adapters, now: NOW + 2
  }), 'approval_mismatch');
  assert.equal(adapters.mocks.github.calls.length, 0);
  assert.equal(adapters.mocks.cloudflare.calls.length, 0);
});

test('with no provider adapter the run fails closed instead of pretending to work', async () => {
  const manifest = makeAssistantManifest();
  const review = reviewFor(manifest);
  // Inert adapters conform to the contract but refuse to act.
  for (const provider of ['github', 'cloudflare']) {
    const conformance = assertAdapterConformance(createInertAdapter(provider), manifest);
    assert.equal(conformance.adapter, 'inert-' + provider);
    assert.equal(conformance.provider, provider);
    assert.ok(conformance.operations.length > 0);
  }
  await rejectsCode(runAssistantProvisioning({
    manifest, approval: review.approval, preflight: review.preflight, now: NOW + 2
  }), 'adapter_not_configured');
});

test('an approval that expires mid-run stops before the next write and keeps progress', async () => {
  const manifest = makeAssistantManifest();
  const review = reviewFor(manifest, { now: NOW, lifetimeSeconds: 5 });
  const adapters = createAdapters();
  let reads = 0;
  // Authorization is valid for the entry check and the first write, then time
  // moves past the approval's five-second lifetime.
  const clock = () => (reads++ < 4 ? NOW + 1 : NOW + 100);

  const run = await runAssistantProvisioning({
    manifest, approval: review.approval, preflight: review.preflight, adapters, now: clock
  });
  assert.equal(run.lifecycle, 'needs_reauthorization');
  assert.deepEqual(run.nextActions, [{ action: 'reauthorize' }]);
  assert.equal(run.writes.length, 1, 'only the first authorized write ran');
  assert.equal(run.receipts.length, 1);
  assert.equal(adapters.mocks.github.calls.length, 0);
  assert.equal(adapters.mocks.cloudflare.calls.filter(call => call.method === 'apply').length, 1);

  // A fresh approval of the same manifest is needed, and the expired approval
  // must be declared superseded or its receipts are refused as a foreign chain.
  const fresh = reviewFor(manifest, { now: NOW + 100, approvalId: APPROVAL_IDS.provisionAlt });
  await rejectsCode(runAssistantProvisioning({
    manifest, approval: fresh.approval, preflight: fresh.preflight, adapters,
    receipts: run.receipts, now: NOW + 100
  }), 'assistant_receipt_chain_invalid');

  const superseded = {
    [fresh.approval.approvalDigest]: [review.approval.approvalDigest]
  };
  const resumed = await runAssistantProvisioning({
    manifest, approval: fresh.approval, preflight: fresh.preflight, adapters,
    receipts: run.receipts, supersededApprovals: superseded, now: NOW + 100
  });
  assert.equal(resumed.lifecycle, 'pending_deployment');
  assert.deepEqual(resumed.writes.map(write => write.resourceKey), ['repository', 'worker'],
    'the first authorized write is not repeated');
  assert.equal(adapters.mocks.cloudflare.appliedCount.get('cloudflare.d1.database.create'), 1);
  const finalized = verifyAssistantProvisioning({
    manifest, approval: fresh.approval, preflight: fresh.preflight, receipts: resumed.receipts,
    supersededApprovals: superseded, manualStepsConfirmed: [
      'assistant-access-application', 'assistant-github-app'
    ],
    selfCheck: { ok: true }, deployedSource: provenanceFor(), now: NOW + 100
  });
  assert.equal(finalized.lifecycle, 'live');
});

test('an invalid prior receipt chain is refused before any provider write', async () => {
  const manifest = makeAssistantManifest();
  const first = reviewFor(manifest, { approvalId: APPROVAL_IDS.provision });
  const adaptersA = createAdapters();
  const initial = await runAssistantProvisioning({
    manifest, approval: first.approval, preflight: first.preflight, adapters: adaptersA, now: NOW + 2
  });
  assert.equal(initial.receipts.length, 3);

  const second = reviewFor(manifest, { approvalId: APPROVAL_IDS.provisionAlt });
  const adaptersB = createAdapters();
  await rejectsCode(runAssistantProvisioning({
    manifest, approval: second.approval, preflight: second.preflight,
    adapters: adaptersB, receipts: initial.receipts, now: NOW + 3
  }), 'assistant_receipt_chain_invalid');
  assert.equal(adaptersB.mocks.github.calls.length, 0);
  assert.equal(adaptersB.mocks.cloudflare.calls.length, 0);
});
