// WS15 fixture and validation tests: four original conversion variants, typed
// props, registry isolation, contact adapter contract, descriptive errors,
// secret redaction and order/shell rules through WS5 (hub #313, thread #359).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws15 from '../../src/ws15-conversion/index.mjs';
import * as ws5 from '../../src/ws5-implement/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixturePath = name => join(ROOT, 'packages/site-spec/test/ws15-conversion/fixtures', name);
const fixture = name => JSON.parse(readFileSync(fixturePath(name), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));

const fieldnote = fixture('site-spec-ws15.fieldnote.json');
const signal = fixture('site-spec-ws15.signal.json');
const moduleFixtures = fixture('module-fixtures.json');
const contactForm = fixture('contact-form.json');
const codes = result => result.errors.map(error => error.code);

test('WS15 module fixtures validate for all four variants in both presets', () => {
  const result = ws15.validateWs15ModuleFixtures(moduleFixtures);
  assert.equal(result.ok, true, ws15.formatWs15CompositionErrors(result.errors));
  assert.equal(result.schema, ws15.WS15_MODULE_FIXTURES_SCHEMA);
  assert.equal(result.version, ws15.WS15_MODULE_FIXTURES_VERSION);
  assert.deepEqual(result.errors, []);
  const counts = ws15.fixtureCaseCounts(moduleFixtures);
  for (const id of ws15.WS15_MODULE_IDS) {
    assert.ok((counts[id] ?? 0) >= 2, 'two preset cases required for ' + id);
  }
  assert.equal(ws15.WS15_MODULE_IDS.length, 4);
  assert.deepEqual(ws15.WS15_MODULE_IDS, [
    'testimonials.carousel',
    'cta.split',
    'pricing.plan-grid',
    'contact.split-form'
  ]);
});

