// WS28 contact integration adapter tests (M5 hub #313, work thread #402).
// Proves opt-in configuration, existing approved forms/toolkit interface
// reuse, validated standard fields, offline mock antispam/rate protections,
// accessible state separation and no provider/Worker/send side effects.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws28 from '../../src/ws28-contact/index.js';
import * as ws28Toolkit from '../../src/ws28-contact/toolkit.js';
import * as ws23 from '../../src/ws23-verify/index.js';
import * as ws24 from '../../src/ws24-security/index.js';
import * as ws25 from '../../src/ws25-approved/index.js';
import {
  validateContactFormAttachment,
  validateRenderedHtml
} from '../../../../src/ws3-define/index.mjs';
import { STANDARD_FORM_FIELDS } from '../../../../onboarding/ws7-forms/standard-form.mjs';
import { composeWs15Site } from '../../src/ws15-conversion/index.mjs';
import {
  LIMITS,
  NOW,
  SITEKEY,
  SUBMITTED_AT,
  WORKER_URL,
  liveConfig,
  syntheticReview,
  syntheticEvidenceBundle,
  validFields
} from './fixtures.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

function withNoFetch(fn) {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    throw new Error('network is forbidden in WS28');
  };
  try {
    const value = fn();
    return { value, calls };
  } finally {
    globalThis.fetch = original;
  }
}

test('default and disabled configurations are unconfigured; demo is explicit and cannot submit', () => {
  const unconfigured = ws28.resolveContactIntegration();
  assert.equal(unconfigured.ok, true);
  assert.equal(unconfigured.state, 'unconfigured');
  assert.equal(unconfigured.canSubmit, false);
  assert.equal(unconfigured.submissionState, 'unconfigured');
  assert.equal(unconfigured.provider, null);
  assert.equal(unconfigured.contactForm, null);
  assert.equal(unconfigured.protections, null);
  assert.equal(Object.isFrozen(unconfigured), true);

  const disabled = ws28.resolveContactIntegration({
    config: { schema: ws28.WS28_CONFIG_SCHEMA, version: 1, enabled: false }
  });
  assert.equal(disabled.ok, true);
  assert.equal(disabled.state, 'unconfigured');
  assert.equal(disabled.canSubmit, false);

  const demo = ws28.resolveContactIntegration({ config: { enabled: true, mode: 'demo' } });
  assert.equal(demo.ok, true);
  assert.equal(demo.state, 'demo');
  assert.equal(demo.mode, 'demo');
  assert.equal(demo.provider, 'demo');
  assert.equal(demo.canSubmit, false);
  assert.equal(demo.contactForm, null);
  assert.equal(demo.protections, null);

  const demoSubmit = ws28.simulateContactSubmission({
    integration: demo,
    input: { fields: validFields(), turnstileToken: 'tok_valid_12345678' }
  });
  assert.equal(demoSubmit.ok, false);
  assert.equal(demoSubmit.status, 'demo');
  assert.equal(demoSubmit.verified, false);
  assert.equal(demoSubmit.code, 'demo_not_submittable');
  assert.equal(demoSubmit.providerCalled, false);
  assert.equal(demoSubmit.externalSend, false);

  const unconfiguredSubmit = ws28.simulateContactSubmission({
    integration: unconfigured,
    input: { fields: validFields(), turnstileToken: 'tok_valid_12345678' }
  });
  assert.equal(unconfiguredSubmit.ok, false);
  assert.equal(unconfiguredSubmit.code, 'contact_not_configured');
  assert.equal(unconfiguredSubmit.status, 'unconfigured');

  // Demo cannot smuggle a live provider configuration.
  const demoWithConfig = ws28.resolveContactIntegration({
    config: { enabled: true, mode: 'demo', contactForm: { workerUrl: WORKER_URL, sitekey: SITEKEY } }
  });
  assert.equal(demoWithConfig.ok, false);
  assert.equal(demoWithConfig.state, 'refused');
  assert.equal(demoWithConfig.errors[0].code, 'demo_provider_config_not_allowed');
});

