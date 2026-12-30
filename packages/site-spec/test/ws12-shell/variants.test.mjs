// WS12 variant registry, fixtures and validation tests (M3 hub #313, work
// thread #356). Covers exactly the five WS12 variants, validated fixtures and
// representative negative/refusal cases.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws12 from '../../src/ws12-shell/index.mjs';
import * as ws5 from '../../src/ws5-implement/index.mjs';
import { deriveInstanceId } from '../../../../src/ws2-define/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const WS12_DIR = join(ROOT, 'packages/site-spec/src/ws12-shell');
const readJson = relative => JSON.parse(readFileSync(join(WS12_DIR, relative), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));

const fieldnoteSpec = readJson('fixtures/site-spec.ws12.fieldnote.json');
const signalSpec = readJson('fixtures/site-spec.ws12.signal.json');
const moduleFixtures = readJson('fixtures/module-fixtures.ws12.json');

const FIELDS = ['navigation.centered', 'hero.centered', 'footer.multi-column'];
const SIGNAL_FIELDS = ['navigation.overlay', 'hero.centered', 'hero.slider', 'footer.multi-column'];

test('WS12 catalog, registry and descriptors are scoped to exactly five variants', () => {
  assert.equal(ws12.WS12_SCHEMA, 'launch-and-own/ws12-shell');
  assert.equal(ws12.WS12_VERSION, 1);
  assert.deepEqual(ws12.WS12_VARIANT_IDS, [
    'navigation.centered',
    'navigation.overlay',
    'footer.multi-column',
    'hero.centered',
    'hero.slider'
  ]);
  assert.equal(ws12.WS12_VARIANT_IDS.length, 5);
  assert.equal(ws12.WS12_MODULE_REGISTRY.moduleIds.length, 5);
  assert.deepEqual([...ws12.WS12_MODULE_REGISTRY.moduleIds], [...ws12.WS12_VARIANT_IDS]);
  assert.equal(ws12.WS12_RENDERER_IDS.length, 5);
  assert.deepEqual([...ws12.WS12_RENDERER_IDS], [...ws12.WS12_VARIANT_IDS]);

  for (const id of ws12.WS12_VARIANT_IDS) {
    const descriptor = ws12.WS12_MODULE_REGISTRY.get(id);
    assert.ok(descriptor, id + ' descriptor must exist');
    assert.equal(descriptor.id, id);
    assert.deepEqual(descriptor.bindings, [...ws12.WS12_VARIANTS[id].bindings]);
    assert.deepEqual([...descriptor.presetSupport], ['fieldnote', 'signal']);
    assert.equal(typeof ws12.WS12_RENDERERS[id], 'function');
    assert.equal(ws12.WS12_VARIANTS[id].propsMode,
      id === 'hero.slider' ? 'module-props' : 'spec-bound');
  }
  assert.equal(ws12.WS12_MODULE_REGISTRY.get('navigation.centered').shellSlot, 'header');
  assert.equal(ws12.WS12_MODULE_REGISTRY.get('navigation.overlay').shellSlot, 'header');
  assert.equal(ws12.WS12_MODULE_REGISTRY.get('footer.multi-column').shellSlot, 'footer');
  assert.equal(ws12.WS12_MODULE_REGISTRY.get('hero.centered').order, 'first-content');
  assert.equal(ws12.WS12_MODULE_REGISTRY.get('hero.slider').order, 'first-content');
  const slidesField = ws12.WS12_FIELD_SCHEMAS['hero.slider'].slides;
  assert.equal(slidesField.type, 'objectList');
  assert.equal(slidesField.minItems, 2);
  assert.equal(slidesField.maxItems, 4);
  assert.equal(slidesField.fields.alt.required, true);

  assert.equal(ws5.DEFAULT_MODULE_REGISTRY.has('navigation.centered'), false);
  assert.equal(ws5.DEFAULT_MODULE_REGISTRY.has('hero.slider'), false);
  assert.equal(ws12.WS12_MODULE_REGISTRY.has('navigation.classic'), false);
  assert.equal(ws12.WS12_MODULE_REGISTRY.has('footer.simple'), false);
  assert.equal(ws12.WS12_MODULE_REGISTRY.has('faq.accordion'), false);

  const catalog = ws12.buildWs12Catalog();
  assert.equal(catalog.schema, ws12.WS12_CATALOG_SCHEMA);
  assert.equal(catalog.variantCount, 5);
  assert.equal(catalog.variants.length, 5);
  assert.equal(catalog.registry.moduleCount, 5);
  assert.deepEqual(catalog.variantIds, ws12.WS12_VARIANT_IDS);
  assert.equal(catalog.variants.every(entry => entry.rendererAvailable === true), true);
  assert.equal(catalog.behavior.slider.policy, 'manual-only');
  assert.equal(catalog.behavior.slider.autoplay, false);
  assert.equal(catalog.behavior.slider.pauseControl, 'not-emitted-manual-only');
  assert.match(catalog.behavior.slider.pauseRequirement, /fake pause button is prohibited/);
  assert.equal(catalog.behavior.keyboard.skipLink, '#main');
  assert.equal(catalog.behavior.keyboard.touchTargetMinimumPx, 44);
  assert.equal(catalog.behavior.mobile.narrowMaxPx, 640);
  assert.deepEqual(catalog.fixtures, ws12.WS12_FIXTURE_FILES);
  assert.equal(JSON.stringify(catalog), JSON.stringify(ws12.buildWs12Catalog()));
});

