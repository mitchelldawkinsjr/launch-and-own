// WS17 reconciled registry and catalog tests: 35 variants / 18 families from
// the 10 M2 foundation variants plus 25 new WS12-WS16 variants, frozen default
// registry preserved, live slice descriptors/renderers reused, deterministic
// catalog matching the WS11 completion matrix (hub #313, work thread #361).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws17 from '../../src/ws17-registry/index.mjs';
import * as ws5 from '../../src/ws5-implement/index.mjs';
import * as ws7 from '../../src/ws7-implement/index.mjs';
import * as ws8 from '../../src/ws8-implement/index.mjs';
import * as ws11 from '../../src/ws11-confirm/index.mjs';
import * as ws12 from '../../src/ws12-shell/index.mjs';
import * as ws13 from '../../src/ws13-service/index.mjs';
import * as ws14 from '../../src/ws14-trust/index.mjs';
import * as ws15 from '../../src/ws15-conversion/index.mjs';
import * as ws16 from '../../src/ws16-people/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const FIXTURE_PATH = join(ROOT, 'packages/site-spec/src/ws17-registry/fixtures/module-fixtures.ws17.json');
const fixtures = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8'));
const firstCase = id => fixtures.cases.find(entry => entry.moduleId === id);

test('reconciled registry contains 35 variants across 18 families and leaves default/slice registries untouched', () => {
  assert.equal(ws17.WS17_SCHEMA, 'launch-and-own/ws17-registry');
  assert.equal(ws17.WS17_VERSION, 1);
  assert.equal(ws17.WS17_MODULE_REGISTRY.schema, 'launch-and-own/module-registry');
  assert.equal(ws17.WS17_MODULE_REGISTRY.version, 1);
  assert.equal(ws17.WS17_MODULE_REGISTRY.contractVersion, 1);
  assert.equal(ws17.WS17_MODULE_REGISTRY.id, 'launch-and-own/ws17-reconciled-registry');
  assert.equal(ws17.WS17_VARIANT_IDS.length, 35);
  assert.equal(ws17.WS17_MODULE_REGISTRY.modules.length, 35);
  assert.equal(ws17.WS17_FAMILY_IDS.length, 18);
  assert.equal(ws17.WS17_FOUNDATION_IDS.length, 10);
  assert.equal(ws17.WS17_NEW_VARIANT_IDS.length, 25);
  assert.equal(ws5.validateModuleRegistry(ws17.WS17_MODULE_REGISTRY).ok, true);
  assert.deepEqual(ws5.validateModuleRegistry(ws17.WS17_MODULE_REGISTRY).errors, []);
  assert.equal(Object.isFrozen(ws17.WS17_MODULE_REGISTRY), true);
  assert.equal(Object.isFrozen(ws17.WS17_MODULE_DESCRIPTORS), true);

  assert.equal(ws5.DEFAULT_MODULE_REGISTRY.modules.length, 14);
  assert.equal(ws5.validateModuleRegistry(ws5.DEFAULT_MODULE_REGISTRY).ok, true);
  for (const id of ws17.WS17_NEW_VARIANT_IDS) {
    assert.equal(ws5.DEFAULT_MODULE_REGISTRY.has(id), false, 'default registry must not contain new variant ' + id);
  }
  assert.equal(ws7.WS7_MODULE_REGISTRY.modules.length, 5);
  assert.equal(ws8.WS8_MODULE_REGISTRY.modules.length, 19);
  assert.equal(ws12.WS12_MODULE_REGISTRY.modules.length, 5);
  assert.equal(ws13.WS13_MODULE_REGISTRY.modules.length, 19);
  assert.equal(ws14.WS14_MODULE_REGISTRY.modules.length, 20);
  assert.equal(ws15.WS15_MODULE_REGISTRY.modules.length, 18);
  assert.equal(ws16.WS16_MODULE_REGISTRY.modules.length, 19);

  assert.deepEqual(
    [...ws17.WS17_FOUNDATION_IDS].sort(),
    [...ws11.WS11_FOUNDATION_VARIANT_IDS].sort()
  );
  assert.deepEqual(
    [...ws17.WS17_NEW_VARIANT_IDS].sort(),
    [...ws11.WS11_PLANNED_VARIANT_IDS].sort()
  );
  const allExpected = [...ws11.WS11_FOUNDATION_VARIANT_IDS, ...ws11.WS11_PLANNED_VARIANT_IDS].sort();
  assert.deepEqual([...ws17.WS17_VARIANT_IDS].sort(), allExpected);
  assert.deepEqual([...ws17.WS17_FAMILY_IDS].sort(), [...ws11.WS11_ALL_FAMILIES].sort());
});

