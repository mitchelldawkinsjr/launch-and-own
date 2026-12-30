// WS5 typed module registry tests: built-ins, custom registration, duplicate,
// incompatible and prototype-shadowing refusal, registered-modules-only
// validation (hub #313, #331).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as ws5 from '../../src/ws5-implement/index.mjs';
import { MODULE_IDS, MODULE_VARIANTS, PRESET_IDS, PRESETS } from '../../../../src/ws2-define/index.mjs';
import { MODULE_PROP_SCHEMAS } from '../../../../src/ws3-define/index.mjs';

const VARIANT_INDEX = Object.fromEntries(MODULE_VARIANTS.map(variant => [variant.id, variant]));

test('default registry registers all 14 frozen WS2/WS3 module variants', () => {
  const registry = ws5.DEFAULT_MODULE_REGISTRY;
  assert.equal(registry.schema, 'launch-and-own/module-registry');
  assert.equal(registry.version, 1);
  assert.equal(registry.contractVersion, 1);
  assert.equal(registry.id, ws5.DEFAULT_REGISTRY_ID);
  assert.deepEqual(registry.moduleIds, MODULE_IDS);
  assert.equal(registry.modules.length, 14);
  assert.deepEqual(ws5.validateModuleRegistry(registry), { ok: true, errors: [] });
  assert.equal(ws5.isModuleRegistry(registry), true);
  assert.ok(Object.isFrozen(registry));
  assert.ok(Object.isFrozen(registry.modules));
  assert.match(registry.digest, /^[a-f0-9]{64}$/);

  for (const moduleId of MODULE_IDS) {
    assert.equal(registry.has(moduleId), true);
    const descriptor = ws5.getRegisteredModule(registry, moduleId);
    assert.equal(descriptor.id, moduleId);
    assert.equal(descriptor.schema, ws5.MODULE_DESCRIPTOR_SCHEMA);
    assert.deepEqual(descriptor.presetSupport, PRESET_IDS.filter(preset => PRESETS[preset].supportedModuleIds.includes(moduleId)));
    assert.deepEqual(descriptor.bindings, VARIANT_INDEX[moduleId].bindings);
    assert.equal(descriptor.requires.assets, 'none');
    assert.equal(descriptor.propSchema.schema, ws5.TYPED_SCHEMA_SCHEMA);
    assert.equal(descriptor.propSchema.version, MODULE_PROP_SCHEMAS[moduleId].version);
    assert.ok(descriptor.propSchema.fieldNames.length > 0);
    if (moduleId === 'contact.form') {
      assert.equal(descriptor.requires.attachment, 'contactForm');
      assert.equal(descriptor.shellSlot, null);
    }
    if (moduleId.startsWith('header.')) assert.equal(descriptor.shellSlot, 'header');
    if (moduleId.startsWith('footer.')) assert.equal(descriptor.shellSlot, 'footer');
    if (moduleId.startsWith('services.')) assert.deepEqual(descriptor.requires.contentFields, ['services']);
  }
  assert.equal(registry.has('constructor'), false);
  assert.equal(registry.has('__proto__'), false);
  assert.equal(registry.get('__proto__'), null);
  assert.equal(registry.has('faq.accordion'), false);
  assert.deepEqual(ws5.listRegisteredModules(registry).map(entry => entry.id), MODULE_IDS);
  assert.equal(ws5.describeModuleDescriptor(registry.get('hero.split')).id, 'hero.split');
});

