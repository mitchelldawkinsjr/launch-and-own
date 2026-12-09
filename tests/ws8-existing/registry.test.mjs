import test from 'node:test';
import assert from 'node:assert/strict';
import { digestOf } from '../../src/ws2-provisioning/index.mjs';
import {
  buildDomainAdapterReview,
  buildRedirectsAdapterReview,
  createMigrationRegistry
} from '../../onboarding/ws8-existing/index.mjs';
import {
  BASE, HOSTNAME, OWNER, PROJECT, PROJECT_ID, SITE
} from './support.mjs';

const now = () => Math.floor(Date.now() / 1000);
const RECEIPT = Object.freeze({
  hostname: HOSTNAME, projectId: PROJECT_ID, status: 'attached_active'
});

function activationFor(review) {
  return {
    status: 'applied',
    service: review.service,
    jobId: review.site.jobId,
    reviewDigest: review.reviewDigest,
    receipt: RECEIPT
  };
}

function evidence(review, overrides = {}) {
  return {
    v: 1,
    service: 'domain',
    jobId: SITE.jobId,
    githubUserId: OWNER.githubUserId,
    cloudflareAccountId: OWNER.cloudflareAccountId,
    liveProvider: true,
    source: 'owner-live',
    consented: {
      ownerAccepted: true, consentId: 'consent-2026-12-09', consentedAt: now() - 600
    },
    observedAt: now() - 60,
    reviewDigest: review.reviewDigest,
    receiptDigest: digestOf(RECEIPT),
    claims: ['hostname_active'],
    correlation: {
      hostname: HOSTNAME,
      pagesProjectId: PROJECT_ID,
      pagesDomainStatus: 'active',
      servedCommitSha: BASE,
      httpsResponded: true,
      dnsRecordsChanged: false
    },
    ...overrides
  };
}

function domainReview() {
  return buildDomainAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, domainConsent: true
  });
}

function identity(review) {
  return {
    service: review.service, jobId: review.site.jobId, reviewDigest: review.reviewDigest,
    githubUserId: review.owner.githubUserId, cloudflareAccountId: review.owner.cloudflareAccountId
  };
}

test('the registry plans every service independently and allows one migration at a time', () => {
  const registry = createMigrationRegistry();
  const plan = registry.plan();
  assert.equal(plan.length, 6);
  assert.deepEqual(plan.map(item => item.service),
    ['domain', 'email_routing', 'analytics', 'redirects', 'seo', 'previews']);
  assert.equal(plan.every(item => item.state === 'not_started'), true);
  assert.equal(plan.every(item => item.next === 'build-review'), true);

  registry.begin({ service: 'domain' });
  assert.equal(registry.status('domain').state, 'in_progress');
  assert.throws(() => registry.begin({ service: 'analytics' }),
    error => error.code === 'another_migration_in_progress');
  assert.equal(registry.status('analytics').state, 'not_started',
    'a blocked second migration is untouched');
});

test('record cannot jump a service to live or verified', () => {
  const registry = createMigrationRegistry();
  registry.begin({ service: 'domain' });
  assert.throws(() => registry.record({ service: 'domain', state: 'live' }),
    error => error.code === 'promotion_required');
  assert.throws(() => registry.record({ service: 'domain', state: 'verified' }),
    error => error.code === 'promotion_required');
  assert.equal(registry.status('domain').state, 'in_progress');
});

/** Trusted readers over one review; each input tweaks what the stores return. */
function readers(review, { observation = {}, consent = {}, activation = activationFor(review) } = {}) {
  return {
    readActivation: async () => activation,
    readConsent: async () => ({ ...identity(review), ...evidence(review).consented, ...consent }),
    readObservation: async () => {
      const { liveProvider, observedAt, claims, correlation } = evidence(review);
      return { ...identity(review), receiptDigest: digestOf(RECEIPT),
        liveProvider, observedAt, claims, correlation, ...observation };
    }
  };
}

test('promotion needs the trusted applied activation and owner-consented live evidence', async () => {
  const registry = createMigrationRegistry();
  const review = domainReview();
  await assert.rejects(registry.promote({ service: 'domain', review, evidence: evidence(review) }),
    error => error.code === 'migration_not_applied');

  registry.begin({ service: 'domain' });
  registry.record({ service: 'domain', state: 'applied' });

  // No trusted readers: a caller-supplied object is not authority.
  await assert.rejects(registry.promote({ service: 'domain', review, evidence: evidence(review) }),
    error => error.code === 'promotion_store_required');

  const forged = createMigrationRegistry({
    states: { domain: 'applied' }, ...readers(review, { activation: null })
  });
  await assert.rejects(forged.promote({ service: 'domain', review, evidence: evidence(review) }),
    error => error.code === 'applied_activation_required');

  const local = createMigrationRegistry({
    states: { domain: 'applied' }, ...readers(review, { observation: { liveProvider: false } })
  });
  const localProof = await local.promote({ service: 'domain', review });
  assert.equal(localProof.promoted, false);
  assert.equal(localProof.reason, 'source_not_live');
  assert.equal(local.status('domain').state, 'applied');

  const unconsented = createMigrationRegistry({
    states: { domain: 'applied' }, ...readers(review, { consent: { ownerAccepted: false } })
  });
  assert.equal((await unconsented.promote({ service: 'domain', review })).promoted, false);

  const trusted = createMigrationRegistry({ states: { domain: 'applied' }, ...readers(review) });
  const promoted = await trusted.promote({
    service: 'domain', review,
    evidence: evidence(review, { receiptDigest: 'a'.repeat(64), liveProvider: false })
  });
  assert.equal(promoted.promoted, true, 'a caller-supplied envelope is ignored');
  assert.equal(promoted.state, 'live');
  assert.deepEqual(promoted.claims, ['hostname_active']);
  assert.equal(trusted.status('domain').state, 'live');
  assert.equal(trusted.status('email_routing').state, 'not_started',
    'the other services are unaffected');
  assert.equal(local.status('email_routing').state, 'not_started',
    'the other services are unaffected');
});