test('live mode is opt-in, uses the WS3 contact attachment contract and refuses unsupported providers, limits and consent', () => {
  const live = ws28.resolveContactIntegration({ config: liveConfig() });
  assert.equal(live.ok, true);
  assert.equal(live.state, 'configured');
  assert.equal(live.mode, 'live');
  assert.equal(live.provider, 'customer-forms');
  assert.equal(live.canSubmit, true);
  assert.equal(live.submissionState, 'configured');
  assert.equal(live.verified, false);
  assert.equal(live.providerCalled, false);
  assert.equal(live.externalSend, false);
  assert.equal(live.createsWorker, false);
  assert.equal(live.createsResources, false);
  assert.deepEqual(live.fields, [...STANDARD_FORM_FIELDS]);
  assert.deepEqual(live.fields, ['name', 'email', 'message']);
  assert.deepEqual(live.contactForm, { workerUrl: WORKER_URL, sitekey: SITEKEY });
  assert.equal(Object.isFrozen(live.contactForm), true);

  // Existing frozen WS3 attachment contract agrees exactly.
  const attachment = validateContactFormAttachment(live.contactForm);
  assert.equal(attachment.ok, true);
  assert.deepEqual(attachment.value, live.contactForm);

  // Protections come from the supported provider descriptor plus #89 limits.
  assert.equal(live.protections.provider, 'customer-forms');
  assert.equal(live.protections.antispam.kind, 'turnstile');
  assert.equal(live.protections.antispam.serverSiteverify, true);
  assert.equal(live.protections.antispam.singleUseToken, true);
  assert.equal(live.protections.antispam.hostnameMatch, true);
  assert.equal(live.protections.antispam.tokenField, 'cf-turnstile-response');
  assert.equal(live.protections.rate.kind, 'customer-d1-daily-quota');
  assert.equal(live.protections.rate.scope, 'per-hostname-per-day');
  assert.deepEqual(live.protections.rate.limits, { ...LIMITS });
  assert.equal(live.protections.providerCalls, false);
  assert.equal(live.protections.createsWorker, false);

  const cases = [
    [liveConfig({ provider: 'netlify-forms' }), 'unsupported_provider'],
    [liveConfig({ provider: 'formspree' }), 'unsupported_provider'],
    [liveConfig({ contactForm: undefined }), 'contact_form_required'],
    [liveConfig({ contactForm: { workerUrl: 'https://plain.example', sitekey: SITEKEY } }), 'invalid_worker_url'],
    [liveConfig({ contactForm: { workerUrl: WORKER_URL, sitekey: 'short' } }), 'invalid_sitekey'],
    [liveConfig({ contactForm: { workerUrl: WORKER_URL, sitekey: SITEKEY, extra: true } }), 'unknown_contact_form_field'],
    [liveConfig({ limits: undefined }), 'limits_required'],
    [liveConfig({ limits: { ...LIMITS, retentionDays: 0 } }), 'invalid_limits'],
    [liveConfig({ limits: { ...LIMITS, maxSubmissionsPerDay: 1001 } }), 'invalid_limits'],
    [liveConfig({ limits: { ...LIMITS, maxBodyBytes: 255 } }), 'invalid_limits'],
    [liveConfig({ consent: undefined }), 'consent_required'],
    [liveConfig({ consent: { costApproved: true, privacyApproved: false } }), 'consent_required'],
    [{ enabled: true, mode: 'other' }, 'invalid_mode'],
    [{ enabled: 'yes' }, 'invalid_enabled'],
    [{ schema: 'wrong', enabled: true }, 'invalid_config_schema'],
    ['not-an-object', 'invalid_config']
  ];
  for (const [config, code] of cases) {
    const result = ws28.resolveContactIntegration({ config });
    assert.equal(result.ok, false, code);
    assert.equal(result.state, 'refused', code);
    assert.equal(result.errors[0].code, code, JSON.stringify(result.errors));
    assert.equal(result.canSubmit, false);
  }

  // Callbacks are refused without invoking them.
  let callbacks = 0;
  const callbackConfig = liveConfig({ callback: () => callbacks++ });
  const refused = ws28.resolveContactIntegration({ config: callbackConfig });
  assert.equal(refused.ok, false);
  assert.equal(refused.errors[0].code, 'callback_not_accepted');
  assert.equal(callbacks, 0);
  const attachmentCallback = ws28.resolveContactIntegration({
    config: liveConfig({ contactForm: { workerUrl: WORKER_URL, sitekey: () => callbacks++ } })
  });
  assert.equal(attachmentCallback.ok, false);
  assert.equal(callbacks, 0);
  const limitsCallback = ws28.resolveContactIntegration({
    config: liveConfig({ limits: { ...LIMITS, maxBodyBytes: () => callbacks++ } })
  });
  assert.equal(limitsCallback.ok, false);
  assert.equal(callbacks, 0);
  const optionsCallback = ws28.resolveContactIntegration({ config: liveConfig(), onDone: () => callbacks++ });
  assert.equal(optionsCallback.ok, false);
  assert.equal(optionsCallback.errors[0].code, 'unknown_option');
  assert.equal(callbacks, 0);

  // Existing #88 and #89 interfaces report review-only/opt-in, never a working form.
  const toolkit = ws28Toolkit.inspectApprovedFormsToolkit();
  assert.equal(toolkit.workingForm, false);
  assert.equal(toolkit.contactFormsCapability.feature, 'contact_forms');
  assert.equal(toolkit.contactFormsCapability.state, 'available_opt_in');
  assert.equal(toolkit.contactFormsCapability.workingForm, false);
  assert.equal(toolkit.providerCalls, false);

  const costPrivacy = ws28Toolkit.previewContactCostPrivacyReview({
    integration: live,
    identity: {
      jobId: '11111111-1111-4111-8111-111111111111',
      githubUserId: 42,
      cloudflareAccountId: 'abcdef0123456789abcdef0123456789',
      pagesProjectId: 'pages-project-101',
      formsDigest: 'a'.repeat(64)
    }
  });
  assert.equal(costPrivacy.ok, true);
  assert.equal(costPrivacy.reviewOnly, true);
  assert.equal(costPrivacy.stored, false);
  assert.equal(costPrivacy.canActivate, false);
  assert.equal(costPrivacy.status, 'awaiting_cost_privacy_storage');
  assert.equal(costPrivacy.providerCalls, false);
});

