// WS8 existing toolkit adapters — runnable end-to-end demonstration.
//
// Run: node tests/ws8-existing/demo-run.mjs
//
// Shows, against injected provider fakes and a real loopback HTTP server:
// the exact mutation review for every feature; domain/email/analytics
// activation through the shipped stored-approval consumer with repeats,
// verified resume and exact stored-removal revocation; redirects/SEO published
// by the real `publishSiteFiles` path only under a stored single-use decision,
// with a trusted PR/commit readback and a deployment-bound 301 check; the
// read-only preview adapter and its retryable states; the live-evidence gate
// rejecting a local proof and refusing an unevidenced delivery claim; and the
// incremental registry that cannot be recorded straight to live.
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
import { digestOf } from '../../src/ws2-provisioning/index.mjs';
import { buildSiteFilesProposal } from '../../pipeline/site-files-proposal.mjs';
import {
  ACCOUNT, ANALYTICS_TAG, APPROVAL_ID, BASE, GITHUB_USER, HOSTNAME, JOB, LOGIN,
  MAILBOX, OWNER, PROJECT, PROJECT_ID, REMOVAL_ID, RULE_ID, SITE, ZONE,
  createApprovalHarness, createCloudflareHarness, createDeploymentRecord,
  createFakeExtensionProvider, createGitHubHarness, createMemoryStore,
  createPublicationHarness, loopbackFetch, startPublicationServer
} from './support.mjs';

const record = { passed: 0, failed: 0 };
const now = () => Math.floor(Date.now() / 1000);
const phase = label => console.log('\n== ' + label);
const PUBLISH_ID = '1'.repeat(32);
const REVERT_ID = '3'.repeat(32);
const PAGES_ORIGIN = 'https://' + PROJECT + '.pages.dev';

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

