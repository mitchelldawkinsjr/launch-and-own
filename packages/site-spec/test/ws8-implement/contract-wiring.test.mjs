// WS8 contract, purity, catalogue and scoped wiring tests (hub #313, work
// thread #334). Proves the slice stays zero-dependency pure ESM outside the
// Node-only CLI/demo adapters, is independent of WS7, and that the exact
// wiring proposal applies cleanly to current shared files without editing them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws8 from '../../src/ws8-implement/index.mjs';
import * as ws5 from '../../src/ws5-implement/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const BASE = join(ROOT, 'packages/site-spec/src/ws8-implement');
const read = path => readFileSync(join(ROOT, path), 'utf8');
const readJson = path => JSON.parse(read(path));

const CORE_FILES = [
  'index.mjs',
  'contract.mjs',
  'descriptors.mjs',
  'validation.mjs',
  'renderers.mjs',
  'compose.mjs',
  'catalog.mjs'
];
const NODE_ADAPTERS = ['cli.mjs', 'demo.mjs'];
const ALLOWED_CORE_IMPORT = /^(?:\.\/[a-z0-9-]+\.mjs|\.\.\/ws[56]-implement\/index\.mjs|\.\.\/\.\.\/design-system\/index\.mjs|\.\.\/\.\.\/\.\.\/\.\.\/src\/ws[23]-define\/index\.mjs)$/;

test('WS8 contract and catalogue expose the five variants, accessibility and dependency metadata', () => {
  assert.equal(ws8.WS8_SCHEMA, 'launch-and-own/ws8-implement');
  assert.equal(ws8.WS8_VERSION, 1);
  assert.equal(ws8.WS8_CONTRACT.schema, ws8.WS8_SCHEMA);
  assert.equal(ws8.WS8_CONTRACT.status, 'implemented-offline-slice');
  assert.equal(ws8.WS8_CONTRACT.boundaries.sharedFilesEdited, false);
  assert.equal(ws8.WS8_CONTRACT.boundaries.ws7Independent, true);
  assert.equal(ws8.WS8_CONTRACT.boundaries.productionBehaviorChanged, false);
  assert.deepEqual(ws8.WS8_CONTRACT.boundaries.runtimeChanges, []);
  assert.deepEqual(ws8.WS8_CONTRACT.assets.externalRequests, []);
  assert.deepEqual(ws8.WS8_CONTRACT.assets.fileAssets, []);
  assert.equal(ws8.WS8_CONTRACT.assets.assetPipeline, 'disabled-pending-asset-contract');
  assert.deepEqual(ws8.WS8_DEPENDENCIES.requires, [
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1',
    'ws6-implement@1'
  ]);
  assert.deepEqual(ws8.WS8_DEPENDENCIES.externalRuntimeDependencies, []);
  assert.deepEqual(ws8.WS8_DEPENDENCIES.packageDependenciesAdded, []);
  assert.equal(ws8.WS8_DEPENDENCIES.buildStep, 'none');
  assert.equal(ws8.WS8_DEPENDENCIES.coreNodeBuiltins, false);
  assert.equal(ws8.WS8_DEPENDENCIES.networkRequiredForRendering, false);
  assert.equal(ws8.WS8_DEPENDENCIES.ws7Coupled, false);
  assert.equal(ws8.WS8_ACCESSIBILITY_CONTRACT.noHiddenByDefault.length > 0, true);
  assert.equal(ws8.WS8_ACCESSIBILITY_CONTRACT.noFabricatedContent.length > 0, true);

  const catalogA = ws8.buildWs8Catalog();
  const catalogB = ws8.buildWs8Catalog();
  assert.equal(JSON.stringify(catalogA), JSON.stringify(catalogB));
  assert.equal(catalogA.schema, ws8.WS8_CATALOG_SCHEMA);
  assert.equal(catalogA.version, ws8.WS8_CATALOG_VERSION);
  assert.equal(catalogA.variantCount, 5);
  assert.deepEqual(catalogA.variantIds, ws8.WS8_MODULE_IDS);
  assert.ok(catalogA.variants.every(variant => variant.rendererAvailable === true));
  assert.ok(catalogA.variants.every(variant => variant.accessibility && variant.accessibility.role.length > 0));
  assert.equal(catalogA.registry.base.moduleCount, 14);
  assert.equal(catalogA.registry.extended.moduleCount, 19);
  assert.deepEqual(catalogA.renderers.ws8Ids, ws8.WS8_MODULE_IDS);
  assert.equal(catalogA.renderers.defaultIds.length, 19);
  assert.equal(catalogA.wiring.ci.job, 'site-spec');
  assert.equal(catalogA.wiring.ci.ciEditRequired, false);
  assert.equal(catalogA.boundaries.sharedFilesEdited, false);
});

