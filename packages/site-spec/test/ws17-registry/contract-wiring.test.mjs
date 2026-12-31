// WS17 contract, purity, README, fixtures and scoped wiring tests: proves the
// slice stays zero-dependency pure ESM outside the Node-only CLI/demo adapters
// and proposes shared-entry wiring without editing shared files (hub #313,
// work thread #361).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws17 from '../../src/ws17-registry/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const BASE = join(ROOT, 'packages/site-spec/src/ws17-registry');
const read = path => readFileSync(join(ROOT, path), 'utf8');
const readJson = path => JSON.parse(read(path));

const CORE_FILES = [
  'index.mjs',
  'contract.mjs',
  'repository.mjs',
  'registry.mjs',
  'styles.mjs',
  'fixtures.mjs',
  'render.mjs',
  'catalog.mjs',
  'validation.mjs'
];
const NODE_ADAPTERS = ['cli.mjs', 'demo.mjs'];

test('WS17 contract and catalogue expose the 35-variant reconciliation and truthful boundaries', () => {
  assert.equal(ws17.WS17_SCHEMA, 'launch-and-own/ws17-registry');
  assert.equal(ws17.WS17_VERSION, 1);
  assert.equal(ws17.WS17_CONTRACT.schema, ws17.WS17_SCHEMA);
  assert.equal(ws17.WS17_CONTRACT.status, 'implemented-offline-slice');
  assert.equal(ws17.WS17_CONTRACT.variantCount, 35);
  assert.equal(ws17.WS17_CONTRACT.foundationCount, 10);
  assert.equal(ws17.WS17_CONTRACT.newVariantCount, 25);
  assert.equal(ws17.WS17_CONTRACT.familyCount, 18);
  assert.equal(ws17.WS17_CONTRACT.defaultRegistryCount, 14);
  assert.equal(ws17.WS17_CONTRACT.boundaries.sharedFilesEdited, false);
  assert.equal(ws17.WS17_CONTRACT.boundaries.defaultRegistryMutated, false);
  assert.deepEqual(ws17.WS17_CONTRACT.boundaries.ownedGlobs, [
    'packages/site-spec/src/ws17-registry/**',
    'packages/site-spec/test/ws17-registry/**'
  ]);
  assert.match(ws17.WS17_CONTRACT.notice, /offline only|not owner acceptance/i);
  assert.equal(ws17.WS17_DEPENDENCIES.version, 1);
  assert.deepEqual(ws17.WS17_DEPENDENCIES.externalRuntimeDependencies, []);
  assert.deepEqual(ws17.WS17_DEPENDENCIES.packageDependenciesAdded, []);
  assert.equal(ws17.WS17_DEPENDENCIES.buildStep, 'none');
  assert.equal(ws17.WS17_DEPENDENCIES.coreNodeBuiltins, false);
  assert.equal(ws17.WS17_DEPENDENCIES.networkRequiredForRendering, false);
  assert.equal(ws17.WS17_DEPENDENCIES.defaultRegistryMutated, false);
  assert.equal(ws17.WS17_DEPENDENCIES.assetPipeline, 'disabled-pending-asset-contract');
  assert.equal(ws17.WS17_DEPENDENCIES.secondPublishingStack, false);
  assert.deepEqual(ws17.WS17_PRESET_APPEARANCES, [
    { preset: 'fieldnote', colorMode: 'light', density: 'comfortable' },
    { preset: 'signal', colorMode: 'dark', density: 'compact' }
  ]);
  assert.equal(ws17.WS17_TOKEN_COUNT, 63);
  assert.equal(ws17.WS17_ISOLATION.scopeKey, 'site:ws17-isolated');
});

