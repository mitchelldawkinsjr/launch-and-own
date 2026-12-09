// WS10 catalogue and extension SDK — runnable end-to-end demonstration.
//
// Run: node tests/ws10-catalog/demo-run.mjs
//
// Shows, against the WS5 lifecycle harness (in-memory store, truthful mock
// providers, no network, no credential): the versioned registry and its
// contract pin; refusals for uploaded/executable descriptors and tampered site
// profiles; compatible-site detection from three discovery shapes; the
// dependency/permission/cost card; and a fixture adapter that runs the exact
// shared begin → review → authorize → apply → verify lifecycle, is idempotent
// on a repeated Add, refuses a second Add after live, and uninstalls through
// the same path. Every check exits non-zero on the first dishonest outcome.

import {
  FIXTURE_EXTENSION,
  createFixtureRegistry,
  createServiceRegistry,
  defineExtension,
  detectSiteFiles,
  detectSiteProfile,
  formatServiceCard,
  describeService,
  compatibleServices,
  assessCompatibility,
  refuseUploadedManifest
} from '../../onboarding/ws10-catalog/index.mjs';
import {
  APPROVAL_IDS,
  LIVE_SITE_ROW,
  MANAGED_SITE_ROW,
  checksFor,
  fixtureHarness,
  makeSite,
  providerWrites
} from './support.mjs';

const record = { passed: 0, failed: 0 };
const phase = label => console.log('\n== ' + label);

function check(label, condition, detail = '') {
  if (condition) {
    record.passed += 1;
    console.log('  PASS  ' + label + (detail ? '  [' + detail + ']' : ''));
    return true;
  }
  record.failed += 1;
  console.log('  FAIL  ' + label + (detail ? '  [' + detail + ']' : ''));
  throw new Error('demonstration check failed: ' + label);
}

function refuse(fn, code, label) {
  try {
    fn();
    check(label, false, 'expected refusal ' + code);
  } catch (error) {
    check(label, error.code === code, 'refused with ' + error.code);
  }
}

async function refuseAsync(promise, code, label) {
  try {
    await promise;
    check(label, false, 'expected refusal ' + code);
  } catch (error) {
    check(label, error.code === code, 'refused with ' + error.code);
  }
}

// --------------------------------------------------------------- registry
phase('the registry is versioned, digest-pinned and aligned with the WS2 catalogue');
const registry = createFixtureRegistry();
{
  console.log('        pin ' + JSON.stringify(registry.pin));
  console.log('        digest ' + registry.digest);
  check('every WS2 service plus the one fixture is registered',
    registry.list({ kind: 'platform' }).length === 8 &&
    registry.list({ kind: 'extension' }).length === 1,
    registry.entries.length + ' entries');
  const aligned = registry.assertAligned();
  check('the entries still match the live WS2 catalogue and site rules',
    aligned.ok === true && aligned.digest === registry.digest);
  check('the fixture is fixture-only and touches exactly one analytics resource',
    registry.get('fixture.visitor-insights').availability === 'fixture_only' &&
    registry.get('fixture.visitor-insights').resourceKeys.join(',') === 'analytics_site');
}

// ------------------------------------------------------- no uploaded code
phase('services are registered in code; uploaded or executable manifests are refused');
{
  refuse(() => refuseUploadedManifest(), 'uploaded_service_manifest_forbidden',
    'an uploaded service manifest has no registration path');
  refuse(() => createServiceRegistry({ extensions: [JSON.parse(JSON.stringify(FIXTURE_EXTENSION))] }),
    'untrusted_extension_descriptor', 'a JSON clone of a reviewed descriptor is not trusted');
  refuse(() => createServiceRegistry({ extensions: [{ ...FIXTURE_EXTENSION }] }),
    'untrusted_extension_descriptor', 'spreading a descriptor loses its reviewed brand');
  refuse(() => defineExtension({
    kind: 'launch-and-own-service-extension', id: 'fixture.unsafe', service: 'analytics',
    resourceKeys: ['analytics_site'], label: 'Unsafe', summary: 'Unsafe.',
    availability: 'planned', notes: [], ownerActions: [], code: 'fetch("https://x")'
  }), 'extension_executable_forbidden', 'a descriptor cannot carry executable code');
  refuse(() => defineExtension({
    kind: 'launch-and-own-service-extension', id: 'fixture.shadow', service: 'analytics',
    resourceKeys: ['analytics_site'], label: 'Shadow', summary: 'Shadow.',
    availability: 'planned', notes: [], ownerActions: [], resourceKeys2: []
  }).resourceKeys, 'extension_descriptor_invalid', 'unknown fields are not silently ignored');
}

