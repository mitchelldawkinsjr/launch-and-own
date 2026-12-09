import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFixtureRegistry,
  fixtureManifestFor,
  createExtensionAdapter,
  defineExtension,
  createServiceRegistry,
  FIXTURE_EXTENSION
} from '../../onboarding/ws10-catalog/index.mjs';
import {
  APPROVAL_IDS,
  createLifecycleHarness,
  defaultExportData,
  makeManifest,
  makeSnapshot,
  makeUninstallManifest
} from '../ws5-lifecycle/scenario.mjs';
import {
  fixtureHarness,
  makeSite,
  providerWrites,
  provisionFixture,
  uninstallFixture
} from './support.mjs';
import { digestOf } from '../../src/ws2-provisioning/index.mjs';
import { formsConsentInputs } from '../ws4-orchestration/scenario.mjs';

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
  const noPages = makeSite({ pagesProjectId: undefined, pagesProjectName: undefined });
  const f = fixtureHarness({ site: noPages });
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
  assert.equal(f.adapter.ownerDecisions, undefined);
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
    decisionId: '0'.repeat(64), authContext: f.ownerSession,
    consent,
    expected: f.expected()
  }), 'untrusted_owner_decision');
  assert.equal(providerWrites(f.lifecycle).length, 0);

  await refusesAsync(f.adapter.recordOwnerDecision({
    jobId: 'ws10-decision-required',
    manifest: started.manifest,
    reviewDigest: reviewed.reviewDigest, authContext: f.ownerSession
  }), 'invalid_owner_decision');

  const rejected = await f.adapter.recordOwnerDecision({
    jobId: 'ws10-decision-required',
    manifest: started.manifest,
    reviewDigest: reviewed.reviewDigest,
    decision: 'rejected', authContext: f.ownerSession
  });
  await refusesAsync(f.adapter.authorize({
    jobId: 'ws10-decision-required',
    manifest: started.manifest,
    preflight: started.report,
    approval: reviewed.approvalRequest,
    decisionId: rejected.decisionId, authContext: f.ownerSession,
    consent,
    expected: f.expected()
  }), 'owner_decision_rejected');

  const decision = await f.adapter.recordOwnerDecision({
    jobId: 'ws10-decision-required',
    manifest: started.manifest,
    reviewDigest: reviewed.reviewDigest,
    decision: 'approved', authContext: f.ownerSession
  });
  const approved = await f.adapter.authorize({
    jobId: 'ws10-decision-required',
    manifest: started.manifest,
    preflight: started.report,
    approval: reviewed.approvalRequest,
    decisionId: decision.decisionId, authContext: f.ownerSession,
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
  await refusesAsync(fixtureHarness({ site: wrongAccount }).adapter.begin({
    jobId: 'ws10-wrong-account',
    clickKey: 'ws10-click-wrong-account',
    site: wrongAccount,
    snapshot: f.snapshot,
    checks: f.checks
  }), 'site_account_mismatch');

  const wrongSite = makeSite({ siteId: 'site_other' });
  await refusesAsync(fixtureHarness({ site: wrongSite }).adapter.begin({
    jobId: 'ws10-wrong-site',
    clickKey: 'ws10-click-wrong-site',
    site: wrongSite,
    snapshot: f.snapshot,
    checks: f.checks
  }), 'site_manifest_mismatch');

  const wrongRepository = makeSite({ repositoryName: 'esp-other-site' });
  await refusesAsync(fixtureHarness({ site: wrongRepository }).adapter.begin({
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


test('a correctly hashed caller review and a stale owner decision cannot authorize a write', async () => {
  const f = fixtureHarness();
  const jobId = 'ws10-stale-owner-decision';
  const began = await f.adapter.begin({
    jobId, clickKey: 'ws10-click-stale-decision', site: f.site, snapshot: f.snapshot, checks: f.checks
  });
  const { manifest, report: preflight } = began;
  const review = await f.adapter.review({ jobId, manifest, preflight, approvalId: APPROVAL_IDS.zip });
  const { reviewDigest, ...bundle } = review.bundle;
  const fakeDigest = digestOf({ ...bundle, expiresAt: bundle.expiresAt + 1 });
  const decisionArgs = { jobId, manifest, decision: 'approved', authContext: f.ownerSession };
  await refusesAsync(f.adapter.recordOwnerDecision({
    ...decisionArgs, reviewDigest: fakeDigest
  }), 'review_mismatch');
  await refusesAsync(f.adapter.recordOwnerDecision({
    ...decisionArgs, reviewDigest, authContext: { githubUserId: f.site.owner.githubUserId }
  }), 'owner_authentication_required');
  const accepted = await f.adapter.recordOwnerDecision({ ...decisionArgs, reviewDigest });
  // Another caller can review the same lifecycle job without going through this adapter.
  await f.lifecycle.manager.reviewJob({
    jobId, manifest, preflight, consent: f.consentFor(manifest), approvalId: APPROVAL_IDS.alt
  });
  await refusesAsync(f.adapter.authorize({
    jobId, manifest, preflight, approval: review.approvalRequest, decisionId: accepted.decisionId,
    authContext: f.ownerSession, expected: f.expected()
  }), 'review_mismatch');
  assert.equal(providerWrites(f.lifecycle).length, 0);
  assert.deepEqual(f.lifecycle.store.consumedApprovals(), []);
});

test('analytics begins only for a hostname present in trusted site evidence', async () => {
  const f = fixtureHarness();
  const foreignHostname = 'foreign.example';
  const input = { jobId: 'ws10-foreign-host', clickKey: 'ws10-click-foreign-host',
    site: f.site, snapshot: f.snapshot, checks: f.checks };
  refusal(() => fixtureManifestFor({ site: f.site, fence: f.snapshot.fence, hostname: foreignHostname }),
    'fixture_hostname_required');

  // Even a builder that returns a valid WS2 manifest cannot select a
  // hostname absent from the independently trusted site.
  const adapter = createExtensionAdapter({
    registry: f.registry, entry: f.registry.get(FIXTURE_EXTENSION.id), manager: f.lifecycle.manager,
    readSite: () => f.site, consentFor: ({ manifest }) => f.consentFor(manifest),
    manifestFor: () => makeManifest('analytics', { resources: { analytics_site: { hostname: foreignHostname } } }),
    now: f.lifecycle.now
  });
  await refusesAsync(adapter.begin(input), 'site_target_mismatch');
  await refusesAsync(adapter.begin({ ...input,
    site: makeSite({ hostnames: [...f.site.hostnames, foreignHostname] })
  }), 'site_evidence_changed');
  assert.equal(f.lifecycle.store.readJob(input.jobId), null);
  assert.equal(providerWrites(f.lifecycle).length, 0);
});

for (const deleteData of [false, true]) {
  test(`a destructive forms uninstall uses the explicit ${deleteData ? 'acknowledgement' : 'reviewed export'} path`, async () => {
    const exports = [];
    const lifecycle = createLifecycleHarness({ exportData(input) {
      exports.push(input);
      return defaultExportData(input);
    } });
    const f = fixtureHarness({ harness: lifecycle });
    const manager = lifecycle.manager;
    const baseManifest = makeManifest('forms');
    const snapshot = makeSnapshot();
    const provisionJob = 'ws10-export-base';
    const began = await manager.beginActivation({
      jobId: provisionJob, manifest: baseManifest, snapshot, clickKey: 'ws10-export-base-click'
    });
    const baseConsent = lifecycle.consentFor(baseManifest, formsConsentInputs());
    const original = await manager.reviewJob({
      jobId: provisionJob, manifest: baseManifest, preflight: began.report,
      consent: baseConsent, approvalId: APPROVAL_IDS.forms
    });
    const baseApproval = original.result.approvalRequest;
    const authorized = await manager.authorizeJob({
      jobId: provisionJob, manifest: baseManifest, preflight: began.report, consent: baseConsent,
      approval: baseApproval, expected: f.expected()
    });
    const baseInput = { jobId: provisionJob, manifest: baseManifest, preflight: began.report, approval: baseApproval,
      execution: authorized.result.execution, expected: f.expected() };
    await manager.runJob(baseInput);
    assert.equal((await manager.verifyJob(baseInput)).result.verified, true);

    const extension = defineExtension({
      kind: 'launch-and-own-service-extension', id: 'test.forms-uninstall', service: 'forms',
      resourceKeys: baseManifest.resources.map(item => item.key), label: 'Forms uninstall test',
      summary: 'Exercise the catalog uninstall path with a data-holding resource.',
      availability: 'planned', notes: [], ownerActions: []
    });
    const registry = createServiceRegistry({ extensions: [extension] });
    const adapter = createExtensionAdapter({
      registry, entry: registry.get(extension.id), manager,
      manifestFor: () => baseManifest, readSite: () => f.site,
      authenticateOwner: f.authenticateOwner, now: lifecycle.now,
      consentFor: ({ manifest }) => lifecycle.consentFor(manifest, formsConsentInputs()),
      uninstallManifestFor: ({ base, baseApproval, dispositions }) => makeUninstallManifest(base, {
        dispositions, facts: { deleteData }, approvalDigest: baseApproval.approvalDigest
      })
    });
    const jobId = 'ws10-export-uninstall';
    const uninstalled = await adapter.beginUninstall({
      jobId, site: f.site, snapshot, clickKey: 'ws10-export-uninstall-click', baseManifest, baseApproval,
      dispositions: { turnstile_widget: 'delete', database: 'delete', schema: 'cascade',
        worker: 'delete', site_connection: 'retain' }
    });
    const { manifest, report: preflight } = uninstalled;
    const common = { jobId, manifest, preflight, baseManifest, baseApproval };
    const reviewed = await adapter.review({ ...common, approvalId: APPROVAL_IDS.uninstall });
    assert.deepEqual(reviewed.exportObligation.resourceKeys, ['database']);
    const decision = await adapter.recordOwnerDecision({
      jobId, manifest, reviewDigest: reviewed.reviewDigest, authContext: f.ownerSession, decision: 'approved'
    });
    const input = { ...common, approval: reviewed.approvalRequest, decisionId: decision.decisionId,
      authContext: f.ownerSession, expected: f.expected() };

    const mismatched = makeManifest('forms', { fence: {
      ...baseManifest.fence, account: { ...baseManifest.fence.account, accountId: 'f'.repeat(32) }
    } });
    await refusesAsync(adapter.exportUninstallData({ ...input, baseManifest: mismatched }),
      'uninstall_base_mismatch');
    await refusesAsync(adapter.exportUninstallData({ ...input, authContext: {} }),
      'owner_authentication_required');
    await refusesAsync(adapter.exportUninstallData({ ...input, preflight: { ...preflight, digest: 'f'.repeat(64) } }),
      'capability_changed');
    assert.equal(exports.length, 0);

    if (!deleteData) {
      await refusesAsync(adapter.authorize(input), 'export_or_acknowledgement_required');
      assert.equal(exports.length, 0, 'authorization never invokes export');
      const { record } = await adapter.exportUninstallData(input);
      assert.deepEqual(record.resourceKeys, ['database']);
      assert.equal(exports.length, 1);
    }
    const result = await adapter.authorize(input);
    assert.equal(result.checkpoint.phase, 'uninstalling');
    assert.equal(exports.length, deleteData ? 0 : 1);
    const completed = await adapter.apply({ ...input, execution: result.execution });
    assert.equal(completed.checkpoint.phase, 'uninstalled');
  });
}
