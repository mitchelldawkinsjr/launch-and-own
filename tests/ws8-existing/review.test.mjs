import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertCatalogAlignment,
  assertExistingReviewUnchanged,
  buildAnalyticsAdapterReview,
  buildDomainAdapterReview,
  buildEmailAdapterReview,
  buildPreviewAdapterReview,
  buildRedirectsAdapterReview,
  buildSeoAdapterReview,
  findExistingService,
  getExistingService,
  WS8_SERVICE_IDS
} from '../../onboarding/ws8-existing/index.mjs';
import { ACCOUNT, DOMAIN_DIGEST, HOSTNAME, MAILBOX, OWNER, SITE, ZONE } from './support.mjs';

test('every WS8 descriptor still matches the WS2 provisioning catalogue', () => {
  const alignment = assertCatalogAlignment();
  assert.deepEqual(alignment, { ok: true, services: 6 });
  assert.deepEqual(WS8_SERVICE_IDS, [
    'domain', 'email_routing', 'analytics', 'redirects', 'seo', 'previews'
  ]);
  assert.equal(getExistingService('email_routing').ws2Service, 'email_routing');
  assert.equal(getExistingService('seo').ws2Service, 'redirects');
  assert.equal(findExistingService('assistant'), null, 'WS8 never owns the assistant');
});

test('the domain review binds one hostname and lists no DNS write', () => {
  const review = buildDomainAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, domainConsent: true
  });
  assert.equal(review.kind, 'launch-and-own-existing-adapter-review');
  assert.equal(review.service, 'domain');
  assert.equal(review.resourceKey, 'pages_domain');
  assert.equal(review.approval.kind, 'domain');
  assert.equal(review.approval.digest, DOMAIN_DIGEST.toLowerCase());
  assert.equal(review.hostname, HOSTNAME);
  assert.deepEqual(review.steps.map(step => step.key),
    ['attach_pages_domain', 'dns_tls_completion']);
  assert.equal(review.steps[0].method, 'POST');
  assert.equal(review.steps[0].path,
    '/accounts/' + ACCOUNT + '/pages/projects/esp-willow-site/domains');
  assert.equal(review.steps[1].method, 'MANUAL');
  assert.equal(review.guards.dnsWriteAuthorized, false);
  assert.equal(review.guards.mxWriteAuthorized, false);
  assert.equal(review.guards.detachKeepsDns, true);
  assert.equal(review.authorizationRequest.payload.ws8ReviewDigest, review.reviewDigest);
  assert.equal(review.authorizationRequest.payload.baseCommitSha, undefined);
  assert.equal(review.availability, 'not_available');
  assert.equal(review.promotion.available, false);
});

test('a changed review is refused instead of being applied', () => {
  const review = buildDomainAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, domainConsent: true
  });
  assert.equal(assertExistingReviewUnchanged(review), review);
  const tampered = { ...review, hostname: 'other.example' };
  assert.throws(() => assertExistingReviewUnchanged(tampered),
    error => error.code === 'review_changed');
  assert.throws(() => buildDomainAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, domainConsent: false
  }), error => error.code === 'domain_owner_consent_required');
  assert.throws(() => buildDomainAdapterReview({
    owner: OWNER, site: SITE, hostname: 'willow.pages.dev', domainConsent: true
  }), error => error.code === 'verified_custom_hostname_required');
});

test('the email review binds the mailbox, fixed alias and no delivery claim', () => {
  const review = buildEmailAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, mailbox: MAILBOX,
    zone: { id: ZONE, name: HOSTNAME }, domainConsent: true
  });
  assert.equal(review.service, 'email_routing');
  assert.equal(review.approval.kind, 'email');
  assert.equal(review.consent.mailbox, MAILBOX);
  assert.equal(review.guards.alias, 'contact@' + HOSTNAME);
  assert.equal(review.guards.sendingMailbox, false);
  assert.equal(review.guards.mailboxHosting, false);
  assert.equal(review.guards.deliveryClaimed, false);
  assert.equal(review.guards.mxWriteAuthorized, false);
  assert.equal(review.steps.some(step => step.key === 'create_email_rule'), true);
  assert.match(JSON.stringify(review.steps), /contact@willow\.example/);
  assert.throws(() => buildEmailAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, mailbox: 'someone@' + HOSTNAME,
    zone: { id: ZONE, name: HOSTNAME }, domainConsent: true
  }), error => error.code === 'verified_external_mailbox_required');
});

