// WS8 fixture and validation tests: five original content variants, typed
// props, registry isolation, descriptive errors, secret redaction and
// independence from WS7 (hub #313, work thread #334).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws8 from '../../src/ws8-implement/index.mjs';
import * as ws5 from '../../src/ws5-implement/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixturePath = name => join(ROOT, 'packages/site-spec/test/ws8-implement/fixtures', name);
const fixture = name => JSON.parse(readFileSync(fixturePath(name), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));

const fieldnote = fixture('site-spec-ws8.fieldnote.json');
const signal = fixture('site-spec-ws8.signal.json');
const moduleFixtures = fixture('module-fixtures.json');

const codes = result => result.errors.map(error => error.code);

test('WS8 module fixtures validate for all five variants in both presets', () => {
  const result = ws8.validateWs8ModuleFixtures(moduleFixtures);
  assert.equal(result.ok, true, ws8.formatWs8CompositionErrors(result.errors));
  assert.equal(result.schema, ws8.WS8_MODULE_FIXTURES_SCHEMA);
  assert.equal(result.version, ws8.WS8_MODULE_FIXTURES_VERSION);
  assert.deepEqual(result.errors, []);
  const counts = ws8.fixtureCaseCounts(moduleFixtures);
  for (const id of ws8.WS8_MODULE_IDS) {
    assert.ok((counts[id] ?? 0) >= 1, 'fixture case required for ' + id);
  }
  assert.equal(ws8.WS8_MODULE_IDS.length, 5);
  assert.deepEqual(ws8.WS8_MODULE_IDS, [
    'cta.banner',
    'faq.accordion',
    'testimonials.quote-grid',
    'gallery.grid',
    'contact.contact-details'
  ]);
});