test('configured attachment composes through the existing WS15 contact.split-form interface', () => {
  const live = ws28.resolveContactIntegration({ config: liveConfig() });
  const specPath = resolve(ROOT, 'packages/site-spec/test/ws15-conversion/fixtures/site-spec-ws15.signal.json');
  const spec = JSON.parse(readFileSync(specPath, 'utf8'));

  const offline = composeWs15Site(spec, { scopeKey: 'site:ws28-contact' });
  assert.equal(offline.ws15.contactFormState, 'unavailable');
  assert.equal(offline.files.some(file => file.content.includes('The online contact form is currently unavailable.')), true);
  assert.equal(offline.files.some(file => file.content.includes('<form ')), false);

  const enabled = composeWs15Site(spec, {
    scopeKey: 'site:ws28-contact',
    contactForm: live.contactForm
  });
  assert.equal(enabled.ws15.contactFormState, 'approved-adapter');
  const contactPage = enabled.files.find(file => file.path === 'public/contact/index.html');
  assert.ok(contactPage);
  assert.match(contactPage.content, /action="https:\/\/esp-willow-site-form\.acct\.workers\.dev\/submit"/);
  assert.match(contactPage.content, /data-sitekey="sitekey-12345678"/);
  assert.match(contactPage.content, /https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js/);
});

