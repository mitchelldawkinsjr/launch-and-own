// WS8 existing toolkit adapters — runnable end-to-end demonstration.
//
// Run: node tests/ws8-existing/demo-run.mjs
//
// Shows, against injected provider fakes and a real loopback HTTP server:
// the exact mutation review for every feature; domain/email/analytics
// activation through the shipped stored-approval consumer with repeats,
// verified resume and exact revocation; redirects/SEO published by the real
// `publishSiteFiles` path and checked by fetching the served bytes and the 301;
// the read-only preview adapter; the live-evidence gate rejecting a local proof
// and refusing an unevidenced delivery claim; and the incremental registry.
import {
  assertCatalogAlignment,
  buildAnalyticsAdapterReview,
  buildDomainAdapterReview,
  buildEmailAdapterReview,
  buildExistingRemovalAuthorization,
  buildPreviewAdapterReview,
  buildRedirectsAdapterReview,
  buildSeoAdapterReview,
  createAnalyticsAdapter,
  createDomainAdapter,
  createEmailAdapter,
  createMigrationRegistry,
  createPreviewAdapter,
  createPublicationAdapter,
  verifyExistingLiveEvidence
} from '../../onboarding/ws8-existing/index.mjs';
import { buildSiteFilesProposal } from '../../pipeline/site-files-proposal.mjs';
import {
  ACCOUNT, ANALYTICS_TAG, APPROVAL_ID, BASE, GITHUB_USER, HOSTNAME, JOB, LOGIN,
  MAILBOX, OWNER, PROJECT, PROJECT_ID, REMOVAL_ID, RULE_ID, SITE, ZONE,
  createApprovalHarness, createCloudflareHarness, createFakeExtensionProvider,
  createGitHubHarness, createMemoryStore, startPublicationServer
} from './support.mjs';

const record = { passed: 0, failed: 0 };
const now = () => Math.floor(Date.now() / 1000);
const phase = label => console.log('\n== ' + label);

function check(label, condition, detail = '') {
  if (condition) {
    record.passed += 1;
    console.log('  PASS  ' + label + (detail ? '  [' + detail + ']' : ''));
  } else {
    record.failed += 1;
    console.log('  FAIL  ' + label + (detail ? '  [' + detail + ']' : ''));
    throw new Error('demonstration check failed: ' + label);
  }
}

async function refuse(promise, code, label) {
  try {
    await promise;
    check(label, false, 'expected refusal ' + code);
  } catch (error) {
    check(label, new RegExp(code).test(String(error.code || error.message)),
      'refused with ' + (error.code || error.message));
  }
}

async function domainFixture() {
  const review = buildDomainAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, domainConsent: true
  });
  const provider = createFakeExtensionProvider();
  const harness = createApprovalHarness({ review });
  const store = createMemoryStore();
  const cloudflare = createCloudflareHarness();
  const adapter = createDomainAdapter({
    provider, store, authorizations: harness.authorizations, boundary: cloudflare.provider
  });
  return { review, provider, harness, store, cloudflare, adapter };
}

// --------------------------------------------------------------- catalogue
phase('every adapter still points at the WS2 catalogue, with its own guards');
{
  const alignment = assertCatalogAlignment();
  check('six descriptors align with the WS2 services/resources/operations',
    alignment.ok === true && alignment.services === 6);
  for (const service of ['domain', 'email_routing', 'analytics', 'redirects', 'seo', 'previews'])
    console.log('        ' + service);
}