test('WS15 module fixtures refuse unknown, unsafe, missing, oversized, secret and duplicate inputs', () => {
  const mutate = fn => {
    const copy = clone(moduleFixtures);
    fn(copy);
    return ws15.validateWs15ModuleFixtures(copy);
  };
  const byId = (copy, id) => copy.cases.find(entry => entry.id === id);

  assert.ok(codes(mutate(doc => { doc.cases[0].moduleId = 'pricing.auto'; })).includes('unknown_ws15_module_id'));
  assert.ok(codes(mutate(doc => { byId(doc, 'pricing-plan-grid-fieldnote').props.plans[0].price = '<script>alert(1)</script>'; }))
    .includes('forbidden_markup'));
  assert.ok(codes(mutate(doc => { byId(doc, 'pricing-plan-grid-fieldnote').props.plans[0].price = 'javascript:alert(1)'; }))
    .includes('forbidden_scheme'));
  assert.ok(codes(mutate(doc => { delete byId(doc, 'pricing-plan-grid-fieldnote').props.plans[0].price; }))
    .includes('price_required'));
  assert.ok(codes(mutate(doc => { delete byId(doc, 'pricing-plan-grid-fieldnote').props.plans[0].billingPeriod; }))
    .includes('billing_period_required'));
  assert.ok(codes(mutate(doc => { delete byId(doc, 'pricing-plan-grid-fieldnote').props.plans[0].terms; }))
    .includes('terms_required'));
  assert.ok(codes(mutate(doc => { byId(doc, 'pricing-plan-grid-fieldnote').props.plans[0].features = []; }))
    .some(code => code.includes('features')));
  assert.ok(codes(mutate(doc => {
    const plan = byId(doc, 'pricing-plan-grid-fieldnote').props.plans[0];
    plan.features = Array.from({ length: 9 }, (_, index) => 'Fixture feature ' + index);
  })).some(code => code.includes('features')));
  assert.ok(codes(mutate(doc => {
    byId(doc, 'pricing-plan-grid-fieldnote').props.plans = Array.from({ length: 5 }, (_, index) => ({
      name: 'Fixture Plan ' + index,
      price: '$' + (index + 1) * 10,
      billingPeriod: 'per box',
      terms: 'Fixture terms for validation.',
      features: ['Fixture feature']
    }));
  })).some(code => code.includes('plans')));
  assert.ok(codes(mutate(doc => { byId(doc, 'pricing-plan-grid-fieldnote').props.plans[0].featured = 'yes'; }))
    .some(code => code.includes('featured')));
  assert.ok(codes(mutate(doc => { byId(doc, 'testimonials-carousel-fieldnote').props.items = []; }))
    .some(code => code.includes('items')));
  assert.ok(codes(mutate(doc => { delete byId(doc, 'testimonials-carousel-fieldnote').props.items[0].attribution; }))
    .includes('attribution_required'));
  assert.ok(codes(mutate(doc => { byId(doc, 'testimonials-carousel-fieldnote').props.items[0].quote = 'x'.repeat(501); }))
    .includes('quote_too_long'));
  assert.ok(codes(mutate(doc => { byId(doc, 'testimonials-carousel-fieldnote').props.items[0].quote = 'ghp_' + 'a'.repeat(36); }))
    .includes('secret_detected'));
  assert.ok(codes(mutate(doc => { byId(doc, 'cta-split-fieldnote').props.actionLabel = 42; }))
    .some(code => code.includes('action_label') || code.includes('actionlabel')));
  assert.ok(codes(mutate(doc => { byId(doc, 'cta-split-fieldnote').props.extra = 'not allowed'; })).includes('unknown_prop'));
  assert.ok(codes(mutate(doc => { byId(doc, 'contact-split-form-fieldnote').props.submitLabel = 'x'.repeat(61); }))
    .includes('submit_label_too_long'));
  assert.ok(codes(mutate(doc => { doc.cases[0].scopeKey = 'user@example.com'; })).includes('invalid_fixture_scope_key'));
  assert.ok(codes(mutate(doc => { doc.cases[0].slot = 'bad slot'; })).includes('invalid_fixture_slot'));
  assert.ok(codes(mutate(doc => { doc.cases[0].instanceId = 'lo-000000000000'; })).includes('fixture_instance_id_mismatch'));
  assert.ok(codes(mutate(doc => { doc.cases[1].id = doc.cases[0].id; })).includes('duplicate_fixture_id'));
  assert.ok(codes(mutate(doc => { doc.cases[0].extra = true; })).includes('unknown_module_fixture_case_field'));
  assert.ok(codes(mutate(doc => { doc.schema = 'wrong'; })).includes('invalid_module_fixture_schema'));
  assert.ok(codes(mutate(doc => { doc.version = 2; })).includes('module_fixture_version_unsupported'));
  assert.ok(codes(mutate(doc => { delete doc.cases[0].props; })).includes('fixture_props_required'));
  assert.ok(codes(mutate(doc => { doc.cases[0].props = null; })).includes('fixture_props_invalid_type'));
});

