import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertCompatible,
  assessCompatibility,
  compatibleServices,
  createFixtureRegistry,
  detectSiteProfile,
  sitesForService
} from '../../onboarding/ws10-catalog/index.mjs';
import {
  GRANTS,
  MANAGED_SITE_ROW,
  checksFor,
  makeSite,
  makeSnapshot
} from './support.mjs';

const registry = createFixtureRegistry();

function assess(serviceId, options = {}) {
  return assessCompatibility({
    registry,
    serviceId,
    site: options.site ?? makeSite(),
    ...checksFor(options)
  });
}

test('the fixture is compatible only through its explicit fixture state', () => {
  const result = assess('fixture.visitor-insights');
  assert.equal(result.state, 'fixture_only');
  assert.equal(result.canAttempt, true);
  assert.equal(result.fixtureOnly, true);
  assert.equal(result.availability, 'fixture_only');
  assert.deepEqual(result.reasons, []);
  assert.equal(result.boundService, 'analytics');
  assert.equal(result.siteDigest, makeSite().digest);
  assert.equal(assertCompatible(result), result);
});

test('a site with no verified launch is needs_launch, not compatible', () => {
  const site = makeSite({
    siteId: 'site_draft',
    jobId: undefined,
    status: 'draft',
    repositoryId: undefined,
    repositoryName: undefined,
    pagesProjectId: undefined,
    pagesProjectName: undefined,
    files: []
  });
  const result = assess('fixture.visitor-insights', { site });
  assert.equal(result.state, 'needs_launch');
  assert.equal(result.canAttempt, false);
  assert.ok(result.reasons.some(item => item.code === 'needs_pages_project'));
  assert.throws(() => assertCompatible(result), error => error.code === 'site_not_compatible');
});

test('a launched site with no verified commit is needs_verification', () => {
  const site = makeSite({ expectedCommitSha: undefined });
  const result = assess('domain', { site });
  assert.equal(result.state, 'needs_verification');
  assert.ok(result.reasons.some(item => item.code === 'needs_verified_commit'));
});

test('an unknown required fact is needs_site_detail', () => {
  const site = makeSite({ files: undefined });
  const result = assess('forms', { site });
  assert.equal(result.state, 'needs_site_detail');
  assert.ok(result.reasons.some(item => item.code === 'public_index_unknown'));
});

test('an unknown source kind is never treated as compatible evidence', () => {
  // Every other fact is verified; only the onboarding flow that produced the
  // site is unproven. The source-kind rule must stay unevaluated, not pass.
  const site = detectSiteProfile({
    siteId: 'site_unknown_source',
    githubUserId: 4242,
    githubLogin: 'willow-owner',
    cloudflareAccountId: 'a'.repeat(32),
    repositoryId: 101,
    repositoryName: 'esp-willow-studio',
    pagesProjectId: 'pages-project-101',
    pagesProjectName: 'esp-willow-site',
    productionBranch: 'main',
    productionCommitSha: 'b'.repeat(40),
    hostnames: ['willow.example'],
    files: ['public/index.html']
  });
  assert.equal(site.sourceKind, 'unknown');
  const result = assess('fixture.visitor-insights', { site });
  assert.equal(result.state, 'needs_site_detail');
  assert.equal(result.canAttempt, false);
  assert.deepEqual(result.checks.site.unknownFacts, ['sourceKind']);
  assert.ok(result.reasons.some(item => item.code === 'source_kind_unknown'));
  assert.throws(() => assertCompatible(result), error => error.code === 'site_not_compatible');
});

test('an unverified or mismatched commit needs verification instead of passing', () => {
  const managed = detectSiteProfile(MANAGED_SITE_ROW);
  const unverified = assess('analytics', { site: managed });
  assert.equal(unverified.state, 'needs_verification');
  assert.ok(unverified.reasons.some(item => item.code === 'commit_unverified'));

  const moved = makeSite({ productionCommitSha: 'd'.repeat(40) });
  const mismatched = assess('analytics', { site: moved });
  assert.equal(mismatched.state, 'needs_verification');
  assert.ok(mismatched.reasons.some(item => item.code === 'commit_unverified'));
});

test('detected dynamic handlers are incompatible with a static-only service', () => {
  const dynamic = makeSite({ files: ['public/index.html', 'functions/api.js'] });
  const result = assess('forms', { site: dynamic });
  assert.equal(result.state, 'incompatible');
  assert.ok(result.reasons.some(item => item.code === 'dynamic_site'));
});

test('a forbidden existing file needs a listing that proves it is absent', () => {
  const noListing = assess('redirects', { site: makeSite({ files: undefined }) });
  assert.equal(noListing.state, 'needs_site_detail');
  assert.ok(noListing.reasons.some(item => item.code === 'file_listing_unknown'));
});

