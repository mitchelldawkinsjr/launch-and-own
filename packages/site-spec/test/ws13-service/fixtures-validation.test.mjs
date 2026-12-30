// WS13 fixture and validation tests: typed repeatable items, spec-bound and
// module-props rules, registry isolation, descriptive errors, secret redaction
// and legacy/structure refusals (M3 hub #313, work thread #357).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws13 from '../../src/ws13-service/index.mjs';
import * as ws5 from '../../src/ws5-implement/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixturePath = name => join(ROOT, 'packages/site-spec/test/ws13-service/fixtures', name);
const fixture = name => JSON.parse(readFileSync(fixturePath(name), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));

const fieldnote = fixture('site-spec-ws13.fieldnote.json');
const signal = fixture('site-spec-ws13.signal.json');
const moduleFixtures = fixture('module-fixtures.json');
const codes = result => result.errors.map(error => error.code);

test('WS13 module fixtures validate for all five variants in both presets', () => {
  const result = ws13.validateWs13ModuleFixtures(moduleFixtures);
  assert.equal(result.ok, true, ws13.formatWs13CompositionErrors(result.errors));
  assert.equal(result.schema, ws13.WS13_MODULE_FIXTURES_SCHEMA);
  assert.equal(result.version, ws13.WS13_MODULE_FIXTURES_VERSION);
  assert.deepEqual(result.errors, []);
  const counts = ws13.fixtureCaseCounts(moduleFixtures);
  for (const id of ws13.WS13_MODULE_IDS) {
    assert.ok((counts[id] ?? 0) >= 2, 'both-preset fixture cases required for ' + id);
  }
  for (const id of ws13.WS13_MODULE_IDS) {
    const presets = new Set(moduleFixtures.cases.filter(entry => entry.moduleId === id).map(entry => entry.preset));
    assert.deepEqual([...presets].sort(), ['fieldnote', 'signal'], id + ' must cover both presets');
  }
  assert.deepEqual(ws13.WS13_MODULE_IDS, [
    'about.editorial',
    'services.image-grid',
    'services.list',
    'features.card-grid',
    'features.alternating'
  ]);
});

test('WS13 module fixtures refuse unknown, unsafe, missing, oversized, secret and duplicate inputs', () => {
  const mutate = fn => {
    const copy = clone(moduleFixtures);
    fn(copy);
    return ws13.validateWs13ModuleFixtures(copy);
  };
  assert.ok(codes(mutate(doc => { doc.cases[0].moduleId = 'carousel.auto'; })).includes('unknown_ws13_module_id'));
  assert.ok(codes(mutate(doc => { doc.cases[6].props.items[0].title = 42; })).includes('title_invalid_type'));
  assert.ok(codes(mutate(doc => { doc.cases[6].props.extra = true; })).includes('unknown_prop'));
  assert.ok(codes(mutate(doc => { doc.cases[6].props.items = []; })).includes('items_required'));
  assert.ok(codes(mutate(doc => { doc.cases[6].props.items[0].unknown = 'x'; })).includes('unknown_prop'));
  assert.ok(codes(mutate(doc => { doc.cases[8].props.items = [doc.cases[8].props.items[0]]; })).includes('items_too_few'));
  assert.ok(codes(mutate(doc => { delete doc.cases[8].props.items[0].alt; })).includes('alt_required'));
  assert.ok(codes(mutate(doc => { doc.cases[8].props.items[0].alt = ''; })).includes('alt_required'));
  assert.ok(codes(mutate(doc => { doc.cases[6].props.items[0].title = '<script>alert(1)</script>'; }))
    .includes('forbidden_markup'));
  assert.ok(codes(mutate(doc => { doc.cases[6].props.items[0].description = 'x'.repeat(241); }))
    .includes('description_too_long'));
  assert.ok(codes(mutate(doc => { doc.cases[2].props.services = []; })).includes('services_required'));
  assert.ok(codes(mutate(doc => { doc.cases[2].props.services = ['x'.repeat(86)]; })).includes('service_too_long'));
  const token = 'ghp_' + 'a'.repeat(36);
  const secret = mutate(doc => { doc.cases[6].props.items[0].title = 'Secret ' + token; });
  assert.ok(codes(secret).includes('secret_detected'));
  assert.ok(!JSON.stringify(secret).includes(token), 'secret values must never be echoed');
  assert.ok(codes(mutate(doc => { doc.cases[0].scopeKey = 'user@example.com'; })).includes('invalid_fixture_scope_key'));
  assert.ok(codes(mutate(doc => { doc.cases[0].slot = 'bad slot'; })).includes('invalid_fixture_slot'));
  assert.ok(codes(mutate(doc => { doc.cases[0].instanceId = 'lo-000000000000'; })).includes('fixture_instance_id_mismatch'));
  assert.ok(codes(mutate(doc => { doc.cases[1].id = doc.cases[0].id; })).includes('duplicate_fixture_id'));
  assert.ok(codes(mutate(doc => { doc.cases[0].extra = true; })).includes('unknown_module_fixture_case_field'));
  assert.ok(codes(mutate(doc => { doc.schema = 'wrong'; })).includes('invalid_module_fixture_schema'));
  assert.ok(codes(mutate(doc => { doc.version = 2; })).includes('module_fixture_version_unsupported'));
  assert.ok(codes(mutate(doc => { delete doc.cases[0].props; })).includes('fixture_props_required'));
  assert.ok(codes(mutate(doc => { doc.cases[0].props = null; })).includes('fixture_props_invalid_type'));
  assert.ok(codes(mutate(doc => { doc.cases[0].note = 'x'.repeat(201); })).includes('invalid_fixture_note'));
});

