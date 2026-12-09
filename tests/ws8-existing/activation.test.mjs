import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertNoForbiddenProviderSurface,
  buildAnalyticsAdapterReview,
  buildDomainAdapterReview,
  buildEmailAdapterReview,
  buildExistingRemovalAuthorization,
  createAnalyticsAdapter,
  createDomainAdapter,
  createEmailAdapter,
  createExistingRemovalProvider
} from '../../onboarding/ws8-existing/index.mjs';
import {
  ACCOUNT, ANALYTICS_TAG, APPROVAL_ID, HOSTNAME, MAILBOX, OWNER, REMOVAL_ID,
  RESUME_ID, RULE_ID, SITE, ZONE,
  createApprovalHarness, createCloudflareHarness, createFakeExtensionProvider,
  createMemoryStore
} from './support.mjs';

const now = () => Math.floor(Date.now() / 1000);

function setup(kind) {
  const review = kind === 'domain'
    ? buildDomainAdapterReview({ owner: OWNER, site: SITE, hostname: HOSTNAME, domainConsent: true })
    : kind === 'email'
      ? buildEmailAdapterReview({
        owner: OWNER, site: SITE, hostname: HOSTNAME, mailbox: MAILBOX,
        zone: { id: ZONE, name: HOSTNAME }, domainConsent: true
      })
      : buildAnalyticsAdapterReview({
        owner: OWNER, site: SITE, analyticsConsent: true, privacyBeaconConsent: true
      });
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
  if (kind === 'email') provider.state.domains.set(HOSTNAME, { name: HOSTNAME, status: 'active' });
  const adapter = kind === 'domain'
    ? createDomainAdapter({ provider, store, authorizations: harness.authorizations, boundary: cloudflare.provider })
    : kind === 'email'
      ? createEmailAdapter({ provider, store, authorizations: harness.authorizations, boundary: cloudflare.provider })
      : createAnalyticsAdapter({ provider, store, authorizations: harness.authorizations, boundary: cloudflare.provider });
  return { review, provider, harness, store, cloudflare, adapter };
}

test('the removal boundary exposes no DNS, MX, nameserver, mailbox or Access write', async () => {
  const { provider } = createCloudflareHarness();
  assert.equal(assertNoForbiddenProviderSurface(provider), true);
  const names = Object.keys(provider);
  assert.equal(names.some(name => /dns|mx|nameserver|mailbox|access/i.test(name)), false);
  assert.throws(() => assertNoForbiddenProviderSurface({
    ...provider,
    writeDnsRecord: async () => ({ deleted: true })
  }), error => error.code === 'forbidden_provider_surface');
  await assert.rejects(createExistingRemovalProvider({ accountId: ACCOUNT, request: async () => ({
    success: true
  }) }).deletePagesDomain({ projectName: 'not-a-managed-project', hostname: HOSTNAME }),
  error => error.code === 'owned_project_required');
});

test('a domain attaches once, repeats from the receipt and revokes only the hostname', async () => {
  const { review, provider, harness, store, cloudflare, adapter } = setup('domain');
  const first = await adapter.apply({ review, authorizationId: APPROVAL_ID });
  assert.equal(first.kind, 'domain-activation');
  assert.equal(first.status, 'attached_active');
  assert.equal(first.hostname, HOSTNAME);
  assert.equal(first.dnsWritten, false);
  assert.equal(first.mxWritten, false);
  assert.equal(first.nameserverChanged, false);
  assert.equal(first.availability, 'not_available');
  assert.equal(first.promotion.available, false);
  assert.equal(harness.status, 'applied');
  assert.equal(store.value.status, 'applied');
  assert.equal(provider.state.domains.get(HOSTNAME).status, 'active');

  const calls = provider.calls.length;
  const repeat = await adapter.apply({ review, authorizationId: APPROVAL_ID });
  assert.equal(repeat.alreadyComplete, true);
  assert.equal(provider.calls.length, calls, 'a repeat makes no provider call');

  const removal = buildExistingRemovalAuthorization({
    service: 'domain',
    review,
    receipt: store.value.receipt,
    resources: [{
      resourceKey: 'pages_domain',
      providerName: HOSTNAME,
      providerId: review.site.pagesProjectId
    }],
    approvalId: REMOVAL_ID,
    issuedAt: now(),
    expiresAt: now() + 600
  });
  harness.grantRemoval(removal);
  const revoked = await adapter.revoke({ review, removalAuthorizationId: REMOVAL_ID });
  assert.equal(revoked.kind, 'domain-revocation');
  assert.equal(revoked.detached, true);
  assert.equal(revoked.dnsDeleted, false);
  assert.equal(revoked.zoneDeleted, false);
  assert.equal(revoked.siteRetained, true);
  assert.equal(cloudflare.state.domain, null);
  assert.deepEqual(cloudflare.calls.filter(call => call.method === 'DELETE'), [{
    method: 'DELETE',
    path: '/accounts/' + ACCOUNT + '/pages/projects/esp-willow-site/domains/' + HOSTNAME
  }]);
  assert.equal(cloudflare.calls.some(call => /dns|mx|nameserver/i.test(call.path)), false);

  const callsAfter = cloudflare.calls.length;
  const again = await adapter.revoke({ review, removalAuthorizationId: REMOVAL_ID });
  assert.equal(again.alreadyRevoked, true);
  assert.equal(cloudflare.calls.length, callsAfter);
});

