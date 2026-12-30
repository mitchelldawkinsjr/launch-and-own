// WS11 contract, scope, appearance and purity tests (hub #313).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws11 from '../../src/ws11-confirm/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const BASE = join(ROOT, 'packages/site-spec/src/ws11-confirm');
const read = path => readFileSync(join(ROOT, path), 'utf8');

const CORE_FILES = Object.freeze([
  'baseline.mjs',
  'catalog.mjs',
  'contract.mjs',
  'conventions.mjs',
  'index.mjs',
  'plan.mjs',
  'variants.mjs'
]);
const NODE_ADAPTERS = Object.freeze(['cli.mjs', 'demo.mjs', 'repository.mjs']);
const ALLOWED_CORE_IMPORT = /^(?:\.\/[a-z0-9-]+\.mjs|\.\.\/ws(?:5|6|7|8)-implement\/index\.mjs|\.\.\/ws9-compose\/index\.mjs|\.\.\/ws10-independent\/index\.mjs|\.\.\/\.\.\/design-system\/index\.mjs|\.\.\/\.\.\/\.\.\/\.\.\/src\/ws[23]-define\/index\.mjs)$/;

test('WS11 contract exposes the approved scope, totals, owner gate and boundaries', () => {
  assert.equal(ws11.WS11_SCHEMA, 'launch-and-own/ws11-confirm');
  assert.equal(ws11.WS11_VERSION, 1);
  assert.equal(ws11.WS11_PLAN_SCHEMA, 'launch-and-own/ws11-m3-scoped-plan');
  assert.equal(ws11.WS11_OWNER_APPROVAL_SCHEMA, 'launch-and-own/ws11-owner-approval');
  assert.equal(ws11.WS11_CONTRACT.schema, ws11.WS11_SCHEMA);
  assert.equal(ws11.WS11_CONTRACT.scope, 'M3-website-component-catalog');
  assert.equal(ws11.WS11_CONTRACT.status, 'implemented-confirmation-slice-plan-blocked-pending-m2-acceptance');
  assert.deepEqual(ws11.WS11_CONTRACT.totals, {
    foundationVariants: 10,
    plannedVariants: 25,
    totalVariants: 35,
    totalFamilies: 18
  });
  assert.equal(ws11.WS11_FOUNDATION_VARIANT_IDS.length, 10);
  assert.equal(ws11.WS11_PLANNED_VARIANT_IDS.length, 25);
  assert.equal(ws11.WS11_ALL_VARIANT_IDS.length, 35);
  assert.equal(new Set(ws11.WS11_ALL_VARIANT_IDS).size, 35);
  assert.equal(ws11.WS11_ALL_FAMILIES.length, 18);

  assert.equal(ws11.WS11_CONTRACT.boundaries.sharedFilesEdited, false);
  assert.equal(ws11.WS11_CONTRACT.boundaries.productionBehaviorChanged, false);
  assert.equal(ws11.WS11_CONTRACT.boundaries.networkRequired, false);
  assert.equal(ws11.WS11_CONTRACT.boundaries.secondPublishingStack, false);
  assert.equal(ws11.WS11_CONTRACT.boundaries.canSelfApprove, false);
  assert.deepEqual([...ws11.WS11_CONTRACT.boundaries.runtimeChanges], []);
  assert.deepEqual([...ws11.WS11_CONTRACT.boundaries.providerCalls], []);
  assert.deepEqual([...ws11.WS11_OWNED_GLOBS], [
    'packages/site-spec/src/ws11-confirm/**',
    'packages/site-spec/test/ws11-confirm/**'
  ]);

  assert.deepEqual([...ws11.WS11_DEPENDENCIES.requires], [
    'ws1-read@1',
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1',
    'ws6-implement@1',
    'ws7-implement@1',
    'ws8-implement@1',
    'ws9-compose@1',
    'ws10-independent@1'
  ]);
  assert.deepEqual([...ws11.WS11_DEPENDENCIES.externalRuntimeDependencies], []);
  assert.deepEqual([...ws11.WS11_DEPENDENCIES.packageDependenciesAdded], []);
  assert.equal(ws11.WS11_DEPENDENCIES.buildStep, 'none');
  assert.equal(ws11.WS11_DEPENDENCIES.coreNodeBuiltins, false);
  assert.equal(ws11.WS11_DEPENDENCIES.coreNetworkFetch, false);
});

test('owner approval contract is separate, exact-digest bound and never self-approved', () => {
  const contract = ws11.WS11_OWNER_APPROVAL_CONTRACT;
  assert.equal(contract.schema, 'launch-and-own/ws11-owner-approval');
  assert.equal(contract.version, 1);
  assert.equal(contract.scope, 'M3-website-component-catalog');
  assert.deepEqual([...contract.decisions], ['approved', 'changes-requested', 'rejected']);
  for (const field of [
    'schema', 'version', 'notice', 'scope', 'reviewer', 'role',
    'decision', 'recordedAt', 'planDigest', 'notes'
  ]) {
    assert.ok(contract.requiredRecordFields.includes(field), 'missing required field ' + field);
  }
  assert.match(contract.ownerGate, /exact matching planDigest/);
  assert.match(contract.ownerGate, /never creates an approval record/);
  assert.match(contract.callbackPolicy, /no provider, export, file-write or mutation callback/i);
  assert.notEqual(ws11.WS11_PLAN_STATUS, ws11.WS11_PLAN_APPROVED_STATUS);
  assert.equal(ws11.WS11_PLAN_STATUS, 'blocked-pending-m2-acceptance');
  assert.equal(ws11.WS11_PLAN_APPROVED_STATUS, 'owner-approved');
});