test('validated fields enforce the standard contact form contract and the WS24 content/secret policy', () => {
  const valid = ws28.validateContactFields(validFields());
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.fields, validFields());
  assert.equal(Object.isFrozen(valid.fields), true);
  assert.deepEqual(valid.errors, []);

  let callbacks = 0;
  const callbackResult = ws28.validateContactFields(
    validFields({ name: () => callbacks++ })
  );
  assert.equal(callbackResult.ok, false);
  assert.equal(callbackResult.errors[0].code, 'callback_not_accepted');
  assert.equal(callbacks, 0);

  const cases = [
    [{}, ['name_required', 'email_required', 'message_required']],
    [validFields({ name: '' }), ['name_required']],
    [validFields({ name: 'x'.repeat(121) }), ['name_too_long']],
    [validFields({ email: 'not-an-email' }), ['email_invalid']],
    [validFields({ email: 'a@b..example' }), ['email_invalid']],
    [validFields({ email: 'x'.repeat(250) + '@example.net' }), ['email_too_long']],
    [validFields({ message: '' }), ['message_required']],
    [validFields({ message: 'x'.repeat(4001) }), ['message_too_long']],
    [validFields({ name: '<img src=x onerror=alert(1)>' }), ['unsafe_content']],
    [validFields({ message: 'Visit https://evil.example now' }), ['unsafe_content']],
    [validFields({ message: 'token ghp_' + 'a'.repeat(30) }), ['secret_detected']],
    [validFields({ message: 'key cfat_' + 'a'.repeat(40) }), ['secret_detected']],
    [validFields({ message: 'api_key=hidden' }), ['secret_detected']],
    [validFields({ extra: 'value' }), ['unknown_field']]
  ];
  for (const [input, codes] of cases) {
    const checked = ws28.validateContactFields(input);
    assert.equal(checked.ok, false, JSON.stringify(input));
    assert.deepEqual(checked.errors.map(entry => entry.code), codes, JSON.stringify(checked.errors));
    assert.equal(checked.fields, null);
    const serialized = JSON.stringify(checked);
    for (const value of Object.values(input)) {
      if (typeof value === 'string' && value.length > 12) {
        assert.equal(serialized.includes(value), false, 'error must not echo caller value');
      }
    }
  }
  for (const value of ['not-a-plain', null, 42, []]) {
    const checked = ws28.validateContactFields(value);
    assert.equal(checked.ok, false);
    assert.equal(checked.errors[0].code, 'invalid_fields');
  }
});