test('a tampered removal envelope is refused before a destructive call', async () => {
  const { review, harness, store, cloudflare, adapter } = setup('domain');
  await adapter.apply({ review, authorizationId: APPROVAL_ID });
  const removal = buildExistingRemovalAuthorization({
    service: 'domain', review, receipt: store.value.receipt,
    resources: [{ resourceKey: 'pages_domain', providerName: HOSTNAME,
      providerId: review.site.pagesProjectId }],
    approvalId: REMOVAL_ID, issuedAt: now(), expiresAt: now() + 600
  });
  const tampered = { ...removal, expiresAt: now() + 7200 };
  harness.grantRemoval(tampered);
  await assert.rejects(adapter.revoke({ review, removalAuthorizationId: REMOVAL_ID }),
    error => error.code === 'removal_authorization_changed');
  const wrong = buildExistingRemovalAuthorization({
    service: 'domain', review, receipt: store.value.receipt,
    resources: [{ resourceKey: 'pages_domain', providerName: 'other.example',
      providerId: review.site.pagesProjectId }],
    approvalId: REMOVAL_ID, issuedAt: now(), expiresAt: now() + 600
  });
  harness.grantRemoval(wrong);
  await assert.rejects(adapter.revoke({ review, removalAuthorizationId: REMOVAL_ID }),
    error => error.code === 'removal_resources_changed');
  assert.equal(cloudflare.calls.some(call => call.method === 'DELETE'), false,
    'no destructive call ran');
  assert.equal(cloudflare.state.domain !== null, true);
});

test('a provider failure is recorded failed, needs verified recovery, then resumes under a new approval', async () => {
  const { review, provider, harness, store, adapter } = setup('domain');
  const original = provider.attachPagesDomain;
  provider.attachPagesDomain = async () => {
    throw Object.assign(new Error('temporarily unavailable'), {
      code: 'provider_temporarily_unavailable'
    });
  };
  await assert.rejects(adapter.apply({ review, authorizationId: APPROVAL_ID }),
    error => error.code === 'provider_temporarily_unavailable');
  assert.equal(store.value.status, 'failed');
  assert.equal(harness.status, 'failed');

  await assert.rejects(adapter.apply({ review, authorizationId: APPROVAL_ID }),
    error => error.code === 'reconcile_required');
  const resumedId = harness.reauthorize(RESUME_ID);
  await assert.rejects(adapter.apply({
    review, authorizationId: resumedId, resumesAuthorizationId: APPROVAL_ID
  }), error => error.code === 'verified_recovery_evidence_required');

  provider.attachPagesDomain = original;
  harness.recordVerifiedProgress({}, APPROVAL_ID);
  const resumed = await adapter.apply({
    review, authorizationId: resumedId, resumesAuthorizationId: APPROVAL_ID
  });
  assert.equal(resumed.status, 'attached_active');
  assert.equal(resumed.alreadyComplete, false);
  assert.equal(store.value.status, 'applied');
  assert.equal(store.value.resumesAuthorizationId, APPROVAL_ID,
    'the lifecycle record keeps the attempt it recovered from');
});

test('an apply left applying by a crash is recoverable only with verified progress', async () => {
  const { review, harness } = setup('domain');
  const store = createMemoryStore();
  // Simulate a process that recorded `applying` and died before any outcome.
  await store.record({
    service: review.service, jobId: review.site.jobId, status: 'applying',
    authorizationId: APPROVAL_ID, reviewDigest: review.reviewDigest
  });
  const cloudflare = createCloudflareHarness();
  const adapter = createDomainAdapter({
    provider: createFakeExtensionProvider(), store,
    authorizations: harness.authorizations, boundary: cloudflare.provider
  });
  await assert.rejects(adapter.reconcile({ review, authorizationId: APPROVAL_ID }),
    error => error.code === 'reconcile_evidence_required');
  assert.equal(cloudflare.calls.length, 0, 'no provider call without verified progress');

  harness.recordVerifiedProgress({}, APPROVAL_ID);
  const recovered = await adapter.reconcile({ review, authorizationId: APPROVAL_ID });
  assert.equal(recovered.status, 'attached_active');
  assert.equal(store.value.status, 'applied');
  assert.equal(store.value.reconciled, true);
});