test('both preset fixtures and the per-variant module fixture set validate', () => {
  const fieldnote = ws12.validateWs12FixtureSpec(fieldnoteSpec, {
    expectedPreset: 'fieldnote',
    expectedColorMode: 'light',
    expectedDensity: 'comfortable',
    expectedModules: FIELDS
  });
  assert.equal(fieldnote.ok, true, fieldnote.errors.map(error => error.code + '@' + error.path).join(', '));
  assert.deepEqual(fieldnote.validation.normalized.modules.map(entry => entry.id), [
    'navigation.centered',
    'hero.centered',
    'footer.multi-column'
  ]);
  assert.equal(fieldnote.validation.instancePlan.instances.length, 4);

  const signal = ws12.validateWs12FixtureSpec(signalSpec, {
    expectedPreset: 'signal',
    expectedColorMode: 'dark',
    expectedDensity: 'compact',
    expectedModules: SIGNAL_FIELDS
  });
  assert.equal(signal.ok, true, signal.errors.map(error => error.code + '@' + error.path).join(', '));
  assert.deepEqual([...new Set(signal.validation.normalized.modules.map(entry => entry.id))].sort(), [
    'footer.multi-column',
    'hero.centered',
    'hero.slider',
    'navigation.overlay'
  ]);
  assert.equal(signal.validation.instancePlan.pages.length, 4);
  const sliderModule = signal.validation.modules.find(entry => entry.id === 'hero.slider');
  assert.equal(sliderModule.props.slides.length, 3);

  const set = ws12.validateWs12ModuleFixtureSet(moduleFixtures);
  assert.equal(set.ok, true, set.errors.map(error => error.code + '@' + error.path).join(', '));
  assert.equal(moduleFixtures.cases.length, 5);
  assert.deepEqual(moduleFixtures.cases.map(entry => entry.moduleId), ws12.WS12_VARIANT_IDS);
  for (const entry of moduleFixtures.cases) {
    assert.equal(
      entry.instanceId,
      deriveInstanceId({ scopeKey: entry.scopeKey, slot: entry.slot, moduleId: entry.moduleId }),
      entry.id + ' instance id must derive deterministically'
    );
  }
  const digestA = ws12.ws12ModuleFixtureSetDigest(moduleFixtures);
  const digestB = ws12.ws12ModuleFixtureSetDigest(clone(moduleFixtures));
  assert.match(digestA, /^[a-f0-9]{64}$/);
  assert.equal(digestA, digestB);
  assert.notEqual(digestA, ws12.ws12ModuleFixtureSetDigest({ ...clone(moduleFixtures), recordedAt: '2026-12-31' }));
});

