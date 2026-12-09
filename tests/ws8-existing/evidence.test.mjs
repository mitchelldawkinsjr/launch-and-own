import test from 'node:test';
import assert from 'node:assert/strict';
import { digestOf } from '../../src/ws2-provisioning/index.mjs';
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
const HEAD = '4'.repeat(40);
const PREVIEW_ORIGIN = 'https://abc123.' + PROJECT + '.pages.dev';

function activationFor(review, receipt) {
  return {
    status: 'applied',
    service: review.service,
    jobId: review.site.jobId,
    reviewDigest: review.reviewDigest,
    receipt
  };
}

function evidence(review, receipt, correlation, claims) {
  return {
    v: 1,
    service: review.service,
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
    reviewDigest: review.reviewDigest,
    receiptDigest: digestOf(receipt),
    claims,
    correlation
  };
}

async function domainReview() {
  return buildDomainAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, domainConsent: true
  });
}

const DOMAIN_RECEIPT = Object.freeze({
  hostname: HOSTNAME, projectId: PROJECT_ID, status: 'attached_active'
});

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
    ...evidence(review, DOMAIN_RECEIPT, domainCorrelation(), ['hostname_active']),
    liveProvider: false,
    source: 'local-contract-proof'
  };
  const verdict = verifyExistingLiveEvidence({
    service: 'domain', review, evidence: local, activation: activationFor(review, DOMAIN_RECEIPT)
  });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.promotion.eligible, false);
  assert.equal(verdict.problems.includes('source_not_live'), true);
  assert.equal(verdict.problems.includes('source_not_owner_live'), true);

  const missing = verifyExistingLiveEvidence({ service: 'domain', review });
  assert.equal(missing.ok, false);
  assert.deepEqual(missing.problems, ['evidence_invalid']);
});

test('promotion needs the exact applied activation receipt, not a caller-supplied claim', async () => {
  const review = await domainReview();
  const good = evidence(review, DOMAIN_RECEIPT, domainCorrelation(), ['hostname_active']);
  const noActivation = verifyExistingLiveEvidence({ service: 'domain', review, evidence: good });
  assert.equal(noActivation.ok, false);
  assert.equal(noActivation.problems.includes('applied_activation_required'), true);

  const wrongReceipt = verifyExistingLiveEvidence({
    service: 'domain', review, evidence: good,
    activation: activationFor(review, { ...DOMAIN_RECEIPT, projectId: 'other-project' })
  });
  assert.equal(wrongReceipt.ok, false);
  assert.equal(wrongReceipt.problems.includes('evidence_receipt_mismatch'), true);
});

test('domain evidence must match the tenant, project, hostname and served commit', async () => {
  const review = await domainReview();
  const activation = activationFor(review, DOMAIN_RECEIPT);
  const good = verifyExistingLiveEvidence({
    service: 'domain', review, activation,
    evidence: evidence(review, DOMAIN_RECEIPT, domainCorrelation(), ['hostname_active'])
  });
  assert.equal(good.ok, true);
  assert.deepEqual(good.grantedClaims, ['hostname_active']);
  assert.equal(good.promotion.eligible, true);
  assert.equal(good.receiptDigest, digestOf(DOMAIN_RECEIPT));

  const stale = evidence(review, DOMAIN_RECEIPT, {
    ...domainCorrelation(), servedCommitSha: 'b'.repeat(40), pagesDomainStatus: 'pending'
  }, ['hostname_active']);
  const verdict = verifyExistingLiveEvidence({ service: 'domain', review, evidence: stale, activation });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.problems.includes('served_commit_mismatch'), true);
  assert.equal(verdict.problems.includes('hostname_not_active'), true);

  const wrongTenant = evidence(review, DOMAIN_RECEIPT, domainCorrelation(), ['hostname_active']);
  wrongTenant.cloudflareAccountId = '0'.repeat(32);
  assert.equal(verifyExistingLiveEvidence({ service: 'domain', review, evidence: wrongTenant, activation })
    .problems.includes('evidence_fence_mismatch'), true);

  const tooOld = evidence(review, DOMAIN_RECEIPT, domainCorrelation(), ['hostname_active']);
  tooOld.observedAt = now() - 40 * 24 * 60 * 60;
  assert.equal(verifyExistingLiveEvidence({ service: 'domain', review, evidence: tooOld, activation })
    .problems.includes('evidence_too_old'), true);
});