test('core WS17 files are pure ESM with zero dependencies and only relative approved imports', () => {
  const actual = readdirSync(BASE).filter(name => name.endsWith('.mjs')).sort();
  assert.deepEqual(actual, [...CORE_FILES, ...NODE_ADAPTERS].sort());
  for (const file of CORE_FILES) {
    const path = join(BASE, file);
    assert.equal(existsSync(path), true, file + ' must exist');
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /\b(?:from|import)\s+['"]node:/, file + ' must not import Node built-ins');
    assert.doesNotMatch(source, /\bfetch\s*\(/, file + ' must not call fetch');
    assert.doesNotMatch(source, /\bimport\s*\(/, file + ' must not dynamically import');
    assert.doesNotMatch(source, /\b(?:window|document)\s*\./, file + ' must not use DOM globals');
    assert.doesNotMatch(source, /\bTextEncoder\b/, file + ' must not rely on web globals');
    const specifiers = [...source.matchAll(/^(?:import\s+(?:[^'"]*?\sfrom\s+)?|export\s+(?:\*|\{[^}]*\})\s+from\s+)['"]([^'"]+)['"]/gm)]
      .map(match => match[1]);
    for (const specifier of specifiers) {
      assert.match(specifier, /^(?:\.\/|\.\.\/|\.\.\/\.\.\/(?:design-system|\.\.\/\.\.\/src\/))/, file + ' has unexpected import: ' + specifier);
      assert.doesNotMatch(specifier, /node:/);
    }
  }
  for (const adapter of NODE_ADAPTERS) {
    const path = join(BASE, adapter);
    assert.equal(existsSync(path), true, adapter + ' must exist');
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /\bfetch\s*\(/, adapter + ' must not call fetch');
    assert.doesNotMatch(source, /\bimport\s*\(/, adapter + ' must not dynamically import');
    const imports = [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(match => match[1]);
    assert.ok(imports.includes('./index.mjs'), adapter + ' must import the pure entry point');
    for (const specifier of imports) {
      assert.match(specifier, /^(?:\.\/index\.mjs|node:(?:fs\/promises|path|url))$/, adapter + ' has unexpected import: ' + specifier);
    }
  }
  assert.equal(existsSync(join(BASE, 'README.md')), true);
  const readme = read('packages/site-spec/src/ws17-registry/README.md');
  for (const phrase of [
    '35 variants', '18 families', 'fieldnote', 'signal', 'token contrast',
    'duplication', 'isolated rendering', 'npm test',
    'npm --prefix packages/site-spec test', 'demo.mjs', 'cli.mjs',
    'module-fixtures.ws17.json'
  ]) {
    assert.match(readme, new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), 'README must document ' + phrase);
  }
  assert.equal(existsSync(join(BASE, 'fixtures', 'module-fixtures.ws17.json')), true);
  const fixtureDocs = readJson('packages/site-spec/src/ws17-registry/fixtures/module-fixtures.ws17.json');
  assert.equal(fixtureDocs.schema, ws17.WS17_FIXTURE_SCHEMA);
  assert.equal(fixtureDocs.version, ws17.WS17_FIXTURE_VERSION);
  assert.equal(fixtureDocs.cases.length, 70);
});

test('WS17 wiring patch is well-formed and targets existing shared files without editing them', () => {
  const patch = ws17.WS17_WIRING_PATCH;
  assert.ok(Array.isArray(patch));
  const indexPatch = patch.find(entry => entry.file === 'packages/site-spec/src/index.mjs');
  assert.equal(indexPatch.action, 'replace');
  assert.ok(indexPatch.after.includes("export * from './ws17-registry/index.mjs';"));
  assert.ok(indexPatch.after.includes("export * from './ws10-independent/index.mjs';"));
  const manifestPatches = patch.filter(entry => entry.file === 'packages/site-spec/package.json' && entry.action === 'replace');
  assert.equal(manifestPatches.length, 1);
  assert.ok(manifestPatches[0].after.includes('"./ws17": "./src/ws17-registry/index.mjs"'));
  assert.ok(manifestPatches[0].after.includes('"ws17": "node ./src/ws17-registry/cli.mjs"'));
  const workflowPatch = patch.find(entry => entry.file === '.github/workflows/test.yml');
  assert.equal(workflowPatch.action, 'none-required');
  assert.equal(workflowPatch.before, null);
  assert.equal(workflowPatch.after, null);
  assert.equal(ws17.WS17_CI_INTEGRATION.ciEditRequired, false);
  assert.equal(ws17.WS17_CI_INTEGRATION.discoveredTestGlob, 'packages/site-spec/test/ws17-registry/*.test.mjs');

  const sharedIndex = read('packages/site-spec/src/index.mjs');
  if (sharedIndex.includes("export * from './ws17-registry/index.mjs';")) {
    assert.equal(sharedIndex.split("export * from './ws17-registry/index.mjs';").length, 2);
  } else {
    assert.ok(sharedIndex.includes(indexPatch.before), 'shared index before block should match the unwired baseline');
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
