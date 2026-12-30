// WS9 contract, purity, shared-component reuse and scoped wiring tests
// (M2 hub #313, work thread #335). Proves the slice stays zero-dependency pure
// ESM outside Node-only adapters and is wired only through the proposed patch.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws9 from '../../src/ws9-compose/index.mjs';
import * as ws7 from '../../src/ws7-implement/index.mjs';
import * as ws8 from '../../src/ws8-implement/index.mjs';
import * as ws5 from '../../src/ws5-implement/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const BASE = join(ROOT, 'packages/site-spec/src/ws9-compose');
const read = path => readFileSync(join(ROOT, path), 'utf8');
const readJson = path => JSON.parse(read(path));

const CORE_FILES = [
  'index.mjs',
  'contract.mjs',
  'descriptors.mjs',
  'renderers.mjs',
  'module-examples.mjs',
  'validation.mjs',
  'compose.mjs',
  'catalog.mjs'
];
const NODE_ADAPTERS = ['cli.mjs', 'demo.mjs', 'browser-evidence.mjs'];
const ALLOWED_CORE_IMPORT = /^(?:\.\/[a-z0-9-]+\.mjs|\.\.\/ws[5-8]-implement\/index\.mjs|\.\.\/\.\.\/design-system\/index\.mjs|\.\.\/\.\.\/\.\.\/\.\.\/src\/ws[23]-define\/index\.mjs)$/;

test('WS9 contract exposes ten shared WS7/WS8 components, accessibility, proof policy and boundaries', () => {
  assert.equal(ws9.WS9_SCHEMA, 'launch-and-own/ws9-compose');
  assert.equal(ws9.WS9_VERSION, 1);
  assert.equal(ws9.WS9_CONTRACT.schema, ws9.WS9_SCHEMA);
  assert.equal(ws9.WS9_CONTRACT.status, 'implemented-offline-slice');
  assert.equal(ws9.WS9_CONTRACT.boundaries.sharedFilesEdited, false);
  assert.equal(ws9.WS9_CONTRACT.boundaries.productionBehaviorChanged, false);
  assert.equal(ws9.WS9_CONTRACT.boundaries.secondPublishingStack, false);
  assert.deepEqual(ws9.WS9_CONTRACT.boundaries.runtimeChanges, []);
  assert.deepEqual(ws9.WS9_CONTRACT.boundaries.providerCalls, []);
  assert.equal(ws9.WS9_CONTRACT.boundaries.networkRequired, false);

  assert.equal(ws9.WS9_SUPPORTED_MODULE_IDS.length, 10);
  assert.deepEqual([...ws9.WS9_SUPPORTED_MODULE_IDS], [
    ...ws7.WS7_VARIANT_IDS,
    ...ws8.WS8_MODULE_IDS
  ]);
  for (const id of ws7.WS7_VARIANT_IDS) assert.equal(ws9.WS9_SUPPORTED_MODULE_SET.has(id), true);
  for (const id of ws8.WS8_MODULE_IDS) assert.equal(ws9.WS9_SUPPORTED_MODULE_SET.has(id), true);
  assert.equal(ws9.WS9_SUPPORTED_MODULE_SET.has('header.bar'), false);
  assert.equal(ws9.WS9_SUPPORTED_MODULE_SET.has('contact.form'), false);

  assert.deepEqual(ws9.WS9_VIEWPORTS.map(entry => entry.width), [375, 768, 1440]);
  assert.deepEqual(ws9.WS9_ACCESSIBILITY_CONTRACT.widths, [375, 768, 1440]);
  assert.equal(ws9.WS9_PROOF_POLICY.omittedInProofs.includes('testimonials.quote-grid'), true);
  assert.equal(ws9.WS9_PROOF_POLICY.contactEmailInProofs, null);
  assert.equal(ws9.WS9_PROOF_POLICY.noFabricatedTestimonials, true);
  assert.deepEqual(ws9.WS9_PROOF_POLICY.requiredSharedComponents, [
    'navigation.classic',
    'footer.simple',
    'hero.split',
    'about.split-story',
    'services.icon-grid',
    'cta.banner',
    'faq.accordion',
    'gallery.grid',
    'contact.contact-details'
  ]);
  assert.equal(ws9.WS9_COMPOSITION_RULES.repeat.length > 0, true);
  assert.equal(ws9.WS9_COMPOSITION_RULES.brand.includes('WCAG'), true);

  assert.deepEqual(ws9.WS9_DEPENDENCIES.requires, [
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1',
    'ws6-implement@1',
    'ws7-implement@1',
    'ws8-implement@1'
  ]);
  assert.deepEqual(ws9.WS9_DEPENDENCIES.externalRuntimeDependencies, []);
  assert.deepEqual(ws9.WS9_DEPENDENCIES.packageDependenciesAdded, []);
  assert.equal(ws9.WS9_DEPENDENCIES.buildStep, 'none');
  assert.equal(ws9.WS9_DEPENDENCIES.coreNodeBuiltins, false);
  assert.equal(ws9.WS9_DEPENDENCIES.networkRequiredForRendering, false);
});