test('fixture mutations and out-of-scope fixture content are refused', () => {
  const wrongPreset = clone(fieldnoteSpec);
  wrongPreset.preset = 'signal';
  assert.ok(ws12.validateWs12FixtureSpec(wrongPreset, { expectedPreset: 'fieldnote' }).errors
    .some(error => error.code === 'fixture_preset_mismatch'));

  const mismatchVariant = ws12.validateWs12FixtureSpec(fieldnoteSpec, {
    expectedModules: [...FIELDS, 'hero.slider']
  });
  assert.ok(mismatchVariant.errors.some(error => error.code === 'fixture_module_scope_mismatch'));
  const missingContent = clone(fieldnoteSpec);
  missingContent.modules = missingContent.modules.filter(entry => entry.id !== 'hero.centered');
  assert.ok(ws12.validateWs12FixtureSpec(missingContent, { expectedModules: FIELDS }).errors
    .some(error => error.code === 'missing_page_content'));

  const unsafe = clone(fieldnoteSpec);
  unsafe.name = '<script>alert(1)</script>';
  const unsafeResult = ws12.validateWs12FixtureSpec(unsafe);
  assert.equal(unsafeResult.ok, false);
  assert.ok(unsafeResult.errors.some(error => error.code === 'forbidden_markup' || error.code === 'secret_detected'));

  const oneSlide = clone(signalSpec);
  oneSlide.modules.find(entry => entry.id === 'hero.slider').props.slides =
    oneSlide.modules.find(entry => entry.id === 'hero.slider').props.slides.slice(0, 1);
  const oneSlideResult = ws12.validateWs12FixtureSpec(oneSlide);
  assert.equal(oneSlideResult.ok, false);
  assert.ok(oneSlideResult.errors.some(error => error.code === 'slides_too_few'));

  const fiveSlides = clone(signalSpec);
  const baseSlides = fiveSlides.modules.find(entry => entry.id === 'hero.slider').props.slides;
  fiveSlides.modules.find(entry => entry.id === 'hero.slider').props.slides =
    [...baseSlides, ...baseSlides].slice(0, 5);
  assert.ok(ws12.validateWs12FixtureSpec(fiveSlides).errors
    .some(error => error.code === 'slides_too_many'));

  const missingAlt = clone(signalSpec);
  delete missingAlt.modules.find(entry => entry.id === 'hero.slider').props.slides[0].alt;
  assert.ok(ws12.validateWs12FixtureSpec(missingAlt).errors
    .some(error => error.code === 'alt_required'));

  const badInstance = clone(moduleFixtures);
  badInstance.cases[0].instanceId = 'lo-000000000000';
  assert.ok(ws12.validateWs12ModuleFixtureSet(badInstance).errors
    .some(error => error.code === 'fixture_instance_mismatch'));

  const badClass = clone(moduleFixtures);
  badClass.cases[1].expected.classes = ['lo-header', 'lo-header-bar', 'evil-class'];
  assert.ok(ws12.validateWs12ModuleFixtureSet(badClass).errors
    .some(error => error.code === 'fixture_class_not_allowlisted'));

  const missingCase = clone(moduleFixtures);
  missingCase.cases = missingCase.cases.slice(0, 4);
  const missingResult = ws12.validateWs12ModuleFixtureSet(missingCase);
  assert.ok(missingResult.errors.some(error => error.code === 'fixture_case_count_mismatch'));
  assert.ok(missingResult.errors.some(error => error.code === 'missing_fixture_module'));

  const unknownField = clone(moduleFixtures);
  unknownField.cases[0].unexpected = true;
  assert.ok(ws12.validateWs12ModuleFixtureSet(unknownField).errors
    .some(error => error.code === 'unknown_case_field'));

  const badUrl = clone(moduleFixtures);
  badUrl.cases[0].expected.urls = [{ href: 'https://evil.example', kind: 'route' }];
  assert.ok(ws12.validateWs12ModuleFixtureSet(badUrl).errors
    .some(error => error.code === 'fixture_url_invalid'));

  const secret = clone(moduleFixtures);
  secret.cases[0].props.name = 'ghp_123456789012345678901234567890123456';
  assert.ok(ws12.validateWs12ModuleFixtureSet(secret).errors
    .some(error => error.code === 'secret_detected'));
});

