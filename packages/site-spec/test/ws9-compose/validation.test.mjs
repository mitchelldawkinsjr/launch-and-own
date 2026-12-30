// WS9 validation, repeated/reordered instances, module examples and refusal
// tests (M2 hub #313, work thread #335).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws9 from '../../src/ws9-compose/index.mjs';
import { deriveInstanceId } from '../../../../src/ws2-define/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixturePath = name => join(ROOT, 'packages/site-spec/src/ws9-compose/fixtures', name);
const fixture = name => JSON.parse(readFileSync(fixturePath(name), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));

const nonprofit = fixture('proof-nonprofit.json');
const homeServices = fixture('proof-home-services.json');

test('both proof specs validate with expected composition summaries', () => {
  const non = ws9.validateWs9Spec(nonprofit, { scopeKey: 'site:ws9-nonprofit' });
  assert.equal(non.ok, true, non.errors.map(error => error.code + '@' + error.path).join(', '));
  assert.equal(non.mode, 'typed-validated');
  assert.equal(non.specVersion, 2);
  assert.equal(non.appearance.brandName, 'Cedar Ring Learning Garden');
  assert.equal(non.appearance.contrastPasses, true);
  assert.equal(non.normalized.branding.accent, '#1f5d46');
  assert.equal(non.composition.layout, 'single-page');
  assert.deepEqual(non.composition.repeatedInstances.map(entry => ({
    moduleId: entry.moduleId,
    page: entry.page,
    count: entry.count,
    keys: [...entry.keys],
    moduleIndexes: [...entry.moduleIndexes]
  })), [{
    moduleId: 'faq.accordion',
    page: 'index',
    count: 2,
    keys: ['visiting', 'workshops'],
    moduleIndexes: [5, 6]
  }]);
  assert.deepEqual(non.composition.omittedOriginalVariants, ['testimonials.quote-grid']);
  assert.equal(non.composition.moduleCounts['faq.accordion'], 2);
  assert.ok(non.composition.pageOrders.index.indexOf('about.split-story') <
    non.composition.pageOrders.index.indexOf('services.icon-grid'));

  const home = ws9.validateWs9Spec(homeServices, { scopeKey: 'site:ws9-home-services' });
  assert.equal(home.ok, true, home.errors.map(error => error.code + '@' + error.path).join(', '));
  assert.equal(home.normalized.layout, 'multi-page');
  assert.equal(home.appearance.brandName, 'Copper Latch Home Services');
  assert.equal(home.appearance.contrastPasses, true);
  assert.equal(home.normalized.branding.accent, '#d9652b');
  assert.deepEqual(home.composition.repeatedInstances.map(entry => ({
    moduleId: entry.moduleId,
    page: entry.page,
    count: entry.count,
    keys: [...entry.keys]
  })), [{
    moduleId: 'gallery.grid',
    page: 'index',
    count: 2,
    keys: ['work-panels', 'seasonal-checklist']
  }]);
  assert.equal(home.composition.moduleCounts['faq.accordion'], 2);
  assert.equal(home.composition.moduleCounts['services.icon-grid'], 2);
  assert.deepEqual(home.composition.omittedOriginalVariants, ['testimonials.quote-grid']);
  assert.deepEqual(home.composition.pageOrders.index.slice(0, 2), ['hero.split', 'services.icon-grid']);
  assert.deepEqual(home.composition.pageOrders.about.slice(0, 2), ['about.split-story', 'faq.accordion']);
  assert.ok(home.composition.pageOrders.services.includes('services.icon-grid'));
  assert.equal(home.composition.pageOrders.contact[0], 'contact.contact-details');

  // Distinct order, repetition and brand between the two proof sites.
  assert.notDeepEqual(non.composition.pageOrders.index, home.composition.pageOrders.index);
  assert.notEqual(non.normalized.preset, home.normalized.preset);
  assert.notEqual(non.normalized.colorMode, home.normalized.colorMode);
  assert.notEqual(non.normalized.density, home.normalized.density);
  assert.notDeepEqual(non.normalized.branding, home.normalized.branding);
});

