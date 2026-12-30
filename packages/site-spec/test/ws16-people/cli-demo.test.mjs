// WS16 CLI and runnable demo tests: validate/build/preview/catalog commands,
// refusal paths, written file evidence and the offline demo script (hub #313,
// work thread #360).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws16 from '../../src/ws16-people/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CLI = join(ROOT, 'packages/site-spec/src/ws16-people/cli.mjs');
const DEMO = join(ROOT, 'packages/site-spec/src/ws16-people/demo.mjs');
const fixturePath = name => join(ROOT, 'packages/site-spec/test/ws16-people/fixtures', name);
const fixture = name => JSON.parse(readFileSync(fixturePath(name), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));
const fieldnote = fixture('site-spec-ws16.fieldnote.json');
const signal = fixture('site-spec-ws16.signal.json');

function runCli(args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000
  });
}

function parseOk(result) {
  assert.equal(result.status, 0, result.stderr + '\n' + result.stdout);
  return JSON.parse(result.stdout);
}

test('WS16 CLI validate, catalog and refusals run offline and report structured JSON', () => {
  const catalogA = runCli(['catalog']);
  const catalogOutput = parseOk(catalogA);
  assert.equal(catalogOutput.schema, ws16.WS16_CLI_SCHEMA);
  assert.equal(catalogOutput.version, ws16.WS16_CLI_VERSION);
  assert.equal(catalogOutput.command, 'catalog');
  assert.equal(catalogOutput.ok, true);
  assert.equal(catalogOutput.catalog.variantCount, 5);
  assert.equal(catalogOutput.catalog.registry.extended.moduleCount, 19);
  assert.deepEqual(catalogOutput.catalog.styles.variantIds, ws16.WS16_MODULE_IDS);
  assert.equal(runCli(['catalog']).stdout, catalogA.stdout);

  const validated = parseOk(runCli([
    'validate',
    '--input', fixturePath('site-spec-ws16.fieldnote.json'),
    '--scope', 'site:alder-rye'
  ]));
  assert.equal(validated.command, 'validate');
  assert.equal(validated.ok, true);
  assert.equal(validated.scopeProvided, true);
  assert.equal(validated.errors.length, 0);
  assert.equal(validated.summary.mode, 'typed-validated');
  assert.equal(validated.summary.layout, 'multi-page');
  assert.equal(validated.summary.moduleCount, 10);
  assert.equal(validated.summary.pageCount, 4);
  assert.equal(validated.summary.instancePlanBuilt, true);
  assert.equal(validated.summary.dependencySummary.missingCount, 0);
  assert.equal(validated.summary.rendererCount, 19);

  const withoutScope = parseOk(runCli([
    'validate',
    '--input', fixturePath('site-spec-ws16.fieldnote.json')
  ]));
  assert.equal(withoutScope.ok, true);
  assert.equal(withoutScope.scopeProvided, false);
  assert.equal(withoutScope.summary.instancePlanBuilt, false);

  const directory = mkdtempSync(join(tmpdir(), 'ws16-cli-'));
  try {
    const invalidSpec = clone(fieldnote);
    const peopleIndex = invalidSpec.modules.findIndex(entry => entry.id === 'team.people-grid');
    invalidSpec.modules[peopleIndex].props.items = [];
    const invalidPath = join(directory, 'invalid.json');
    writeFileSync(invalidPath, JSON.stringify(invalidSpec));
    const invalid = runCli(['validate', '--input', invalidPath, '--scope', 'site:alder-rye']);
    assert.equal(invalid.status, 1);
    const invalidOutput = JSON.parse(invalid.stdout);
    assert.equal(invalidOutput.ok, false);
    assert.ok(invalidOutput.errors.some(error => error.moduleId === 'team.people-grid' && error.code === 'items_required'));
    assert.match(invalidOutput.formattedErrors, /team\.people-grid/);

    const token = 'ghp_' + 'c'.repeat(36);
    const secretSpec = clone(fieldnote);
    secretSpec.modules[peopleIndex].props.items[0].bio = 'Secret ' + token;
    const secretPath = join(directory, 'secret.json');
    writeFileSync(secretPath, JSON.stringify(secretSpec));
    const secret = runCli(['validate', '--input', secretPath, '--scope', 'site:alder-rye']);
    assert.equal(secret.status, 1);
    assert.ok(!secret.stdout.includes(token));
    assert.ok(!secret.stderr.includes(token));

    const invalidOrigin = runCli([
      'validate',
      '--input', fixturePath('site-spec-ws16.signal.json'),
      '--scope', 'site:northline',
      '--origin', 'http://northline.example'
    ]);
    assert.equal(invalidOrigin.status, 1);
    assert.ok(JSON.parse(invalidOrigin.stdout).errors.some(error => error.code === 'invalid_canonical_origin'));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }

  const missingInput = runCli(['validate']);
  assert.equal(missingInput.status, 2);
  assert.match(missingInput.stderr, /--input/);
  const unknownFlag = runCli(['validate', '--input', fixturePath('site-spec-ws16.fieldnote.json'), '--nope']);
  assert.equal(unknownFlag.status, 2);
  assert.match(unknownFlag.stderr, /Unknown option/);
  const help = runCli(['validate', '--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^Usage: node packages\/site-spec\/src\/ws16-people\/cli\.mjs validate/);
  const unknownCommand = runCli(['compose']);
  assert.equal(unknownCommand.status, 2);
  assert.match(unknownCommand.stderr, /Unknown command/);
});

test('WS16 CLI build and preview write deterministic static files and refuse overwrite/failure writes', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws16-build-'));
  try {
    const buildOut = join(directory, 'fieldnote-build');
    const built = parseOk(runCli([
      'build',
      '--input', fixturePath('site-spec-ws16.fieldnote.json'),
      '--out', buildOut,
      '--scope', 'site:alder-rye'
    ]));
    assert.equal(built.command, 'build');
    assert.equal(built.ok, true);
    assert.equal(built.mode, 'multi-page');
    assert.equal(built.pageCount, 4);
    assert.equal(built.fileCount, 4);
    assert.equal(built.manifest, 'build-manifest.json');
    for (const file of ['index.html', 'about/index.html', 'services/index.html', 'contact/index.html']) {
      assert.ok(existsSync(join(buildOut, file)), file + ' must be written');
    }
    assert.ok(existsSync(join(buildOut, 'design-export.json')));
    assert.ok(existsSync(join(buildOut, 'build-manifest.json')));
    const writtenHtml = readFileSync(join(buildOut, 'index.html'), 'utf8');
    const expected = ws16.composeWs16Site(fieldnote, { scopeKey: 'site:alder-rye' });
    assert.equal(writtenHtml, expected.renderResult.pages[0].html);
    const manifest = JSON.parse(readFileSync(join(buildOut, 'build-manifest.json'), 'utf8'));
    assert.equal(manifest.schema, 'launch-and-own/ws16-build-manifest');
    assert.equal(manifest.approvalDigest, expected.renderResult.digest);
    assert.equal(manifest.localAssets.count, 6);
    const designExport = JSON.parse(readFileSync(join(buildOut, 'design-export.json'), 'utf8'));
    assert.equal(designExport.schema, ws16.WS16_EXPORT_MANIFEST_SCHEMA);
    assert.equal(ws16.validateWs16ExportManifest(designExport, {
      spec: fieldnote,
      pages: expected.renderResult.pages
    }).ok, true);

    const overwrite = runCli([
      'build',
      '--input', fixturePath('site-spec-ws16.fieldnote.json'),
      '--out', buildOut,
      '--scope', 'site:alder-rye'
    ]);
    assert.equal(overwrite.status, 2);
    assert.match(overwrite.stderr, /already exists/);

    const previewOut = join(directory, 'signal-preview');
    const previewed = parseOk(runCli([
      'preview',
      '--input', fixturePath('site-spec-ws16.signal.json'),
      '--out', previewOut,
      '--scope', 'site:northline',
      '--origin', 'https://northline.example'
    ]));
    assert.equal(previewed.command, 'preview');
    assert.equal(previewed.mode, 'multi-page');
    assert.equal(previewed.pageCount, 4);
    assert.equal(previewed.fileCount, 6);
    assert.equal(previewed.manifest, 'preview-manifest.json');
    for (const file of ['index.html', 'about/index.html', 'services/index.html', 'contact/index.html', 'sitemap.xml', 'robots.txt', 'design-export.json', 'preview-manifest.json']) {
      assert.ok(existsSync(join(previewOut, file)), file + ' must be written');
    }
    const previewManifest = JSON.parse(readFileSync(join(previewOut, 'preview-manifest.json'), 'utf8'));
    assert.equal(previewManifest.schema, 'launch-and-own/ws16-preview-manifest');
    assert.equal(previewManifest.seo.origin, 'https://northline.example');

    const invalidOut = join(directory, 'invalid-build');
    const invalidSpec = clone(signal);
    invalidSpec.modules = invalidSpec.modules.map(entry =>
      entry.id === 'team.people-grid' ? { ...entry, props: { ...entry.props, items: [] } } : entry
    );
    const invalidPath = join(directory, 'invalid-signal.json');
    writeFileSync(invalidPath, JSON.stringify(invalidSpec));
    const failure = runCli([
      'build',
      '--input', invalidPath,
      '--out', invalidOut,
      '--scope', 'site:northline'
    ]);
    assert.equal(failure.status, 1);
    const failureOutput = JSON.parse(failure.stdout);
    assert.equal(failureOutput.ok, false);
    assert.ok(failureOutput.errors.length > 0);
    assert.equal(existsSync(invalidOut), false, 'failed validation must not create output');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('WS16 demo runs the fixture sites, prints evidence and writes optional output', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws16-demo-'));
  try {
    const result = spawnSync(process.execPath, [DEMO], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
    assert.equal(result.status, 0, result.stderr + '\n' + result.stdout);
    const plain = JSON.parse(result.stdout);
    assert.equal(plain.schema, 'launch-and-own/ws16-demo');
    assert.equal(plain.ok, true);
    assert.ok(Object.values(plain.checks).every(Boolean));
    assert.equal(plain.checks.moduleFixturesValid, true);
    assert.equal(plain.checks.fieldnoteComposed, true);
    assert.equal(plain.checks.signalComposed, true);
    assert.equal(plain.checks.refusals, true);

    const outDir = join(directory, 'ws16-preview');
    const written = spawnSync(process.execPath, [DEMO, '--out', outDir], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 30000
    });
    assert.equal(written.status, 0, written.stderr + '\n' + written.stdout);
    const output = JSON.parse(written.stdout);
    assert.equal(output.outputDirectory, outDir);
    for (const file of [
      'fieldnote/index.html',
      'fieldnote/about/index.html',
      'fieldnote/services/index.html',
      'fieldnote/contact/index.html',
      'fieldnote/design-export.json',
      'signal/index.html',
      'signal/about/index.html',
      'signal/services/index.html',
      'signal/contact/index.html',
      'signal/sitemap.xml',
      'signal/robots.txt',
      'signal/design-export.json',
      'demo-summary.json'
    ]) {
      assert.ok(existsSync(join(outDir, file)), file + ' must be written by demo');
    }
    const html = readFileSync(join(outDir, 'fieldnote/index.html'), 'utf8');
    assert.match(html, /Meet the fixture team/);
    assert.match(html, /Read the fixture morning note/);
    const aboutHtml = readFileSync(join(outDir, 'fieldnote/about/index.html'), 'utf8');
    assert.match(aboutHtml, /aria-label="Breadcrumb"/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