test('offline mock submission enforces provider antispam, replay, body and daily quota protections without side effects', () => {
  let callbacks = 0;
  const live = ws28.resolveContactIntegration({ config: liveConfig({ limits: { ...LIMITS, maxSubmissionsPerDay: 2 } }) });
  const store = ws28.createContactMockStore({ day: '2026-12-31' });
  const token = 'tok_valid_00000001';

  const { value: first, calls } = withNoFetch(() => ws28.simulateContactSubmission({
    integration: live,
    store,
    input: { fields: validFields(), turnstileToken: token },
    now: SUBMITTED_AT
  }));
  assert.equal(calls, 0);
  assert.equal(first.ok, true);
  assert.equal(first.status, 'submitted');
  assert.equal(first.verified, false);
  assert.equal(first.simulated, true);
  assert.equal(first.providerCalled, false);
  assert.equal(first.externalSend, false);
  assert.equal(first.createsWorker, false);
  assert.equal(first.bodyBytes > 0, true);
  assert.match(first.submission.id, /^sub-[a-f0-9]{64}$/);
  assert.equal(first.submission.workerUrl, WORKER_URL);
  assert.equal(first.submission.sitekey, SITEKEY);
  assert.equal(first.submission.tokenDigest, createHash('sha256').update(token).digest('hex'));
  assert.equal(first.store.submissionsToday, 1);
  assert.deepEqual(first.store.usedTokenDigests, [first.submission.tokenDigest]);
  assert.equal(store.submissionsToday, 0, 'input store must not be mutated');

  // Same token is refused as reuse even with different fields.
  const replay = ws28.simulateContactSubmission({
    integration: live,
    store: first.store,
    input: { fields: validFields({ message: 'Another message.' }), turnstileToken: token },
    now: SUBMITTED_AT + 1
  });
  assert.equal(replay.ok, false);
  assert.equal(replay.code, 'turnstile_token_reuse');
  assert.equal(replay.status, 'rejected');
  assert.equal(replay.verified, false);
  assert.equal(replay.store.submissionsToday, 1);

  // Second distinct valid token is accepted, then the daily quota refuses the third.
  const second = ws28.simulateContactSubmission({
    integration: live,
    store: first.store,
    input: { fields: validFields(), turnstileToken: 'tok_valid_00000002' },
    now: SUBMITTED_AT + 2
  });
  assert.equal(second.ok, true);
  assert.equal(second.store.submissionsToday, 2);
  const third = ws28.simulateContactSubmission({
    integration: live,
    store: second.store,
    input: { fields: validFields(), turnstileToken: 'tok_valid_00000003' },
    now: SUBMITTED_AT + 3
  });
  assert.equal(third.ok, false);
  assert.equal(third.code, 'daily_quota_exhausted');
  assert.equal(third.verified, false);
  assert.equal(third.store.submissionsToday, 2);

  // Missing/malformed/overlong tokens, field errors and body cap are refused.
  for (const [input, code] of [
    [{ fields: validFields() }, 'turnstile_token_required'],
    [{ fields: validFields(), turnstileToken: 'short' }, 'turnstile_token_invalid'],
    [{ fields: validFields(), turnstileToken: 'has spaces in token' }, 'turnstile_token_invalid'],
    [{ fields: validFields(), turnstileToken: 'x'.repeat(2049) }, 'turnstile_token_too_long'],
    [{ fields: validFields({ email: 'bad' }), turnstileToken: 'tok_valid_00000009' }, 'invalid_fields'],
    [{ fields: validFields({ extra: 'x' }), turnstileToken: 'tok_valid_00000009' }, 'invalid_fields'],
    [{ fields: validFields({ message: 'x'.repeat(400) }), turnstileToken: 'tok_valid_00000009' }, 'body_too_large']
  ]) {
    const tight = code === 'body_too_large'
      ? ws28.resolveContactIntegration({ config: liveConfig({ limits: { ...LIMITS, maxBodyBytes: 256 } }) })
      : live;
    const result = ws28.simulateContactSubmission({ integration: tight, store, input, now: SUBMITTED_AT });
    assert.equal(result.ok, false, code);
    assert.equal(result.code, code, JSON.stringify(result.errors));
    assert.equal(result.store.submissionsToday, 0);
  }

  // Unknown input keys and callbacks are explicit refusals.
  const unknown = ws28.simulateContactSubmission({
    integration: live,
    store,
    input: { fields: validFields(), turnstileToken: 'tok_valid_00000010', extra: 'x' }
  });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.code, 'unknown_field');
  assert.throws(
    () => ws28.simulateContactSubmission({
      integration: live,
      store,
      input: { fields: validFields(), turnstileToken: 'tok_valid_00000010', callback: () => callbacks++ }
    }),
    error => error.code === 'callback_not_accepted'
  );

  // Deterministic store/submission with the same inputs.
  const again = ws28.simulateContactSubmission({
    integration: live,
    store,
    input: { fields: validFields(), turnstileToken: token },
    now: SUBMITTED_AT
  });
  assert.deepEqual(again, first);
});