test('repeated and reordered content instances receive deterministic unique instance IDs', () => {
  const spec = clone(nonprofit);
  const scopeKey = 'site:ws9-repeat';
  const validation = ws9.validateWs9Spec(spec, { scopeKey });
  assert.equal(validation.ok, true, validation.errors.map(error => error.code).join(', '));
  const slots = validation.instancePlan.pages[0].slots;
  assert.equal(slots.length, 8);
  assert.deepEqual(slots.map(slot => slot.slot), [
    'index:01', 'index:02', 'index:03', 'index:04',
    'index:05', 'index:06', 'index:07', 'index:08'
  ]);
  const faqSlots = slots.filter(slot => slot.moduleId === 'faq.accordion');
  assert.equal(faqSlots.length, 2);
  assert.notEqual(faqSlots[0].instanceId, faqSlots[1].instanceId);
  for (const slot of slots) {
    assert.equal(
      slot.instanceId,
      deriveInstanceId({ scopeKey, slot: slot.slot, moduleId: slot.moduleId }),
      slot.slot + ' id must derive from scopeKey, slot and module id'
    );
  }
  const slotInstances = validation.composition.slotInstances[0].slots;
  assert.deepEqual(slotInstances.filter(entry => entry.moduleId === 'faq.accordion').map(entry => entry.key), [
    'visiting',
    'workshops'
  ]);

  // Reorder about/services in the nonprofit spec and observe the order change.
  const swapped = clone(nonprofit);
  const aboutIndex = swapped.modules.findIndex(entry => entry.id === 'about.split-story');
  const servicesIndex = swapped.modules.findIndex(entry => entry.id === 'services.icon-grid');
  [swapped.modules[aboutIndex], swapped.modules[servicesIndex]] =
    [swapped.modules[servicesIndex], swapped.modules[aboutIndex]];
  const swappedValidation = ws9.validateWs9Spec(swapped, { scopeKey });
  assert.equal(swappedValidation.ok, true, swappedValidation.errors.map(error => error.code).join(', '));
  const swappedOrder = swappedValidation.composition.pageOrders.index;
  assert.ok(swappedOrder.indexOf('services.icon-grid') < swappedOrder.indexOf('about.split-story'));

  // Omitting a module changes the composition summary without breaking validation.
  const omitted = clone(nonprofit);
  omitted.modules = omitted.modules.filter(entry => entry.key !== 'workshops');
  const omittedValidation = ws9.validateWs9Spec(omitted, { scopeKey });
  assert.equal(omittedValidation.ok, true);
  assert.equal(omittedValidation.composition.moduleCounts['faq.accordion'], 1);
  assert.equal(omittedValidation.composition.repeatedInstances.length, 0);

  // Scope key is never emitted; invalid scope key is refused.
  assert.equal(JSON.stringify(validation).includes(scopeKey), false);
  const badScope = ws9.validateWs9Spec(spec, { scopeKey: 'site:has space' });
  assert.equal(badScope.ok, false);
  assert.ok(badScope.errors.some(error => error.code === 'invalid_scope_key'));
});

test('module examples fixture matches generator and covers all ten variants in both proof contexts', () => {
  const stored = fixture('module-examples.json');
  const generated = ws9.buildModuleExamples();
  assert.deepEqual(stored, generated);
  assert.equal(stored.schema, ws9.WS9_MODULE_EXAMPLES_SCHEMA);
  assert.equal(stored.variantCount, 10);
  assert.deepEqual(stored.variantIds, ws9.WS9_SUPPORTED_MODULE_IDS);
  const checked = ws9.validateWs9ModuleExamples(stored);
  assert.equal(checked.ok, true, checked.errors.map(error => error.code + '@' + error.path).join(', '));
  const byId = Object.fromEntries(stored.variants.map(entry => [entry.moduleId, entry]));
  for (const id of ws9.WS9_SUPPORTED_MODULE_IDS) {
    assert.ok(byId[id], id + ' example must exist');
    assert.ok(byId[id].examples.nonprofit.module.id === id);
    assert.ok(byId[id].examples.homeServices.module.id === id);
    assert.ok(byId[id].role.length > 0);
  }
  for (const id of ['navigation.classic', 'footer.simple', 'hero.split', 'about.split-story', 'services.icon-grid']) {
    assert.equal(byId[id].library, 'ws7');
    assert.equal(byId[id].examples.nonprofit.module.props, undefined);
    assert.equal(byId[id].examples.homeServices.module.props, undefined);
  }
  for (const id of ['cta.banner', 'faq.accordion', 'gallery.grid', 'contact.contact-details']) {
    assert.equal(byId[id].library, 'ws8');
    assert.ok(byId[id].examples.nonprofit.module.props);
    assert.ok(byId[id].examples.homeServices.module.props);
  }
  assert.equal(byId['testimonials.quote-grid'].examples.nonprofit.omitted, true);
  assert.equal(byId['testimonials.quote-grid'].examples.homeServices.omitted, true);
  const serialized = JSON.stringify(stored);
  assert.doesNotMatch(serialized, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}/);
  assert.equal(/mailto:|tel:|<script|<img/i.test(serialized), false);

  const tampered = clone(stored);
  tampered.variants = tampered.variants.slice(0, 9);
  assert.equal(ws9.validateWs9ModuleExamples(tampered).ok, false);
  const badProps = clone(stored);
  badProps.variants.find(entry => entry.moduleId === 'hero.split').examples.nonprofit.module.props = { name: 'Not allowed' };
  assert.ok(ws9.validateWs9ModuleExamples(badProps).errors.some(error => error.code === 'props_not_allowed_for_builtin'));
  const missingContext = clone(stored);
  delete missingContext.variants[0].examples.homeServices;
  assert.ok(ws9.validateWs9ModuleExamples(missingContext).errors.some(error => error.code === 'module_example_context_missing'));
});