test('fieldnote and signal WS13 site fixtures validate typed props and deterministic instance plans', () => {
  const fieldnoteResult = ws13.validateWs13Spec(fieldnote, { scopeKey: 'site:alder-rye' });
  assert.equal(fieldnoteResult.ok, true, ws13.formatWs13CompositionErrors(fieldnoteResult.errors));
  assert.equal(fieldnoteResult.specVersion, 2);
  assert.equal(fieldnoteResult.mode, 'typed-validated');
  assert.equal(fieldnoteResult.modules.length, 7);
  assert.equal(fieldnoteResult.pages.length, 1);
  assert.equal(fieldnoteResult.instancePlan.instances.length, 8);
  const about = fieldnoteResult.modules.find(entry => entry.id === 'about.editorial');
  assert.equal(about.schemaVersion, 1);
  assert.equal(about.props.name, 'Alder & Rye');
  assert.match(about.props.about, /fictional neighborhood bakery/);
  const imageGrid = fieldnoteResult.modules.find(entry => entry.id === 'services.image-grid');
  assert.deepEqual(imageGrid.props.services, ['Morning pastries', 'Seasonal loaves', 'Catering boxes']);
  const cardGrid = fieldnoteResult.modules.find(entry => entry.id === 'features.card-grid');
  assert.equal(cardGrid.props.items.length, 3);
  assert.equal(cardGrid.props.items[1].unknown, undefined);
  assert.equal(fieldnoteResult.normalized.modules.find(entry => entry.id === 'features.card-grid').props.items[0].title, 'Morning bake');
  assert.equal(fieldnoteResult.pages[0].modules.find(entry => entry.id === 'features.card-grid').props.items.length, 3);
  assert.equal(fieldnoteResult.ws13.schema, ws13.WS13_VALIDATION_SCHEMA);
  assert.equal(fieldnoteResult.ws13.validatedPropModules.length, 3);

  const siteFixtureIds = new Set([
    ...fieldnote.modules.map(entry => entry.id),
    ...signal.modules.map(entry => entry.id)
  ]);
  for (const id of ws13.WS13_MODULE_IDS) {
    assert.ok(siteFixtureIds.has(id), 'site fixtures must cover ' + id);
  }

  const signalResult = ws13.validateWs13Spec(signal, { scopeKey: 'site:northline' });
  assert.equal(signalResult.ok, true, ws13.formatWs13CompositionErrors(signalResult.errors));
  assert.deepEqual(signalResult.pages.map(page => page.page), ['index', 'about', 'services', 'contact']);
  assert.equal(signalResult.instancePlan.pages.length, 4);
  const ids = signalResult.instancePlan.instances.map(entry => entry.instanceId);
  assert.equal(new Set(ids).size, ids.length);
  const alternating = signalResult.modules.find(entry => entry.id === 'features.alternating');
  assert.equal(alternating.props.items.length, 2);
  assert.equal(alternating.props.items[0].alt, 'Measured shop fixture diagram in mineral tones');
  const aboutPage = signalResult.pages.find(page => page.page === 'about');
  assert.equal(aboutPage.modules[0].id, 'about.editorial');
  assert.equal(aboutPage.modules[0].props.name, 'Northline Works');
  const servicesPage = signalResult.pages.find(page => page.page === 'services');
  assert.equal(servicesPage.modules[0].id, 'services.list');
  assert.deepEqual(servicesPage.modules[0].props.services, [
    'Fixture repair',
    'Short-run welding',
    'Shop consultations',
    'Fixture finishing'
  ]);
  assert.equal(signalResult.ws13.validatedPropModules.length, 3);
});