test('a migration can be recorded failed without blocking another service', () => {
  const registry = createMigrationRegistry();
  registry.begin({ service: 'email_routing' });
  registry.record({ service: 'email_routing', state: 'failed', detail: { code: 'mx_not_ready' } });
  assert.equal(registry.status('email_routing').next, 'reconcile-or-resume');
  registry.begin({ service: 'seo' });
  assert.equal(registry.status('seo').state, 'in_progress');
  assert.throws(() => registry.record({ service: 'seo', state: 'impossible' }),
    error => error.code === 'invalid_migration_state');
  assert.throws(() => registry.begin({ service: 'assistant' }),
    error => error.code === 'unknown_existing_service');
});

test('trusted observations and consents cannot carry a different review, receipt or tenant', async () => {
  const review = domainReview();
  for (const [override, reason] of [
    [{ consent: { githubUserId: OWNER.githubUserId + 1 } }, 'promotion_consent_mismatch'],
    [{ consent: { reviewDigest: 'f'.repeat(64) } }, 'promotion_consent_mismatch'],
    [{ observation: { cloudflareAccountId: 'f'.repeat(32) } }, 'promotion_observation_mismatch'],
    [{ observation: { reviewDigest: 'f'.repeat(64) } }, 'promotion_observation_mismatch'],
    [{ observation: { receiptDigest: 'f'.repeat(64) } }, 'promotion_observation_mismatch']
  ]) {
    const registry = createMigrationRegistry({ states: { domain: 'applied' }, ...readers(review, override) });
    const outcome = await registry.promote({ service: 'domain', review });
    assert.equal(outcome.promoted, false);
    assert.equal(outcome.reason, reason);
    assert.equal(registry.status('domain').state, 'applied');
  }
});

test('an already live service does not promote twice', async () => {
  const registry = createMigrationRegistry({
    states: { domain: 'live' }
  });
  const review = domainReview();
  const again = await registry.promote({ service: 'domain', review, evidence: evidence(review) });
  assert.equal(again.promoted, false);
  assert.equal(again.reason, 'already_live');
  assert.equal(registry.history().length, 0);
});

test('a publication promotes from the applied receipt, never a caller-supplied head', async () => {
  const HEAD = '4'.repeat(40);
  const review = await buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME,
    paths: ['public/index.html'], pathRules: [{ from: '/old', to: '/new' }],
    wwwMode: 'none', redirectConsent: true
  });
  const receipt = Object.freeze({
    number: 7, url: 'https://github.com/tester/esp-willow/pull/7', merged: false,
    files: Object.freeze(['public/_redirects']), headSha: HEAD, baseCommitSha: BASE
  });
  const activation = {
    status: 'applied', service: 'redirects', jobId: review.site.jobId,
    reviewDigest: review.reviewDigest, receipt
  };
  const live = {
    v: 1,
    service: 'redirects',
    jobId: SITE.jobId,
    githubUserId: OWNER.githubUserId,
    cloudflareAccountId: OWNER.cloudflareAccountId,
    liveProvider: true,
    source: 'owner-live',
    consented: {
      ownerAccepted: true, consentId: 'consent-2026-12-09', consentedAt: now() - 600
    },
    observedAt: now() - 60,
    reviewDigest: review.reviewDigest,
    receiptDigest: digestOf(receipt),
    claims: ['files_published', 'redirect_301', 'served_commit_match'],
    correlation: {
      files: review.publication.files.map(file => ({ path: file.path, sha256: file.sha256 })),
      publishedHeadSha: HEAD,
      deployedCommitSha: HEAD,
      pagesProjectId: PROJECT_ID,
      pagesProjectName: PROJECT,
      deploymentOrigin: 'https://' + PROJECT + '.pages.dev',
      path: '/old',
      status: 301,
      location: 'https://' + HOSTNAME + '/new',
      externalTarget: false
    }
  };

  const trusted = (observed = live) => ({
    states: { redirects: 'applied' },
    readActivation: async () => activation,
    readConsent: async () => ({ ...identity(review), ...live.consented }),
    readObservation: async () => ({
      ...identity(review), receiptDigest: observed.receiptDigest,
      liveProvider: observed.liveProvider, observedAt: observed.observedAt,
      claims: observed.claims, correlation: observed.correlation
    })
  });
  const registry = createMigrationRegistry(trusted());
  const promoted = await registry.promote({ service: 'redirects', review });
  assert.equal(promoted.promoted, true, JSON.stringify(promoted.verdict?.problems));
  assert.equal(registry.status('redirects').state, 'live');
  assert.equal(registry.status('domain').state, 'not_started',
    'the other services are unaffected');

  // An observation that names a different head than the applied receipt is refused.
  const forged = createMigrationRegistry(trusted({
    ...live, correlation: { ...live.correlation, publishedHeadSha: '6'.repeat(40) }
  }));
  const refused = await forged.promote({ service: 'redirects', review, evidence: live });
  assert.equal(refused.promoted, false);
  assert.equal(forged.status('redirects').state, 'applied');
});