test('validation reports descriptive page/module/field errors and refuses unsafe or out-of-scope input', () => {
  const scopeKey = 'site:ws9-invalid';
  const unknown = clone(nonprofit);
  unknown.modules.push({ id: 'carousel.auto' });
  const unknownResult = ws9.validateWs9Spec(unknown, { scopeKey });
  assert.equal(unknownResult.ok, false);
  const unknownError = unknownResult.errors.find(error => error.code === 'unknown_module_id');
  assert.ok(unknownError);
  assert.equal(unknownError.moduleIndex, unknown.modules.length - 1);
  assert.equal(unknownError.moduleId, 'carousel.auto');

  const outside = clone(nonprofit);
  outside.modules.splice(1, 0, { id: 'header.bar', page: 'all' });
  const outsideResult = ws9.validateWs9Spec(outside, { scopeKey });
  assert.equal(outsideResult.ok, false);
  assert.ok(outsideResult.errors.some(error => error.code === 'module_outside_ws9_scope' && error.moduleId === 'header.bar'));

  const form = clone(nonprofit);
  form.modules.push({ id: 'contact.form', page: 'index' });
  assert.ok(ws9.validateWs9Spec(form, { scopeKey }).errors.some(error => error.code === 'module_outside_ws9_scope' && error.moduleId === 'contact.form'));

  const unknownTop = clone(nonprofit);
  unknownTop.descriptor = 'nope';
  assert.ok(ws9.validateWs9Spec(unknownTop, { scopeKey }).errors.some(error => error.code === 'unknown_field' && error.field === 'descriptor'));

  const assets = clone(nonprofit);
  assets.assets = [{ id: 'x' }];
  const assetErrors = ws9.validateWs9Spec(assets, { scopeKey }).errors;
  assert.ok(assetErrors.some(error => error.code === 'assets_not_supported'));

  const unknownModuleField = clone(nonprofit);
  unknownModuleField.modules[1].variant = 'something';
  const unknownFieldResult = ws9.validateWs9Spec(unknownModuleField, { scopeKey });
  assert.ok(unknownFieldResult.errors.some(error => error.code === 'unknown_module_field' && error.moduleIndex === 1 && error.field === 'variant'));

  const propsOnWs7 = clone(nonprofit);
  propsOnWs7.modules[1].props = { name: 'Not allowed' };
  assert.ok(ws9.validateWs9Spec(propsOnWs7, { scopeKey }).errors.some(error => error.code === 'props_not_allowed_for_builtin' && error.moduleId === 'hero.split'));

  const badFaq = clone(nonprofit);
  badFaq.modules[5].props.items = [];
  const badFaqResult = ws9.validateWs9Spec(badFaq, { scopeKey });
  const badFaqError = badFaqResult.errors.find(error => error.moduleId === 'faq.accordion');
  assert.ok(badFaqError);
  assert.equal(badFaqError.page, 'index');
  assert.equal(badFaqError.moduleIndex, 5);
  assert.ok(badFaqResult.errors.some(error => error.code === 'items_required' || error.code === 'faq_item_required' || error.code === 'items_too_few'));

  const tooLong = clone(nonprofit);
  tooLong.modules[5].props.heading = 'x'.repeat(121);
  assert.ok(ws9.validateWs9Spec(tooLong, { scopeKey }).errors.some(error => error.code === 'heading_too_long' && error.moduleIndex === 5 && error.field === 'heading'));

  const unknownProp = clone(nonprofit);
  unknownProp.modules[7].props = { heading: 'CTA heading', name: 'No' };
  assert.ok(ws9.validateWs9Spec(unknownProp, { scopeKey }).errors.some(error => error.code === 'unknown_prop' && error.moduleId === 'cta.banner'));

  const noServices = clone(nonprofit);
  noServices.services = [];
  const noServicesResult = ws9.validateWs9Spec(noServices, { scopeKey });
  assert.equal(noServicesResult.ok, false);
  assert.ok(noServicesResult.errors.some(error => error.code === 'services_required_for_module' && error.moduleId === 'services.icon-grid'));

  const missingName = clone(nonprofit);
  delete missingName.name;
  assert.ok(ws9.validateWs9Spec(missingName, { scopeKey }).errors.some(error => error.code === 'name_required' && error.field === 'name'));

  const unsafe = clone(nonprofit);
  unsafe.modules[5].props.items[0].question = '<script>alert(1)</script>';
  const unsafeResult = ws9.validateWs9Spec(unsafe, { scopeKey });
  assert.equal(unsafeResult.ok, false);
  assert.ok(unsafeResult.errors.some(error => error.code === 'forbidden_markup'));

  const token = 'ghp_' + 'z'.repeat(36);
  const secret = clone(nonprofit);
  secret.modules[5].props.items[0].answer = 'Secret ' + token;
  const secretResult = ws9.validateWs9Spec(secret, { scopeKey });
  assert.equal(secretResult.ok, false);
  assert.ok(secretResult.errors.some(error => error.code === 'secret_detected'));
  assert.equal(JSON.stringify(secretResult.errors).includes(token), false);

  const duplicateKey = clone(nonprofit);
  duplicateKey.modules[5].key = 'story';
  assert.ok(ws9.validateWs9Spec(duplicateKey, { scopeKey }).errors.some(error => error.code === 'duplicate_module_key'));

  const badKey = clone(nonprofit);
  badKey.modules[5].key = 'Bad Key!';
  assert.ok(ws9.validateWs9Spec(badKey, { scopeKey }).errors.some(error => error.code === 'invalid_module_key'));

  const badBrand = clone(nonprofit);
  badBrand.branding.accent = '#ffffff';
  badBrand.branding.accentForeground = '#ffffff';
  const badBrandResult = ws9.validateWs9Spec(badBrand, { scopeKey });
  assert.equal(badBrandResult.ok, false);
  assert.ok(badBrandResult.errors.some(error => error.code === 'branding_contrast_failed' && error.path === 'spec.branding'));

  const badBrandField = clone(nonprofit);
  badBrandField.branding.radius = '#123456';
  assert.ok(ws9.validateWs9Spec(badBrandField, { scopeKey }).errors.some(error => error.code === 'unknown_branding_field'));

  const legacy = clone(nonprofit);
  delete legacy.version;
  const legacyResult = ws9.validateWs9Spec(legacy);
  assert.equal(legacyResult.ok, true);
  assert.equal(legacyResult.mode, 'legacy-passthrough');
  const legacyComposition = ws9.validateWs9ForComposition(legacy, { scopeKey });
  assert.equal(legacyComposition.ok, false);
  assert.ok(legacyComposition.errors.some(error => error.code === 'legacy_spec_not_composable'));

  const unsupported = clone(nonprofit);
  unsupported.version = 3;
  assert.ok(ws9.validateWs9Spec(unsupported, { scopeKey }).errors.some(error => error.code === 'unsupported_site_spec_version'));
});

