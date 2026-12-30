// WS16 contract, purity, catalogue and scoped wiring tests (hub #313, work
// thread #360). Proves the slice stays zero-dependency pure ESM outside the
// Node-only CLI/demo adapters, stays independent of WS7/WS8/WS9, and keeps
// shared files untouched while proposing an exact wiring patch.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws16 from '../../src/ws16-people/index.mjs';
import * as ws5 from '../../src/ws5-implement/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const BASE = join(ROOT, 'packages/site-spec/src/ws16-people');
const read = path => readFileSync(join(ROOT, path), 'utf8');
const readJson = path => JSON.parse(read(path));

const CORE_FILES = [
  'index.mjs',
  'contract.mjs',
  'descriptors.mjs',
  'validation.mjs',
  'styles.mjs',
  'renderers.mjs',
  'compose.mjs',
  'catalog.mjs'
];
const NODE_ADAPTERS = ['cli.mjs', 'demo.mjs'];
const ALLOWED_CORE_IMPORT = /^(?:\.\/[a-z0-9-]+\.mjs|\.\.\/ws[56]-implement\/index\.mjs|\.\.\/\.\.\/design-system\/index\.mjs|\.\.\/\.\.\/\.\.\/\.\.\/src\/ws[23]-define\/index\.mjs)$/;

test('WS16 contract and catalogue expose the five variants, styles, accessibility and dependency metadata', () => {
  assert.equal(ws16.WS16_SCHEMA, 'launch-and-own/ws16-people');
  assert.equal(ws16.WS16_VERSION, 1);
  assert.equal(ws16.WS16_CONTRACT.schema, ws16.WS16_SCHEMA);
  assert.equal(ws16.WS16_CONTRACT.status, 'implemented-offline-slice');
  assert.equal(ws16.WS16_CONTRACT.boundaries.sharedFilesEdited, false);
  assert.equal(ws16.WS16_CONTRACT.boundaries.ws7Independent, true);
  assert.equal(ws16.WS16_CONTRACT.boundaries.productionBehaviorChanged, false);
  assert.deepEqual(ws16.WS16_CONTRACT.boundaries.runtimeChanges, []);
  assert.deepEqual(ws16.WS16_CONTRACT.assets.externalRequests, []);
  assert.deepEqual(ws16.WS16_CONTRACT.assets.fileAssets, []);
  assert.equal(ws16.WS16_CONTRACT.assets.assetPipeline, 'disabled-pending-asset-contract');
  assert.deepEqual(ws16.WS16_DEPENDENCIES.requires, [
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1',
    'ws6-implement@1'
  ]);
  assert.deepEqual(ws16.WS16_DEPENDENCIES.externalRuntimeDependencies, []);
  assert.deepEqual(ws16.WS16_DEPENDENCIES.packageDependenciesAdded, []);
  assert.equal(ws16.WS16_DEPENDENCIES.buildStep, 'none');
  assert.equal(ws16.WS16_DEPENDENCIES.coreNodeBuiltins, false);
  assert.equal(ws16.WS16_DEPENDENCIES.networkRequiredForRendering, false);
  assert.equal(ws16.WS16_DEPENDENCIES.ws7Coupled, false);
  assert.deepEqual(ws16.WS16_MEDIA_RIGHTS_VALUES, ['owned', 'licensed', 'permission-granted']);
  assert.equal(ws16.WS16_ACCESSIBILITY_CONTRACT.noFabricatedContent.length > 0, true);
  assert.equal(ws16.WS16_ACCESSIBILITY_CONTRACT.linkSemantics.includes('internal route or fragment'), true);

  const catalogA = ws16.buildWs16Catalog();
  const catalogB = ws16.buildWs16Catalog();
  assert.equal(JSON.stringify(catalogA), JSON.stringify(catalogB));
  assert.equal(catalogA.schema, ws16.WS16_CATALOG_SCHEMA);
  assert.equal(catalogA.version, ws16.WS16_CATALOG_VERSION);
  assert.equal(catalogA.variantCount, 5);
  assert.deepEqual(catalogA.variantIds, ws16.WS16_MODULE_IDS);
  assert.ok(catalogA.variants.every(variant => variant.rendererAvailable === true));
  assert.ok(catalogA.variants.every(variant => variant.styleContribution && variant.styleContribution.rules));
  assert.ok(catalogA.variants.every(variant => variant.accessibility && variant.accessibility.role.length > 0));
  assert.equal(catalogA.registry.base.moduleCount, 14);
  assert.equal(catalogA.registry.extended.moduleCount, 19);
  assert.deepEqual(catalogA.renderers.ws16Ids, ws16.WS16_MODULE_IDS);
  assert.equal(catalogA.renderers.defaultIds.length, 19);
  assert.deepEqual(catalogA.styles.variantIds, ws16.WS16_MODULE_IDS);
  assert.equal(catalogA.wiring.ci.job, 'site-spec');
  assert.equal(catalogA.wiring.ci.ciEditRequired, false);
  assert.equal(catalogA.boundaries.sharedFilesEdited, false);
});

