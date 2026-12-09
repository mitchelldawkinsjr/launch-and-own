import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDomainAdapterReview,
  createMigrationRegistry
} from '../../onboarding/ws8-existing/index.mjs';
import {
  BASE, HOSTNAME, OWNER, PROJECT_ID, SITE
} from './support.mjs';

const now = () => Math.floor(Date.now() / 1000);

function evidence() {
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
    claims: ['hostname_active'],
    correlation: {
      hostname: HOSTNAME,
      pagesProjectId: PROJECT_ID,
      pagesDomainStatus: 'active',
      servedCommitSha: BASE,
      httpsResponded: true,
      dnsRecordsChanged: false
    }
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

test('promotion needs the service applied and owner-consented live evidence', async () => {
  const registry = createMigrationRegistry();
  const review = buildDomainAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, domainConsent: true
  });
  assert.throws(() => registry.promote({ service: 'domain', review, evidence: evidence() }),
    error => error.code === 'migration_not_applied');

  registry.begin({ service: 'domain' });
  registry.record({ service: 'domain', state: 'applied' });
  const local = registry.promote({
    service: 'domain', review,
    evidence: { ...evidence(), liveProvider: false, source: 'local-contract-proof' }
  });
  assert.equal(local.promoted, false);
  assert.equal(local.reason, 'source_not_live');
  assert.equal(registry.status('domain').state, 'applied');

  const promoted = registry.promote({ service: 'domain', review, evidence: evidence() });
  assert.equal(promoted.promoted, true);
  assert.equal(promoted.state, 'live');
  assert.deepEqual(promoted.claims, ['hostname_active']);
  assert.equal(registry.status('domain').state, 'live');
  assert.equal(registry.status('email_routing').state, 'not_started',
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

test('an already live service does not promote twice', () => {
  const registry = createMigrationRegistry({ states: { domain: 'live' } });
  const review = buildDomainAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, domainConsent: true
  });
  const again = registry.promote({ service: 'domain', review, evidence: evidence() });
  assert.equal(again.promoted, false);
  assert.equal(again.reason, 'already_live');
  assert.equal(registry.history().length, 0);
});
