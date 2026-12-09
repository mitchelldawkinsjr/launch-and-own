import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertSiteProfile,
  detectSiteFiles,
  detectSiteProfile,
  sameSite
} from '../../onboarding/ws10-catalog/index.mjs';
import {
  LIVE_SITE_ROW,
  MANAGED_SITE_ROW,
  makeSite
} from './support.mjs';
import { FENCE } from '../ws5-lifecycle/scenario.mjs';

const refusal = (fn, code) => assert.throws(fn, error => {
  assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code);
  return true;
});

test('a verified launch row becomes one fenced profile with only supported facts', () => {
  const site = detectSiteProfile(LIVE_SITE_ROW);
  assert.equal(site.siteId, FENCE.site.id);
  assert.equal(site.owner.githubUserId, 4242);
  assert.equal(site.owner.githubLogin, 'willow-owner');
  assert.equal(site.owner.cloudflareAccountId, 'a'.repeat(32));
  assert.deepEqual(site.repository, { id: 101, name: 'esp-willow-studio' });
  assert.deepEqual(site.pagesProject, { id: 'pages-project-101', name: 'esp-willow-site' });
  assert.equal(site.sourceKind, 'zip');
  assert.equal(site.pins.baseCommitSha, 'b'.repeat(40));
  assert.deepEqual(site.hostnames, ['willow.example']);
  assert.equal(site.facts.staticHosting, true);
  assert.equal(site.facts.staticOnly, true);
  assert.equal(site.facts.publicIndexHtml, true);
  assert.equal(site.facts.commitVerified, true);
  assert.equal(site.digest.length, 64);
  assert.equal(assertSiteProfile(site), site);
});

test('a managed inventory record keeps its source kind and homepage evidence', () => {
  const site = detectSiteProfile(MANAGED_SITE_ROW);
  assert.equal(site.sourceKind, 'managed-existing');
  assert.equal(site.siteId, 'managed_101_pages-project-101');
  assert.equal(site.owner.githubLogin, 'willow-owner');
  assert.equal(site.facts.staticHosting, true);
  assert.equal(site.facts.publicIndexHtml, true);
  // The managed inventory says publication was not verified, so a matching
  // GitHub/production SHA here is a file revision, not a live deployment.
  assert.equal(site.facts.commitVerified, false);
});

test('a production revision that differs from the selected source never verifies the site', () => {
  const site = detectSiteProfile({
    ...LIVE_SITE_ROW,
    productionCommitSha: 'd'.repeat(40)
  });
  assert.equal(site.facts.commitVerified, false);

  const contradictory = detectSiteProfile({
    ...MANAGED_SITE_ROW,
    commitVerified: true
  });
  assert.equal(contradictory.facts.commitVerified, false,
    'publicationVerified false cannot be overridden by an explicit true');
});

test('detected dynamic handlers make the site non-static even with a Pages pin', () => {
  const site = detectSiteProfile({
    ...LIVE_SITE_ROW,
    files: ['public/index.html', 'functions/api.js'],
    facts: { staticOnly: true, staticHosting: true },
    capabilities: { static_hosting: true }
  });
  assert.equal(site.facts.staticOnly, false);
  assert.equal(site.facts.staticHosting, false);
});

test('the file listing detects the entry page, redirects file and dynamic handlers', () => {
  assert.deepEqual(detectSiteFiles(['public/index.html', 'public/styles.css']), {
    v: 1,
    kind: 'launch-and-own-site-file-detection',
    fileCount: 2,
    publicIndexHtml: true,
    hasRedirectsFile: false,
    staticOnly: true
  });
  const withRedirects = detectSiteFiles(['./public/index.html', 'public/_redirects']);
  assert.equal(withRedirects.hasRedirectsFile, true);
  assert.equal(withRedirects.publicIndexHtml, true);
  const dynamic = detectSiteFiles(['public/index.html', 'functions/api.js']);
  assert.equal(dynamic.staticOnly, false);
  const worker = detectSiteFiles(['public/index.html', 'public/_worker.js']);
  assert.equal(worker.staticOnly, false);
  assert.equal(detectSiteFiles([]).staticOnly, null);
});