test('fieldnote and signal WS15 site fixtures validate with typed module props and instance plans', () => {
  const fieldnoteResult = ws15.validateWs15Spec(fieldnote, { scopeKey: 'site:alder-rye' });
  assert.equal(fieldnoteResult.ok, true, ws15.formatWs15CompositionErrors(fieldnoteResult.errors));
  assert.equal(fieldnoteResult.specVersion, 2);
  assert.equal(fieldnoteResult.mode, 'typed-validated');
  assert.equal(fieldnoteResult.modules.length, 7);
  assert.equal(fieldnoteResult.pages.length, 1);
  assert.equal(fieldnoteResult.instancePlan.instances.length, 8);
  const carousel = fieldnoteResult.modules.find(entry => entry.id === 'testimonials.carousel');
  assert.equal(carousel.schemaVersion, 1);
  assert.equal(carousel.props.items.length, 2);
  const pricing = fieldnoteResult.modules.find(entry => entry.id === 'pricing.plan-grid');
  assert.equal(pricing.props.plans.length, 2);
  assert.equal(pricing.props.plans[0].price, '$24');
  const contact = fieldnoteResult.modules.find(entry => entry.id === 'contact.split-form');
  assert.equal(contact.props.submitLabel, 'Send fixture message');
  assert.equal(fieldnoteResult.normalized.modules.find(entry => entry.id === 'cta.split').props.actionLabel, 'Send a note');
  assert.equal(fieldnoteResult.pages[0].modules.find(entry => entry.id === 'pricing.plan-grid').props.plans[0].terms,
    'Fixture terms: order two days ahead; pay at pickup.');
  assert.equal(fieldnoteResult.contactForm, null);
  assert.equal(fieldnoteResult.ws15.contactFormProvided, false);
  assert.equal(fieldnoteResult.ws15.validatedPropModules.length, 4);

  const signalResult = ws15.validateWs15Spec(signal, { scopeKey: 'site:northline', contactForm });
  assert.equal(signalResult.ok, true, ws15.formatWs15CompositionErrors(signalResult.errors));
  assert.equal(signalResult.pages.length, 4);
  assert.deepEqual(signalResult.pages.map(page => page.page), ['index', 'about', 'services', 'contact']);
  assert.equal(signalResult.instancePlan.pages.length, 4);
  const ids = signalResult.instancePlan.instances.map(entry => entry.instanceId);
  assert.equal(new Set(ids).size, ids.length);
  const contactPage = signalResult.pages.find(page => page.page === 'contact').modules[0];
  assert.equal(contactPage.id, 'contact.split-form');
  assert.equal(contactPage.props.submitLabel, 'Send fixture request');
  assert.equal(signalResult.ws15.contactFormProvided, true);
  assert.equal(signalResult.ws15.contactFormValid, true);
  assert.deepEqual(signalResult.contactForm, contactForm);
  assert.ok(Object.isFrozen(signalResult.contactForm));

  // Without an adapter the site still validates: the variant renders its
  // honest unavailable state rather than requiring an unapproved endpoint.
  const signalWithoutAdapter = ws15.validateWs15Spec(signal, { scopeKey: 'site:northline' });
  assert.equal(signalWithoutAdapter.ok, true);
});

test('module-level props defaults and fallback behavior are validated deterministically', () => {
  const defaults = clone(fieldnote);
  defaults.modules = [
    { id: 'header.centered' },
    { id: 'hero.editorial' },
    { id: 'cta.split', props: {} },
    { id: 'contact.split-form', props: {} },
    { id: 'footer.minimal' }
  ];
  const result = ws15.validateWs15Spec(defaults, { scopeKey: 'site:default-props' });
  assert.equal(result.ok, true, ws15.formatWs15CompositionErrors(result.errors));
  const cta = result.modules.find(entry => entry.id === 'cta.split');
  assert.equal(cta.props.actionLabel, 'Get in touch');
  assert.equal(cta.props.heading, undefined);
  const contact = result.modules.find(entry => entry.id === 'contact.split-form');
  assert.equal(contact.props.submitLabel, 'Send message');
  assert.equal(contact.props.heading, undefined);

  const withoutProps = clone(defaults);
  withoutProps.modules = withoutProps.modules.map(entry =>
    entry.id === 'cta.split' || entry.id === 'contact.split-form' ? { id: entry.id } : entry
  );
  const noProps = ws15.validateWs15Spec(withoutProps, { scopeKey: 'site:default-props' });
  assert.equal(noProps.ok, true, ws15.formatWs15CompositionErrors(noProps.errors));
  assert.equal(noProps.modules.find(entry => entry.id === 'cta.split').props.actionLabel, 'Get in touch');
  assert.equal(noProps.modules.find(entry => entry.id === 'contact.split-form').props.submitLabel, 'Send message');

  const pricingDefaults = clone(fieldnote);
  pricingDefaults.modules = [
    { id: 'header.centered' },
    { id: 'hero.editorial' },
    {
      id: 'pricing.plan-grid',
      props: {
        plans: [{
          name: 'Fixture Plan',
          price: '$10',
          billingPeriod: 'per month',
          terms: 'Fixture terms only.',
          features: ['Fixture feature']
        }]
      }
    },
    { id: 'footer.minimal' }
  ];
  const pricingResult = ws15.validateWs15Spec(pricingDefaults, { scopeKey: 'site:pricing-defaults' });
  assert.equal(pricingResult.ok, true, ws15.formatWs15CompositionErrors(pricingResult.errors));
  const plan = pricingResult.modules.find(entry => entry.id === 'pricing.plan-grid').props;
  assert.equal(plan.heading, 'Plans and pricing');
  assert.equal(plan.plans[0].featured, undefined);
  assert.equal(plan.plans[0].actionLabel, undefined);
});

