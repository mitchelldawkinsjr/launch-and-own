import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFixtureRegistry,
  createExtensionAdapter,
  defineExtension,
  createServiceRegistry,
  FIXTURE_EXTENSION
} from '../../onboarding/ws10-catalog/index.mjs';
import {
  APPROVAL_IDS,
  createLifecycleHarness,
  makeManifest
} from '../ws5-lifecycle/scenario.mjs';
import { providerWrites, fixtureHarness, makeSite } from './support.mjs';

const refusal = (fn, code) => assert.throws(fn, error => {
  assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code);
  return true;
});

async function refusesAsync(promise, code) {
  try {
    await promise;
  } catch (error) {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code);
    return error;
  }
  assert.fail('expected ' + code + ' to be refused');
}

test('the SDK only builds from a reviewed extension entry and the shared manager', () => {
  const registry = createFixtureRegistry();
  const harness = createLifecycleHarness({});
  const consentFor = ({ manifest }) => harness.consentFor(manifest);
  const manifestFor = () => undefined;
  refusal(() => createExtensionAdapter({ registry, entry: registry.get('analytics'), manager: harness.manager,
    consentFor, manifestFor }), 'extension_entry_required');
  refusal(() => createExtensionAdapter({
    registry,
    entry: { ...registry.get('fixture.visitor-insights'), digest: '0'.repeat(64) },
    manager: harness.manager, consentFor, manifestFor
  }), 'extension_entry_drift');
  refusal(() => createExtensionAdapter({
    registry, entry: registry.get('fixture.visitor-insights'), manager: {}, consentFor, manifestFor
  }), 'lifecycle_manager_required');
  refusal(() => createExtensionAdapter({
    registry, entry: registry.get('fixture.visitor-insights'), manager: harness.manager,
    consentFor: null, manifestFor
  }), 'consent_builder_required');
  refusal(() => createExtensionAdapter({
    registry, entry: registry.get('fixture.visitor-insights'), manager: harness.manager, consentFor
  }), 'manifest_builder_required');
  refusal(() => createExtensionAdapter({}), 'registry_required');
});

test('an extension cannot dispatch a manifest outside its reviewed service and resources', () => {
  const formsExtension = defineExtension({
    kind: 'launch-and-own-service-extension',
    id: 'test.forms-database-only',
    service: 'forms',
    resourceKeys: ['database'],
    label: 'Forms database only (test)',
    summary: 'A test descriptor that owns only the forms database resource.',
    availability: 'planned',
    notes: [],
    ownerActions: []
  });
  const registry = createServiceRegistry({ extensions: [formsExtension] });
  const harness = createLifecycleHarness({});
  const adapter = createExtensionAdapter({
    registry,
    entry: registry.get(formsExtension.id),
    manager: harness.manager,
    consentFor: ({ manifest }) => harness.consentFor(manifest),
    manifestFor: () => makeManifest('forms')
  });
  refusal(() => adapter.assertManifestScope(makeManifest('zip_launch')), 'adapter_service_mismatch');
  refusal(() => adapter.assertManifestScope(makeManifest('forms')),
    'adapter_resource_scope_violation');
  assert.throws(() => adapter.assertManifestScope({ service: 'forms' }), error =>
    error.code === 'extension_manifest_invalid');
});

test('an incompatible site is refused before any provider call', async () => {
  const f = fixtureHarness();
  const noPages = makeSite({ pagesProjectId: undefined, pagesProjectName: undefined });
  const before = providerWrites(f.lifecycle).length;
  const error = await refusesAsync(f.adapter.begin({
    jobId: 'ws10-refused-site',
    clickKey: 'ws10-click-refused',
    site: noPages,
    snapshot: f.snapshot,
    checks: f.checks
  }), 'site_not_compatible');
  assert.equal(error.details.state, 'needs_launch');
  assert.equal(providerWrites(f.lifecycle).length, before);
});

test('one Add click is one job and a second click is answered honestly', async () => {
  const f = fixtureHarness();
  const first = await f.adapter.begin({
    jobId: 'ws10-click-once',
    clickKey: 'ws10-click-0001',
    site: f.site,
    snapshot: f.snapshot,
    checks: f.checks
  });
  assert.equal(first.status, 'created');
  assert.equal(first.checkpoint.phase, 'preflight_ready');
  assert.equal(first.assessment.state, 'fixture_only');

  const replay = await f.adapter.begin({
    jobId: 'ws10-click-once-other',
    clickKey: 'ws10-click-0001',
    site: f.site,
    snapshot: f.snapshot,
    checks: f.checks
  });
  assert.equal(replay.status, 'existing');
  assert.equal(replay.checkpoint.jobId, 'ws10-click-once');

  // Close the first job, then race two fresh clicks: one job, one honest refusal.
  await f.lifecycle.manager.cancelActivation({ jobId: 'ws10-click-once' });
  const raced = await Promise.allSettled([
    f.adapter.begin({
      jobId: 'ws10-click-race-a', clickKey: 'ws10-click-0002',
      site: f.site, snapshot: f.snapshot, checks: f.checks
    }),
    f.adapter.begin({
      jobId: 'ws10-click-race-b', clickKey: 'ws10-click-0003',
      site: f.site, snapshot: f.snapshot, checks: f.checks
    })
  ]);
  assert.equal(raced.filter(result => result.status === 'fulfilled').length, 1);
  const loser = raced.find(result => result.status === 'rejected');
  assert.equal(loser.reason.code, 'activation_active');
  assert.equal(providerWrites(f.lifecycle).length, 0);
});

