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
import {
  fixtureHarness,
  makeSite,
  providerWrites,
  provisionFixture,
  uninstallFixture
} from './support.mjs';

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
  const run = await provisionFixture(f, {
    jobId: 'ws10-journey',
    clickKey: 'ws10-click-journey'
  });
  const result = run.verified;
  assert.equal(result.verified, true);
  assert.equal(result.checkpoint.phase, 'live');
  assert.equal(run.started.assessment.state, 'fixture_only');
  assert.equal(run.started.site.digest, f.site.digest);
  assert.equal(run.reviewed.checkpoint.phase, 'awaiting_approval');
  assert.equal(run.decision.reviewDigest, run.reviewed.bundle.reviewDigest);
  assert.equal(run.decision.decision, 'approved');
  assert.equal(f.adapter.availability, 'fixture_only');
  assert.equal(f.adapter.fixtureOnly, true);
  assert.equal(f.adapter.service, 'analytics');
  assert.equal(f.adapter.id, 'fixture.visitor-insights');
  assert.equal(result.observations.length, 1);
  assert.equal(result.observations[0].resourceKey, 'analytics_site');
  assert.deepEqual(run.ran.dispatched, ['analytics_site']);

  const writes = providerWrites(f.lifecycle);
  assert.equal(writes.length, 1, 'exactly one provider write');
  assert.equal(writes[0].operationId, 'cloudflare.analytics.site.register');
  assert.equal(f.lifecycle.store.readJob('ws10-journey').phase, 'live');

  const ticket = [...f.lifecycle.cloudflare.state.values()][0];
  assert.equal(ticket.deleted, false);
  assert.equal(ticket.service, 'analytics');
});

test('review stops before any write and authorization needs a recorded owner decision', async () => {
  const f = fixtureHarness();
  const started = await f.adapter.begin({
    jobId: 'ws10-decision-required',
    clickKey: 'ws10-click-decision',
    site: f.site,
    snapshot: f.snapshot,
    checks: f.checks
  });
  const consent = f.consentFor(started.manifest);
  const reviewed = await f.adapter.review({
    jobId: 'ws10-decision-required',
    manifest: started.manifest,
    preflight: started.report,
    approvalId: APPROVAL_IDS.zip,
    consent,
    expected: f.expected()
  });
  assert.equal(reviewed.checkpoint.phase, 'awaiting_approval');
  assert.equal(reviewed.reviewDigest, reviewed.bundle.reviewDigest);
  assert.equal(providerWrites(f.lifecycle).length, 0, 'review never dispatches');

  // The SDK does not expose a one-call journey that turns its own review into
  // an authorization, and an approval envelope alone is not a decision.
  assert.equal(f.adapter.journey, undefined);
  assert.equal(f.adapter.uninstall, undefined);
  await refusesAsync(f.adapter.authorize({
    jobId: 'ws10-decision-required',
    manifest: started.manifest,
    preflight: started.report,
    approval: reviewed.approvalRequest,
    consent,
    expected: f.expected()
  }), 'owner_decision_required');
  await refusesAsync(f.adapter.authorize({
    jobId: 'ws10-decision-required',
    manifest: started.manifest,
    preflight: started.report,
    approval: reviewed.approvalRequest,
    decisionId: '0'.repeat(64),
    consent,
    expected: f.expected()
  }), 'untrusted_owner_decision');
  assert.equal(providerWrites(f.lifecycle).length, 0);

  assert.throws(() => f.adapter.recordOwnerDecision({
    jobId: 'ws10-decision-required',
    manifest: started.manifest,
    review: reviewed
  }), error => error.code === 'invalid_owner_decision');

  const rejected = f.adapter.recordOwnerDecision({
    jobId: 'ws10-decision-required',
    manifest: started.manifest,
    review: reviewed,
    decision: 'rejected',
    decidedBy: 'fixture-owner'
  });
  await refusesAsync(f.adapter.authorize({
    jobId: 'ws10-decision-required',
    manifest: started.manifest,
    preflight: started.report,
    approval: reviewed.approvalRequest,
    decisionId: rejected.decisionId,
    consent,
    expected: f.expected()
  }), 'owner_decision_rejected');

  const decision = f.adapter.recordOwnerDecision({
    jobId: 'ws10-decision-required',
    manifest: started.manifest,
    review: reviewed,
    decidedBy: 'fixture-owner'
  });
  const approved = await f.adapter.authorize({
    jobId: 'ws10-decision-required',
    manifest: started.manifest,
    preflight: started.report,
    approval: reviewed.approvalRequest,
    decisionId: decision.decisionId,
    consent,
    expected: f.expected()
  });
  const ran = await f.adapter.apply({
    jobId: 'ws10-decision-required',
    manifest: started.manifest,
    preflight: started.report,
    approval: reviewed.approvalRequest,
    execution: approved.execution,
    expected: f.expected()
  });
  assert.deepEqual(ran.dispatched, ['analytics_site']);
  assert.equal(providerWrites(f.lifecycle).length, 1);
});