test('WS9 reuses the exact WS7/WS8 descriptors and renderer functions without mutating source registries', () => {
  assert.equal(ws9.WS9_MODULE_REGISTRY.moduleIds.length, 10);
  assert.deepEqual([...ws9.WS9_MODULE_REGISTRY.moduleIds].sort(), [...ws9.WS9_SUPPORTED_MODULE_IDS].sort());
  for (const id of ws7.WS7_VARIANT_IDS) {
    assert.equal(ws9.WS9_RENDERERS[id], ws7.WS7_RENDERERS[id], id + ' must reuse WS7 renderer');
    assert.equal(ws9.WS9_MODULE_REGISTRY.has(id), true);
  }
  for (const id of ws8.WS8_MODULE_IDS) {
    assert.equal(ws9.WS9_RENDERERS[id], ws8.WS8_MODULE_RENDERERS[id], id + ' must reuse WS8 renderer');
    assert.equal(ws9.WS9_MODULE_REGISTRY.has(id), true);
  }
  assert.equal(ws5.DEFAULT_MODULE_REGISTRY.moduleIds.length, 14);
  assert.equal(ws7.WS7_MODULE_REGISTRY.moduleIds.length, 5);
  assert.equal(ws8.WS8_MODULE_REGISTRY.moduleIds.length, 19);
  assert.equal(ws5.DEFAULT_MODULE_REGISTRY.has('navigation.classic'), false);
  assert.equal(ws5.DEFAULT_MODULE_REGISTRY.has('faq.accordion'), false);
  assert.equal(ws7.WS7_MODULE_REGISTRY.has('faq.accordion'), false);
  assert.equal(ws8.WS8_MODULE_REGISTRY.has('navigation.classic'), false);
  assert.equal(ws9.isWs9SupportedModuleId('hero.editorial'), false);
  assert.equal(ws9.getWs9Descriptor('hero.editorial'), null);
  assert.equal(Object.getPrototypeOf(ws9.resolveWs9Renderers()), null);
});

test('WS9 core files are pure ESM and Node-only adapters stay isolated', () => {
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
    assert.match(source, /\.\/index\.mjs/, adapter + ' must import the pure entry point');
    if (adapter === 'browser-evidence.mjs') {
      assert.match(source, /from 'playwright'/, 'browser evidence uses the repository Playwright devDependency');
    } else {
      const imports = [...source.matchAll(/^import\s+[^;]*?\bfrom\s+['"]([^'"]+)['"]/gm)].map(match => match[1]);
      for (const specifier of imports) {
        assert.match(specifier, /^(?:\.\/index\.mjs|node:(?:fs\/promises|path|url))$/, adapter + ' has unexpected import: ' + specifier);
      }
    }
  }
  assert.ok(existsSync(join(BASE, 'README.md')), 'WS9 README must document the contract');
  for (const fixture of Object.values(ws9.WS9_CONTRACT.fixtures)) {
    assert.ok(existsSync(join(BASE, fixture)), fixture + ' fixture must exist');
  }
});

