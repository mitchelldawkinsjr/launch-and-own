import test from 'node:test';
import assert from 'node:assert/strict';
import { createFormsAdapter } from '../../onboarding/ws7-forms/adapter.mjs';
import { buildFormsAdapterReview, formsReviewDigest } from '../../onboarding/ws7-forms/review.mjs';
import { buildFormsRemovalAuthorization } from '../../onboarding/ws7-forms/removal.mjs';
import {
  AUTHORIZATION_ID,
  REMOVAL_ID,
  approvedCostPrivacyRow,
  contactSiteFiles,
  createAuthorizationHarness,
  createCloudflareRevocationHarness,
  createFakeProvider,
  createMemoryReceiptStore,
  createMemoryRevocationStore,
  reviewInput
} from './support.mjs';

function setup({ provider, receipts, revocations, authorization, cloudflare: providedCloudflare } = {}) {
  const review = provider?.review ?? authorization?.review ?? buildFormsAdapterReview(reviewInput());
  const costPrivacyRow = authorization?.costPrivacyRow ?? approvedCostPrivacyRow(review);
  const harness = authorization?.harness ??
    createAuthorizationHarness({ review, costPrivacyRow });
  const receiptStore = receipts ?? createMemoryReceiptStore();
  const revocationStore = revocations ?? createMemoryRevocationStore();
  const cloudflare = providedCloudflare ?? createCloudflareRevocationHarness();
  const adapter = createFormsAdapter({
    provider: provider ?? createFakeProvider(),
    receipts: receiptStore,
    revocations: revocationStore,
    authorizations: harness.authorizations,
    revocationProvider: cloudflare.provider
  });
  return {
    review, harness, costPrivacyRow, receipts: receiptStore,
    revocations: revocationStore, cloudflare, adapter
  };
}

const now = () => Math.floor(Date.now() / 1000);

test('activation consumes the stored approval once through the shared contract and records every step', async () => {
  const { review, harness, receipts, adapter } = setup();
  const result = await adapter.apply({ review, authorizationId: AUTHORIZATION_ID });

  assert.equal(result.kind, 'forms-activation');
  assert.equal(result.alreadyComplete, false);
  assert.deepEqual(result.dispatched, [
    'turnstile_widget', 'customer_d1', 'customer_schema', 'turnstile_secret',
    'form_worker', 'worker_subdomain', 'worker_schedule'
  ]);
  assert.equal(result.receipt.workerUrl, 'https://esp-willow-site-form.acct.workers.dev');
  assert.equal(result.receipt.widgetSitekey, '0x4AAAAAAAtestkey');
  assert.equal(result.receipt.databaseId, '11111111-2222-3333-4444-555555555555');
  assert.equal(result.workingForm, false, 'the site still needs the reviewed pull request');
  assert.equal(result.siteConnectionPending, true);
  assert.equal(result.availability, 'not_available');
  assert.equal(result.promotion.available, false);
  assert.equal(result.promotion.reason, 'live_provider_evidence_required');
  assert.equal(harness.state.status, 'applied', 'the shared approval was claimed and finished');
  assert.equal(JSON.stringify(result).includes('0x4AAAAAAA-test-secret'), false);
  assert.equal(JSON.stringify(receipts.value).includes('0x4AAAAAAA-test-secret'), false);

  const connection = await adapter.connect({ review, files: contactSiteFiles() });
  assert.equal(connection.added, false);
  assert.equal(connection.target.path, review.connection.path);
  assert.match(connection.html, /action="https:\/\/esp-willow-site-form\.acct\.workers\.dev\/submit"/);
});