test('accessible states distinguish unconfigured/demo/idle/error from submitted and verified without fake success', () => {
  let callbacks = 0;
  const unconfigured = ws28.resolveContactIntegration();
  const demo = ws28.resolveContactIntegration({ config: { enabled: true, mode: 'demo' } });
  const live = ws28.resolveContactIntegration({ config: liveConfig() });
  const fieldsError = ws28.validateContactFields(validFields({ email: 'bad', message: '' }));
  const submitted = ws28.simulateContactSubmission({
    integration: live,
    input: { fields: validFields(), turnstileToken: 'tok_valid_00000001' },
    now: SUBMITTED_AT
  });
  const bundle = syntheticEvidenceBundle({ submission: submitted.submission });
  const verified = ws28.verifyContactSubmission({
    integration: live,
    submission: submitted,
    ...bundle,
    now: NOW
  });
  assert.equal(verified.ok, true);

  const pages = {
    unconfigured: ws28.renderContactPage({ integration: unconfigured, contactEmail: 'hello@willow.example' }),
    demo: ws28.renderContactPage({ integration: demo }),
    idle: ws28.renderContactPage({ integration: live }),
    error: ws28.renderContactPage({ integration: live, view: 'error', errors: fieldsError.errors }),
    submitted: ws28.renderContactPage({ integration: live, view: 'submitted', submission: submitted }),
    verified: ws28.renderContactPage({ integration: live, view: 'verified', submission: verified })
  };

  for (const [name, page] of Object.entries(pages)) {
    assert.equal(page.validation.ok, true, name);
    const check = validateRenderedHtml(page.html, {
      contactForm: page.formPresent ? live.contactForm : false
    });
    assert.equal(check.ok, true, name + ': ' + JSON.stringify(check.errors));
    const again = ws28.renderContactPage({
      integration: name === 'unconfigured' ? unconfigured : name === 'demo' ? demo : live,
      contactEmail: name === 'unconfigured' ? 'hello@willow.example' : undefined,
      view: name === 'unconfigured' || name === 'demo' || name === 'idle' ? undefined : name,
      errors: name === 'error' ? fieldsError.errors : undefined,
      submission: name === 'submitted' ? submitted : name === 'verified' ? verified : undefined
    });
    assert.equal(again.sha256, page.sha256, name + ' deterministic');
  }

  // Unconfigured: unavailable notice + validated mailto, no form, no success.
  assert.equal(pages.unconfigured.formPresent, false);
  assert.equal(pages.unconfigured.scriptTagPresent, false);
  assert.equal(pages.unconfigured.successShown, false);
  assert.match(pages.unconfigured.html, /The online contact form is currently unavailable\./);
  assert.match(pages.unconfigured.html, /href="mailto:hello@willow\.example"/);
  assert.equal(pages.unconfigured.html.includes('<form'), false);
  assert.equal(pages.unconfigured.html.includes('challenges.cloudflare.com/turnstile'), false);
  assert.equal(/Thanks, your message/.test(pages.unconfigured.html), false);

  // Demo: explicit demo notice, no form, no success, no provider script.
  assert.equal(pages.demo.formPresent, false);
  assert.equal(pages.demo.successShown, false);
  assert.match(pages.demo.html, /Demo only: this contact form is not connected and does not send messages\./);
  assert.equal(pages.demo.html.includes('<form'), false);
  assert.equal(/Thanks, your message/.test(pages.demo.html), false);

  // Configured idle: one accessible form, labels/required/maxlength, Turnstile and CSP.
  assert.equal(pages.idle.formPresent, true);
  assert.equal(pages.idle.scriptTagPresent, true);
  assert.equal(pages.idle.successShown, false);
  assert.match(pages.idle.html, /<form class="lo-form" action="https:\/\/esp-willow-site-form\.acct\.workers\.dev\/submit" method="post">/);
  assert.match(pages.idle.html, /<label class="lo-form-field" for="lo-name">/);
  assert.match(pages.idle.html, /<label class="lo-form-field" for="lo-email">/);
  assert.match(pages.idle.html, /<label class="lo-form-field" for="lo-message">/);
  assert.match(pages.idle.html, /id="lo-name" name="name"[^>]*required/);
  assert.match(pages.idle.html, /id="lo-email" name="email"[^>]*required/);
  assert.match(pages.idle.html, /id="lo-message" name="message"[^>]*required/);
  assert.match(pages.idle.html, /maxlength="120"/);
  assert.match(pages.idle.html, /maxlength="254"/);
  assert.match(pages.idle.html, /maxlength="4000"/);
  assert.match(pages.idle.html, /class="cf-turnstile" data-sitekey="sitekey-12345678"/);
  assert.match(pages.idle.html, /form-action https:\/\/esp-willow-site-form\.acct\.workers\.dev/);
  assert.match(pages.idle.html, /<script src="https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js" async defer><\/script>/);
  assert.equal(/role="alert"/.test(pages.idle.html), false);
  assert.equal(/role="status"[^>]*>Thanks, your message/.test(pages.idle.html), false);
  assert.equal(/Thanks, your message/.test(pages.idle.html), false);

  // Error: role=alert with fixed copy, no success text, form still available.
  assert.equal(pages.error.formPresent, true);
  assert.equal(pages.error.accessible.alertRegion, true);
  assert.equal(pages.error.successShown, false);
  assert.match(pages.error.html, /role="alert"/);
  assert.match(pages.error.html, /Your message was not sent\. Check the form and try again\./);
  assert.match(pages.error.html, /Enter a valid email address\./);
  assert.match(pages.error.html, /Enter a message\./);
  assert.equal(/Thanks, your message/.test(pages.error.html), false);

  // Submitted: status region, explicitly unverified and offline mock note.
  assert.equal(pages.submitted.formPresent, false);
  assert.equal(pages.submitted.accessible.statusRegion, true);
  assert.equal(pages.submitted.successShown, true);
  assert.match(pages.submitted.html, /role="status"/);
  assert.match(pages.submitted.html, /Thanks, your message was submitted\. Delivery is not verified yet\./);
  assert.match(pages.submitted.html, /Offline mock only: nothing was sent and no provider was called\./);

  // Verified: distinct copy and evidence note, only with a verified result.
  assert.equal(pages.verified.accessible.statusRegion, true);
  assert.equal(pages.verified.successShown, true);
  assert.match(pages.verified.html, /Simulation only: the mock submission matched the supplied evidence\./);
  assert.match(pages.verified.html, /Verification is a supplied-evidence correlation/);

  // Invalid state combinations and unsafe copy are refused; no XSS injection.
  assert.throws(
    () => ws28.renderContactFragment({ integration: unconfigured, view: 'submitted', submission: submitted }),
    error => error.code === 'invalid_view'
  );
  assert.throws(
    () => ws28.renderContactFragment({ integration: demo, view: 'idle' }),
    error => error.code === 'invalid_view'
  );
  assert.throws(
    () => ws28.renderContactFragment({ integration: live, view: 'error', errors: [] }),
    error => error.code === 'invalid_errors'
  );
  assert.throws(
    () => ws28.renderContactFragment({ integration: live, view: 'verified', submission: submitted }),
    error => error.code === 'invalid_view'
  );
  assert.throws(
    () => ws28.renderContactFragment({ integration: live, heading: '<script>alert(1)</script>' }),
    error => error.code === 'invalid_heading'
  );
  assert.throws(
    () => ws28.renderContactFragment({ integration: live, submitLabel: 'x'.repeat(61) }),
    error => error.code === 'invalid_submit_label'
  );
  assert.throws(
    () => ws28.renderContactFragment({ integration: live, contactEmail: 'not-an-email' }),
    error => error.code === 'invalid_contact_email'
  );
  assert.throws(
    () => ws28.renderContactFragment({ integration: live, onDone: () => callbacks++ }),
    error => error.code === 'callback_not_accepted'
  );
  assert.equal(callbacks, 0);
  // Error entries only map known error codes; caller text is never echoed.
  const injected = ws28.renderContactPage({
    integration: live,
    view: 'error',
    errors: [{ code: 'unknown_code', message: '<img src=x onerror=alert(1)>' }]
  });
  assert.equal(injected.html.includes('<img'), false);
  assert.equal(injected.html.includes('unknown_code'), false);
  assert.match(injected.html, /Check this field and try again\./);
});

