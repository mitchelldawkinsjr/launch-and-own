// WS20 contract, purity, machine-readable catalog and registry tests
// (M4 hub #313). Proves the slice stays pure ESM, reuses the live WS17/WS18/
// WS19/WS4 contracts without mutating them and exposes the full catalog.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws20 from '../../src/ws20-local/index.mjs';
import * as ws17 from '../../src/ws17-registry/index.mjs';
import * as ws18 from '../../src/ws18-industry/index.mjs';
import { DEFAULT_MODULE_REGISTRY } from '../../src/ws5-implement/index.mjs';
import { resolveAppearance } from '../../design-system/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const BASE = join(ROOT, 'packages/site-spec/src/ws20-local');
const read = path => readFileSync(join(ROOT, path), 'utf8');
const readJson = path => JSON.parse(read(path));
const clone = value => JSON.parse(JSON.stringify(value));

const CORE_FILES = [
  'index.mjs',
  'contract.mjs',
  'shared.mjs',
  'repository.mjs',
  'brand.mjs',
  'validation.mjs',
  'preview.mjs',
  'catalog.mjs',
  'bundle.mjs',
  'snapshots.mjs'
];
const NODE_ADAPTERS = ['cli.mjs', 'demo.mjs'];

const catalog = ws20.buildWs20Catalog();
const registry = ws20.buildWs20Registry();
const fixtureRegistry = readJson('packages/site-spec/src/ws20-local/fixtures/registry.ws20.json');

