import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAnalyticsAdapterReview,
  buildDomainAdapterReview,
  buildEmailAdapterReview,
  buildPreviewAdapterReview,
  buildRedirectsAdapterReview,
  buildSeoAdapterReview,
  verifyExistingLiveEvidence
} from '../../onboarding/ws8-existing/index.mjs';
import {
  ACCOUNT, ALIAS, ANALYTICS_TAG, BASE, GITHUB_USER, HOSTNAME, JOB, MAILBOX,
  OWNER, PROJECT, PROJECT_ID, RULE_ID, SITE, ZONE
} from './support.mjs';

const now = () => Math.floor(Date.now() / 1000);

function evidence(service, correlation, claims) {
  return {
    v: 1,
    service,
    jobId: JOB,
    githubUserId: GITHUB_USER,
    cloudflareAccountId: ACCOUNT,
    liveProvider: true,
    source: 'owner-live',
    consented: {
      ownerAccepted: true,
      consentId: 'consent-2026-12-09',
      consentedAt: now() - 600
    },
    observedAt: now() - 60,
    claims,
    correlation
  };
}

async function domainReview() {
  return buildDomainAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, domainConsent: true
  });
}

function domainCorrelation() {
  return {
    hostname: HOSTNAME,
    pagesProjectId: PROJECT_ID,
    pagesDomainStatus: 'active',
    servedCommitSha: BASE,
    httpsResponded: true,
    dnsRecordsChanged: false
  };
}

test('a local contract proof never promotes a service', async () => {
  const review = await domainReview();
  const local = {
    ...evidence('domain', domainCorrelation(), ['hostname_active']),
    liveProvider: false,
    source: 'local-contract-proof'
  };
  const verdict = verifyExistingLiveEvidence({ service: 'domain', review, evidence: local });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.promotion.eligible, false);
  assert.equal(verdict.problems.includes('source_not_live'), true);
  assert.equal(verdict.problems.includes('source_not_owner_live'), true);

  const missing = verifyExistingLiveEvidence({ service: 'domain', review });
  assert.equal(missing.ok, false);
  assert.deepEqual(missing.problems, ['evidence_invalid']);
});

test('domain evidence must match the tenant, project, hostname and served commit', async () => {
  const review = await domainReview();
  const good = verifyExistingLiveEvidence({
    service: 'domain', review, evidence: evidence('domain', domainCorrelation(), ['hostname_active'])
  });
  assert.equal(good.ok, true);
  assert.deepEqual(good.grantedClaims, ['hostname_active']);
  assert.equal(good.promotion.eligible, true);

  const stale = evidence('domain', {
    ...domainCorrelation(), servedCommitSha: 'b'.repeat(40), pagesDomainStatus: 'pending'
  }, ['hostname_active']);
  const verdict = verifyExistingLiveEvidence({ service: 'domain', review, evidence: stale });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.problems.includes('served_commit_mismatch'), true);
  assert.equal(verdict.problems.includes('hostname_not_active'), true);

  const wrongTenant = evidence('domain', domainCorrelation(), ['hostname_active']);
  wrongTenant.cloudflareAccountId = '0'.repeat(32);
  assert.equal(verifyExistingLiveEvidence({ service: 'domain', review, evidence: wrongTenant })
    .problems.includes('evidence_fence_mismatch'), true);

  const tooOld = evidence('domain', domainCorrelation(), ['hostname_active']);
  tooOld.observedAt = now() - 40 * 24 * 60 * 60;
  assert.equal(verifyExistingLiveEvidence({ service: 'domain', review, evidence: tooOld })
    .problems.includes('evidence_too_old'), true);
});