test('a repeat after an applied execution reports the receipts without another provider call', async () => {
  const { review, adapter, harness } = setup();
  await adapter.apply({ review, authorizationId: AUTHORIZATION_ID });
  const again = await adapter.apply({ review, authorizationId: AUTHORIZATION_ID });
  assert.equal(again.alreadyComplete, true);
  assert.deepEqual(again.dispatched, []);
  assert.equal(again.receipt.workerScheduleSet, true);
  assert.equal(harness.state.status, 'applied');

  const changed = JSON.parse(JSON.stringify(review));
  changed.connection.note = 'changed after the approval';
  changed.reviewDigest = formsReviewDigest(changed);
  await assert.rejects(adapter.apply({ review: changed, authorizationId: AUTHORIZATION_ID }),
    /forms_authorization_review_mismatch/);
});

test('the exact review and live site fence are required before any provider write', async () => {
  {
    const { review, adapter, harness } = setup();
    await assert.rejects(adapter.apply({ review, authorizationId: 'f'.repeat(32) }),
      /owned_approved_row_required|forms_authorization/);
    assert.equal(harness.state.status, 'approved');
  }
  {
    const { review, adapter } = setup();
    const changed = JSON.parse(JSON.stringify(review));
    changed.steps[0].body.mode = 'invisible';
    await assert.rejects(adapter.apply({ review: changed, authorizationId: AUTHORIZATION_ID }),
      /forms_review_changed/);
  }
  {
    const review = buildFormsAdapterReview(reviewInput());
    const costPrivacyRow = approvedCostPrivacyRow(review);
    const harness = createAuthorizationHarness({ review, costPrivacyRow });
    harness.liveSite.expectedCommitSha = 'b'.repeat(40);
    const cloudflare = createCloudflareRevocationHarness();
    const adapter = createFormsAdapter({
      provider: createFakeProvider(), receipts: createMemoryReceiptStore(),
      revocations: createMemoryRevocationStore(),
      authorizations: harness.authorizations, revocationProvider: cloudflare.provider
    });
    await assert.rejects(adapter.apply({ review, authorizationId: AUTHORIZATION_ID }),
      /forms_review_site_changed/);
  }
});

test('a provider success followed by a receipt failure is recorded failed, not silently retried', async () => {
  const provider = createFakeProvider();
  const receipts = createMemoryReceiptStore();
  receipts.failNextRecord('widgetSitekey');
  const cloudflare = createCloudflareRevocationHarness({ live: {
    worker: false, widget: true, database: false, schema: false,
    subdomain: false, workersSubdomain: 'acct'
  } });
  const { review, harness, adapter } = setup({ provider, receipts, cloudflare });

  await assert.rejects(adapter.apply({ review, authorizationId: AUTHORIZATION_ID }),
    /receipt_write_failed/);
  assert.equal(provider.live.widget, true, 'the provider side effect happened');
  assert.equal(receipts.value.widgetSitekey, undefined, 'the checkpoint did not record it');
  assert.equal(harness.state.status, 'failed', 'the unknown outcome is recorded by the shared consumer');

  await assert.rejects(adapter.apply({ review, authorizationId: AUTHORIZATION_ID }),
    /forms_reconcile_required/);
  assert.equal(provider.calls.filter(call => call.step === 'turnstile_widget').length, 1,
    'the existing widget is never created a second time');

  await assert.rejects(adapter.reconcileActivation({ review, authorizationId: AUTHORIZATION_ID }),
    /forms_reconcile_evidence_required/, 'a same-name widget is not execution evidence');
  harness.recordVerifiedProgress({ widgetSitekey: '0x4AAAAAAAtestkey' });
  const reconciled = await adapter.reconcileActivation({ review, authorizationId: AUTHORIZATION_ID });
  assert.equal(reconciled.reconciled, true);
  assert.equal(reconciled.recovered.widgetSitekey, '0x4AAAAAAAtestkey');
  assert.equal(receipts.value.widgetSitekey, '0x4AAAAAAAtestkey');
  assert.equal(provider.calls.filter(call => call.step === 'turnstile_widget').length, 1,
    'reconciliation performs no provider write');
  assert.equal(cloudflare.calls.filter(call => call.method === 'DELETE').length, 0,
    'observation is read-only');
});