test('email evidence needs MX and a verified destination, and delivery needs a received message', async () => {
  const review = buildEmailAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, mailbox: MAILBOX,
    zone: { id: ZONE, name: HOSTNAME }, domainConsent: true
  });
  const receipt = Object.freeze({
    hostname: HOSTNAME, alias: ALIAS, mailbox: MAILBOX, zoneId: ZONE, ruleId: RULE_ID
  });
  const activation = activationFor(review, receipt);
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
    service: 'email_routing', review, activation,
    evidence: evidence(review, receipt, correlation,
      ['rule_recorded', 'mx_ready', 'destination_verified'])
  });
  assert.equal(recorded.ok, true);
  assert.equal(recorded.delivery, null);

  const noDelivery = verifyExistingLiveEvidence({
    service: 'email_routing', review, activation,
    evidence: evidence(review, receipt, correlation, ['rule_recorded', 'message_delivery'])
  });
  assert.equal(noDelivery.ok, false);
  assert.equal(noDelivery.problems.includes('delivery_evidence_missing'), true);

  const withDelivery = evidence(review, receipt, {
    ...correlation,
    deliveryEvidence: {
      messageId: 'msg-abc-123',
      receivedAt: now() - 120,
      receivedAtHost: HOSTNAME,
      headersDigest: 'f'.repeat(64),
      to: ALIAS,
      deliveredTo: MAILBOX
    }
  }, ['rule_recorded', 'message_delivery']);
  const delivered = verifyExistingLiveEvidence({
    service: 'email_routing', review, evidence: withDelivery, activation
  });
  assert.equal(delivered.ok, true);
  assert.equal(delivered.delivery.messageId, 'msg-abc-123');
  assert.equal(delivered.delivery.deliveredTo, MAILBOX);
  assert.equal(delivered.grantedClaims.includes('message_delivery'), true);

  // A message delivered to some other mailbox does not prove this destination.
  const wrongDestination = evidence(review, receipt, {
    ...correlation,
    deliveryEvidence: {
      messageId: 'msg-abc-124',
      receivedAt: now() - 120,
      receivedAtHost: HOSTNAME,
      headersDigest: 'f'.repeat(64),
      to: ALIAS,
      deliveredTo: 'someone@example.org'
    }
  }, ['rule_recorded', 'message_delivery']);
  assert.equal(verifyExistingLiveEvidence({
    service: 'email_routing', review, evidence: wrongDestination, activation
  }).problems.includes('delivery_evidence_missing'), true);

  const hostingClaim = verifyExistingLiveEvidence({
    service: 'email_routing', review, activation,
    evidence: evidence(review, receipt, correlation, ['rule_recorded', 'mailbox_hosting'])
  });
  assert.equal(hostingClaim.problems.includes('mailbox_hosting_evidence_missing'), true);

  const badMx = verifyExistingLiveEvidence({
    service: 'email_routing', review, activation,
    evidence: evidence(review, receipt, { ...correlation,
      mxTargets: ['route1.mx.cloudflare.net'] }, ['rule_recorded'])
  });
  assert.equal(badMx.problems.includes('mx_not_ready'), true);
});

