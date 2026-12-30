// WS6 contract, package purity and scoped wiring/dependency patch tests
// (hub #313, work thread #332). Proves the slice stays zero-dependency pure
// ESM outside the Node-only CLI adapter, and that the exact wiring proposals
// apply cleanly to shared files without adding dependencies or workspaces.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws6 from '../../src/ws6-implement/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const read = path => readFileSync(join(ROOT, path), 'utf8');
const readJson = path => JSON.parse(read(path));

const CORE_FILES = [
  'index.mjs',
  'contract.mjs',
  'dependencies.mjs',
  'local-assets.mjs',
  'metadata.mjs',
  'renderers.mjs',
  'compose.mjs',
  'catalog.mjs'
];
const NODE_ADAPTER = 'cli.mjs';
const ALLOWED_CORE_IMPORT = /^(?:\.\/[a-z0-9-]+\.mjs|\.\.\/ws5-implement\/index\.mjs|\.\.\/\.\.\/design-system\/index\.mjs|\.\.\/\.\.\/\.\.\/\.\.\/src\/ws[23]-define\/index\.mjs)$/;

test('WS6 contract and dependency metadata expose the complete offline composition surface', () => {
  assert.equal(ws6.WS6_SCHEMA, 'launch-and-own/ws6-implement');
  assert.equal(ws6.WS6_VERSION, 1);
  assert.equal(ws6.COMPOSITION_SCHEMA, 'launch-and-own/static-composition');
  assert.equal(ws6.CLI_SCHEMA, 'launch-and-own/ws6-cli');
  assert.deepEqual(ws6.CLI_COMMANDS, ['validate', 'preview', 'build', 'catalog']);
  assert.equal(ws6.WS6_CONTRACT.schema, ws6.WS6_SCHEMA);
  assert.equal(ws6.WS6_CONTRACT.status, 'implemented-offline-slice');
  assert.equal(ws6.WS6_CONTRACT.assets.assetPipeline, 'disabled-pending-asset-contract');
  assert.deepEqual(ws6.WS6_CONTRACT.assets.externalRequests, []);
  assert.deepEqual(ws6.WS6_CONTRACT.assets.fileAssets, []);
  assert.equal(ws6.WS6_CONTRACT.seo.canonicalLinkEmitted, undefined);
  assert.match(ws6.WS6_CONTRACT.seo.htmlLinkPolicy, /link rel="canonical"/);
  assert.equal(ws6.WS6_CONTRACT.boundaries.sharedFilesEdited, false);
  assert.deepEqual(ws6.WS6_CONTRACT.boundaries.runtimeChanges, []);
  for (const command of ws6.CLI_COMMANDS) {
    assert.equal(typeof ws6.WS6_CONTRACT.cli.usage[command], 'string');
    assert.match(ws6.WS6_CONTRACT.cli.usage[command], new RegExp('cli\\.mjs ' + command));
  }
  assert.equal(typeof ws6.WS6_CONTRACT.dependencies.required, 'string');
  assert.equal(typeof ws6.WS6_CONTRACT.dependencies.optional, 'string');
  assert.equal(ws6.WS6_DEPENDENCIES.schema, 'launch-and-own/ws6-dependencies');
  assert.deepEqual(ws6.WS6_DEPENDENCIES.requires, [
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1'
  ]);
  assert.deepEqual(ws6.WS6_DEPENDENCIES.externalRuntimeDependencies, []);
  assert.deepEqual(ws6.WS6_DEPENDENCIES.packageDependenciesAdded, []);
  assert.equal(ws6.WS6_DEPENDENCIES.buildStep, 'none');
  assert.equal(ws6.WS6_DEPENDENCIES.coreNodeBuiltins, false);
  assert.equal(ws6.WS6_DEPENDENCIES.networkRequiredForRendering, false);
  assert.equal(ws6.WS6_DEPENDENCIES.nodeOnlyAdapter, './cli.mjs');

  const catalogA = ws6.buildCatalog();
  const catalogB = ws6.buildCatalog();
  assert.equal(JSON.stringify(catalogA), JSON.stringify(catalogB));
  assert.equal(catalogA.moduleCount, 14);
  assert.equal(catalogA.rendererIds.length, 14);
  assert.equal(catalogA.assets.localResponsive.externalRequests.length, 0);
  assert.equal(catalogA.dependencies.nodeOnlyAdapter, './cli.mjs');
});