test('adapted WS25 output composes with WS28 and stays inside the WS24 approved static scope', async () => {
  assert.equal(ws28.WS28_APPROVED_SCOPE, ws24.scope);
  const enabledConfig = { ...ws23.WS23_NATIVE_ADAPTER_DEFAULT_CONFIG, enabled: true };
  const adapted = await ws25.adaptBriefToSiteSpec({
    name: 'Willow Studio',
    description: 'Willow Studio provides family portraits and event photography in our local community.',
    tagline: 'Thoughtful moments',
    about: 'Willow Studio offers family portraits and event photography.',
    services: ['Family portraits', 'Event photography'],
    contactEmail: 'hello@willow.example',
    theme: 'forest'
  }, { config: enabledConfig });
  assert.equal(adapted.ok, true);

  const live = ws28.resolveContactIntegration({ config: liveConfig() });
  const unconfigured = ws28.resolveContactIntegration();
  const page = ws28.renderContactPage({ integration: unconfigured, contactEmail: adapted.spec.contactEmail });
  assert.equal(page.validation.ok, true);
  assert.match(page.html, /mailto:hello@willow\.example/);

  const preview = ws24.review({
    session: { authenticated: true, tenantId: 't', userId: 'u' },
    site: { tenantId: 't', ownerId: 'u', id: 's', revision: '1' },
    config: enabledConfig
  }, adapted.specJson);
  assert.deepEqual(preview.files.map(file => file.localPath), ['index.html', 'site.css']);
  assert.equal(live.contactForm.sitekey, SITEKEY);

  // Contact adapter configuration never leaks into the site spec or HTML.
  assert.equal(adapted.specJson.includes(WORKER_URL), false);
  assert.equal(adapted.specJson.includes(SITEKEY), false);
  assert.equal(adapted.specJson.includes('costApproved'), false);

  // Existing recorded manual/ZIP/draft/exporter/publication boundaries are byte-exact.
  for (const [path, expected] of Object.entries(ws23.WS23_BOUNDARY_DIGESTS)) {
    const actual = createHash('sha256').update(readFileSync(resolve(ROOT, path))).digest('hex');
    assert.equal(actual, expected, path + ' must stay unchanged');
  }
});