test('email and analytics repeat from the receipt and resume only under a new verified approval', async () => {
  for (const kind of ['email', 'analytics']) {
    const applied = setup(kind);
    const first = await applied.adapter.apply({
      review: applied.review, authorizationId: APPROVAL_ID
    });
    assert.equal(first.alreadyComplete, false, kind);
    const before = applied.provider.calls.length;
    const repeat = await applied.adapter.apply({
      review: applied.review, authorizationId: APPROVAL_ID
    });
    assert.equal(repeat.alreadyComplete, true, kind);
    assert.equal(applied.provider.calls.length, before, kind + ' repeat makes no provider call');

    const resumed = setup(kind);
    const transient = async () => {
      throw Object.assign(new Error('temporarily unavailable'), {
        code: 'provider_temporarily_unavailable'
      });
    };
    const original = kind === 'email'
      ? resumed.provider.createEmailRoutingRule
      : resumed.provider.enablePagesAnalytics;
    if (kind === 'email') resumed.provider.createEmailRoutingRule = transient;
    else resumed.provider.enablePagesAnalytics = transient;

    await assert.rejects(resumed.adapter.apply({
      review: resumed.review, authorizationId: APPROVAL_ID
    }), error => error.code === 'provider_temporarily_unavailable');
    assert.equal(resumed.store.value.status, 'failed', kind);
    await assert.rejects(resumed.adapter.apply({
      review: resumed.review, authorizationId: APPROVAL_ID
    }), error => error.code === 'reconcile_required');

    const newId = resumed.harness.reauthorize(RESUME_ID);
    await assert.rejects(resumed.adapter.apply({
      review: resumed.review, authorizationId: newId, resumesAuthorizationId: APPROVAL_ID
    }), error => error.code === 'verified_recovery_evidence_required');

    if (kind === 'email') resumed.provider.createEmailRoutingRule = original;
    else resumed.provider.enablePagesAnalytics = original;
    resumed.harness.recordVerifiedProgress({}, APPROVAL_ID);
    const ok = await resumed.adapter.apply({
      review: resumed.review, authorizationId: newId, resumesAuthorizationId: APPROVAL_ID
    });
    assert.equal(ok.alreadyComplete, false, kind);
    assert.equal(resumed.store.value.status, 'applied', kind);
    assert.equal(resumed.store.value.resumesAuthorizationId, APPROVAL_ID,
      kind + ' keeps resume lineage');
  }
});

test('reconciliation adopts a provider resource only with verified execution progress', async () => {
  const { review, provider, harness, store, cloudflare, adapter } = setup('domain');
  provider.attachPagesDomain = async () => {
    throw Object.assign(new Error('lost response'), { code: 'provider_temporarily_unavailable' });
  };
  await assert.rejects(adapter.apply({ review, authorizationId: APPROVAL_ID }),
    error => error.code === 'provider_temporarily_unavailable');
  // The provider side effect happened; the response did not.
  provider.state.domains.set(HOSTNAME, { name: HOSTNAME, status: 'active' });

  await assert.rejects(adapter.reconcile({ review, authorizationId: APPROVAL_ID }),
    error => error.code === 'reconcile_evidence_required');
  harness.recordVerifiedProgress({}, APPROVAL_ID);
  const reconciled = await adapter.reconcile({ review, authorizationId: APPROVAL_ID });
  assert.equal(reconciled.status, 'attached_active');
  assert.equal(store.value.reconciled, true);
  assert.equal(cloudflare.calls.length > 0, true);
  assert.equal(cloudflare.calls.every(call => call.method === 'GET'), true,
    'reconciliation reads the provider, never writes it');

  const calls = provider.calls.length;
  const repeat = await adapter.apply({ review, authorizationId: APPROVAL_ID });
  assert.equal(repeat.alreadyComplete, true);
  assert.equal(provider.calls.length, calls);
});