test('valid variant composition accepts both fixtures and refuses representative negatives', () => {
  for (const [spec, modules] of [[fieldnoteSpec, FIELDS], [signalSpec, SIGNAL_FIELDS]]) {
    const result = ws12.validateWs12ForComposition(spec, { scopeKey: 'site:ws12-validation' });
    assert.equal(result.ok, true, result.errors.map(error => error.code + '@' + error.path).join(', '));
    assert.equal(result.schema, ws12.WS12_VALIDATION_SCHEMA);
    assert.equal(result.errors.length, 0);
    assert.equal(result.dependencies.summary.missingCount, 0);
    assert.equal(result.scopeKeyProvided, true);
    assert.ok(modules.length >= 3);
  }

  const legacy = clone(fieldnoteSpec);
  delete legacy.version;
  const legacyResult = ws12.validateWs12Spec(legacy, { scopeKey: 'site:ws12-validation' });
  assert.equal(legacyResult.mode, 'legacy-passthrough');
  const legacyComposition = ws12.validateWs12ForComposition(legacy, { scopeKey: 'site:ws12-validation' });
  assert.equal(legacyComposition.ok, false);
  assert.ok(legacyComposition.errors.some(error => error.code === 'legacy_spec_not_composable'));

  const missingScope = ws12.validateWs12ForComposition(fieldnoteSpec);
  assert.equal(missingScope.ok, false);
  assert.ok(missingScope.errors.some(error => error.code === 'scope_key_required'));

  const badScope = ws12.validateWs12ForComposition(fieldnoteSpec, { scopeKey: 'user@example.com' });
  assert.equal(badScope.ok, false);
  assert.ok(badScope.errors.some(error => error.code === 'invalid_scope_key'));

  const unknownModule = clone(fieldnoteSpec);
  unknownModule.modules.splice(2, 0, { id: 'faq.accordion' });
  const unknownResult = ws12.validateWs12ForComposition(unknownModule, { scopeKey: 'site:ws12-validation' });
  assert.equal(unknownResult.ok, false);
  assert.ok(unknownResult.errors.some(error => error.code === 'unknown_module_id' && error.moduleId === 'faq.accordion'));

  const frozenModule = clone(fieldnoteSpec);
  frozenModule.modules[0] = { id: 'header.centered' };
  const frozenResult = ws12.validateWs12ForComposition(frozenModule, { scopeKey: 'site:ws12-validation' });
  assert.equal(frozenResult.ok, false);
  assert.ok(frozenResult.errors.some(error => error.code === 'unknown_module_id' && error.moduleId === 'header.centered'));

  const duplicateHeader = clone(fieldnoteSpec);
  duplicateHeader.modules.unshift({ id: 'navigation.overlay' });
  const duplicateHeaderResult = ws12.validateWs12ForComposition(duplicateHeader, { scopeKey: 'site:ws12-validation' });
  assert.equal(duplicateHeaderResult.ok, false);
  assert.ok(duplicateHeaderResult.errors.some(error => error.code === 'required_shell_count'));

  const duplicate = clone(fieldnoteSpec);
  duplicate.modules.splice(1, 0, { id: 'hero.centered' });
  const duplicateResult = ws12.validateWs12ForComposition(duplicate, { scopeKey: 'site:ws12-validation' });
  assert.equal(duplicateResult.ok, false);
  assert.ok(duplicateResult.errors.some(error => error.code === 'duplicate_module'));

  const wrongOrder = clone(fieldnoteSpec);
  wrongOrder.modules = [
    { id: 'footer.multi-column' },
    { id: 'hero.centered' },
    { id: 'navigation.centered' }
  ];
  const orderResult = ws12.validateWs12ForComposition(wrongOrder, { scopeKey: 'site:ws12-validation' });
  assert.equal(orderResult.ok, false);
  assert.ok(orderResult.errors.some(error => error.code === 'header_must_be_first'));
  assert.ok(orderResult.errors.some(error => error.code === 'footer_must_be_last'));

  const badPage = clone(fieldnoteSpec);
  badPage.modules[0] = { id: 'navigation.centered', page: 'index' };
  const badPageResult = ws12.validateWs12ForComposition(badPage, { scopeKey: 'site:ws12-validation' });
  assert.equal(badPageResult.ok, false);
  assert.ok(badPageResult.errors.some(error => error.code === 'shell_page_must_be_all'));

  const propsOnSpecBound = clone(fieldnoteSpec);
  propsOnSpecBound.modules[0].props = { name: 'Injected' };
  const propsResult = ws12.validateWs12ForComposition(propsOnSpecBound, { scopeKey: 'site:ws12-validation' });
  assert.equal(propsResult.ok, false);
  assert.ok(propsResult.errors.some(error => error.code === 'props_not_allowed_for_spec_bound'));

  const missingSlides = clone(signalSpec);
  delete missingSlides.modules.find(entry => entry.id === 'hero.slider').props;
  const missingSlidesResult = ws12.validateWs12ForComposition(missingSlides, { scopeKey: 'site:ws12-validation' });
  assert.equal(missingSlidesResult.ok, false);
  assert.ok(missingSlidesResult.errors.some(error => error.code === 'slides_required'));

  const unknownSlideProp = clone(signalSpec);
  unknownSlideProp.modules.find(entry => entry.id === 'hero.slider').props.slides[0].autoplay = true;
  assert.ok(ws12.validateWs12ForComposition(unknownSlideProp, { scopeKey: 'site:ws12-validation' }).errors
    .some(error => error.code === 'unknown_prop'));

  const safeText = clone(fieldnoteSpec);
  safeText.name = 'Bad <img src=x onerror=alert(1)>';
  const safeTextResult = ws12.validateWs12ForComposition(safeText, { scopeKey: 'site:ws12-validation' });
  assert.equal(safeTextResult.ok, false);
  assert.ok(safeTextResult.errors.some(error => ['forbidden_markup', 'forbidden_event_handler', 'forbidden_url_in_copy'].includes(error.code)));

  const unknownSpecField = clone(fieldnoteSpec);
  unknownSpecField.extra = 'nope';
  const unknownFieldResult = ws12.validateWs12ForComposition(unknownSpecField, { scopeKey: 'site:ws12-validation' });
  assert.equal(unknownFieldResult.ok, false);
  assert.ok(unknownFieldResult.errors.some(error => error.code === 'unknown_field'));

  const unknownRenderer = ws12.validateWs12ForComposition(fieldnoteSpec, {
    scopeKey: 'site:ws12-validation',
    renderers: { 'faq.accordion': () => ({ tag: 'section', classes: ['lo-section'], html: '' }) }
  });
  assert.equal(unknownRenderer.ok, false);
  assert.ok(unknownRenderer.errors.some(error => error.code === 'invalid_renderers'));
});

test('variant descriptors refuse invalid fields, bindings and duplicate ids', () => {
  const duplicate = ws5.defineModuleDescriptor({
    id: 'navigation.centered',
    kind: 'shell',
    shellSlot: 'header',
    fields: { name: ws5.textField({ required: true, maxChars: 80 }) },
    bindings: ['name'],
    presetSupport: ['fieldnote', 'signal']
  });
  assert.throws(
    () => ws5.createModuleRegistry([...ws12.WS12_MODULE_DESCRIPTORS, duplicate]),
    error => error.code === 'duplicate_module_id',
    're-registering a WS12 id in one registry is refused'
  );
  assert.equal(ws12.WS12_CONTRACT.variants.length, 5);
  assert.deepEqual([...ws12.WS12_CONTRACT.boundaries.runtimeChanges], []);
  assert.equal(ws12.WS12_CONTRACT.boundaries.sharedFilesEdited, false);
  assert.equal(ws12.WS12_DEPENDENCIES.requires.includes('ws6-implement@1'), true);
  assert.deepEqual([...ws12.WS12_DEPENDENCIES.packageDependenciesAdded], []);
  assert.deepEqual([...ws12.WS12_DEPENDENCIES.externalRuntimeDependencies], []);
});