test('source stays side-effect free: pure core has no Node builtins or dynamic imports and no slice calls fetch/writes', () => {
  const core = ['index.js', 'contract.js', 'errors.js', 'adapter.js', 'fields.js', 'mock.js', 'render.js', 'verify.js'];
  for (const file of core) {
    const source = readFileSync(resolve(ROOT, 'packages/site-spec/src/ws28-contact', file), 'utf8');
    assert.equal(/\bfrom\s+['"]node:/.test(source), false, file + ' imports a Node builtin');
    assert.equal(/\bimport\s*\(/.test(source), false, file + ' uses a dynamic import');
    assert.equal(/\bfetch\s*\(/.test(source), false, file + ' calls fetch');
  }
  for (const file of [...core, 'toolkit.js', 'cli.js']) {
    const source = readFileSync(resolve(ROOT, 'packages/site-spec/src/ws28-contact', file), 'utf8');
    assert.equal(/\bfetch\s*\(/.test(source), false, file + ' calls fetch');
    assert.equal(/\bwriteFile(?:Sync)?\s*\(/.test(source), false, file + ' writes files');
    assert.equal(/new\s+Worker\b|\bcreateWorker\b/.test(source), false, file + ' creates a Worker');
  }
});

test('contract exposes the opt-in scope, approved interfaces, supported provider and proposed wiring', () => {
  assert.equal(ws28.WS28_SCHEMA, 'launch-and-own/ws28-contact');
  assert.equal(ws28.WS28_VERSION, 1);
  assert.equal(ws28.WS28_SCOPE.productionSideEffects, false);
  assert.equal(ws28.WS28_SCOPE.mockOnly, true);
  assert.equal(ws28.WS28_DEPENDENCIES.formWorkerCreation, false);
  assert.equal(ws28.WS28_DEPENDENCIES.externalSends, false);
  assert.equal(ws28.WS28_DEPENDENCIES.providerCalls.length, 0);
  assert.equal(ws28.WS28_DEPENDENCIES.changesExistingOnePageOrZipPaths, false);
  assert.deepEqual([...ws28.WS28_SUPPORTED_PROVIDERS], ['customer-forms']);
  assert.deepEqual([...ws28.WS28_FIELDS], ['name', 'email', 'message']);
  assert.deepEqual([...ws28.WS28_STATES], ['unconfigured', 'demo', 'configured']);
  assert.equal(ws28.WS28_INTERFACES.contactAttachment, 'src/ws3-define/safety.mjs:validateContactFormAttachment');
  assert.equal(ws28.WS28_INTERFACES.standardFields, 'onboarding/ws7-forms/standard-form.mjs:STANDARD_FORM_FIELDS');
  assert.equal(ws28.WS28_INTERFACES.liveEvidence, 'onboarding/ws7-forms/proof.mjs:verifyFormsLiveEvidence');
  assert.ok(ws28.WS28_WIRING_PATCH.some(entry =>
    entry.file === 'packages/site-spec/src/index.mjs' && entry.after.includes("export * from './ws28-contact/index.js'")));
  assert.ok(ws28.WS28_WIRING_PATCH.some(entry =>
    entry.file === 'packages/site-spec/package.json' && entry.after.includes('"./ws28": "./src/ws28-contact/index.js"')));
  assert.ok(ws28.WS28_WIRING_PATCH.some(entry =>
    entry.file === 'packages/site-spec/src/ws10-independent/review.mjs' && entry.after.includes('ws28-contact')));
  assert.equal(ws28.WS28_POLICY.optIn.includes('Default config is disabled'), true);
});
