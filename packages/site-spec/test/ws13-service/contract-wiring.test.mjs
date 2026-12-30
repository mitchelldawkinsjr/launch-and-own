// WS13 contract, purity, catalogue and scoped wiring tests (M3 hub #313,
// work thread #357). Proves the slice stays zero-dependency pure ESM outside
// the Node-only CLI/demo adapters and does not modify shared files.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws13 from '../../src/ws13-service/index.mjs';
import * as ws5 from '../../src/ws5-implement/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const BASE = join(ROOT, 'packages/site-spec/src/ws13-service');
const read = path => readFileSync(join(ROOT, path), 'utf8');
const readJson = path => JSON.parse(read(path));

const CORE_FILES = [
  'index.mjs',
  'contract.mjs',
  'descriptors.mjs',
  'validation.mjs',
  'renderers.mjs',
  'styles.mjs',
  'compose.mjs',
  'catalog.mjs'
];
const NODE_ADAPTERS = ['cli.mjs', 'demo.mjs'];
const ALLOWED_CORE_IMPORT = /^(?:\.\/[a-z0-9-]+\.mjs|\.\.\/ws[56]-implement\/index\.mjs|\.\.\/\.\.\/design-system\/index\.mjs|\.\.\/\.\.\/\.\.\/\.\.\/src\/ws[23]-define\/index\.mjs)$/;

test('WS13 contract and catalogue expose five service/story variants and metadata', () => {
  assert.equal(ws13.WS13_SCHEMA, 'launch-and-own/ws13-service');
  assert.equal(ws13.WS13_VERSION, 1);
  assert.equal(ws13.WS13_CONTRACT.schema, ws13.WS13_SCHEMA);
  assert.equal(ws13.WS13_CONTRACT.status, 'implemented-offline-slice');
  assert.equal(ws13.WS13_CONTRACT.boundaries.sharedFilesEdited, false);
  assert.equal(ws13.WS13_CONTRACT.boundaries.productionBehaviorChanged, false);
  assert.deepEqual(ws13.WS13_CONTRACT.boundaries.runtimeChanges, []);
  assert.deepEqual(ws13.WS13_CONTRACT.assets.externalRequests, []);
  assert.deepEqual(ws13.WS13_CONTRACT.assets.fileAssets, []);
  assert.equal(ws13.WS13_CONTRACT.assets.assetPipeline, 'disabled-pending-asset-contract');
  assert.deepEqual(ws13.WS13_CONTRACT.boundaries.ownedGlobs, [
    'packages/site-spec/src/ws13-service/**',
    'packages/site-spec/test/ws13-service/**'
  ]);
  assert.deepEqual(ws13.WS13_MODULE_IDS, [
    'about.editorial',
    'services.image-grid',
    'services.list',
    'features.card-grid',
    'features.alternating'
  ]);
  assert.deepEqual(ws13.WS13_PROPS_MODES, {
    'about.editorial': 'spec-bound',
    'services.image-grid': 'spec-bound',
    'services.list': 'spec-bound',
    'features.card-grid': 'module-props',
    'features.alternating': 'module-props'
  });
  assert.deepEqual(ws13.WS13_DEPENDENCIES.requires, [
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1',
    'ws6-implement@1',
    'ws11-confirm@1'
  ]);
  assert.deepEqual(ws13.WS13_DEPENDENCIES.externalRuntimeDependencies, []);
  assert.deepEqual(ws13.WS13_DEPENDENCIES.packageDependenciesAdded, []);
  assert.equal(ws13.WS13_DEPENDENCIES.buildStep, 'none');
  assert.equal(ws13.WS13_DEPENDENCIES.coreNodeBuiltins, false);
  assert.equal(ws13.WS13_DEPENDENCIES.networkRequiredForRendering, false);
  assert.equal(ws13.WS13_ACCESSIBILITY_CONTRACT.noFabricatedContent.length > 0, true);
  assert.deepEqual(ws13.WS13_STYLE_CONTRACT.breakpoints, {
    narrowMaxPx: 640,
    mediumMinPx: 720,
    wideMinPx: 1024
  });

  const catalogA = ws13.buildWs13Catalog();
  const catalogB = ws13.buildWs13Catalog();
  assert.equal(JSON.stringify(catalogA), JSON.stringify(catalogB));
  assert.equal(catalogA.schema, ws13.WS13_CATALOG_SCHEMA);
  assert.equal(catalogA.version, ws13.WS13_CATALOG_VERSION);
  assert.equal(catalogA.variantCount, 5);
  assert.deepEqual(catalogA.variantIds, ws13.WS13_MODULE_IDS);
  assert.ok(catalogA.variants.every(variant => variant.rendererAvailable === true));
  assert.ok(catalogA.variants.every(variant => variant.accessibility && variant.accessibility.role.length > 0));
  assert.ok(catalogA.variants.every(variant => variant.styles.scoped === true &&
    variant.styles.tokensOnly === true && variant.styles.markers.length > 0));
  assert.equal(catalogA.registry.base.moduleCount, 14);
  assert.equal(catalogA.registry.extended.moduleCount, 19);
  assert.deepEqual(catalogA.renderers.ws13Ids, ws13.WS13_MODULE_IDS);
  assert.equal(catalogA.renderers.defaultIds.length, 19);
  assert.equal(catalogA.styles.scopedUnderRoot, true);
  assert.equal(catalogA.styles.tokensOnly, true);
  assert.equal(catalogA.wiring.ci.job, 'site-spec');
  assert.equal(catalogA.wiring.ci.ciEditRequired, false);
  assert.equal(catalogA.boundaries.sharedFilesEdited, false);
});

