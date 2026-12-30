// WS7 variant registry, fixtures and validation tests (M2 hub #313, work
// thread #333). Covers exactly the five WS7 variants, validated fixtures and
// representative negative/refusal cases.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws7 from '../../src/ws7-implement/index.mjs';
import * as ws5 from '../../src/ws5-implement/index.mjs';
import { deriveInstanceId } from '../../../../src/ws2-define/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const WS7_DIR = join(ROOT, 'packages/site-spec/src/ws7-implement');
const readJson = relative => JSON.parse(readFileSync(join(WS7_DIR, relative), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));

const fieldnoteSpec = readJson('fixtures/site-spec.ws7.fieldnote.json');
const signalSpec = readJson('fixtures/site-spec.ws7.signal.json');
const moduleFixtures = readJson('fixtures/module-fixtures.ws7.json');

test('WS7 catalog, registry and descriptors are scoped to exactly five variants', () => {
  assert.equal(ws7.WS7_SCHEMA, 'launch-and-own/ws7-implement');
  assert.equal(ws7.WS7_VERSION, 1);
  assert.deepEqual(ws7.WS7_VARIANT_IDS, [
    'navigation.classic',
    'footer.simple',
    'hero.split',
    'about.split-story',
    'services.icon-grid'
  ]);
  assert.equal(ws7.WS7_VARIANT_IDS.length, 5);
  assert.equal(ws7.WS7_MODULE_REGISTRY.moduleIds.length, 5);
  assert.deepEqual([...ws7.WS7_MODULE_REGISTRY.moduleIds], [...ws7.WS7_VARIANT_IDS]);
  assert.equal(ws7.WS7_RENDERER_IDS.length, 5);
  assert.deepEqual([...ws7.WS7_RENDERER_IDS], [...ws7.WS7_VARIANT_IDS]);

  for (const id of ws7.WS7_VARIANT_IDS) {
    const descriptor = ws7.WS7_MODULE_REGISTRY.get(id);
    assert.ok(descriptor, id + ' descriptor must exist');
    assert.equal(descriptor.id, id);
    assert.deepEqual(descriptor.bindings, [...ws7.WS7_VARIANTS[id].bindings]);
    assert.deepEqual([...descriptor.presetSupport], ['fieldnote', 'signal']);
    assert.equal(typeof ws7.WS7_RENDERERS[id], 'function');
  }
  assert.equal(ws7.WS7_MODULE_REGISTRY.get('navigation.classic').shellSlot, 'header');
  assert.equal(ws7.WS7_MODULE_REGISTRY.get('footer.simple').shellSlot, 'footer');
  assert.equal(ws7.WS7_MODULE_REGISTRY.get('hero.split').order, 'first-content');
  assert.deepEqual([...ws7.WS7_MODULE_REGISTRY.get('services.icon-grid').requires.contentFields], ['services']);
  assert.equal(ws7.WS7_MODULE_REGISTRY.has('header.bar'), false);
  assert.equal(ws7.WS7_MODULE_REGISTRY.has('faq.accordion'), false);
  assert.equal(ws7.WS7_MODULE_REGISTRY.has('cta.banner'), false);

  const catalog = ws7.buildVariantCatalog();
  assert.equal(catalog.schema, ws7.WS7_CATALOG_SCHEMA);
  assert.equal(catalog.variantCount, 5);
  assert.equal(catalog.variants.length, 5);
  assert.equal(catalog.registry.moduleCount, 5);
  assert.deepEqual(catalog.variantIds, ws7.WS7_VARIANT_IDS);
  assert.equal(catalog.behavior.keyboard.skipLink, '#main');
  assert.equal(catalog.behavior.keyboard.touchTargetMinimumPx, 44);
  assert.equal(catalog.behavior.mobile.narrowMaxPx, 640);
  assert.deepEqual(catalog.fixtures, ws7.WS7_FIXTURE_FILES);
  assert.equal(JSON.stringify(catalog), JSON.stringify(ws7.buildVariantCatalog()));
  assert.equal(catalog.variants.every(entry => entry.rendererAvailable === true), true);
});

