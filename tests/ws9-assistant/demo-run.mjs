// WS9 assistant integration — runnable end-to-end demonstration.
//
// Run: node tests/ws9-assistant/demo-run.mjs
//
// Drives the assistant through the shared WS2 manifest, WS3 scope/cost and WS2
// lifecycle contracts against the truthful WS4 mock providers (no network, no
// credentials): an exact mutation review, the owner pauses, a provision, a
// repeated click, an ambiguous write reconciled, live verification, a new
// pinned revision as an approved update (only the changed resource written,
// live again only when the deployed revision matches the new pin), an
// uninstall on top of that update that refuses to destroy private data before
// acknowledgement, and a drift check that refuses a local plan the catalogue
// no longer supports. Every step asserts its honest outcome; the process exits
// non-zero on the first dishonest one.

import { readFile } from 'node:fs/promises';

import { digestOf, verifyReceiptChain } from '../../src/ws2-provisioning/index.mjs';
import {
  CONTRACT,
  assistantFacts,
  assistantManifestDigest,
  assistantPlan,
  assistantScopePlan,
  assistantSourceArtifact,
  buildAssistantManifest,
  buildAssistantPreflight,
  buildAssistantReview,
  compareProvisioningManifest,
  projectSetupState
} from '../../assistant/provisioning/contract.mjs';
import {
  reconcileAssistantAttempt,
  runAssistantProvisioning,
  runAssistantUninstall,
  runAssistantUpdate,
  verifyAssistantProvisioning,
  verifyAssistantUpdate
} from '../../assistant/provisioning/run.mjs';
import {
  APPROVAL_IDS, NOW, UPSTREAM_SHA, UPSTREAM_SHA_2, createAdapters, makeAssistantManifest,
  makeAssistantUpdate, makeEvidence, provenanceFor, reviewFor, setupState, updateDeployment, withSteps
} from './scenario.mjs';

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

// -------------------------------------------------------------- exact review
phase('the review is the shared manifest, not a second catalogue');
const manifest = makeAssistantManifest();
const review = reviewFor(manifest);
{
  check('the contract versions are stamped and current',
    CONTRACT.manifest === 1 && CONTRACT.catalog === 1 && CONTRACT.lifecycle === 1,
    'manifest v' + CONTRACT.manifest + ', catalogue v' + CONTRACT.catalog);
  check('the manifest digest is the shared WS2 digest',
    review.ownerSummary.manifestDigest === assistantManifestDigest(manifest),
    assistantManifestDigest(manifest).slice(0, 12) + '…');
  check('the review pins the upstream revision the approval binds',
    review.ownerSummary.source.upstreamSha === UPSTREAM_SHA &&
    review.ownerSummary.source.sourceSha256 ===
      assistantSourceArtifact({ upstreamSha: UPSTREAM_SHA }).sourceSha256,
    review.ownerSummary.source.upstreamSha);
  const plan = assistantPlan({ manifest });
  check('the plan is dependency ordered and names the exact provider objects',
    JSON.stringify(plan.providerSteps) === JSON.stringify(['database', 'repository', 'worker']),
    plan.providerSteps.join(' -> '));
  check('Access and the GitHub App stay owner actions',
    review.ownerSummary.manualSteps.length === 2 &&
    review.ownerSummary.manualSteps.every(step => step.id.startsWith('assistant-')),
    review.ownerSummary.manualSteps.map(step => step.id).join(', '));

  const scopes = assistantScopePlan();
  check('only the assistant purpose scopes are requested',
    JSON.stringify(scopes.plan.newScopes) === JSON.stringify(['ai.write', 'd1.write', 'workers-scripts.admin']),
    scopes.plan.newScopes.join(', '));

  const snapshot = makeEvidence({ cloudflare: { scopes: ['d1.write'] } });
  const blockedPreflight = buildAssistantPreflight({
    manifest,
    now: NOW + 1,
    evidence: {
      observedAt: snapshot.observedAt,
      expiresAt: snapshot.expiresAt,
      github: snapshot.providers.github,
      cloudflare: snapshot.providers.cloudflare
    }
  });
  let refused = null;
  try {
    buildAssistantReview({
      manifest, preflight: blockedPreflight, approvalId: APPROVAL_IDS.provisionAlt,
      now: NOW + 1, upstreamSha: UPSTREAM_SHA
    });
  } catch (error) {
    refused = error;
  }
  check('a withheld scope blocks approval instead of being assumed',
    blockedPreflight.status === 'blocked' && refused?.code === 'preflight_not_ready',
    blockedPreflight.blockingCodes.join(', '));
}