function grantRemoval(harness, review, receipt, resources) {
  const removal = buildExistingRemovalAuthorization({
    service: review.service, review, receipt, resources,
    approvalId: REMOVAL_ID, issuedAt: now(), expiresAt: now() + 600
  });
  harness.grantRemoval(removal);
  return removal;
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

  grantRemoval(domain.harness, review, domain.store.value.receipt, [{
    resourceKey: 'pages_domain', providerName: HOSTNAME,
    providerId: review.site.pagesProjectId
  }]);
  const revoked = await domain.adapter.revoke({ review, removalAuthorizationId: REMOVAL_ID });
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
    owner: OWNER, site: SITE, hostname: HOSTNAME, mailbox: MAILBOX,
    zone: { id: ZONE, name: HOSTNAME }, domainConsent: true
  });
  for (const step of review.steps)
    console.log('        ' + step.method.padEnd(6) + ' ' + step.path + ' — ' + step.label);
  const ruleStep = review.steps.find(step => step.key === 'create_email_rule');
  check('the reviewed rule names the exact forwarding rule and the reviewed zone',
    ruleStep.body.name === 'Launch & Own contact forwarding for ' + HOSTNAME &&
    ruleStep.path === '/zones/' + ZONE + '/email/routing/rules' && review.zone.id === ZONE,
    ruleStep.path);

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

  const activation = {
    status: 'applied', service: review.service, jobId: review.site.jobId,
    reviewDigest: review.reviewDigest, receipt: { ...store.value.receipt, ruleId: RULE_ID }
  };
  const noProof = verifyExistingLiveEvidence({
    service: 'email_routing', review, activation,
    evidence: {
      v: 1, service: 'email_routing', jobId: JOB, githubUserId: GITHUB_USER,
      cloudflareAccountId: ACCOUNT, liveProvider: true, source: 'owner-live',
      consented: { ownerAccepted: true, consentId: 'consent-2026-12-09', consentedAt: now() - 600 },
      observedAt: now() - 60, reviewDigest: review.reviewDigest,
      receiptDigest: digestOf(activation.receipt),
      claims: ['rule_recorded', 'message_delivery'],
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

  grantRemoval(harness, review, { ...store.value.receipt, ruleId: RULE_ID }, [{
    resourceKey: 'email_rule', providerName: 'contact@' + HOSTNAME, providerId: RULE_ID
  }]);
  const revoked = await adapter.revoke({ review, removalAuthorizationId: REMOVAL_ID });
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
  const beaconStep = review.steps.find(step => step.key === 'enable_pages_beacon');
  check('the Pages PATCH review names the known build_config fields',
    beaconStep.body.build_config.build_command === '' &&
    beaconStep.body.build_config.destination_dir === 'public' &&
    beaconStep.body.build_config.root_dir === '/' &&
    beaconStep.providerIssued.includes('build_config.web_analytics_tag'),
    JSON.stringify(beaconStep.providerIssued));
  const provider = createFakeExtensionProvider();
  const harness = createApprovalHarness({ review });
  const store = createMemoryStore();
  const cloudflare = createCloudflareHarness();
  // The fake beacon enable lands on the owned Pages project the readback reads.
  const enable = provider.enablePagesAnalytics;
  provider.enablePagesAnalytics = async (...args) => {
    const result = await enable(...args);
    cloudflare.state.analyticsTag = ANALYTICS_TAG;
    return result;
  };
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
  grantRemoval(harness, review, store.value.receipt, [{
    resourceKey: 'analytics_site', providerName: review.hostname, providerId: ANALYTICS_TAG
  }]);
  const revoked = await adapter.revoke({ review, removalAuthorizationId: REMOVAL_ID });
  check('revocation stops collection and retains aggregate history',
    revoked.collectionStopped === true && revoked.historicalDataRetained === true);
}

// --------------------------------------------------------------- redirects
phase('redirects: stored decision, real publisher, trusted readback, deployment-bound 301');
{
  const github = createGitHubHarness({
    files: [{ path: 'public/index.html', content: '<h1>Willow</h1>' }]
  });
  const store = createMemoryStore();
  const review = await buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME,
    paths: ['public/index.html'], pathRules: [{ from: '/old', to: '/new' }],
    wwwMode: 'none', redirectConsent: true
  });
  for (const step of review.steps)
    console.log('        ' + step.method.padEnd(6) + ' ' + step.path + ' — ' + step.label);
  check('the mutation review lists the blob, tree, commit, ref and pull-request steps',
    review.steps.map(step => step.key).join(',') ===
    'create_file_blobs,create_tree,create_commit,create_branch,open_files_pull_request');
  check('only one new same-host _redirects file is proposed',
    review.publication.files.length === 1 &&
    review.publication.files[0].path === 'public/_redirects' &&
    review.publication.addsOnly === true);

  const harness = createPublicationHarness({ review });
  harness.grant({ decision: 'publish', decisionId: PUBLISH_ID });
  // Simulated authenticated Pages deployment reader: it answers from the stored
  // receipt, as the wiring's reader answers from the provider.
  const readerFor = (origin = PAGES_ORIGIN, withFiles = true) => async ({ review: current, receipt }) =>
    createDeploymentRecord({
      review: current, publication: receipt, origin,
      files: withFiles
        ? current.publication.files.map(file => ({ path: file.path, sha256: file.sha256 }))
        : null
    });
  const adapter = createPublicationAdapter({
    store, publisher: github.publisher, authorizations: harness.authorizations,
    deploymentReader: readerFor()
  });
  await refuse(adapter.apply({
    review, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  }), 'publication_decision_required', 'no stored decision means no publication');

  const applied = await adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  });
  check('the shipped publisher opened exactly one pull request and did not merge',
    applied.merged === false && github.state.pulls.length === 1,
    applied.pullRequest);
  check('the head sha came from the trusted GitHub readback',
    applied.headSha === '4'.repeat(40));

  const server = await startPublicationServer({
    files: [{ path: 'public/index.html', content: '<h1>Willow</h1>' }],
    redirects: [{ from: '/old', to: '/new' }]
  });
  try {
    const verdict = await adapter.verifyPublication({
      review, fetchFn: loopbackFetch(server.origin)
    });
    check('the deployed directive digest and the 301 are verified on the exact deployment',
      verdict.verified === true && verdict.redirects[0].observed.status === 301,
      verdict.redirects[0].observed.location);
    check('an unserved _redirects falls back to the deployment source digest',
      verdict.directives[0].served === false && verdict.directives[0].verified === true &&
      server.requests.includes('/old') === true);
  } finally {
    await server.close();
  }

  const withdrawn = await adapter.revoke({ review });
  check('withdrawal keeps published files and names the owner revert step',
    withdrawn.withdrawn === true && withdrawn.mutationApplied === false &&
    withdrawn.manualStep.paths[0] === 'public/_redirects');

  // A fresh publication can be reverted only under a stored revert decision.
  const secondGithub = createGitHubHarness({
    files: [{ path: 'public/index.html', content: '<h1>Willow</h1>' }]
  });
  const secondStore = createMemoryStore();
  const secondReview = await buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME,
    paths: ['public/index.html'], pathRules: [{ from: '/old', to: '/new' }],
    wwwMode: 'none', redirectConsent: true
  });
  const secondHarness = createPublicationHarness({ review: secondReview });
  secondHarness.grant({ decision: 'publish', decisionId: PUBLISH_ID });
  const secondAdapter = createPublicationAdapter({
    store: secondStore, publisher: secondGithub.publisher,
    authorizations: secondHarness.authorizations, deploymentReader: readerFor()
  });
  const secondApplied = await secondAdapter.apply({
    review: secondReview, decisionId: PUBLISH_ID,
    githubToken: 'ghs_demo', fetchFn: secondGithub.fetchFn
  });
  const revertServer = await startPublicationServer({
    redirects: [{ from: '/old', to: '/new' }]
  });
  void secondApplied;
  try {
    await refuse(secondAdapter.revoke({
      review: secondReview,
      fetchFn: loopbackFetch(revertServer.origin),
      revertPublisher: async () => ({ removed: ['public/_redirects'], headSha: '9'.repeat(40) })
    }), 'revert_decision_required', 'a revert writer needs a stored revert decision');
    secondHarness.grant({
      decision: 'revert', decisionId: REVERT_ID, receipt: secondStore.value.receipt
    });
    const reverted = await secondAdapter.revoke({
      review: secondReview, revertDecisionId: REVERT_ID,
      fetchFn: loopbackFetch(revertServer.origin),
      revertPublisher: async () => ({ removed: ['public/_redirects'], headSha: '9'.repeat(40) })
    });
    check('the reviewed revert removes only the recorded files and keeps history',
      reverted.reverted === true && reverted.mutationApplied === true &&
      reverted.historyRetained === true);
  } finally {
    await revertServer.close();
  }
}