test('spec-bound props and built-in props are refused; module-props enforce closed typed items', () => {
  const specBound = clone(fieldnote);
  specBound.modules[2].props = { name: 'Not allowed' };
  const specBoundResult = ws13.validateWs13Spec(specBound, { scopeKey: 'site:alder-rye' });
  assert.equal(specBoundResult.ok, false);
  const specBoundError = specBoundResult.errors.find(error => error.code === 'props_not_allowed_for_spec_bound');
  assert.ok(specBoundError);
  assert.equal(specBoundError.moduleId, 'about.editorial');
  assert.equal(specBoundError.moduleIndex, 2);
  assert.equal(specBoundError.page, 'index');
  assert.equal(specBoundError.path, 'spec.modules[2].props');

  const builtin = clone(fieldnote);
  builtin.modules[1].props = { heading: 'Not allowed' };
  const builtinResult = ws13.validateWs13Spec(builtin, { scopeKey: 'site:alder-rye' });
  assert.equal(builtinResult.ok, false);
  const builtinError = builtinResult.errors.find(error => error.code === 'props_not_allowed_for_builtin');
  assert.ok(builtinError);
  assert.equal(builtinError.moduleId, 'hero.editorial');
  assert.equal(builtinError.moduleIndex, 1);

  const badTitle = clone(fieldnote);
  badTitle.modules[4].props.items[0].title = 'Unsafe <b>bold</b>';
  const badTitleResult = ws13.validateWs13Spec(badTitle, { scopeKey: 'site:alder-rye' });
  assert.equal(badTitleResult.ok, false);
  const titleError = badTitleResult.errors.find(error => error.code === 'forbidden_markup');
  assert.ok(titleError);
  assert.equal(titleError.moduleId, 'features.card-grid');
  assert.equal(titleError.moduleIndex, 4);
  assert.equal(titleError.page, 'index');
  assert.equal(titleError.field, 'items[0].title');
  assert.match(titleError.path, /^spec\.modules\[4\]\.props\.items\[0\]\.title$/);

  const missingItems = clone(fieldnote);
  missingItems.modules[4].props = { heading: 'Missing items' };
  const missingResult = ws13.validateWs13Spec(missingItems, { scopeKey: 'site:alder-rye' });
  assert.equal(missingResult.ok, false);
  assert.ok(missingResult.errors.some(error => error.moduleId === 'features.card-grid' &&
    error.field === 'items' && error.code.includes('required')));

  const emptyItems = clone(fieldnote);
  emptyItems.modules[4].props.items = [];
  const emptyResult = ws13.validateWs13Spec(emptyItems, { scopeKey: 'site:alder-rye' });
  assert.equal(emptyResult.ok, false);
  assert.ok(emptyResult.errors.some(error => error.moduleId === 'features.card-grid' && error.code === 'items_required'));

  const tooMany = clone(fieldnote);
  tooMany.modules[4].props.items = Array.from({ length: 7 }, (_, index) => ({
    title: 'Item ' + (index + 1),
    description: 'Fixture description for item ' + (index + 1) + '.'
  }));
  const tooManyResult = ws13.validateWs13Spec(tooMany, { scopeKey: 'site:alder-rye' });
  assert.equal(tooManyResult.ok, false);
  assert.ok(tooManyResult.errors.some(error => error.moduleId === 'features.card-grid' && error.code === 'items_too_many'));

  const unknownField = clone(fieldnote);
  unknownField.modules[4].props.items[0].extra = 'nope';
  const unknownResult = ws13.validateWs13Spec(unknownField, { scopeKey: 'site:alder-rye' });
  assert.equal(unknownResult.ok, false);
  assert.ok(unknownResult.errors.some(error => error.moduleId === 'features.card-grid' &&
    error.code === 'unknown_prop' && error.field === 'items[0].extra'));

  const alternatingOne = clone(signal);
  alternatingOne.modules[2].props.items = [alternatingOne.modules[2].props.items[0]];
  const alternatingOneResult = ws13.validateWs13Spec(alternatingOne, { scopeKey: 'site:northline' });
  assert.equal(alternatingOneResult.ok, false);
  assert.ok(alternatingOneResult.errors.some(error => error.moduleId === 'features.alternating' && error.code === 'items_too_few'));

  const alternatingNoAlt = clone(signal);
  delete alternatingNoAlt.modules[2].props.items[0].alt;
  const alternatingNoAltResult = ws13.validateWs13Spec(alternatingNoAlt, { scopeKey: 'site:northline' });
  assert.equal(alternatingNoAltResult.ok, false);
  assert.ok(alternatingNoAltResult.errors.some(error => error.moduleId === 'features.alternating' &&
    error.code === 'alt_required' && error.field === 'items[0].alt'));

  const badShape = clone(fieldnote);
  badShape.modules[4].props = 'not an object';
  const badShapeResult = ws13.validateWs13Spec(badShape, { scopeKey: 'site:alder-rye' });
  assert.equal(badShapeResult.ok, false);
  assert.ok(badShapeResult.errors.some(error => error.code === 'props_invalid_type' && error.moduleId === 'features.card-grid'));

  const token = 'ghp_' + 'a'.repeat(36);
  const secret = clone(fieldnote);
  secret.modules[4].props.items[0].description = 'Fixture copy with ' + token;
  const secretResult = ws13.validateWs13Spec(secret, { scopeKey: 'site:alder-rye' });
  assert.equal(secretResult.ok, false);
  assert.ok(secretResult.errors.some(error => error.code === 'secret_detected'));
  assert.ok(!JSON.stringify(secretResult).includes(token), 'errors must not echo secret-like values');

  const display = ws13.formatWs13CompositionErrors(badTitleResult.errors);
  assert.match(display, /page index/);
  assert.match(display, /module 4 \(features\.card-grid\)/);
  assert.match(display, /field items\[0\]\.title/);
});