test('both preset fixtures and the per-variant module fixture set validate', () => {
  const fieldnote = ws7.validateVariantFixtureSpec(fieldnoteSpec, {
    expectedPreset: 'fieldnote',
    expectedColorMode: 'light',
    expectedDensity: 'comfortable'
  });
  assert.equal(fieldnote.ok, true, fieldnote.errors.map(error => error.code + '@' + error.path).join(', '));
  assert.deepEqual(fieldnote.validation.normalized.modules.map(entry => entry.id), [
    'navigation.classic',
    'hero.split',
    'services.icon-grid',
    'about.split-story',
    'footer.simple'
  ]);
  assert.equal(fieldnote.validation.instancePlan.instances.length, 6);

  const signal = ws7.validateVariantFixtureSpec(signalSpec, {
    expectedPreset: 'signal',
    expectedColorMode: 'dark',
    expectedDensity: 'compact'
  });
  assert.equal(signal.ok, true, signal.errors.map(error => error.code + '@' + error.path).join(', '));
  assert.deepEqual(signal.validation.normalized.modules.map(entry => entry.id), [
    'navigation.classic',
    'hero.split',
    'about.split-story',
    'services.icon-grid',
    'footer.simple'
  ]);
  assert.equal(signal.validation.instancePlan.instances.length, 6);

  const set = ws7.validateVariantModuleFixtureSet(moduleFixtures);
  assert.equal(set.ok, true, set.errors.map(error => error.code + '@' + error.path).join(', '));
  assert.equal(moduleFixtures.cases.length, 5);
  assert.deepEqual(moduleFixtures.cases.map(entry => entry.moduleId), ws7.WS7_VARIANT_IDS);
  for (const entry of moduleFixtures.cases) {
    assert.equal(
      entry.instanceId,
      deriveInstanceId({ scopeKey: entry.scopeKey, slot: entry.slot, moduleId: entry.moduleId }),
      entry.id + ' instance id must derive deterministically'
    );
  }
  const digestA = ws7.variantModuleFixtureSetDigest(moduleFixtures);
  const digestB = ws7.variantModuleFixtureSetDigest(clone(moduleFixtures));
  assert.match(digestA, /^[a-f0-9]{64}$/);
  assert.equal(digestA, digestB);
  assert.notEqual(digestA, ws7.variantModuleFixtureSetDigest({ ...clone(moduleFixtures), recordedAt: '2026-12-31' }));
});

test('fixture mutations and out-of-scope fixture content are refused', () => {
  const wrongPreset = clone(fieldnoteSpec);
  wrongPreset.preset = 'signal';
  assert.ok(ws7.validateVariantFixtureSpec(wrongPreset, { expectedPreset: 'fieldnote' }).errors
    .some(error => error.code === 'fixture_preset_mismatch'));

  const missingVariant = clone(fieldnoteSpec);
  missingVariant.modules = missingVariant.modules.filter(entry => entry.id !== 'hero.split');
  assert.ok(ws7.validateVariantFixtureSpec(missingVariant).errors
    .some(error => error.code === 'fixture_module_scope_mismatch'));

  const unsafe = clone(fieldnoteSpec);
  unsafe.name = '<script>alert(1)</script>';
  const unsafeResult = ws7.validateVariantFixtureSpec(unsafe);
  assert.equal(unsafeResult.ok, false);
  assert.ok(unsafeResult.errors.some(error => error.code === 'forbidden_markup' || error.code === 'secret_detected'));

  const missingServices = clone(fieldnoteSpec);
  missingServices.services = [];
  const missingServicesResult = ws7.validateVariantFixtureSpec(missingServices);
  assert.equal(missingServicesResult.ok, false);
  assert.ok(missingServicesResult.errors.some(error => error.code === 'services_required_for_module'));

  const badInstance = clone(moduleFixtures);
  badInstance.cases[0].instanceId = 'lo-000000000000';
  assert.ok(ws7.validateVariantModuleFixtureSet(badInstance).errors
    .some(error => error.code === 'fixture_instance_mismatch'));

  const badClass = clone(moduleFixtures);
  badClass.cases[1].expected.classes = ['lo-footer', 'lo-footer-minimal', 'evil-class'];
  assert.ok(ws7.validateVariantModuleFixtureSet(badClass).errors
    .some(error => error.code === 'fixture_class_not_allowlisted'));

  const missingCase = clone(moduleFixtures);
  missingCase.cases = missingCase.cases.slice(0, 4);
  const missingResult = ws7.validateVariantModuleFixtureSet(missingCase);
  assert.ok(missingResult.errors.some(error => error.code === 'fixture_case_count_mismatch'));
  assert.ok(missingResult.errors.some(error => error.code === 'missing_fixture_module'));

  const unknownField = clone(moduleFixtures);
  unknownField.cases[0].unexpected = true;
  assert.ok(ws7.validateVariantModuleFixtureSet(unknownField).errors
    .some(error => error.code === 'unknown_case_field'));

  const badUrl = clone(moduleFixtures);
  badUrl.cases[0].expected.urls = [{ href: 'https://evil.example', kind: 'route' }];
  assert.ok(ws7.validateVariantModuleFixtureSet(badUrl).errors
    .some(error => error.code === 'fixture_url_invalid'));

  const secret = clone(moduleFixtures);
  secret.cases[0].props.name = 'ghp_123456789012345678901234567890123456';
  assert.ok(ws7.validateVariantModuleFixtureSet(secret).errors
    .some(error => error.code === 'secret_detected'));
});