test('the assessed site, manifest and snapshot must be the same tenant', async () => {
  const f = fixtureHarness();
  const wrongAccount = makeSite({ cloudflareAccountId: 'f'.repeat(32) });
  await refusesAsync(f.adapter.begin({
    jobId: 'ws10-wrong-account',
    clickKey: 'ws10-click-wrong-account',
    site: wrongAccount,
    snapshot: f.snapshot,
    checks: f.checks
  }), 'site_account_mismatch');

  const wrongSite = makeSite({ siteId: 'site_other' });
  await refusesAsync(f.adapter.begin({
    jobId: 'ws10-wrong-site',
    clickKey: 'ws10-click-wrong-site',
    site: wrongSite,
    snapshot: f.snapshot,
    checks: f.checks
  }), 'site_manifest_mismatch');

  const wrongRepository = makeSite({ repositoryName: 'esp-other-site' });
  await refusesAsync(f.adapter.begin({
    jobId: 'ws10-wrong-repository',
    clickKey: 'ws10-click-wrong-repository',
    site: wrongRepository,
    snapshot: f.snapshot,
    checks: f.checks
  }), 'site_manifest_mismatch');

  await refusesAsync(f.adapter.begin({
    jobId: 'ws10-site-override',
    clickKey: 'ws10-click-site-override',
    site: f.site,
    snapshot: f.snapshot,
    checks: { ...f.checks, site: wrongSite }
  }), 'assessment_site_conflict');
  assert.equal(providerWrites(f.lifecycle).length, 0);
});

test('a second Add after live points at update or uninstall instead of a new pipeline', async () => {
  const f = fixtureHarness();
  await provisionFixture(f, {
    jobId: 'ws10-journey-live',
    clickKey: 'ws10-click-live'
  });
  const error = await refusesAsync(f.adapter.begin({
    jobId: 'ws10-journey-second',
    clickKey: 'ws10-click-second',
    site: f.site,
    snapshot: f.snapshot,
    checks: f.checks
  }), 'activation_live');
  assert.equal(error.details.phase, 'live');
  assert.equal(providerWrites(f.lifecycle).length, 1);
});

test('uninstall reuses the same lifecycle and deletes exactly the recorded resource', async () => {
  const f = fixtureHarness();
  const run = await provisionFixture(f, {
    jobId: 'ws10-uninstall-base',
    clickKey: 'ws10-click-uninstall-base'
  });
  const removed = await uninstallFixture(f, run, {
    jobId: 'ws10-uninstall-job',
    clickKey: 'ws10-click-uninstall'
  });
  assert.equal(removed.ran.checkpoint.phase, 'uninstalled');
  assert.equal(removed.begun.exportObligation.destructive, false);
  assert.equal(removed.decision.reviewDigest, removed.reviewed.bundle.reviewDigest);
  assert.equal(removed.approved.exportRecord, undefined);
  assert.equal(f.adapter.availability, 'fixture_only');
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
    },
    providers: {
      ...f.snapshot.providers,
      cloudflare: { ...f.snapshot.providers.cloudflare, accountId: 'f'.repeat(32) }
    }
  };
  await refusesAsync(f.adapter.begin({
    jobId: 'ws10-foreign-fence',
    clickKey: 'ws10-click-foreign',
    site: f.site,
    snapshot: foreign,
    checks: f.checks
  }), 'snapshot_fence_mismatch');
  assert.equal(providerWrites(f.lifecycle).length, 0);
});

test('the extension registry itself is the only source of the fixture descriptor', () => {
  const registry = createFixtureRegistry();
  assert.deepEqual(FIXTURE_EXTENSION.resourceKeys, ['analytics_site']);
  assert.equal(registry.get('fixture.visitor-insights').kind, 'extension');
  assert.equal(registry.list({ availability: 'fixture_only' }).length, 1);
});