test('reconciled registry reuses live slice descriptors and renderer functions without copying', () => {
  for (const entry of ws17.WS17_SOURCE_ENTRIES) {
    const id = entry.descriptor.id;
    assert.equal(ws17.WS17_SOURCE_DESCRIPTOR_BY_ID[id], entry.descriptor);
    assert.equal(ws17.WS17_RENDERERS[id], entry.renderer);
    assert.equal(typeof ws17.WS17_RENDERERS[id], 'function');
    assert.equal(entry.descriptor.id, id);
    assert.equal(entry.descriptor.family, id.split('.')[0]);
    assert.equal(entry.descriptor.variant, id.split('.')[1]);
    assert.equal(entry.descriptor.version, 1);
    assert.equal(entry.descriptor.contractVersion, 1);
    assert.equal(entry.descriptor.propSchema.schema, 'launch-and-own/typed-schema');
    assert.equal(entry.descriptor.propSchema.version, 1);
    assert.deepEqual([...entry.descriptor.presetSupport], ['fieldnote', 'signal']);
    assert.equal(entry.descriptor.requires.assets, 'none');
  }
  assert.equal(ws17.WS17_SOURCE_DESCRIPTOR_BY_ID['navigation.classic'], ws7.WS7_MODULES[0]);
  assert.equal(ws17.WS17_SOURCE_DESCRIPTOR_BY_ID['cta.banner'], ws8.WS8_MODULE_DESCRIPTORS[0]);
  assert.equal(ws17.WS17_SOURCE_DESCRIPTOR_BY_ID['navigation.centered'], ws12.WS12_MODULE_DESCRIPTORS[0]);
  assert.equal(ws17.WS17_SOURCE_DESCRIPTOR_BY_ID['about.editorial'], ws13.WS13_MODULE_DESCRIPTORS[0]);
  assert.equal(ws17.WS17_SOURCE_DESCRIPTOR_BY_ID['trust.logo-strip'], ws14.WS14_MODULE_DESCRIPTORS[0]);
  assert.equal(ws17.WS17_SOURCE_DESCRIPTOR_BY_ID['testimonials.carousel'], ws15.WS15_MODULE_DESCRIPTORS[0]);
  assert.equal(ws17.WS17_SOURCE_DESCRIPTOR_BY_ID['team.people-grid'], ws16.WS16_MODULE_DESCRIPTORS[0]);

  assert.equal(ws17.WS17_RENDERERS['navigation.classic'], ws7.WS7_RENDERERS['navigation.classic']);
  assert.equal(ws17.WS17_RENDERERS['cta.banner'], ws8.WS8_MODULE_RENDERERS['cta.banner']);
  assert.equal(ws17.WS17_RENDERERS['navigation.centered'], ws12.WS12_RENDERERS['navigation.centered']);
  assert.equal(ws17.WS17_RENDERERS['about.editorial'], ws13.WS13_MODULE_RENDERERS['about.editorial']);
  assert.equal(ws17.WS17_RENDERERS['trust.logo-strip'], ws14.WS14_RENDERERS['trust.logo-strip']);
  assert.equal(ws17.WS17_RENDERERS['testimonials.carousel'], ws15.WS15_MODULE_RENDERERS['testimonials.carousel']);
  assert.equal(ws17.WS17_RENDERERS['team.people-grid'], ws16.WS16_MODULE_RENDERERS['team.people-grid']);
  assert.deepEqual(ws17.findDuplicateRendererFunctions(ws17.WS17_RENDERERS), []);
  assert.deepEqual(ws17.findDuplicateRendererFunctions({
    'a.one': ws17.WS17_RENDERERS['hero.split'],
    'a.two': ws17.WS17_RENDERERS['hero.split']
  }), [['a.one', 'a.two']]);
  assert.equal(Object.keys(ws17.WS17_RENDERERS).length, 35);
});