test('missing, blank, oversized or unsafe services and unsafe about copy are refused', () => {
  const noServices = clone(fieldnote);
  delete noServices.services;
  const noServicesResult = ws13.validateWs13Spec(noServices, { scopeKey: 'site:alder-rye' });
  assert.equal(noServicesResult.ok, false);
  assert.ok(noServicesResult.errors.some(error => error.code === 'services_required_for_module' &&
    error.moduleId === 'services.image-grid'));

  const emptyServices = clone(fieldnote);
  emptyServices.services = [];
  const emptyServicesResult = ws13.validateWs13Spec(emptyServices, { scopeKey: 'site:alder-rye' });
  assert.equal(emptyServicesResult.ok, false);
  assert.ok(emptyServicesResult.errors.some(error => error.code === 'services_required_for_module'));
  assert.ok(emptyServicesResult.errors.some(error => error.code === 'services_required' &&
    error.moduleId === 'services.image-grid'));

  const blankService = clone(fieldnote);
  blankService.services = ['Morning pastries', ''];
  const blankResult = ws13.validateWs13Spec(blankService, { scopeKey: 'site:alder-rye' });
  assert.equal(blankResult.ok, false);
  assert.ok(blankResult.errors.some(error => error.code === 'service_empty'));

  const tooManyServices = clone(fieldnote);
  tooManyServices.services = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven'];
  const tooManyResult = ws13.validateWs13Spec(tooManyServices, { scopeKey: 'site:alder-rye' });
  assert.equal(tooManyResult.ok, false);
  assert.ok(tooManyResult.errors.some(error => error.code === 'services_too_many'));

  const unsafeService = clone(fieldnote);
  unsafeService.services = ['Morning pastries', '<script>alert(1)</script>'];
  const unsafeResult = ws13.validateWs13Spec(unsafeService, { scopeKey: 'site:alder-rye' });
  assert.equal(unsafeResult.ok, false);
  assert.ok(unsafeResult.errors.some(error => error.code === 'forbidden_markup'));

  const unsafeAbout = clone(fieldnote);
  unsafeAbout.about = 'About with <b>markup</b>';
  const unsafeAboutResult = ws13.validateWs13Spec(unsafeAbout, { scopeKey: 'site:alder-rye' });
  assert.equal(unsafeAboutResult.ok, false);
  assert.ok(unsafeAboutResult.errors.some(error => error.code === 'forbidden_markup'));
});