// ------------------------------------------------------------ site detect
phase('discovered sites are normalised, and only provable facts are kept');
const site = makeSite();
{
  console.log('        live row      → ' + site.sourceKind + ' / static ' +
    site.facts.staticHosting + ' / index ' + site.facts.publicIndexHtml +
    ' / commit verified ' + site.facts.commitVerified);
  const managed = detectSiteProfile(MANAGED_SITE_ROW);
  console.log('        managed row   → ' + managed.sourceKind + ' / ' + managed.siteId +
    ' / commit verified ' + managed.facts.commitVerified);
  const files = detectSiteFiles(['public/index.html', 'public/_redirects']);
  console.log('        file listing  → index ' + files.publicIndexHtml +
    ' / redirects ' + files.hasRedirectsFile + ' / staticOnly ' + files.staticOnly);
  check('a verified launch row yields one digest-pinned profile',
    site.siteId === LIVE_SITE_ROW.siteId && site.digest.length === 64 &&
    site.facts.commitVerified === true);
  check('a managed inventory record keeps its own source kind and unverified publication state',
    managed.sourceKind === 'managed-existing' && managed.facts.publicIndexHtml === true &&
    managed.facts.commitVerified === false);
  check('the file listing detects the entry page and an existing redirects file',
    files.publicIndexHtml === true && files.hasRedirectsFile === true);

  const tampered = { ...site, facts: { ...site.facts, staticHosting: false } };
  refuse(() => assessCompatibility({
    registry, serviceId: 'fixture.visitor-insights', site: tampered, ...checksFor()
  }), 'site_profile_tampered', 'a tampered profile cannot reach a compatibility decision');
}

// ---------------------------------------------------------- compatibility
phase('compatible-site detection names the reason a service cannot be added');
{
  const board = compatibleServices({ registry, site, ...checksFor() });
  for (const item of board) {
    console.log('        ' + item.serviceId.padEnd(32) + ' ' + item.state +
      (item.reasons.length ? ' — ' + item.reasons[0].message : ''));
  }
  const byId = id => board.find(item => item.serviceId === id);
  check('the fixture passes every check for this site',
    byId('fixture.visitor-insights').state === 'fixture_only' &&
    byId('fixture.visitor-insights').canAttempt === true);
  check('the foundation points at the existing launch flow',
    byId('zip_launch').state === 'already_present');
  check('email forwarding waits for the domain dependency',
    byId('email_routing').state === 'needs_dependency' &&
    byId('email_routing').missing.dependencies.join(',') === 'domain');
  check('contact forms wait for the D1 and Worker scopes',
    byId('forms').state === 'needs_permission' &&
    byId('forms').missing.scopes.includes('d1.write'));
  check('the owner-created assistant is external setup, not an Add',
    byId('assistant').state === 'external_setup');

  const noPages = assessCompatibility({
    registry, serviceId: 'fixture.visitor-insights',
    site: makeSite({ pagesProjectId: undefined, pagesProjectName: undefined }), ...checksFor()
  });
  check('a site check runs before any provider permission check',
    noPages.state === 'needs_launch' && noPages.canAttempt === false);
}