test('nonoverlapping WS11-WS17 path assignments cover every planned variant exactly once', () => {
  const validation = ws11.validateStreamPathAssignments();
  assert.equal(validation.ok, true, JSON.stringify(validation.errors));
  assert.deepEqual(Object.keys(ws11.WS11_STREAM_PATHS), ['WS11', 'WS12', 'WS13', 'WS14', 'WS15', 'WS16', 'WS17']);
  const expected = {
    WS11: 'ws11-confirm',
    WS12: 'ws12-shell-hero',
    WS13: 'ws13-service-story',
    WS14: 'ws14-trust-projects',
    WS15: 'ws15-conversion',
    WS16: 'ws16-people-editorial',
    WS17: 'ws17-reconcile'
  };
  for (const [id, slug] of Object.entries(expected)) {
    const entry = ws11.WS11_STREAM_PATHS[id];
    assert.equal(entry.id, id);
    assert.equal(entry.slug, slug);
    assert.equal(entry.sourceDir, 'packages/site-spec/src/' + slug);
    assert.equal(entry.testDir, 'packages/site-spec/test/' + slug);
    assert.equal(entry.sourceGlob, entry.sourceDir + '/**');
    assert.equal(entry.testGlob, entry.testDir + '/**');
  }
  assert.deepEqual(ws11.WS11_STREAM_VARIANT_IDS.WS12, [
    'navigation.centered', 'navigation.overlay', 'footer.multi-column', 'hero.centered', 'hero.slider'
  ]);
  assert.deepEqual(ws11.WS11_STREAM_VARIANT_IDS.WS13, [
    'about.editorial', 'services.image-grid', 'services.list', 'features.card-grid', 'features.alternating'
  ]);
  assert.deepEqual(ws11.WS11_STREAM_VARIANT_IDS.WS14, [
    'trust.logo-strip', 'trust.credentials', 'statistics.metrics-grid',
    'gallery.project-showcase', 'projects.project-grid', 'projects.progress-cards'
  ]);
  assert.deepEqual(ws11.WS11_STREAM_VARIANT_IDS.WS15, [
    'testimonials.carousel', 'cta.split', 'pricing.plan-grid', 'contact.split-form'
  ]);
  assert.deepEqual(ws11.WS11_STREAM_VARIANT_IDS.WS16, [
    'team.people-grid', 'team.featured-person', 'blog.article-grid',
    'blog.article-list', 'page-introduction.breadcrumb-banner'
  ]);
  assert.deepEqual([...ws11.WS11_STREAM_VARIANT_IDS.WS17], []);
  const streams = ws11.buildStreamPlan();
  assert.equal(streams.length, 6);
  assert.equal(streams.reduce((sum, stream) => sum + stream.variantCount, 0), 25);
  assert.equal(streams.every(stream => stream.acceptanceCriteria.length > 0), true);
  assert.equal(streams.every(stream => stream.commonRules.length >= 6), true);

  const overlapping = {
    ...ws11.WS11_STREAM_PATHS,
    WS12: {
      ...ws11.WS11_STREAM_PATHS.WS12,
      sourceGlob: ws11.WS11_STREAM_PATHS.WS11.sourceGlob
    }
  };
  const refused = ws11.validateStreamPathAssignments(overlapping);
  assert.equal(refused.ok, false);
  assert.ok(refused.errors.some(error => error.code === 'overlapping_stream_path'));
});