test('analytics cannot claim a beacon or traffic without observing them', async () => {
  const review = buildAnalyticsAdapterReview({
    owner: OWNER, site: SITE, analyticsConsent: true, privacyBeaconConsent: true
  });
  const receipt = Object.freeze({
    hostname: PROJECT + '.pages.dev', siteTag: ANALYTICS_TAG, status: 'analytics_enabled'
  });
  const activation = activationFor(review, receipt);
  const correlation = {
    hostname: PROJECT + '.pages.dev',
    siteTag: ANALYTICS_TAG,
    servedCommitSha: BASE,
    beaconObserved: false,
    metrics: { status: 'not_queried', queriedAt: null, visitors: null, pageviews: null }
  };
  const tagOnly = verifyExistingLiveEvidence({
    service: 'analytics', review, activation,
    evidence: evidence(review, receipt, correlation, ['tag_registered'])
  });
  assert.equal(tagOnly.ok, true);

  const beacon = verifyExistingLiveEvidence({
    service: 'analytics', review, activation,
    evidence: evidence(review, receipt, correlation, ['tag_registered', 'beacon_observed'])
  });
  assert.equal(beacon.problems.includes('beacon_not_observed'), true);

  const metrics = verifyExistingLiveEvidence({
    service: 'analytics', review, activation,
    evidence: evidence(review, receipt, correlation, ['tag_registered', 'metrics_measured'])
  });
  assert.equal(metrics.problems.includes('metrics_not_measured'), true);

  const measured = verifyExistingLiveEvidence({
    service: 'analytics', review, activation,
    evidence: evidence(review, receipt, {
      ...correlation,
      beaconObserved: true,
      metrics: { status: 'queried', queriedAt: now() - 60, visitors: 3, pageviews: 9 }
    }, ['tag_registered', 'beacon_observed', 'metrics_measured'])
  });
  assert.equal(measured.ok, true);
});

function redirectsCorrelation(review, head = HEAD) {
  return {
    files: review.publication.files.map(file => ({ path: file.path, sha256: file.sha256 })),
    publishedHeadSha: head,
    deployedCommitSha: head,
    pagesProjectId: PROJECT_ID,
    pagesProjectName: PROJECT,
    deploymentOrigin: 'https://' + PROJECT + '.pages.dev',
    path: '/old',
    status: 301,
    location: 'https://' + HOSTNAME + '/new',
    externalTarget: false
  };
}

function publicationReceipt(head = HEAD) {
  return Object.freeze({
    number: 7, url: 'https://github.com/tester/esp-willow/pull/7', merged: false,
    files: Object.freeze(['public/_redirects']), headSha: head, baseCommitSha: BASE
  });
}

test('redirects evidence needs the exact file, a 301 and the exact deployed head', async () => {
  const review = await buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME,
    paths: ['public/index.html'], pathRules: [{ from: '/old', to: '/new' }],
    wwwMode: 'none', redirectConsent: true
  });
  const receipt = publicationReceipt();
  const activation = activationFor(review, receipt);
  const good = verifyExistingLiveEvidence({
    service: 'redirects', review, activation,
    evidence: evidence(review, receipt, redirectsCorrelation(review),
      ['files_published', 'redirect_301', 'served_commit_match']),
    publication: receipt
  });
  assert.equal(good.ok, true, JSON.stringify(good.problems));
  assert.deepEqual(good.grantedClaims,
    ['files_published', 'redirect_301', 'served_commit_match']);

  const baseOnly = verifyExistingLiveEvidence({
    service: 'redirects', review, activation,
    evidence: evidence(review, receipt, {
      ...redirectsCorrelation(review), deployedCommitSha: BASE, publishedHeadSha: BASE
    }, ['files_published']),
    publication: { headSha: null }
  });
  assert.equal(baseOnly.ok, false);
  assert.equal(baseOnly.problems.includes('publication_receipt_mismatch'), true,
    'a publication that disagrees with the applied receipt is refused');

  // The published head is read from the applied receipt, so promotion does not
  // need (and cannot be steered by) a caller-supplied publication object.
  const fromReceipt = verifyExistingLiveEvidence({
    service: 'redirects', review, activation,
    evidence: evidence(review, receipt, redirectsCorrelation(review), ['files_published'])
  });
  assert.equal(fromReceipt.ok, true, JSON.stringify(fromReceipt.problems));

  const forgedPublication = verifyExistingLiveEvidence({
    service: 'redirects', review, activation,
    evidence: evidence(review, receipt, {
      ...redirectsCorrelation(review, '6'.repeat(40))
    }, ['files_published']),
    publication: {
      number: 7, url: 'https://github.com/tester/esp-willow/pull/7', merged: false,
      files: ['public/_redirects'], headSha: '6'.repeat(40), baseCommitSha: BASE
    }
  });
  assert.equal(forgedPublication.ok, false);
  assert.equal(forgedPublication.problems.includes('publication_receipt_mismatch'), true,
    'a forged head cannot replace the stored receipt head');
  assert.equal(forgedPublication.problems.includes('published_head_mismatch'), true);

  const wrongHead = verifyExistingLiveEvidence({
    service: 'redirects', review, activation,
    evidence: evidence(review, receipt, { ...redirectsCorrelation(review, '5'.repeat(40)) },
      ['files_published']),
    publication: receipt
  });
  assert.equal(wrongHead.problems.includes('published_head_mismatch'), true);
  assert.equal(wrongHead.problems.includes('deployed_commit_mismatch'), true);

  const wrongOrigin = verifyExistingLiveEvidence({
    service: 'redirects', review, activation,
    evidence: evidence(review, receipt, {
      ...redirectsCorrelation(review), deploymentOrigin: 'https://elsewhere.example'
    }, ['files_published']),
    publication: receipt
  });
  assert.equal(wrongOrigin.problems.includes('deployment_origin_mismatch'), true);

  const wrongBytes = verifyExistingLiveEvidence({
    service: 'redirects', review, activation,
    evidence: evidence(review, receipt, {
      ...redirectsCorrelation(review),
      files: review.publication.files.map(file => ({ path: file.path, sha256: 'a'.repeat(64) }))
    }, ['files_published']),
    publication: receipt
  });
  assert.equal(wrongBytes.ok, false,
    'a file hash that only looks like a digest is not the reviewed file');
  assert.equal(wrongBytes.problems.includes('files_not_served'), true);

  const external = verifyExistingLiveEvidence({
    service: 'redirects', review, activation,
    evidence: evidence(review, receipt, {
      ...redirectsCorrelation(review), status: 302,
      location: 'https://elsewhere.example/new', externalTarget: true
    }, ['files_published']),
    publication: receipt
  });
  assert.equal(external.problems.includes('redirect_not_301'), true);
  assert.equal(external.problems.includes('redirect_location_mismatch'), true);
  assert.equal(external.problems.includes('external_redirect_observed'), true);
});