// ------------------------------------------------------------------ provision
phase('a provision applies each resource once and waits for the owner');
const adapters = createAdapters();
const first = await runAssistantProvisioning({
  manifest, approval: review.approval, preflight: review.preflight, adapters, now: NOW + 2
});
{
  check('three provider writes, in dependency order',
    JSON.stringify(first.writes.map(write => write.resourceKey)) ===
      JSON.stringify(['database', 'repository', 'worker']),
    first.writes.map(write => write.resourceKey + '=' + write.outcome).join(', '));
  check('the assistant is not live while the two owner pauses are outstanding',
    first.lifecycle === 'pending_deployment',
    first.nextActions.map(action => action.action).join(', '));
  const chain = verifyReceiptChain({
    manifest, approval: review.approval, receipts: first.receipts, now: NOW + 3
  });
  check('every receipt validates and the chain is complete', chain.ok && chain.complete,
    chain.receiptCount + ' receipts');
}

// ------------------------------------------------------------- repeated click
phase('a repeated click resumes from receipts and writes nothing again');
{
  const githubCalls = adapters.mocks.github.calls.length;
  const cloudflareCalls = adapters.mocks.cloudflare.calls.length;
  const repeat = await runAssistantProvisioning({
    manifest, approval: review.approval, preflight: review.preflight, adapters,
    receipts: first.receipts, now: NOW + 4
  });
  check('no provider write is repeated',
    repeat.writes.length === 0 &&
    adapters.mocks.github.calls.length === githubCalls &&
    adapters.mocks.cloudflare.calls.length === cloudflareCalls,
    repeat.receipts.length + ' receipts reused');
}

// --------------------------------------------------------------- verify live
phase('only an owner-confirmed, self-checked assistant is live');
{
  const waiting = verifyAssistantProvisioning({
    manifest, approval: review.approval, preflight: review.preflight,
    receipts: first.receipts, now: NOW + 5
  });
  check('unconfirmed owner pauses keep it at pending_deployment',
    waiting.lifecycle === 'pending_deployment', waiting.missingManualSteps.join(', '));
  const unverified = verifyAssistantProvisioning({
    manifest, approval: review.approval, preflight: review.preflight,
    receipts: first.receipts, now: NOW + 5,
    manualStepsConfirmed: ['assistant-access-application', 'assistant-github-app'],
    selfCheck: { ok: true, access: 'ok', github: 'ok' }
  });
  check('a self-check without the deployed revision is not live',
    unverified.lifecycle === 'pending_deployment',
    unverified.nextActions.map(action => action.action).join(','));
  const live = verifyAssistantProvisioning({
    manifest, approval: review.approval, preflight: review.preflight,
    receipts: first.receipts, now: NOW + 5,
    manualStepsConfirmed: ['assistant-access-application', 'assistant-github-app'],
    selfCheck: { ok: true, access: 'ok', github: 'ok' },
    deployedSource: provenanceFor()
  });
  check('confirmed pauses plus a matching deployed revision report live',
    live.lifecycle === 'live' && live.summary.ownerObservable === true);
}

// --------------------------------------------------------------------- update
phase('a new pinned revision is an update, not a second install');
const updated = await (async () => {
  const { manifest: update, review: updateReview } = makeAssistantUpdate(manifest, review.approval);
  check('the review shows exactly the changed mutation and what it builds on',
    updateReview.ownerSummary.resources.length === 1 &&
    updateReview.ownerSummary.resources[0].resourceKey === 'worker' &&
    JSON.stringify(updateReview.ownerSummary.unchanged) === JSON.stringify(['database', 'repository']) &&
    updateReview.ownerSummary.base.manifestDigest === assistantManifestDigest(manifest),
    updateReview.ownerSummary.resources[0].action);
  const githubCalls = adapters.mocks.github.calls.length;
  const result = await runAssistantUpdate({
    baseManifest: manifest, baseApproval: review.approval,
    manifest: update, approval: updateReview.approval, preflight: updateReview.preflight,
    adapters, receipts: first.receipts, now: NOW + 9
  });
  check('only the Worker is written; unchanged resources carry their verified state',
    result.writes.length === 1 && result.writes[0].resourceKey === 'worker' &&
    result.resources.repository.carriedForward === true &&
    result.resources.database.carriedForward === true,
    result.writes.map(write => write.resourceKey + '=' + write.outcome).join(', '));
  check('the update applies to the existing deterministic identity',
    result.writes[0].outcome === 'applied' &&
    adapters.mocks.github.calls.length === githubCalls &&
    adapters.mocks.cloudflare.deletedCount() === 0,
    result.writes[0].providerName);
  check('an applied update waits for a verified deployment, never live',
    result.lifecycle === 'pending_deployment' &&
    JSON.stringify(result.nextActions) === JSON.stringify([{ action: 'verify-source' }]),
    result.nextActions.map(action => action.action).join(','));

  const shared = {
    manifest: update, approval: updateReview.approval, preflight: updateReview.preflight,
    baseManifest: manifest, baseApproval: review.approval, receipts: result.receipts
  };
  const stale = verifyAssistantUpdate({
    ...shared, now: NOW + 10,
    manualStepsConfirmed: ['assistant-access-application', 'assistant-github-app'],
    selfCheck: { ok: true }, deployedSource: provenanceFor(UPSTREAM_SHA)
  });
  check('the upload alone cannot verify the deployment; the old revision is refused',
    stale.lifecycle === 'pending_deployment' && stale.sourceError === 'upstream_not_pinned',
    stale.nextActions.map(action => action.action).join(','));
  const redeployed = verifyAssistantUpdate({
    ...shared, now: NOW + 10,
    manualStepsConfirmed: ['assistant-access-application', 'assistant-github-app'],
    selfCheck: { ok: true }, deployedSource: updateDeployment(result, UPSTREAM_SHA_2)
  });
  check('a deployed revision matching the new pin is live again',
    redeployed.lifecycle === 'live' && redeployed.sourceVerified === true,
    redeployed.summary.state);
  return { update, updateReview, receipts: result.receipts };
})();