test('a dynamic or unsupported site is incompatible and never dispatched', () => {
  const dynamic = makeSite({
    sourceKind: 'imported',
    facts: { staticHosting: false, publicIndexHtml: true }
  });
  const result = assess('forms', { site: dynamic });
  assert.equal(result.state, 'incompatible');
  assert.ok(result.reasons.some(item => item.code === 'static_hosting_required'));

  const redirects = assess('redirects');
  assert.equal(redirects.state, 'compatible');
  const existing = makeSite({ files: ['public/index.html', 'public/_redirects'] });
  const blocked = assess('redirects', { site: existing });
  assert.equal(blocked.state, 'incompatible');
  assert.ok(blocked.reasons.some(item =>
    item.code === 'existing_file_present:public/_redirects'));
});

test('a missing service dependency is named from the WS2 graph', () => {
  const result = assess('email_routing', { readyServices: ['zip_launch'], site: makeSite() });
  assert.equal(result.state, 'needs_dependency');
  assert.deepEqual(result.missing.dependencies, ['domain']);
  assert.ok(result.reasons.some(item => item.code === 'needs_dependency'));
});

test('permissions reuse the WS3 grant catalogue per provider', () => {
  const noD1 = assess('forms', {
    grants: {
      github: { scopes: ['contents:write', 'repository_creation:write'] },
      cloudflare: { scopes: ['account-settings.write', 'page.read', 'page.write'] }
    }
  });
  assert.equal(noD1.state, 'needs_permission');
  assert.deepEqual([...noD1.missing.scopes].sort(), ['d1.write', 'workers-scripts.admin']);

  const unchecked = assessCompatibility({
    registry,
    serviceId: 'forms',
    site: makeSite(),
    readyServices: ['zip_launch'],
    acknowledgedManualSteps: ['forms-cost-privacy-acknowledgement'],
    costReviewed: true
  });
  assert.equal(unchecked.checks.permissions.checked, false);
  assert.equal(unchecked.checks.snapshot, null);
  assert.deepEqual(unchecked.missing.scopes, []);
});

test('a missing provider feature is needs_plan from the capability snapshot', () => {
  const snapshot = makeSnapshot({ providers: { cloudflare: { features: { web_analytics: false } } } });
  const result = assess('fixture.visitor-insights', {
    site: makeSite(),
    snapshot
  });
  assert.equal(result.state, 'needs_plan');
  assert.deepEqual(result.missing.features, ['cloudflare:web_analytics']);
});

test('a stale capability snapshot is needs_recheck', () => {
  const snapshot = makeSnapshot({ observedAt: 1_700_000_000, expiresAt: 1_700_000_600 });
  const result = assess('fixture.visitor-insights', { site: makeSite(), snapshot });
  assert.equal(result.state, 'needs_recheck');
  assert.equal(result.checks.snapshot.stale, true);
});

test('cost review and manual steps are surfaced, not assumed', () => {
  const noCost = assess('forms', {
    site: makeSite(),
    grants: {
      github: { scopes: ['contents:write', 'repository_creation:write'] },
      cloudflare: {
        scopes: ['account-settings.write', 'page.read', 'page.write', 'd1.write', 'workers-scripts.admin']
      }
    },
    acknowledged: ['forms-cost-privacy-acknowledgement'],
    costReviewed: false
  });
  assert.equal(noCost.state, 'needs_cost_review');

  const noStep = assess('fixture.visitor-insights', { site: makeSite(), acknowledged: [] });
  assert.equal(noStep.state, 'needs_manual_step');
  assert.deepEqual(noStep.missing.manualSteps, ['analytics-privacy-acknowledgement']);
});

test('external surfaces point at the existing flow instead of a second Add', () => {
  const result = assess('assistant');
  assert.equal(result.state, 'external_setup');
  assert.equal(result.canAttempt, false);
});

test('an already-present service is reported instead of provisioned twice', () => {
  const result = assess('analytics', { readyServices: ['zip_launch', 'analytics'] });
  assert.equal(result.state, 'already_present');
  assert.equal(result.canAttempt, false);
});

test('the board sorts actionable first and the inverse detection partitions sites', () => {
  const board = compatibleServices({ registry, site: makeSite(), ...checksFor() });
  assert.equal(board.length, registry.entries.length);
  const states = board.map(item => item.state);
  assert.ok(states.indexOf('incompatible') === -1 || states.indexOf('incompatible') <
    states.indexOf('fixture_only'));
  const compatibleIndex = states.indexOf('fixture_only');
  assert.ok(compatibleIndex >= 0);
  assert.ok(states.lastIndexOf('compatible') >= compatibleIndex);

  const sites = sitesForService({
    registry,
    serviceId: 'fixture.visitor-insights',
    sites: [makeSite(), makeSite({ pagesProjectId: undefined, pagesProjectName: undefined })],
    ...checksFor()
  });
  assert.equal(sites.compatible.length, 1);
  assert.equal(sites.blocked.length, 1);
  assert.equal(sites.blocked[0].assessment.state, 'needs_launch');
});