test('WS20 contract exposes catalog, preview, device width, brand and safety boundaries', () => {
  assert.equal(ws20.WS20_SCHEMA, 'launch-and-own/ws20-local');
  assert.equal(ws20.WS20_VERSION, 1);
  assert.equal(ws20.WS20_CONTRACT.status, 'implemented-offline-slice');
  assert.equal(ws20.WS20_CONTRACT.provides.moduleCatalog, true);
  assert.equal(ws20.WS20_CONTRACT.provides.machineReadableRegistry, true);
  assert.equal(ws20.WS20_CONTRACT.provides.generatedPreviewConfig, true);
  assert.equal(ws20.WS20_CONTRACT.provides.localWebsitePreview, true);
  assert.equal(ws20.WS20_CONTRACT.provides.authoringDocs, true);
  assert.equal(ws20.WS20_CONTRACT.boundaries.sharedFilesEdited, false);
  assert.equal(ws20.WS20_CONTRACT.boundaries.productionBehaviorChanged, false);
  assert.equal(ws20.WS20_CONTRACT.boundaries.networkRequired, false);
  assert.equal(ws20.WS20_CONTRACT.boundaries.arbitraryExecutableContent, false);
  assert.equal(ws20.WS20_CONTRACT.boundaries.secondPublishingStack, false);
  assert.deepEqual(ws20.WS20_CONTRACT.boundaries.runtimeChanges, []);
  assert.deepEqual(ws20.WS20_CONTRACT.boundaries.providerCalls, []);
  assert.deepEqual(ws20.WS20_CONTRACT.boundaries.paidServices, []);
  assert.deepEqual(ws20.WS20_CONTRACT.boundaries.liveServices, []);
  assert.deepEqual(ws20.WS20_DEVICE_WIDTHS.map(entry => [entry.id, entry.width, entry.height]), [
    ['mobile', 375, 900],
    ['tablet', 768, 1024],
    ['desktop', 1440, 1000]
  ]);
  assert.deepEqual(ws20.WS20_BREAKPOINTS, { narrowMaxPx: 640, mediumMinPx: 720, wideMinPx: 1024 });
  assert.equal(ws20.WS20_SECURITY_POLICY.noArbitraryExecutableContent, true);
  assert.equal(ws20.WS20_SECURITY_POLICY.noScripts, true);
  assert.equal(ws20.WS20_SECURITY_POLICY.noInlineEventHandlers, true);
  assert.equal(ws20.WS20_SECURITY_POLICY.noIframesOrEmbeds, true);
  assert.equal(ws20.WS20_SECURITY_POLICY.noForms, true);
  assert.equal(ws20.WS20_SECURITY_POLICY.noRemoteAssets, true);
  assert.equal(ws20.WS20_SECURITY_POLICY.noNetworkRequests, true);
  assert.equal(ws20.WS20_SECURITY_POLICY.noProviderCalls, true);
  assert.equal(ws20.WS20_SECURITY_POLICY.noPaidServices, true);
  assert.equal(ws20.WS20_SECURITY_POLICY.noLiveServices, true);
  assert.equal(ws20.WS20_SECURITY_POLICY.noCredentialsOrSecrets, true);
  assert.equal(ws20.WS20_SECURITY_POLICY.bindsLoopbackOnly, true);
  assert.equal(ws20.WS20_SECURITY_POLICY.readOnlyServer, true);
  assert.deepEqual(ws20.WS20_SECURITY_POLICY.allowedMethods, ['GET', 'HEAD']);
  assert.match(ws20.WS20_SECURITY_POLICY.csp, /default-src 'none'/);
  assert.equal(ws20.WS20_DEPENDENCIES.coreNodeBuiltins, false);
  assert.equal(ws20.WS20_DEPENDENCIES.coreDomGlobals, false);
  assert.equal(ws20.WS20_DEPENDENCIES.coreNetworkFetch, false);
  assert.equal(ws20.WS20_DEPENDENCIES.networkRequiredForRendering, false);
  assert.deepEqual(ws20.WS20_DEPENDENCIES.externalRuntimeDependencies, []);
  assert.deepEqual(ws20.WS20_DEPENDENCIES.packageDependenciesAdded, []);
  assert.equal(ws20.WS20_CI_INTEGRATION.ciEditRequired, false);
  assert.match(ws20.WS20_EXPORT_NOTICE, /offline|not an approval/i);
  assert.match(ws20.WS20_PREVIEW_NOTICE, /offline|loopback/i);
  assert.match(ws20.WS20_CATALOG_NOTICE, /offline|AI/i);
  const patch = ws20.WS20_WIRING_PATCH;
  assert.ok(patch.some(entry => entry.file === 'packages/site-spec/src/index.mjs' &&
    entry.after.includes("export * from './ws20-local/index.mjs';")));
  assert.ok(patch.some(entry => entry.file === 'packages/site-spec/package.json' &&
    entry.after.includes('"./ws20": "./src/ws20-local/index.mjs"') &&
    entry.after.includes('"ws20": "node ./src/ws20-local/cli.mjs"')));
});