test('registry digest is deterministic regardless of registration order', () => {
  const reversed = ws5.createModuleRegistry([...ws5.BUILT_IN_MODULES].reverse(), { id: 'test.reversed' });
  assert.equal(reversed.digest, ws5.DEFAULT_MODULE_REGISTRY.digest);
  assert.equal(ws5.registryDigest(ws5.BUILT_IN_MODULES), ws5.DEFAULT_MODULE_REGISTRY.digest);
  const rebuilt = ws5.createModuleRegistry(ws5.BUILT_IN_MODULES, { id: ws5.DEFAULT_REGISTRY_ID });
  assert.equal(rebuilt.digest, ws5.DEFAULT_MODULE_REGISTRY.digest);
  assert.throws(() => ws5.createModuleRegistry(ws5.BUILT_IN_MODULES, { version: 2 }), error => error.code === 'registry_version_unsupported');
  assert.throws(() => ws5.createModuleRegistry(ws5.BUILT_IN_MODULES, { contractVersion: 2 }), error => error.code === 'contract_version_unsupported');
  assert.throws(() => ws5.createModuleRegistry(ws5.BUILT_IN_MODULES, { nope: true }), /Unknown createModuleRegistry option/);
  assert.throws(() => ws5.createModuleRegistry('nope'), error => error.code === 'invalid_registry_modules');
  const fake = ws5.createModuleRegistry([...ws5.BUILT_IN_MODULES], { id: 'test.fake' });
  assert.throws(() => ws5.extendModuleRegistry('nope', []), error => error.code === 'invalid_registry');
  assert.throws(() => ws5.extendModuleRegistry(fake, 'nope'), error => error.code === 'invalid_registry_modules');
});

test('forged registry objects are refused before any method is invoked', () => {
  let calls = 0;
  const forged = {
    schema: 'launch-and-own/module-registry',
    version: 1,
    contractVersion: 1,
    id: 'forged',
    modules: ws5.BUILT_IN_MODULES,
    moduleIds: ws5.DEFAULT_MODULE_REGISTRY.moduleIds,
    digest: ws5.DEFAULT_MODULE_REGISTRY.digest,
    has() { calls += 1; return true; },
    get() { calls += 1; return ws5.BUILT_IN_MODULES[0]; },
    list() { calls += 1; return ws5.BUILT_IN_MODULES; }
  };
  const validation = ws5.validateModuleRegistry(forged);
  assert.equal(validation.ok, false);
  assert.equal(validation.errors[0].code, 'invalid_registry');
  assert.equal(ws5.isModuleRegistry(forged), false);
  assert.equal(calls, 0);
  const spread = { ...ws5.DEFAULT_MODULE_REGISTRY };
  assert.equal(ws5.isModuleRegistry(spread), false, 'non-enumerable registry brand must not copy through spread');
  const spec = {
    version: 2,
    name: 'Alder & Rye',
    preset: 'fieldnote',
    modules: [
      { id: 'header.centered' },
      { id: 'hero.editorial' },
      { id: 'footer.minimal' }
    ]
  };
  const result = ws5.validateSiteSpec(spec, { registry: forged });
  assert.equal(result.ok, false);
  assert.equal(result.errors[0].code, 'invalid_registry');
  assert.equal(calls, 0, 'validation must not touch untrusted registry methods');
});