test('core WS13 files are pure ESM with zero dependencies and only approved imports', () => {
  const actual = readdirSync(BASE).filter(name => name.endsWith('.mjs')).sort();
  assert.deepEqual(actual, [...CORE_FILES, ...NODE_ADAPTERS].sort());
  for (const file of CORE_FILES) {
    const path = join(BASE, file);
    assert.ok(existsSync(path), file + ' must exist');
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /\b(?:from|import)\s+['"]node:/, file + ' must not import Node built-ins');
    assert.doesNotMatch(source, /\bfetch\s*\(/, file + ' must not call fetch');
    assert.doesNotMatch(source, /\bimport\s*\(/, file + ' must not dynamically import');
    assert.doesNotMatch(source, /\b(?:window|document)\s*\./, file + ' must not use DOM globals');
    const specifiers = [...source.matchAll(/^(?:import\s+(?:[^'"]*?\sfrom\s+)?|export\s+(?:\*|\{[^}]*\})\s+from\s+)['"]([^'"]+)['"]/gm)].map(match => match[1]);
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
  assert.ok(existsSync(join(BASE, 'README.md')), 'WS13 README must exist');
  const readme = read('packages/site-spec/src/ws13-service/README.md');
  for (const phrase of [
    'about.editorial', 'services.image-grid', 'services.list', 'features.card-grid',
    'features.alternating', 'scoped', 'fieldnote', 'signal', 'npm test',
    'npm --prefix packages/site-spec test', 'demo.mjs', 'cli.mjs'
  ]) {
    assert.match(readme, new RegExp(phrase.replace('.', '\\.'), 'i'), 'README must document ' + phrase);
  }
});

test('WS13 variants appear only in the explicit WS13 registry and leave the default frozen', () => {
  assert.equal(ws5.DEFAULT_MODULE_REGISTRY.moduleIds.length, 14);
  for (const id of ws13.WS13_MODULE_IDS) {
    assert.equal(ws5.DEFAULT_MODULE_REGISTRY.has(id), false);
    assert.equal(ws13.WS13_MODULE_REGISTRY.has(id), true);
  }
  assert.equal(ws13.WS13_MODULE_REGISTRY.moduleIds.length, 19);
  assert.deepEqual(ws13.WS13_MODULE_REGISTRY.moduleIds.slice(14), ws13.WS13_MODULE_IDS);
  assert.equal(ws13.WS13_MODULE_REGISTRY.id, ws13.WS13_REGISTRY_ID);
  assert.notEqual(ws13.WS13_MODULE_REGISTRY.digest, ws5.DEFAULT_MODULE_REGISTRY.digest);
  assert.equal(ws5.validateModuleRegistry(ws13.WS13_MODULE_REGISTRY).ok, true);
  assert.ok(Object.isFrozen(ws13.WS13_MODULE_REGISTRY));
  assert.equal(ws13.WS13_MODULE_REGISTRY.has('cta.banner'), false);
  assert.equal(ws13.WS13_MODULE_REGISTRY.has('faq.accordion'), false);
  assert.equal(ws13.WS13_MODULE_REGISTRY.has('navigation.classic'), false);
  const source = CORE_FILES.map(file => readFileSync(join(BASE, file), 'utf8')).join('\n');
  assert.ok(!source.includes('ws8-implement'), 'WS13 must not depend on WS8');
  assert.ok(!source.includes('ws7-implement'), 'WS13 must not depend on WS7');
});

test('WS13 wiring patch proposes the pure export and CLI script; CI needs no edit', () => {
  const patch = ws13.WS13_WIRING_PATCH;
  assert.ok(Array.isArray(patch));
  const indexPatch = patch.find(entry => entry.file === 'packages/site-spec/src/index.mjs');
  assert.equal(indexPatch.action, 'replace');
  assert.ok(indexPatch.after.includes("export * from './ws13-service/index.mjs';"));
  assert.ok(indexPatch.after.includes("export * from './ws10-independent/index.mjs';"));
  const manifestPatches = patch.filter(entry => entry.file === 'packages/site-spec/package.json' && entry.action === 'replace');
  assert.equal(manifestPatches.length, 2);
  assert.ok(manifestPatches.some(entry => entry.after.includes('"./ws13": "./src/ws13-service/index.mjs"')));
  assert.ok(manifestPatches.some(entry => entry.after.includes('"ws13": "node ./src/ws13-service/cli.mjs"')));
  const workflowPatch = patch.find(entry => entry.file === '.github/workflows/test.yml');
  assert.equal(workflowPatch.action, 'none-required');
  assert.equal(workflowPatch.before, null);
  assert.equal(workflowPatch.after, null);
  assert.equal(ws13.WS13_CI_INTEGRATION.ciEditRequired, false);
  assert.equal(ws13.WS13_CI_INTEGRATION.discoveredTestGlob, 'packages/site-spec/test/ws13-service/*.test.mjs');

  const sharedIndex = read('packages/site-spec/src/index.mjs');
  if (sharedIndex.includes("export * from './ws13-service/index.mjs';")) {
    assert.equal(sharedIndex.split("export * from './ws13-service/index.mjs';").length, 2);
  } else {
    assert.ok(sharedIndex.includes(indexPatch.before), 'shared index before block should match the pre-wiring baseline');
  }
  const packageManifest = readJson('packages/site-spec/package.json');
  assert.equal(packageManifest.scripts.test, 'node --test');
  assert.equal(Object.hasOwn(packageManifest, 'dependencies'), false);
  assert.equal(Object.hasOwn(packageManifest, 'workspaces'), false);
  const workflow = read('.github/workflows/test.yml');
  assert.match(workflow, /site-spec:/);
  assert.match(workflow, /working-directory: packages\/site-spec/);
  assert.match(workflow, /run: npm test/);
});