test('a fresh approval resumes from reconciled receipts without recreating the widget', async () => {
  const provider = createFakeProvider();
  const receipts = createMemoryReceiptStore();
  receipts.failNextRecord('widgetSitekey');
  const cloudflare = createCloudflareRevocationHarness({ live: {
    worker: false, widget: true, database: false, schema: false,
    subdomain: false, workersSubdomain: 'acct'
  } });
  const first = setup({ provider, receipts, cloudflare });
  await assert.rejects(first.adapter.apply({ review: first.review, authorizationId: AUTHORIZATION_ID }),
    /receipt_write_failed/);
  const freshId = first.harness.reauthorize();
  await assert.rejects(first.adapter.apply({ review: first.review, authorizationId: freshId }),
    /forms_reconcile_required/);
  first.harness.recordVerifiedProgress({ widgetSitekey: '0x4AAAAAAAtestkey' });
  await first.adapter.reconcileActivation({ review: first.review, authorizationId: AUTHORIZATION_ID });

  assert.equal(first.harness.state.status, 'failed');
  const resumed = await first.adapter.apply({ review: first.review, authorizationId: freshId });
  assert.equal(resumed.alreadyComplete, false);
  assert.equal(provider.calls.filter(call => call.step === 'turnstile_widget').length, 1,
    'the reconciled widget is reused');
  assert.equal(provider.calls.filter(call => call.step === 'customer_d1').length, 1);
  assert.equal(resumed.receipt.widgetSitekey, '0x4AAAAAAAtestkey');
});

test('revocation requires an exact stored removal approval and retains customer data by default', async () => {
  const { review, harness, adapter, cloudflare } = setup();
  const activated = await adapter.apply({ review, authorizationId: AUTHORIZATION_ID });
  cloudflare.state.widgetPage = 2;

  const removal = buildFormsRemovalAuthorization({
    review, receipt: activated.receipt, dataDeletion: false,
    approvalId: REMOVAL_ID, issuedAt: now(), expiresAt: now() + 600
  });
  harness.storeRemoval(removal);
  const revoked = await adapter.revoke({ review, removalAuthorizationId: REMOVAL_ID });
  assert.deepEqual(revoked.deleted, ['worker', 'widget']);
  assert.deepEqual(revoked.retained.map(entry => entry.resourceKey), ['database']);
  assert.equal(revoked.dataRetained, true);
  assert.equal(revoked.dataDeleted, false);
  assert.equal(revoked.removalApprovalId, REMOVAL_ID);
  assert.equal(cloudflare.state.worker, false);
  assert.equal(cloudflare.state.widget, false);
  assert.ok(cloudflare.calls.some(call => call.path.includes('/challenges/widgets?page=2')));
  assert.equal(cloudflare.state.database, true);

  const calls = cloudflare.calls.length;
  const again = await adapter.revoke({ review, removalAuthorizationId: REMOVAL_ID });
  assert.equal(again.alreadyRevoked, true);
  assert.equal(cloudflare.calls.length, calls, 'a repeated revoke performs no more deletes');
});

test('an approved data-deletion consent deletes the customer database too', async () => {
  const { review, harness, adapter, cloudflare } = setup();
  const activated = await adapter.apply({ review, authorizationId: AUTHORIZATION_ID });
  const removal = buildFormsRemovalAuthorization({
    review, receipt: activated.receipt, dataDeletion: true,
    approvalId: REMOVAL_ID, issuedAt: now(), expiresAt: now() + 600
  });
  harness.storeRemoval(removal);
  const revoked = await adapter.revoke({ review, removalAuthorizationId: REMOVAL_ID });
  assert.deepEqual(revoked.deleted, ['worker', 'widget', 'database']);
  assert.equal(revoked.dataDeleted, true);
  assert.equal(revoked.dataRetained, false);
  assert.equal(cloudflare.state.database, false);
});