test('core WS8 files are pure ESM with zero dependencies and only approved imports', () => {
  for (const file of CORE_FILES) {
    const path = join(BASE, file);
    assert.ok(existsSync(path), file + ' must exist');
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /\b(?:from|import)\s+['"]node:/, file + ' must not import Node built-ins');
    assert.doesNotMatch(source, /\bfetch\s*\(/, file + ' must not call fetch');
    assert.doesNotMatch(source, /\bimport\s*\(/, file + ' must not dynamically import');
    assert.doesNotMatch(source, /\b(?:window|document)\s*\./, file + ' must not use DOM globals');
    const specifiers = [...source.matchAll(/^(?:import|export)\s+[^;]*?\bfrom\s+['"]([^'"]+)['"]/gm)].map(match => match[1]);
    for (const specifier of specifiers) {
      assert.match(specifier, ALLOWED_CORE_IMPORT, file + ' has unexpected import: ' + specifier);
    }
  }
  for (const adapter of NODE_ADAPTERS) {
    const path = join(BASE, adapter);
    assert.ok(existsSync(path), adapter + ' must exist');
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /\bfetch\s*\(/, adapter + ' must not call fetch');
    assert.doesNotMatch(source, /\bimport\s*\(/, adapter + ' must not dynamically import');
    const imports = [...source.matchAll(/^import\s+[^;]*?\bfrom\s+['"]([^'"]+)['"]/gm)].map(match => match[1]);
    assert.ok(imports.includes('./index.mjs'), adapter + ' must import the pure entry point');
    for (const specifier of imports) {
      assert.match(specifier, /^(?:\.\/index\.mjs|node:(?:fs\/promises|path|url))$/, adapter + ' has unexpected import: ' + specifier);
    }
  }
  assert.ok(existsSync(join(BASE, 'README.md')), 'WS8 README must exist');
});

test('WS8 variants are independent of WS7 and only appear in the explicit WS8 registry', () => {
  assert.equal(ws5.DEFAULT_MODULE_REGISTRY.has('cta.banner'), false);
  assert.equal(ws5.DEFAULT_MODULE_REGISTRY.has('faq.accordion'), false);
  assert.equal(ws5.DEFAULT_MODULE_REGISTRY.has('testimonials.quote-grid'), false);
  assert.equal(ws5.DEFAULT_MODULE_REGISTRY.has('gallery.grid'), false);
  assert.equal(ws5.DEFAULT_MODULE_REGISTRY.has('contact.contact-details'), false);
  assert.equal(ws8.WS8_MODULE_REGISTRY.has('navigation.classic'), false);
  assert.equal(ws8.WS8_MODULE_REGISTRY.has('footer.simple'), false);
  assert.equal(ws8.WS8_MODULE_REGISTRY.has('about.split-story'), false);
  assert.equal(ws8.WS8_MODULE_REGISTRY.has('services.icon-grid'), false);
  const ws8Source = CORE_FILES.map(file => readFileSync(join(BASE, file), 'utf8')).join('\n');
  assert.ok(!ws8Source.includes('ws7-implement'), 'WS8 must not import or depend on WS7');
  assert.ok(!ws8Source.includes('navigation.classic'));
});

test('scoped wiring patch applies exactly to current shared files without adding dependencies or workspaces', () => {
  const patch = ws8.WS8_WIRING_PATCH;
  assert.ok(Array.isArray(patch));
  assert.ok(patch.length >= 2);
  const edited = new Set();
  for (const entry of patch) {
    assert.equal(typeof entry.file, 'string');
    assert.ok(existsSync(join(ROOT, entry.file)), entry.file + ' must exist');
    assert.equal(typeof entry.what, 'string');
    if (entry.action === 'replace') {
      const original = read(entry.file);
      assert.ok(original.includes(entry.before), entry.file + ' must contain the pre-patch snippet');
      const updated = original.replace(entry.before, entry.after);
      assert.notEqual(updated, original);
      if (entry.file.endsWith('.json')) {
        const parsed = JSON.parse(updated);
        if (entry.file === 'packages/site-spec/package.json') {
          assert.equal(parsed.exports['./ws8'], './src/ws8-implement/index.mjs');
          assert.equal(parsed.scripts.ws8, 'node ./src/ws8-implement/cli.mjs');
          assert.equal(parsed.scripts.test, 'node --test');
          assert.equal(Object.hasOwn(parsed, 'dependencies'), false);
          assert.equal(Object.hasOwn(parsed, 'workspaces'), false);
        }
        edited.add(entry.file);
      }
      if (entry.file === 'packages/site-spec/src/index.mjs') {
        assert.ok(updated.includes("export * from './ws8-implement/index.mjs';"));
        assert.equal(original.includes("export * from './ws8-implement/index.mjs';"), false);
      }
    } else {
      assert.equal(entry.action, 'none-required');
      assert.equal(entry.before, null);
      assert.equal(entry.after, null);
    }
  }
  assert.ok(edited.has('packages/site-spec/package.json'));
  assert.ok(patch.some(entry => entry.file === 'packages/site-spec/src/index.mjs' && entry.action === 'replace'));
});

test('existing CI and package test commands discover WS8 tests with no dependency or workflow edit required', () => {
  const workflow = read('.github/workflows/test.yml');
  assert.match(workflow, /site-spec:/);
  assert.match(workflow, /working-directory: packages\/site-spec/);
  assert.match(workflow, /run: npm test/);
  const packageManifest = readJson('packages/site-spec/package.json');
  assert.equal(packageManifest.scripts.test, 'node --test');
  assert.equal(Object.hasOwn(packageManifest, 'dependencies'), false);
  assert.equal(Object.hasOwn(packageManifest, 'workspaces'), false);
  const integration = ws8.WS8_CI_INTEGRATION;
  assert.equal(integration.workflow, '.github/workflows/test.yml');
  assert.equal(integration.job, 'site-spec');
  assert.equal(integration.ciEditRequired, false);
  const testDir = join(ROOT, 'packages/site-spec/test/ws8-implement');
  assert.ok(existsSync(testDir));
  const testFiles = readdirSync(testDir).filter(name => name.endsWith('.test.mjs'));
  assert.ok(testFiles.length >= 4);
  assert.ok(testFiles.includes('compose.test.mjs'));
  assert.ok(testFiles.includes('fixtures-validation.test.mjs'));
});