test('WS15 contact adapter validation enforces the frozen contactForm contract without invoking callbacks', () => {
  let callbackCalls = 0;
  const withCallback = {
    workerUrl: 'https://demo-form.acct.workers.dev',
    sitekey: 'sitekey-12345678',
    onSubmit: () => { callbackCalls += 1; }
  };
  const callbackResult = ws15.validateWs15Spec(signal, {
    scopeKey: 'site:northline',
    contactForm: withCallback
  });
  assert.equal(callbackResult.ok, false);
  assert.ok(callbackResult.errors.some(error => error.code === 'unknown_contact_form_field'));
  assert.equal(callbackCalls, 0, 'contact form callback members must never be invoked');

  const unapproved = ws15.validateWs15Spec(signal, {
    scopeKey: 'site:northline',
    contactForm: { workerUrl: 'https://forms.example.com', sitekey: 'sitekey-12345678' }
  });
  assert.equal(unapproved.ok, false);
  assert.ok(unapproved.errors.some(error => error.code === 'invalid_worker_url'));

  const httpUrl = ws15.validateWs15Spec(signal, {
    scopeKey: 'site:northline',
    contactForm: { workerUrl: 'http://demo-form.acct.workers.dev', sitekey: 'sitekey-12345678' }
  });
  assert.equal(httpUrl.ok, false);
  assert.ok(httpUrl.errors.some(error => error.code === 'invalid_worker_url'));

  const missingSitekey = ws15.validateWs15Spec(signal, {
    scopeKey: 'site:northline',
    contactForm: { workerUrl: 'https://demo-form.acct.workers.dev' }
  });
  assert.equal(missingSitekey.ok, false);
  assert.ok(missingSitekey.errors.some(error => error.code === 'sitekey_required'));

  const badSitekey = ws15.validateWs15Spec(signal, {
    scopeKey: 'site:northline',
    contactForm: { workerUrl: 'https://demo-form.acct.workers.dev', sitekey: 'short' }
  });
  assert.equal(badSitekey.ok, false);
  assert.ok(badSitekey.errors.some(error => error.code === 'invalid_sitekey'));

  const nullAdapter = ws15.validateWs15Spec(signal, { scopeKey: 'site:northline', contactForm: null });
  assert.equal(nullAdapter.ok, false);
  assert.ok(nullAdapter.errors.some(error => error.code === 'invalid_contact_form'));

  const multipleForms = clone(fieldnote);
  multipleForms.modules.splice(5, 0, {
    id: 'contact.split-form',
    props: { heading: 'Second fixture contact panel' }
  });
  const multipleWithAdapter = ws15.validateWs15Spec(multipleForms, {
    scopeKey: 'site:alder-rye',
    contactForm
  });
  assert.equal(multipleWithAdapter.ok, false);
  assert.ok(multipleWithAdapter.errors.some(error => error.code === 'multiple_contact_forms'));
  const multipleWithoutAdapter = ws15.validateWs15Spec(multipleForms, { scopeKey: 'site:alder-rye' });
  assert.equal(multipleWithoutAdapter.ok, false);
  assert.ok(multipleWithoutAdapter.errors.some(error => error.code === 'duplicate_module_family_on_page'));
  assert.ok(!multipleWithoutAdapter.errors.some(error => error.code === 'multiple_contact_forms'));
});

