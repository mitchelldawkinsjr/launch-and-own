// WS15 contract, purity, catalogue and scoped wiring tests (M3 hub #313, work
// thread #359). Proves the slice stays zero-dependency pure ESM outside the
// Node-only CLI/demo adapters and that the wiring proposal stays aligned with
// the shared files without editing them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws15 from '../../src/ws15-conversion/index.mjs';
import * as ws5 from '../../src/ws5-implement/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const BASE = join(ROOT, 'packages/site-spec/src/ws15-conversion');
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

test('WS15 contract and catalogue expose the four conversion variants and adapter policy', () => {
  assert.equal(ws15.WS15_SCHEMA, 'launch-and-own/ws15-conversion');
  assert.equal(ws15.WS15_VERSION, 1);
  assert.equal(ws15.WS15_CONTRACT.schema, ws15.WS15_SCHEMA);
  assert.equal(ws15.WS15_CONTRACT.status, 'implemented-offline-slice');
  assert.equal(ws15.WS15_CONTRACT.boundaries.sharedFilesEdited, false);
  assert.equal(ws15.WS15_CONTRACT.boundaries.ws7Independent, true);
  assert.equal(ws15.WS15_CONTRACT.boundaries.ws8Independent, true);
  assert.equal(ws15.WS15_CONTRACT.boundaries.productionBehaviorChanged, false);
  assert.deepEqual(ws15.WS15_CONTRACT.boundaries.runtimeChanges, []);
  assert.deepEqual(ws15.WS15_CONTRACT.assets.externalRequests, []);
  assert.deepEqual(ws15.WS15_CONTRACT.assets.fileAssets, []);
  assert.equal(ws15.WS15_CONTRACT.assets.assetPipeline, 'disabled-pending-asset-contract');
  assert.deepEqual(ws15.WS15_MODULE_IDS, [
    'testimonials.carousel',
    'cta.split',
    'pricing.plan-grid',
    'contact.split-form'
  ]);
  assert.match(ws15.WS15_CONTACT_ADAPTER_POLICY.adapterContract, /validateContactFormAttachment/);
  assert.match(ws15.WS15_CONTACT_ADAPTER_POLICY.withoutAdapter, /no form/i);
  assert.match(ws15.WS15_CONTACT_ADAPTER_POLICY.withAdapter, /never pre-rendered/);
  assert.deepEqual(ws15.WS15_DEPENDENCIES.requires, [
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1',
    'ws6-implement@1',
    'ws11-confirm@1'
  ]);
  assert.deepEqual(ws15.WS15_DEPENDENCIES.externalRuntimeDependencies, []);
  assert.deepEqual(ws15.WS15_DEPENDENCIES.packageDependenciesAdded, []);
  assert.equal(ws15.WS15_DEPENDENCIES.buildStep, 'none');
  assert.equal(ws15.WS15_DEPENDENCIES.coreNodeBuiltins, false);
  assert.equal(ws15.WS15_DEPENDENCIES.networkRequiredForRendering, false);
  assert.equal(ws15.WS15_DEPENDENCIES.ws7Coupled, false);
  assert.equal(ws15.WS15_DEPENDENCIES.ws8Coupled, false);
  assert.match(ws15.WS15_ACCESSIBILITY_CONTRACT.reducedMotion, /no fake pause control/i);
  assert.match(ws15.WS15_ACCESSIBILITY_CONTRACT.noFakeSuccess, /never pre-renders success/i);
  assert.match(ws15.WS15_ACCESSIBILITY_CONTRACT.keyboard, /focus-visible/);

  const catalogA = ws15.buildWs15Catalog();
  const catalogB = ws15.buildWs15Catalog();
  assert.equal(JSON.stringify(catalogA), JSON.stringify(catalogB));
  assert.equal(catalogA.schema, ws15.WS15_CATALOG_SCHEMA);
  assert.equal(catalogA.version, ws15.WS15_CATALOG_VERSION);
  assert.equal(catalogA.variantCount, 4);
  assert.deepEqual(catalogA.variantIds, ws15.WS15_MODULE_IDS);
  assert.ok(catalogA.variants.every(variant => variant.rendererAvailable === true));
  assert.ok(catalogA.variants.every(variant => variant.accessibility && variant.accessibility.role.length > 0));
  assert.equal(catalogA.variants.find(variant => variant.id === 'cta.split').order, 'after-hero-before-contact');
  assert.equal(catalogA.variants.find(variant => variant.id === 'contact.split-form').order, 'last-content');
  assert.equal(catalogA.registry.base.moduleCount, 14);
  assert.equal(catalogA.registry.extended.moduleCount, 18);
  assert.deepEqual(catalogA.renderers.ws15Ids, ws15.WS15_MODULE_IDS);
  assert.equal(catalogA.renderers.defaultIds.length, 18);
  assert.equal(catalogA.wiring.ci.job, 'site-spec');
  assert.equal(catalogA.wiring.ci.ciEditRequired, false);
  assert.equal(catalogA.boundaries.sharedFilesEdited, false);
  assert.equal(catalogA.fixtures.contactFormFixture, 'packages/site-spec/test/ws15-conversion/fixtures/contact-form.json');
});

