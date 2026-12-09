// WS9: the checked-in local plan cannot drift from the shared catalogue.
//
// `assistant/provisioning/manifest.json` still explains the plan to the owner,
// but the catalogue decides provider names, resource membership, manual steps
// and what may ever be deleted. Every mutation below is one the old JSON could
// have carried silently; each must now be a blocking report.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  CONTRACT,
  compareProvisioningManifest
} from '../../assistant/provisioning/contract.mjs';
import { makeAssistantManifest } from './scenario.mjs';

async function localPlan() {
  return JSON.parse(await readFile(
    new URL('../../assistant/provisioning/manifest.json', import.meta.url), 'utf8'));
}

function entry(local, id) {
  return local.resources.find(resource => resource.id === id);
}

function report(local) {
  return compareProvisioningManifest({ local, manifest: makeAssistantManifest() });
}

test('a clean local plan matches every catalogue resource', async () => {
  const result = report(await localPlan());
  assert.equal(result.ok, true, JSON.stringify(result.blocking));
  assert.deepEqual(result.blocking, []);
  assert.equal(result.contract.ok, true);
  assert.deepEqual(result.contract.expected, CONTRACT);
  // Every provider resource is matched by name, not just by presence.
  const matched = result.entries.filter(item => item.status === 'matched' && item.resourceKey);
  assert.deepEqual(matched.map(item => item.resourceKey).sort(),
    ['database', 'repository', 'worker']);
});

test('a missing contract stamp is blocking drift', async () => {
  const local = await localPlan();
  delete local.contract;
  const result = report(local);
  assert.equal(result.ok, false);
  assert.ok(result.blocking.includes('contract_stamp_drift'));

  const outdated = await localPlan();
  outdated.contract.serviceCatalogVersion = 2;
  assert.ok(report(outdated).blocking.includes('contract_stamp_drift'));
});

test('a missing or extra provider resource is blocking drift', async () => {
  const missing = await localPlan();
  missing.resources = missing.resources.filter(resource => resource.id !== 'd1');
  assert.ok(report(missing).blocking.includes('catalog_resource_missing'));

  const unknown = await localPlan();
  unknown.resources.push({
    id: 'extra-worker',
    provider: 'cloudflare',
    kind: 'worker_script',
    nameTemplate: 'lo-assistant-{siteSlug}-extra',
    createdBy: 'wrangler',
    cost: 'free_tier',
    rollback: 'delete_if_created_this_run'
  });
  const result = report(unknown);
  assert.equal(result.ok, false);
  assert.ok(result.blocking.includes('provider_name_drift:worker'));
});

test('a renamed provider object is blocking drift', async () => {
  const local = await localPlan();
  entry(local, 'd1').nameTemplate = 'assistant-db-{siteSlug}';
  const result = report(local);
  assert.ok(result.blocking.includes('provider_name_drift:database'));
  const drifted = result.entries.find(item => item.resourceKey === 'database' && item.status === 'drift');
  assert.match(drifted.detail, /differs from contract name/);
});

test('a local provider that differs from the catalogue is blocking', async () => {
  const provider = await localPlan();
  entry(provider, 'assistant-repo').provider = 'cloudflare';
  const result = report(provider);
  assert.equal(result.ok, false);
  assert.ok(result.blocking.includes('provider_drift:repository'));

  const manual = await localPlan();
  entry(manual, 'access-app').provider = 'github';
  assert.ok(report(manual).blocking.includes('provider_drift:access_application'));
});

test('a rollback that would delete a catalog-retained repository is blocking', async () => {
  const local = await localPlan();
  entry(local, 'assistant-repo').rollback = 'delete_if_created_this_run';
  const result = report(local);
  assert.ok(result.blocking.includes('rollback_destroys_retained:repository'));
});

test('a manual owner resource cannot claim an automatic rollback', async () => {
  const local = await localPlan();
  entry(local, 'access-app').rollback = 'delete_if_created_this_run';
  assert.ok(report(local).blocking.includes('manual_rollback_unsafe'));
});

test('an unknown local kind and a leaked secret value are blocking', async () => {
  const unknown = await localPlan();
  unknown.resources.push({ id: 'mystery', provider: 'cloudflare', kind: 'magic_bucket' });
  assert.ok(report(unknown).blocking.includes('unknown_local_resource'));

  const leaked = await localPlan();
  entry(leaked, 'secrets').value = '-----BEGIN RSA PRIVATE KEY-----\nMIIE';
  assert.ok(report(leaked).blocking.includes('secret_material_in_manifest'));

  const topLevel = await localPlan();
  topLevel.githubAppPem = 'ghp_' + 'a'.repeat(32);
  assert.ok(report(topLevel).blocking.includes('secret_material_in_manifest'));
});

test('a deferred resource is reported and does not satisfy a required one', async () => {
  const local = await localPlan();
  const result = report(local);
  const deferred = result.entries.find(item => item.status === 'deferred');
  assert.equal(deferred.localId, 'preview-worker');

  const onlyDeferred = await localPlan();
  onlyDeferred.resources = onlyDeferred.resources.filter(resource => resource.id !== 'worker');
  assert.ok(report(onlyDeferred).blocking.includes('catalog_resource_missing'));
});