test('custom reviewed modules can be registered and are accepted only in that registry', () => {
  const faq = ws5.defineModuleDescriptor({
    id: 'faq.accordion',
    kind: 'content',
    version: 1,
    contractVersion: 1,
    fields: {
      heading: ws5.textField({ required: true, maxChars: 80 }),
      items: ws5.objectListField({
        required: true,
        minItems: 1,
        maxItems: 6,
        fields: {
          question: ws5.textField({ required: true, maxChars: 120 }),
          answer: ws5.textField({ required: true, maxChars: 400 })
        }
      })
    },
    presetSupport: ['fieldnote', 'signal'],
    requires: { contentFields: [], attachment: null, assets: 'none' }
  });
  assert.equal(faq.family, 'faq');
  assert.equal(faq.variant, 'accordion');
  assert.equal(faq.defaultPage, 'index');
  assert.equal(faq.shellSlot, null);
  assert.deepEqual(faq.bindings, ['heading', 'items']);
  const navigation = ws5.defineModuleDescriptor({
    id: 'navigation.classic',
    kind: 'shell',
    shellSlot: 'header',
    fields: { name: ws5.textField({ required: true, maxChars: 80, source: 'spec.name' }) },
    presetSupport: ['fieldnote', 'signal'],
    requires: { contentFields: [], attachment: null, assets: 'none' }
  });
  const extended = ws5.extendModuleRegistry(ws5.DEFAULT_MODULE_REGISTRY, [faq, navigation]);
  assert.equal(extended.id, ws5.DEFAULT_MODULE_REGISTRY.id + '+extended');
  assert.equal(extended.moduleIds.length, 16);
  assert.equal(ws5.isModuleRegistry(extended), true);
  assert.notEqual(extended.digest, ws5.DEFAULT_MODULE_REGISTRY.digest);
  assert.equal(ws5.validateSiteSpec({
    version: 2,
    name: 'Alder & Rye',
    preset: 'fieldnote',
    modules: [
      { id: 'navigation.classic' },
      { id: 'hero.editorial' },
      { id: 'footer.minimal' }
    ]
  }, { registry: extended }).ok, true);
  const rejected = ws5.validateSiteSpec({
    version: 2,
    name: 'Alder & Rye',
    preset: 'fieldnote',
    modules: [
      { id: 'navigation.classic' },
      { id: 'hero.editorial' },
      { id: 'footer.minimal' }
    ]
  });
  assert.equal(rejected.ok, false);
  assert.ok(rejected.errors.some(error => error.code === 'unknown_module_id' && error.moduleId === 'navigation.classic'));
  assert.throws(
    () => ws5.extendModuleRegistry(extended, [faq]),
    error => error.code === 'duplicate_module_id'
  );
});

test('invalid registrations are refused with structured codes', () => {
  const base = { id: 'test.ok', kind: 'content', fields: { label: ws5.textField({}) } };
  assert.throws(() => ws5.defineModuleDescriptor({ ...base, id: 'Bad Id' }), error => error.code === 'invalid_module_id');
  assert.throws(() => ws5.defineModuleDescriptor({ ...base, family: 'other' }), error => error.code === 'module_identity_mismatch');
  assert.throws(() => ws5.defineModuleDescriptor({ ...base, kind: 'widget' }), error => error.code === 'invalid_module_kind');
  assert.throws(() => ws5.defineModuleDescriptor({ ...base, version: 2 }), error => error.code === 'module_version_unsupported');
  assert.throws(() => ws5.defineModuleDescriptor({ ...base, contractVersion: 2 }), error => error.code === 'contract_version_unsupported');
  assert.throws(() => ws5.defineModuleDescriptor({ ...base, schemaVersion: 2 }), error => error.code === 'schema_version_unsupported');
  assert.throws(() => ws5.defineModuleDescriptor({ ...base, presetSupport: ['neon'] }), error => error.code === 'invalid_preset_support');
  assert.throws(() => ws5.defineModuleDescriptor({ ...base, presetSupport: [] }), error => error.code === 'invalid_preset_support');
  assert.throws(() => ws5.defineModuleDescriptor({ ...base, presetSupport: ['fieldnote', 'fieldnote'] }), error => error.code === 'duplicate_preset_support');
  assert.throws(() => ws5.defineModuleDescriptor({ ...base, kind: 'shell' }), error => error.code === 'shell_slot_required');
  assert.throws(() => ws5.defineModuleDescriptor({ ...base, shellSlot: 'header' }), error => error.code === 'invalid_shell_slot');
  assert.throws(() => ws5.defineModuleDescriptor({ ...base, defaultPage: 'about', kind: 'shell' }), error => error.code === 'invalid_default_page');
  assert.throws(() => ws5.defineModuleDescriptor({ ...base, defaultPage: 'pricing' }), error => error.code === 'invalid_default_page');
  assert.throws(() => ws5.defineModuleDescriptor({ ...base, order: 'sideways' }), error => error.code === 'invalid_module_order');
  assert.throws(
    () => ws5.defineModuleDescriptor({ ...base, requires: { assets: 'required' } }),
    error => error.code === 'module_asset_dependency_forbidden'
  );
  assert.throws(
    () => ws5.defineModuleDescriptor({ ...base, requires: { attachment: 'turnstile' } }),
    error => error.code === 'invalid_attachment_dependency'
  );
  assert.throws(
    () => ws5.defineModuleDescriptor({ ...base, requires: { contentFields: ['pricing'] } }),
    error => error.code === 'invalid_content_dependencies'
  );
  assert.throws(
    () => ws5.defineModuleDescriptor({ ...base, requires: { unknown: true } }),
    error => error.code === 'unknown_module_dependency_field'
  );
  assert.throws(() => ws5.defineModuleDescriptor({ ...base, bindings: ['label', 'label'] }), error => error.code === 'duplicate_binding');
  assert.throws(() => ws5.defineModuleDescriptor({ ...base, bindings: ['other'] }), error => error.code === 'binding_missing_field');
  assert.throws(() => ws5.defineModuleDescriptor({ ...base, bindings: ['label', 'pricing'] }), error => error.code === 'binding_not_recognized');
  assert.throws(() => ws5.defineModuleDescriptor({ ...base, fields: undefined }), error => error.code === 'module_fields_required');
  assert.throws(() => ws5.defineModuleDescriptor({ ...base, fields: { label: { type: 'html' } } }), error => error.code === 'invalid_field_type');
  assert.throws(() => ws5.defineModuleDescriptor({ ...base, fields: { label: ws5.textField({}) }, added: true }), error => error.code === 'unknown_module_descriptor_field');
  assert.throws(() => ws5.defineModuleDescriptor({ id: 'test.bad', kind: 'content', fields: { label: ws5.textField({ maxChars: 3, defaultValue: 'too long' }) } }), error => error.code === 'invalid_field_default');
  const protoFields = JSON.parse('{"__proto__":{"type":"text","required":false}}');
  const result = ws5.validateModuleDescriptor({ id: 'test.proto', kind: 'content', fields: protoFields });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.code === 'invalid_field_name'));
});