test('WS9 catalog is deterministic and lists all ten variants, renderers, examples and proof policy', () => {
  const catalogA = ws9.buildWs9Catalog();
  const catalogB = ws9.buildWs9Catalog();
  assert.equal(JSON.stringify(catalogA), JSON.stringify(catalogB));
  assert.equal(catalogA.schema, ws9.WS9_CATALOG_SCHEMA);
  assert.equal(catalogA.version, ws9.WS9_CATALOG_VERSION);
  assert.equal(catalogA.variantCount, 10);
  assert.deepEqual(catalogA.variantIds, ws9.WS9_SUPPORTED_MODULE_IDS);
  assert.ok(catalogA.variants.every(variant => variant.rendererAvailable === true));
  assert.deepEqual(catalogA.renderers.ids, ws9.WS9_RENDERER_IDS);
  assert.equal(catalogA.renderers.count, 10);
  assert.equal(catalogA.registry.supportedCount, 10);
  assert.equal(catalogA.moduleExamples.variantCount, 10);
  assert.equal(catalogA.fixtures.nonprofitProof, 'fixtures/proof-nonprofit.json');
  assert.equal(catalogA.fixtures.homeServicesProof, 'fixtures/proof-home-services.json');
  assert.equal(catalogA.proofPolicy.omittedInProofs.includes('testimonials.quote-grid'), true);
  assert.equal(catalogA.wiring.ci.job, 'site-spec');
  assert.equal(catalogA.wiring.ci.ciEditRequired, false);
  assert.equal(catalogA.boundaries.sharedFilesEdited, false);
});

test('scoped wiring patch applies cleanly to shared files without dependencies or workflow edits', () => {
  const patch = ws9.WS9_WIRING_PATCH;
  assert.ok(Array.isArray(patch));
  assert.ok(patch.length >= 2);
  const edited = new Set();
  for (const entry of patch) {
    assert.equal(typeof entry.file, 'string');
    assert.ok(existsSync(join(ROOT, entry.file)), entry.file + ' must exist');
    if (entry.action === 'replace') {
      const original = read(entry.file);
      assert.ok(original.includes(entry.before), entry.file + ' must contain the pre-patch snippet');
      const updated = original.replace(entry.before, entry.after);
      assert.notEqual(updated, original);
      if (entry.file.endsWith('.json')) {
        const parsed = JSON.parse(updated);
        if (entry.file === 'packages/site-spec/package.json') {
          assert.equal(parsed.exports['./ws9'], './src/ws9-compose/index.mjs');
          assert.equal(parsed.scripts.ws9, 'node ./src/ws9-compose/cli.mjs');
          assert.equal(parsed.scripts.test, 'node --test');
          assert.equal(Object.hasOwn(parsed, 'dependencies'), false);
          assert.equal(Object.hasOwn(parsed, 'workspaces'), false);
        }
      }
      if (entry.file === 'packages/site-spec/src/index.mjs') {
        assert.ok(updated.includes("export * from './ws9-compose/index.mjs';"));
        assert.equal(original.includes("ws9-compose"), false, 'shared entry remains untouched by this slice');
      }
      edited.add(entry.file);
    } else {
      assert.equal(entry.action, 'none-required');
      assert.equal(entry.before, null);
      assert.equal(entry.after, null);
    }
  }
  assert.ok(edited.has('packages/site-spec/package.json'));
  assert.ok(patch.some(entry => entry.file === 'packages/site-spec/src/index.mjs' && entry.action === 'replace'));
});

test('existing CI commands discover WS9 tests and fixtures without workflow or package changes', () => {
  const workflow = read('.github/workflows/test.yml');
  assert.match(workflow, /site-spec:/);
  assert.match(workflow, /working-directory: packages\/site-spec/);
  assert.match(workflow, /run: npm test/);
  const packageManifest = readJson('packages/site-spec/package.json');
  assert.equal(packageManifest.scripts.test, 'node --test');
  assert.equal(Object.hasOwn(packageManifest, 'dependencies'), false);
  assert.equal(Object.hasOwn(packageManifest, 'workspaces'), false);
  assert.equal(ws9.WS9_CI_INTEGRATION.workflow, '.github/workflows/test.yml');
  assert.equal(ws9.WS9_CI_INTEGRATION.job, 'site-spec');
  assert.equal(ws9.WS9_CI_INTEGRATION.ciEditRequired, false);
  const testDir = join(ROOT, 'packages/site-spec/test/ws9-compose');
  assert.ok(existsSync(testDir));
  const testFiles = readdirSync(testDir).filter(name => name.endsWith('.test.mjs'));
  assert.ok(testFiles.length >= 4);
  assert.ok(testFiles.includes('composition.test.mjs'));
  assert.ok(testFiles.includes('validation.test.mjs'));
  assert.ok(testFiles.includes('cli-demo.test.mjs'));
});