// --------------------------------------------------------------------- SEO
phase('SEO: robots.txt and sitemap.xml only, verified on the reviewed origin');
{
  const github = createGitHubHarness({
    files: [{ path: 'public/index.html', content: '<h1>Willow</h1>' }]
  });
  const store = createMemoryStore();
  const review = await buildSeoAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME,
    paths: ['public/index.html'], origin: 'https://' + HOSTNAME, seoConsent: true
  });
  check('only missing robots and sitemap files are proposed',
    review.publication.files.map(file => file.path).sort().join(',') ===
    'public/robots.txt,public/sitemap.xml');
  const harness = createPublicationHarness({ review });
  harness.grant({ decision: 'publish', decisionId: PUBLISH_ID });
  const adapter = createPublicationAdapter({
    store, publisher: github.publisher, authorizations: harness.authorizations,
    deploymentReader: async ({ review: current, receipt }) => createDeploymentRecord({
      review: current, publication: receipt, origin: 'https://' + HOSTNAME
    })
  });
  await adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  });
  const proposal = await buildSiteFilesProposal({
    kind: 'seo', payload: {}, paths: ['public/index.html'], origin: 'https://' + HOSTNAME
  });
  const server = await startPublicationServer({ files: proposal.files });
  try {
    const verdict = await adapter.verifyPublication({
      review, fetchFn: loopbackFetch(server.origin)
    });
    check('both added files are served byte-for-byte on the deployed revision',
      verdict.verified === true && verdict.files.every(file => file.ok));
  } finally {
    await server.close();
  }
}

// ----------------------------------------------------------------- previews
phase('preview access: read-only policy check, retryable failures, no Access claim');
{
  const review = buildPreviewAdapterReview({
    owner: OWNER, site: SITE, previewConsent: true, acknowledgePublicPreviews: true
  });
  const store = createMemoryStore();
  let calls = 0;
  const adapter = createPreviewAdapter({
    store,
    reader: async () => {
      calls += 1;
      return calls === 1 ? { state: 'permission-required' } : { state: 'configured-unverified' };
    }
  });
  const applied = await adapter.apply({ review });
  check('a permission-required read stays retryable and is not saved as complete',
    applied.policyState === 'permission-required' && store.value.status === 'retryable');
  const recovered = await adapter.apply({ review });
  check('a repeat re-reads after permission recovers',
    recovered.policyState === 'configured-unverified' && store.value.status === 'applied' &&
    recovered.writesPerformed === false && recovered.previewUrl === null &&
    recovered.accessProtection === 'unverified');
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
  const receipt = {
    hostname: HOSTNAME, projectId: PROJECT_ID, status: 'attached_active'
  };
  const base = {
    v: 1, service: 'domain', jobId: JOB, githubUserId: GITHUB_USER,
    cloudflareAccountId: ACCOUNT, consented: {
      ownerAccepted: true, consentId: 'consent-2026-12-09', consentedAt: now() - 600
    },
    observedAt: now() - 60, reviewDigest: review.reviewDigest,
    receiptDigest: digestOf(receipt), claims: ['hostname_active'],
    correlation: {
      hostname: HOSTNAME, pagesProjectId: PROJECT_ID, pagesDomainStatus: 'active',
      servedCommitSha: BASE, httpsResponded: true, dnsRecordsChanged: false
    }
  };
  // Trusted stores/readers: the caller of promote supplies no evidence at all.
  const promotionIdentity = { service: base.service, jobId: JOB, githubUserId: GITHUB_USER,
    cloudflareAccountId: ACCOUNT, reviewDigest: review.reviewDigest };
  let observation = { ...promotionIdentity, receiptDigest: base.receiptDigest,
    liveProvider: false, observedAt: base.observedAt, claims: base.claims, correlation: base.correlation };
  const registry = createMigrationRegistry({
    readActivation: async ({ review: current }) => ({
      status: 'applied', service: current.service, jobId: current.site.jobId,
      reviewDigest: current.reviewDigest, receipt
    }),
    readConsent: async () => ({ ...promotionIdentity, ...base.consented }),
    readObservation: async () => observation
  });
  registry.begin({ service: 'email_routing' });
  await refuse(Promise.resolve().then(() => registry.begin({ service: 'analytics' })),
    'another_migration_in_progress',
    'a second migration cannot start while one is in progress');
  registry.record({ service: 'email_routing', state: 'failed', detail: { code: 'mx_not_ready' } });
  await refuse(Promise.resolve().then(() => registry.record({ service: 'domain', state: 'live' })),
    'promotion_required', 'record cannot jump a service to live');

  registry.begin({ service: 'domain' });
  registry.record({ service: 'domain', state: 'applied' });
  const local = await registry.promote({ service: 'domain', review });
  check('a local contract proof cannot promote the domain adapter',
    local.promoted === false && local.reason === 'source_not_live');
  observation = { ...observation, liveProvider: true };
  const live = await registry.promote({ service: 'domain', review });
  check('owner-consented provider evidence bound to the applied receipt promotes exactly one service',
    live.promoted === true && live.state === 'live' &&
    registry.status('email_routing').state === 'failed' &&
    registry.status('previews').state === 'not_started');
}