test('deterministic catalog matches the WS11 35-variant / 18-family completion matrix', () => {
  const catalogA = ws17.buildWs17Catalog();
  const catalogB = ws17.buildWs17Catalog();
  assert.equal(JSON.stringify(catalogA), JSON.stringify(catalogB));
  assert.equal(catalogA.schema, ws17.WS17_CATALOG_SCHEMA);
  assert.equal(catalogA.version, ws17.WS17_CATALOG_VERSION);
  assert.equal(catalogA.variantCount, 35);
  assert.equal(catalogA.familyCount, 18);
  assert.deepEqual(catalogA.counts.streams, { M2: 10, WS12: 5, WS13: 5, WS14: 6, WS15: 4, WS16: 5 });
  assert.equal(catalogA.counts.total, 35);
  assert.equal(catalogA.counts.foundation, 10);
  assert.equal(catalogA.counts.newVariants, 25);
  assert.equal(catalogA.comparison.matchesWs11Catalog, true);
  assert.deepEqual(catalogA.comparison.missing, []);
  assert.deepEqual(catalogA.comparison.extra, []);
  assert.deepEqual(catalogA.comparison.matrixMissing, []);
  assert.deepEqual(catalogA.comparison.matrixExtra, []);
  assert.match(catalogA.catalogDigest, /^[a-f0-9]{64}$/);
  assert.equal(catalogA.registry.moduleCount, 35);
  assert.equal(catalogA.registry.defaultRegistry.moduleCount, 14);
  assert.equal(catalogA.registry.defaultRegistryUntouched, true);
  assert.equal(catalogA.registry.valid, true);
  assert.equal(catalogA.variants.length, 35);
  assert.equal(catalogA.families.length, 18);

  const ids = new Set(catalogA.variants.map(entry => entry.id));
  assert.equal(ids.size, 35);
  for (const entry of catalogA.variants) {
    assert.equal(entry.renderer.id, entry.id);
    assert.equal(entry.renderer.available, true);
    assert.equal(entry.dependencies.assets, 'none');
    assert.equal(entry.style.library, entry.library);
    assert.equal(entry.style.reusesSharedBase, true);
    assert.equal(entry.fixtureContract.requiredCaseCount, 2);
    assert.deepEqual(entry.fixtureContract.presets, ['fieldnote', 'signal']);
    assert.match(entry.descriptorDigest, /^[a-f0-9]{64}$/);
    assert.equal(entry.family, entry.id.split('.')[0]);
  }
  for (const family of catalogA.families) {
    assert.ok(family.direction && family.direction.length > 0, 'family direction required: ' + family.family);
    assert.equal(family.count, family.variants.length);
    assert.ok(family.count >= 1);
  }
  const planned = new Map(ws11.WS11_PLANNED_VARIANTS.map(entry => [entry.id, entry]));
  for (const entry of catalogA.variants) {
    const plannedEntry = planned.get(entry.id);
    if (plannedEntry) {
      assert.equal(entry.propsMode, plannedEntry.propsMode);
      assert.equal(entry.kind, plannedEntry.kind);
      assert.equal(entry.shellSlot, plannedEntry.shellSlot);
      assert.equal(entry.order, plannedEntry.order);
      assert.equal(entry.label, plannedEntry.label);
      assert.ok(plannedEntry.bindings.every(binding => entry.bindings.includes(binding)));
    }
  }
});

test('reconciled prop validation reuses slice schemas and refuses unsafe or unknown props', () => {
  for (const fixtureCase of fixtures.cases) {
    const result = ws17.validateWs17ModuleProps(fixtureCase.moduleId, fixtureCase.props);
    assert.equal(result.ok, true, fixtureCase.id + ': ' + result.errors.map(e => e.code).join(', '));
  }
  const unknown = ws17.validateWs17ModuleProps('unknown.variant', {});
  assert.equal(unknown.ok, false);
  assert.ok(unknown.errors.some(entry => entry.code === 'unknown_ws17_module_id'));

  const extra = ws17.validateWs17ModuleProps('hero.centered', {
    ...firstCase('hero.centered').props,
    extra: 'not closed'
  });
  assert.equal(extra.ok, false);
  assert.ok(extra.errors.some(entry => entry.code === 'unknown_prop'));

  const markup = ws17.validateWs17ModuleProps('hero.centered', {
    ...firstCase('hero.centered').props,
    tagline: '<script>alert(1)</script>'
  });
  assert.equal(markup.ok, false);
  assert.ok(markup.errors.some(entry => entry.code === 'forbidden_markup'));

  const secret = 'ghp_' + 'a'.repeat(36);
  const secretResult = ws17.validateWs17ModuleProps('hero.centered', {
    ...firstCase('hero.centered').props,
    tagline: secret
  });
  assert.equal(secretResult.ok, false);
  assert.ok(secretResult.errors.some(entry => entry.code === 'secret_detected'));
  assert.equal(JSON.stringify(secretResult).includes(secret), false);

  const overLimit = ws17.validateWs17ModuleProps('hero.slider', {
    slides: Array.from({ length: 5 }, (_, index) => ({
      title: 'Slide ' + index,
      body: 'Fixture body ' + index,
      alt: 'Fixture alt ' + index
    }))
  });
  assert.equal(overLimit.ok, false);
  assert.ok(overLimit.errors.some(entry => entry.code === 'slides_too_many'));

  assert.equal(ws17.isWs17ModuleId('hero.centered'), true);
  assert.equal(ws17.isWs17ModuleId('header.centered'), false);
  assert.equal(ws17.getWs17Descriptor('unknown.variant'), null);
  assert.equal(ws17.getWs17PropsMode('hero.slider'), 'module-props');
  assert.equal(ws17.getWs17PropsMode('hero.centered'), 'spec-bound');
});