// ---------------------------------------------------------------- display
phase('the owner card shows dependencies, permissions and cost without inventing a price');
{
  const fixtureCard = formatServiceCard(describeService({
    registry, serviceId: 'fixture.visitor-insights', site, ...checksFor()
  }));
  console.log(fixtureCard.split('\n').map(line => '        ' + line).join('\n'));
  check('the fixture card names its dependency, scopes, cost and honest availability',
    fixtureCard.includes('Depends on: zip_launch') &&
    fixtureCard.includes('Permissions:') && fixtureCard.includes('— covered') &&
    fixtureCard.includes('Cost: not_required') &&
    fixtureCard.includes('Availability: not_available'));

  const formsCard = describeService({
    registry,
    serviceId: 'forms',
    site,
    ...checksFor(),
    grants: {
      github: { scopes: ['contents:write', 'repository_creation:write'] },
      cloudflare: {
        scopes: ['account-settings.write', 'page.read', 'page.write', 'd1.write', 'workers-scripts.admin']
      }
    },
    costReviewed: false
  });
  check('a reviewed-cost service is shown as an outstanding owner acknowledgement',
    formsCard.cost.review === 'reviewed' &&
    formsCard.cost.acknowledgementRequired === true &&
    formsCard.compatibility.state === 'needs_cost_review');
  check('the display model never renders markup or a dollar estimate',
    !/<[a-z][^>]*>/i.test(fixtureCard) && !/\$\d/.test(fixtureCard));
}