// -------------------------------------------- publication promotion provenance
phase('publication promotion: the deployed head comes from the applied receipt');
{
  const HEAD = '4'.repeat(40);
  const review = await buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME,
    paths: ['public/index.html'], pathRules: [{ from: '/old', to: '/new' }],
    wwwMode: 'none', redirectConsent: true
  });
  const receipt = {
    number: 7, url: 'https://github.com/tester/esp-willow/pull/7', merged: false,
    files: ['public/_redirects'], headSha: HEAD, baseCommitSha: BASE
  };
  const activation = {
    status: 'applied', service: 'redirects', jobId: review.site.jobId,
    reviewDigest: review.reviewDigest, receipt
  };
  const evidence = {
    v: 1, service: 'redirects', jobId: JOB, githubUserId: GITHUB_USER,
    cloudflareAccountId: ACCOUNT, liveProvider: true, source: 'owner-live',
    consented: {
      ownerAccepted: true, consentId: 'consent-2026-12-09', consentedAt: now() - 600
    },
    observedAt: now() - 60, reviewDigest: review.reviewDigest,
    receiptDigest: digestOf(receipt),
    claims: ['files_published', 'redirect_301', 'served_commit_match'],
    correlation: {
      files: review.publication.files.map(file => ({ path: file.path, sha256: file.sha256 })),
      publishedHeadSha: HEAD, deployedCommitSha: HEAD,
      pagesProjectId: PROJECT_ID, pagesProjectName: PROJECT,
      deploymentOrigin: 'https://' + PROJECT + '.pages.dev',
      path: '/old', status: 301, location: 'https://' + HOSTNAME + '/new',
      externalTarget: false
    }
  };
  const promotionIdentity = { service: evidence.service, jobId: JOB, githubUserId: GITHUB_USER,
    cloudflareAccountId: ACCOUNT, reviewDigest: review.reviewDigest };
  const trusted = observed => createMigrationRegistry({
    states: { redirects: 'applied' },
    readActivation: async () => activation,
    readConsent: async () => ({ ...promotionIdentity, ...evidence.consented }),
    readObservation: async () => ({
      ...promotionIdentity, receiptDigest: evidence.receiptDigest,
      liveProvider: true, observedAt: evidence.observedAt, claims: evidence.claims,
      correlation: observed
    })
  });
  const promoted = await trusted(evidence.correlation).promote({ service: 'redirects', review });
  check('a publication promotes from the applied receipt without a caller-supplied head',
    promoted.promoted === true, (promoted.verdict?.problems ?? []).join(', '));

  const refused = await trusted({ ...evidence.correlation, publishedHeadSha: '6'.repeat(40) })
    .promote({ service: 'redirects', review });
  check('an observation naming another head than the stored receipt is refused',
    refused.promoted === false, refused.reason);
}

console.log('\nWS8 existing toolkit adapter demonstration: ' +
  record.passed + ' passed, ' + record.failed + ' failed');
if (record.failed > 0) process.exitCode = 1;