test('email evidence needs MX and a verified destination, and delivery needs a received message', async () => {
  const review = buildEmailAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, mailbox: MAILBOX, domainConsent: true
  });
  const correlation = {
    alias: ALIAS,
    mailbox: MAILBOX,
    ruleId: RULE_ID,
    zoneId: ZONE,
    routingEnabled: true,
    mxTargets: ['route1.mx.cloudflare.net', 'route2.mx.cloudflare.net', 'route3.mx.cloudflare.net'],
    destinationVerified: true
  };
  const recorded = verifyExistingLiveEvidence({
    service: 'email_routing', review,
    evidence: evidence('email_routing', correlation, ['rule_recorded', 'mx_ready', 'destination_verified'])
  });
  assert.equal(recorded.ok, true);
  assert.equal(recorded.delivery, null);

  const noDelivery = verifyExistingLiveEvidence({
    service: 'email_routing', review,
    evidence: evidence('email_routing', correlation, ['rule_recorded', 'message_delivery'])
  });
  assert.equal(noDelivery.ok, false);
  assert.equal(noDelivery.problems.includes('delivery_evidence_missing'), true);

  const withDelivery = evidence('email_routing', {
    ...correlation,
    deliveryEvidence: {
      messageId: 'msg-abc-123',
      receivedAt: now() - 120,
      receivedAtHost: HOSTNAME,
      headersDigest: 'f'.repeat(64),
      to: ALIAS
    }
  }, ['rule_recorded', 'message_delivery']);
  const delivered = verifyExistingLiveEvidence({
    service: 'email_routing', review, evidence: withDelivery
  });
  assert.equal(delivered.ok, true);
  assert.equal(delivered.delivery.messageId, 'msg-abc-123');
  assert.equal(delivered.grantedClaims.includes('message_delivery'), true);

  const hostingClaim = verifyExistingLiveEvidence({
    service: 'email_routing', review,
    evidence: evidence('email_routing', correlation, ['rule_recorded', 'mailbox_hosting'])
  });
  assert.equal(hostingClaim.problems.includes('mailbox_hosting_evidence_missing'), true);

  const badMx = verifyExistingLiveEvidence({
    service: 'email_routing', review,
    evidence: evidence('email_routing', { ...correlation,
      mxTargets: ['route1.mx.cloudflare.net'] }, ['rule_recorded'])
  });
  assert.equal(badMx.problems.includes('mx_not_ready'), true);
});

test('analytics cannot claim a beacon or traffic without observing them', async () => {
  const review = buildAnalyticsAdapterReview({
    owner: OWNER, site: SITE, analyticsConsent: true, privacyBeaconConsent: true
  });
  const correlation = {
    hostname: PROJECT + '.pages.dev',
    siteTag: ANALYTICS_TAG,
    servedCommitSha: BASE,
    beaconObserved: false,
    metrics: { status: 'not_queried', queriedAt: null, visitors: null, pageviews: null }
  };
  const tagOnly = verifyExistingLiveEvidence({
    service: 'analytics', review,
    evidence: evidence('analytics', correlation, ['tag_registered'])
  });
  assert.equal(tagOnly.ok, true);

  const beacon = verifyExistingLiveEvidence({
    service: 'analytics', review,
    evidence: evidence('analytics', correlation, ['tag_registered', 'beacon_observed'])
  });
  assert.equal(beacon.problems.includes('beacon_not_observed'), true);

  const metrics = verifyExistingLiveEvidence({
    service: 'analytics', review,
    evidence: evidence('analytics', correlation, ['tag_registered', 'metrics_measured'])
  });
  assert.equal(metrics.problems.includes('metrics_not_measured'), true);

  const measured = verifyExistingLiveEvidence({
    service: 'analytics', review,
    evidence: evidence('analytics', {
      ...correlation,
      beaconObserved: true,
      metrics: { status: 'queried', queriedAt: now() - 60, visitors: 3, pageviews: 9 }
    }, ['tag_registered', 'beacon_observed', 'metrics_measured'])
  });
  assert.equal(measured.ok, true);
});

test('redirects evidence needs the exact file, a 301 and the published head', async () => {
  const review = await buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME,
    paths: ['public/index.html'], pathRules: [{ from: '/old', to: '/new' }],
    wwwMode: 'none', redirectConsent: true
  });
  const files = review.publication.files.map(file => ({
    path: file.path, sha256: file.sha256
  }));
  const correlation = {
    files,
    servedCommitSha: BASE,
    publishedHeadSha: '4'.repeat(40),
    path: '/old',
    status: 301,
    location: 'https://' + HOSTNAME + '/new',
    externalTarget: false
  };
  const good = verifyExistingLiveEvidence({
    service: 'redirects', review,
    evidence: evidence('redirects', correlation,
      ['files_published', 'redirect_301', 'served_commit_match']),
    publication: { headSha: '4'.repeat(40) }
  });
  assert.equal(good.ok, true);
  assert.deepEqual(good.grantedClaims,
    ['files_published', 'redirect_301', 'served_commit_match']);

  const wrongBytes = verifyExistingLiveEvidence({
    service: 'redirects', review,
    evidence: evidence('redirects', {
      ...correlation,
      files: files.map(file => ({ path: file.path, sha256: 'a'.repeat(64) }))
    }, ['files_published']),
    publication: { headSha: '4'.repeat(40) }
  });
  assert.equal(wrongBytes.ok, false,
    'a file hash that only looks like a digest is not the reviewed file');
  assert.equal(wrongBytes.problems.includes('files_not_served'), true);

  const wrongHead = verifyExistingLiveEvidence({
    service: 'redirects', review,
    evidence: evidence('redirects', { ...correlation, publishedHeadSha: '5'.repeat(40) },
      ['files_published']),
    publication: { headSha: '4'.repeat(40) }
  });
  assert.equal(wrongHead.problems.includes('published_head_mismatch'), true);

  const external = verifyExistingLiveEvidence({
    service: 'redirects', review,
    evidence: evidence('redirects', {
      ...correlation, status: 302, location: 'https://elsewhere.example/new',
      externalTarget: true
    }, ['files_published'])
  });
  assert.equal(external.problems.includes('redirect_not_301'), true);
  assert.equal(external.problems.includes('redirect_location_mismatch'), true);
  assert.equal(external.problems.includes('external_redirect_observed'), true);
});