test('revocation refuses an unapproved removal, a changed receipt or a caller-supplied resource list', async () => {
  const { review, harness, adapter } = setup();
  const activated = await adapter.apply({ review, authorizationId: AUTHORIZATION_ID });

  await assert.rejects(adapter.revoke({ review, removalAuthorizationId: REMOVAL_ID }),
    /removal_authorization_consumed|forms_removal_authorization_required/);

  const removal = buildFormsRemovalAuthorization({
    review, receipt: activated.receipt, dataDeletion: true,
    approvalId: REMOVAL_ID, issuedAt: now(), expiresAt: now() + 600
  });
  const tampered = {
    ...removal,
    resources: removal.resources.map(item => item.resourceKey === 'database'
      ? { ...item, resourceId: '22222222-2222-4222-8222-222222222222' }
      : item)
  };
  harness.storeRemoval(tampered);
  await assert.rejects(adapter.revoke({ review, removalAuthorizationId: REMOVAL_ID }),
    /removal_approval_mismatch|removal_resources_changed/);

  const changedReceipt = { ...activated.receipt, databaseId: '33333333-3333-4333-8333-333333333333' };
  const fresh = buildFormsRemovalAuthorization({
    review, receipt: changedReceipt, dataDeletion: false,
    approvalId: 'b'.repeat(32), issuedAt: now(), expiresAt: now() + 600
  });
  harness.storeRemoval(fresh);
  await assert.rejects(adapter.revoke({ review, removalAuthorizationId: 'b'.repeat(32) }),
    /receipt_changed/);
});

test('a revoked activation cannot return a stale alreadyComplete result', async () => {
  const { review, harness, adapter } = setup();
  const activated = await adapter.apply({ review, authorizationId: AUTHORIZATION_ID });
  const removal = buildFormsRemovalAuthorization({
    review, receipt: activated.receipt, dataDeletion: false,
    approvalId: REMOVAL_ID, issuedAt: now(), expiresAt: now() + 600
  });
  harness.storeRemoval(removal);
  await adapter.revoke({ review, removalAuthorizationId: REMOVAL_ID });
  await assert.rejects(adapter.apply({ review, authorizationId: AUTHORIZATION_ID }),
    /forms_activation_revoked_requires_new_approval/);
});

test('revocation revalidates current authority before every deletion and fences stale connections', async () => {
  const cloudflare = createCloudflareRevocationHarness();
  let harness;
  const boundary = {
    ...cloudflare,
    provider: { ...cloudflare.provider, async deleteFormWorker(input) {
      const result = await cloudflare.provider.deleteFormWorker(input);
      harness.revokeRemoval();
      return result;
    } }
  };
  const fixture = setup({ cloudflare: boundary });
  harness = fixture.harness;
  const { review, adapter } = fixture;
  const activated = await adapter.apply({ review, authorizationId: AUTHORIZATION_ID });
  harness.storeRemoval(buildFormsRemovalAuthorization({
    review, receipt: activated.receipt, dataDeletion: true,
    approvalId: REMOVAL_ID, issuedAt: now(), expiresAt: now() + 600
  }));
  await assert.rejects(adapter.revoke({ review, removalAuthorizationId: REMOVAL_ID }),
    /forms_removal_authorization_changed/);
  assert.equal(fixture.revocations.value.workerDeleted, true);
  assert.equal(cloudflare.state.widget, true);
  assert.equal(cloudflare.state.database, true);
  await assert.rejects(adapter.connect({ review, files: contactSiteFiles() }),
    /forms_revocation_in_progress/);
});

test('a stored #89 approval with a different budget cannot authorize this review', async () => {
  const input = reviewInput();
  const different = buildFormsAdapterReview({
    ...input, consent: { ...input.consent, budgetPlanDigest: 'a'.repeat(64) }
  });
  const provider = createFakeProvider();
  const { review, adapter } = setup({ provider, authorization: {
    costPrivacyRow: approvedCostPrivacyRow(different)
  } });
  assert.equal(different.gate.approvalId, review.gate.approvalId);
  await assert.rejects(adapter.apply({ review, authorizationId: AUTHORIZATION_ID }),
    /forms_consent_changed/);
  assert.equal(provider.calls.length, 0);
});