test('WS11 records final original appearance, conventions and 18 family directions', () => {
  const direction = ws11.WS11_APPEARANCE_DIRECTION;
  assert.equal(direction.status, 'final-original-appearance-direction-for-M3');
  assert.deepEqual([...direction.sourceContracts], ['WS2-DEFINE@1', 'WS4-DESIGN-SYSTEM@1']);
  assert.match(direction.tokenPolicy, /No new semantic tokens/i);
  assert.deepEqual(Object.keys(direction.presetDirections), ['fieldnote', 'signal']);
  assert.equal(direction.presetDirections.fieldnote.defaultColorMode, 'light');
  assert.equal(direction.presetDirections.fieldnote.defaultDensity, 'comfortable');
  assert.equal(direction.presetDirections.signal.defaultColorMode, 'dark');
  assert.equal(direction.presetDirections.signal.defaultDensity, 'compact');
  assert.equal(Object.keys(direction.familyDirections).length, 18);
  for (const family of ws11.WS11_ALL_FAMILIES) {
    assert.equal(typeof direction.familyDirections[family], 'string');
    assert.ok(direction.familyDirections[family].length > 20, 'family direction too short for ' + family);
  }
  assert.ok(direction.sharedPrinciples.length >= 6);
  assert.ok(direction.sharedPrinciples.some(rule => /No copied external templates|no copied external templates/.test(rule)));

  const conventions = ws11.WS11_CONVENTIONS;
  assert.equal(conventions.contractSchema, 'launch-and-own/ws11-conventions');
  assert.equal(conventions.contractVersion, 1);
  for (const section of ['registry', 'schema', 'assets', 'tests']) {
    assert.equal(typeof conventions[section].summary, 'string');
    assert.ok(conventions[section].rules.length >= 4, section + ' convention rules missing');
  }
  assert.match(conventions.registry.summary, /DEFAULT_MODULE_REGISTRY stays frozen at the 14/);
  assert.match(conventions.assets.summary, /pipeline stays disabled/);
  assert.match(conventions.tests.summary, /test\/<area>/);
});

test('WS11 core files are pure ESM, adapters are Node-only and README documents the slice', () => {
  const files = readdirSync(BASE).filter(name => name.endsWith('.mjs')).sort();
  assert.deepEqual(files, [...CORE_FILES, ...NODE_ADAPTERS].sort());
  for (const name of files) {
    const source = readFileSync(join(BASE, name), 'utf8');
    assert.doesNotMatch(source, /\bfetch\s*\(/, name + ' must not call fetch');
    assert.doesNotMatch(source, /\bimport\s*\(/, name + ' must not dynamically import');
    if (NODE_ADAPTERS.includes(name)) {
      if (name === 'cli.mjs' || name === 'demo.mjs') {
        assert.match(source, /\.\/index\.mjs/, name + ' must import the pure entry point');
      }
      assert.doesNotMatch(source, /\b(?:window|document)\./, name + ' must not use DOM globals');
      continue;
    }
    assert.doesNotMatch(source, /\bfrom\s+['"]node:/, name + ' must not import Node built-ins');
    assert.doesNotMatch(source, /\b(?:window|globalThis)\s*\./, name + ' must not use DOM globals');
    assert.doesNotMatch(source, /\bdocument\.(?:querySelector|createElement|body|head|addEventListener)\b/, name + ' must not use DOM globals');
    const importPattern = /^(?:import\s+(?:[^'"]*?\sfrom\s+)?|export\s+(?:\*|\{[^}]*\})\s+from\s+)['"]([^'"]+)['"]/gm;
    for (const match of source.matchAll(importPattern)) {
      assert.match(match[1], ALLOWED_CORE_IMPORT, name + ' has unexpected import: ' + match[1]);
    }
  }
  for (const adapter of NODE_ADAPTERS) {
    assert.ok(readdirSync(BASE).includes(adapter), adapter + ' must exist');
  }
  const readme = read('packages/site-spec/src/ws11-confirm/README.md');
  for (const phrase of [
    'owner approval', 'planDigest', '35-variant', '18-family', 'registry',
    'schema', 'asset', 'test', 'npm test', 'npm --prefix packages/site-spec test',
    'fieldnote', 'signal', 'WS12', 'WS16', 'WS17', 'nonoverlapping'
  ]) {
    assert.match(readme, new RegExp(phrase, 'i'), 'README must document ' + phrase);
  }
});

test('WS11 wiring patch proposes only the pure export and CLI script; CI needs no edit', () => {
  const patch = ws11.WS11_WIRING_PATCH;
  assert.ok(Array.isArray(patch));
  assert.equal(patch.filter(entry => entry.action === 'replace').length, 2);
  const indexPatch = patch.find(entry => entry.file === 'packages/site-spec/src/index.mjs');
  assert.equal(indexPatch.action, 'replace');
  assert.ok(indexPatch.after.includes("export * from './ws11-confirm/index.mjs';"));
  assert.ok(indexPatch.after.includes("export * from './ws10-independent/index.mjs';"));
  const manifestPatch = patch.find(entry => entry.file === 'packages/site-spec/package.json');
  assert.equal(manifestPatch.action, 'replace');
  assert.ok(manifestPatch.after.includes('"./ws11": "./src/ws11-confirm/index.mjs"'));
  assert.ok(manifestPatch.after.includes('"ws11": "node ./src/ws11-confirm/cli.mjs"'));
  assert.ok(manifestPatch.after.includes('"./ws10": "./src/ws10-independent/index.mjs"'));
  const workflowPatch = patch.find(entry => entry.file === '.github/workflows/test.yml');
  assert.equal(workflowPatch.action, 'none-required');
  assert.equal(workflowPatch.before, null);
  assert.equal(workflowPatch.after, null);
  assert.equal(ws11.WS11_CI_INTEGRATION.ciEditRequired, false);
  assert.equal(ws11.WS11_CI_INTEGRATION.discoveredTestGlob, 'packages/site-spec/test/ws11-confirm/*.test.mjs');
});