// ------------------------------------------------------- fixture lifecycle
phase('a new adapter reuses the shared begin → review → decide → authorize → apply → verify path');
const f = fixtureHarness();
const started = await f.adapter.begin({
  jobId: 'ws10-demo-live',
  clickKey: 'ws10-demo-click-0001',
  site: f.site,
  snapshot: f.snapshot,
  checks: f.checks
});
{
  console.log('        assessment  ' + started.assessment.state);
  console.log('        manifest    ' + started.manifest.service + ' / ' +
    started.manifest.resources.map(entry => entry.key).join(','));
  console.log('        preflight   ' + started.report.status);
  check('the Add starts at preflight with no provider write yet',
    started.status === 'created' && started.checkpoint.phase === 'preflight_ready' &&
    providerWrites(f.lifecycle).length === 0);

  const replay = await f.adapter.begin({
    jobId: 'ws10-demo-live-other',
    clickKey: 'ws10-demo-click-0001',
    site: f.site,
    snapshot: f.snapshot,
    checks: f.checks
  });
  check('a repeated click returns the same job without a second dispatch',
    replay.status === 'existing' && replay.checkpoint.jobId === 'ws10-demo-live' &&
    providerWrites(f.lifecycle).length === 0);

  const consent = f.consentFor(started.manifest);
  const reviewed = await f.adapter.review({
    jobId: 'ws10-demo-live', manifest: started.manifest, preflight: started.report,
    approvalId: APPROVAL_IDS.zip, consent
  });
  check('the review binds the exact approval the owner decides on and stops there',
    reviewed.approvalRequest.approvalId === APPROVAL_IDS.zip &&
    reviewed.approvalRequest.approvalDigest.length === 64 &&
    reviewed.checkpoint.phase === 'awaiting_approval' &&
    providerWrites(f.lifecycle).length === 0,
    'phase ' + reviewed.checkpoint.phase + ', review ' + reviewed.reviewDigest.slice(0, 12));

  const decision = await f.adapter.recordOwnerDecision({
    jobId: 'ws10-demo-live', manifest: started.manifest, reviewDigest: reviewed.reviewDigest,
    decision: 'approved', authContext: f.ownerSession
  });
  console.log('        decision    ' + decision.decision + ' by ' + decision.decidedBy +
    ' over review ' + decision.reviewDigest.slice(0, 12));
  const approved = await f.adapter.authorize({
    jobId: 'ws10-demo-live', manifest: started.manifest, preflight: started.report,
    approval: reviewed.approvalRequest, decisionId: decision.decisionId, authContext: f.ownerSession,
    consent, expected: f.expected()
  });
  const ran = await f.adapter.apply({
    jobId: 'ws10-demo-live', manifest: started.manifest, preflight: started.report,
    approval: reviewed.approvalRequest, execution: approved.execution, expected: f.expected()
  });
  const verified = await f.adapter.verify({
    jobId: 'ws10-demo-live', manifest: started.manifest, preflight: started.report,
    approval: reviewed.approvalRequest, execution: approved.execution, expected: f.expected()
  });
  console.log('        dispatched  ' + ran.dispatched.join(','));
  console.log('        verified    ' + verified.verified + ' / phase ' + verified.checkpoint.phase);
  check('the adapter dispatches exactly one provider write',
    ran.dispatched.join(',') === 'analytics_site' &&
    providerWrites(f.lifecycle).length === 1 &&
    providerWrites(f.lifecycle)[0].operationId === 'cloudflare.analytics.site.register');
  check('the shared engine re-reads the provider and records live',
    verified.verified === true && verified.checkpoint.phase === 'live' &&
    verified.observations[0].resourceKey === 'analytics_site');
  check('the result stays honest about release availability',
    verified.checkpoint.phase === 'live' &&
    f.adapter.fixtureOnly === true && f.adapter.availability === 'fixture_only');

  await refuseAsync(f.adapter.begin({
    jobId: 'ws10-demo-second',
    clickKey: 'ws10-demo-click-0002',
    site: f.site,
    snapshot: f.snapshot,
    checks: f.checks
  }), 'activation_live', 'a second Add after live points at update or uninstall');
  check('no second provider call was made', providerWrites(f.lifecycle).length === 1);

  const began = await f.adapter.beginUninstall({
    jobId: 'ws10-demo-uninstall',
    clickKey: 'ws10-demo-click-0003',
    site: f.site,
    baseManifest: started.manifest,
    baseApproval: reviewed.approvalRequest,
    snapshot: f.snapshot,
    checks: f.checks
  });
  const uninstallConsent = f.consentFor(began.manifest);
  const uninstallReview = await f.adapter.review({
    jobId: 'ws10-demo-uninstall', manifest: began.manifest, preflight: began.report,
    approvalId: APPROVAL_IDS.uninstall, consent: uninstallConsent,
    baseManifest: began.baseManifest, baseApproval: reviewed.approvalRequest,
    expected: f.expected()
  });
  check('the uninstall review also stops before any deletion',
    providerWrites(f.lifecycle).length === 1 &&
    uninstallReview.checkpoint.phase === 'live' &&
    uninstallReview.checkpoint.nextAction === 'await_approval');
  const uninstallDecision = await f.adapter.recordOwnerDecision({
    jobId: 'ws10-demo-uninstall', manifest: began.manifest, reviewDigest: uninstallReview.reviewDigest,
    decision: 'approved', authContext: f.ownerSession
  });
  const uninstallApproved = await f.adapter.authorize({
    jobId: 'ws10-demo-uninstall', manifest: began.manifest, preflight: began.report,
    approval: uninstallReview.approvalRequest, decisionId: uninstallDecision.decisionId, authContext: f.ownerSession,
    consent: uninstallConsent, baseManifest: began.baseManifest,
    baseApproval: reviewed.approvalRequest, expected: f.expected()
  });
  const removed = await f.adapter.apply({
    jobId: 'ws10-demo-uninstall', manifest: began.manifest, preflight: began.report,
    approval: uninstallReview.approvalRequest, execution: uninstallApproved.execution,
    baseManifest: began.baseManifest, baseApproval: reviewed.approvalRequest,
    expected: f.expected()
  });
  console.log('        uninstall   ' + removed.checkpoint.phase + ' / data export required ' +
    began.exportObligation.destructive);
  check('uninstall runs through the same phased lifecycle and deletes exactly the recorded resource',
    removed.checkpoint.phase === 'uninstalled' &&
    began.exportObligation.destructive === false &&
    f.lifecycle.cloudflare.calls.some(call =>
      call.method === 'remove' && call.operationId === 'cloudflare.analytics.site.delete'));
}

// ------------------------------------------------------------- scope fence
phase('the adapter cannot be pointed at a resource outside its descriptor');
{
  const formsOnly = defineExtension({
    kind: 'launch-and-own-service-extension',
    id: 'demo.forms-database-only',
    service: 'forms',
    resourceKeys: ['database'],
    label: 'Forms database only (demo)',
    summary: 'Demonstrates a descriptor limited to one resource.',
    availability: 'planned',
    notes: [],
    ownerActions: []
  });
  const scoped = createServiceRegistry({ extensions: [formsOnly] });
  console.log('        descriptor  ' + scoped.get(formsOnly.id).resourceKeys.join(','));
  check('a descriptor scoped to the forms database is registered without widening the catalogue',
    scoped.get(formsOnly.id).operations.length === 1 &&
    scoped.get(formsOnly.id).operations[0].resourceKey === 'database');
}

console.log('\n== summary');
console.log('  ' + record.passed + ' passed, ' + record.failed + ' failed');
if (record.failed > 0) process.exitCode = 1;