test('SEO evidence must serve the exact reviewed files on the deployed revision', async () => {
  const review = await buildSeoAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME,
    paths: ['public/index.html'], origin: 'https://' + HOSTNAME, seoConsent: true
  });
  const receipt = Object.freeze({
    number: 8, url: 'https://github.com/tester/esp-willow/pull/8', merged: false,
    files: Object.freeze(['public/robots.txt', 'public/sitemap.xml']),
    headSha: HEAD, baseCommitSha: BASE
  });
  const activation = activationFor(review, receipt);
  const correlation = {
    files: review.publication.files.map(file => ({ path: file.path, sha256: file.sha256 })),
    publishedHeadSha: HEAD,
    deployedCommitSha: HEAD,
    pagesProjectId: PROJECT_ID,
    pagesProjectName: PROJECT,
    deploymentOrigin: 'https://' + HOSTNAME
  };
  const good = verifyExistingLiveEvidence({
    service: 'seo', review, activation,
    evidence: evidence(review, receipt, correlation, ['files_published']),
    publication: receipt
  });
  assert.equal(good.ok, true, JSON.stringify(good.problems));

  const missing = verifyExistingLiveEvidence({
    service: 'seo', review, activation,
    evidence: evidence(review, receipt, {
      ...correlation, files: correlation.files.slice(0, 1)
    }, ['files_published']),
    publication: receipt
  });
  assert.equal(missing.problems.includes('files_not_served'), true);

  const rewritten = verifyExistingLiveEvidence({
    service: 'seo', review, activation,
    evidence: evidence(review, receipt, {
      ...correlation,
      files: correlation.files.map(file => ({ path: file.path, sha256: 'b'.repeat(64) }))
    }, ['files_published']),
    publication: receipt
  });
  assert.equal(rewritten.problems.includes('files_not_served'), true,
    'SEO promotion needs the exact reviewed bytes, not just the path');
});