test('WS15 spec validation returns descriptive page/module/field errors and redacts secrets', () => {
  const unknown = clone(fieldnote);
  unknown.modules.splice(2, 0, { id: 'pricing.auto' });
  const unknownResult = ws15.validateWs15Spec(unknown, { scopeKey: 'site:alder-rye' });
  assert.equal(unknownResult.ok, false);
  assert.ok(unknownResult.errors.some(error => error.code === 'unknown_module_id' && error.moduleId === 'pricing.auto'));

  const builtinProps = clone(fieldnote);
  builtinProps.modules[1].props = { heading: 'Not allowed' };
  const builtinResult = ws15.validateWs15Spec(builtinProps, { scopeKey: 'site:alder-rye' });
  assert.equal(builtinResult.ok, false);
  const builtinError = builtinResult.errors.find(error => error.code === 'props_not_allowed_for_builtin');
  assert.ok(builtinError);
  assert.equal(builtinError.moduleId, 'hero.editorial');
  assert.equal(builtinError.moduleIndex, 1);
  assert.equal(builtinError.page, 'index');
  assert.equal(builtinError.path, 'spec.modules[1].props');

  const badPrice = clone(fieldnote);
  badPrice.modules[4].props.plans[1].price = '<b>unsafe</b>';
  const badPriceResult = ws15.validateWs15Spec(badPrice, { scopeKey: 'site:alder-rye' });
  assert.equal(badPriceResult.ok, false);
  const priceError = badPriceResult.errors.find(error => error.code === 'forbidden_markup');
  assert.ok(priceError);
  assert.equal(priceError.moduleId, 'pricing.plan-grid');
  assert.equal(priceError.moduleIndex, 4);
  assert.equal(priceError.page, 'index');
  assert.equal(priceError.field, 'plans[1].price');
  assert.match(priceError.path, /^spec\.modules\[4\]\.props\.plans\[1\]\.price$/);

  const missingTerms = clone(fieldnote);
  delete missingTerms.modules[4].props.plans[0].terms;
  const missingResult = ws15.validateWs15Spec(missingTerms, { scopeKey: 'site:alder-rye' });
  assert.equal(missingResult.ok, false);
  assert.ok(missingResult.errors.some(error =>
    error.moduleId === 'pricing.plan-grid' &&
    error.field === 'plans[0].terms' &&
    error.code === 'terms_required'
  ));

  const missingQuote = clone(fieldnote);
  missingQuote.modules[2].props.items = [];
  const missingQuoteResult = ws15.validateWs15Spec(missingQuote, { scopeKey: 'site:alder-rye' });
  assert.equal(missingQuoteResult.ok, false);
  assert.ok(missingQuoteResult.errors.some(error =>
    error.moduleId === 'testimonials.carousel' && error.code.includes('items')
  ));

  const token = 'ghp_' + 'a'.repeat(36);
  const secret = clone(fieldnote);
  secret.modules[2].props.items[0].quote = 'Quote with ' + token;
  const secretResult = ws15.validateWs15Spec(secret, { scopeKey: 'site:alder-rye' });
  assert.equal(secretResult.ok, false);
  assert.ok(secretResult.errors.some(error => error.code === 'secret_detected'));
  assert.ok(!JSON.stringify(secretResult).includes(token), 'errors must not echo secret-like values');

  const badPropsShape = clone(fieldnote);
  badPropsShape.modules[4].props = 'not an object';
  const badPropsResult = ws15.validateWs15Spec(badPropsShape, { scopeKey: 'site:alder-rye' });
  assert.equal(badPropsResult.ok, false);
  assert.ok(badPropsResult.errors.some(error => error.code === 'props_invalid_type' && error.moduleId === 'pricing.plan-grid'));

  const smuggledAdapter = clone(fieldnote);
  smuggledAdapter.modules[5].props.contactForm = {
    workerUrl: 'https://demo-form.acct.workers.dev',
    sitekey: 'sitekey-12345678'
  };
  const smuggledResult = ws15.validateWs15Spec(smuggledAdapter, { scopeKey: 'site:alder-rye' });
  assert.equal(smuggledResult.ok, false);
  assert.ok(smuggledResult.errors.some(error =>
    error.moduleId === 'contact.split-form' && error.code === 'unknown_prop'
  ), 'the approved adapter must be supplied explicitly, never via module props');

  const display = ws15.formatWs15CompositionErrors(badPriceResult.errors);
  assert.match(display, /page index/);
  assert.match(display, /module 4 \(pricing\.plan-grid\)/);
  assert.match(display, /field plans\[1\]\.price/);
});

