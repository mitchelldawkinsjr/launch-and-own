// WS15 CLI and runnable demo tests: validate/build/preview/catalog commands,
// approved contactForm adapter files, refusal paths, written file evidence and
// the offline demo script (hub #313, work thread #359).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws15 from '../../src/ws15-conversion/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CLI = join(ROOT, 'packages/site-spec/src/ws15-conversion/cli.mjs');
const DEMO = join(ROOT, 'packages/site-spec/src/ws15-conversion/demo.mjs');
const fixturePath = name => join(ROOT, 'packages/site-spec/test/ws15-conversion/fixtures', name);
const fixture = name => JSON.parse(readFileSync(fixturePath(name), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));
const fieldnote = fixture('site-spec-ws15.fieldnote.json');
const signal = fixture('site-spec-ws15.signal.json');
const contactForm = fixture('contact-form.json');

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

test('WS15 CLI validate, catalog and refusals run offline and report structured JSON', () => {
  const catalogA = runCli(['catalog']);
  const catalogOutput = parseOk(catalogA);
  assert.equal(catalogOutput.schema, ws15.WS15_CLI_SCHEMA);
  assert.equal(catalogOutput.version, ws15.WS15_CLI_VERSION);
  assert.equal(catalogOutput.command, 'catalog');
  assert.equal(catalogOutput.ok, true);
  assert.equal(catalogOutput.catalog.variantCount, 4);
  assert.equal(catalogOutput.catalog.registry.extended.moduleCount, 18);
  assert.equal(catalogOutput.catalog.renderers.defaultIds.length, 18);
  assert.equal(runCli(['catalog']).stdout, catalogA.stdout);

  const validated = parseOk(runCli([
    'validate',
    '--input', fixturePath('site-spec-ws15.fieldnote.json'),
    '--scope', 'site:alder-rye'
  ]));
  assert.equal(validated.command, 'validate');
  assert.equal(validated.ok, true);
  assert.equal(validated.scopeProvided, true);
  assert.equal(validated.errors.length, 0);
  assert.equal(validated.summary.mode, 'typed-validated');
  assert.equal(validated.summary.layout, 'single-page');
  assert.equal(validated.summary.moduleCount, 7);
  assert.equal(validated.summary.instancePlanBuilt, true);
  assert.equal(validated.summary.dependencySummary.missingCount, 0);
  assert.equal(validated.summary.contactFormState, 'unavailable');
  assert.equal(validated.summary.rendererCount, 18);

  const validatedWithAdapter = parseOk(runCli([
    'validate',
    '--input', fixturePath('site-spec-ws15.signal.json'),
    '--scope', 'site:northline',
    '--contact-form', fixturePath('contact-form.json')
  ]));
  assert.equal(validatedWithAdapter.ok, true);
  assert.equal(validatedWithAdapter.summary.layout, 'multi-page');
  assert.equal(validatedWithAdapter.summary.moduleCount, 7);
  assert.equal(validatedWithAdapter.summary.pageCount, 4);
  assert.equal(validatedWithAdapter.summary.contactFormState, 'approved-adapter');

  const withoutScope = parseOk(runCli([
    'validate',
    '--input', fixturePath('site-spec-ws15.fieldnote.json')
  ]));
  assert.equal(withoutScope.ok, true);
  assert.equal(withoutScope.scopeProvided, false);
  assert.equal(withoutScope.summary.instancePlanBuilt, false);

  const directory = mkdtempSync(join(tmpdir(), 'ws15-cli-'));
  try {
    const invalidSpec = clone(fieldnote);
    delete invalidSpec.modules[4].props.plans[0].terms;
    const invalidPath = join(directory, 'invalid.json');
    writeFileSync(invalidPath, JSON.stringify(invalidSpec));
    const invalid = runCli(['validate', '--input', invalidPath, '--scope', 'site:alder-rye']);
    assert.equal(invalid.status, 1);
    const invalidOutput = JSON.parse(invalid.stdout);
    assert.equal(invalidOutput.ok, false);
    assert.ok(invalidOutput.errors.some(error => error.moduleId === 'pricing.plan-grid' && error.code === 'terms_required'));
    assert.match(invalidOutput.formattedErrors, /pricing\.plan-grid/);

    const token = 'ghp_' + 'c'.repeat(36);
    const secretSpec = clone(fieldnote);
    secretSpec.modules[2].props.items[0].quote = 'Secret ' + token;
    const secretPath = join(directory, 'secret.json');
    writeFileSync(secretPath, JSON.stringify(secretSpec));
    const secret = runCli(['validate', '--input', secretPath, '--scope', 'site:alder-rye']);
    assert.equal(secret.status, 1);
    assert.ok(!secret.stdout.includes(token));
    assert.ok(!secret.stderr.includes(token));

    const malformedFormPath = join(directory, 'form-extra-field.json');
    writeFileSync(malformedFormPath, JSON.stringify({
      ...contactForm,
      onSubmit: 'not-allowed'
    }));
    const malformed = runCli([
      'validate',
      '--input', fixturePath('site-spec-ws15.signal.json'),
      '--scope', 'site:northline',
      '--contact-form', malformedFormPath
    ]);
    assert.equal(malformed.status, 1);
    const malformedOutput = JSON.parse(malformed.stdout);
    assert.equal(malformedOutput.ok, false);
    assert.ok(malformedOutput.errors.some(error => error.code === 'unknown_contact_form_field'));

    const unapprovedPath = join(directory, 'form-unapproved.json');
    writeFileSync(unapprovedPath, JSON.stringify({
      workerUrl: 'https://forms.example.com',
      sitekey: 'sitekey-12345678'
    }));
    const unapproved = runCli([
      'validate',
      '--input', fixturePath('site-spec-ws15.signal.json'),
      '--scope', 'site:northline',
      '--contact-form', unapprovedPath
    ]);
    assert.equal(unapproved.status, 1);
    assert.ok(JSON.parse(unapproved.stdout).errors.some(error => error.code === 'invalid_worker_url'));

    const invalidOrigin = runCli([
      'validate',
      '--input', fixturePath('site-spec-ws15.signal.json'),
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
  const unknownFlag = runCli(['validate', '--input', fixturePath('site-spec-ws15.fieldnote.json'), '--nope']);
  assert.equal(unknownFlag.status, 2);
  assert.match(unknownFlag.stderr, /Unknown option/);
  const help = runCli(['validate', '--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^Usage: node packages\/site-spec\/src\/ws15-conversion\/cli\.mjs validate/);
  const unknownCommand = runCli(['compose']);
  assert.equal(unknownCommand.status, 2);
  assert.match(unknownCommand.stderr, /Unknown command/);
});

test('WS15 CLI build and preview write deterministic files, honour adapters and refuse overwrite/failure writes', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws15-build-'));
  try {
    const buildOut = join(directory, 'fieldnote-build');
    const built = parseOk(runCli([
      'build',
      '--input', fixturePath('site-spec-ws15.fieldnote.json'),
      '--out', buildOut,
      '--scope', 'site:alder-rye'
    ]));
    assert.equal(built.command, 'build');
    assert.equal(built.ok, true);
    assert.equal(built.mode, 'single-page');
    assert.equal(built.contactFormState, 'unavailable');
    assert.equal(built.pageCount, 1);
    assert.equal(built.fileCount, 1);
    assert.equal(built.manifest, 'build-manifest.json');
    assert.ok(existsSync(join(buildOut, 'index.html')));
    assert.ok(existsSync(join(buildOut, 'design-export.json')));
    assert.ok(existsSync(join(buildOut, 'build-manifest.json')));
    const writtenHtml = readFileSync(join(buildOut, 'index.html'), 'utf8');
    const expected = ws15.composeWs15Site(fieldnote, { scopeKey: 'site:alder-rye' });
    assert.equal(writtenHtml, expected.renderResult.pages[0].html);
    assert.ok(!writtenHtml.includes('<form'));
    assert.match(writtenHtml, /The online contact form is currently unavailable\./);
    const manifest = JSON.parse(readFileSync(join(buildOut, 'build-manifest.json'), 'utf8'));
    assert.equal(manifest.schema, 'launch-and-own/ws15-build-manifest');
    assert.equal(manifest.approvalDigest, expected.renderResult.digest);
    assert.equal(manifest.contactFormState, 'unavailable');
    assert.equal(manifest.localAssets.count, 0);
    const designExport = JSON.parse(readFileSync(join(buildOut, 'design-export.json'), 'utf8'));
    assert.equal(designExport.schema, ws15.WS15_EXPORT_MANIFEST_SCHEMA);
    assert.equal(ws15.validateWs15ExportManifest(designExport, {
      spec: fieldnote,
      pages: expected.renderResult.pages
    }).ok, true);

    const overwrite = runCli([
      'build',
      '--input', fixturePath('site-spec-ws15.fieldnote.json'),
      '--out', buildOut,
      '--scope', 'site:alder-rye'
    ]);
    assert.equal(overwrite.status, 2);
    assert.match(overwrite.stderr, /already exists/);

    const previewOut = join(directory, 'signal-preview');
    const previewed = parseOk(runCli([
      'preview',
      '--input', fixturePath('site-spec-ws15.signal.json'),
      '--out', previewOut,
      '--scope', 'site:northline',
      '--contact-form', fixturePath('contact-form.json'),
      '--origin', 'https://northline.example'
    ]));
    assert.equal(previewed.command, 'preview');
    assert.equal(previewed.mode, 'multi-page');
    assert.equal(previewed.contactFormState, 'approved-adapter');
    assert.equal(previewed.pageCount, 4);
    assert.equal(previewed.fileCount, 6);
    assert.equal(previewed.manifest, 'preview-manifest.json');
    for (const file of ['index.html', 'about/index.html', 'services/index.html', 'contact/index.html', 'sitemap.xml', 'robots.txt', 'design-export.json', 'preview-manifest.json']) {
      assert.ok(existsSync(join(previewOut, file)), file + ' must be written');
    }
    const contactHtml = readFileSync(join(previewOut, 'contact/index.html'), 'utf8');
    assert.match(contactHtml, /<form class="lo-form" action="https:\/\/demo-form\.acct\.workers\.dev\/submit" method="post">/);
    assert.match(contactHtml, /data-sitekey="sitekey-12345678"/);
    const indexHtml = readFileSync(join(previewOut, 'index.html'), 'utf8');
    assert.ok(!indexHtml.includes('<form'));
    const previewManifest = JSON.parse(readFileSync(join(previewOut, 'preview-manifest.json'), 'utf8'));
    assert.equal(previewManifest.schema, 'launch-and-own/ws15-preview-manifest');
    assert.equal(previewManifest.seo.origin, 'https://northline.example');
    assert.equal(previewManifest.contactFormState, 'approved-adapter');

    const invalidOut = join(directory, 'invalid-build');
    const invalidSpec = clone(signal);
    invalidSpec.modules = invalidSpec.modules.map(entry =>
      entry.id === 'pricing.plan-grid'
        ? { ...entry, props: { ...entry.props, plans: entry.props.plans.map(plan => ({ ...plan, price: '<b>x</b>' })) } }
        : entry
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
    assert.ok(failureOutput.errors.some(error => error.moduleId === 'pricing.plan-grid' && error.code === 'forbidden_markup'));
    assert.equal(existsSync(invalidOut), false, 'failed validation must not create output');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('WS15 demo runs the fixture sites, prints evidence and writes optional output', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws15-demo-'));
  try {
    const result = spawnSync(process.execPath, [DEMO], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
    assert.equal(result.status, 0, result.stderr + '\n' + result.stdout);
    const plain = JSON.parse(result.stdout);
    assert.equal(plain.schema, 'launch-and-own/ws15-demo');
    assert.equal(plain.ok, true);
    assert.ok(Object.values(plain.checks).every(Boolean));
    assert.equal(plain.checks.moduleFixturesValid, true);
    assert.equal(plain.checks.fieldnoteComposed, true);
    assert.equal(plain.checks.signalComposed, true);
    assert.equal(plain.checks.refusals, true);
    assert.equal(plain.checks.refusedAdapters, true);
    assert.equal(plain.fieldnote.contactFormState, 'unavailable');
    assert.equal(plain.signal.contactFormState, 'approved-adapter');

    const outDir = join(directory, 'ws15-preview');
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
    const fieldnoteHtml = readFileSync(join(outDir, 'fieldnote/index.html'), 'utf8');
    assert.match(fieldnoteHtml, /Kind words from the fixture/);
    assert.match(fieldnoteHtml, /The online contact form is currently unavailable\./);
    assert.ok(!fieldnoteHtml.includes('<form'));
    const contactHtml = readFileSync(join(outDir, 'signal/contact/index.html'), 'utf8');
    assert.match(contactHtml, /action="https:\/\/demo-form\.acct\.workers\.dev\/submit"/);
    assert.match(contactHtml, /<button class="lo-action" type="submit">Send fixture request<\/button>/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