// ------------------------------------------------------------------ domain
phase('custom domain: one reviewed attach, a receipt-based repeat, exact detach');
const domain = await domainFixture();
{
  const { review } = domain;
  for (const step of review.steps)
    console.log('        ' + step.method.padEnd(6) + ' ' + step.path + ' — ' + step.label);
  check('the review lists the attach and the owner DNS/TLS step, and no DNS write',
    review.steps.length === 2 && review.guards.dnsWriteAuthorized === false &&
    review.guards.mxWriteAuthorized === false);
  check('the review binds the exact base commit through its digest',
    review.site.baseCommitSha === BASE && review.reviewDigest.length === 64,
    review.reviewDigest.slice(0, 12) + '…');

  const applied = await domain.adapter.apply({ review, authorizationId: APPROVAL_ID });
  check('the shipped consumer claimed the approval and attached the hostname',
    applied.status === 'attached_active' && domain.harness.status === 'applied');
  check('the adapter reports no DNS/MX/nameserver change and no live claim',
    applied.dnsWritten === false && applied.mxWritten === false &&
    applied.nameserverChanged === false && applied.availability === 'not_available');

  const calls = domain.provider.calls.length;
  const repeat = await domain.adapter.apply({ review, authorizationId: APPROVAL_ID });
  check('a repeat is answered from the receipt with no provider call',
    repeat.alreadyComplete === true && domain.provider.calls.length === calls);

  const removal = buildExistingRemovalAuthorization({
    service: 'domain', review, receipt: domain.store.value.receipt,
    resources: [{ resourceKey: 'pages_domain', providerName: HOSTNAME,
      providerId: review.site.pagesProjectId }],
    approvalId: REMOVAL_ID, issuedAt: now(), expiresAt: now() + 600
  });
  const revoked = await domain.adapter.revoke({ review, removalAuthorization: removal });
  check('detaching removes only the hostname; DNS and the zone stay',
    revoked.detached === true && revoked.dnsDeleted === false &&
    revoked.zoneDeleted === false && revoked.siteRetained === true);
  check('no Cloudflare call touched DNS, MX or nameservers',
    domain.cloudflare.calls.every(call => !/dns|mx|nameserver/i.test(call.path)));
}

// ------------------------------------------------------------------- email
phase('email forwarding: fixed alias, verified destination, no delivery claim');
{
  const review = buildEmailAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, mailbox: MAILBOX, domainConsent: true
  });
  for (const step of review.steps)
    console.log('        ' + step.method.padEnd(6) + ' ' + step.path + ' — ' + step.label);
  const provider = createFakeExtensionProvider();
  provider.state.domains.set(HOSTNAME, { name: HOSTNAME, status: 'active' });
  const harness = createApprovalHarness({ review });
  const store = createMemoryStore();
  const cloudflare = createCloudflareHarness();
  const adapter = createEmailAdapter({
    provider, store, authorizations: harness.authorizations, boundary: cloudflare.provider
  });
  const applied = await adapter.apply({ review, authorizationId: APPROVAL_ID });
  check('the fixed contact alias is recorded to the verified external mailbox',
    applied.alias === 'contact@' + HOSTNAME && applied.mailbox === MAILBOX &&
    provider.state.rule.actions[0].value[0] === MAILBOX);
  check('forwarding is not mailbox hosting and no delivery is claimed',
    applied.sendingMailbox === false && applied.mailboxHosting === false &&
    applied.delivery.claimed === false && applied.delivery.verified === false);
  check('the adapter wrote no MX and did not enable routing',
    applied.mxWritten === false && applied.routingEnabledByAdapter === false);

  const noProof = verifyExistingLiveEvidence({
    service: 'email_routing', review,
    evidence: {
      v: 1, service: 'email_routing', jobId: JOB, githubUserId: GITHUB_USER,
      cloudflareAccountId: ACCOUNT, liveProvider: true, source: 'owner-live',
      consented: { ownerAccepted: true, consentId: 'consent-2026-12-09', consentedAt: now() - 600 },
      observedAt: now() - 60, claims: ['rule_recorded', 'message_delivery'],
      correlation: {
        alias: 'contact@' + HOSTNAME, mailbox: MAILBOX, ruleId: RULE_ID, zoneId: ZONE,
        routingEnabled: true, destinationVerified: true,
        mxTargets: ['route1.mx.cloudflare.net', 'route2.mx.cloudflare.net',
          'route3.mx.cloudflare.net']
      }
    }
  });
  check('a delivery claim without a received message is refused',
    noProof.ok === false && noProof.problems.includes('delivery_evidence_missing'));

  const removal = buildExistingRemovalAuthorization({
    service: 'email_routing', review,
    receipt: { ...store.value.receipt, ruleId: RULE_ID },
    resources: [{ resourceKey: 'email_rule', providerName: 'contact@' + HOSTNAME,
      providerId: RULE_ID }],
    approvalId: REMOVAL_ID, issuedAt: now(), expiresAt: now() + 600
  });
  const revoked = await adapter.revoke({ review, removalAuthorization: removal });
  check('revocation deletes only the rule and keeps MX, routing and the mailbox',
    revoked.ruleDeleted === true && revoked.mxWritten === false &&
    revoked.routingDisabled === false && revoked.mailboxDeleted === false);
}