test('core WS15 files are pure ESM with zero dependencies and only approved imports', () => {
  for (const file of CORE_FILES) {
    const path = join(BASE, file);
    assert.ok(existsSync(path), file + ' must exist');
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /\b(?:from|import)\s+['"]node:/, file + ' must not import Node built-ins');
    assert.doesNotMatch(source, /\bfetch\s*\(/, file + ' must not call fetch');
    assert.doesNotMatch(source, /\bimport\s*\(/, file + ' must not dynamically import');
    assert.doesNotMatch(source, /\b(?:window|document)\s*\./, file + ' must not use DOM globals');
    const specifiers = [
      ...source.matchAll(/(?:^|\n)import\s+(?:[^;]*?\s+from\s+)?['"]([^'"]+)['"]/g),
      ...source.matchAll(/(?:^|\n)export\s+(?:\*(?:\s+as\s+[A-Za-z0-9_$]+)?|\{[\s\S]*?\})\s+from\s+['"]([^'"]+)['"]/g)
    ].map(match => match[1]);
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
  assert.ok(existsSync(join(BASE, 'README.md')), 'WS15 README must exist');
});

test('WS15 variants only appear in the explicit WS15 registry and leave the frozen default unchanged', () => {
  assert.equal(ws5.DEFAULT_MODULE_REGISTRY.moduleIds.length, 14);
  assert.equal(ws5.DEFAULT_MODULE_REGISTRY.id, 'launch-and-own/default-registry');
  for (const id of ws15.WS15_MODULE_IDS) {
    assert.equal(ws5.DEFAULT_MODULE_REGISTRY.has(id), false);
    assert.equal(ws15.WS15_MODULE_REGISTRY.has(id), true);
  }
  assert.equal(ws15.WS15_MODULE_REGISTRY.moduleIds.length, 18);
  assert.deepEqual(ws15.WS15_MODULE_REGISTRY.moduleIds.slice(14), ws15.WS15_MODULE_IDS);
  assert.equal(ws15.WS15_MODULE_REGISTRY.id, ws15.WS15_REGISTRY_ID);
  assert.notEqual(ws15.WS15_MODULE_REGISTRY.digest, ws5.DEFAULT_MODULE_REGISTRY.digest);
  assert.ok(Object.isFrozen(ws15.WS15_MODULE_REGISTRY));
  assert.equal(ws5.validateModuleRegistry(ws15.WS15_MODULE_REGISTRY).ok, true);
  assert.equal(ws15.WS15_MODULE_REGISTRY.has('navigation.centered'), false);
  assert.equal(ws15.WS15_MODULE_REGISTRY.has('faq.accordion'), false);

  const fieldnote = readJson('packages/site-spec/test/ws15-conversion/fixtures/site-spec-ws15.fieldnote.json');
  const defaultRefusal = ws5.validateSiteSpec(fieldnote, { registry: ws5.DEFAULT_MODULE_REGISTRY });
  assert.equal(defaultRefusal.ok, false);
  assert.ok(defaultRefusal.errors.some(error => error.code === 'unknown_module_id' && error.moduleId === 'cta.split'));

  // Raw WS5 resolves the extended ids but cannot fill closed module props;
  // the WS15 validation layer supplies and validates those props explicitly.
  const rawExtended = ws5.validateSiteSpec(fieldnote, {
    registry: ws15.WS15_MODULE_REGISTRY,
    scopeKey: 'site:alder-rye'
  });
  assert.equal(rawExtended.ok, false);
  assert.equal(ws15.validateWs15Spec(fieldnote, { scopeKey: 'site:alder-rye' }).ok, true);

  const forged = { ...ws15.WS15_MODULE_REGISTRY };
  const forgedResult = ws15.validateWs15Spec(fieldnote, { registry: forged, scopeKey: 'site:alder-rye' });
  assert.equal(forgedResult.ok, true, 'forged registry options are ignored by the trusted wrapper');
  assert.equal(ws5.validateModuleRegistry(forged).ok, false);
});

test('scoped wiring patch proposes only shared package entry/export changes and no CI edit', () => {
  const patch = ws15.WS15_WIRING_PATCH;
  assert.ok(Array.isArray(patch));
  assert.ok(patch.length >= 3);
  const edited = new Set();
  for (const entry of patch) {
    assert.equal(typeof entry.file, 'string');
    assert.ok(existsSync(join(ROOT, entry.file)), entry.file + ' must exist');
    assert.equal(typeof entry.what, 'string');
    if (entry.action === 'replace') {
      assert.equal(typeof entry.before, 'string');
      assert.equal(typeof entry.after, 'string');
      assert.notEqual(entry.before, entry.after);
      assert.match(entry.after, /ws15-conversion/);
      edited.add(entry.file);
    } else {
      assert.equal(entry.action, 'none-required');
      assert.equal(entry.before, null);
      assert.equal(entry.after, null);
    }
  }
  assert.ok(edited.has('packages/site-spec/src/index.mjs'));
  assert.ok(edited.has('packages/site-spec/package.json'));
  assert.ok(patch.some(entry => entry.file === '.github/workflows/test.yml' && entry.action === 'none-required'));
  const packageManifest = readJson('packages/site-spec/package.json');
  assert.equal(packageManifest.scripts.test, 'node --test');
  assert.equal(Object.hasOwn(packageManifest, 'dependencies'), false);
  assert.equal(Object.hasOwn(packageManifest, 'workspaces'), false);
  assert.equal(ws15.WS15_CI_INTEGRATION.workflow, '.github/workflows/test.yml');
  assert.equal(ws15.WS15_CI_INTEGRATION.job, 'site-spec');
  assert.equal(ws15.WS15_CI_INTEGRATION.ciEditRequired, false);
});

test('existing CI and package test commands discover WS15 tests with no dependency or workflow edit required', () => {
  const workflow = read('.github/workflows/test.yml');
  assert.match(workflow, /site-spec:/);
  assert.match(workflow, /working-directory: packages\/site-spec/);
  assert.match(workflow, /run: npm test/);
  const packageManifest = readJson('packages/site-spec/package.json');
  assert.equal(packageManifest.scripts.test, 'node --test');
  assert.equal(Object.hasOwn(packageManifest, 'dependencies'), false);
  assert.equal(Object.hasOwn(packageManifest, 'workspaces'), false);
  const testDir = join(ROOT, 'packages/site-spec/test/ws15-conversion');
  assert.ok(existsSync(testDir));
  const testFiles = readdirSync(testDir).filter(name => name.endsWith('.test.mjs'));
  assert.ok(testFiles.length >= 4);
  assert.ok(testFiles.includes('compose.test.mjs'));
  assert.ok(testFiles.includes('fixtures-validation.test.mjs'));
});
