import test from 'node:test';
import assert from 'node:assert/strict';
import { createFormsAdapter } from '../../onboarding/ws7-forms/adapter.mjs';
import { buildFormsAdapterReview, formsReviewDigest } from '../../onboarding/ws7-forms/review.mjs';
import {
  contactSiteFiles,
  createFakeProvider,
  createMemoryReceiptStore,
  createMemoryRevocationStore,
  reviewInput
} from './support.mjs';

function setup(options = {}) {
  const review = options.review ?? buildFormsAdapterReview(reviewInput());
  const provider = options.provider ?? createFakeProvider();
  const receipts = options.receipts ?? createMemoryReceiptStore();
  const revocations = options.revocations ?? createMemoryRevocationStore();
  const adapter = createFormsAdapter({ provider, receipts, revocations });
  return { review, provider, receipts, revocations, adapter };
}

test('one activation performs each approved write once, in order, and records receipts', async () => {
  const { review, provider, receipts, adapter } = setup();
  const result = await adapter.apply({ review, costPrivacyRow: review.costPrivacy.row });

  assert.equal(result.kind, 'forms-activation');
  assert.equal(result.alreadyComplete, false);
  assert.deepEqual(result.dispatched, [
    'turnstile_widget', 'customer_d1', 'customer_schema', 'turnstile_secret',
    'form_worker', 'worker_subdomain', 'worker_schedule'
  ]);
  assert.equal(result.receipt.workerUrl, 'https://esp-willow-site-form.acct.workers.dev');
  assert.equal(result.receipt.widgetSitekey, '0x4AAAAAAAtestkey');
  assert.equal(result.receipt.databaseId, '11111111-2222-3333-4444-555555555555');
  assert.equal(result.receipt.schemaApplied, true);
  assert.equal(result.receipt.workerDeployed, true);
  assert.equal(result.receipt.workerSubdomainEnabled, true);
  assert.equal(result.receipt.workerScheduleSet, true);
  assert.equal(result.workingForm, false, 'the site still needs the reviewed pull request');
  assert.equal(result.siteConnectionPending, true);
  assert.equal(result.availability, 'not_available');
  assert.equal(result.promotion.available, false);
  assert.equal(result.promotion.reason, 'live_provider_evidence_required');
  assert.deepEqual(provider.calls.map(call => call.step), [
    'turnstile_widget', 'customer_d1', 'customer_schema', 'turnstile_secret',
    'form_worker', 'read_subdomain', 'worker_subdomain', 'worker_schedule'
  ]);
  assert.equal(JSON.stringify(result).includes('0x4AAAAAAA-test-secret'), false);
  assert.equal(JSON.stringify(receipts.value).includes('0x4AAAAAAA-test-secret'), false);

  const connection = await adapter.connect({ review, receipt: result.receipt, files: contactSiteFiles() });
  assert.equal(connection.added, false);
  assert.equal(connection.target.path, review.connection.path);
  assert.match(connection.html, /action="https:\/\/esp-willow-site-form\.acct\.workers\.dev\/submit"/);
  assert.match(connection.summary[0], /existing contact form/);
  await assert.rejects(adapter.connect({ review, receipt: result.receipt, files: [] }),
    /forms_connection_changed|page_body_missing/);
});

test('a repeated apply is a no-op: the same receipts answer without provider calls', async () => {
  const { review, provider, adapter } = setup();
  const first = await adapter.apply({ review, costPrivacyRow: review.costPrivacy.row });
  const calls = provider.calls.length;
  const second = await adapter.apply({ review, costPrivacyRow: review.costPrivacy.row });
  assert.equal(second.alreadyComplete, true);
  assert.deepEqual(second.dispatched, []);
  assert.equal(provider.calls.length, calls, 'no provider call on a repeat');
  assert.deepEqual(second.receipt, first.receipt);
});

test('a failed step resumes from its receipts without recreating the widget or database', async () => {
  const provider = createFakeProvider();
  provider.failOnce('form_worker');
  const { review, receipts, adapter } = setup({ provider });

  await assert.rejects(adapter.apply({ review, costPrivacyRow: review.costPrivacy.row }),
    error => error.code === 'provider_temporarily_unavailable');
  assert.equal(receipts.value.widgetSitekey, '0x4AAAAAAAtestkey');
  assert.equal(receipts.value.databaseId, '11111111-2222-3333-4444-555555555555');
  assert.equal(receipts.value.schemaApplied, true);
  assert.notEqual(receipts.value.workerDeployed, true);

  const resumed = await adapter.apply({ review, costPrivacyRow: review.costPrivacy.row });
  assert.equal(resumed.alreadyComplete, false);
  assert.deepEqual(resumed.dispatched, [
    'turnstile_secret', 'form_worker', 'worker_subdomain', 'worker_schedule'
  ]);
  assert.deepEqual(provider.calls.map(call => call.step), [
    'turnstile_widget', 'customer_d1', 'customer_schema', 'turnstile_secret',
    'form_worker', 'turnstile_secret', 'form_worker', 'read_subdomain',
    'worker_subdomain', 'worker_schedule'
  ]);
  assert.equal(provider.calls.filter(call => call.step === 'turnstile_widget').length, 1);
  assert.equal(provider.calls.filter(call => call.step === 'customer_d1').length, 1);
  assert.equal(provider.calls.filter(call => call.step === 'customer_schema').length, 1);
});