test('a changed live site or revoked authorization never reaches a provider write', async () => {
  const { review, harness, provider, store, adapter } = setup('domain');
  harness.liveSite.expectedCommitSha = 'b'.repeat(40);
  await assert.rejects(adapter.apply({ review, authorizationId: APPROVAL_ID }),
    error => error.code === 'review_site_changed');
  assert.equal(provider.calls.filter(call => call.step === 'attach_domain').length, 0);
  assert.equal(store.value.status, 'refused');

  harness.liveSite.expectedCommitSha = review.site.baseCommitSha;
  const fresh = createApprovalHarness({ review });
  const retryStore = createMemoryStore();
  const adapter2 = createDomainAdapter({
    provider, store: retryStore, authorizations: fresh.authorizations,
    boundary: createCloudflareHarness().provider
  });
  fresh.setAuthorization(false);
  await assert.rejects(adapter2.apply({ review, authorizationId: APPROVAL_ID }),
    error => error.code === 'authorization_changed');
  assert.equal(provider.calls.filter(call => call.step === 'attach_domain').length, 0);
});

test('email records the fixed rule, keeps MX and the mailbox, and revokes only the rule', async () => {
  const { review, provider, harness, store, cloudflare, adapter } = setup('email');
  const applied = await adapter.apply({ review, authorizationId: APPROVAL_ID });
  assert.equal(applied.kind, 'email-activation');
  assert.equal(applied.alias, 'contact@' + HOSTNAME);
  assert.equal(applied.mailbox, MAILBOX);
  assert.equal(applied.zoneId, ZONE);
  assert.equal(applied.sendingMailbox, false);
  assert.equal(applied.mailboxHosting, false);
  assert.equal(applied.delivery.claimed, false);
  assert.equal(applied.delivery.verified, false);
  assert.equal(applied.mxWritten, false);
  assert.equal(applied.routingEnabledByAdapter, false);
  assert.equal(provider.state.rule.actions[0].value[0], MAILBOX);

  // The observe/delete boundary is a separate provider surface.
  cloudflare.state.rule = provider.state.rule;
  const observed = await adapter.apply({ review, authorizationId: APPROVAL_ID });
  assert.equal(observed.alreadyComplete, true);

  const receipt = { ...store.value.receipt, ruleId: RULE_ID };
  const removal = buildExistingRemovalAuthorization({
    service: 'email_routing', review, receipt,
    resources: [{ resourceKey: 'email_rule', providerName: 'contact@' + HOSTNAME, providerId: RULE_ID }],
    approvalId: REMOVAL_ID, issuedAt: now(), expiresAt: now() + 600
  });
  harness.grantRemoval(removal);
  const revoked = await adapter.revoke({ review, removalAuthorizationId: REMOVAL_ID });
  assert.equal(revoked.kind, 'email-revocation');
  assert.equal(revoked.ruleDeleted, true);
  assert.equal(revoked.mxWritten, false);
  assert.equal(revoked.routingDisabled, false);
  assert.equal(revoked.mailboxDeleted, false);
  assert.equal(revoked.deliveryClaimed, false);
  assert.equal(cloudflare.state.rule, null);
  assert.deepEqual(cloudflare.calls.filter(call => call.method === 'DELETE').map(call => call.path),
    ['/zones/' + ZONE + '/email/routing/rules/' + RULE_ID]);
});

test('email refuses when the destination is not verified or the MX set is incomplete', async () => {
  const { review, provider, adapter } = setup('email');
  provider.state.destinationVerified = false;
  await assert.rejects(adapter.apply({ review, authorizationId: APPROVAL_ID }),
    error => error.code === 'verified_existing_destination_required');
  assert.equal(provider.calls.some(call => call.step === 'create_rule'), false);

  const second = setup('email');
  second.provider.state.mx = second.provider.state.mx.slice(0, 2);
  await assert.rejects(second.adapter.apply({ review: second.review, authorizationId: APPROVAL_ID }),
    error => error.code === 'email_hostname_mx_not_ready');
  assert.equal(second.provider.calls.some(call => call.step === 'create_rule'), false);
});

test('email refuses a replacement zone before the shared consumer can create a rule', async () => {
  const { review, provider, adapter, store } = setup('email');
  provider.state.zoneId = '9'.repeat(32);
  await assert.rejects(adapter.apply({ review, authorizationId: APPROVAL_ID }),
    error => error.code === 'email_zone_changed');
  assert.equal(provider.calls.some(call => call.step === 'read_zone'), true);
  assert.equal(provider.calls.some(call => call.step === 'create_rule'), false);
  assert.equal(provider.state.rule, null);
  assert.equal(store.value.status, 'refused');
});

