// WS9: the assistant manifest is the shared catalogue's manifest.
//
// These tests prove the assistant's provisioning inputs are projections of
// src/ws2-provisioning and src/ws3-security, not a second catalogue: the same
// manifest digest as the shared fixture, deterministic provider names, the
// shared scope request, the shared credential boundary and the shared
// lifecycle vocabulary.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ASSISTANT_CREDENTIAL_CLASSES,
  CONTRACT,
  assistantCredentialBoundary,
  assistantFacts,
  assistantFence,
  assistantLifecyclePath,
  assistantManifestDigest,
  assistantPlan,
  assistantScopePlan,
  assistantSourceArtifact,
  assistantSourcePin,
  assertAssistantScopeRequest,
  buildAssistantManifest,
  buildAssistantPreflight,
  buildAssistantReview,
  compareProvisioningManifest,
  projectSetupState
} from '../../assistant/provisioning/contract.mjs';
import { digestOf, getService, manifestDigest } from '../../src/ws2-provisioning/index.mjs';
import { makeManifest } from '../fixtures/ws2-provisioning/scenario.mjs';
import {
  ACCOUNT_ID, NOW, OWNER, SITE, UPSTREAM_SHA,
  fence, makeAssistantManifest, makeEvidence, reviewFor, setupState, withSteps
} from './scenario.mjs';