test('registry isolation, forged registries, ordering, family and legacy rules stay enforced', () => {
  const defaultRefusal = ws5.validateSiteSpec(fieldnote, { registry: ws5.DEFAULT_MODULE_REGISTRY });
  assert.equal(defaultRefusal.ok, false);
  assert.ok(defaultRefusal.errors.some(error => error.code === 'unknown_module_id' && error.moduleId === 'about.editorial'));

  const rawExtended = ws5.validateSiteSpec(fieldnote, {
    registry: ws13.WS13_MODULE_REGISTRY,
    scopeKey: 'site:alder-rye'
  });
  assert.equal(rawExtended.ok, false);
  assert.ok(rawExtended.errors.some(error => error.code === 'unknown_module_field'));

  const forged = { ...ws13.WS13_MODULE_REGISTRY };
  const forgedResult = ws13.validateWs13Spec(fieldnote, { registry: forged, scopeKey: 'site:alder-rye' });
  assert.equal(forgedResult.ok, true);
  assert.equal(ws5.validateModuleRegistry(forged).ok, false);

  const duplicateFamily = clone(fieldnote);
  duplicateFamily.modules.splice(4, 0, { id: 'services.list' });
  const duplicateResult = ws13.validateWs13Spec(duplicateFamily, { scopeKey: 'site:alder-rye' });
  assert.equal(duplicateResult.ok, false);
  assert.ok(duplicateResult.errors.some(error => error.code === 'duplicate_module_family_on_page'));

  const missingShell = clone(fieldnote);
  missingShell.modules = missingShell.modules.filter(entry => entry.id !== 'footer.minimal');
  const missingShellResult = ws13.validateWs13Spec(missingShell, { scopeKey: 'site:alder-rye' });
  assert.equal(missingShellResult.ok, false);
  assert.ok(missingShellResult.errors.some(error => error.code === 'required_shell_count'));

  const unknownModule = clone(fieldnote);
  unknownModule.modules.splice(2, 0, { id: 'carousel.auto' });
  const unknownResult = ws13.validateWs13Spec(unknownModule, { scopeKey: 'site:alder-rye' });
  assert.equal(unknownResult.ok, false);
  assert.ok(unknownResult.errors.some(error => error.code === 'unknown_module_id' && error.moduleId === 'carousel.auto'));

  const legacy = { name: 'Legacy', tagline: 'Old', about: 'Old', services: 'One\nTwo', theme: 'ocean' };
  const legacyResult = ws13.validateWs13Spec(legacy, { scopeKey: 'site:legacy' });
  assert.equal(legacyResult.ok, true);
  assert.equal(legacyResult.mode, 'legacy-passthrough');
  assert.equal(legacyResult.specVersion, 1);
});