test('SEO evidence must serve the exact reviewed files', async () => {
  const review = await buildSeoAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME,
    paths: ['public/index.html'], origin: 'https://' + HOSTNAME, seoConsent: true
  });
  const files = review.publication.files.map(file => ({ path: file.path, sha256: file.sha256 }));
  const good = verifyExistingLiveEvidence({
    service: 'seo', review,
    evidence: evidence('seo', { files, servedCommitSha: BASE }, ['files_published'])
  });
  assert.equal(good.ok, true);
  const missing = verifyExistingLiveEvidence({
    service: 'seo', review,
    evidence: evidence('seo', { files: files.slice(0, 1), servedCommitSha: BASE },
      ['files_published'])
  });
  assert.equal(missing.problems.includes('files_not_served'), true);

  const rewritten = verifyExistingLiveEvidence({
    service: 'seo', review,
    evidence: evidence('seo', {
      files: files.map(file => ({ path: file.path, sha256: 'b'.repeat(64) })),
      servedCommitSha: BASE
    }, ['files_published'])
  });
  assert.equal(rewritten.problems.includes('files_not_served'), true,
    'SEO promotion needs the exact reviewed bytes, not just the path');
});

test('evidence that names another review digest is refused', async () => {
  const review = await domainReview();
  const other = await buildDomainAdapterReview({
    owner: OWNER, site: SITE, hostname: 'other.example', domainConsent: true
  });
  const mismatched = verifyExistingLiveEvidence({
    service: 'domain', review,
    evidence: {
      ...evidence('domain', domainCorrelation(), ['hostname_active']),
      reviewDigest: other.reviewDigest
    }
  });
  assert.equal(mismatched.problems.includes('evidence_review_changed'), true);

  const bound = verifyExistingLiveEvidence({
    service: 'domain', review,
    evidence: {
      ...evidence('domain', domainCorrelation(), ['hostname_active']),
      reviewDigest: review.reviewDigest
    }
  });
  assert.equal(bound.ok, true);
});

test('preview evidence never claims Access protection without verified Access', () => {
  const review = buildPreviewAdapterReview({
    owner: OWNER, site: SITE, previewConsent: true, acknowledgePublicPreviews: true
  });
  const unverified = verifyExistingLiveEvidence({
    service: 'previews', review,
    evidence: evidence('previews', { policyState: 'configured-unverified',
      accessProtection: 'unverified' }, ['policy_scoped', 'access_protected'])
  });
  assert.equal(unverified.ok, false);
  assert.equal(unverified.problems.includes('access_protection_unverified'), true);

  const verified = verifyExistingLiveEvidence({
    service: 'previews', review,
    evidence: evidence('previews', {
      policyState: 'configured-unverified',
      accessProtection: 'verified',
      accessVerifiedAt: now() - 600,
      accessApplication: {
        teamDomain: 'team.cloudflareaccess.com',
        aud: 'aud-value-1234567890',
        ownerSub: 'owner-subject'
      }
    }, ['policy_scoped', 'access_protected'])
  });
  assert.equal(verified.ok, true, JSON.stringify(verified.problems));

  const unsafe = verifyExistingLiveEvidence({
    service: 'previews', review,
    evidence: evidence('previews', { policyState: 'unsafe-configuration',
      accessProtection: 'unverified' }, ['policy_scoped'])
  });
  assert.equal(unsafe.problems.includes('preview_policy_unsafe'), true);
});

test('unknown claims are refused instead of being repeated as copy', async () => {
  const review = await domainReview();
  const verdict = verifyExistingLiveEvidence({
    service: 'domain', review,
    evidence: evidence('domain', domainCorrelation(), ['hostname_active', 'dns_managed_by_us'])
  });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.problems.includes('claim_not_recognized:dns_managed_by_us'), true);
});