test('WS15 ordering, duplicate-family, shell and legacy/version rules stay enforced through WS5', () => {
  const ctaAfterContact = clone(fieldnote);
  ctaAfterContact.modules = [
    { id: 'header.centered' },
    { id: 'hero.editorial' },
    { id: 'contact.split-form', props: {} },
    { id: 'cta.split', props: {} },
    { id: 'footer.minimal' }
  ];
  const ctaResult = ws15.validateWs15Spec(ctaAfterContact, { scopeKey: 'site:alder-rye' });
  assert.equal(ctaResult.ok, false);
  assert.ok(ctaResult.errors.some(error =>
    error.code === 'cta_order_invalid' || error.code === 'contact_must_be_last_content'
  ));

  const ctaBeforeHero = clone(fieldnote);
  ctaBeforeHero.modules = [
    { id: 'header.centered' },
    { id: 'cta.split', props: {} },
    { id: 'hero.editorial' },
    { id: 'footer.minimal' }
  ];
  const ctaBeforeResult = ws15.validateWs15Spec(ctaBeforeHero, { scopeKey: 'site:alder-rye' });
  assert.equal(ctaBeforeResult.ok, false);
  assert.ok(ctaBeforeResult.errors.some(error => error.code === 'cta_order_invalid'));

  const contactNotLast = clone(fieldnote);
  contactNotLast.modules = [
    { id: 'header.centered' },
    { id: 'hero.editorial' },
    { id: 'contact.split-form', props: {} },
    { id: 'testimonials.carousel', props: { items: [{ quote: 'Fixture quote.', attribution: 'Fixture' }] } },
    { id: 'footer.minimal' }
  ];
  const contactNotLastResult = ws15.validateWs15Spec(contactNotLast, { scopeKey: 'site:alder-rye' });
  assert.equal(contactNotLastResult.ok, false);
  assert.ok(contactNotLastResult.errors.some(error => error.code === 'contact_must_be_last_content'));

  const duplicateFamily = clone(fieldnote);
  duplicateFamily.modules.splice(2, 0, { id: 'cta.band' });
  const duplicateResult = ws15.validateWs15Spec(duplicateFamily, { scopeKey: 'site:alder-rye' });
  assert.equal(duplicateResult.ok, false);
  assert.ok(duplicateResult.errors.some(error => error.code === 'duplicate_module_family_on_page'));

  const missingShell = clone(fieldnote);
  missingShell.modules = missingShell.modules.filter(entry => entry.id !== 'footer.minimal');
  const shellResult = ws15.validateWs15Spec(missingShell, { scopeKey: 'site:alder-rye' });
  assert.equal(shellResult.ok, false);
  assert.ok(shellResult.errors.some(error => error.code === 'required_shell_count'));

  const legacy = { name: 'Legacy Fixture', tagline: 'Old', about: 'Old', services: 'One\nTwo', theme: 'ocean' };
  const legacyResult = ws15.validateWs15Spec(legacy);
  assert.equal(legacyResult.ok, true);
  assert.equal(legacyResult.mode, 'legacy-passthrough');
  assert.equal(legacyResult.specVersion, 1);

  const unsupported = { ...clone(fieldnote), version: 3 };
  const unsupportedResult = ws15.validateWs15Spec(unsupported);
  assert.equal(unsupportedResult.ok, false);
  assert.ok(unsupportedResult.errors.some(error => error.code === 'unsupported_site_spec_version'));

  const original = clone(signal);
  const before = JSON.stringify(original);
  const validated = ws15.validateWs15Spec(original, { scopeKey: 'site:northline' });
  assert.equal(validated.ok, true);
  assert.equal(JSON.stringify(original), before, 'validation must not mutate the input spec');
  assert.ok(Object.isFrozen(validated));
  assert.ok(Object.isFrozen(validated.errors));
  assert.ok(Object.isFrozen(validated.modules));
  assert.equal(ws5.validateModuleRegistry(ws15.WS15_MODULE_REGISTRY).ok, true);
});