test('evidence that names another review digest is refused', async () => {
  const review = await domainReview();
  const other = await buildDomainAdapterReview({
    owner: OWNER, site: SITE, hostname: 'other.example', domainConsent: true
  });
  const activation = activationFor(review, DOMAIN_RECEIPT);
  const mismatched = verifyExistingLiveEvidence({
    service: 'domain', review, activation,
    evidence: {
      ...evidence(review, DOMAIN_RECEIPT, domainCorrelation(), ['hostname_active']),
      reviewDigest: other.reviewDigest
    }
  });
  assert.equal(mismatched.problems.includes('evidence_review_changed'), true);

  const bound = verifyExistingLiveEvidence({
    service: 'domain', review, activation,
    evidence: evidence(review, DOMAIN_RECEIPT, domainCorrelation(), ['hostname_active'])
  });
  assert.equal(bound.ok, true);
});

test('preview evidence never claims Access protection without the reviewed preview', () => {
  const review = buildPreviewAdapterReview({
    owner: OWNER, site: SITE, previewConsent: true, acknowledgePublicPreviews: true
  });
  const receipt = Object.freeze({ state: 'configured-unverified' });
  const activation = activationFor(review, receipt);
  const unverified = verifyExistingLiveEvidence({
    service: 'previews', review, activation,
    evidence: evidence(review, receipt, {
      policyState: 'configured-unverified',
      accessProtection: 'unverified',
      pagesProjectId: PROJECT_ID,
      previewProjectName: PROJECT,
      previewOrigin: PREVIEW_ORIGIN
    }, ['policy_scoped', 'access_protected'])
  });
  assert.equal(unverified.ok, false);
  assert.equal(unverified.problems.includes('access_protection_unverified'), true);

  const verified = verifyExistingLiveEvidence({
    service: 'previews', review, activation,
    evidence: evidence(review, receipt, {
      policyState: 'configured-unverified',
      accessProtection: 'verified',
      accessVerifiedAt: now() - 600,
      pagesProjectId: PROJECT_ID,
      previewProjectName: PROJECT,
      previewOrigin: PREVIEW_ORIGIN,
      accessApplication: {
        teamDomain: 'team.cloudflareaccess.com',
        aud: 'aud-value-1234567890',
        ownerSub: 'owner-subject',
        previewOrigin: PREVIEW_ORIGIN
      }
    }, ['policy_scoped', 'access_protected'])
  });
  assert.equal(verified.ok, true, JSON.stringify(verified.problems));

  // The same Access application on an unrelated preview project is refused.
  const otherProject = verifyExistingLiveEvidence({
    service: 'previews', review, activation,
    evidence: evidence(review, receipt, {
      policyState: 'configured-unverified',
      accessProtection: 'verified',
      accessVerifiedAt: now() - 600,
      pagesProjectId: PROJECT_ID,
      previewProjectName: PROJECT,
      previewOrigin: 'https://abc123.other-project.pages.dev',
      accessApplication: {
        teamDomain: 'team.cloudflareaccess.com',
        aud: 'aud-value-1234567890',
        ownerSub: 'owner-subject',
        previewOrigin: 'https://abc123.other-project.pages.dev'
      }
    }, ['policy_scoped', 'access_protected'])
  });
  assert.equal(otherProject.problems.includes('preview_origin_mismatch'), true);

  const unsafe = verifyExistingLiveEvidence({
    service: 'previews', review, activation,
    evidence: evidence(review, receipt, {
      policyState: 'unsafe-configuration',
      accessProtection: 'unverified',
      pagesProjectId: PROJECT_ID,
      previewProjectName: PROJECT,
      previewOrigin: PREVIEW_ORIGIN
    }, ['policy_scoped'])
  });
  assert.equal(unsafe.problems.includes('preview_policy_unsafe'), true);
});

test('unknown claims are refused instead of being repeated as copy', async () => {
  const review = await domainReview();
  const verdict = verifyExistingLiveEvidence({
    service: 'domain', review,
    evidence: evidence(review, DOMAIN_RECEIPT, domainCorrelation(),
      ['hostname_active', 'dns_managed_by_us']),
    activation: activationFor(review, DOMAIN_RECEIPT)
  });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.problems.includes('claim_not_recognized:dns_managed_by_us'), true);
});
