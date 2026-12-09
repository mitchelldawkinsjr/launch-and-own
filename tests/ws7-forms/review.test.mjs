import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CUSTOMER_FORM_WORKER_SOURCE } from '../../pipeline/customer-form-worker-source.mjs';
import {
  assertFormsReviewUnchanged,
  buildFormsAdapterReview,
  formsReviewDigest
} from '../../onboarding/ws7-forms/review.mjs';
import { FORMS_STEP_KEYS } from '../../onboarding/ws7-forms/mutations.mjs';
import {
  ACCOUNT,
  CONSENT,
  FORMS_DIGEST,
  HOST,
  PROJECT,
  SITEKEY,
  TURNSTILE_SECRET,
  noFormSiteFiles,
  reviewInput
} from './support.mjs';

test('the review lists the seven exact Cloudflare writes and binds the stored consent', () => {
  const review = buildFormsAdapterReview(reviewInput());
  assert.equal(review.kind, 'launch-and-own-forms-adapter-review');
  assert.equal(review.site.hostname, HOST);
  assert.equal(review.connection.mode, 'existing');
  assert.equal(review.connection.path, 'index.html');
  assert.deepEqual(review.steps.map(step => step.step), [...FORMS_STEP_KEYS]);

  const widget = review.steps.find(step => step.step === 'turnstile_widget');
  assert.equal(widget.method, 'POST');
  assert.equal(widget.path, '/accounts/' + ACCOUNT + '/challenges/widgets');
  assert.deepEqual(widget.body, { name: 'launch-and-own-form-' + PROJECT, domains: [HOST], mode: 'managed' });

  const database = review.steps.find(step => step.step === 'customer_d1');
  assert.deepEqual(database.body, { name: PROJECT + '-forms' });

  const schema = review.steps.find(step => step.step === 'customer_schema');
  assert.match(schema.body.sql, /CREATE TABLE IF NOT EXISTS contact_submissions/);
  assert.match(schema.body.sql, /turnstile_token_uses/);

  const worker = review.steps.find(step => step.step === 'form_worker');
  assert.equal(worker.path, '/accounts/' + ACCOUNT + '/workers/scripts/' + PROJECT + '-form');
  assert.equal(worker.body.metadata.main_module, 'form.mjs');
  assert.equal(review.worker.moduleSha256,
    createHash('sha256').update(CUSTOMER_FORM_WORKER_SOURCE, 'utf8').digest('hex'));

  assert.equal(review.gate.approvalId, 'f2345678-1234-4234-8234-123456789abc');
  assert.equal(review.gate.retentionDays, CONSENT.retentionDays);
  assert.equal(review.costPrivacy.status, 'awaiting_cost_privacy_storage');
  assert.equal(review.costPrivacy.approvalDigest, review.gate.approvalDigest);
  assert.equal('row' in review.costPrivacy, false, 'review creation never records consent');
  assert.equal(review.authorizationRequest.payload.ws7ReviewDigest, review.reviewDigest);
  assert.equal(review.authorizationRequest.payload.baseCommitSha, review.site.baseCommitSha);
  assert.equal(review.authorizationRequest.payload.pagesProjectId, review.site.pagesProjectId);
  assert.equal(review.authorizationRequest.payload.hostname, HOST);
  assert.equal(review.authorizationRequest.payload.name, 'Willow');
  assert.equal(review.authorizationRequest.payload.ownerEmail, 'owner@example.net');
  assert.equal(review.formsDigest, undefined, 'the internal digest is not leaked as a review field');
  assert.equal(review.gate.formsDigest, FORMS_DIGEST);
});

test('the review contains no secret or provider credential material', () => {
  const review = buildFormsAdapterReview(reviewInput());
  const serialized = JSON.stringify(review);
  assert.equal(serialized.includes(TURNSTILE_SECRET), false);
  assert.equal(serialized.includes('0x4AAAAAAA-test-secret'), false);
  assert.equal(/"authorization"\s*:|Bearer\s/.test(serialized), false);
  assert.equal(review.steps.find(step => step.step === 'turnstile_secret').secret, true);
});

test('a changed review, missing consent or unsafe digest is refused before any provider work', () => {
  const review = buildFormsAdapterReview(reviewInput());
  assert.equal(assertFormsReviewUnchanged(review), review);

  const changed = JSON.parse(JSON.stringify(review));
  changed.gate.retentionDays = 1;
  assert.notEqual(formsReviewDigest(changed), review.reviewDigest);
  assert.throws(() => assertFormsReviewUnchanged(changed), /forms_review_changed/);

  assert.throws(() => buildFormsAdapterReview({ ...reviewInput(), consent: { ...CONSENT, costApproved: false } }),
    /forms_consent_required/);
  assert.throws(() => buildFormsAdapterReview({ ...reviewInput(), consent: { ...CONSENT, maxBodyBytes: 1 } }),
    /forms_consent_required/);
  assert.throws(() => buildFormsAdapterReview({ ...reviewInput(), formsDigest: 'not-a-digest' }),
    /forms_digest_required/);
  assert.throws(() => buildFormsAdapterReview({ ...reviewInput(), site: { ...reviewInput().site, githubLogin: '' } }),
    /forms_site_required/);
});

test('a site without a contact form gets the fixed standard form, not an intake builder', () => {
  const review = buildFormsAdapterReview(reviewInput({ files: noFormSiteFiles() }));
  assert.equal(review.connection.mode, 'standard');
  assert.equal(review.connection.path, 'index.html');
  assert.deepEqual(review.connection.fields, ['name', 'email', 'message']);
  assert.equal(review.connection.standardForm, true);
  assert.match(review.connection.note, /one standard form \(name, email, message\) is added/);
  assert.equal('intake' in review, false);
  assert.equal('intakeBuilder' in review, false);
  assert.equal(review.steps.length, FORMS_STEP_KEYS.length);
  assert.equal(review.worker.scriptName, PROJECT + '-form');
  assert.equal(SITEKEY.length > 8, true);
});