test('validation rejects unregistered modules with descriptive context even when syntactically valid', () => {
  const cases = [
    { id: 'header.giant', expectedId: 'header.giant' },
    { id: 'carousel.auto', expectedId: 'carousel.auto' },
    { id: '__proto__', expectedId: '__proto__' },
    { id: 'constructor', expectedId: 'constructor' },
    { id: 'not-an-id', expectedId: 'not-an-id' },
    { id: 42, expectedId: null }
  ];
  for (const { id, expectedId } of cases) {
    const spec = {
      version: 2,
      name: 'Alder & Rye',
      preset: 'fieldnote',
      modules: [
        { id: 'header.centered' },
        { id },
        { id: 'footer.minimal' }
      ]
    };
    const result = ws5.validateSiteSpec(spec);
    assert.equal(result.ok, false);
    const error = result.errors.find(entry => entry.code === 'unknown_module_id' && entry.moduleIndex === 1);
    assert.ok(error, 'expected unknown_module_id for ' + JSON.stringify(id));
    assert.equal(error.page, null);
    assert.equal(error.moduleIndex, 1);
    assert.equal(error.moduleId, expectedId);
    assert.equal(error.field, 'id');
    assert.equal(error.path, 'spec.modules[1].id');
    assert.match(error.message, /not registered/);
  }
  const subset = ws5.createModuleRegistry([
    ws5.getRegisteredModule(ws5.DEFAULT_MODULE_REGISTRY, 'hero.split'),
    ws5.getRegisteredModule(ws5.DEFAULT_MODULE_REGISTRY, 'footer.minimal')
  ], { id: 'test.subset' });
  assert.equal(ws5.isModuleRegistry(subset), true);
  const result = ws5.validateSiteSpec({
    version: 2,
    name: 'Alder & Rye',
    preset: 'fieldnote',
    modules: [
      { id: 'header.centered' },
      { id: 'hero.split' },
      { id: 'footer.minimal' }
    ]
  }, { registry: subset });
  assert.ok(result.errors.some(error => error.code === 'unknown_module_id' && error.moduleId === 'header.centered'));
});
