// WS9 CLI and runnable demo tests: validate/build/preview/catalog/examples,
// refusal paths, clean static output and deterministic demo evidence
// (M2 hub #313, work thread #335).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws9 from '../../src/ws9-compose/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CLI = join(ROOT, 'packages/site-spec/src/ws9-compose/cli.mjs');
const DEMO = join(ROOT, 'packages/site-spec/src/ws9-compose/demo.mjs');
const fixturePath = name => join(ROOT, 'packages/site-spec/src/ws9-compose/fixtures', name);
const fixture = name => JSON.parse(readFileSync(fixturePath(name), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));
const nonprofit = fixture('proof-nonprofit.json');
const homeServices = fixture('proof-home-services.json');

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

test('WS9 CLI catalog, examples and validate run offline with structured deterministic JSON', () => {
  const catalogA = runCli(['catalog']);
  const catalogOutput = parseOk(catalogA);
  assert.equal(catalogOutput.schema, ws9.WS9_CLI_SCHEMA);
  assert.equal(catalogOutput.version, ws9.WS9_CLI_VERSION);
  assert.equal(catalogOutput.command, 'catalog');
  assert.equal(catalogOutput.ok, true);
  assert.equal(catalogOutput.catalog.variantCount, 10);
  assert.equal(catalogOutput.catalog.registry.supportedCount, 10);
  assert.equal(catalogOutput.catalog.renderers.count, 10);
  assert.equal(catalogOutput.catalog.wiring.ci.job, 'site-spec');
  assert.equal(runCli(['catalog']).stdout, catalogA.stdout);

  const examplesA = runCli(['examples']);
  const examplesOutput = parseOk(examplesA);
  assert.equal(examplesOutput.schema, ws9.WS9_CLI_SCHEMA);
  assert.equal(examplesOutput.command, 'examples');
  assert.equal(examplesOutput.ok, true);
  assert.equal(examplesOutput.examples.variantCount, 10);
  assert.deepEqual(examplesOutput.examples, ws9.buildModuleExamples());
  assert.equal(runCli(['examples']).stdout, examplesA.stdout);

  const validated = parseOk(runCli([
    'validate',
    '--input', fixturePath('proof-nonprofit.json'),
    '--scope', 'site:ws9-nonprofit',
    '--origin', 'https://cedar-ring.example'
  ]));
  assert.equal(validated.command, 'validate');
  assert.equal(validated.ok, true);
  assert.equal(validated.scopeProvided, true);
  assert.equal(validated.errors.length, 0);
  assert.equal(validated.summary.mode, 'typed-validated');
  assert.equal(validated.summary.layout, 'single-page');
  assert.equal(validated.summary.preset, 'fieldnote');
  assert.equal(validated.summary.brandName, 'Cedar Ring Learning Garden');
  assert.equal(validated.summary.moduleCount, 10);
  assert.equal(validated.summary.pageCount, 1);
  assert.equal(validated.summary.instancePlanBuilt, true);
  assert.equal(validated.summary.dependencySummary.missingCount, 0);
  assert.equal(validated.summary.rendererCount, 10);
  assert.equal(validated.summary.origin, 'https://cedar-ring.example');
  assert.equal(validated.summary.composition.repeatedInstances[0].moduleId, 'faq.accordion');
  assert.deepEqual(validated.summary.composition.omittedOriginalVariants, ['testimonials.quote-grid']);

  const withoutScope = parseOk(runCli([
    'validate',
    '--input', fixturePath('proof-home-services.json')
  ]));
  assert.equal(withoutScope.ok, true);
  assert.equal(withoutScope.scopeProvided, false);
  assert.equal(withoutScope.summary.instancePlanBuilt, false);
  assert.equal(withoutScope.summary.layout, 'multi-page');
  assert.equal(withoutScope.summary.pageCount, 4);

  const directory = mkdtempSync(join(tmpdir(), 'ws9-cli-'));
  try {
    const invalidSpec = clone(nonprofit);
    invalidSpec.modules[5].props.items = [];
    const invalidPath = join(directory, 'invalid.json');
    writeFileSync(invalidPath, JSON.stringify(invalidSpec));
    const invalid = runCli(['validate', '--input', invalidPath, '--scope', 'site:ws9-nonprofit']);
    assert.equal(invalid.status, 1);
    const invalidOutput = JSON.parse(invalid.stdout);
    assert.equal(invalidOutput.ok, false);
    assert.ok(invalidOutput.errors.some(error => error.moduleId === 'faq.accordion'));
    assert.match(invalidOutput.formattedErrors, /faq\.accordion/);

    const token = 'ghp_' + 'q'.repeat(36);
    const secretSpec = clone(nonprofit);
    secretSpec.modules[5].props.items[0].answer = 'Secret ' + token;
    const secretPath = join(directory, 'secret.json');
    writeFileSync(secretPath, JSON.stringify(secretSpec));
    const secret = runCli(['validate', '--input', secretPath, '--scope', 'site:ws9-nonprofit']);
    assert.equal(secret.status, 1);
    assert.equal(secret.stdout.includes(token), false);
    assert.equal(secret.stderr.includes(token), false);

    const invalidOrigin = runCli([
      'validate',
      '--input', fixturePath('proof-home-services.json'),
      '--scope', 'site:ws9-home-services',
      '--origin', 'http://copper-latch.example'
    ]);
    assert.equal(invalidOrigin.status, 1);
    assert.ok(JSON.parse(invalidOrigin.stdout).errors.some(error => error.code === 'invalid_canonical_origin'));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }

  assert.equal(runCli(['validate']).status, 2);
  assert.match(runCli(['validate']).stderr, /--input/);
  assert.equal(runCli(['validate', '--input', fixturePath('proof-nonprofit.json'), '--nope']).status, 2);
  assert.match(runCli(['validate', '--input', fixturePath('proof-nonprofit.json'), '--nope']).stderr, /Unknown option/);
  const help = runCli(['validate', '--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^Usage: node packages\/site-spec\/src\/ws9-compose\/cli\.mjs validate/);
  const unknownCommand = runCli(['compose']);
  assert.equal(unknownCommand.status, 2);
  assert.match(unknownCommand.stderr, /Unknown command/);
  const empty = spawnSync(process.execPath, [CLI], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(empty.status, 2);
  assert.match(empty.stdout, /Usage: node packages\/site-spec\/src\/ws9-compose\/cli\.mjs/);
});

test('WS9 CLI build and preview write clean static proof output and refuse overwrite/failure writes', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws9-build-'));
  try {
    const nonprofitOut = join(directory, 'nonprofit-build');
    const built = parseOk(runCli([
      'build',
      '--input', fixturePath('proof-nonprofit.json'),
      '--out', nonprofitOut,
      '--scope', 'site:ws9-nonprofit',
      '--origin', 'https://cedar-ring.example'
    ]));
    assert.equal(built.command, 'build');
    assert.equal(built.ok, true);
    assert.equal(built.mode, 'single-page');
    assert.equal(built.pageCount, 1);
    assert.equal(built.fileCount, 3);
    assert.equal(built.manifest, 'build-manifest.json');
    assert.equal(built.composition.repeatedModuleIds.includes('faq.accordion'), true);
    assert.deepEqual(built.composition.omittedOriginalVariants, ['testimonials.quote-grid']);
    assert.equal(built.composition.branding.accent, '#1f5d46');
    for (const file of ['index.html', 'sitemap.xml', 'robots.txt', 'design-export.json', 'build-manifest.json']) {
      assert.ok(existsSync(join(nonprofitOut, file)), file + ' must be written');
    }
    const expected = ws9.composeWs9Site(nonprofit, {
      scopeKey: 'site:ws9-nonprofit',
      origin: 'https://cedar-ring.example'
    });
    const writtenHtml = readFileSync(join(nonprofitOut, 'index.html'), 'utf8');
    assert.equal(writtenHtml, expected.renderResult.pages[0].html);
    assert.equal(validateHtmlHasNoOutputDirSecrets(writtenHtml), true);
    const manifest = JSON.parse(readFileSync(join(nonprofitOut, 'build-manifest.json'), 'utf8'));
    assert.equal(manifest.schema, 'launch-and-own/ws9-build-manifest');
    assert.equal(manifest.approvalDigest, expected.renderResult.digest);
    assert.equal(manifest.localAssets.count, 4);
    assert.equal(manifest.composition.repeatedInstances[0].count, 2);
    assert.equal(manifest.seo.origin, 'https://cedar-ring.example');
    const designExport = JSON.parse(readFileSync(join(nonprofitOut, 'design-export.json'), 'utf8'));
    assert.equal(ws9.validateWs9ExportManifest(designExport, {
      spec: nonprofit,
      pages: expected.renderResult.pages
    }).ok, true);

    const overwrite = runCli([
      'build',
      '--input', fixturePath('proof-nonprofit.json'),
      '--out', nonprofitOut,
      '--scope', 'site:ws9-nonprofit'
    ]);
    assert.equal(overwrite.status, 2);
    assert.match(overwrite.stderr, /already exists/);

    const homeOut = join(directory, 'home-preview');
    const previewed = parseOk(runCli([
      'preview',
      '--input', fixturePath('proof-home-services.json'),
      '--out', homeOut,
      '--scope', 'site:ws9-home-services',
      '--origin', 'https://copper-latch.example'
    ]));
    assert.equal(previewed.command, 'preview');
    assert.equal(previewed.mode, 'multi-page');
    assert.equal(previewed.pageCount, 4);
    assert.equal(previewed.fileCount, 6);
    assert.equal(previewed.manifest, 'preview-manifest.json');
    for (const file of [
      'index.html',
      'about/index.html',
      'services/index.html',
      'contact/index.html',
      'sitemap.xml',
      'robots.txt',
      'design-export.json',
      'preview-manifest.json'
    ]) {
      assert.ok(existsSync(join(homeOut, file)), file + ' must be written');
    }
    const contactHtml = readFileSync(join(homeOut, 'contact/index.html'), 'utf8');
    assert.match(contactHtml, /Contact details are available on request\./);
    assert.doesNotMatch(contactHtml, /mailto:|tel:/i);
    const previewManifest = JSON.parse(readFileSync(join(homeOut, 'preview-manifest.json'), 'utf8'));
    assert.equal(previewManifest.schema, 'launch-and-own/ws9-preview-manifest');
    assert.equal(previewManifest.seo.origin, 'https://copper-latch.example');
    assert.equal(previewManifest.composition.repeatedModuleIds.includes('gallery.grid'), true);
    assert.equal(previewManifest.branding.focusRing, '#7fd4ff');

    // No origin -> no sitemap/robots, still clean single page.
    const plainOut = join(directory, 'plain-build');
    const plain = parseOk(runCli([
      'build',
      '--input', fixturePath('proof-nonprofit.json'),
      '--out', plainOut,
      '--scope', 'site:ws9-plain'
    ]));
    assert.equal(plain.fileCount, 1);
    assert.equal(existsSync(join(plainOut, 'sitemap.xml')), false);
    assert.equal(existsSync(join(plainOut, 'robots.txt')), false);

    const invalidOut = join(directory, 'invalid-build');
    const invalidSpec = clone(nonprofit);
    invalidSpec.modules[5].props.items = [];
    const invalidPath = join(directory, 'invalid-proof.json');
    writeFileSync(invalidPath, JSON.stringify(invalidSpec));
    const failure = runCli([
      'build',
      '--input', invalidPath,
      '--out', invalidOut,
      '--scope', 'site:ws9-invalid'
    ]);
    assert.equal(failure.status, 1);
    const failureOutput = JSON.parse(failure.stdout);
    assert.equal(failureOutput.ok, false);
    assert.ok(failureOutput.errors.length > 0);
    assert.equal(existsSync(invalidOut), false, 'failed validation must not create output directory');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

function validateHtmlHasNoOutputDirSecrets(html) {
  return !html.includes('site:ws9-nonprofit') &&
    !/mailto:|tel:|<script|<img/i.test(html) &&
    html.includes('Contact details are available on request.');
}

test('WS9 demo runs both proof sites, prints all checks and writes optional static output', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws9-demo-'));
  try {
    const result = spawnSync(process.execPath, [DEMO], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
    assert.equal(result.status, 0, result.stderr + '\n' + result.stdout);
    const plain = JSON.parse(result.stdout);
    assert.equal(plain.schema, 'launch-and-own/ws9-demo');
    assert.equal(plain.version, 1);
    assert.equal(plain.ok, true);
    assert.ok(Object.values(plain.checks).every(Boolean));
    assert.equal(plain.checks.moduleExamplesValid, true);
    assert.equal(plain.checks.sameComponents, true);
    assert.equal(plain.checks.repeatedInstances, true);
    assert.equal(plain.checks.omittedTestimonials, true);
    assert.equal(plain.checks.distinctBrands, true);
    assert.equal(plain.checks.noFakeContactOrTestimonials, true);
    assert.equal(plain.checks.refusals, true);
    assert.equal(plain.examples.variantCount, 10);
    assert.equal(plain.examples.matchesStoredFixture, true);
    assert.equal(plain.proofs.nonprofit.mode, 'single-page');
    assert.equal(plain.proofs.homeServices.mode, 'multi-page');
    assert.equal(plain.proofs.homeServices.pageCount, 4);
    assert.ok(plain.refusals.outsideScope.includes('module_outside_ws9_scope'));
    assert.ok(plain.refusals.badBrand.includes('branding_contrast_failed'));

    const outDir = join(directory, 'ws9-preview');
    const written = spawnSync(process.execPath, [DEMO, '--out', outDir], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 30000
    });
    assert.equal(written.status, 0, written.stderr + '\n' + written.stdout);
    const output = JSON.parse(written.stdout);
    assert.equal(output.outputDirectory, outDir);
    for (const file of [
      'nonprofit/index.html',
      'nonprofit/sitemap.xml',
      'nonprofit/robots.txt',
      'nonprofit/design-export.json',
      'home-services/index.html',
      'home-services/about/index.html',
      'home-services/services/index.html',
      'home-services/contact/index.html',
      'home-services/sitemap.xml',
      'home-services/robots.txt',
      'home-services/design-export.json',
      'module-examples.json',
      'demo-summary.json'
    ]) {
      assert.ok(existsSync(join(outDir, file)), file + ' must be written by demo');
    }
    const homeHtml = readFileSync(join(outDir, 'home-services/index.html'), 'utf8');
    assert.match(homeHtml, /Typical work areas/);
    assert.match(homeHtml, /Seasonal checklist panels/);
    assert.doesNotMatch(homeHtml, /mailto:|tel:/i);
    const examples = JSON.parse(readFileSync(join(outDir, 'module-examples.json'), 'utf8'));
    assert.equal(examples.variantCount, 10);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