// ---------------------------------------------------- authorization re-check
phase('authorization is re-checked immediately before every provider write');
{
  const expiring = reviewFor(manifest, { now: NOW, lifetimeSeconds: 5 });
  const expiryAdapters = createAdapters();
  let reads = 0;
  const clock = () => (reads++ < 4 ? NOW + 1 : NOW + 100);
  const stopped = await runAssistantProvisioning({
    manifest, approval: expiring.approval, preflight: expiring.preflight,
    adapters: expiryAdapters, now: clock
  });
  check('an approval expiring mid-run stops before the next write',
    stopped.lifecycle === 'needs_reauthorization' && stopped.writes.length === 1,
    stopped.nextActions.map(action => action.action).join(','));
  check('the recorded progress is preserved for the next approval',
    stopped.receipts.length === 1,
    stopped.receipts.map(receipt => receipt.resourceKey).join(','));
}

// ------------------------------------------------------------ ambiguity
phase('an ambiguous database write blocks the Worker until it is reconciled');
{
  const ambiguousAdapters = createAdapters({
    outcomes: { 'cloudflare.d1.database.create': ['unknown_applied'] }
  });
  const ambiguousReview = reviewFor(manifest, { approvalId: APPROVAL_IDS.provisionAlt });
  const ambiguous = await runAssistantProvisioning({
    manifest, approval: ambiguousReview.approval, preflight: ambiguousReview.preflight,
    adapters: ambiguousAdapters, now: NOW + 6
  });
  check('an unobserved response moves the run to reconciling',
    ambiguous.lifecycle === 'reconciling', ambiguous.chain.requiresReconciliation.join(', '));
  check('nothing after the ambiguous write is attempted',
    ambiguous.writes.map(write => write.resourceKey).join(',') === 'database',
    ambiguous.writes.map(write => write.resourceKey).join(','));

  const { resolved, receipts } = await reconcileAssistantAttempt({
    manifest, approval: ambiguousReview.approval, adapters: ambiguousAdapters,
    receipts: ambiguous.receipts, resourceKey: 'database', now: NOW + 7
  });
  check('observation resolves the attempt to the write that actually landed',
    resolved.outcome === 'applied');
  const resumed = await runAssistantProvisioning({
    manifest, approval: ambiguousReview.approval, preflight: ambiguousReview.preflight,
    adapters: ambiguousAdapters, receipts, now: NOW + 8
  });
  check('the resume applies only the remaining resources',
    resumed.lifecycle === 'pending_deployment' &&
    resumed.writes.map(write => write.resourceKey).join(',') === 'repository,worker',
    resumed.writes.map(write => write.resourceKey).join(','));
}