test('placement, shell, repetition and layout rules produce specific refusal codes', () => {
  const scopeKey = 'site:ws9-rules';
  const noHeader = clone(nonprofit);
  noHeader.modules = noHeader.modules.filter(entry => entry.id !== 'navigation.classic');
  assert.ok(ws9.validateWs9Spec(noHeader, { scopeKey }).errors.some(error => error.code === 'required_shell_count'));

  const headerNotFirst = clone(nonprofit);
  headerNotFirst.modules.push(headerNotFirst.modules.splice(0, 1)[0]);
  // Moving header to the end breaks both header-first and footer-last.
  const headerNotFirstErrors = ws9.validateWs9Spec(headerNotFirst, { scopeKey }).errors;
  assert.ok(headerNotFirstErrors.some(error => error.code === 'header_must_be_first'));

  const footerNotLast = clone(nonprofit);
  footerNotLast.modules.unshift(footerNotLast.modules.pop());
  assert.ok(ws9.validateWs9Spec(footerNotLast, { scopeKey }).errors.some(error => error.code === 'footer_must_be_last'));

  const shellPage = clone(nonprofit);
  shellPage.modules[0].page = 'index';
  assert.ok(ws9.validateWs9Spec(shellPage, { scopeKey }).errors.some(error => error.code === 'shell_page_must_be_all'));

  const twoHeroes = clone(nonprofit);
  twoHeroes.modules.splice(2, 0, { id: 'hero.split', page: 'index', key: 'second-hero' });
  assert.ok(ws9.validateWs9Spec(twoHeroes, { scopeKey }).errors.some(error => error.code === 'multiple_hero_modules'));

  const heroNotFirst = clone(nonprofit);
  const hero = heroNotFirst.modules.splice(1, 1)[0];
  heroNotFirst.modules.splice(2, 0, hero);
  assert.ok(ws9.validateWs9Spec(heroNotFirst, { scopeKey }).errors.some(error => error.code === 'hero_must_be_first_content'));

  const contactNotLast = clone(nonprofit);
  const contact = contactNotLast.modules.find(entry => entry.id === 'contact.contact-details');
  contactNotLast.modules = contactNotLast.modules.filter(entry => entry !== contact);
  const ctaIndexBeforeMove = contactNotLast.modules.findIndex(entry => entry.id === 'cta.banner');
  contactNotLast.modules.splice(ctaIndexBeforeMove, 0, contact);
  assert.ok(ws9.validateWs9Spec(contactNotLast, { scopeKey }).errors.some(error => error.code === 'contact_must_be_last_content'));

  const twoContacts = clone(nonprofit);
  twoContacts.modules.push({ id: 'contact.contact-details', page: 'index', key: 'contact-two', props: { heading: 'Another contact' } });
  // Move footer after it so only the multiple-contact rule is triggered.
  const footer = twoContacts.modules.find(entry => entry.id === 'footer.simple');
  twoContacts.modules = twoContacts.modules.filter(entry => entry !== footer);
  twoContacts.modules.push(footer);
  assert.ok(ws9.validateWs9Spec(twoContacts, { scopeKey }).errors.some(error => error.code === 'multiple_contact_modules'));

  const ctaBeforeHero = clone(nonprofit);
  const cta = ctaBeforeHero.modules.find(entry => entry.id === 'cta.banner');
  const ctaIndex = ctaBeforeHero.modules.indexOf(cta);
  const heroIndex = ctaBeforeHero.modules.findIndex(entry => entry.id === 'hero.split');
  ctaBeforeHero.modules.splice(ctaIndex, 1);
  ctaBeforeHero.modules.splice(heroIndex, 0, cta);
  assert.ok(ws9.validateWs9Spec(ctaBeforeHero, { scopeKey }).errors.some(error => error.code === 'cta_order_invalid'));

  const singleOtherPage = clone(nonprofit);
  singleOtherPage.modules.splice(1, 0, { id: 'cta.banner', page: 'about', key: 'about-cta', props: { heading: 'About CTA' } });
  assert.ok(ws9.validateWs9Spec(singleOtherPage, { scopeKey }).errors.some(error => error.code === 'page_not_available_in_single_page'));

  const missingPage = clone(homeServices);
  missingPage.modules = missingPage.modules.filter(entry => entry.page !== 'contact');
  assert.ok(ws9.validateWs9Spec(missingPage, { scopeKey }).errors.some(error => error.code === 'missing_page_content' && error.page === 'contact'));

  const tooMany = clone(nonprofit);
  for (let index = 0; index < 6; index += 1) {
    tooMany.modules.push({
      id: 'cta.banner',
      page: 'index',
      key: 'extra-cta-' + index,
      props: { heading: 'Extra call to action ' + index }
    });
  }
  const footerEntry = tooMany.modules.find(entry => entry.id === 'footer.simple');
  tooMany.modules = tooMany.modules.filter(entry => entry !== footerEntry);
  tooMany.modules.push(footerEntry);
  assert.ok(ws9.validateWs9Spec(tooMany, { scopeKey }).errors.some(error => error.code === 'too_many_page_modules'));

  const missingScope = ws9.validateWs9ForComposition(nonprofit);
  assert.equal(missingScope.ok, false);
  assert.ok(missingScope.errors.some(error => error.code === 'scope_key_required'));

  const badOverride = ws9.validateWs9ForComposition(nonprofit, {
    scopeKey,
    renderers: { 'header.bar': () => ({ tag: 'header', classes: ['lo-header'], html: '' }) }
  });
  assert.equal(badOverride.ok, false);
  assert.ok(badOverride.errors.some(error => error.code === 'invalid_renderers'));
});