test('a changed review, changed consent, changed gate or missing provider method is refused before writing', async () => {
  {
    const { review, provider, adapter } = setup();
    const changed = JSON.parse(JSON.stringify(review));
    changed.steps[0].body.mode = 'invisible';
    await assert.rejects(adapter.apply({ review: changed, costPrivacyRow: review.costPrivacy.row }),
      /forms_review_changed/);
    assert.equal(provider.calls.length, 0);
  }
  {
    const { review, provider, adapter } = setup();
    const row = { ...review.costPrivacy.row, approval_digest: 'f'.repeat(64) };
    await assert.rejects(adapter.apply({ review, costPrivacyRow: row }),
      error => /cost_privacy|forms_consent/.test(error.code));
    assert.equal(provider.calls.length, 0);
  }
  {
    const { review, provider, receipts, adapter } = setup();
    await receipts.record({ gateApprovalId: 'other_gate_approval_1' });
    await assert.rejects(adapter.apply({ review, costPrivacyRow: review.costPrivacy.row }),
      /forms_gate_changed_reconcile/);
    assert.equal(provider.calls.length, 0);
  }
  {
    const review = buildFormsAdapterReview(reviewInput());
    const provider = createFakeProvider();
    delete provider.createCustomerD1;
    assert.throws(() => createFormsAdapter({
      provider, receipts: createMemoryReceiptStore(), revocations: createMemoryRevocationStore()
    }), /forms_provider_unsupported/);
  }
});

test('consent digest is bound to the exact review', async () => {
  const review = buildFormsAdapterReview(reviewInput());
  const changed = JSON.parse(JSON.stringify(review));
  changed.consent.maxSubmissionsPerDay = 999;
  assert.notEqual(formsReviewDigest(changed), review.reviewDigest);
  const adapter = createFormsAdapter({
    provider: createFakeProvider(),
    receipts: createMemoryReceiptStore()
  });
  await assert.rejects(adapter.apply({ review: changed, costPrivacyRow: review.costPrivacy.row }),
    /forms_review_changed/);
});

test('revocation deletes only what the run created and retains customer data without an acknowledgement', async () => {
  const { review, provider, adapter, revocations } = setup();
  const activated = await adapter.apply({ review, costPrivacyRow: review.costPrivacy.row });

  const revoked = await adapter.revoke({ review, receipt: activated.receipt });
  assert.equal(revoked.kind, 'forms-revocation');
  assert.deepEqual(revoked.deleted, ['worker', 'widget']);
  assert.deepEqual(revoked.retained.map(entry => entry.resourceKey), ['database']);
  assert.equal(revoked.dataRetained, true);
  assert.equal(revoked.dataDeleted, false);
  assert.equal(revoked.workerUrlRemoved, true);
  assert.equal(revoked.siteConnection, 'retained');
  assert.equal(provider.live.worker, false);
  assert.equal(provider.live.widget, false);
  assert.equal(provider.live.database, true, 'the customer database is retained');

  const calls = provider.calls.length;
  const again = await adapter.revoke({ review, receipt: activated.receipt });
  assert.equal(again.alreadyRevoked, true);
  assert.equal(provider.calls.length, calls, 'a repeated revoke performs no more deletes');
  assert.equal(revocations.value.revoked, true);

  // The owner changes their mind and later acknowledges deleting the retained submissions.
  const later = await adapter.revoke({ review, receipt: activated.receipt, deleteDataAcknowledgement: true });
  assert.equal(later.dataDeleted, true);
  assert.equal(later.dataRetained, false);
  assert.equal(provider.live.database, false);
  assert.equal(later.deleted.includes('database'), true);
});

test('an explicit data acknowledgement deletes the customer database too', async () => {
  const { review, provider, adapter } = setup();
  const activated = await adapter.apply({ review, costPrivacyRow: review.costPrivacy.row });
  const revoked = await adapter.revoke({
    review, receipt: activated.receipt, deleteDataAcknowledgement: true
  });
  assert.deepEqual(revoked.deleted, ['worker', 'widget', 'database']);
  assert.equal(revoked.dataDeleted, true);
  assert.equal(revoked.dataRetained, false);
  assert.equal(provider.live.database, false);
});

test('revocation refuses a receipt from another gate and never rewrites the site change', async () => {
  const { review, adapter } = setup();
  const activated = await adapter.apply({ review, costPrivacyRow: review.costPrivacy.row });
  await assert.rejects(adapter.revoke({
    review, receipt: { ...activated.receipt, gateApprovalId: 'other_gate_approval_1' }
  }), /forms_gate_changed_reconcile/);
  await assert.rejects(adapter.revoke({
    review, receipt: { ...activated.receipt, databaseId: null }
  }), /forms_receipt_incomplete/);
});