test('WS8 module fixtures refuse unknown, unsafe, missing, oversized, secret and duplicate inputs', () => {
  const mutate = fn => {
    const copy = clone(moduleFixtures);
    fn(copy);
    return ws8.validateWs8ModuleFixtures(copy);
  };

  assert.ok(codes(mutate(doc => { doc.cases[0].moduleId = 'carousel.auto'; })).includes('unknown_ws8_module_id'));
  assert.ok(codes(mutate(doc => { doc.cases[0].props = { actionLabel: 42 }; })).includes('actionlabel_invalid_type') ||
    codes(mutate(doc => { doc.cases[0].props = { actionLabel: 42 }; })).includes('action_label_invalid_type'));
  assert.ok(codes(mutate(doc => { doc.cases[0].props.className = 'evil'; })).includes('unknown_prop'));
  assert.ok(codes(mutate(doc => { doc.cases[2].props.items = []; })).includes('items_required') ||
    codes(mutate(doc => { doc.cases[2].props.items = []; })).includes('faq_item_required') ||
    codes(mutate(doc => { doc.cases[2].props.items = []; })).some(code => code.includes('required')));
  assert.ok(codes(mutate(doc => { doc.cases[2].props.items[0].question = '<script>alert(1)</script>'; }))
    .some(code => code === 'forbidden_markup'));
  assert.ok(codes(mutate(doc => { doc.cases[3].props.items[0].quote = 'x'.repeat(501); }))
    .some(code => code === 'quote_too_long'));
  assert.ok(codes(mutate(doc => { doc.cases[3].props.items[0].quote = 'ghp_' + 'a'.repeat(36); }))
    .includes('secret_detected'));
  assert.ok(codes(mutate(doc => { doc.cases[4].props.items = [{ alt: '', label: 'x' }]; }))
    .some(code => code.includes('alt')));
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

test('fieldnote and signal WS8 site fixtures validate with typed module props and instance plans', () => {
  const fieldnoteResult = ws8.validateWs8Spec(fieldnote, { scopeKey: 'site:alder-rye' });
  assert.equal(fieldnoteResult.ok, true, ws8.formatWs8CompositionErrors(fieldnoteResult.errors));
  assert.equal(fieldnoteResult.specVersion, 2);
  assert.equal(fieldnoteResult.mode, 'typed-validated');
  assert.equal(fieldnoteResult.modules.length, 8);
  assert.equal(fieldnoteResult.pages.length, 1);
  assert.equal(fieldnoteResult.instancePlan.instances.length, 9);
  const faq = fieldnoteResult.modules.find(entry => entry.id === 'faq.accordion');
  assert.equal(faq.props.items.length, 2);
  assert.equal(faq.schemaVersion, 1);
  const gallery = fieldnoteResult.modules.find(entry => entry.id === 'gallery.grid');
  assert.equal(gallery.props.items[0].alt, 'Warm bread shelf illustration in clay tones');
  const contact = fieldnoteResult.modules.find(entry => entry.id === 'contact.contact-details');
  assert.deepEqual(contact.props, { heading: 'Visit or write', note: 'Fixture note: replies usually happen within two business days.' });
  assert.equal(fieldnoteResult.normalized.modules.find(entry => entry.id === 'faq.accordion').props.heading, 'Questions from the counter');
  assert.equal(fieldnoteResult.pages[0].modules.find(entry => entry.id === 'testimonials.quote-grid').props.items.length, 2);
  assert.ok(fieldnoteResult.ws8.validatedPropModules.length >= 5);

  const signalResult = ws8.validateWs8Spec(signal, { scopeKey: 'site:northline' });
  assert.equal(signalResult.ok, true, ws8.formatWs8CompositionErrors(signalResult.errors));
  assert.equal(signalResult.pages.length, 4);
  assert.deepEqual(signalResult.pages.map(page => page.page), ['index', 'about', 'services', 'contact']);
  assert.equal(signalResult.instancePlan.pages.length, 4);
  const ids = signalResult.instancePlan.instances.map(entry => entry.instanceId);
  assert.equal(new Set(ids).size, ids.length);
  const contactDetails = signalResult.pages.find(page => page.page === 'contact').modules[0];
  assert.equal(contactDetails.id, 'contact.contact-details');
  assert.equal(contactDetails.props.heading, 'Contact the fixture studio');
});

test('module-level props defaults and fallback behavior are validated deterministically', () => {
  const defaults = clone(fieldnote);
  defaults.modules = [
    { id: 'header.centered' },
    { id: 'hero.editorial' },
    { id: 'cta.banner', props: {} },
    { id: 'contact.contact-details', props: {} },
    { id: 'footer.minimal' }
  ];
  const result = ws8.validateWs8Spec(defaults, { scopeKey: 'site:default-props' });
  assert.equal(result.ok, true, ws8.formatWs8CompositionErrors(result.errors));
  const cta = result.modules.find(entry => entry.id === 'cta.banner');
  assert.equal(cta.props.actionLabel, 'Get in touch');
  assert.equal(cta.props.heading, undefined);
  const contact = result.modules.find(entry => entry.id === 'contact.contact-details');
  assert.equal(contact.props.heading, 'Contact details');
  assert.equal(contact.props.note, undefined);

  const withoutProps = clone(defaults);
  withoutProps.modules = withoutProps.modules.map(entry => entry.id === 'cta.banner' || entry.id === 'contact.contact-details'
    ? { id: entry.id }
    : entry);
  const noProps = ws8.validateWs8Spec(withoutProps, { scopeKey: 'site:default-props' });
  assert.equal(noProps.ok, true, ws8.formatWs8CompositionErrors(noProps.errors));
  assert.equal(noProps.modules.find(entry => entry.id === 'cta.banner').props.actionLabel, 'Get in touch');
  assert.equal(noProps.modules.find(entry => entry.id === 'contact.contact-details').props.heading, 'Contact details');
});

test('WS8 registry is an explicit extension and leaves the frozen default registry unchanged', () => {
  assert.equal(ws5.DEFAULT_MODULE_REGISTRY.moduleIds.length, 14);
  assert.equal(ws5.DEFAULT_MODULE_REGISTRY.has('faq.accordion'), false);
  assert.equal(ws8.WS8_MODULE_REGISTRY.moduleIds.length, 19);
  assert.deepEqual(ws8.WS8_MODULE_REGISTRY.moduleIds.slice(14), ws8.WS8_MODULE_IDS);
  assert.equal(ws8.WS8_MODULE_REGISTRY.id, ws8.WS8_REGISTRY_ID);
  assert.notEqual(ws8.WS8_MODULE_REGISTRY.digest, ws5.DEFAULT_MODULE_REGISTRY.digest);
  assert.ok(Object.isFrozen(ws8.WS8_MODULE_REGISTRY));

  const defaultRefusal = ws5.validateSiteSpec(fieldnote, { registry: ws5.DEFAULT_MODULE_REGISTRY });
  assert.equal(defaultRefusal.ok, false);
  assert.ok(defaultRefusal.errors.some(error => error.code === 'unknown_module_id' && error.moduleId === 'faq.accordion'));

  assert.equal(ws5.validateModuleRegistry(ws8.WS8_MODULE_REGISTRY).ok, true);
  // Raw WS5 resolves the extended ids but cannot read module-level props; the
  // WS8 validation layer supplies and validates those closed props explicitly.
  const rawExtended = ws5.validateSiteSpec(fieldnote, {
    registry: ws8.WS8_MODULE_REGISTRY,
    scopeKey: 'site:alder-rye'
  });
  assert.equal(rawExtended.ok, false);
  assert.equal(ws8.validateWs8Spec(fieldnote, { scopeKey: 'site:alder-rye' }).ok, true);

  const forged = { ...ws8.WS8_MODULE_REGISTRY };
  const forgedResult = ws8.validateWs8Spec(fieldnote, { registry: forged });
  // The wrapper uses its own reviewed registry; a forged option is ignored and
  // the trusted WS8 result still comes from the explicit extension.
  assert.equal(forgedResult.ok, true);
  assert.equal(ws5.validateModuleRegistry(forged).ok, false);
});

test('WS8 spec validation returns descriptive page/module/field errors and redacts secrets', () => {
  const unknown = clone(fieldnote);
  unknown.modules.splice(2, 0, { id: 'carousel.auto' });
  const unknownResult = ws8.validateWs8Spec(unknown, { scopeKey: 'site:alder-rye' });
  assert.equal(unknownResult.ok, false);
  assert.ok(unknownResult.errors.some(error => error.code === 'unknown_module_id' && error.moduleId === 'carousel.auto'));

  const builtinProps = clone(fieldnote);
  builtinProps.modules[1].props = { heading: 'Not allowed' };
  const builtinResult = ws8.validateWs8Spec(builtinProps, { scopeKey: 'site:alder-rye' });
  assert.equal(builtinResult.ok, false);
  const builtinError = builtinResult.errors.find(error => error.code === 'props_not_allowed_for_builtin');
  assert.ok(builtinError);
  assert.equal(builtinError.moduleId, 'hero.editorial');
  assert.equal(builtinError.moduleIndex, 1);
  assert.equal(builtinError.page, 'index');
  assert.equal(builtinError.path, 'spec.modules[1].props');

  const badFaq = clone(fieldnote);
  badFaq.modules[2].props.items[1].question = '<b>unsafe</b>';
  const badFaqResult = ws8.validateWs8Spec(badFaq, { scopeKey: 'site:alder-rye' });
  assert.equal(badFaqResult.ok, false);
  const faqError = badFaqResult.errors.find(error => error.code === 'forbidden_markup');
  assert.ok(faqError);
  assert.equal(faqError.moduleId, 'faq.accordion');
  assert.equal(faqError.moduleIndex, 2);
  assert.equal(faqError.page, 'index');
  assert.equal(faqError.field, 'items[1].question');
  assert.match(faqError.path, /^spec\.modules\[2\]\.props\.items\[1\]\.question$/);

  const missingItems = clone(fieldnote);
  missingItems.modules[2].props = { heading: 'Missing items' };
  const missingResult = ws8.validateWs8Spec(missingItems, { scopeKey: 'site:alder-rye' });
  assert.equal(missingResult.ok, false);
  assert.ok(missingResult.errors.some(error =>
    error.moduleId === 'faq.accordion' &&
    error.field === 'items' &&
    error.code.includes('required')
  ));

  const emptyItems = clone(fieldnote);
  emptyItems.modules[2].props.items = [];
  const emptyResult = ws8.validateWs8Spec(emptyItems, { scopeKey: 'site:alder-rye' });
  assert.equal(emptyResult.ok, false);
  assert.ok(emptyResult.errors.some(error => error.moduleId === 'faq.accordion' && error.code.includes('items')));

  const token = 'ghp_' + 'a'.repeat(36);
  const secret = clone(fieldnote);
  secret.modules[3].props.items[0].quote = 'Quote with ' + token;
  const secretResult = ws8.validateWs8Spec(secret, { scopeKey: 'site:alder-rye' });
  assert.equal(secretResult.ok, false);
  assert.ok(secretResult.errors.some(error => error.code === 'secret_detected'));
  assert.ok(!JSON.stringify(secretResult).includes(token), 'errors must not echo secret-like values');

  const badPropsShape = clone(fieldnote);
  badPropsShape.modules[2].props = 'not an object';
  const badPropsResult = ws8.validateWs8Spec(badPropsShape, { scopeKey: 'site:alder-rye' });
  assert.equal(badPropsResult.ok, false);
  assert.ok(badPropsResult.errors.some(error => error.code === 'props_invalid_type' && error.moduleId === 'faq.accordion'));

  const display = ws8.formatWs8CompositionErrors(badFaqResult.errors);
  assert.match(display, /page index/);
  assert.match(display, /module 2 \(faq\.accordion\)/);
  assert.match(display, /field items\[1\]\.question/);
  assert.ok(badFaqResult.ok === false);
});

test('ordering, duplicate-family, shell and legacy/version rules stay enforced through WS5', () => {
  const ctaAfterContact = clone(fieldnote);
  ctaAfterContact.modules = [
    { id: 'header.centered' },
    { id: 'hero.editorial' },
    { id: 'contact.contact-details', props: {} },
    { id: 'cta.banner', props: {} },
    { id: 'footer.minimal' }
  ];
  const ctaResult = ws8.validateWs8Spec(ctaAfterContact, { scopeKey: 'site:alder-rye' });
  assert.equal(ctaResult.ok, false);
  assert.ok(ctaResult.errors.some(error => error.code === 'cta_order_invalid' || error.code === 'contact_must_be_last_content'));

  const ctaBeforeHero = clone(fieldnote);
  ctaBeforeHero.modules = [
    { id: 'header.centered' },
    { id: 'cta.banner', props: {} },
    { id: 'hero.editorial' },
    { id: 'footer.minimal' }
  ];
  const ctaBeforeResult = ws8.validateWs8Spec(ctaBeforeHero, { scopeKey: 'site:alder-rye' });
  assert.equal(ctaBeforeResult.ok, false);
  assert.ok(ctaBeforeResult.errors.some(error => error.code === 'cta_order_invalid'));

  const duplicateFamily = clone(fieldnote);
  duplicateFamily.modules.splice(2, 0, { id: 'cta.band' });
  const duplicateResult = ws8.validateWs8Spec(duplicateFamily, { scopeKey: 'site:alder-rye' });
  assert.equal(duplicateResult.ok, false);
  assert.ok(duplicateResult.errors.some(error => error.code === 'duplicate_module_family_on_page'));

  const missingShell = clone(fieldnote);
  missingShell.modules = missingShell.modules.filter(entry => entry.id !== 'footer.minimal');
  const shellResult = ws8.validateWs8Spec(missingShell, { scopeKey: 'site:alder-rye' });
  assert.equal(shellResult.ok, false);
  assert.ok(shellResult.errors.some(error => error.code === 'required_shell_count'));

  const legacy = { name: 'Legacy Fixture', tagline: 'Old', about: 'Old', services: 'One\nTwo', theme: 'ocean' };
  const legacyResult = ws8.validateWs8Spec(legacy);
  assert.equal(legacyResult.ok, true);
  assert.equal(legacyResult.mode, 'legacy-passthrough');
  assert.equal(legacyResult.specVersion, 1);

  const unsupported = { ...clone(fieldnote), version: 3 };
  const unsupportedResult = ws8.validateWs8Spec(unsupported);
  assert.equal(unsupportedResult.ok, false);
  assert.ok(unsupportedResult.errors.some(error => error.code === 'unsupported_site_spec_version'));

  const original = clone(signal);
  const before = JSON.stringify(original);
  const validated = ws8.validateWs8Spec(original, { scopeKey: 'site:northline' });
  assert.equal(validated.ok, true);
  assert.equal(JSON.stringify(original), before, 'validation must not mutate the input spec');
  assert.ok(Object.isFrozen(validated));
  assert.ok(Object.isFrozen(validated.errors));
  assert.ok(Object.isFrozen(validated.modules));
});