// --------------------------------------------------------------- analytics
phase('visitor insights: register a site, never claim a beacon or measured traffic');
{
  const review = buildAnalyticsAdapterReview({
    owner: OWNER, site: SITE, analyticsConsent: true, privacyBeaconConsent: true
  });
  const provider = createFakeExtensionProvider();
  const harness = createApprovalHarness({ review });
  const store = createMemoryStore();
  const cloudflare = createCloudflareHarness();
  const adapter = createAnalyticsAdapter({
    provider, store, authorizations: harness.authorizations, boundary: cloudflare.provider
  });
  const applied = await adapter.apply({ review, authorizationId: APPROVAL_ID });
  check('the site is registered for the exact project hostname',
    applied.siteTag === ANALYTICS_TAG && applied.hostname === PROJECT + '.pages.dev');
  check('the adapter claims no beacon and no metrics',
    applied.beaconVerified === false && applied.metrics.status === 'not_queried' &&
    applied.promotion.available === false);
  check('the analytics token never appears in the result',
    !JSON.stringify(applied).includes('d'.repeat(32)));
  const removal = buildExistingRemovalAuthorization({
    service: 'analytics', review, receipt: store.value.receipt,
    resources: [{ resourceKey: 'analytics_site', providerName: review.hostname,
      providerId: ANALYTICS_TAG }],
    approvalId: REMOVAL_ID, issuedAt: now(), expiresAt: now() + 600
  });
  const revoked = await adapter.revoke({ review, removalAuthorization: removal });
  check('revocation stops collection and retains aggregate history',
    revoked.collectionStopped === true && revoked.historicalDataRetained === true);
}

// --------------------------------------------------------------- redirects
phase('redirects: the real site-files publisher, then a served-byte and 301 check');
{
  const github = createGitHubHarness({
    files: [{ path: 'public/index.html', content: '<h1>Willow</h1>' }]
  });
  const store = createMemoryStore();
  const adapter = createPublicationAdapter({ store, publisher: github.publisher });
  const review = await buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME,
    paths: ['public/index.html'], pathRules: [{ from: '/old', to: '/new' }],
    wwwMode: 'none', redirectConsent: true
  });
  for (const step of review.steps)
    console.log('        ' + step.method.padEnd(6) + ' ' + step.path + ' — ' + step.label);
  check('only one new same-host _redirects file is proposed',
    review.publication.files.length === 1 &&
    review.publication.files[0].path === 'public/_redirects' &&
    review.publication.addsOnly === true);

  const applied = await adapter.apply({
    review, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  });
  check('the shipped publisher opened exactly one pull request and did not merge',
    applied.merged === false && github.state.pulls.length === 1,
    applied.pullRequest);

  const server = await startPublicationServer({
    files: [{ path: 'public/_redirects', content: '/old /new 301\n' }],
    redirects: [{ from: '/old', to: '/new' }]
  });
  try {
    const verdict = await adapter.verifyPublication({
      review, publication: applied, fetchFn: fetch, origin: server.origin
    });
    check('the served file hash and the 301 are observed over real HTTP',
      verdict.verified === true && verdict.redirects[0].observed.status === 301,
      verdict.redirects[0].observed.location);
  } finally {
    await server.close();
  }

  const tampered = await startPublicationServer({
    files: [{ path: 'public/_redirects', content: '/old /other 301\n' }],
    redirects: [{ from: '/old', to: '/other' }]
  });
  try {
    const verdict = await adapter.verifyPublication({
      review, publication: applied, fetchFn: fetch, origin: tampered.origin
    });
    check('a served page that differs from the review is rejected',
      verdict.verified === false && verdict.problems[0].startsWith('served_bytes_mismatch'));
  } finally {
    await tampered.close();
  }

  const withdrawn = await adapter.revoke({ review });
  check('withdrawal keeps published files and names the owner revert step',
    withdrawn.withdrawn === true && withdrawn.mutationApplied === false &&
    withdrawn.manualStep.paths[0] === 'public/_redirects');
}