test('facts the record cannot prove stay unknown instead of becoming a guess', () => {
  const bare = detectSiteProfile({
    siteId: 'site_bare',
    githubUserId: 4242,
    githubLogin: 'willow-owner',
    cloudflareAccountId: 'a'.repeat(32),
    repositoryId: 101,
    repositoryName: 'esp-willow',
    pagesProjectId: 'project-1',
    pagesProjectName: 'esp-willow-site',
    productionBranch: 'main'
  });
  assert.equal(bare.facts.staticHosting, null);
  assert.equal(bare.facts.publicIndexHtml, null);
  assert.equal(bare.facts.staticOnly, null);
  assert.equal(bare.facts.commitVerified, null);
  assert.equal(bare.sourceKind, 'unknown');
  assert.equal(bare.pins.baseCommitSha, null);
});

test('invalid or contradictory discovery records are refused', () => {
  refusal(() => detectSiteProfile({ ...LIVE_SITE_ROW, githubUserId: 0 }), 'site_owner_required');
  refusal(() => detectSiteProfile({ ...LIVE_SITE_ROW, cloudflareAccountId: 'not-an-account' }),
    'site_owner_required');
  refusal(() => detectSiteProfile({ ...LIVE_SITE_ROW, siteId: undefined, jobId: undefined }),
    'site_identity_required');
  refusal(() => detectSiteProfile({ ...LIVE_SITE_ROW, githubOwner: 'someone-else' }),
    'site_owner_mismatch');
  refusal(() => detectSiteProfile({ ...LIVE_SITE_ROW, expectedCommitSha: 'abc' }),
    'invalid_site_profile');
  refusal(() => detectSiteProfile({ ...LIVE_SITE_ROW, hostnames: ['not a host'] }),
    'invalid_site_profile');
  refusal(() => detectSiteProfile({ ...LIVE_SITE_ROW, files: ['https://example.test/index.html'] }),
    'invalid_site_profile');
  refusal(() => detectSiteProfile({ ...LIVE_SITE_ROW, sourceKind: 'shop' }),
    'invalid_site_source_kind');
  refusal(() => detectSiteProfile({ ...LIVE_SITE_ROW, repositoryName: undefined }),
    'invalid_site_profile');
});

test('a tampered profile fails its digest and cannot reach a compatibility decision', () => {
  const site = makeSite();
  const tampered = { ...site, facts: { ...site.facts, staticHosting: false } };
  refusal(() => assertSiteProfile(tampered), 'site_profile_tampered');
  const dynamic = makeSite({ files: ['public/index.html', 'functions/api.js'] });
  refusal(() => assertSiteProfile({ ...dynamic, facts: { ...dynamic.facts, staticOnly: true } }),
    'site_profile_tampered');
  refusal(() => assertSiteProfile({ ...site, hostnames: [] }), 'site_profile_tampered');
  assert.equal(sameSite(site, makeSite()), true);
  assert.equal(sameSite(site, makeSite({ hostnames: ['other.example'] })), false);
});


test('every nested trusted revision must agree with the selected source SHA', () => {
  const pin = LIVE_SITE_ROW.expectedCommitSha;
  const different = 'd'.repeat(40);
  const cases = [
    { deployment: { state: 'verified_deployment', productionCommitSha: different } },
    { deployment: { state: 'verified_deployment', productionCommitSha: pin,
      lastVerified: { commitSha: different } } },
    { publicationCheck: { state: 'verified_homepage', commitSha: different } },
    { lastCommitSha: different }
  ];
  for (const detail of cases) {
    const profile = makeSite({ productionCommitSha: pin, ...detail });
    assert.equal(profile.facts.commitVerified, false);
    assertSiteProfile(profile);
  }
  const matching = makeSite({
    status: undefined,
    sourceKind: 'zip',
    deployment: { state: 'verified_deployment', productionCommitSha: pin,
      lastVerified: { commitSha: pin } }
  });
  assert.equal(matching.facts.commitVerified, true);
  const missing = makeSite({ status: undefined, sourceKind: 'zip',
    deployment: { state: 'verified_deployment' } });
  assert.equal(missing.facts.commitVerified, false);
});