// -------------------------------------------------------------------- revoke
phase('uninstall on top of the update deletes only what was approved and keeps the repository');
{
  const base = updated.update;
  const baseReview = updated.updateReview;
  const history = [{ manifest, approval: review.approval, receipts: first.receipts }];
  const buildUninstall = deleteData => buildAssistantManifest({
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
  const uninstall = deleteData => {
    const target = buildUninstall(deleteData);
    const preflight = reviewFor(target, {
      approvalId: APPROVAL_IDS.uninstall, now: NOW + 10, baseManifest: base
    }).preflight;
    return {
      manifest: target,
      preflight,
      approval: buildAssistantReview({
        manifest: target,
        preflight,
        approvalId: deleteData ? APPROVAL_IDS.uninstall : APPROVAL_IDS.provisionAlt,
        now: NOW + 10,
        baseManifest: base
      }).approval
    };
  };

  await refuse(runAssistantUninstall({
    baseManifest: base, baseApproval: baseReview.approval, receipts: updated.receipts,
    uninstall: uninstall(false), adapters, history, now: NOW + 11
  }), 'data_deletion_acknowledgement_required', 'private data needs an explicit acknowledgement');

  await refuse(runAssistantUninstall({
    baseManifest: base, baseApproval: baseReview.approval, receipts: updated.receipts,
    uninstall: uninstall(true), adapters, now: NOW + 11
  }), 'base_required', 'an update base without its recorded history cannot be proven');

  const approvedUninstall = uninstall(true);
  const result = await runAssistantUninstall({
    baseManifest: base, baseApproval: baseReview.approval, receipts: updated.receipts,
    uninstall: approvedUninstall, adapters, history, now: NOW + 12
  });
  check('deletions run in reverse dependency order',
    result.plan.deletions.map(item => item.resourceKey).join(',') === 'worker,database',
    result.plan.deletions.map(item => item.resourceKey).join(','));
  check('the repository is retained and the owner steps are listed',
    result.retained.map(item => item.resourceKey).join(',') === 'repository' &&
    result.manualSteps.map(item => item.resourceKey).sort().join(',') === 'access_application,github_app');
  check('the service reaches uninstalled without touching owner code',
    result.lifecycle === 'uninstalled' &&
    adapters.mocks.github.deletedCount() === 0 &&
    adapters.mocks.cloudflare.deletedCount() === 2,
    'worker + database deleted, repository retained');
  const chain = verifyReceiptChain({
    manifest: approvedUninstall.manifest,
    approval: approvedUninstall.approval,
    receipts: [...updated.receipts, ...result.deletions],
    history: [
      ...history,
      {
        manifest: base,
        approval: baseReview.approval,
        receipts: updated.receipts.filter(receipt =>
          receipt.approvalDigest === baseReview.approval.approvalDigest)
      }
    ],
    now: NOW + 20
  });
  check('the three-phase receipt chain (install, update, uninstall) validates',
    chain.ok && chain.complete,
    chain.codes.map(code => code.code).join(',') || 'no codes');
}

// --------------------------------------------------------------------- drift
phase('the checked-in local plan cannot drift from the catalogue');
{
  const local = JSON.parse(await readFile(
    new URL('../../assistant/provisioning/manifest.json', import.meta.url), 'utf8'));
  const clean = compareProvisioningManifest({ local, manifest });
  check('the committed plan matches every catalogue resource', clean.ok,
    clean.entries.filter(entry => entry.status === 'deferred').length + ' deferred, 0 blocking');

  const drifted = structuredClone(local);
  drifted.resources = drifted.resources.map(resource => resource.id === 'assistant-repo'
    ? { ...resource, rollback: 'delete_if_created_this_run' }
    : resource);
  const bad = compareProvisioningManifest({ local: drifted, manifest });
  check('a rollback that would delete the owner repository is refused',
    !bad.ok && bad.blocking.includes('rollback_destroys_retained:repository'),
    bad.blocking.join(', '));

  const wrongProvider = structuredClone(local);
  wrongProvider.resources = wrongProvider.resources.map(resource => resource.id === 'assistant-repo'
    ? { ...resource, provider: 'cloudflare' }
    : resource);
  const providerDrift = compareProvisioningManifest({ local: wrongProvider, manifest });
  check('a local provider that differs from the catalogue is refused',
    !providerDrift.ok && providerDrift.blocking.includes('provider_drift:repository'),
    providerDrift.blocking.join(', '));
}

// ------------------------------------------------------------ owner status
phase('the local setup state projects onto shared lifecycle words');
{
  check('a completed stack is live', projectSetupState(withSteps(setupState(),
    ['preflight', 'repo', 'd1', 'worker', 'access', 'github-app', 'install', 'self-check'])).state === 'live');
  check('a paused Access step is pending_deployment',
    projectSetupState(withSteps(setupState(), ['preflight', 'repo', 'd1', 'worker'])).state === 'pending_deployment');
  check('upstream provenance is shown, not invented',
    UPSTREAM_SHA.length === 40 && /^[a-f0-9]{40}$/.test(UPSTREAM_SHA));
}

console.log('\nWS9 assistant integration: ' + record.passed + ' checks passed, ' +
  record.failed + ' failed.');
console.log('No network, no credential, no secret material. Mock providers only.');
