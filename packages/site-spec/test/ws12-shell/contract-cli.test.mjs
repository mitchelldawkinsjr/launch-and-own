// WS12 contract, purity, wiring proposal and runnable CLI/demo tests
// (M3 hub #313, work thread #356).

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

import * as ws12 from '../../src/ws12-shell/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const WS12_DIR = join(ROOT, 'packages/site-spec/src/ws12-shell');
const CLI = join(WS12_DIR, 'cli.mjs');
const DEMO = join(WS12_DIR, 'demo.mjs');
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
  'catalog.mjs',
  'fixtures.mjs'
];
const NODE_ADAPTERS = ['cli.mjs', 'demo.mjs'];
const ALLOWED_CORE_IMPORT = /^(?:\.\/[a-z0-9-]+\.mjs|\.\.\/ws[56]-implement\/index\.mjs|\.\.\/\.\.\/design-system\/index\.mjs|\.\.\/\.\.\/\.\.\/\.\.\/src\/ws[23]-define\/index\.mjs)$/;

function withTempDir(fn) {
  const root = mkdtempSync(join(tmpdir(), 'ws12-test-'));
  try {
    return fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runNode(args, { cwd = ROOT } = {}) {
  return spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
}

function parseJsonStdout(result) {
  assert.equal(result.status, 0, 'expected exit 0, got ' + result.status + ': ' + result.stdout + result.stderr);
  return JSON.parse(result.stdout);
}

test('WS12 contract, dependency metadata, purity and Node-only adapter boundary hold', () => {
  assert.equal(ws12.WS12_SCHEMA, 'launch-and-own/ws12-shell');
  assert.equal(ws12.WS12_VERSION, 1);
  assert.equal(ws12.WS12_CONTRACT.status, 'implemented-offline-slice');
  assert.equal(ws12.WS12_CONTRACT.boundaries.sharedFilesEdited, false);
  assert.deepEqual([...ws12.WS12_CONTRACT.boundaries.runtimeChanges], []);
  assert.deepEqual([...ws12.WS12_CONTRACT.boundaries.providerCalls], []);
  assert.equal(ws12.WS12_CONTRACT.boundaries.networkRequired, false);
  assert.deepEqual([...ws12.WS12_CONTRACT.boundaries.ownedGlobs], [
    'packages/site-spec/src/ws12-shell/**',
    'packages/site-spec/test/ws12-shell/**'
  ]);
  assert.equal(ws12.WS12_DEPENDENCIES.coreNodeBuiltins, false);
  assert.equal(ws12.WS12_DEPENDENCIES.coreNetworkFetch, false);
  assert.equal(ws12.WS12_DEPENDENCIES.networkRequiredForRendering, false);
  assert.deepEqual([...ws12.WS12_DEPENDENCIES.nodeOnlyAdapters], ['./cli.mjs', './demo.mjs']);
  assert.equal(ws12.WS12_CI_INTEGRATION.ciEditRequired, false);
  assert.equal(ws12.WS12_CI_INTEGRATION.discoveredTestGlob, 'packages/site-spec/test/ws12-shell/*.test.mjs');
  assert.equal(ws12.WS12_CONTRACT.behavior.keyboard.skipLink, '#main');
  assert.equal(ws12.WS12_CONTRACT.behavior.mobile.narrowMaxPx, 640);
  assert.equal(ws12.WS12_CONTRACT.behavior.slider.autoplay, false);

  for (const file of CORE_FILES) {
    const path = join(WS12_DIR, file);
    assert.ok(existsSync(path), file + ' must exist');
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /\b(?:from|import)\s+['"]node:/, file + ' must not import Node built-ins');
    assert.doesNotMatch(source, /\bfetch\s*\(/, file + ' must not call fetch');
    assert.doesNotMatch(source, /\bimport\s*\(/, file + ' must not dynamically import');
    assert.doesNotMatch(source, /\b(?:window|document)\s*\./, file + ' must not use DOM globals');
    const specifiers = [...source.matchAll(/^(?:import|export)\s+(?:\*|\{[^}]*\}|[A-Za-z_$][\w$]*)\s+from\s+['"]([^'"]+)['"]/gm)].map(match => match[1]);
    for (const specifier of specifiers) {
      assert.match(specifier, ALLOWED_CORE_IMPORT, file + ' has unexpected import: ' + specifier);
    }
  }
  for (const file of NODE_ADAPTERS) {
    const path = join(WS12_DIR, file);
    assert.ok(existsSync(path), file + ' must exist');
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /\bfetch\s*\(/, file + ' must not call fetch');
    assert.doesNotMatch(source, /\bimport\s*\(/, file + ' must not dynamically import');
    assert.match(source, /^#!\/usr\/bin\/env node/m);
  }
  assert.ok(existsSync(join(WS12_DIR, 'README.md')));
  for (const fixture of Object.values(ws12.WS12_FIXTURE_FILES)) {
    assert.ok(existsSync(join(WS12_DIR, fixture)), fixture + ' fixture must exist');
  }
  const sourceFiles = readdirSync(join(WS12_DIR, 'fixtures')).sort();
  assert.deepEqual(sourceFiles, [
    'module-fixtures.ws12.json',
    'site-spec.ws12.fieldnote.json',
    'site-spec.ws12.signal.json'
  ]);
});

test('scoped wiring proposal was applied to the shared package entry, manifest and existing CI', () => {
  const patch = ws12.WS12_WIRING_PATCH;
  assert.ok(Array.isArray(patch));
  assert.ok(patch.length >= 3);
  const replaceFiles = new Set();
  for (const entry of patch) {
    assert.equal(typeof entry.file, 'string');
    assert.ok(existsSync(join(ROOT, entry.file)), entry.file + ' must exist');
    assert.equal(typeof entry.what, 'string');
    if (entry.action === 'replace') {
      assert.equal(typeof entry.before, 'string');
      assert.equal(typeof entry.after, 'string');
      replaceFiles.add(entry.file);
    } else {
      assert.equal(entry.action, 'none-required');
      assert.equal(entry.before, null);
      assert.equal(entry.after, null);
    }
  }
  assert.ok(replaceFiles.has('packages/site-spec/src/index.mjs'));
  assert.ok(replaceFiles.has('packages/site-spec/package.json'));
  const sharedIndex = read('packages/site-spec/src/index.mjs');
  assert.equal(sharedIndex.split("export * from './ws12-shell/index.mjs';").length, 2);
  const workflow = read('.github/workflows/test.yml');
  assert.match(workflow, /site-spec:/);
  assert.match(workflow, /working-directory: packages\/site-spec/);
  assert.match(workflow, /run: npm test/);
  const packageManifest = readJson('packages/site-spec/package.json');
  assert.equal(packageManifest.exports['./ws12'], './src/ws12-shell/index.mjs');
  assert.equal(packageManifest.scripts.ws12, 'node ./src/ws12-shell/cli.mjs');
  assert.equal(packageManifest.scripts.test, 'node --test');
  assert.equal(Object.hasOwn(packageManifest, 'dependencies'), false);
  assert.equal(Object.hasOwn(packageManifest, 'workspaces'), false);
  assert.equal(ws12.WS12_CONTRACT.boundaries.sharedFilesEdited, false);
  assert.match(ws12.WS12_CONTRACT.boundaries.scopePathNote, /ws12-shell/);
});

test('CLI validate, catalog, build and preview run offline and refuse unsafe writes', () => {
  withTempDir(root => {
    const fieldnoteFixture = 'packages/site-spec/src/ws12-shell/fixtures/site-spec.ws12.fieldnote.json';
    const signalFixture = 'packages/site-spec/src/ws12-shell/fixtures/site-spec.ws12.signal.json';

    const catalog = parseJsonStdout(runNode([CLI, 'catalog']));
    assert.equal(catalog.command, 'catalog');
    assert.deepEqual(catalog.variantIds, ws12.WS12_VARIANT_IDS);
    assert.equal(catalog.catalog.variantCount, 5);
    assert.equal(catalog.catalog.registry.moduleCount, 5);
    assert.equal(catalog.catalog.behavior.slider.policy, 'manual-only');

    const validated = parseJsonStdout(runNode([
      CLI, 'validate', '--input', fieldnoteFixture, '--scope', 'site:ws12-cli'
    ]));
    assert.equal(validated.ok, true);
    assert.equal(validated.summary.preset, 'fieldnote');
    assert.deepEqual(validated.summary.moduleIds, [
      'navigation.centered',
      'hero.centered',
      'footer.multi-column'
    ]);
    assert.equal(validated.summary.instancePlanBuilt, true);

    const buildDir = join(root, 'build');
    const built = parseJsonStdout(runNode([
      CLI, 'build', '--input', signalFixture, '--out', buildDir, '--scope', 'site:ws12-cli-signal',
      '--origin', 'https://northline.example'
    ]));
    assert.equal(built.ok, true);
    assert.equal(built.manifest, 'ws12-build-manifest.json');
    const pagePath = join(buildDir, 'index.html');
    assert.ok(existsSync(pagePath));
    const pageHtml = readFileSync(pagePath, 'utf8');
    assert.match(pageHtml, /^<!doctype html>/);
    assert.match(pageHtml, /Northline Works/);
    assert.ok(!pageHtml.includes('site:ws12-cli-signal'));
    const aboutPath = join(buildDir, 'about', 'index.html');
    assert.ok(existsSync(aboutPath));
    const aboutHtml = readFileSync(aboutPath, 'utf8');
    assert.match(aboutHtml, /aria-label="Hero slide controls"/);
    assert.match(aboutHtml, /<details class="lo-card"><summary>Menu<\/summary>/);
    assert.doesNotMatch(aboutHtml, /autoplay|>Pause<|>Play</i);
    assert.ok(existsSync(join(buildDir, 'sitemap.xml')));
    assert.ok(existsSync(join(buildDir, 'robots.txt')));
    const manifest = JSON.parse(readFileSync(join(buildDir, 'ws12-build-manifest.json'), 'utf8'));
    assert.equal(manifest.schema, 'launch-and-own/ws12-build-manifest');
    assert.equal(manifest.exportManifest.pageCount, 4);
    assert.equal(manifest.summary.variantCount, 4);
    assert.equal(manifest.localAssets.count, 3);

    const existing = runNode([CLI, 'build', '--input', signalFixture, '--out', buildDir, '--scope', 'site:ws12-cli-signal']);
    assert.equal(existing.status, 2);
    const existingJson = JSON.parse(existing.stdout);
    assert.equal(existingJson.ok, false);
    assert.equal(existingJson.code, 'output_exists');

    const previewDir = join(root, 'preview');
    const previewed = parseJsonStdout(runNode([
      CLI, 'preview', '--input', fieldnoteFixture, '--out', previewDir, '--scope', 'site:ws12-cli'
    ]));
    assert.equal(previewed.ok, true);
    assert.equal(previewed.manifest, 'ws12-preview-manifest.json');
    const previewManifest = JSON.parse(readFileSync(join(previewDir, 'ws12-preview-manifest.json'), 'utf8'));
    assert.equal(previewManifest.schema, 'launch-and-own/ws12-preview-manifest');
    assert.match(previewManifest.notice, /not an approved or deployed website/);

    // Invalid spec fails validation with structured JSON and creates no output directory.
    const invalidSpecPath = join(root, 'invalid-spec.json');
    const invalidSpec = JSON.parse(readFileSync(join(ROOT, fieldnoteFixture), 'utf8'));
    invalidSpec.modules[1] = { id: 'faq.accordion' };
    writeFileSync(invalidSpecPath, JSON.stringify(invalidSpec), 'utf8');
    const invalidDir = join(root, 'should-not-exist');
    const invalidBuild = runNode([
      CLI, 'build', '--input', invalidSpecPath, '--out', invalidDir, '--scope', 'site:ws12-cli-invalid'
    ]);
    assert.equal(invalidBuild.status, 1);
    const invalidOutput = JSON.parse(invalidBuild.stdout);
    assert.equal(invalidOutput.ok, false);
    assert.ok(invalidOutput.errors.some(error => error.code === 'unknown_module_id'));
    assert.equal(existsSync(invalidDir), false, 'failed build must not create output');

    const invalidValidate = runNode([
      CLI, 'validate', '--input', invalidSpecPath, '--scope', 'site:ws12-cli-invalid'
    ]);
    assert.equal(invalidValidate.status, 1);
    assert.equal(JSON.parse(invalidValidate.stdout).ok, false);

    const help = runNode([CLI, '--help']);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /catalog/);
    const noArgs = runNode([CLI]);
    assert.equal(noArgs.status, 2);
    assert.match(noArgs.stdout, /Usage:/);
  });
});

test('demo runs the validated fixtures offline and writes only when --out is supplied', () => {
  withTempDir(root => {
    const demoOutput = parseJsonStdout(runNode([DEMO]));
    assert.equal(demoOutput.schema, ws12.WS12_DEMO_SCHEMA);
    assert.equal(demoOutput.ok, true);
    assert.equal(demoOutput.fixtures.moduleFixturesValid, true);
    assert.equal(demoOutput.fixtures.moduleFixtureCases, 5);
    assert.equal(demoOutput.composed.length, 2);
    assert.equal(demoOutput.composed[0].preset, 'fieldnote');
    assert.equal(demoOutput.composed[1].preset, 'signal');
    assert.equal(demoOutput.composed[0].variants.length, 3);
    assert.equal(demoOutput.composed[1].variants.length, 4);
    assert.equal(JSON.stringify(demoOutput).includes('site:ws12-demo-fieldnote'), false);
    assert.equal(Object.values(demoOutput.checks).every(Boolean), true);

    const outDir = join(root, 'demo-out');
    const written = parseJsonStdout(runNode([DEMO, '--out', outDir]));
    assert.equal(written.outDir, outDir);
    assert.ok(existsSync(join(outDir, 'fieldnote', 'index.html')));
    assert.ok(existsSync(join(outDir, 'signal', 'about', 'index.html')));
    assert.ok(existsSync(join(outDir, 'fieldnote', 'ws12-export-manifest.json')));
    const exportManifest = JSON.parse(readFileSync(join(outDir, 'signal', 'ws12-export-manifest.json'), 'utf8'));
    assert.equal(exportManifest.pageCount, 4);
    assert.equal(exportManifest.mode, 'multi-page');
  });
});
