// WS2 provisioning-contract verification.
//
// The suite proves the contract, not a provider: no network call, no credential
// and no adapter implementation is exercised. It is deliberately adversarial —
// every test that approves something also shows what changes the approval.
//
// Run: node --test tests/ws2-provisioning-check.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws2 from '../src/ws2-provisioning/index.mjs';
import { SERVICES as WS1_SERVICES, SCOPE_BASELINE } from '../src/ws1-baseline/inventory.mjs';
import {
  ARTIFACT,
  FENCE,
  NOW,
  RESOURCE_PARAMS,
  appliedReceipts,
  artifactFor,
  commit,
  deletedReceipts,
  factsFor,
  file,
  makeManifest,
  makeSnapshot,
  makeUninstallManifest,
  serviceStateFor
} from './fixtures/ws2-provisioning/scenario.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src/ws2-provisioning');
const SERVICE_IDS = ws2.SERVICE_IDS;

function throwsCode(fn, code) {
  assert.throws(fn, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

function resourceOf(serviceId, key) {
  return ws2.getService(serviceId).resources.find(resource => resource.key === key);
}

function planItem(manifest, resourceKey) {
  return ws2.buildOperationPlan(manifest).resources.find(item => item.resourceKey === resourceKey);
}

function adapterContextFor(manifest, approval, resourceKey) {
  const service = ws2.getService(manifest.service);
  const descriptor = service.resources.find(resource => resource.key === resourceKey);
  const entry = manifest.resources.find(resource => resource.key === resourceKey);
  return {
    v: 1,
    operationId: descriptor.operations.apply,
    identity: ws2.resourceIdentity({
      fence: manifest.fence,
      serviceId: manifest.service,
      descriptor,
      params: entry.params
    }),
    params: entry.params,
    manifestDigest: ws2.manifestDigest(manifest),
    approvalDigest: approval.approvalDigest
  };
}

function approvedZip() {
  const manifest = makeManifest('zip_launch');
  const preflight = ws2.buildPreflightReport({
    manifest,
    capabilitySnapshot: makeSnapshot(),
    now: NOW + 1
  });
  const approval = ws2.buildApprovalRequest({
    manifest,
    preflight,
    approvalId: 'a'.repeat(32),
    issuedAt: NOW + 1,
    expiresAt: NOW + 600
  });
  return { manifest, preflight, approval };
}

// ---------------------------------------------------------------------------
// Catalogue and coverage
// ---------------------------------------------------------------------------

test('the catalogue covers every WS1 service exactly once and is valid', () => {
  assert.deepEqual(ws2.validateServiceCatalog(), []);
  assert.deepEqual(SERVICE_IDS, WS1_SERVICES.map(service => service.id));
  assert.equal(new Set(SERVICE_IDS).size, SERVICE_IDS.length);
  assert.equal(ws2.SERVICE_CATALOG_VERSION, 1);
  for (const service of ws2.SERVICES) {
    assert.equal(service.v, ws2.SERVICE_CATALOG_VERSION);
    assert.ok(service.resources.length > 0);
    assert.ok(service.summary.length > 20);
  }
});

test('the operation registry is closed and every operation is reachable', () => {
  const used = new Set();
  for (const service of ws2.SERVICES) {
    for (const resource of service.resources) {
      for (const operation of Object.values(resource.operations)) {
        if (operation) used.add(operation);
      }
    }
  }
  assert.deepEqual([...used].sort(), [...ws2.OPERATION_IDS].sort());
  for (const id of ws2.OPERATION_IDS) {
    const operation = ws2.getOperation(id);
    assert.equal(operation.id, id);
    assert.equal(operation.v, ws2.OPERATION_VERSION);
    assert.ok(['read', 'create', 'mutate', 'delete'].includes(operation.effect), id + ': effect');
    assert.equal(operation.mutating, operation.effect !== 'read');
    assert.equal(operation.requiresApproval, operation.effect !== 'read');
    assert.ok(operation.input && typeof operation.input === 'object');
  }
});

test('service dependencies are declared, acyclic and ordered', () => {
  const graph = ws2.buildServiceGraph();
  assert.deepEqual([...graph.nodes].sort(), [...SERVICE_IDS].sort());
  assert.equal(graph.order[0], 'zip_launch');
  assert.ok(graph.order.indexOf('domain') < graph.order.indexOf('email_routing'));

  for (const id of SERVICE_IDS) {
    for (const dependency of ws2.getService(id).dependsOn) {
      assert.ok(SERVICE_IDS.includes(dependency), id + ': unknown dependency ' + dependency);
      assert.ok(graph.order.indexOf(dependency) < graph.order.indexOf(id),
        id + ': dependency must precede service');
    }
  }

  assert.deepEqual(ws2.transitiveDependencies('email_routing'), ['domain', 'zip_launch']);
  assert.deepEqual(ws2.transitiveDependencies('zip_launch'), []);
  assert.equal(ws2.assertServiceDependenciesReady('forms', ['zip_launch']), true);
  throwsCode(() => ws2.assertServiceDependenciesReady('forms', []), 'service_dependency_not_ready');
  throwsCode(() => ws2.assertServiceDependenciesReady('email_routing', ['zip_launch']),
    'service_dependency_not_ready');
});

test('every incremental scope stays inside the WS1 baseline', () => {
  const githubAllowed = new Set(
    SCOPE_BASELINE.github.appPermissions.join(' ').match(/[a-z_]+:[a-z]+/g)
  );
  const cloudflareAllowed = new Set([
    ...SCOPE_BASELINE.cloudflare.base,
    ...SCOPE_BASELINE.cloudflare.incrementalForms,
    ...SCOPE_BASELINE.cloudflare.incrementalAssistant
  ]);
  const allowed = { github: githubAllowed, cloudflare: cloudflareAllowed };
  const check = (requirement, label) => {
    if (requirement.kind === 'connection') {
      assert.ok(['github', 'cloudflare'].includes(requirement.provider), label + ': provider');
      return;
    }
    if (requirement.kind === 'scope') {
      assert.ok(allowed[requirement.provider], label + ': provider');
      for (const scope of requirement.values) {
        assert.ok(allowed[requirement.provider].has(scope), label + ': scope outside baseline ' + scope);
      }
      return;
    }
    if (requirement.kind === 'feature') {
      assert.ok(typeof requirement.value === 'string' && requirement.value.length > 0, label + ': feature');
    }
    if (requirement.kind === 'manual') {
      assert.match(requirement.id, /^[a-z][a-z0-9-]{0,63}$/, label + ': manual step id');
      assert.ok(requirement.description.length > 10, label + ': manual description');
    }
  };
  for (const service of ws2.SERVICES) {
    service.requires.forEach(requirement => check(requirement, service.id));
    for (const resource of service.resources) {
      resource.requires.forEach(requirement => check(requirement, service.id + '.' + resource.key));
    }
  }
  assert.equal(SCOPE_BASELINE.durableCentralCredentials, false);
});

// ---------------------------------------------------------------------------
// Versioned service manifest
// ---------------------------------------------------------------------------

test('every service builds a versioned, deterministic manifest', () => {
  for (const id of SERVICE_IDS) {
    const first = makeManifest(id);
    const second = makeManifest(id);
    assert.equal(first.v, ws2.MANIFEST_VERSION);
    assert.equal(first.manifestVersion, ws2.SERVICE_CATALOG_VERSION);
    assert.equal(first.kind, 'provision');
    assert.ok(Object.isFrozen(first));
    assert.deepEqual(first, second);
    assert.equal(ws2.manifestDigest(first), ws2.manifestDigest(second));
    assert.match(ws2.manifestDigest(first), /^[a-f0-9]{64}$/);

    const roundTrip = ws2.validateManifest(JSON.parse(JSON.stringify(first)));
    assert.equal(ws2.manifestDigest(roundTrip), ws2.manifestDigest(first));
  }
  throwsCode(() => ws2.createServiceManifest({ service: 'nope', fence: FENCE }), 'unknown_service');
});

test('a manifest version or catalogue version mismatch is rejected', () => {
  const manifest = makeManifest('zip_launch');
  throwsCode(() => ws2.validateManifest({ ...manifest, v: 2 }), 'manifest_version_unsupported');
  throwsCode(() => ws2.validateManifest({ ...manifest, manifestVersion: 2 }),
    'manifest_version_unsupported');
  throwsCode(() => ws2.validateManifest({ ...manifest, kind: 'destroy' }), 'invalid_manifest');
});

test('manifest resources are closed: no additions, no omissions, no duplicates', () => {
  const zip = makeManifest('zip_launch');
  const withoutFiles = { ...zip, resources: zip.resources.filter(entry => entry.key !== 'files') };
  throwsCode(() => ws2.validateManifest(withoutFiles), 'missing_resource');

  const withExtra = { ...zip, resources: [...zip.resources, { key: 'extra', params: {} }] };
  throwsCode(() => ws2.validateManifest(withExtra), 'unknown_resource');

  const duplicated = { ...zip, resources: [...zip.resources, zip.resources[0]] };
  throwsCode(() => ws2.validateManifest(duplicated), 'duplicate_resource');

  throwsCode(() => ws2.createServiceManifest({
    service: 'zip_launch', fence: FENCE, resources: { ...RESOURCE_PARAMS.zip_launch, hidden: {} },
    artifact: ARTIFACT
  }), 'unknown_resource');

  const unknownResource = { ...zip, resources: [{ key: 'pages_domain', params: { hostname: 'willow.example' } }] };
  throwsCode(() => ws2.validateManifest(unknownResource), 'unknown_resource');
});

test('a manifest cannot describe a provider call or carry a credential', () => {
  throwsCode(() => ws2.assertManifestSafe({ note: 'https://api.github.com/user' }),
    'manifest_provider_call_forbidden');
  throwsCode(() => ws2.assertManifestSafe({ endpoint: '/user/repos' }),
    'manifest_provider_call_forbidden');
  throwsCode(() => ws2.assertManifestSafe({ headers: { accept: 'x' } }),
    'manifest_provider_call_forbidden');
  throwsCode(() => ws2.assertManifestSafe({ token: 'value' }), 'manifest_secret_field');
  throwsCode(() => ws2.assertManifestSafe({ nested: [{ private_key: 'x' }] }),
    'manifest_secret_field');
  throwsCode(() => ws2.assertNoCredentialMaterial({ provider: { provider: 'github', url: 'https://x' } }),
    'manifest_provider_call_forbidden');

  const manifest = makeManifest('zip_launch');
  throwsCode(() => ws2.validateManifest({ ...manifest, url: 'https://api.github.com' }),
    'manifest_unknown_field');
  throwsCode(() => ws2.validateManifest({ ...manifest, provider: 'github' }),
    'manifest_unknown_field');
});

test('operation parameters are typed, bounded and reject provider-call fields', () => {
  const params = RESOURCE_PARAMS.zip_launch.files;
  throwsCode(() => ws2.assertOperationParams('github.files.commit', { ...params, url: 'x' }),
    'invalid_operation_params');
  throwsCode(() => ws2.assertOperationParams('github.files.commit', { ...params, gitRef: 'main' }),
    'invalid_operation_params');
  throwsCode(() => ws2.assertOperationParams('github.files.commit', { ...params, expectedHeadOid: 'abc' }),
    'invalid_operation_params');
  throwsCode(() => ws2.assertOperationParams('github.files.commit', {
    ...params, files: [{ path: 'public/../secrets.txt', sha256: 'a'.repeat(64), bytes: 1 }]
  }), 'invalid_operation_params');
  throwsCode(() => ws2.assertOperationParams('github.files.commit', {
    ...params, files: [{ path: 'public//index.html', sha256: 'a'.repeat(64), bytes: 1 }]
  }), 'invalid_operation_params');
  throwsCode(() => ws2.assertOperationParams('github.files.commit', {
    ...params, files: [{ path: 'public/' + 'a'.repeat(300), sha256: 'a'.repeat(64), bytes: 1 }]
  }), 'invalid_operation_params');
  throwsCode(() => ws2.assertOperationParams('github.repository.create', {
    private: true, description: 'x'.repeat(200)
  }), 'invalid_operation_params');
  throwsCode(() => ws2.assertOperationParams('cloudflare.pages.domain.attach', {
    hostname: 'Willow.Example'
  }), 'invalid_operation_params');

  assert.equal(ws2.assertOperationParams('github.files.commit', params), params);
  assert.equal(ws2.assertOperationParams('cloudflare.pages.domain.attach', { hostname: 'willow.example' })
    .hostname, 'willow.example');
  const redirects = makeManifest('redirects');
  assert.equal(redirects.resources[0].params.files[0].path, 'public/_redirects');
  assert.deepEqual(ws2.validateOperationParams('github.files.commit', params), { ok: true, issues: [] });
  throwsCode(() => ws2.getOperation('http.request'), 'unknown_operation');
});

test('facts enforce classification, retention, deletion and no central credentials', () => {
  throwsCode(() => makeManifest('zip_launch', { facts: factsFor('zip_launch', { dataClassification: 'personal' }) }),
    'facts_policy_mismatch');
  throwsCode(() => makeManifest('zip_launch', { facts: factsFor('zip_launch', { retentionDays: 30 }) }),
    'facts_policy_mismatch');
  throwsCode(() => makeManifest('forms', { facts: factsFor('forms', { dataClassification: 'none' }) }),
    'facts_policy_mismatch');
  throwsCode(() => makeManifest('forms', { facts: factsFor('forms', { deletionPlan: 'owner-delete' }) }),
    'facts_policy_mismatch');
  throwsCode(() => makeManifest('zip_launch', {
    facts: factsFor('zip_launch', { durableCentralCredentials: true })
  }), 'durable_credentials_forbidden');
  throwsCode(() => makeManifest('zip_launch', {
    facts: factsFor('zip_launch', { manualStepsAcknowledged: ['not-a-step'] })
  }), 'unknown_manual_step');

  const manifest = makeManifest('forms');
  assert.equal(manifest.facts.durableCentralCredentials, false);
  assert.equal(manifest.facts.dataClassification, 'personal');
  assert.equal(manifest.facts.retentionDays, 30);
  assert.equal(manifest.facts.deletionPlan, 'time-bound');
  assert.deepEqual(manifest.facts.manualStepsAcknowledged,
    [ws2.manualRequirements('forms')[0].id]);
});

test('read-only services carry a none artifact and no approval-requiring operation', () => {
  const manifest = makeManifest('previews');
  assert.equal(ws2.getService('previews').mutates, false);
  assert.deepEqual(manifest.artifact, { kind: 'none', digest: null, bytes: 0, fileCount: 0 });
  const operation = ws2.operationFor(manifest, 'preview_policy');
  assert.equal(operation.id, 'cloudflare.pages.preview_policy.verify');
  assert.equal(operation.effect, 'read');
  assert.equal(operation.mutating, false);
  assert.equal(operation.requiresApproval, false);
  throwsCode(() => makeManifest('previews', { artifact: ARTIFACT }), 'invalid_artifact');
  throwsCode(() => makeManifest('zip_launch', {
    artifact: { kind: 'none', digest: null, bytes: 0, fileCount: 0 }
  }), 'artifact_required');
});

// ---------------------------------------------------------------------------
// Deterministic identity and provider names
// ---------------------------------------------------------------------------

test('resource identity is deterministic and changes only with identity inputs', () => {
  const repository = resourceOf('zip_launch', 'repository');
  const identity = ws2.resourceIdentity({
    fence: FENCE,
    serviceId: 'zip_launch',
    descriptor: repository,
    params: RESOURCE_PARAMS.zip_launch.repository
  });
  assert.equal(identity.providerName, 'esp-willow-studio');
  assert.match(identity.identityDigest, /^[a-f0-9]{64}$/);
  assert.match(identity.idempotencyKey, /^[a-f0-9]{64}$/);
  assert.notEqual(identity.identityDigest, identity.idempotencyKey);
  assert.ok(Object.isFrozen(identity));

  const again = ws2.resourceIdentity({
    fence: FENCE,
    serviceId: 'zip_launch',
    descriptor: repository,
    params: RESOURCE_PARAMS.zip_launch.repository
  });
  assert.deepEqual(identity, again);

  const otherSite = { ...FENCE, site: { id: 'site_cedar', slug: 'cedar-co' } };
  const moved = ws2.resourceIdentity({
    fence: otherSite,
    serviceId: 'zip_launch',
    descriptor: repository,
    params: RESOURCE_PARAMS.zip_launch.repository
  });
  assert.notEqual(moved.identityDigest, identity.identityDigest);
  assert.equal(moved.providerName, 'esp-cedar-co');

  const files = resourceOf('zip_launch', 'files');
  const main = ws2.resourceIdentity({
    fence: FENCE, serviceId: 'zip_launch', descriptor: files, params: RESOURCE_PARAMS.zip_launch.files
  });
  const preview = ws2.resourceIdentity({
    fence: FENCE,
    serviceId: 'zip_launch',
    descriptor: files,
    params: { ...RESOURCE_PARAMS.zip_launch.files, branch: 'preview/one' }
  });
  assert.notEqual(main.identityDigest, preview.identityDigest);
  assert.equal(main.providerName, 'esp-willow-studio#main');

  // Artifact bytes are not identity: changing what is published must not
  // silently create a second repository.
  const otherArtifact = makeManifest('zip_launch', { artifact: { ...ARTIFACT, digest: 'b'.repeat(64) } });
  assert.equal(planItem(otherArtifact, 'repository').identityDigest,
    planItem(makeManifest('zip_launch'), 'repository').identityDigest);
});

test('provider names are unique, catalog-derived and stable for every service', () => {
  const expected = {
    'zip_launch.pages_project': 'esp-willow-studio-site',
    'forms.database': 'esp-willow-studio-site-forms',
    'forms.worker': 'esp-willow-studio-site-form',
    'redirects.redirects_file': 'esp-willow-studio#public/_redirects',
    'domain.pages_domain': 'willow.example',
    'email_routing.email_rule': 'contact@willow.example',
    'analytics.analytics_site': 'willow.example',
    'assistant.database': 'lo-assistant-willow-studio',
    'assistant.worker': 'lo-assistant-willow-studio'
  };
  for (const [key, name] of Object.entries(expected)) {
    const [serviceId, resourceKey] = key.split('.');
    const manifest = makeManifest(serviceId);
    const item = planItem(manifest, resourceKey);
    assert.equal(item.providerName, name, key);
    assert.match(item.identityDigest, /^[a-f0-9]{64}$/);
  }

  const manifest = makeManifest('zip_launch');
  const names = ws2.buildOperationPlan(manifest).resources.map(item => item.providerName);
  assert.equal(new Set(names).size, names.length);
});

test('a fence names exactly one owner, account and site', () => {
  assert.match(ws2.fenceDigest(FENCE), /^[a-f0-9]{64}$/);
  assert.equal(ws2.fenceDigest(FENCE), ws2.fenceDigest({ ...FENCE }));
  throwsCode(() => ws2.validateFence({ ...FENCE, extra: true }), 'invalid_fence');
  throwsCode(() => ws2.validateFence({
    ...FENCE, owner: { ...FENCE.owner, provider: 'gitlab' }
  }), 'invalid_fence');
  throwsCode(() => ws2.validateFence({
    ...FENCE, account: { ...FENCE.account, accountId: 'short' }
  }), 'invalid_fence');
  throwsCode(() => ws2.validateFence({
    ...FENCE, site: { id: 'site_x', slug: 'Not A Slug' }
  }), 'invalid_fence');
  throwsCode(() => ws2.resourceIdentity({
    fence: FENCE, serviceId: 'zip_launch', descriptor: resourceOf('zip_launch', 'files'), params: {}
  }), 'missing_identity_param');
});

test('an identity change is refused rather than treated as an update', () => {
  const repository = resourceOf('zip_launch', 'repository');
  const identity = ws2.resourceIdentity({
    fence: FENCE, serviceId: 'zip_launch', descriptor: repository, params: {}
  });
  assert.equal(ws2.assertIdentityStable(identity, { ...identity }), true);
  throwsCode(() => ws2.assertIdentityStable(identity, { ...identity, providerName: 'other' }),
    'identity_changed');
  throwsCode(() => ws2.assertIdentityStable(identity, { ...identity, identityDigest: 'f'.repeat(64) }),
    'identity_changed');
});

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

test('lifecycle follows the owner-observable path and refuses skipped transitions', () => {
  assert.equal(ws2.initialState(), 'draft');
  let state = 'draft';
  for (const event of ['preflight_ready', 'request_approval', 'approve', 'enqueue', 'start', 'deployed', 'verified']) {
    state = ws2.applyEvent(state, event);
  }
  assert.equal(state, 'live');
  assert.equal(ws2.summarizeLifecycle(state).terminal, false);
  assert.equal(ws2.summarizeLifecycle(state).ownerObservable, true);

  for (const ownerState of ['queued', 'provisioning', 'pending_deployment', 'live', 'failed', 'needs_reauthorization']) {
    assert.ok(ws2.LIFECYCLE_STATES.includes(ownerState), ownerState);
    assert.equal(ws2.isOwnerObservable(ownerState), true, ownerState);
  }
  for (const hidden of ['draft', 'preflight_ready', 'awaiting_approval', 'approved']) {
    assert.equal(ws2.isOwnerObservable(hidden), false, hidden);
  }

  throwsCode(() => ws2.assertTransition('live', 'queued'), 'invalid_transition');
  throwsCode(() => ws2.assertTransition('draft', 'live'), 'invalid_transition');
  throwsCode(() => ws2.assertTransition('draft', 'shipped'), 'unknown_state');
  throwsCode(() => ws2.applyEvent('draft', 'teleport'), 'unknown_event');

  const uninstallPath = ['live', 'uninstalling', 'uninstalled'];
  for (let index = 1; index < uninstallPath.length; index += 1) {
    assert.equal(ws2.assertTransition(uninstallPath[index - 1], uninstallPath[index]),
      uninstallPath[index]);
  }
  assert.equal(ws2.summarizeLifecycle('uninstalled').terminal, true);
});

test('resource lifecycle states are checked, including manual and cascade', () => {
  const path = ['pending', 'applying', 'applied', 'deleting', 'deleted'];
  for (let index = 1; index < path.length; index += 1) {
    assert.equal(ws2.assertResourceTransition(path[index - 1], path[index]), path[index]);
  }
  for (const state of ['retained', 'skipped', 'manual', 'cascade', 'partial']) {
    assert.ok(ws2.RESOURCE_STATES.includes(state), state);
  }
  throwsCode(() => ws2.assertResourceTransition('applied', 'applying'), 'invalid_resource_transition');
  throwsCode(() => ws2.assertResourceTransition('pending', 'live'), 'unknown_resource_state');
});

// ---------------------------------------------------------------------------
// Capability / preflight report
// ---------------------------------------------------------------------------

test('preflight is ready only with fresh, fenced, complete evidence', () => {
  for (const id of SERVICE_IDS) {
    const manifest = makeManifest(id);
    const report = ws2.buildPreflightReport({
      manifest,
      capabilitySnapshot: makeSnapshot(),
      now: NOW + 10
    });
    assert.equal(report.status, 'ready', id + ': ' + report.blockingCodes.join(','));
    assert.equal(report.readyForApproval, true, id);
    assert.equal(report.canProvision, true, id);
    assert.equal(report.digest.length, 64);
    assert.equal(ws2.preflightDigest(report), report.digest);
    assert.equal(ws2.assertPreflightMatches(report, manifest, NOW + 10), true);
  }
});

test('preflight blocks on a missing grant and explains the owner action', () => {
  const manifest = makeManifest('zip_launch');
  const report = ws2.buildPreflightReport({
    manifest,
    capabilitySnapshot: makeSnapshot({ providers: { github: { scopes: ['contents:write'] } } }),
    now: NOW + 10
  });
  assert.equal(report.status, 'blocked');
  assert.equal(report.canProvision, false);
  assert.equal(report.readyForApproval, false);
  assert.ok(report.blockingCodes.includes('scope_missing:repository_creation:write|administration:write'));
  const missing = report.requirements.filter(item => item.state === 'missing');
  assert.ok(missing.some(item => item.provider === 'github'));
});

test('preflight reports a manual step without calling it blocked', () => {
  const manifest = makeManifest('forms', {
    facts: factsFor('forms', { manualStepsAcknowledged: [] })
  });
  const report = ws2.buildPreflightReport({
    manifest,
    capabilitySnapshot: makeSnapshot(),
    now: NOW + 10
  });
  assert.equal(report.status, 'needs_manual_step');
  assert.equal(report.readyForApproval, true);
  assert.equal(report.canProvision, false);
  assert.deepEqual(report.manualSteps.map(step => step.id), ['forms-cost-privacy-acknowledgement']);
  assert.ok(report.blockingCodes.some(code => code.startsWith('manual_step_required:')));
});

test('preflight rejects stale, future or mis-fenced evidence', () => {
  const manifest = makeManifest('zip_launch');
  const stale = ws2.buildPreflightReport({
    manifest,
    capabilitySnapshot: makeSnapshot({ expiresAt: NOW + 100 }),
    now: NOW + 101
  });
  assert.equal(stale.status, 'stale_evidence');
  assert.ok(stale.blockingCodes.includes('evidence_stale'));

  const expired = ws2.buildPreflightReport({
    manifest,
    capabilitySnapshot: makeSnapshot(),
    now: NOW + 901
  });
  assert.equal(expired.status, 'stale_evidence');

  const future = ws2.buildPreflightReport({
    manifest,
    capabilitySnapshot: makeSnapshot({ observedAt: NOW + 100, expiresAt: NOW + 200 }),
    now: NOW
  });
  assert.equal(future.status, 'stale_evidence');

  const otherFence = {
    ...FENCE,
    account: { provider: 'cloudflare', accountId: 'b'.repeat(32) },
    site: { id: 'site_other', slug: 'other-site' }
  };
  const mismatch = ws2.buildPreflightReport({
    manifest,
    capabilitySnapshot: makeSnapshot({
      fence: otherFence,
      providers: { cloudflare: { accountId: 'b'.repeat(32) } }
    }),
    now: NOW + 10
  });
  assert.equal(mismatch.status, 'fence_mismatch');
  assert.equal(mismatch.canProvision, false);
  assert.ok(mismatch.requirements.every(item => item.state === 'unknown' || item.kind === 'manual'));

  throwsCode(() => ws2.buildPreflightReport({
    manifest,
    capabilitySnapshot: makeSnapshot({ providers: { cloudflare: { accountId: 'b'.repeat(32) } } }),
    now: NOW + 10
  }), 'account_mismatch');
});

test('a preflight report digest is integrity-checked, not trusted', () => {
  const { manifest, preflight } = approvedZip();
  const tampered = { ...preflight, blockingCodes: ['tampered'] };
  throwsCode(() => ws2.assertPreflightMatches(tampered, manifest, NOW + 10), 'preflight_digest_mismatch');
  throwsCode(() => ws2.assertPreflightMatches(preflight, manifest, NOW + 700), 'preflight_stale');

  const flags = { ...preflight, canProvision: true, status: 'blocked' };
  throwsCode(() => ws2.assertPreflightMatches(flags, manifest, NOW + 10), 'invalid_preflight');
});

// ---------------------------------------------------------------------------
// Exact approval digest
// ---------------------------------------------------------------------------

test('approval binds the exact manifest, facts, artifact, scope and preflight', () => {
  const { manifest, preflight, approval } = approvedZip();
  const verified = ws2.verifyApproval({ approval, manifest, preflight, now: NOW + 10 });
  assert.deepEqual(verified, { ok: true, approvalId: 'a'.repeat(32), decision: 'provision' });
  assert.equal(ws2.approvalDigest(approval), approval.approvalDigest);
  assert.match(approval.approvalDigest, /^[a-f0-9]{64}$/);
  assert.equal(approval.singleUse, true);
  assert.equal(approval.service, 'zip_launch');
  assert.equal(approval.decision, 'provision');
  assert.deepEqual(approval.scope.dependencies, []);
  assert.ok(approval.scope.resources.some(item => item.key === 'repository'));
  assert.equal(approval.scope.resources.find(item => item.key === 'analytics_site').ownership, 'customer');
  assert.deepEqual(approval.manualSteps, []);
});

test('any change to the approved state invalidates the approval', () => {
  const { manifest, preflight, approval } = approvedZip();

  const changedArtifact = makeManifest('zip_launch', {
    artifact: { ...ARTIFACT, digest: 'b'.repeat(64) }
  });
  assert.equal(ws2.verifyApproval({
    approval, manifest: changedArtifact, preflight, now: NOW + 10
  }).code, 'manifest_changed');

  const changedParams = makeManifest('zip_launch', {
    resources: {
      ...RESOURCE_PARAMS.zip_launch,
      pages_project: { ...RESOURCE_PARAMS.zip_launch.pages_project, analytics: false }
    }
  });
  assert.equal(ws2.verifyApproval({
    approval, manifest: changedParams, preflight, now: NOW + 10
  }).code, 'manifest_changed');

  const changedScope = { ...approval, scope: { ...approval.scope, destructive: ['repository'] } };
  assert.equal(ws2.verifyApproval({
    approval: changedScope, manifest, preflight, now: NOW + 10
  }).code, 'scope_changed');

  const tamperedPreflight = { ...preflight, status: 'blocked' };
  assert.equal(ws2.verifyApproval({
    approval, manifest, preflight: tamperedPreflight, now: NOW + 10
  }).code, 'invalid_preflight');

  const tamperedDigest = { ...preflight, blockingCodes: ['tampered'] };
  assert.equal(ws2.verifyApproval({
    approval, manifest, preflight: tamperedDigest, now: NOW + 10
  }).code, 'preflight_digest_mismatch');

  assert.equal(ws2.verifyApproval({
    approval, manifest, preflight, now: NOW + 600
  }).code, 'approval_expired');
  assert.equal(ws2.verifyApproval({
    approval, manifest, preflight, now: NOW + 10, consumedApprovalIds: [approval.approvalId]
  }).code, 'approval_consumed');

  // A hostile envelope is rejected, not allowed to crash the verifier.
  assert.equal(ws2.verifyApproval({
    approval: { ...approval, manualSteps: null }, manifest, preflight, now: NOW + 10
  }).code, 'invalid_approval');
  assert.equal(ws2.verifyApproval({
    approval: { ...approval, scope: { ...approval.scope, resources: 'x' } },
    manifest, preflight, now: NOW + 10
  }).code, 'invalid_approval');
  assert.equal(ws2.verifyApproval({
    approval: { ...approval, approvalDigest: undefined }, manifest, preflight, now: NOW + 10
  }).code, 'approval_mismatch');
});

test('approval cannot be built for blocked evidence or unacknowledged manual steps', () => {
  const blockedManifest = makeManifest('zip_launch');
  const blocked = ws2.buildPreflightReport({
    manifest: blockedManifest,
    capabilitySnapshot: makeSnapshot({ providers: { github: { scopes: [] } } }),
    now: NOW + 10
  });
  throwsCode(() => ws2.buildApprovalRequest({
    manifest: blockedManifest, preflight: blocked,
    approvalId: 'c'.repeat(32), issuedAt: NOW + 1, expiresAt: NOW + 600
  }), 'preflight_not_ready');

  const forms = makeManifest('forms', { facts: factsFor('forms', { manualStepsAcknowledged: [] }) });
  const manual = ws2.buildPreflightReport({
    manifest: forms, capabilitySnapshot: makeSnapshot(), now: NOW + 10
  });
  throwsCode(() => ws2.buildApprovalRequest({
    manifest: forms, preflight: manual,
    approvalId: 'c'.repeat(32), issuedAt: NOW + 1, expiresAt: NOW + 600
  }), 'manual_steps_not_acknowledged');

  const { manifest, preflight } = approvedZip();
  throwsCode(() => ws2.buildApprovalRequest({
    manifest, preflight, approvalId: 'c'.repeat(32), issuedAt: NOW + 1, expiresAt: NOW + 4000
  }), 'invalid_approval_time');
  throwsCode(() => ws2.buildApprovalRequest({
    manifest, preflight, approvalId: 'short', issuedAt: NOW + 1, expiresAt: NOW + 600
  }), 'invalid_approval_id');
  throwsCode(() => ws2.buildApprovalRequest({
    manifest, preflight, approvalId: 'c'.repeat(32), issuedAt: NOW + 600, expiresAt: NOW + 1
  }), 'invalid_approval_time');
});

test('an approval is tenant-fenced and single-use', () => {
  const { approval } = approvedZip();
  const { manifest, preflight } = approvedZip();
  const otherFence = { ...FENCE, site: { id: 'site_other', slug: 'other-site' } };
  const foreign = makeManifest('zip_launch', { fence: otherFence });
  assert.equal(ws2.verifyApproval({
    approval, manifest: foreign, preflight, now: NOW + 10
  }).code, 'fence_mismatch');
  assert.equal(ws2.verifyApproval({
    approval, manifest, preflight, now: NOW + 10
  }).ok, true);
});

// ---------------------------------------------------------------------------
// Dependency graph and operation plan
// ---------------------------------------------------------------------------

test('resource execution order is deterministic and dependency-safe', () => {
  const zip = makeManifest('zip_launch');
  const graph = ws2.buildResourceGraph(zip);
  assert.deepEqual(graph.order, ['repository', 'files', 'pages_project', 'analytics_site']);
  assert.deepEqual(graph.edges.map(edge => edge.from + '>' + edge.to), [
    'files>pages_project', 'pages_project>analytics_site',
    'repository>files', 'repository>pages_project'
  ]);

  const withoutAnalytics = makeManifest('zip_launch', {
    resources: {
      repository: RESOURCE_PARAMS.zip_launch.repository,
      files: RESOURCE_PARAMS.zip_launch.files,
      pages_project: RESOURCE_PARAMS.zip_launch.pages_project
    }
  });
  assert.deepEqual(ws2.buildOperationPlan(withoutAnalytics).order,
    ['repository', 'files', 'pages_project']);

  const forms = makeManifest('forms');
  const formsPlan = ws2.buildOperationPlan(forms);
  assert.ok(formsPlan.order.indexOf('database') < formsPlan.order.indexOf('worker'));
  assert.ok(formsPlan.order.indexOf('schema') < formsPlan.order.indexOf('worker'));
  assert.ok(formsPlan.order.indexOf('turnstile_widget') < formsPlan.order.indexOf('worker'));
  assert.deepEqual(ws2.buildOperationPlan(forms), ws2.buildOperationPlan(makeManifest('forms')));
  assert.equal(formsPlan.manifestDigest, ws2.manifestDigest(forms));
});

test('a manifest that removes a required dependency cannot be executed', () => {
  const manifest = makeManifest('forms');
  const broken = { ...manifest, resources: manifest.resources.filter(entry => entry.key !== 'database') };
  throwsCode(() => ws2.buildResourceGraph(broken), 'missing_resource');
});

// ---------------------------------------------------------------------------
// Receipts
// ---------------------------------------------------------------------------

test('a complete receipt chain resumes nothing and needs no reconciliation', () => {
  const { manifest, approval } = approvedZip();
  const receipts = appliedReceipts({ manifest, approval });
  const chain = ws2.verifyReceiptChain({ manifest, approval, receipts, now: NOW + 100 });
  assert.equal(chain.ok, true);
  assert.equal(chain.complete, true);
  assert.deepEqual(chain.codes, []);
  assert.deepEqual(chain.resumeFrom, []);
  assert.deepEqual(chain.requiresReconciliation, []);
  assert.equal(chain.receiptCount, receipts.length);
  assert.ok(chain.nextActions.every(item => item.action === 'none'));
});

test('an interrupted chain resumes only the missing resources', () => {
  const { manifest, approval } = approvedZip();
  const all = appliedReceipts({ manifest, approval });
  const receipts = all.filter(receipt =>
    !['pages_project', 'analytics_site'].includes(receipt.resourceKey));
  const chain = ws2.verifyReceiptChain({ manifest, approval, receipts, now: NOW + 100 });
  assert.equal(chain.complete, false);
  assert.deepEqual(chain.resumeFrom, ['pages_project', 'analytics_site']);
  assert.deepEqual(chain.nextActions.filter(item => item.action === 'apply').map(item => item.resourceKey),
    ['pages_project', 'analytics_site']);
});

test('a retryable failure resumes, and a second terminal application is refused', () => {
  const { manifest, approval } = approvedZip();
  const all = appliedReceipts({ manifest, approval });
  const failed = all.map(receipt => receipt.resourceKey === 'pages_project'
    ? {
      ...receipt,
      attempt: 2,
      outcome: 'failed',
      output: null,
      error: { code: 'provider_unavailable', retryable: true }
    }
    : receipt);
  const resumed = ws2.verifyReceiptChain({ manifest, approval, receipts: failed, now: NOW + 100 });
  assert.equal(resumed.complete, false);
  assert.equal(resumed.resources.pages_project.state, 'failed');
  assert.equal(resumed.resources.pages_project.retryable, true);
  assert.ok(resumed.nextActions.some(item => item.resourceKey === 'pages_project' && item.action === 'resume'));

  const duplicate = [...all, { ...all[0], receiptId: 'receipt-duplicate', attempt: 2 }];
  const chain = ws2.verifyReceiptChain({ manifest, approval, receipts: duplicate, now: NOW + 100 });
  assert.equal(chain.ok, false);
  assert.ok(chain.codes.some(item => item.code === 'duplicate_application'));
});

test('an ambiguous provider outcome stops the next write until reconciliation', () => {
  const { manifest, approval } = approvedZip();
  const all = appliedReceipts({ manifest, approval });
  const unknown = all.map(receipt => receipt.resourceKey === 'pages_project'
    ? {
      ...receipt,
      outcome: 'unknown',
      output: null,
      reconcile: { required: true, reason: 'provider response was not observed' }
    }
    : receipt);
  const chain = ws2.verifyReceiptChain({ manifest, approval, receipts: unknown, now: NOW + 100 });
  assert.equal(chain.complete, false);
  assert.deepEqual(chain.requiresReconciliation, ['pages_project']);
  assert.ok(chain.nextActions.some(item => item.resourceKey === 'pages_project' && item.action === 'reconcile'));
});

test('receipts are bound to the approval, the identity and the tenant', () => {
  const { manifest, approval } = approvedZip();
  const all = appliedReceipts({ manifest, approval });

  const staleApproval = all.map(receipt => ({ ...receipt, approvalDigest: 'f'.repeat(64) }));
  const gate = ws2.verifyReceiptChain({ manifest, approval, receipts: staleApproval, now: NOW + 100 });
  assert.equal(gate.ok, false);
  assert.ok(gate.codes.some(item => item.code === 'receipt_gate_changed'));

  const wrongIdentity = all.map((receipt, index) => index === 0
    ? { ...receipt, idempotencyKey: 'e'.repeat(64) }
    : receipt);
  const identity = ws2.verifyReceiptChain({ manifest, approval, receipts: wrongIdentity, now: NOW + 100 });
  assert.equal(identity.ok, false);
  assert.ok(identity.codes.some(item => item.code === 'receipt_identity_mismatch'));

  const wrongOperation = all.map((receipt, index) => index === 0
    ? { ...receipt, operationId: 'github.repository.create' }
    : receipt);
  const operation = ws2.verifyReceiptChain({ manifest, approval, receipts: wrongOperation, now: NOW + 100 });
  assert.equal(operation.ok, false);
  assert.ok(operation.codes.some(item => item.code === 'receipt_operation_mismatch'));

  const wrongFenceReceipt = all.map((receipt, index) => index === 0
    ? { ...receipt, fence: { ...FENCE, site: { id: 'site_other', slug: 'other' } } }
    : receipt);
  const fence = ws2.verifyReceiptChain({
    manifest, approval, receipts: wrongFenceReceipt, now: NOW + 100
  });
  assert.equal(fence.ok, false);
  assert.ok(fence.codes.some(item => item.code === 'receipt_fence_mismatch'));

  throwsCode(() => ws2.validateReceipt({ ...all[0], provider: null }), 'invalid_receipt');
  const duplicated = [...all, { ...all[1], receiptId: all[0].receiptId }];
  const duplicateIds = ws2.verifyReceiptChain({
    manifest, approval, receipts: duplicated, now: NOW + 100
  });
  assert.equal(duplicateIds.ok, false);
  assert.ok(duplicateIds.codes.some(item => item.code === 'duplicate_receipt_id'));
});

test('a receipt cannot smuggle a credential or a provider URL', () => {
  const { manifest, approval } = approvedZip();
  const all = appliedReceipts({ manifest, approval });
  const withUrl = all.map((receipt, index) => index === 0
    ? { ...receipt, reconcile: { required: false, reason: 'https://api.github.com/user' } }
    : receipt);
  const chain = ws2.verifyReceiptChain({ manifest, approval, receipts: withUrl, now: NOW + 100 });
  assert.equal(chain.ok, false);
  assert.ok(chain.codes.some(item => item.code === 'manifest_provider_call_forbidden'));

  const withUrlIdentity = {
    ...all[0],
    provider: { ...all[0].provider, resourceName: 'https://api.github.com/user' }
  };
  throwsCode(() => ws2.validateReceipt(withUrlIdentity), 'manifest_provider_call_forbidden');
});

// ---------------------------------------------------------------------------
// Update contract
// ---------------------------------------------------------------------------

test('an update must base on the current manifest and may not be empty', () => {
  const current = makeManifest('zip_launch');
  const { approval: currentApproval } = approvedZip();
  const base = {
    manifestDigest: ws2.manifestDigest(current),
    artifactDigest: current.artifact.digest,
    approvalDigest: currentApproval.approvalDigest,
    revision: 'rev-1'
  };

  const unchanged = makeManifest('zip_launch', { kind: 'update', base });
  throwsCode(() => ws2.buildUpdatePlan({ currentManifest: current, nextManifest: unchanged }),
    'no_change');

  const stale = makeManifest('zip_launch', {
    kind: 'update',
    resources: RESOURCE_PARAMS.zip_launch,
    artifact: ARTIFACT,
    base: { ...base, manifestDigest: 'f'.repeat(64) }
  });
  throwsCode(() => ws2.buildUpdatePlan({ currentManifest: current, nextManifest: stale }),
    'stale_base');

  const noBase = { ...unchanged, base: undefined };
  throwsCode(() => ws2.validateManifest(noBase), 'invalid_base');
});

test('an update changes files and artifact together and keeps identities stable', () => {
  const current = makeManifest('zip_launch');
  const { approval: currentApproval } = approvedZip();
  const base = {
    manifestDigest: ws2.manifestDigest(current),
    artifactDigest: current.artifact.digest,
    approvalDigest: currentApproval.approvalDigest,
    revision: 'rev-1'
  };
  const nextArtifact = { ...ARTIFACT, digest: 'b'.repeat(64) };
  const nextResources = {
    ...RESOURCE_PARAMS.zip_launch,
    files: commit('Update Willow Studio', [file('public/index.html', '9')])
  };
  const next = makeManifest('zip_launch', {
    kind: 'update', base, artifact: nextArtifact, resources: nextResources
  });
  const plan = ws2.buildUpdatePlan({ currentManifest: current, nextManifest: next });
  assert.equal(plan.kind, 'update-plan');
  assert.equal(plan.artifactChanged, true);
  assert.deepEqual(plan.changed, ['files']);
  assert.deepEqual(plan.order, ['files']);
  assert.equal(plan.requiresApproval, true);
  assert.equal(plan.resources[0].change, 'update');
  assert.equal(planItem(current, 'repository').identityDigest,
    planItem(next, 'repository').identityDigest);

  // Artifact and file params must move together in both directions.
  const artifactOnly = makeManifest('zip_launch', {
    kind: 'update', base, artifact: nextArtifact, resources: RESOURCE_PARAMS.zip_launch
  });
  throwsCode(() => ws2.buildUpdatePlan({ currentManifest: current, nextManifest: artifactOnly }),
    'artifact_scope_mismatch');

  const filesOnly = makeManifest('zip_launch', {
    kind: 'update', base, artifact: ARTIFACT, resources: nextResources
  });
  throwsCode(() => ws2.buildUpdatePlan({ currentManifest: current, nextManifest: filesOnly }),
    'artifact_scope_mismatch');

  throwsCode(() => ws2.buildUpdatePlan({
    currentManifest: current,
    nextManifest: next,
    approval: { ...currentApproval, decision: 'provision' }
  }), 'decision_mismatch');
});

test('an update cannot remove a resource or add a non-optional one', () => {
  const current = makeManifest('zip_launch');
  const base = {
    manifestDigest: ws2.manifestDigest(current),
    artifactDigest: current.artifact.digest,
    approvalDigest: 'a'.repeat(32).padEnd(64, '0'),
    revision: 'rev-1'
  };
  const withoutAnalytics = makeManifest('zip_launch', {
    kind: 'update',
    base,
    artifact: ARTIFACT,
    resources: {
      repository: RESOURCE_PARAMS.zip_launch.repository,
      files: RESOURCE_PARAMS.zip_launch.files,
      pages_project: RESOURCE_PARAMS.zip_launch.pages_project
    }
  });
  throwsCode(() => ws2.buildUpdatePlan({ currentManifest: current, nextManifest: withoutAnalytics }),
    'resource_removal_requires_uninstall');

  const noAnalyticsCurrent = makeManifest('zip_launch', {
    resources: {
      repository: RESOURCE_PARAMS.zip_launch.repository,
      files: RESOURCE_PARAMS.zip_launch.files,
      pages_project: RESOURCE_PARAMS.zip_launch.pages_project
    }
  });
  const addAnalytics = makeManifest('zip_launch', {
    kind: 'update',
    base: {
      manifestDigest: ws2.manifestDigest(noAnalyticsCurrent),
      artifactDigest: noAnalyticsCurrent.artifact.digest,
      approvalDigest: 'a'.repeat(32).padEnd(64, '0'),
      revision: 'rev-1'
    },
    artifact: ARTIFACT,
    resources: RESOURCE_PARAMS.zip_launch
  });
  const plan = ws2.buildUpdatePlan({
    currentManifest: noAnalyticsCurrent, nextManifest: addAnalytics
  });
  assert.deepEqual(plan.added, ['analytics_site']);
  assert.deepEqual(plan.order, ['analytics_site']);
  assert.equal(plan.resources[0].change, 'create');

  const uninstall = makeUninstallManifest(current, { approvalDigest: 'a'.repeat(32).padEnd(64, '0') });
  throwsCode(() => ws2.buildUpdatePlan({ currentManifest: uninstall, nextManifest: addAnalytics }),
    'invalid_update_base');
});

// ---------------------------------------------------------------------------
// Uninstall contract
// ---------------------------------------------------------------------------

test('uninstall deletes in reverse order and retains owner code by default', () => {
  const { manifest, approval } = approvedZip();
  const receipts = appliedReceipts({ manifest, approval });
  const uninstall = makeUninstallManifest(manifest, {
    dispositions: { analytics_site: 'delete' },
    approvalDigest: approval.approvalDigest
  });
  const preflight = ws2.buildPreflightReport({
    manifest: uninstall, capabilitySnapshot: makeSnapshot(), now: NOW + 20
  });
  const uninstallApproval = ws2.buildApprovalRequest({
    manifest: uninstall,
    preflight,
    approvalId: 'd'.repeat(32),
    issuedAt: NOW + 20,
    expiresAt: NOW + 600,
    baseManifest: manifest
  });
  const plan = ws2.buildUninstallPlan({
    manifest: uninstall,
    baseManifest: manifest,
    baseApproval: approval,
    receipts,
    approval: uninstallApproval,
    preflight,
    serviceState: serviceStateFor(uninstall),
    now: NOW + 100
  });
  assert.equal(plan.kind, 'uninstall-plan');
  assert.deepEqual(plan.order, ['analytics_site', 'pages_project']);
  assert.deepEqual(plan.deletions.map(item => item.resourceKey), ['analytics_site', 'pages_project']);
  assert.deepEqual(plan.retained.map(item => item.resourceKey), ['files', 'repository']);
  assert.equal(plan.credentialsTouched, false);
  assert.equal(plan.destructive, true);
  assert.equal(plan.dataDeletion, false);
  assert.equal(plan.approvalDigest, uninstallApproval.approvalDigest);
});

test('uninstall requires every resource disposition and a complete current state', () => {
  const { manifest, approval } = approvedZip();
  const receipts = appliedReceipts({ manifest, approval });
  const uninstall = makeUninstallManifest(manifest, { approvalDigest: approval.approvalDigest });
  const preflight = ws2.buildPreflightReport({
    manifest: uninstall, capabilitySnapshot: makeSnapshot(), now: NOW + 20
  });
  const uninstallApproval = ws2.buildApprovalRequest({
    manifest: uninstall,
    preflight,
    approvalId: 'd'.repeat(32),
    issuedAt: NOW + 20,
    expiresAt: NOW + 600,
    baseManifest: manifest
  });

  // The base has analytics_site but the uninstall manifest omits it.
  const partial = makeUninstallManifest(manifest, {
    dispositions: { analytics_site: 'retain' },
    approvalDigest: approval.approvalDigest
  });
  const partialWithoutAnalytics = {
    ...partial,
    resources: partial.resources.filter(entry => entry.key !== 'analytics_site')
  };
  throwsCode(() => ws2.buildUninstallPlan({
    manifest: partialWithoutAnalytics,
    baseManifest: manifest,
    baseApproval: approval,
    receipts,
    approval: uninstallApproval,
    preflight,
    serviceState: serviceStateFor(partialWithoutAnalytics),
    now: NOW + 100
  }), 'uninstall_missing_resource');

  const incomplete = receipts.filter(receipt => receipt.resourceKey !== 'pages_project');
  throwsCode(() => ws2.buildUninstallPlan({
    manifest: uninstall,
    baseManifest: manifest,
    baseApproval: approval,
    receipts: incomplete,
    approval: uninstallApproval,
    preflight,
    serviceState: serviceStateFor(uninstall),
    now: NOW + 100
  }), 'state_not_complete');

  throwsCode(() => ws2.buildUninstallPlan({
    manifest: uninstall, baseManifest: manifest, baseApproval: approval, receipts,
    preflight, serviceState: serviceStateFor(uninstall), now: NOW + 100
  }), 'approval_required');
  throwsCode(() => ws2.buildUninstallPlan({
    manifest: uninstall, baseManifest: manifest, receipts, approval: uninstallApproval,
    preflight, serviceState: serviceStateFor(uninstall), now: NOW + 100
  }), 'base_required');
});

test('private data deletion needs an explicit acknowledgement', () => {
  const base = makeManifest('forms');
  const preflight = ws2.buildPreflightReport({
    manifest: base, capabilitySnapshot: makeSnapshot(), now: NOW + 1
  });
  const approval = ws2.buildApprovalRequest({
    manifest: base,
    preflight,
    approvalId: 'e'.repeat(32),
    issuedAt: NOW + 1,
    expiresAt: NOW + 600
  });
  const receipts = appliedReceipts({ manifest: base, approval });

  const uninstall = makeUninstallManifest(base, { approvalDigest: approval.approvalDigest });
  const uninstallPreflight = ws2.buildPreflightReport({
    manifest: uninstall, capabilitySnapshot: makeSnapshot(), now: NOW + 20
  });
  const uninstallApproval = ws2.buildApprovalRequest({
    manifest: uninstall,
    preflight: uninstallPreflight,
    approvalId: 'f'.repeat(32),
    issuedAt: NOW + 20,
    expiresAt: NOW + 600,
    baseManifest: base
  });

  throwsCode(() => ws2.buildUninstallPlan({
    manifest: uninstall,
    baseManifest: base,
    baseApproval: approval,
    receipts,
    approval: uninstallApproval,
    preflight: uninstallPreflight,
    serviceState: serviceStateFor(uninstall),
    now: NOW + 100
  }), 'data_deletion_acknowledgement_required');

  const acknowledged = makeUninstallManifest(base, {
    approvalDigest: approval.approvalDigest,
    facts: { deleteData: true, retentionDays: 30, deletionPlan: 'time-bound' }
  });
  const acknowledgedPreflight = ws2.buildPreflightReport({
    manifest: acknowledged, capabilitySnapshot: makeSnapshot(), now: NOW + 20
  });
  const acknowledgedApproval = ws2.buildApprovalRequest({
    manifest: acknowledged,
    preflight: acknowledgedPreflight,
    approvalId: '1'.repeat(32),
    issuedAt: NOW + 20,
    expiresAt: NOW + 600,
    baseManifest: base
  });
  const plan = ws2.buildUninstallPlan({
    manifest: acknowledged,
    baseManifest: base,
    baseApproval: approval,
    receipts,
    approval: acknowledgedApproval,
    preflight: acknowledgedPreflight,
    serviceState: serviceStateFor(acknowledged),
    now: NOW + 100
  });
  assert.equal(plan.dataDeletion, true);
  assert.ok(plan.deletions.some(item => item.resourceKey === 'database' && item.dataDestruction === true));
  assert.ok(plan.cascaded.some(item => item.resourceKey === 'schema' && item.cascadedBy === 'database'));
  assert.ok(plan.destructiveEffects.some(item => item.resourceKey === 'schema' && item.effect === 'cascade'));
  assert.ok(!plan.retained.some(item => item.resourceKey === 'schema'));
  assert.ok(acknowledgedApproval.scope.destructive.includes('schema'));
});

test('a cascade cannot outlive its parent and destructive deletes need a remove operation', () => {
  const base = makeManifest('forms');
  const preflight = ws2.buildPreflightReport({
    manifest: base, capabilitySnapshot: makeSnapshot(), now: NOW + 1
  });
  const approval = ws2.buildApprovalRequest({
    manifest: base, preflight, approvalId: '2'.repeat(32), issuedAt: NOW + 1, expiresAt: NOW + 600
  });
  const receipts = appliedReceipts({ manifest: base, approval });
  const uninstall = makeUninstallManifest(base, {
    dispositions: { database: 'retain', schema: 'cascade', turnstile_widget: 'retain' },
    approvalDigest: approval.approvalDigest,
    facts: { deleteData: false, retentionDays: 30, deletionPlan: 'time-bound' }
  });
  const uninstallPreflight = ws2.buildPreflightReport({
    manifest: uninstall, capabilitySnapshot: makeSnapshot(), now: NOW + 20
  });
  const uninstallApproval = ws2.buildApprovalRequest({
    manifest: uninstall,
    preflight: uninstallPreflight,
    approvalId: '3'.repeat(32),
    issuedAt: NOW + 20,
    expiresAt: NOW + 600,
    baseManifest: base
  });
  throwsCode(() => ws2.buildUninstallPlan({
    manifest: uninstall,
    baseManifest: base,
    baseApproval: approval,
    receipts,
    approval: uninstallApproval,
    preflight: uninstallPreflight,
    serviceState: serviceStateFor(uninstall),
    now: NOW + 100
  }), 'invalid_disposition');
});

// ---------------------------------------------------------------------------
// Typed adapter interface
// ---------------------------------------------------------------------------

test('the inert adapters are valid and conform to their provider slice only', () => {
  const github = ws2.createInertAdapter('github');
  const cloudflare = ws2.createInertAdapter('cloudflare');
  assert.equal(ws2.validateAdapter(github), true);
  assert.equal(ws2.validateAdapter(cloudflare), true);
  const manifest = makeManifest('zip_launch');
  const githubConformance = ws2.assertAdapterConformance(github, manifest);
  assert.deepEqual(githubConformance.operations.map(item => item.operation),
    ['github.files.commit', 'github.repository.create']);
  const cloudflareConformance = ws2.assertAdapterConformance(cloudflare, manifest);
  assert.deepEqual(cloudflareConformance.operations.map(item => item.operation),
    ['cloudflare.analytics.site.register', 'cloudflare.pages.project.create']);
  throwsCode(() => ws2.createInertAdapter('aws'), 'invalid_adapter');
});

test('an adapter cannot register an operation or implement the wrong verbs', () => {
  const github = ws2.createInertAdapter('github');
  const wrongProvider = {
    v: 1,
    id: 'wrong-provider',
    provider: 'github',
    implementations: {
      'cloudflare.pages.project.create': {
        v: 1,
        operation: 'cloudflare.pages.project.create',
        preflight: () => ({ ok: true }),
        apply: () => null,
        observe: () => null,
        remove: null
      }
    }
  };
  throwsCode(() => ws2.validateAdapter(wrongProvider), 'unknown_operation');

  const missingApply = {
    ...github,
    implementations: {
      ...github.implementations,
      'github.repository.create': { ...github.implementations['github.repository.create'], apply: null }
    }
  };
  throwsCode(() => ws2.validateAdapter(missingApply), 'invalid_adapter');

  const missingMethod = {
    ...github,
    implementations: {
      ...github.implementations,
      'github.repository.create': { ...github.implementations['github.repository.create'], remove: () => null }
    }
  };
  throwsCode(() => ws2.validateAdapter(missingMethod), 'invalid_adapter');
});

test('adapter invocation is narrow and fails closed before any provider call', async () => {
  const { manifest, approval } = approvedZip();
  const context = adapterContextFor(manifest, approval, 'repository');
  const github = ws2.createInertAdapter('github');
  assert.equal(ws2.assertAdapterContext(context, { manifest, adapter: github }), true);
  throwsCode(() => ws2.assertAdapterContext({ ...context, manifest: {} }, { manifest, adapter: github }),
    'invalid_adapter_context');
  throwsCode(() => ws2.assertAdapterContext({ ...context, approvalDigest: 'short' }, { manifest, adapter: github }),
    'invalid_adapter_context');
  throwsCode(() => ws2.assertAdapterContext(context), 'invalid_adapter_context');

  // The boundary validates params against the selected operation before the
  // adapter is reachable.
  throwsCode(() => ws2.assertAdapterContext({
    ...context,
    params: { ...context.params, url: 'https://api.github.com/user' }
  }, { manifest, adapter: github }), 'invalid_operation_params');
  throwsCode(() => ws2.assertAdapterContext({
    ...context,
    params: { ...context.params, undeclared: true }
  }, { manifest, adapter: github }), 'invalid_operation_params');

  // The identity is recomputed from the approved manifest, not trusted.
  throwsCode(() => ws2.assertAdapterContext({
    ...context,
    identity: { ...context.identity, resourceKind: 'worker-script' }
  }, { manifest, adapter: github }), 'invalid_adapter_context');
  throwsCode(() => ws2.assertAdapterContext({
    ...context,
    identity: { ...context.identity, providerName: 'esp-other' }
  }, { manifest, adapter: github }), 'invalid_adapter_context');
  throwsCode(() => ws2.assertAdapterContext(context, {
    manifest, adapter: ws2.createInertAdapter('cloudflare')
  }), 'invalid_adapter_context');

  await assert.rejects(
    () => ws2.invokeAdapter(github, { method: 'apply', context, manifest }),
    error => error.code === 'adapter_not_configured'
  );
  await assert.rejects(
    () => ws2.invokeAdapter(github, { method: 'preflight', context, manifest }),
    error => error.code === 'adapter_not_configured'
  );
  await assert.rejects(
    () => ws2.invokeAdapter(github, { method: 'launch', context, manifest }),
    error => error.code === 'invalid_adapter_method'
  );

  const valid = {
    outcome: 'applied',
    provider: { provider: 'github', resourceId: '1', resourceName: context.identity.providerName },
    output: { digest: 'd'.repeat(64), revision: 'rev-1' },
    error: null
  };
  assert.equal(ws2.validateAdapterResult(valid, {
    method: 'apply', effect: 'create', adapter: github, identity: context.identity
  }).outcome, 'applied');
  throwsCode(() => ws2.validateAdapterResult(valid, {
    effect: 'create',
    adapter: github,
    identity: { ...context.identity, providerName: 'esp-other' }
  }), 'invalid_adapter_result');
  throwsCode(() => ws2.validateAdapterResult({
    ...valid,
    provider: { provider: 'cloudflare', resourceId: '1', resourceName: context.identity.providerName }
  }, { effect: 'create', adapter: github, identity: context.identity }), 'invalid_adapter_result');
  throwsCode(() => ws2.validateAdapterResult({ ...valid, output: { digest: 'not-a-digest', revision: null } },
    { effect: 'create' }), 'invalid_adapter_result');
  throwsCode(() => ws2.validateAdapterResult({
    outcome: 'deleted',
    provider: null,
    output: null,
    error: null
  }, { method: 'apply', effect: 'create', adapter: github, identity: context.identity }), 'invalid_adapter_result');
  throwsCode(() => ws2.validateAdapterResult({
    ...valid, provider: { ...valid.provider, resourceName: 'https://api.github.com/user' }
  }, { effect: 'create' }), 'manifest_provider_call_forbidden');

  const preflight = ws2.validateAdapterResult({
    ok: true,
    observations: [{ code: 'scope_present', state: 'satisfied' }]
  }, { method: 'preflight' });
  assert.deepEqual(preflight.observations, [{ code: 'scope_present', state: 'satisfied' }]);
  throwsCode(() => ws2.validateAdapterResult({ ok: true, observations: [{ code: 'x', state: 'maybe' }] },
    { method: 'preflight' }), 'invalid_adapter_result');

  const observed = ws2.validateAdapterResult({
    found: true,
    provider: { provider: 'github', resourceId: '1', resourceName: context.identity.providerName },
    output: { digest: 'd'.repeat(64), revision: 'rev-1' },
    error: null
  }, { method: 'observe', adapter: github, identity: context.identity });
  assert.equal(observed.found, true);
  throwsCode(() => ws2.validateAdapterResult({
    found: false,
    provider: { provider: 'github', resourceId: '1', resourceName: context.identity.providerName },
    output: null,
    error: null
  }, { method: 'observe', adapter: github, identity: context.identity }), 'invalid_adapter_result');
});

// ---------------------------------------------------------------------------
// Review hardening: adapter boundary, approvals, updates and phase chains
// ---------------------------------------------------------------------------

function approvalFor(manifest, {
  id = 'a', issuedAt = NOW + 1, expiresAt = NOW + 600, baseManifest, maxAgeSeconds
} = {}) {
  const preflight = ws2.buildPreflightReport({
    manifest,
    capabilitySnapshot: makeSnapshot(),
    now: issuedAt,
    ...(maxAgeSeconds === undefined ? {} : { maxAgeSeconds })
  });
  const approval = ws2.buildApprovalRequest({
    manifest,
    preflight,
    approvalId: id.repeat(32),
    issuedAt,
    expiresAt,
    ...(baseManifest ? { baseManifest } : {})
  });
  return { preflight, approval };
}

test('an update cannot change a resource identity in place', () => {
  const current = makeManifest('domain');
  const base = {
    manifestDigest: ws2.manifestDigest(current),
    artifactDigest: ws2.digestOf(current.artifact),
    approvalDigest: 'a'.repeat(64),
    revision: 'rev-1'
  };
  const next = makeManifest('domain', {
    kind: 'update',
    base,
    resources: { pages_domain: { hostname: 'willow-new.example' } }
  });
  throwsCode(() => ws2.buildUpdatePlan({ currentManifest: current, nextManifest: next }),
    'identity_changed');
});

test('update receipts verify against the update plan and carry base state forward', () => {
  const current = makeManifest('zip_launch');
  const currentApproval = approvalFor(current, { id: 'a' }).approval;
  const baseReceipts = appliedReceipts({ manifest: current, approval: currentApproval });
  const next = makeManifest('zip_launch', {
    kind: 'update',
    base: {
      manifestDigest: ws2.manifestDigest(current),
      artifactDigest: current.artifact.digest,
      approvalDigest: currentApproval.approvalDigest,
      revision: 'rev-1'
    },
    artifact: { ...ARTIFACT, digest: 'b'.repeat(64) },
    resources: {
      ...RESOURCE_PARAMS.zip_launch,
      files: commit('Update Willow Studio', [file('public/index.html', '9')])
    }
  });
  const nextApproval = approvalFor(next, { id: 'b', issuedAt: NOW + 30 }).approval;
  const updateReceipts = appliedReceipts({ manifest: next, approval: nextApproval, now: NOW + 30 })
    .filter(receipt => receipt.resourceKey === 'files');

  const chain = ws2.verifyReceiptChain({
    manifest: next,
    approval: nextApproval,
    receipts: [...baseReceipts, ...updateReceipts],
    baseManifest: current,
    baseApproval: currentApproval,
    now: NOW + 100
  });
  assert.equal(chain.ok, true);
  assert.equal(chain.complete, true);
  assert.deepEqual(chain.resumeFrom, []);
  assert.equal(chain.resources.files.state, 'applied');
  assert.equal(chain.resources.repository.state, 'applied');
  assert.equal(chain.resources.repository.carriedForward, true);

  // Without the update receipt only the changed resource is outstanding; the
  // unchanged repository is still carried from the base approval.
  const missing = ws2.verifyReceiptChain({
    manifest: next,
    approval: nextApproval,
    receipts: baseReceipts,
    baseManifest: current,
    baseApproval: currentApproval,
    now: NOW + 100
  });
  assert.equal(missing.complete, false);
  assert.deepEqual(missing.resumeFrom, ['files']);
});

test('uninstall after a files-only update uses verified historical state', () => {
  const current = makeManifest('zip_launch');
  const currentApproval = approvalFor(current, { id: 'a' }).approval;
  const baseReceipts = appliedReceipts({ manifest: current, approval: currentApproval });
  const next = makeManifest('zip_launch', {
    kind: 'update',
    base: {
      manifestDigest: ws2.manifestDigest(current),
      artifactDigest: current.artifact.digest,
      approvalDigest: currentApproval.approvalDigest,
      revision: 'rev-1'
    },
    artifact: { ...ARTIFACT, digest: 'b'.repeat(64) },
    resources: {
      ...RESOURCE_PARAMS.zip_launch,
      files: commit('Update Willow Studio', [file('public/index.html', '9')])
    }
  });
  const nextApproval = approvalFor(next, { id: 'b', issuedAt: NOW + 30 }).approval;
  const updateReceipts = appliedReceipts({ manifest: next, approval: nextApproval, now: NOW + 30 })
    .filter(receipt => receipt.resourceKey === 'files');

  const uninstall = makeUninstallManifest(next, {
    approvalDigest: nextApproval.approvalDigest,
    dispositions: { analytics_site: 'delete' }
  });
  const uninstallPreflight = ws2.buildPreflightReport({
    manifest: uninstall, capabilitySnapshot: makeSnapshot(), now: NOW + 50
  });
  const uninstallApproval = ws2.buildApprovalRequest({
    manifest: uninstall,
    preflight: uninstallPreflight,
    approvalId: 'c'.repeat(32),
    issuedAt: NOW + 50,
    expiresAt: NOW + 600,
    baseManifest: next
  });
  const plan = ws2.buildUninstallPlan({
    manifest: uninstall,
    baseManifest: next,
    baseApproval: nextApproval,
    receipts: [...baseReceipts, ...updateReceipts],
    history: [{ manifest: current, approval: currentApproval, receipts: baseReceipts }],
    approval: uninstallApproval,
    preflight: uninstallPreflight,
    serviceState: serviceStateFor(uninstall),
    now: NOW + 100
  });
  assert.equal(plan.kind, 'uninstall-plan');
  assert.deepEqual(plan.deletions.map(item => item.resourceKey), ['analytics_site', 'pages_project']);
});

test('uninstall receipt history validates application and deletion per phase', () => {
  const { manifest, approval } = approvedZip();
  const baseReceipts = appliedReceipts({ manifest, approval });
  const uninstall = makeUninstallManifest(manifest, {
    dispositions: { analytics_site: 'delete', pages_project: 'delete' },
    approvalDigest: approval.approvalDigest
  });
  const uninstallApproval = approvalFor(uninstall, {
    id: 'd', issuedAt: NOW + 20, baseManifest: manifest
  }).approval;
  const deletions = deletedReceipts({
    baseManifest: manifest,
    baseApproval: approval,
    uninstallManifest: uninstall,
    approval: uninstallApproval
  });
  const chain = ws2.verifyReceiptChain({
    manifest: uninstall,
    approval: uninstallApproval,
    receipts: [...baseReceipts, ...deletions],
    baseManifest: manifest,
    baseApproval: approval,
    now: NOW + 100
  });
  assert.equal(chain.ok, true);
  assert.equal(chain.complete, true);
  assert.deepEqual(chain.codes, []);
  assert.equal(chain.resources.pages_project.state, 'deleted');
  assert.equal(chain.resources.repository.state, 'retained');

  const wrongProvider = deletions.map(receipt => receipt.resourceKey === 'pages_project'
    ? { ...receipt, provider: { ...receipt.provider, resourceId: 'another-resource' } }
    : receipt);
  const mismatch = ws2.verifyReceiptChain({
    manifest: uninstall,
    approval: uninstallApproval,
    receipts: [...baseReceipts, ...wrongProvider],
    baseManifest: manifest,
    baseApproval: approval,
    now: NOW + 100
  });
  assert.equal(mismatch.ok, false);
  assert.ok(mismatch.codes.some(item => item.code === 'receipt_resource_mismatch'));

  // A deletion without its application is not "delete before apply"; the
  // application and deletion are counted in separate phases.
  const orphanDelete = ws2.verifyReceiptChain({
    manifest: uninstall,
    approval: uninstallApproval,
    receipts: deletions,
    baseManifest: manifest,
    baseApproval: approval,
    now: NOW + 100
  });
  assert.equal(orphanDelete.ok, false);
  assert.ok(orphanDelete.codes.some(item => item.code === 'delete_before_apply'));
});

test('an unknown provider outcome without an identity still demands reconciliation', () => {
  const { manifest, approval } = approvedZip();
  const base = appliedReceipts({ manifest, approval });
  const unknown = base.map(receipt => receipt.resourceKey === 'pages_project'
    ? {
      ...receipt,
      outcome: 'unknown',
      provider: null,
      output: null,
      reconcile: { required: true, reason: 'the provider response was not observed' }
    }
    : receipt);
  const chain = ws2.verifyReceiptChain({ manifest, approval, receipts: unknown, now: NOW + 100 });
  assert.deepEqual(chain.codes, []);
  assert.equal(chain.complete, false);
  assert.deepEqual(chain.requiresReconciliation, ['pages_project']);
  assert.ok(!chain.resumeFrom.includes('pages_project'));
  assert.ok(chain.nextActions.some(item =>
    item.resourceKey === 'pages_project' && item.action === 'reconcile'));

  const retry = [...unknown, {
    ...base.find(receipt => receipt.resourceKey === 'pages_project'),
    receiptId: 'receipt-retry',
    attempt: 2
  }];
  const retried = ws2.verifyReceiptChain({ manifest, approval, receipts: retry, now: NOW + 100 });
  assert.ok(retried.codes.some(item => item.code === 'unresolved_unknown'));
  assert.ok(retried.nextActions.some(item =>
    item.resourceKey === 'pages_project' && item.action === 'reconcile'));
});

test('uninstall requires a verified, live, complete base chain', () => {
  const { manifest, approval } = approvedZip();
  const receipts = appliedReceipts({ manifest, approval });
  const uninstall = makeUninstallManifest(manifest, { approvalDigest: approval.approvalDigest });
  const uninstallPreflight = ws2.buildPreflightReport({
    manifest: uninstall, capabilitySnapshot: makeSnapshot(), now: NOW + 20
  });
  const uninstallApproval = ws2.buildApprovalRequest({
    manifest: uninstall,
    preflight: uninstallPreflight,
    approvalId: 'd'.repeat(32),
    issuedAt: NOW + 20,
    expiresAt: NOW + 600,
    baseManifest: manifest
  });
  const common = {
    manifest: uninstall,
    baseManifest: manifest,
    baseApproval: approval,
    approval: uninstallApproval,
    preflight: uninstallPreflight,
    serviceState: serviceStateFor(uninstall)
  };

  // A duplicate terminal attempt makes the chain invalid even though every
  // resource has an applied receipt.
  const duplicate = [...receipts, { ...receipts[0], receiptId: 'receipt-dup', attempt: 2 }];
  throwsCode(() => ws2.buildUninstallPlan({ ...common, receipts: duplicate, now: NOW + 100 }),
    'state_not_complete');

  // The full envelope is verified, not just the decision and manifest digest.
  throwsCode(() => ws2.buildUninstallPlan({
    ...common,
    receipts,
    approval: { ...uninstallApproval, factsDigest: 'f'.repeat(64) },
    now: NOW + 100
  }), 'facts_changed');

  const shortLived = ws2.buildApprovalRequest({
    manifest: uninstall,
    preflight: uninstallPreflight,
    approvalId: 'e'.repeat(32),
    issuedAt: NOW + 20,
    expiresAt: NOW + 100,
    baseManifest: manifest
  });
  throwsCode(() => ws2.buildUninstallPlan({
    ...common, receipts, approval: shortLived, now: NOW + 200
  }), 'approval_expired');

  // A consumed single-use approval may not plan a second destructive run.
  throwsCode(() => ws2.buildUninstallPlan({
    ...common, receipts, consumedApprovalIds: [uninstallApproval.approvalId], now: NOW + 100
  }), 'approval_consumed');
});

test('preflight expiry is bounded by both snapshot expiry and maximum evidence age', () => {
  const manifest = makeManifest('zip_launch');
  const report = ws2.buildPreflightReport({
    manifest,
    capabilitySnapshot: makeSnapshot({ expiresAt: NOW + 10_000 }),
    now: NOW + 1,
    maxAgeSeconds: 60
  });
  assert.equal(report.expiresAt, NOW + 60);
  assert.equal(report.maxAgeSeconds, 60);
  const approval = ws2.buildApprovalRequest({
    manifest,
    preflight: report,
    approvalId: 'a'.repeat(32),
    issuedAt: NOW + 1,
    expiresAt: NOW + 600
  });
  assert.equal(ws2.verifyApproval({
    approval, manifest, preflight: report, now: NOW + 61
  }).code, 'preflight_stale');
});

test('a cascade disposition is required exactly when its parent is deleted', () => {
  const base = makeManifest('forms');
  const baseApproval = approvalFor(base, { id: 'a' }).approval;
  const receipts = appliedReceipts({ manifest: base, approval: baseApproval });
  const uninstall = makeUninstallManifest(base, {
    dispositions: { database: 'delete', schema: 'retain' },
    approvalDigest: baseApproval.approvalDigest,
    facts: { deleteData: true, retentionDays: 30, deletionPlan: 'time-bound' }
  });
  const uninstallPreflight = ws2.buildPreflightReport({
    manifest: uninstall, capabilitySnapshot: makeSnapshot(), now: NOW + 20
  });
  const uninstallApproval = ws2.buildApprovalRequest({
    manifest: uninstall,
    preflight: uninstallPreflight,
    approvalId: 'b'.repeat(32),
    issuedAt: NOW + 20,
    expiresAt: NOW + 600,
    baseManifest: base
  });
  throwsCode(() => ws2.buildUninstallPlan({
    manifest: uninstall,
    baseManifest: base,
    baseApproval,
    receipts,
    approval: uninstallApproval,
    preflight: uninstallPreflight,
    serviceState: serviceStateFor(uninstall),
    now: NOW + 100
  }), 'cascade_required');
});

test('uninstall blocks removing a prerequisite with active dependents', () => {
  const { manifest, approval } = approvedZip();
  const receipts = appliedReceipts({ manifest, approval });
  const uninstall = makeUninstallManifest(manifest, {
    approvalDigest: approval.approvalDigest,
    dispositions: { analytics_site: 'delete' }
  });
  const uninstallPreflight = ws2.buildPreflightReport({
    manifest: uninstall, capabilitySnapshot: makeSnapshot(), now: NOW + 20
  });
  const uninstallApproval = ws2.buildApprovalRequest({
    manifest: uninstall,
    preflight: uninstallPreflight,
    approvalId: 'd'.repeat(32),
    issuedAt: NOW + 20,
    expiresAt: NOW + 600,
    baseManifest: manifest
  });
  const common = {
    manifest: uninstall,
    baseManifest: manifest,
    baseApproval: approval,
    receipts,
    approval: uninstallApproval,
    preflight: uninstallPreflight,
    now: NOW + 100
  };

  throwsCode(() => ws2.buildUninstallPlan({
    ...common,
    serviceState: {
      fence: uninstall.fence,
      activeServices: ['zip_launch', 'domain', 'previews']
    }
  }), 'active_dependents');

  // A removal order proves intent, not completion, and is outside the
  // approval envelope: trusted state must confirm the dependents are gone.
  throwsCode(() => ws2.buildUninstallPlan({
    ...common,
    serviceState: {
      fence: uninstall.fence,
      activeServices: ['zip_launch', 'domain', 'previews'],
      removalScope: ['domain', 'previews', 'zip_launch']
    }
  }), 'invalid_service_state');

  const plan = ws2.buildUninstallPlan({
    ...common,
    serviceState: { fence: uninstall.fence, activeServices: ['zip_launch'] }
  });
  assert.equal(plan.kind, 'uninstall-plan');
  assert.deepEqual(plan.activeServices, ['zip_launch']);
  assert.ok(!('removalScope' in plan));
  assert.ok(!('dependents' in plan));
});

test('an uninstall adapter context is bound to the approved base and scope', () => {
  const manifest = makeManifest('zip_launch');
  const { approval } = approvalFor(manifest, { id: 'a' });
  const uninstall = makeUninstallManifest(manifest, {
    dispositions: { analytics_site: 'delete', pages_project: 'delete' },
    approvalDigest: approval.approvalDigest
  });
  const { approval: uninstallApproval } = approvalFor(uninstall, {
    id: 'd', issuedAt: NOW + 20, baseManifest: manifest
  });
  const cloudflare = ws2.createInertAdapter('cloudflare');
  const descriptor = resourceOf('zip_launch', 'pages_project');
  const baseEntry = manifest.resources.find(resource => resource.key === 'pages_project');
  const context = {
    v: 1,
    operationId: descriptor.operations.remove,
    identity: ws2.resourceIdentity({
      fence: manifest.fence, serviceId: 'zip_launch', descriptor, params: baseEntry.params
    }),
    params: {},
    manifestDigest: ws2.manifestDigest(uninstall),
    approvalDigest: uninstallApproval.approvalDigest
  };

  assert.equal(ws2.assertAdapterContext(context, {
    manifest: uninstall, baseManifest: manifest, adapter: cloudflare, approval: uninstallApproval
  }), true);
  throwsCode(() => ws2.assertAdapterContext(context, {
    manifest: uninstall, adapter: cloudflare
  }), 'invalid_adapter_context');

  // A genuine approval for this site never accepts a deletion context derived
  // from another site's base manifest.
  const otherFence = { ...FENCE, site: { id: 'site_other', slug: 'other-site' } };
  const otherBase = makeManifest('zip_launch', { fence: otherFence });
  const otherEntry = otherBase.resources.find(resource => resource.key === 'pages_project');
  const foreignContext = {
    ...context,
    identity: ws2.resourceIdentity({
      fence: otherFence, serviceId: 'zip_launch', descriptor, params: otherEntry.params
    })
  };
  throwsCode(() => ws2.assertAdapterContext(foreignContext, {
    manifest: uninstall, baseManifest: otherBase, adapter: cloudflare, approval: uninstallApproval
  }), 'invalid_adapter_context');

  // The base must be this service and must not itself be an uninstall.
  throwsCode(() => ws2.assertAdapterContext(context, {
    manifest: uninstall, baseManifest: makeManifest('forms'), adapter: cloudflare
  }), 'invalid_adapter_context');
  throwsCode(() => ws2.assertAdapterContext(context, {
    manifest: uninstall, baseManifest: uninstall, adapter: cloudflare
  }), 'invalid_adapter_context');

  // The removal target must sit inside the approved scope entry.
  const otherScope = {
    ...uninstallApproval.scope,
    resources: uninstallApproval.scope.resources.map(item => item.key === 'pages_project'
      ? { ...item, identityDigest: 'e'.repeat(64) }
      : item)
  };
  throwsCode(() => ws2.assertAdapterContext(context, {
    manifest: uninstall,
    baseManifest: manifest,
    adapter: cloudflare,
    approval: { ...uninstallApproval, scope: otherScope }
  }), 'invalid_adapter_context');
});

test('an update receipt outside the planned targets invalidates the chain', () => {
  const current = makeManifest('zip_launch');
  const currentApproval = approvalFor(current, { id: 'a' }).approval;
  const baseReceipts = appliedReceipts({ manifest: current, approval: currentApproval });
  const next = makeManifest('zip_launch', {
    kind: 'update',
    base: {
      manifestDigest: ws2.manifestDigest(current),
      artifactDigest: current.artifact.digest,
      approvalDigest: currentApproval.approvalDigest,
      revision: 'rev-1'
    },
    artifact: { ...ARTIFACT, digest: 'b'.repeat(64) },
    resources: {
      ...RESOURCE_PARAMS.zip_launch,
      files: commit('Update Willow Studio', [file('public/index.html', '9')])
    }
  });
  const nextApproval = approvalFor(next, { id: 'b', issuedAt: NOW + 30 }).approval;
  const nextReceipts = appliedReceipts({ manifest: next, approval: nextApproval, now: NOW + 30 });
  const filesReceipt = nextReceipts.find(receipt => receipt.resourceKey === 'files');
  // A current-phase attempt against an unchanged resource: the update approval
  // covers only the files change, so this write was never approved.
  const stray = {
    ...nextReceipts.find(receipt => receipt.resourceKey === 'repository'),
    attempt: 2,
    outcome: 'unknown',
    provider: null,
    output: null,
    reconcile: { required: true, reason: 'the provider response was not observed' }
  };

  const chain = ws2.verifyReceiptChain({
    manifest: next,
    approval: nextApproval,
    receipts: [...baseReceipts, filesReceipt, stray],
    baseManifest: current,
    baseApproval: currentApproval,
    now: NOW + 100
  });
  assert.equal(chain.ok, false);
  assert.equal(chain.complete, false);
  assert.ok(chain.codes.some(item => item.code === 'receipt_outside_update_scope'));
  assert.equal(chain.resources.repository.state, 'applied');

  // The unresolved attempt also blocks uninstalling the updated revision.
  const uninstall = makeUninstallManifest(next, {
    approvalDigest: nextApproval.approvalDigest,
    dispositions: { analytics_site: 'delete' }
  });
  const uninstallPreflight = ws2.buildPreflightReport({
    manifest: uninstall, capabilitySnapshot: makeSnapshot(), now: NOW + 50
  });
  const uninstallApproval = ws2.buildApprovalRequest({
    manifest: uninstall,
    preflight: uninstallPreflight,
    approvalId: 'c'.repeat(32),
    issuedAt: NOW + 50,
    expiresAt: NOW + 600,
    baseManifest: next
  });
  throwsCode(() => ws2.buildUninstallPlan({
    manifest: uninstall,
    baseManifest: next,
    baseApproval: nextApproval,
    receipts: [...baseReceipts, filesReceipt, stray],
    history: [{ manifest: current, approval: currentApproval, receipts: baseReceipts }],
    approval: uninstallApproval,
    preflight: uninstallPreflight,
    serviceState: serviceStateFor(uninstall),
    now: NOW + 100
  }), 'state_not_complete');
});

test('a receipt may not name a resource the manifest does not carry', () => {
  const bare = makeManifest('zip_launch', {
    resources: {
      repository: RESOURCE_PARAMS.zip_launch.repository,
      files: RESOURCE_PARAMS.zip_launch.files,
      pages_project: RESOURCE_PARAMS.zip_launch.pages_project
    }
  });
  const { approval } = approvalFor(bare, { id: 'a' });
  const full = makeManifest('zip_launch');
  const outside = appliedReceipts({ manifest: full, approval })
    .filter(receipt => receipt.resourceKey === 'analytics_site');
  assert.equal(outside.length, 1);

  const chain = ws2.verifyReceiptChain({
    manifest: bare, approval, receipts: outside, now: NOW + 100
  });
  assert.equal(chain.ok, false);
  // Rejected before operation comparison so a null/mismatched operationId
  // cannot disguise an out-of-manifest resource as a soft mismatch.
  assert.ok(chain.codes.some(item => item.code === 'unknown_receipt_resource'));
});

test('a history link that matches no preceding approval is refused', () => {
  const current = makeManifest('zip_launch');
  const currentApproval = approvalFor(current, { id: 'a' }).approval;
  const baseReceipts = appliedReceipts({ manifest: current, approval: currentApproval });
  const updateResources = {
    ...RESOURCE_PARAMS.zip_launch,
    files: commit('Update Willow Studio', [file('public/index.html', '9')])
  };
  const updateArtifact = { ...ARTIFACT, digest: 'b'.repeat(64) };
  // The intermediate update claims a base approval that matches nothing.
  const mid = makeManifest('zip_launch', {
    kind: 'update',
    base: {
      manifestDigest: ws2.manifestDigest(current),
      artifactDigest: current.artifact.digest,
      approvalDigest: 'f'.repeat(64),
      revision: 'rev-1'
    },
    artifact: updateArtifact,
    resources: updateResources
  });
  const midApproval = approvalFor(mid, { id: 'b', issuedAt: NOW + 30 }).approval;
  const midReceipts = appliedReceipts({ manifest: mid, approval: midApproval, now: NOW + 30 })
    .filter(receipt => receipt.resourceKey === 'files');
  const next = makeManifest('zip_launch', {
    kind: 'update',
    base: {
      manifestDigest: ws2.manifestDigest(mid),
      artifactDigest: mid.artifact.digest,
      approvalDigest: midApproval.approvalDigest,
      revision: 'rev-2'
    },
    artifact: { ...ARTIFACT, digest: 'c'.repeat(64) },
    resources: {
      ...RESOURCE_PARAMS.zip_launch,
      files: commit('Update Willow Studio again', [file('public/index.html', '7')])
    }
  });
  const nextApproval = approvalFor(next, { id: 'e', issuedAt: NOW + 40 }).approval;
  const nextReceipts = appliedReceipts({ manifest: next, approval: nextApproval, now: NOW + 40 })
    .filter(receipt => receipt.resourceKey === 'files');
  const history = [
    { manifest: current, approval: currentApproval, receipts: baseReceipts },
    { manifest: mid, approval: midApproval, receipts: midReceipts }
  ];

  throwsCode(() => ws2.verifyReceiptChain({
    manifest: next, approval: nextApproval,
    receipts: [...baseReceipts, ...midReceipts, ...nextReceipts],
    history, now: NOW + 100
  }), 'base_changed');

  const uninstall = makeUninstallManifest(next, {
    approvalDigest: nextApproval.approvalDigest,
    dispositions: { analytics_site: 'delete' }
  });
  const uninstallPreflight = ws2.buildPreflightReport({
    manifest: uninstall, capabilitySnapshot: makeSnapshot(), now: NOW + 50
  });
  const uninstallApproval = ws2.buildApprovalRequest({
    manifest: uninstall, preflight: uninstallPreflight, approvalId: 'c'.repeat(32),
    issuedAt: NOW + 50, expiresAt: NOW + 600, baseManifest: next
  });
  throwsCode(() => ws2.buildUninstallPlan({
    manifest: uninstall, baseManifest: next, baseApproval: nextApproval,
    receipts: [...baseReceipts, ...midReceipts, ...nextReceipts],
    history, approval: uninstallApproval, preflight: uninstallPreflight,
    serviceState: serviceStateFor(uninstall), now: NOW + 100
  }), 'base_changed');

  // The same three-phase chain with a genuine intermediate approval verifies
  // complete, so the refusal is about the fabricated link, not the depth.
  const genuineMid = makeManifest('zip_launch', {
    kind: 'update',
    base: {
      manifestDigest: ws2.manifestDigest(current),
      artifactDigest: current.artifact.digest,
      approvalDigest: currentApproval.approvalDigest,
      revision: 'rev-1'
    },
    artifact: updateArtifact,
    resources: updateResources
  });
  const genuineMidApproval = approvalFor(genuineMid, { id: 'b', issuedAt: NOW + 30 }).approval;
  const genuineMidReceipts = appliedReceipts({
    manifest: genuineMid, approval: genuineMidApproval, now: NOW + 30
  }).filter(receipt => receipt.resourceKey === 'files');
  const genuineNext = makeManifest('zip_launch', {
    kind: 'update',
    base: {
      manifestDigest: ws2.manifestDigest(genuineMid),
      artifactDigest: genuineMid.artifact.digest,
      approvalDigest: genuineMidApproval.approvalDigest,
      revision: 'rev-2'
    },
    artifact: { ...ARTIFACT, digest: 'c'.repeat(64) },
    resources: {
      ...RESOURCE_PARAMS.zip_launch,
      files: commit('Update Willow Studio again', [file('public/index.html', '7')])
    }
  });
  const genuineNextApproval = approvalFor(genuineNext, { id: 'e', issuedAt: NOW + 40 }).approval;
  const genuineNextReceipts = appliedReceipts({
    manifest: genuineNext, approval: genuineNextApproval, now: NOW + 40
  }).filter(receipt => receipt.resourceKey === 'files');
  const genuineHistory = [
    { manifest: current, approval: currentApproval, receipts: baseReceipts },
    { manifest: genuineMid, approval: genuineMidApproval, receipts: genuineMidReceipts }
  ];
  const chain = ws2.verifyReceiptChain({
    manifest: genuineNext, approval: genuineNextApproval,
    receipts: [...baseReceipts, ...genuineMidReceipts, ...genuineNextReceipts],
    history: genuineHistory, now: NOW + 100
  });
  assert.equal(chain.ok, true);
  assert.equal(chain.complete, true);

  // A history approval must also carry the decision of its own phase.
  throwsCode(() => ws2.verifyReceiptChain({
    manifest: genuineNext, approval: genuineNextApproval,
    receipts: [...baseReceipts, ...genuineMidReceipts, ...genuineNextReceipts],
    history: [
      { manifest: current, approval: { ...currentApproval, decision: 'update' }, receipts: baseReceipts },
      { manifest: genuineMid, approval: genuineMidApproval, receipts: genuineMidReceipts }
    ],
    now: NOW + 100
  }), 'receipt_gate_changed');
});

test('catalogue names with an @ survive the adapter and receipt boundaries', () => {
  const manifest = makeManifest('email_routing');
  const { approval } = approvalFor(manifest, { id: 'a' });
  const descriptor = resourceOf('email_routing', 'email_rule');
  const entry = manifest.resources.find(resource => resource.key === 'email_rule');
  const identity = ws2.resourceIdentity({
    fence: manifest.fence, serviceId: 'email_routing', descriptor, params: entry.params
  });
  assert.equal(identity.providerName, 'contact@willow.example');

  const result = {
    outcome: 'applied',
    provider: { provider: 'cloudflare', resourceId: 'rule-7', resourceName: identity.providerName },
    output: { digest: 'd'.repeat(64), revision: 'rev-1' },
    error: null
  };
  const cloudflare = ws2.createInertAdapter('cloudflare');
  const validated = ws2.validateAdapterResult(result, {
    method: 'apply', effect: 'create', adapter: cloudflare, identity
  });
  assert.equal(validated.provider.resourceName, 'contact@willow.example');

  // The charset extension never relaxes the deterministic-name binding.
  throwsCode(() => ws2.validateAdapterResult({
    ...result,
    provider: { ...result.provider, resourceName: 'contact@other.example' }
  }, { method: 'apply', effect: 'create', adapter: cloudflare, identity }), 'invalid_adapter_result');

  const receipts = appliedReceipts({ manifest, approval });
  const chain = ws2.verifyReceiptChain({ manifest, approval, receipts, now: NOW + 100 });
  assert.equal(chain.ok, true);
  assert.equal(chain.complete, true);
  assert.equal(chain.resources.email_rule.state, 'applied');
  assert.equal(chain.resources.email_rule.providerName, 'contact@willow.example');
});

test('catalogue email-rule names up to 254 characters survive adapter and receipt boundaries', () => {
  // contact@ (8) + 246-char hostname = 254, the email-rule template max.
  const longHost = ['a'.repeat(63), 'b'.repeat(63), 'c'.repeat(63), 'd'.repeat(50), 'com'].join('.');
  assert.equal(longHost.length, 246);
  const longName = 'contact@' + longHost;
  assert.equal(longName.length, 254);

  const manifest = makeManifest('email_routing', {
    resources: {
      email_rule: {
        hostname: longHost,
        alias: 'contact',
        destination: 'owner@willow.example'
      }
    }
  });
  const { approval } = approvalFor(manifest, { id: 'a' });
  const descriptor = resourceOf('email_routing', 'email_rule');
  const entry = manifest.resources.find(resource => resource.key === 'email_rule');
  const identity = ws2.resourceIdentity({
    fence: manifest.fence, serviceId: 'email_routing', descriptor, params: entry.params
  });
  assert.equal(identity.providerName, longName);

  const result = {
    outcome: 'applied',
    provider: { provider: 'cloudflare', resourceId: 'rule-long', resourceName: identity.providerName },
    output: { digest: 'd'.repeat(64), revision: 'rev-1' },
    error: null
  };
  const cloudflare = ws2.createInertAdapter('cloudflare');
  const validated = ws2.validateAdapterResult(result, {
    method: 'apply', effect: 'create', adapter: cloudflare, identity
  });
  assert.equal(validated.provider.resourceName, longName);

  const receipts = appliedReceipts({ manifest, approval });
  assert.equal(receipts[0].provider.resourceName.length, 254);
  const chain = ws2.verifyReceiptChain({ manifest, approval, receipts, now: NOW + 100 });
  assert.equal(chain.ok, true);
  assert.equal(chain.complete, true);
  assert.equal(chain.resources.email_rule.providerName, longName);
});

test('a receipt for an optional resource absent from the manifest is rejected', () => {
  const manifest = makeManifest('zip_launch', {
    resources: {
      repository: RESOURCE_PARAMS.zip_launch.repository,
      files: RESOURCE_PARAMS.zip_launch.files,
      pages_project: RESOURCE_PARAMS.zip_launch.pages_project
    }
  });
  assert.equal(manifest.resources.some(resource => resource.key === 'analytics_site'), false);
  const { approval } = approvalFor(manifest, { id: 'a' });

  // operationId null used to match expectedOperation(null) for an absent
  // optional resource, so the receipt slipped through without invalidating
  // the chain.
  const stray = {
    v: 1,
    kind: 'launch-and-own-provisioning-receipt',
    receiptId: 'receipt-absent',
    approvalId: approval.approvalId,
    approvalDigest: approval.approvalDigest,
    fence: manifest.fence,
    service: manifest.service,
    resourceKey: 'analytics_site',
    operationId: null,
    attempt: 1,
    identityDigest: 'a'.repeat(64),
    idempotencyKey: 'b'.repeat(64),
    provider: null,
    outcome: 'unknown',
    output: null,
    error: null,
    reconcile: { required: true, reason: 'timeout before response' },
    startedAt: NOW + 10,
    finishedAt: NOW + 20
  };
  throwsCode(() => ws2.validateReceipt(stray, { manifest }), 'unknown_receipt_resource');

  const receipts = [...appliedReceipts({ manifest, approval }), stray];
  const chain = ws2.verifyReceiptChain({ manifest, approval, receipts, now: NOW + 100 });
  assert.equal(chain.ok, false);
  assert.ok(chain.codes.some(item => item.code === 'unknown_receipt_resource'));
});

// ---------------------------------------------------------------------------
// Ownership and safety invariants
// ---------------------------------------------------------------------------

test('every resource has an owner and an explicit uninstall disposition', () => {
  const ownership = new Set(['customer', 'launch-and-own', 'external']);
  const dispositions = new Set(['delete', 'retain', 'manual', 'cascade']);
  for (const service of ws2.SERVICES) {
    assert.equal(service.uninstallContract.owner, 'customer');
    assert.equal(service.uninstallContract.credentialsTouched, false);
    assert.ok(dispositions.has(service.uninstallContract.defaultDataDisposition));
    for (const resource of service.resources) {
      assert.ok(ownership.has(resource.ownership), service.id + '.' + resource.key + ': ownership');
      assert.ok(dispositions.has(resource.uninstall.disposition),
        service.id + '.' + resource.key + ': uninstall disposition');
      if (resource.ownership === 'external') {
        assert.equal(resource.manual, true, service.id + '.' + resource.key + ': external must be manual');
      }
      if (resource.manual) {
        assert.equal(resource.operations.apply, null);
        assert.equal(resource.operations.remove, null);
      }
      if (resource.uninstall.disposition === 'manual') {
        assert.ok(resource.uninstall.manualStep, service.id + '.' + resource.key + ': manual step');
      }
    }
  }
  const assistant = ws2.getService('assistant');
  assert.equal(assistant.resources.find(resource => resource.key === 'github_app').ownership, 'external');
  assert.equal(assistant.uninstallContract.credentialsTouched, false);
});

test('the contract layer performs no network I/O and holds no credential', () => {
  const files = readdirSync(SRC).filter(name => name.endsWith('.mjs'));
  assert.ok(files.length >= 10);
  const source = files.map(name => readFileSync(join(SRC, name), 'utf8')).join('\n');
  assert.doesNotMatch(source, /\bfetch\s*\(/);
  assert.doesNotMatch(source, /\bhttps?\.request\b/);
  assert.doesNotMatch(source, /from\s+['"]node:https?['"]/);
  assert.doesNotMatch(source, /from\s+['"]node:net['"]/);
  assert.doesNotMatch(source, /\bprocess\.env\b/);
  assert.doesNotMatch(source, /\bXMLHttpRequest\b/);
  assert.doesNotMatch(source, /Authorization\s*:/);

  const serialized = JSON.stringify(ws2.SERVICES);
  assert.doesNotMatch(serialized, /gh[pousr]_[A-Za-z0-9]{20,}/);
  assert.doesNotMatch(serialized, /github_pat_[A-Za-z0-9_]{20,}/);
  assert.doesNotMatch(serialized, /-----BEGIN [A-Z ]*PRIVATE KEY-----/);
});

test('contract rejections carry a stable code and a plain sentence', () => {
  try {
    ws2.validateManifest({});
    assert.fail('expected a rejection');
  } catch (error) {
    assert.equal(ws2.isProvisioningContractError(error), true);
    assert.equal(error.code, 'invalid_manifest');
    assert.ok(error.message.length > 10);
  }
  try {
    ws2.validateFence(null);
    assert.fail('expected a rejection');
  } catch (error) {
    assert.equal(error.name, 'ProvisioningContractError');
    assert.equal(error.code, 'invalid_fence');
  }
});