test('analytics registers a site, claims no beacon, and revokes collection only', async () => {
  const { review, harness, provider, store, cloudflare, adapter } = setup('analytics');
  const applied = await adapter.apply({ review, authorizationId: APPROVAL_ID });
  assert.equal(applied.kind, 'analytics-activation');
  assert.equal(applied.siteTag, ANALYTICS_TAG);
  assert.equal(applied.beaconVerified, false);
  assert.deepEqual(applied.metrics, { status: 'not_queried', visitors: null, pageviews: null });
  assert.equal(applied.availability, 'not_available');
  assert.equal(JSON.stringify(applied).includes('d'.repeat(32)), false,
    'the analytics token never leaves the provider call');
  assert.equal(provider.calls.some(call => call.step === 'enable_beacon'), true);

  const removal = buildExistingRemovalAuthorization({
    service: 'analytics', review, receipt: store.value.receipt,
    resources: [{ resourceKey: 'analytics_site', providerName: review.hostname,
      providerId: ANALYTICS_TAG }],
    approvalId: REMOVAL_ID, issuedAt: now(), expiresAt: now() + 600
  });
  harness.grantRemoval(removal);
  const revoked = await adapter.revoke({ review, removalAuthorizationId: REMOVAL_ID });
  assert.equal(revoked.kind, 'analytics-revocation');
  assert.equal(revoked.collectionStopped, true);
  assert.equal(revoked.historicalDataRetained, true);
  assert.equal(revoked.beaconChanged, false);
  assert.equal(cloudflare.state.rum, null);
});

test('email and analytics reconcile from an observed resource after a lost response', async () => {
  const email = setup('email');
  const originalCreate = email.provider.createEmailRoutingRule;
  email.provider.createEmailRoutingRule = async (_zone, rule) => {
    email.provider.state.rule = {
      id: RULE_ID, enabled: true, zone: { tag: ZONE },
      matchers: rule.matchers, actions: rule.actions
    };
    throw Object.assign(new Error('lost'), { code: 'provider_temporarily_unavailable' });
  };
  await assert.rejects(email.adapter.apply({ review: email.review, authorizationId: APPROVAL_ID }),
    error => error.code === 'provider_temporarily_unavailable');
  email.cloudflare.state.rule = email.provider.state.rule;
  email.provider.createEmailRoutingRule = originalCreate;
  await assert.rejects(email.adapter.reconcile({
    review: email.review, authorizationId: APPROVAL_ID
  }), error => error.code === 'reconcile_evidence_required');
  email.harness.recordVerifiedProgress({}, APPROVAL_ID);
  const emailReceipt = await email.adapter.reconcile({
    review: email.review, authorizationId: APPROVAL_ID
  });
  assert.equal(emailReceipt.ruleId, RULE_ID);
  assert.equal(email.store.value.reconciled, true);

  const analytics = setup('analytics');
  const originalEnable = analytics.provider.enablePagesAnalytics;
  analytics.provider.enablePagesAnalytics = async () => {
    throw Object.assign(new Error('lost'), { code: 'provider_temporarily_unavailable' });
  };
  await assert.rejects(analytics.adapter.apply({
    review: analytics.review, authorizationId: APPROVAL_ID
  }), error => error.code === 'provider_temporarily_unavailable');
  analytics.provider.enablePagesAnalytics = originalEnable;
  analytics.harness.recordVerifiedProgress({}, APPROVAL_ID);
  await assert.rejects(analytics.adapter.reconcile({
    review: analytics.review, authorizationId: APPROVAL_ID
  }), error => error.code === 'analytics_pages_beacon_unverified');
  analytics.cloudflare.state.analyticsTag = ANALYTICS_TAG;
  const analyticsReceipt = await analytics.adapter.reconcile({
    review: analytics.review, authorizationId: APPROVAL_ID
  });
  assert.equal(analyticsReceipt.siteTag, ANALYTICS_TAG);
  assert.equal(analyticsReceipt.beaconVerified, false);
});

test('a revoked activation cannot replay as complete', async () => {
  const { review, harness, store, cloudflare, adapter } = setup('domain');
  await adapter.apply({ review, authorizationId: APPROVAL_ID });
  const removal = buildExistingRemovalAuthorization({
    service: 'domain', review, receipt: store.value.receipt,
    resources: [{ resourceKey: 'pages_domain', providerName: HOSTNAME,
      providerId: review.site.pagesProjectId }],
    approvalId: REMOVAL_ID, issuedAt: now(), expiresAt: now() + 600
  });
  harness.grantRemoval(removal);
  await adapter.revoke({ review, removalAuthorizationId: REMOVAL_ID });
  await assert.rejects(adapter.apply({ review, authorizationId: APPROVAL_ID }),
    error => error.code === 'activation_withdrawn_requires_new_review');
  assert.equal(cloudflare.state.domain, null);
});