function rejectsCode(fn, code) {
  assert.throws(fn, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

test('the assistant manifest is the shared catalogue manifest', () => {
  const built = makeAssistantManifest();
  assert.equal(built.service, 'assistant');
  assert.equal(built.kind, 'provision');
  assert.equal(assistantManifestDigest(built), manifestDigest(built));
  // Same resource set and facts the shared fixture builds from the catalogue.
  const shared = makeManifest('assistant');
  assert.deepEqual(built.resources.map(entry => entry.key).sort(),
    shared.resources.map(entry => entry.key).sort());
  assert.deepEqual(built.facts, shared.facts);
  assert.deepEqual(built.artifact, shared.artifact);
  assert.equal(built.facts.durableCentralCredentials, false);
  assert.equal(built.facts.dataClassification, 'private');
  assert.equal(built.artifact.kind, 'none', 'the assistant publishes no files');
});

test('the upstream revision is bound to the manifest and the approval', () => {
  const pinned = makeAssistantManifest();
  const other = buildAssistantManifest({
    fence: fence(),
    upstreamSha: 'b'.repeat(40),
    resources: undefined,
    description: 'Willow Studio assistant',
    bindingsDigest: '3'.repeat(64),
    compatibilityDate: '2026-01-01',
    facts: assistantFacts()
  });
  assert.notEqual(assistantManifestDigest(pinned), assistantManifestDigest(other));
  const worker = pinned.resources.find(entry => entry.key === 'worker');
  assert.equal(worker.params.sourceSha256,
    assistantSourceArtifact({ upstreamSha: UPSTREAM_SHA }).sourceSha256);
  // Re-deriving from a revision that is not the approved one is refused.
  rejectsCode(() => assistantSourcePin({ manifest: pinned, upstreamSha: 'b'.repeat(40) }),
    'upstream_not_pinned');
  const bound = assistantSourcePin({ manifest: pinned, upstreamSha: UPSTREAM_SHA });
  assert.equal(bound.upstreamSha, UPSTREAM_SHA);
});

test('provider names and dependencies come from the catalogue, not the caller', () => {
  const manifest = makeAssistantManifest();
  const plan = assistantPlan({ manifest });
  const byKey = Object.fromEntries(plan.steps.map(step => [step.resourceKey, step]));

  assert.equal(byKey.repository.providerName, 'willow-studio-assistant');
  assert.equal(byKey.database.providerName, 'lo-assistant-willow-studio');
  assert.equal(byKey.worker.providerName, 'lo-assistant-willow-studio');
  assert.equal(byKey.repository.operationId, 'github.repository.create');
  assert.equal(byKey.database.operationId, 'cloudflare.d1.database.create');
  assert.equal(byKey.worker.operationId, 'cloudflare.workers.script.upload');
  assert.deepEqual(byKey.worker.dependsOn, ['database']);
  assert.equal(byKey.access_application.kind, 'manual');
  assert.equal(byKey.access_application.stepId, 'assistant-access-application');
  assert.equal(byKey.github_app.stepId, 'assistant-github-app');
  assert.ok(plan.order.indexOf('database') < plan.order.indexOf('worker'));
  assert.deepEqual(plan.providerSteps, ['database', 'repository', 'worker']);
  assert.equal(byKey.github_app.operationId, null, 'manual resources never get an operation');
  assert.equal(byKey.database.dataHolding, true, 'the D1 database holds private data');
});

test('a caller cannot add a resource, rename a provider object or smuggle a URL', () => {
  rejectsCode(() => assistantFence({
    ownerLogin: OWNER.login, ownerId: OWNER.id, accountId: 'short', siteSlug: SITE.slug
  }), 'invalid_fence');
  rejectsCode(() => assistantFence({
    ownerLogin: OWNER.login, ownerId: OWNER.id, accountId: ACCOUNT_ID, siteSlug: 'Bad Slug'
  }), 'invalid_fence');
  rejectsCode(() => buildAssistantManifest({
    fence: fence(),
    upstreamSha: UPSTREAM_SHA,
    resources: { attacher: {} },
    facts: assistantFacts()
  }), 'upstream_not_pinned');
  const params = Object.fromEntries(makeAssistantManifest().resources
    .map(entry => [entry.key, entry.params]));
  params.repository = { private: true, description: 'ok', url: 'https://evil.example' };
  rejectsCode(() => buildAssistantManifest({
    fence: fence(), upstreamSha: UPSTREAM_SHA, resources: params, facts: assistantFacts()
  }), 'invalid_operation_params');
});

test('the scope request is the assistant purpose and only the incremental scopes', () => {
  const scopes = assistantScopePlan();
  assert.equal(scopes.purpose, 'assistant');
  assert.deepEqual(scopes.plan.newScopes, ['ai.write', 'd1.write', 'workers-scripts.admin']);
  assert.deepEqual(scopes.plan.missingScopes, ['ai.write', 'd1.write', 'workers-scripts.admin']);
  assert.match(scopes.consent.body, /assistant database and Worker/);
  assert.match(scopes.consent.body, /GitHub App and Access application stay yours/);
  // Requesting what the plan allows is accepted; anything broader is refused.
  assert.equal(assertAssistantScopeRequest({ requested: scopes.plan.requestedScopes }), true);
  rejectsCode(() => assertAssistantScopeRequest({ requested: ['d1.write', 'zone.read'] }),
    'scope_not_least_privilege');
});

test('the credential boundary refuses a durable central customer credential', () => {
  const boundary = assistantCredentialBoundary();
  assert.equal(boundary.ok, true);
  assert.deepEqual(boundary.classes, ASSISTANT_CREDENTIAL_CLASSES);
  assert.equal(boundary.central, false);
});

test('preflight refuses a capability snapshot from another account and a withheld scope', () => {
  const manifest = makeAssistantManifest();
  const wrongAccount = makeEvidence({ cloudflare: { accountId: 'b'.repeat(32) } });
  assert.throws(() => buildAssistantPreflight({ manifest, now: NOW + 1, evidence: unwrap(wrongAccount) }),
    error => error.code === 'account_mismatch');

  const withheld = makeEvidence({ cloudflare: { scopes: ['d1.write', 'workers-scripts.admin'] } });
  const report = buildAssistantPreflight({ manifest, now: NOW + 1, evidence: unwrap(withheld) });
  assert.equal(report.status, 'blocked');
  assert.ok(report.blockingCodes.some(code => code.includes('ai.write')),
    JSON.stringify(report.blockingCodes));
});

test('an unacknowledged owner pause blocks approval instead of being assumed', () => {
  const manifest = makeAssistantManifest({ facts: { manualStepsAcknowledged: [] } });
  const preflight = buildAssistantPreflight({
    manifest, now: NOW + 1, evidence: unwrap(makeEvidence())
  });
  assert.equal(preflight.status, 'needs_manual_step');
  assert.equal(preflight.readyForApproval, true);
  assert.deepEqual(preflight.manualSteps.map(step => step.id).sort(),
    ['assistant-access-application', 'assistant-github-app']);
  assert.throws(() => buildAssistantReview({
    manifest, preflight, approvalId: '1a'.repeat(16), now: NOW + 1, upstreamSha: UPSTREAM_SHA
  }), error => error.code === 'manual_steps_not_acknowledged');
});

test('the review names the exact mutation set and both owner pauses', () => {
  const manifest = makeAssistantManifest();
  const review = reviewFor(manifest);
  assert.equal(review.ownerSummary.manifestDigest, assistantManifestDigest(manifest));
  assert.deepEqual(review.ownerSummary.resources.map(resource => resource.resourceKey).sort(),
    ['access_application', 'database', 'github_app', 'repository', 'worker']);
  const worker = review.ownerSummary.resources.find(resource => resource.resourceKey === 'worker');
  assert.equal(worker.action, 'cloudflare.workers.script.upload');
  assert.equal(worker.providerName, 'lo-assistant-willow-studio');
  assert.deepEqual(review.ownerSummary.manualSteps.map(step => step.id).sort(),
    ['assistant-access-application', 'assistant-github-app']);
  assert.deepEqual(review.ownerSummary.scope.newScopes,
    ['ai.write', 'd1.write', 'workers-scripts.admin']);
  assert.equal(review.ownerSummary.facts.durableCentralCredentials, false);
  assert.deepEqual(review.ownerSummary.lifecycle,
    ['draft', 'preflight_ready', 'awaiting_approval', 'approved', 'queued',
      'provisioning', 'pending_deployment', 'live']);
});

test('the lifecycle path is checked against the shared transition table', () => {
  assert.deepEqual(assistantLifecyclePath('uninstall'), ['live', 'uninstalling', 'uninstalled']);
  assert.deepEqual(assistantLifecyclePath('update'),
    ['live', 'updating', 'provisioning', 'pending_deployment', 'live']);
  rejectsCode(() => assistantLifecyclePath('destroy'), 'invalid_assistant_input');
});

test('the resumable CLI state projects onto shared lifecycle words', () => {
  assert.equal(projectSetupState(setupState()).state, 'draft');
  assert.equal(projectSetupState(setupState()).next, 'preflight');
  assert.equal(projectSetupState(withSteps(setupState(), ['preflight'])).state, 'provisioning');
  assert.equal(projectSetupState(withSteps(setupState(), ['preflight'])).next, 'repo');
  const applied = projectSetupState(withSteps(setupState(),
    ['preflight', 'repo', 'd1', 'worker']));
  assert.equal(applied.state, 'pending_deployment');
  assert.equal(applied.next, 'access');
  const waitingInstall = projectSetupState(withSteps(setupState(),
    ['preflight', 'repo', 'd1', 'worker', 'access', 'github-app']));
  assert.equal(waitingInstall.state, 'pending_deployment');
  assert.equal(waitingInstall.next, 'install');
  const waitingSelfCheck = projectSetupState(withSteps(setupState(),
    ['preflight', 'repo', 'd1', 'worker', 'access', 'github-app', 'install']));
  assert.equal(waitingSelfCheck.next, 'self-check');
  const live = projectSetupState(withSteps(setupState(),
    ['preflight', 'repo', 'd1', 'worker', 'access', 'github-app', 'install', 'self-check']));
  assert.equal(live.state, 'live');
  assert.equal(live.next, null);
  assert.equal(live.summary.terminal, false);
  const failed = projectSetupState({ ...setupState(), failure: 'd1_create_failed' });
  assert.equal(failed.state, 'failed');
  assert.equal(failed.next, 'resume');
  assert.equal(projectSetupState(setupState()).contract.catalog, CONTRACT.catalog);
});

test('a simulated dry run is never projected as live', () => {
  const steps = ['preflight', 'repo', 'd1', 'worker', 'access', 'github-app', 'install', 'self-check'];
  const completed = withSteps(setupState(), steps);
  assert.equal(projectSetupState(completed).state, 'live');

  const simulated = projectSetupState({ ...completed, simulated: true });
  assert.equal(simulated.simulated, true);
  assert.notEqual(simulated.state, 'live');
  assert.equal(simulated.next, 'deploy');

  const drySteps = {
    ...completed,
    steps: Object.fromEntries(Object.entries(completed.steps)
      .map(([id, value]) => [id, { ...value, dryRun: true }]))
  };
  const projected = projectSetupState(drySteps);
  assert.equal(projected.simulated, true);
  assert.notEqual(projected.state, 'live');
});

test('the checked-in local plan matches the shared catalogue', async () => {
  const { readFile } = await import('node:fs/promises');
  const local = JSON.parse(await readFile(
    new URL('../../assistant/provisioning/manifest.json', import.meta.url), 'utf8'));
  const report = compareProvisioningManifest({ local, manifest: makeAssistantManifest() });
  assert.equal(report.ok, true, JSON.stringify(report.blocking));
  assert.deepEqual(report.blocking, []);
  const statuses = report.entries.map(entry => entry.status);
  assert.ok(statuses.includes('deferred'), 'the preview Worker is an explicit follow-up');
  assert.ok(statuses.includes('manual'), 'Access and the GitHub App are owner actions');
  assert.ok(statuses.includes('binding'), 'worker secrets are bindings, not a resource');
  assert.equal(report.contract.ok, true);
  assert.equal(report.manifestDigest, assistantManifestDigest(makeAssistantManifest()));
});

// Make a capability snapshot acceptable to buildAssistantPreflight, which takes
// the evidence shape rather than the snapshot wrapper.
function unwrap(snapshot) {
  return {
    observedAt: snapshot.observedAt,
    expiresAt: snapshot.expiresAt,
    github: snapshot.providers.github,
    cloudflare: snapshot.providers.cloudflare
  };
}