test('core WS6 files are pure ESM with zero dependencies and only approved imports', () => {
  const base = join(ROOT, 'packages/site-spec/src/ws6-implement');
  for (const file of CORE_FILES) {
    const path = join(base, file);
    assert.ok(existsSync(path), file + ' must exist');
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /\b(?:from|import)\s+['"]node:/, file + ' must not import Node built-ins');
    assert.doesNotMatch(source, /\bfetch\s*\(/, file + ' must not call fetch');
    assert.doesNotMatch(source, /\bimport\s*\(/, file + ' must not dynamically import');
    const specifiers = [...source.matchAll(/^(?:import|export)\s+[^;]*?\bfrom\s+['"]([^'"]+)['"]/gm)].map(match => match[1]);
    assert.ok(specifiers.length > 0, file + ' should import only its reviewed dependencies');
    for (const specifier of specifiers) {
      assert.match(specifier, ALLOWED_CORE_IMPORT, file + ' has unexpected import: ' + specifier);
    }
  }
  const adapterPath = join(base, NODE_ADAPTER);
  assert.ok(existsSync(adapterPath), 'Node CLI adapter must exist');
  const adapter = readFileSync(adapterPath, 'utf8');
  assert.doesNotMatch(adapter, /\bfetch\s*\(/, 'CLI adapter must not call fetch');
  assert.doesNotMatch(adapter, /\bimport\s*\(/, 'CLI adapter must not dynamically import');
  const adapterImports = [...adapter.matchAll(/^import\s+[^;]*?\bfrom\s+['"]([^'"]+)['"]/gm)].map(match => match[1]);
  assert.ok(adapterImports.includes('./index.mjs'));
  for (const specifier of adapterImports) {
    assert.match(specifier, /^(?:\.\/index\.mjs|node:(?:fs\/promises|http|path|url))$/, 'unexpected CLI import: ' + specifier);
  }
  assert.ok(existsSync(join(base, 'README.md')), 'WS6 README must exist');
});

test('scoped wiring patch applies exactly to the shared files without adding dependencies or workspaces', () => {
  const patch = ws6.WS6_WIRING_PATCH;
  assert.ok(Array.isArray(patch));
  assert.ok(patch.length >= 3);
  const editedPackageJsonPaths = new Set();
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
          assert.equal(parsed.exports['./ws6'], './src/ws6-implement/index.mjs');
          assert.equal(parsed.scripts.ws6, 'node ./src/ws6-implement/cli.mjs');
          assert.equal(parsed.scripts.test, 'node --test');
          assert.equal(Object.hasOwn(parsed, 'dependencies'), false);
          assert.equal(Object.hasOwn(parsed, 'workspaces'), false);
        }
        if (entry.file === 'package.json') {
          assert.match(parsed.scripts['test:site-spec-ws6'], /packages\/site-spec\/test\/ws6-implement\/\*\.test\.mjs/);
          assert.equal(Object.hasOwn(parsed, 'dependencies'), false);
          assert.equal(Object.hasOwn(parsed, 'workspaces'), false);
        }
        editedPackageJsonPaths.add(entry.file);
      }
      if (entry.file === 'packages/site-spec/src/index.mjs') {
        assert.ok(updated.includes("export * from './ws6-implement/index.mjs';"));
        // Applying the same proposal again should not create duplicate exports.
        assert.equal(updated.split("export * from './ws6-implement/index.mjs';").length, 2);
        assert.equal(original.includes("export * from './ws6-implement/index.mjs';"), false);
      }
    } else {
      assert.equal(entry.action, 'none-required');
      assert.equal(entry.before, null);
      assert.equal(entry.after, null);
    }
  }
  assert.ok(editedPackageJsonPaths.has('packages/site-spec/package.json'));
  assert.ok(editedPackageJsonPaths.has('package.json'));
});

test('existing CI and package test commands discover the WS6 tests with no dependency or workflow edit required', () => {
  const workflow = read('.github/workflows/test.yml');
  assert.match(workflow, /site-spec:/);
  assert.match(workflow, /working-directory: packages\/site-spec/);
  assert.match(workflow, /run: npm test/);
  const packageManifest = readJson('packages/site-spec/package.json');
  assert.equal(packageManifest.scripts.test, 'node --test');
  assert.equal(Object.hasOwn(packageManifest, 'dependencies'), false);
  assert.equal(Object.hasOwn(packageManifest, 'workspaces'), false);
  const rootManifest = readJson('package.json');
  assert.equal(Object.hasOwn(rootManifest, 'dependencies'), false);
  assert.equal(Object.hasOwn(rootManifest, 'workspaces'), false);
  const integration = ws6.WS6_CI_INTEGRATION;
  assert.equal(integration.workflow, '.github/workflows/test.yml');
  assert.equal(integration.job, 'site-spec');
  assert.equal(integration.workingDirectory, 'packages/site-spec');
  assert.equal(integration.packageTestScript, 'node --test');
  assert.equal(integration.ciEditRequired, false);
  const testDir = join(ROOT, 'packages/site-spec/test/ws6-implement');
  assert.ok(existsSync(testDir));
  const testFiles = readdirSync(testDir).filter(name => name.endsWith('.test.mjs'));
  assert.ok(testFiles.length >= 4, 'WS6 CI test files must be present');
  assert.ok(testFiles.includes('composition.test.mjs'));
  assert.ok(testFiles.includes('seo-assets.test.mjs'));
  assert.ok(testFiles.includes('cli.test.mjs'));
});
