// WS10 contract, purity and scoped wiring tests (M2 hub #313, work thread
// #336). Proves the independent review slice stays pure ESM outside Node-only
// adapters, adds no shared-file edit and is discovered by existing CI.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws10 from '../../src/ws10-independent/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const BASE = join(ROOT, 'packages/site-spec/src/ws10-independent');
const read = path => readFileSync(join(ROOT, path), 'utf8');
const json = path => JSON.parse(read(path));

const NODE_ADAPTERS = new Set(['cli.mjs', 'demo.mjs', 'repository.mjs', 'run-checks.mjs']);
const ALLOWED_CORE_IMPORT = /^(?:\.\/[a-z0-9-]+\.mjs|\.\.\/ws[5-9]-implement\/index\.mjs|\.\.\/ws9-compose\/index\.mjs|\.\.\/design-system\/index\.mjs|\.\.\/\.\.\/design-system\/index\.mjs|\.\.\/\.\.\/\.\.\/\.\.\/src\/ws[123]-(?:define|read)\/index\.mjs|\.\.\/\.\.\/\.\.\/src\/ws[123]-(?:define|read)\/index\.mjs)$/;

test('WS10 contract exposes review areas, required commands, license policy, owner gate and boundaries', () => {
  assert.equal(ws10.WS10_SCHEMA, 'launch-and-own/ws10-independent');
  assert.equal(ws10.WS10_VERSION, 1);
  assert.equal(ws10.WS10_CONTRACT.schema, ws10.WS10_SCHEMA);
  assert.equal(ws10.WS10_CONTRACT.status, 'implemented-independent-review-slice');
  assert.equal(ws10.WS10_CONTRACT.boundaries.sharedFilesEdited, false);
  assert.equal(ws10.WS10_CONTRACT.boundaries.productionBehaviorChanged, false);
  assert.equal(ws10.WS10_CONTRACT.boundaries.canSelfApprove, false);
  assert.equal(ws10.WS10_CONTRACT.boundaries.secondPublishingStack, false);
  assert.deepEqual(ws10.WS10_CONTRACT.boundaries.runtimeChanges, []);
  assert.deepEqual(ws10.WS10_CONTRACT.boundaries.providerCalls, []);
  assert.equal(ws10.WS10_CONTRACT.boundaries.networkRequiredForReview, false);
  assert.deepEqual([...ws10.WS10_REVIEW_AREAS], [
    'm0-contract',
    'original-architecture',
    'source-licenses',
    'dependency-and-security-manifests',
    'asset-manifest',
    'unsafe-markup',
    'proof-sites-and-browser-evidence',
    'required-check-evidence',
    'owner-acceptance-exact-commit'
  ]);

  const commands = ws10.WS10_REQUIRED_CHECK_COMMANDS.map(entry => entry.command);
  for (const command of [
    'npm test',
    'npm run qa:distribution',
    'npm --prefix packages/site-spec test',
    'node --test tests/ws1-read-check.mjs',
    'node --test tests/ws2-define-check.mjs',
    'node --test tests/ws3-define-check.mjs',
    'node --test tests/m0-define-wiring-check.mjs',
    'node --test tests/ws4-design-system-check.mjs',
    'node --test packages/site-spec/test/ws9-compose/browser-evidence.test.mjs',
    'node packages/site-spec/src/ws9-compose/browser-evidence.mjs'
  ]) {
    assert.ok(commands.includes(command), 'missing required review command: ' + command);
  }
  const required = ws10.WS10_REQUIRED_CHECK_COMMANDS.filter(entry => entry.required);
  const optional = ws10.WS10_REQUIRED_CHECK_COMMANDS.filter(entry => !entry.required);
  assert.equal(required.length, 9);
  assert.equal(optional.length, 1);
  assert.equal(optional[0].id, 'ws9-browser-evidence-live');
  assert.deepEqual([...ws10.WS10_REQUIRED_CHECK_IDS], required.map(entry => entry.id));

  assert.deepEqual(ws10.WS10_DEPENDENCIES.requires, [
    'ws1-read@1',
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1',
    'ws6-implement@1',
    'ws7-implement@1',
    'ws8-implement@1',
    'ws9-compose@1'
  ]);
  assert.deepEqual(ws10.WS10_DEPENDENCIES.externalRuntimeDependencies, []);
  assert.deepEqual(ws10.WS10_DEPENDENCIES.packageDependenciesAdded, []);
  assert.equal(ws10.WS10_DEPENDENCIES.buildStep, 'none');
  assert.equal(ws10.WS10_DEPENDENCIES.coreNodeBuiltins, false);
  assert.equal(ws10.WS10_DEPENDENCIES.coreNetworkFetch, false);

  assert.equal(ws10.WS10_OWNER_ACCEPTANCE_CONTRACT.decisions.includes('approved'), true);
  assert.equal(ws10.WS10_OWNER_ACCEPTANCE_CONTRACT.requiredRecordFields.includes('commit'), true);
  assert.equal(ws10.WS10_OWNER_ACCEPTANCE_CONTRACT.requiredRecordFields.includes('proofDigest'), true);
  assert.match(ws10.WS10_OWNER_ACCEPTANCE_CONTRACT.callbackPolicy, /no provider, export, file-write or mutation callback/i);

  assert.deepEqual([...ws10.WS10_REVIEWED_LICENSES.allowedLicenses], [
    'Apache-2.0', 'MPL-2.0', 'MIT', 'ISC', 'BSD-3-Clause', 'BSD-2-Clause', '0BSD'
  ]);
  assert.equal(Object.keys(ws10.WS10_REVIEWED_LICENSES.rootDevDependencies).length, 3);
  assert.equal(Object.keys(ws10.WS10_REVIEWED_LICENSES.expectedLockPackages).length, 5);
  assert.equal(ws10.WS10_REVIEWED_LICENSES.vendor.licenseId, 'MIT');
  assert.equal(Object.keys(ws10.WS10_REVIEWED_LICENSES.vendor.expectedPins).length, 10);
  assert.equal(ws10.WS10_REVIEWED_LICENSES.vendor.expectedFiles.length, 13);
  assert.deepEqual(ws10.WS10_REVIEWED_LICENSES.skillsLock.expectedSkillIds, ['design-taste-frontend']);
});

