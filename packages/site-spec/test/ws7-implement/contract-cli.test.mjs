// WS7 contract, purity, wiring proposal and runnable CLI/demo tests
// (M2 hub #313, work thread #333).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws7 from '../../src/ws7-implement/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const WS7_DIR = join(ROOT, 'packages/site-spec/src/ws7-implement');
const CLI = join(WS7_DIR, 'cli.mjs');
const DEMO = join(WS7_DIR, 'demo.mjs');
const read = path => readFileSync(join(ROOT, path), 'utf8');
const readJson = path => JSON.parse(read(path));

const CORE_FILES = [
  'index.mjs',
  'contract.mjs',
  'variants.mjs',
  'renderers.mjs',
  'styles.mjs',
  'compose.mjs',
  'catalog.mjs',
  'fixtures.mjs'
];
const NODE_ADAPTERS = ['cli.mjs', 'demo.mjs'];
const ALLOWED_CORE_IMPORT = /^(?:\.\/[a-z0-9-]+\.mjs|\.\.\/ws[56]-implement\/index\.mjs|\.\.\/\.\.\/design-system\/index\.mjs|\.\.\/\.\.\/\.\.\/\.\.\/src\/ws[23]-define\/index\.mjs)$/;

function withTempDir(fn) {
  const root = mkdtempSync(join(tmpdir(), 'ws7-test-'));
  try {
    return fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runNode(args, { cwd = ROOT } = {}) {
  const result = spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
  return result;
}

function parseJsonStdout(result) {
  assert.equal(result.status, 0, 'expected exit 0, got ' + result.status + ': ' + result.stdout + result.stderr);
  return JSON.parse(result.stdout);
}

test('WS7 contract, dependency metadata, purity and Node-only adapter boundary hold', () => {
  assert.equal(ws7.WS7_SCHEMA, 'launch-and-own/ws7-implement');
  assert.equal(ws7.WS7_VERSION, 1);
  assert.equal(ws7.WS7_CONTRACT.status, 'implemented-offline-slice');
  assert.equal(ws7.WS7_CONTRACT.boundaries.sharedFilesEdited, false);
  assert.deepEqual(ws7.WS7_CONTRACT.boundaries.runtimeChanges, []);
  assert.equal(ws7.WS7_DEPENDENCIES.coreNodeBuiltins, false);
  assert.equal(ws7.WS7_DEPENDENCIES.coreNetworkFetch, false);
  assert.equal(ws7.WS7_DEPENDENCIES.networkRequiredForRendering, false);
  assert.equal(ws7.WS7_DEPENDENCIES.nodeOnlyAdapter, './cli.mjs');
  assert.equal(ws7.WS7_DEPENDENCIES.nodeOnlyDemo, './demo.mjs');
  assert.equal(ws7.WS7_CI_INTEGRATION.ciEditRequired, undefined);
  assert.equal(ws7.WS7_CI_INTEGRATION.discoveredTestGlob, 'packages/site-spec/test/ws7-implement/*.test.mjs');
  assert.equal(ws7.WS7_CONTRACT.behavior.keyboard.skipLink, '#main');
  assert.equal(ws7.WS7_CONTRACT.behavior.mobile.narrowMaxPx, 640);

  for (const file of CORE_FILES) {
    const path = join(WS7_DIR, file);
    assert.ok(existsSync(path), file + ' must exist');
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /\b(?:from|import)\s+['"]node:/, file + ' must not import Node built-ins');
    assert.doesNotMatch(source, /\bfetch\s*\(/, file + ' must not call fetch');
    assert.doesNotMatch(source, /\bimport\s*\(/, file + ' must not dynamically import');
    const specifiers = [...source.matchAll(/^(?:import|export)\s+[^;]*?\bfrom\s+['"]([^'"]+)['"]/gm)].map(match => match[1]);
    for (const specifier of specifiers) {
      assert.match(specifier, ALLOWED_CORE_IMPORT, file + ' has unexpected import: ' + specifier);
    }
  }
  for (const file of NODE_ADAPTERS) {
    const path = join(WS7_DIR, file);
    assert.ok(existsSync(path), file + ' must exist');
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /\bfetch\s*\(/, file + ' must not call fetch');
    assert.doesNotMatch(source, /\bimport\s*\(/, file + ' must not dynamically import');
    assert.match(source, /^#!\/usr\/bin\/env node/m);
  }
  assert.ok(existsSync(join(WS7_DIR, 'README.md')));
  for (const fixture of Object.values(ws7.WS7_FIXTURE_FILES)) {
    assert.ok(existsSync(join(WS7_DIR, fixture)), fixture + ' fixture must exist');
  }
  const sourceFiles = readdirSync(join(WS7_DIR, 'fixtures')).sort();
  assert.deepEqual(sourceFiles, [
    'module-fixtures.ws7.json',
    'site-spec.ws7.fieldnote.json',
    'site-spec.ws7.signal.json'
  ]);
});

test('scoped wiring proposal applies cleanly without adding dependencies or workspaces', () => {
  const patch = ws7.WS7_WIRING_PATCH;
  assert.ok(Array.isArray(patch));
  assert.ok(patch.length >= 3);
  const applied = [];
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
        assert.equal(Object.hasOwn(parsed, 'dependencies'), false);
        assert.equal(Object.hasOwn(parsed, 'workspaces'), false);
        if (entry.file === 'packages/site-spec/package.json') {
          assert.equal(parsed.exports['./ws7'], './src/ws7-implement/index.mjs');
          assert.equal(parsed.scripts.ws7, 'node ./src/ws7-implement/cli.mjs');
        }
      }
      if (entry.file === 'packages/site-spec/src/index.mjs') {
        assert.ok(updated.includes("export * from './ws7-implement/index.mjs';"));
        assert.equal(original.includes("ws7-implement"), false, 'shared entry must remain untouched in this slice');
      }
      applied.push(entry.file);
    } else {
      assert.equal(entry.action, 'none-required');
    }
  }
  assert.ok(applied.includes('packages/site-spec/src/index.mjs'));
  assert.ok(applied.includes('packages/site-spec/package.json'));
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
});

test('CLI validate, catalog, build and preview run offline and refuse unsafe writes', () => {
  withTempDir(root => {
    const fieldnoteFixture = 'packages/site-spec/src/ws7-implement/fixtures/site-spec.ws7.fieldnote.json';
    const signalFixture = 'packages/site-spec/src/ws7-implement/fixtures/site-spec.ws7.signal.json';

    const catalog = parseJsonStdout(runNode([CLI, 'catalog']));
    assert.equal(catalog.command, 'catalog');
    assert.deepEqual(catalog.variantIds, ws7.WS7_VARIANT_IDS);
    assert.equal(catalog.catalog.variantCount, 5);
    assert.equal(catalog.catalog.registry.moduleCount, 5);

    const validated = parseJsonStdout(runNode([
      CLI, 'validate', '--input', fieldnoteFixture, '--scope', 'site:ws7-cli'
    ]));
    assert.equal(validated.ok, true);
    assert.equal(validated.summary.preset, 'fieldnote');
    assert.deepEqual(validated.summary.moduleIds, [
      'navigation.classic',
      'hero.split',
      'services.icon-grid',
      'about.split-story',
      'footer.simple'
    ]);
    assert.equal(validated.summary.instancePlanBuilt, true);

    const buildDir = join(root, 'build');
    const built = parseJsonStdout(runNode([
      CLI, 'build', '--input', signalFixture, '--out', buildDir, '--scope', 'site:ws7-cli-signal',
      '--origin', 'https://northline.example'
    ]));
    assert.equal(built.ok, true);
    assert.equal(built.manifest, 'ws7-build-manifest.json');
    const pagePath = join(buildDir, 'index.html');
    assert.ok(existsSync(pagePath));
    const pageHtml = readFileSync(pagePath, 'utf8');
    assert.match(pageHtml, /^<!doctype html>/);
    assert.match(pageHtml, /Northline Works/);
    assert.ok(!pageHtml.includes('site:ws7-cli-signal'));
    assert.ok(existsSync(join(buildDir, 'sitemap.xml')));
    assert.ok(existsSync(join(buildDir, 'robots.txt')));
    const manifest = JSON.parse(readFileSync(join(buildDir, 'ws7-build-manifest.json'), 'utf8'));
    assert.equal(manifest.schema, 'launch-and-own/ws7-build-manifest');
    assert.equal(manifest.exportManifest.pageCount, 1);
    assert.equal(manifest.summary.variantCount, 5);

    const existing = runNode([CLI, 'build', '--input', signalFixture, '--out', buildDir, '--scope', 'site:ws7-cli-signal']);
    assert.equal(existing.status, 2);
    const existingJson = JSON.parse(existing.stdout);
    assert.equal(existingJson.ok, false);
    assert.equal(existingJson.code, 'output_exists');

    const previewDir = join(root, 'preview');
    const previewed = parseJsonStdout(runNode([
      CLI, 'preview', '--input', fieldnoteFixture, '--out', previewDir, '--scope', 'site:ws7-cli'
    ]));
    assert.equal(previewed.ok, true);
    assert.equal(previewed.manifest, 'ws7-preview-manifest.json');
    const previewManifest = JSON.parse(readFileSync(join(previewDir, 'ws7-preview-manifest.json'), 'utf8'));
    assert.equal(previewManifest.schema, 'launch-and-own/ws7-preview-manifest');
    assert.match(previewManifest.notice, /not an approved or deployed website/);

    // Invalid spec fails validation with structured JSON and creates no output directory.
    const invalidSpecPath = join(root, 'invalid-spec.json');
    const invalidSpec = JSON.parse(readFileSync(join(ROOT, fieldnoteFixture), 'utf8'));
    invalidSpec.modules[2] = { id: 'faq.accordion' };
    writeFileSync(invalidSpecPath, JSON.stringify(invalidSpec), 'utf8');
    const invalidDir = join(root, 'should-not-exist');
    const invalidBuild = runNode([
      CLI, 'build', '--input', invalidSpecPath, '--out', invalidDir, '--scope', 'site:ws7-cli-invalid'
    ]);
    assert.equal(invalidBuild.status, 1);
    const invalidOutput = JSON.parse(invalidBuild.stdout);
    assert.equal(invalidOutput.ok, false);
    assert.ok(invalidOutput.errors.some(error => error.code === 'unknown_module_id'));
    assert.equal(existsSync(invalidDir), false, 'failed build must not create output');

    const invalidValidate = runNode([
      CLI, 'validate', '--input', invalidSpecPath, '--scope', 'site:ws7-cli-invalid'
    ]);
    assert.equal(invalidValidate.status, 1);
    assert.equal(JSON.parse(invalidValidate.stdout).ok, false);
  });
});

test('demo runs the validated fixtures offline and writes only when --out is supplied', () => {
  withTempDir(root => {
    const demoOutput = parseJsonStdout(runNode([DEMO]));
    assert.equal(demoOutput.schema, 'launch-and-own/ws7-demo');
    assert.equal(demoOutput.ok, true);
    assert.equal(demoOutput.fixtures.moduleFixturesValid, true);
    assert.equal(demoOutput.fixtures.moduleFixtureCases, 5);
    assert.equal(demoOutput.composed.length, 2);
    assert.equal(demoOutput.composed[0].preset, 'fieldnote');
    assert.equal(demoOutput.composed[1].preset, 'signal');
    assert.equal(demoOutput.composed.every(entry => entry.variants.length === 5), true);
    assert.equal(JSON.stringify(demoOutput).includes('site:ws7-demo-fieldnote'), false);

    const outDir = join(root, 'demo-out');
    const written = parseJsonStdout(runNode([DEMO, '--out', outDir]));
    assert.equal(written.outDir, outDir);
    assert.ok(existsSync(join(outDir, 'fieldnote', 'index.html')));
    assert.ok(existsSync(join(outDir, 'signal', 'index.html')));
    assert.ok(existsSync(join(outDir, 'fieldnote', 'ws7-export-manifest.json')));
    const exportManifest = JSON.parse(readFileSync(join(outDir, 'signal', 'ws7-export-manifest.json'), 'utf8'));
    assert.equal(exportManifest.pageCount, 1);
    assert.equal(exportManifest.mode, 'single-page');
  });
});