test('WS20 core files are pure ESM and Node-only adapters stay isolated', () => {
  const actual = readdirSync(BASE).filter(name => name.endsWith('.mjs')).sort();
  assert.deepEqual(actual, [...CORE_FILES, ...NODE_ADAPTERS].sort());
  for (const file of CORE_FILES) {
    const source = readFileSync(join(BASE, file), 'utf8');
    assert.doesNotMatch(source, /\b(?:from|import)\s+['"]node:/, file + ' must not import Node built-ins');
    assert.doesNotMatch(source, /\bfetch\s*\(/, file + ' must not call fetch');
    assert.doesNotMatch(source, /\bimport\s*\(/, file + ' must not dynamically import');
    assert.doesNotMatch(source, /\b(?:window|globalThis)\s*\.|\bdocument\.(?:querySelector|createElement|getElementById|body|head|write)\b/, file + ' must not use DOM globals');
    const specifiers = [...source.matchAll(/^(?:import\s+(?:[^'"]*?\sfrom\s+)?|export\s+(?:\*|\{[^}]*\})\s+from\s+)['"]([^'"]+)['"]/gm)]
      .map(match => match[1]);
    for (const specifier of specifiers) {
      assert.doesNotMatch(specifier, /node:/);
      if (file === 'validation.mjs' && specifier === '../../../../src/ws3-define/safety.mjs') continue;
      if (file === 'repository.mjs') {
        assert.match(specifier, /^(?:\.\/|\.\.\/)/, file + ' has unexpected import: ' + specifier);
      } else {
        assert.match(specifier, /^\.\/[a-z0-9-]+\.mjs$/, file + ' has unexpected import: ' + specifier);
      }
    }
  }
  for (const adapter of NODE_ADAPTERS) {
    const source = readFileSync(join(BASE, adapter), 'utf8');
    assert.doesNotMatch(source, /\bfetch\s*\(/, adapter + ' must not call fetch');
    assert.doesNotMatch(source, /\bimport\s*\(/, adapter + ' must not dynamically import');
    const imports = [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(match => match[1]);
    assert.ok(imports.includes('./index.mjs'), adapter + ' must import the pure entry point');
    for (const specifier of imports) {
      assert.match(specifier, /^(?:\.\/index\.mjs|node:(?:fs\/promises|http|path|url))$/, adapter + ' has unexpected import: ' + specifier);
    }
  }
  assert.equal(existsSync(join(BASE, 'README.md')), true);
  assert.equal(existsSync(join(BASE, 'AUTHORING.md')), true);
  const readme = read('packages/site-spec/src/ws20-local/README.md');
  for (const phrase of [
    '35 variants', 'version', 'schema', 'props', 'fixture', 'device widths', 'brand controls',
    'generated config', 'registry', 'preview', '375', '768', '1440', 'no arbitrary executable content',
    'no paid', 'no live', 'snapshot', 'authoring', 'npm --prefix packages/site-spec test'
  ]) {
    assert.match(readme, new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), 'README must document ' + phrase);
  }
  const authoring = read('packages/site-spec/src/ws20-local/AUTHORING.md');
  for (const phrase of ['validate', 'preview', 'registry.ws20.json', 'cli.mjs snapshots', 'brand', 'device widths', 'AI']) {
    assert.match(authoring, new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), 'AUTHORING must document ' + phrase);
  }
});

test('WS20 catalog lists all 35 variants with version, schema, props, fixture, widths, brand controls and generated config', () => {
  assert.equal(catalog.schema, ws20.WS20_CATALOG_SCHEMA);
  assert.equal(catalog.version, ws20.WS20_CATALOG_VERSION);
  assert.equal(catalog.variantCount, 35);
  assert.equal(catalog.familyCount, 18);
  assert.deepEqual([...catalog.variantIds], [...ws17.WS17_VARIANT_IDS]);
  assert.equal(catalog.variants.length, 35);
  assert.equal(catalog.families.length, 18);
  assert.equal(catalog.fixtures.caseCount, 70);
  assert.equal(catalog.fixtures.expectedCaseCount, 70);
  assert.deepEqual(catalog.fixtures.countsByPreset, { fieldnote: 35, signal: 35 });
  assert.deepEqual(catalog.deviceWidths.map(entry => entry.width), [375, 768, 1440]);
  assert.deepEqual(catalog.breakpoints, ws20.WS20_BREAKPOINTS);
  assert.equal(catalog.brandControls.presetIds.join(','), 'fieldnote,signal');
  assert.equal(catalog.brandControls.tokenCount, 63);
  assert.equal(catalog.brandControls.contrastPairCount, 12);
  assert.equal(catalog.brandControls.requiresContrast, true);
  assert.equal(catalog.brandControls.brandingFields.join(','), 'name,accent,accentForeground,focusRing');
  assert.equal(catalog.ai.schema, ws20.WS20_AI_GUIDE_SCHEMA);
  assert.ok(catalog.ai.workflow.length >= 4);
  assert.equal(catalog.industryPresets.length, 4);
  assert.equal(catalog.pageComposition.pageTypes.length, 7);
  assert.equal(catalog.pageComposition.reusableModuleCount, 35);
  assert.equal(catalog.preview.siteCount, 6);
  assert.equal(catalog.preview.pageCount, 23);
  assert.deepEqual(catalog.generatedConfig, ws20.buildWs20PreviewConfig());
  assert.equal(catalog.generatedConfig.configDigest, catalog.preview.generatedConfigDigest);
  assert.equal(ws20.validateWs20Catalog(catalog, { expectedDigest: catalog.catalogDigest }).ok, true);
  assert.equal(Object.isFrozen(catalog), true);
  assert.equal(Object.isFrozen(catalog.variants), true);

  const fingerprint = JSON.stringify(catalog);
  assert.equal(fingerprint.includes('scopeKey'), false);
  for (const variant of catalog.variants) {
    assert.equal(variant.version, 1);
    assert.equal(variant.contractVersion, 1);
    assert.equal(variant.descriptorVersion, 1);
    assert.equal(variant.schemaVersion, 1);
    assert.equal(variant.propSchema.id, variant.id);
    assert.equal(variant.propSchema.schema, 'launch-and-own/typed-schema');
    assert.equal(variant.propSchema.version, 1);
    assert.deepEqual(variant.props.fieldNames, [...variant.propSchema.fieldNames]);
    assert.equal(variant.props.name === undefined, true);
    assert.equal(variant.props.fieldNames.every(field => Object.hasOwn(variant.props.fields, field)), true);
    assert.equal(variant.props.requiredFields.every(field => variant.props.fields[field].required === true), true);
    assert.equal(variant.fixture.cases.length, 2);
    assert.deepEqual(variant.fixture.cases.map(entry => entry.preset).sort(), ['fieldnote', 'signal']);
    for (const entry of variant.fixture.cases) {
      assert.equal(entry.moduleId, variant.id);
      assert.equal(entry.previewPath, 'modules/' + variant.id + '/' + entry.preset + '/index.html');
      assert.equal(ws17.validateWs17ModuleProps(variant.id, entry.props).ok, true, variant.id + ' fixture props valid');
      for (const fieldName of variant.requires.contentFields) {
        assert.equal(Object.hasOwn(entry.props, fieldName), true, variant.id + ' fixture supplies ' + fieldName);
      }
    }
    const manifest = ws17.buildWs17VariantManifest(variant.id);
    assert.equal(variant.descriptorDigest, manifest.descriptorDigest);
    assert.notEqual(variant.propSchema, ws17.WS17_MODULE_DESCRIPTORS.find(entry => entry.id === variant.id).propSchema);
  }
  const registryBefore = ws17.WS17_MODULE_REGISTRY.digest;
  const again = ws20.buildWs20Catalog({ fixtureSet: readJson('packages/site-spec/src/ws17-registry/fixtures/module-fixtures.ws17.json') });
  assert.equal(again.catalogDigest, catalog.catalogDigest);
  assert.equal(ws17.WS17_MODULE_REGISTRY.digest, registryBefore);
  assert.equal(DEFAULT_MODULE_REGISTRY.modules.length, 14);
  assert.equal(ws17.WS17_NEW_VARIANT_IDS.every(id => !DEFAULT_MODULE_REGISTRY.has(id)), true);
});

test('WS20 registry is machine-readable for AI and matches the committed fixture', () => {
  assert.equal(registry.schema, ws20.WS20_REGISTRY_SCHEMA);
  assert.equal(registry.version, ws20.WS20_REGISTRY_VERSION);
  assert.equal(registry.catalogDigest, catalog.catalogDigest);
  assert.equal(registry.catalog.catalogDigest, catalog.catalogDigest);
  assert.equal(ws20.validateWs20Registry(registry, {
    expectedDigest: registry.registryDigest,
    expectedCatalogDigest: catalog.catalogDigest
  }).ok, true);
  assert.equal(JSON.stringify(registry), JSON.stringify(fixtureRegistry));
  assert.equal(read('packages/site-spec/src/ws20-local/fixtures/registry.ws20.json'), JSON.stringify(registry, null, 2) + '\n');
  assert.equal(fixtureRegistry.ai.entryPoints.registryJson, 'packages/site-spec/src/ws20-local/fixtures/registry.ws20.json');
  assert.equal(fixtureRegistry.catalog.variants.length, 35);
  assert.equal(fixtureRegistry.catalog.generatedConfig.schema, 'launch-and-own/ws20-preview-config');
  assert.equal(Object.isFrozen(registry), true);
});

test('WS20 catalog and registry validators refuse stale, substituted and tampered evidence without callbacks', () => {
  const stale = ws20.validateWs20Catalog(catalog, { expectedDigest: '0'.repeat(64) });
  assert.equal(stale.ok, false);
  assert.ok(stale.errors.some(entry => entry.code === 'stale_catalog_digest'));

  const tampered = clone(catalog);
  tampered.variants[0].version = 2;
  const tamperedResult = ws20.validateWs20Catalog(tampered);
  assert.equal(tamperedResult.ok, false);
  assert.ok(tamperedResult.errors.some(entry => entry.code === 'invalid_variant_version'));
  const digestTampered = clone(catalog);
  digestTampered.variants[0].label = 'Changed label without digest';
  const digestResult = ws20.validateWs20Catalog(digestTampered);
  assert.equal(digestResult.ok, false);
  assert.ok(digestResult.errors.some(entry => entry.code === 'catalog_digest_mismatch'));

  const unknownKey = clone(catalog);
  unknownKey.script = 'alert(1)';
  const unknownResult = ws20.validateWs20Catalog(unknownKey);
  assert.equal(unknownResult.ok, false);
  assert.ok(unknownResult.errors.some(entry => entry.code === 'unknown_catalog_field'));

  const badRegistry = clone(registry);
  badRegistry.catalog.ai.purpose = 'tampered';
  assert.equal(ws20.validateWs20Registry(badRegistry).ok, false);

  let called = 0;
  assert.throws(() => ws20.validateWs20Catalog(catalog, {
    expectedDigest: catalog.catalogDigest,
    onValid: () => { called += 1; }
  }), /Unknown validateWs20Catalog option/);
  assert.throws(() => ws20.validateWs20PreviewConfig(catalog.generatedConfig, {
    onValid: () => { called += 1; }
  }), /Unknown validateWs20PreviewConfig option/);
  assert.throws(() => ws20.validateWs20Registry(registry, {
    onStale: () => { called += 1; }
  }), /Unknown validateWs20Registry option/);
  assert.equal(called, 0);
});

test('WS20 catalog refuses tampered fixture sets and invalid custom preview config input', () => {
  const fixtures = readJson('packages/site-spec/src/ws17-registry/fixtures/module-fixtures.ws17.json');
  const missing = clone(fixtures);
  missing.cases = missing.cases.filter(entry => !(entry.moduleId === 'hero.slider' && entry.preset === 'signal'));
  assert.throws(() => ws20.buildWs20Catalog({ fixtureSet: missing }), error => error.code === 'invalid_module_fixtures');
  const extraField = clone(fixtures);
  extraField.cases[0].extra = true;
  assert.throws(() => ws20.buildWs20Catalog({ fixtureSet: extraField }), error => error.code === 'invalid_module_fixtures');
  const badConfig = clone(catalog.generatedConfig);
  badConfig.securityPolicy.noScripts = false;
  assert.throws(() => ws20.buildWs20Catalog({ previewConfig: badConfig }), error => error.code === 'invalid_preview_config');
  assert.throws(() => ws20.buildWs20Catalog({ unexpected: true }), /Unknown buildWs20Catalog option/);
});