test('WS10 core files are pure ESM and adapters stay Node-only with no network', () => {
  const files = readdirSync(BASE).filter(name => name.endsWith('.mjs')).sort();
  assert.deepEqual(files, [
    'acceptance.mjs',
    'catalog.mjs',
    'checks.mjs',
    'cli.mjs',
    'contract.mjs',
    'demo.mjs',
    'index.mjs',
    'licenses.mjs',
    'markup.mjs',
    'repository.mjs',
    'review.mjs',
    'run-checks.mjs'
  ]);
  for (const name of files) {
    const source = readFileSync(join(BASE, name), 'utf8');
    assert.doesNotMatch(source, /\bfetch\s*\(/, name + ' must not call fetch');
    assert.doesNotMatch(source, /\bimport\s*\(/, name + ' must not dynamically import');
    if (NODE_ADAPTERS.has(name)) {
      if (name === 'cli.mjs' || name === 'demo.mjs') {
        assert.match(source, /\.\/index\.mjs/, name + ' must import the pure entry point');
      }
      if (name !== 'repository.mjs') {
        assert.doesNotMatch(source, /\b(?:window|document)\./, name + ' must not use DOM globals');
      }
      continue;
    }
    assert.doesNotMatch(source, /\bfrom\s+['"]node:/, name + ' must not import Node built-ins');
    assert.doesNotMatch(source, /\b(?:window|globalThis)\s*\./, name + ' must not use DOM globals');
    assert.doesNotMatch(source, /\bdocument\.(?:querySelector|createElement|body|head|addEventListener)\b/, name + ' must not use DOM globals');
    for (const match of source.matchAll(/^(?:import|export)\s+[^;]*?\bfrom\s+['"]([^'"]+)['"]/gm)) {
      assert.match(match[1], ALLOWED_CORE_IMPORT, name + ' has unexpected import: ' + match[1]);
    }
  }
  for (const adapter of ['cli.mjs', 'demo.mjs', 'repository.mjs', 'run-checks.mjs']) {
    assert.ok(existsSync(join(BASE, adapter)), adapter + ' must exist');
  }
  assert.ok(existsSync(join(BASE, 'README.md')), 'WS10 README must document the slice');
  const readme = readFileSync(join(BASE, 'README.md'), 'utf8');
  for (const phrase of ['Owner acceptance', 'npm test', 'npm run qa:distribution', 'browser', 'license', 'unsafe markup']) {
    assert.match(readme, new RegExp(phrase, 'i'), 'README must document ' + phrase);
  }
});

test('catalog is deterministic and lists checks, licenses, owner gate and wiring', () => {
  const first = ws10.buildWs10Catalog();
  const second = ws10.buildWs10Catalog();
  assert.equal(JSON.stringify(first), JSON.stringify(second));
  assert.equal(first.schema, ws10.WS10_CATALOG_SCHEMA);
  assert.equal(first.version, ws10.WS10_CATALOG_VERSION);
  assert.equal(first.checks.length, 10);
  assert.equal(first.checks.filter(entry => entry.required).length, 9);
  assert.deepEqual(first.areas, ws10.WS10_REVIEW_AREAS);
  assert.equal(first.contract.boundaries.sharedFilesEdited, false);
  assert.equal(first.contract.boundaries.canSelfApprove, false);
  assert.equal(first.ownerAcceptance.schema, ws10.WS10_OWNER_ACCEPTANCE_SCHEMA);
  assert.equal(first.wiring.ci.job, 'site-spec');
  assert.equal(first.wiring.ci.ciEditRequired, false);
  assert.equal(first.licenses.vendor.licenseId, 'MIT');
  assert.equal(Object.keys(first.licenses.expectedLockPackages).length, 5);
});

test('WS10 wiring patch applies cleanly to shared files without touching them now', () => {
  const patch = ws10.WS10_WIRING_PATCH;
  assert.ok(Array.isArray(patch));
  const edited = new Set();
  for (const entry of patch) {
    if (entry.action === 'replace') {
      const original = read(entry.file);
      assert.ok(original.includes(entry.before), entry.file + ' must contain the pre-patch snippet');
      const updated = original.replace(entry.before, entry.after);
      assert.notEqual(updated, original);
      if (entry.file === 'packages/site-spec/package.json') {
        const parsed = JSON.parse(updated);
        assert.equal(parsed.exports['./ws10'], './src/ws10-independent/index.mjs');
        assert.equal(parsed.scripts.ws10, 'node ./src/ws10-independent/cli.mjs');
        assert.equal(parsed.scripts.test, 'node --test');
        assert.equal(Object.hasOwn(parsed, 'dependencies'), false);
        assert.equal(Object.hasOwn(parsed, 'workspaces'), false);
      }
      if (entry.file === 'packages/site-spec/src/index.mjs') {
        assert.ok(updated.includes("export * from './ws10-independent/index.mjs';"));
        assert.equal(original.includes('ws10-independent'), false, 'shared entry remains untouched by this slice');
      }
      edited.add(entry.file);
    } else {
      assert.equal(entry.action, 'none-required');
      assert.equal(entry.before, null);
      assert.equal(entry.after, null);
    }
  }
  assert.ok(edited.has('packages/site-spec/package.json'));
  assert.ok(edited.has('packages/site-spec/src/index.mjs'));
  assert.equal(read('packages/site-spec/src/index.mjs').includes('ws10-independent'), false);
  assert.equal(read('packages/site-spec/package.json').includes('ws10-independent'), false);
  assert.equal(read('packages/site-spec/src/index.mjs').includes('ws9-compose'), false);
});

test('existing CI commands discover WS10 tests with no workflow or package edit', () => {
  const workflow = read('.github/workflows/test.yml');
  assert.match(workflow, /site-spec:/);
  assert.match(workflow, /working-directory: packages\/site-spec/);
  assert.match(workflow, /run: npm test/);
  const manifest = json('packages/site-spec/package.json');
  assert.equal(manifest.scripts.test, 'node --test');
  assert.equal(Object.hasOwn(manifest, 'dependencies'), false);
  assert.equal(Object.hasOwn(manifest, 'workspaces'), false);
  assert.equal(ws10.WS10_CI_INTEGRATION.workflow, '.github/workflows/test.yml');
  assert.equal(ws10.WS10_CI_INTEGRATION.job, 'site-spec');
  assert.equal(ws10.WS10_CI_INTEGRATION.ciEditRequired, false);
  const testDir = join(ROOT, 'packages/site-spec/test/ws10-independent');
  const testFiles = readdirSync(testDir).filter(name => name.endsWith('.test.mjs'));
  assert.ok(testFiles.length >= 5);
});