test('core WS16 files are pure ESM with zero dependencies and only approved imports', () => {
  for (const file of CORE_FILES) {
    const path = join(BASE, file);
    assert.ok(existsSync(path), file + ' must exist');
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /\b(?:from|import)\s+['"]node:/, file + ' must not import Node built-ins');
    assert.doesNotMatch(source, /\bfetch\s*\(/, file + ' must not call fetch');
    assert.doesNotMatch(source, /\bimport\s*\(/, file + ' must not dynamically import');
    assert.doesNotMatch(source, /\b(?:window|document)\s*\./, file + ' must not use DOM globals');
    const specifiers = [...source.matchAll(/^(?:import|export)\s+[^\n;]*?\bfrom\s+['"]([^'"]+)['"]/gm)].map(match => match[1]);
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
  assert.ok(existsSync(join(BASE, 'README.md')), 'WS16 README must exist');
});

test('WS16 variants are independent of WS7/WS8/WS9 and only appear in the explicit WS16 registry', () => {
  for (const id of ws16.WS16_MODULE_IDS) {
    assert.equal(ws5.DEFAULT_MODULE_REGISTRY.has(id), false);
  }
  assert.equal(ws16.WS16_MODULE_REGISTRY.has('navigation.classic'), false);
  assert.equal(ws16.WS16_MODULE_REGISTRY.has('cta.banner'), false);
  assert.equal(ws16.WS16_MODULE_REGISTRY.has('faq.accordion'), false);
  const ws16Source = CORE_FILES.map(file => readFileSync(join(BASE, file), 'utf8')).join('\n');
  assert.ok(!ws16Source.includes('ws7-implement'));
  assert.ok(!ws16Source.includes('ws8-implement'));
  assert.ok(!ws16Source.includes('ws9-compose'));
  assert.ok(!ws16Source.includes('navigation.classic'));
});

test('scoped wiring patch is well-formed and targets existing shared files without editing them', () => {
  const patch = ws16.WS16_WIRING_PATCH;
  assert.ok(Array.isArray(patch));
  assert.ok(patch.length >= 2);
  for (const entry of patch) {
    assert.equal(typeof entry.file, 'string');
    assert.ok(existsSync(join(ROOT, entry.file)), entry.file + ' must exist');
    assert.equal(typeof entry.what, 'string');
    assert.ok(['replace', 'none-required'].includes(entry.action));
    if (entry.action === 'replace') {
      assert.equal(typeof entry.before, 'string');
      assert.equal(typeof entry.after, 'string');
      assert.match(entry.after, /ws16-people/);
    } else {
      assert.equal(entry.before, null);
      assert.equal(entry.after, null);
    }
  }
  assert.ok(patch.some(entry => entry.file === 'packages/site-spec/package.json' && entry.action === 'replace'));
  assert.ok(patch.some(entry => entry.file === 'packages/site-spec/src/index.mjs' && entry.action === 'replace'));
  const packageManifest = readJson('packages/site-spec/package.json');
  assert.equal(packageManifest.scripts.test, 'node --test');
  assert.equal(Object.hasOwn(packageManifest, 'dependencies'), false);
  assert.equal(Object.hasOwn(packageManifest, 'workspaces'), false);
  assert.equal(packageManifest.name, '@launch-and-own/site-spec');
  assert.equal(packageManifest.type, 'module');
});

test('existing CI and package test commands discover WS16 tests with no dependency or workflow edit required', () => {
  const workflow = read('.github/workflows/test.yml');
  assert.match(workflow, /site-spec:/);
  assert.match(workflow, /working-directory: packages\/site-spec/);
  assert.match(workflow, /run: npm test/);
  const integration = ws16.WS16_CI_INTEGRATION;
  assert.equal(integration.workflow, '.github/workflows/test.yml');
  assert.equal(integration.job, 'site-spec');
  assert.equal(integration.ciEditRequired, false);
  const testDir = join(ROOT, 'packages/site-spec/test/ws16-people');
  assert.ok(existsSync(testDir));
  const testFiles = readdirSync(testDir).filter(name => name.endsWith('.test.mjs'));
  assert.ok(testFiles.length >= 5);
  assert.ok(testFiles.includes('compose.test.mjs'));
  assert.ok(testFiles.includes('fixtures-validation.test.mjs'));
  assert.ok(testFiles.includes('renderers.test.mjs'));
  assert.ok(testFiles.includes('cli-demo.test.mjs'));
});