test('the fixture runs the complete shared lifecycle and verifies live', async () => {
  const f = fixtureHarness();
  const result = await f.adapter.journey({
    jobId: 'ws10-journey',
    clickKey: 'ws10-click-journey',
    site: f.site,
    snapshot: f.snapshot,
    approvalId: APPROVAL_IDS.zip,
    expected: f.expected(),
    checks: f.checks
  });
  assert.equal(result.status, 'verified');
  assert.equal(result.verified, true);
  assert.equal(result.phase, 'live');
  assert.equal(result.availability, 'not_available');
  assert.equal(result.fixtureOnly, true);
  assert.equal(result.service, 'analytics');
  assert.equal(result.entry, 'fixture.visitor-insights');
  assert.equal(result.observations.length, 1);
  assert.equal(result.observations[0].resourceKey, 'analytics_site');
  assert.deepEqual(result.dispatched, ['analytics_site']);

  const writes = providerWrites(f.lifecycle);
  assert.equal(writes.length, 1, 'exactly one provider write');
  assert.equal(writes[0].operationId, 'cloudflare.analytics.site.register');
  assert.equal(f.lifecycle.store.readJob('ws10-journey').phase, 'live');

  const ticket = [...f.lifecycle.cloudflare.state.values()][0];
  assert.equal(ticket.deleted, false);
  assert.equal(ticket.service, 'analytics');
});

test('a second Add after live points at update or uninstall instead of a new pipeline', async () => {
  const f = fixtureHarness();
  await f.adapter.journey({
    jobId: 'ws10-journey-live',
    clickKey: 'ws10-click-live',
    site: f.site,
    snapshot: f.snapshot,
    approvalId: APPROVAL_IDS.zip,
    expected: f.expected(),
    checks: f.checks
  });
  const error = await refusesAsync(f.adapter.journey({
    jobId: 'ws10-journey-second',
    clickKey: 'ws10-click-second',
    site: f.site,
    snapshot: f.snapshot,
    approvalId: APPROVAL_IDS.alt,
    expected: f.expected(),
    checks: f.checks
  }), 'activation_live');
  assert.equal(error.details.phase, 'live');
  assert.equal(providerWrites(f.lifecycle).length, 1);
});

test('uninstall reuses the same lifecycle and deletes exactly the recorded resource', async () => {
  const f = fixtureHarness();
  const run = await f.adapter.journey({
    jobId: 'ws10-uninstall-base',
    clickKey: 'ws10-click-uninstall-base',
    site: f.site,
    snapshot: f.snapshot,
    approvalId: APPROVAL_IDS.zip,
    expected: f.expected(),
    checks: f.checks
  });
  const removed = await f.adapter.uninstall({
    jobId: 'ws10-uninstall-job',
    clickKey: 'ws10-click-uninstall',
    site: f.site,
    baseManifest: run.manifest,
    baseApproval: run.approval,
    snapshot: f.snapshot,
    approvalId: APPROVAL_IDS.uninstall,
    expected: f.expected(),
    checks: f.checks
  });
  assert.equal(removed.status, 'uninstalled');
  assert.equal(removed.checkpoint.phase, 'uninstalled');
  assert.equal(removed.exportObligation.destructive, false);
  assert.equal(removed.exportRecord, null);
  assert.equal(removed.availability, 'not_available');
  const removeCalls = f.lifecycle.cloudflare.calls.filter(call => call.method === 'remove');
  assert.equal(removeCalls.length, 1);
  assert.equal(removeCalls[0].operationId, 'cloudflare.analytics.site.delete');
  assert.equal([...f.lifecycle.cloudflare.state.values()][0].deleted, true);
});

test('a foreign snapshot fence cannot be used to authorize the fixture', async () => {
  const f = fixtureHarness();
  const foreign = {
    ...f.snapshot,
    fence: {
      owner: { provider: 'github', id: 9999, login: 'someone-else' },
      account: { provider: 'cloudflare', accountId: 'f'.repeat(32) },
      site: { id: 'site_other', slug: 'other-site' }
    }
  };
  await refusesAsync(f.adapter.begin({
    jobId: 'ws10-foreign-fence',
    clickKey: 'ws10-click-foreign',
    site: f.site,
    snapshot: foreign,
    checks: f.checks
  }), 'account_mismatch');
  assert.equal(providerWrites(f.lifecycle).length, 0);
});

test('the extension registry itself is the only source of the fixture descriptor', () => {
  const registry = createFixtureRegistry();
  assert.deepEqual(FIXTURE_EXTENSION.resourceKeys, ['analytics_site']);
  assert.equal(registry.get('fixture.visitor-insights').kind, 'extension');
  assert.equal(registry.list({ availability: 'fixture_only' }).length, 1);
});