test('the analytics review requires privacy consent and never exposes a token', () => {
  const review = buildAnalyticsAdapterReview({
    owner: OWNER, site: SITE, analyticsConsent: true, privacyBeaconConsent: true
  });
  assert.equal(review.service, 'analytics');
  assert.equal(review.approval.kind, 'analytics');
  assert.equal(review.consent.privacyBeaconConsent, true);
  assert.equal(review.guards.beaconClaimedLive, false);
  assert.equal(review.guards.metricsClaimed, false);
  assert.equal(review.steps.find(step => step.key === 'enable_pages_beacon').deferred, true);
  assert.equal(/[a-f0-9]{32}\b/.test(JSON.stringify(review.steps.map(step => step.body))), false);
  assert.equal(review.authorizationRequest.payload.feature, 'cloudflare_web_analytics');
  assert.throws(() => buildAnalyticsAdapterReview({
    owner: OWNER, site: SITE, analyticsConsent: true, privacyBeaconConsent: false
  }), error => error.code === 'privacy_beacon_consent_required');
  assert.throws(() => buildAnalyticsAdapterReview({
    owner: OWNER, site: SITE, analyticsConsent: false, privacyBeaconConsent: true
  }), error => error.code === 'analytics_owner_consent_required');
});

test('the redirects review is same-host only and refuses to replace an existing file', async () => {
  const review = await buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME,
    paths: ['public/index.html', 'public/about.html'],
    pathRules: [{ from: '/old', to: '/new' }],
    wwwMode: 'none', redirectConsent: true
  });
  assert.equal(review.service, 'redirects');
  assert.equal(review.publication.kind, 'redirects');
  assert.equal(review.publication.files.length, 1);
  assert.equal(review.publication.files[0].path, 'public/_redirects');
  assert.equal(review.publication.addsOnly, true);
  assert.equal(review.publication.payload.pathRules[0].host, HOSTNAME);
  assert.equal(review.guards.existingFilesReplaced, false);
  assert.equal(review.guards.pageRulesCreated, false);

  await assert.rejects(buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME,
    paths: ['public/index.html', 'public/about.html'],
    pathRules: [{ from: '/old', to: '/new' }, { from: '/a', to: '/b' }],
    wwwMode: 'none', redirectConsent: true
  }), error => error.code === 'redirect_rule_required');

  await assert.rejects(buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME,
    paths: ['public/index.html', 'public/_redirects'],
    pathRules: [{ from: '/old', to: '/new' }],
    wwwMode: 'none', redirectConsent: true
  }), error => error.code === 'file_exists');

  await assert.rejects(buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME,
    paths: ['public/index.html'],
    pathRules: [{ from: 'https://old.example/a', to: '/new' }],
    wwwMode: 'none', redirectConsent: true
  }), error => error.code === 'redirects_must_stay_on_the_same_host');

  await assert.rejects(buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME,
    paths: ['public/index.html'],
    pathRules: [{ from: '/old', to: '/new' }],
    wwwMode: 'apex_to_www', redirectConsent: true
  }), error => error.code === 'www_redirect_unsupported');
});

test('the SEO review adds only missing files and needs a verified origin', async () => {
  const review = await buildSeoAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME,
    paths: ['public/index.html', 'public/about.html'],
    origin: 'https://willow.example', seoConsent: true
  });
  assert.equal(review.service, 'seo');
  assert.equal(review.publication.kind, 'seo');
  assert.deepEqual(review.publication.files.map(file => file.path).sort(),
    ['public/robots.txt', 'public/sitemap.xml']);
  assert.equal(review.publication.origin, 'https://willow.example');
  assert.equal(JSON.stringify(review.publication.files).includes('<urlset'), false,
    'file content is not part of the review digest');

  await assert.rejects(buildSeoAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME,
    paths: ['public/index.html', 'public/robots.txt', 'public/sitemap.xml'],
    origin: 'https://willow.example', seoConsent: true
  }), error => error.code === 'already_present');

  await assert.rejects(buildSeoAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME,
    paths: ['public/index.html'], origin: '', seoConsent: true
  }), error => error.code === 'origin_unverified');
});

test('the preview review is read-only and never claims Access protection', () => {
  const review = buildPreviewAdapterReview({
    owner: OWNER, site: SITE, previewConsent: true, acknowledgePublicPreviews: true
  });
  assert.equal(review.service, 'previews');
  assert.equal(review.approval.kind, 'pr_previews');
  assert.equal(review.guards.writesPerformed, false);
  assert.equal(review.guards.previewUrl, null);
  assert.equal(review.guards.accessProtectionClaimed, false);
  assert.deepEqual(review.steps.map(step => step.method), ['GET', 'MANUAL']);
  assert.throws(() => buildPreviewAdapterReview({
    owner: OWNER, site: SITE, previewConsent: true, acknowledgePublicPreviews: false
  }), error => error.code === 'public_preview_acknowledgement_required');
});