// --------------------------------------------------------------------- SEO
phase('SEO: robots.txt and sitemap.xml only, verified against a real server');
{
  const github = createGitHubHarness({
    files: [{ path: 'public/index.html', content: '<h1>Willow</h1>' }]
  });
  const store = createMemoryStore();
  const adapter = createPublicationAdapter({ store, publisher: github.publisher });
  const review = await buildSeoAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME,
    paths: ['public/index.html'], origin: 'https://' + HOSTNAME, seoConsent: true
  });
  check('only missing robots and sitemap files are proposed',
    review.publication.files.map(file => file.path).sort().join(',') ===
    'public/robots.txt,public/sitemap.xml');
  const applied = await adapter.apply({ review, githubToken: 'ghs_demo', fetchFn: github.fetchFn });
  const proposal = await buildSiteFilesProposal({
    kind: 'seo', payload: {}, paths: ['public/index.html'], origin: 'https://' + HOSTNAME
  });
  const server = await startPublicationServer({ files: proposal.files });
  try {
    const verdict = await adapter.verifyPublication({
      review, publication: applied, fetchFn: fetch, origin: server.origin
    });
    check('both added files are served byte-for-byte',
      verdict.verified === true && verdict.files.every(file => file.ok));
  } finally {
    await server.close();
  }
}

// ----------------------------------------------------------------- previews
phase('preview access: read-only policy check, no preview URL, no Access claim');
{
  const review = buildPreviewAdapterReview({
    owner: OWNER, site: SITE, previewConsent: true, acknowledgePublicPreviews: true
  });
  const store = createMemoryStore();
  const adapter = createPreviewAdapter({
    store, reader: async () => ({ state: 'configured-unverified' })
  });
  const applied = await adapter.apply({ review });
  check('the policy is reported as configured but unverified',
    applied.policyState === 'configured-unverified' &&
    applied.writesPerformed === false && applied.previewUrl === null &&
    applied.accessProtection === 'unverified');
  const withdrawn = await adapter.revoke({ review });
  check('withdrawal records the manual Pages step and claims no Access protection',
    withdrawn.withdrawn === true && withdrawn.mutationApplied === false &&
    withdrawn.manualStep.action === 'disable-preview-builds');
  await refuse(adapter.apply({ review }),
    'preview_request_withdrawn_requires_new_review',
    'a withdrawn preview request needs a new review');
}

// ---------------------------------------------------------- evidence/registry
phase('promotion: a local proof is not live evidence; services migrate independently');
{
  const review = buildDomainAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, domainConsent: true
  });
  const base = {
    v: 1, service: 'domain', jobId: JOB, githubUserId: GITHUB_USER,
    cloudflareAccountId: ACCOUNT, consented: {
      ownerAccepted: true, consentId: 'consent-2026-12-09', consentedAt: now() - 600
    },
    observedAt: now() - 60, claims: ['hostname_active'],
    correlation: {
      hostname: HOSTNAME, pagesProjectId: PROJECT_ID, pagesDomainStatus: 'active',
      servedCommitSha: BASE, httpsResponded: true, dnsRecordsChanged: false
    }
  };
  const registry = createMigrationRegistry();
  registry.begin({ service: 'email_routing' });
  await refuse(Promise.resolve().then(() => registry.begin({ service: 'analytics' })),
    'another_migration_in_progress',
    'a second migration cannot start while one is in progress');
  registry.record({ service: 'email_routing', state: 'failed', detail: { code: 'mx_not_ready' } });

  registry.begin({ service: 'domain' });
  registry.record({ service: 'domain', state: 'applied' });
  const local = registry.promote({
    service: 'domain', review,
    evidence: { ...base, liveProvider: false, source: 'local-contract-proof' }
  });
  check('a local contract proof cannot promote the domain adapter',
    local.promoted === false && local.reason === 'source_not_live');
  const live = registry.promote({
    service: 'domain', review,
    evidence: { ...base, liveProvider: true, source: 'owner-live' }
  });
  check('owner-consented provider evidence promotes exactly one service',
    live.promoted === true && live.state === 'live' &&
    registry.status('email_routing').state === 'failed' &&
    registry.status('previews').state === 'not_started');
}

console.log('\nWS8 existing toolkit adapter demonstration: ' +
  record.passed + ' passed, ' + record.failed + ' failed');
if (record.failed > 0) process.exitCode = 1;