test('valid variant composition accepts both fixtures and refuses representative negatives', () => {
  for (const spec of [fieldnoteSpec, signalSpec]) {
    const result = ws7.validateVariantComposition(spec, { scopeKey: 'site:ws7-validation' });
    assert.equal(result.ok, true, result.errors.map(error => error.code + '@' + error.path).join(', '));
    assert.equal(result.schema, ws7.WS7_VALIDATION_SCHEMA);
    assert.equal(result.errors.length, 0);
    assert.ok(result.dependencies.summary.modulesSatisfied === 5);
    assert.equal(result.dependencies.summary.missingCount, 0);
    assert.equal(result.scopeKeyProvided, true);
  }

  const legacy = clone(fieldnoteSpec);
  delete legacy.version;
  const legacyResult = ws7.validateVariantSite(legacy, { scopeKey: 'site:ws7-validation' });
  assert.equal(legacyResult.mode, 'legacy-passthrough');
  const legacyComposition = ws7.validateVariantComposition(legacy, { scopeKey: 'site:ws7-validation' });
  assert.equal(legacyComposition.ok, false);
  assert.ok(legacyComposition.errors.some(error => error.code === 'legacy_spec_not_composable'));

  const missingScope = ws7.validateVariantComposition(fieldnoteSpec);
  assert.equal(missingScope.ok, false);
  assert.ok(missingScope.errors.some(error => error.code === 'scope_key_required'));

  const badScope = ws7.validateVariantComposition(fieldnoteSpec, { scopeKey: 'user@example.com' });
  assert.equal(badScope.ok, false);
  assert.ok(badScope.errors.some(error => error.code === 'invalid_scope_key'));

  const unknownModule = clone(fieldnoteSpec);
  unknownModule.modules.splice(2, 0, { id: 'faq.accordion' });
  const unknownResult = ws7.validateVariantComposition(unknownModule, { scopeKey: 'site:ws7-validation' });
  assert.equal(unknownResult.ok, false);
  assert.ok(unknownResult.errors.some(error => error.code === 'unknown_module_id' && error.moduleId === 'faq.accordion'));

  const frozenModule = clone(fieldnoteSpec);
  frozenModule.modules[0] = { id: 'header.centered' };
  const frozenResult = ws7.validateVariantComposition(frozenModule, { scopeKey: 'site:ws7-validation' });
  assert.equal(frozenResult.ok, false);
  assert.ok(frozenResult.errors.some(error => error.code === 'unknown_module_id' && error.moduleId === 'header.centered'));

  const extended = ws5.extendModuleRegistry(ws7.WS7_MODULE_REGISTRY, [
    ws5.defineModuleDescriptor({
      id: 'faq.accordion',
      kind: 'content',
      fields: { heading: ws5.textField({ required: true, maxChars: 80 }) },
      presetSupport: ['fieldnote', 'signal']
    })
  ]);
  const outsideSpec = {
    version: 2,
    name: 'Alder & Rye',
    preset: 'fieldnote',
    modules: [
      { id: 'navigation.classic' },
      { id: 'hero.split' },
      { id: 'faq.accordion' },
      { id: 'footer.simple' }
    ]
  };
  const outsideResult = ws7.validateVariantComposition(outsideSpec, {
    scopeKey: 'site:ws7-validation',
    registry: extended
  });
  assert.equal(outsideResult.ok, false);
  assert.ok(outsideResult.errors.some(error => error.code === 'module_outside_ws7_scope' && error.moduleId === 'faq.accordion'));

  const noServices = clone(fieldnoteSpec);
  noServices.services = [];
  const noServicesResult = ws7.validateVariantComposition(noServices, { scopeKey: 'site:ws7-validation' });
  assert.equal(noServicesResult.ok, false);
  assert.ok(noServicesResult.errors.some(error => error.code === 'services_required_for_module'));

  const duplicate = clone(fieldnoteSpec);
  duplicate.modules.push({ id: 'services.icon-grid' });
  const duplicateResult = ws7.validateVariantComposition(duplicate, { scopeKey: 'site:ws7-validation' });
  assert.equal(duplicateResult.ok, false);
  assert.ok(duplicateResult.errors.some(error => error.code === 'duplicate_module'));

  const wrongOrder = clone(fieldnoteSpec);
  wrongOrder.modules = [
    { id: 'footer.simple' },
    { id: 'hero.split' },
    { id: 'services.icon-grid' },
    { id: 'navigation.classic' }
  ];
  const orderResult = ws7.validateVariantComposition(wrongOrder, { scopeKey: 'site:ws7-validation' });
  assert.equal(orderResult.ok, false);
  assert.ok(orderResult.errors.some(error => error.code === 'header_must_be_first'));
  assert.ok(orderResult.errors.some(error => error.code === 'footer_must_be_last'));

  const badPage = clone(fieldnoteSpec);
  badPage.modules[0] = { id: 'navigation.classic', page: 'index' };
  const badPageResult = ws7.validateVariantComposition(badPage, { scopeKey: 'site:ws7-validation' });
  assert.equal(badPageResult.ok, false);
  assert.ok(badPageResult.errors.some(error => error.code === 'shell_page_must_be_all'));

  const safeText = clone(fieldnoteSpec);
  safeText.name = 'Bad <img src=x onerror=alert(1)>';
  const safeTextResult = ws7.validateVariantComposition(safeText, { scopeKey: 'site:ws7-validation' });
  assert.equal(safeTextResult.ok, false);
  assert.ok(safeTextResult.errors.some(error => ['forbidden_markup', 'forbidden_event_handler', 'forbidden_url_in_copy'].includes(error.code)));

  const unknownSpecField = clone(fieldnoteSpec);
  unknownSpecField.extra = 'nope';
  const unknownFieldResult = ws7.validateVariantComposition(unknownSpecField, { scopeKey: 'site:ws7-validation' });
  assert.equal(unknownFieldResult.ok, false);
  assert.ok(unknownFieldResult.errors.some(error => error.code === 'unknown_field'));

  const unknownRenderer = ws7.validateVariantComposition(fieldnoteSpec, {
    scopeKey: 'site:ws7-validation',
    renderers: { 'cta.banner': () => ({ tag: 'section', classes: ['lo-section'], html: '' }) }
  });
  assert.equal(unknownRenderer.ok, false);
  assert.ok(unknownRenderer.errors.some(error => error.code === 'invalid_renderers'));
});

test('variant descriptors refuse invalid fields, bindings and config', () => {
  const duplicate = ws5.defineModuleDescriptor({
    id: 'navigation.classic',
    kind: 'shell',
    shellSlot: 'header',
    fields: { name: ws5.textField({ required: true, maxChars: 80 }) },
    bindings: ['name'],
    presetSupport: ['fieldnote', 'signal']
  });
  assert.throws(
    () => ws5.createModuleRegistry([...ws7.WS7_MODULES, duplicate]),
    error => error.code === 'duplicate_module_id',
    're-registering a WS7 id in one registry is refused'
  );
  assert.equal(ws7.WS7_CONTRACT.variants.length, 5);
  assert.deepEqual(ws7.WS7_CONTRACT.boundaries.runtimeChanges, []);
  assert.equal(ws7.WS7_CONTRACT.boundaries.sharedFilesEdited, false);
  assert.equal(ws7.WS7_DEPENDENCIES.requires.includes('ws6-implement@1'), true);
  assert.deepEqual(ws7.WS7_DEPENDENCIES.packageDependenciesAdded, []);
  assert.deepEqual(ws7.WS7_DEPENDENCIES.externalRuntimeDependencies, []);
});
