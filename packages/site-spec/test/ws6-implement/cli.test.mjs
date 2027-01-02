// WS6 CLI tests: validate, preview, build, catalog commands, local preview
// server, refusal paths and written-file evidence (hub #313, work thread #332).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BUILD_MANIFEST_SCHEMA,
  PREVIEW_MANIFEST_SCHEMA,
  createPreviewServer
} from '../../src/ws6-implement/cli.mjs';
import {
  validateExportManifest,
  validateRenderedHtml
} from '../../../../src/ws3-define/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CLI = join(ROOT, 'packages/site-spec/src/ws6-implement/cli.mjs');
const fixturePath = name => join(ROOT, 'tests/fixtures/ws2-define', name);
const fixture = name => JSON.parse(readFileSync(fixturePath(name), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));
const fieldnote = fixture('site-spec-v2.fieldnote.json');
const signal = fixture('site-spec-v2.signal.json');
const FORM = Object.freeze({
  workerUrl: 'https://demo-form.acct.workers.dev',
  sitekey: 'sitekey-12345678'
});

function run(args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000
  });
}

function parse(result) {
  assert.equal(result.status, 0, result.stderr + '\n' + result.stdout);
  return JSON.parse(result.stdout);
}

function listFiles(directory) {
  const output = [];
  const walk = current => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else output.push(relative(directory, full));
    }
  };
  walk(directory);
  return output.sort();
}

function sha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function httpRequest({ port, method = 'GET', path = '/' }) {
  return new Promise((resolveRequest, rejectRequest) => {
    const req = request({
      host: '127.0.0.1',
      port,
      method,
      path
    }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolveRequest({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8')
      }));
    });
    req.on('error', rejectRequest);
    req.end();
  });
}

test('catalog command lists registered modules, renderers, presets, routes, contracts and wiring patch deterministically', () => {
  const first = run(['catalog']);
  const output = parse(first);
  assert.equal(output.schema, 'launch-and-own/ws6-cli');
  assert.equal(output.version, 1);
  assert.equal(output.command, 'catalog');
  assert.equal(output.ok, true);
  const catalog = output.catalog;
  assert.equal(catalog.schema, 'launch-and-own/ws6-catalog');
  assert.equal(catalog.moduleCount, 14);
  assert.equal(catalog.modules.length, 14);
  assert.equal(catalog.registry.moduleCount, 14);
  assert.equal(catalog.rendererIds.length, 14);
  assert.ok(catalog.modules.every(module => module.rendererAvailable === true));
  assert.deepEqual(catalog.cli.commands, ['validate', 'preview', 'build', 'catalog']);
  assert.deepEqual(catalog.presets.map(preset => preset.id), ['fieldnote', 'signal']);
  assert.equal(catalog.routes.length, 4);
  assert.equal(catalog.designSystem.breakpoints.mediumMinPx, 720);
  assert.equal(catalog.assets.enabled, false);
  assert.equal(catalog.assets.localResponsive.assetPipeline, 'disabled-pending-asset-contract');
  assert.equal(catalog.wiring.ci.job, 'site-spec');
  assert.equal(catalog.wiring.ci.ciEditRequired, false);
  assert.equal(catalog.wiring.patch.some(entry => entry.file === 'packages/site-spec/src/index.mjs'), true);
  assert.deepEqual(catalog.dependencies.packageDependenciesAdded, []);
  const hero = catalog.modules.find(module => module.id === 'hero.split');
  assert.ok(hero.dependencies.optional.some(entry => entry.field === 'tagline'));
  assert.deepEqual(hero.dependencies.required.contentFields, []);
  const cta = catalog.modules.find(module => module.id === 'cta.band');
  assert.ok(cta.dependencies.optional.some(entry => entry.field === 'contactEmail'));
  const services = catalog.modules.find(module => module.id === 'services.grid');
  assert.deepEqual(services.dependencies.required.contentFields, ['services']);
  const headers = catalog.modules.find(module => module.id === 'header.bar');
  assert.deepEqual(headers.dependencies.required.shell, []);

  const second = run(['catalog']);
  assert.equal(second.stdout, first.stdout);
});

test('validate command accepts valid specs with or without scope and reports structured refusals', () => {
  const valid = parse(run([
    'validate',
    '--input', fixturePath('site-spec-v2.fieldnote.json'),
    '--scope', 'site:alder-rye'
  ]));
  assert.equal(valid.command, 'validate');
  assert.equal(valid.ok, true);
  assert.equal(valid.scopeProvided, true);
  assert.equal(valid.errors.length, 0);
  assert.equal(valid.summary.mode, 'typed-validated');
  assert.equal(valid.summary.layout, 'single-page');
  assert.equal(valid.summary.moduleCount, 6);
  assert.equal(valid.summary.pageCount, 1);
  assert.equal(valid.summary.instancePlanBuilt, true);
  assert.equal(valid.summary.dependencySummary.missingCount, 0);

  const withoutScope = parse(run(['validate', '--input', fixturePath('site-spec-v2.fieldnote.json')]));
  assert.equal(withoutScope.ok, true);
  assert.equal(withoutScope.scopeProvided, false);
  assert.equal(withoutScope.summary.instancePlanBuilt, false);

  const legacy = run(['validate', '--input', fixturePath('site-spec-legacy.json')]);
  assert.equal(legacy.status, 1);
  const legacyOutput = JSON.parse(legacy.stdout);
  assert.equal(legacyOutput.ok, false);
  assert.ok(legacyOutput.errors.some(error => error.code === 'legacy_spec_not_composable'));

  const directory = mkdtempSync(join(tmpdir(), 'ws6-validate-'));
  try {
    const invalidSpec = clone(fieldnote);
    invalidSpec.services = [];
    const invalidPath = join(directory, 'invalid.json');
    writeFileSync(invalidPath, JSON.stringify(invalidSpec));
    const invalid = run(['validate', '--input', invalidPath, '--scope', 'site:alder-rye']);
    assert.equal(invalid.status, 1);
    const invalidOutput = JSON.parse(invalid.stdout);
    assert.equal(invalidOutput.ok, false);
    assert.ok(invalidOutput.errors.some(error => error.code === 'services_required_for_module'));
    assert.match(invalidOutput.formattedErrors, /services/);

    const token = 'ghp_' + 'a'.repeat(36);
    const secretSpec = clone(fieldnote);
    secretSpec.name = token;
    secretSpec.modules.push({ id: token });
    const secretPath = join(directory, 'secret.json');
    writeFileSync(secretPath, JSON.stringify(secretSpec));
    const secret = run(['validate', '--input', secretPath, '--scope', 'site:alder-rye']);
    assert.equal(secret.status, 1);
    assert.ok(!secret.stdout.includes(token), 'validation JSON must not echo secret-like values');
    assert.ok(!secret.stderr.includes(token), 'validation errors must not echo secret-like values');

    const formSpec = clone(fieldnote);
    formSpec.modules = formSpec.modules.map(entry =>
      entry.id === 'contact.direct' ? { id: 'contact.form' } : entry
    );
    const formSpecPath = join(directory, 'form-spec.json');
    writeFileSync(formSpecPath, JSON.stringify(formSpec));
    const missingForm = run(['validate', '--input', formSpecPath, '--scope', 'site:alder-form']);
    assert.equal(missingForm.status, 1);
    assert.ok(JSON.parse(missingForm.stdout).errors.some(error => error.code === 'contact_form_required' || error.code === 'invalid_contact_form'));

    const formPath = join(directory, 'form.json');
    writeFileSync(formPath, JSON.stringify(FORM));
    const withForm = parse(run(['validate', '--input', formSpecPath, '--contact-form', formPath, '--scope', 'site:alder-form']));
    assert.equal(withForm.ok, true);

    const badFormPath = join(directory, 'bad-form.json');
    writeFileSync(badFormPath, JSON.stringify({ workerUrl: 'http://demo-form.acct.workers.dev', sitekey: 'sitekey-12345678' }));
    const badForm = run(['validate', '--input', formSpecPath, '--contact-form', badFormPath, '--scope', 'site:alder-form']);
    assert.equal(badForm.status, 1);
    assert.equal(JSON.parse(badForm.stdout).ok, false);

    const invalidOrigin = run([
      'validate',
      '--input', fixturePath('site-spec-v2.fieldnote.json'),
      '--scope', 'site:alder-rye',
      '--origin', 'http://alder-rye.example'
    ]);
    assert.equal(invalidOrigin.status, 1);
    assert.ok(JSON.parse(invalidOrigin.stdout).errors.some(error => error.code === 'invalid_canonical_origin'));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }

  const missingInput = run(['validate']);
  assert.equal(missingInput.status, 2);
  assert.match(missingInput.stderr, /--input/);
  const unknownFlag = run(['validate', '--input', fixturePath('site-spec-v2.fieldnote.json'), '--nope']);
  assert.equal(unknownFlag.status, 2);
  assert.match(unknownFlag.stderr, /Unknown option/);
  const help = run(['validate', '--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^Usage: node packages\/site-spec\/src\/ws6-implement\/cli\.mjs validate/);
  const catalogExtra = run(['catalog', 'extra']);
  assert.equal(catalogExtra.status, 2);
});

test('preview command writes deterministic offline preview files, refuses overwrites and never leaks scopeKey', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws6-preview-'));
  try {
    const out = join(directory, 'preview');
    const scopeKey = 'site:alder-rye-preview';
    const result = parse(run([
      'preview',
      '--input', fixturePath('site-spec-v2.fieldnote.json'),
      '--out', out,
      '--scope', scopeKey
    ]));
    assert.equal(result.command, 'preview');
    assert.equal(result.ok, true);
    assert.equal(result.mode, 'single-page');
    assert.equal(result.pageCount, 1);
    assert.equal(result.manifest, 'preview-manifest.json');
    assert.match(result.notice, /not an approved or deployed website/);
    assert.ok(existsSync(join(out, 'index.html')));
    assert.ok(existsSync(join(out, 'preview-manifest.json')));
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    assert.equal(validateRenderedHtml(html).ok, true);
    const manifest = JSON.parse(readFileSync(join(out, 'preview-manifest.json'), 'utf8'));
    assert.equal(manifest.schema, PREVIEW_MANIFEST_SCHEMA);
    assert.equal(manifest.version, 1);
    assert.equal(manifest.files.length, 2);
    assert.equal(manifest.files[0].localPath, 'index.html');
    assert.equal(manifest.files[0].sha256, sha256(html));
    assert.equal(manifest.files[0].bytes, Buffer.byteLength(html, 'utf8'));
    assert.equal(manifest.seo.origin, null);
    for (const relativePath of listFiles(out)) {
      const content = readFileSync(join(out, relativePath), 'utf8');
      assert.ok(!content.includes(scopeKey), relativePath + ' must not contain scopeKey');
    }

    const again = run([
      'preview',
      '--input', fixturePath('site-spec-v2.fieldnote.json'),
      '--out', out,
      '--scope', scopeKey
    ]);
    assert.notEqual(again.status, 0);
    assert.match(again.stderr, /Output directory already exists/);
    assert.equal(readFileSync(join(out, 'index.html'), 'utf8'), html, 'existing preview must not be overwritten');

    const refusedOut = join(directory, 'refused');
    const refused = run([
      'preview',
      '--input', fixturePath('site-spec-legacy.json'),
      '--out', refusedOut,
      '--scope', 'site:legacy'
    ]);
    assert.equal(refused.status, 1);
    const refusedJson = JSON.parse(refused.stdout);
    assert.equal(refusedJson.ok, false);
    assert.ok(refusedJson.errors.some(error => error.code === 'legacy_spec_not_composable'));
    assert.equal(existsSync(refusedOut), false, 'failed preview must not create the output directory');

    const missingScope = run([
      'preview',
      '--input', fixturePath('site-spec-v2.fieldnote.json'),
      '--out', join(directory, 'missing-scope')
    ]);
    assert.equal(missingScope.status, 2);
    assert.match(missingScope.stderr, /--scope is required/);

    const portWithoutServe = run([
      'preview',
      '--input', fixturePath('site-spec-v2.fieldnote.json'),
      '--out', join(directory, 'port-only'),
      '--scope', 'site:port-only',
      '--port', '4173'
    ]);
    assert.equal(portWithoutServe.status, 2);
    assert.match(portWithoutServe.stderr, /--port requires --serve/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('build command emits deterministic static site, export manifest, build manifest and SEO files', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws6-build-'));
  try {
    const outA = join(directory, 'site-a');
    const outB = join(directory, 'site-b');
    const scopeKey = 'site:northline-build';
    const args = [
      'build',
      '--input', fixturePath('site-spec-v2.signal.json'),
      '--out', outA,
      '--scope', scopeKey,
      '--origin', 'https://northline.example'
    ];
    const first = parse(run(args));
    assert.equal(first.command, 'build');
    assert.equal(first.ok, true);
    assert.equal(first.mode, 'multi-page');
    assert.equal(first.pageCount, 4);
    assert.equal(first.designExport, 'design-export.json');
    assert.equal(first.buildManifest, 'build-manifest.json');
    const files = listFiles(outA);
    assert.deepEqual(files, [
      'about/index.html',
      'build-manifest.json',
      'contact/index.html',
      'design-export.json',
      'index.html',
      'robots.txt',
      'services/index.html',
      'site.css',
      'sitemap.xml'
    ]);
    const exportManifest = JSON.parse(readFileSync(join(outA, 'design-export.json'), 'utf8'));
    const pages = exportManifest.pages.map(page => ({
      path: page.path,
      html: readFileSync(join(outA, page.localPath), 'utf8')
    }));
    assert.equal(validateExportManifest(exportManifest, { spec: signal, pages }).ok, true);
    for (const page of pages) {
      assert.ok(validateRenderedHtml(page.html).ok, page.path + ' must pass rendered HTML safety');
    }
    const buildManifest = JSON.parse(readFileSync(join(outA, 'build-manifest.json'), 'utf8'));
    assert.equal(buildManifest.schema, BUILD_MANIFEST_SCHEMA);
    assert.equal(buildManifest.version, 1);
    assert.equal(buildManifest.mode, 'multi-page');
    assert.match(buildManifest.notice, /not an approval or a deployed website/);
    assert.equal(buildManifest.specDigest, exportManifest.specDigest);
    assert.equal(buildManifest.approvalDigest, exportManifest.approvalDigest);
    assert.equal(buildManifest.seo.origin, 'https://northline.example');
    assert.equal(buildManifest.seo.pages.length, 4);
    assert.equal(buildManifest.localAssets.count, 0);
    assert.equal(buildManifest.dependencies.summary.missingCount, 0);
    assert.equal(readFileSync(join(outA, 'robots.txt'), 'utf8'),
      'User-agent: *\nAllow: /\nSitemap: https://northline.example/sitemap.xml\n');
    assert.equal((readFileSync(join(outA, 'sitemap.xml'), 'utf8').match(/<loc>/g) || []).length, 4);
    for (const relativePath of files) {
      const content = readFileSync(join(outA, relativePath), 'utf8');
      assert.ok(!content.includes(scopeKey), relativePath + ' must not contain scopeKey');
    }

    const second = parse(run([
      'build',
      '--input', fixturePath('site-spec-v2.signal.json'),
      '--out', outB,
      '--scope', scopeKey,
      '--origin', 'https://northline.example'
    ]));
    assert.equal(second.approvalDigest, first.approvalDigest);
    assert.equal(second.specDigest, first.specDigest);
    assert.deepEqual(listFiles(outB), files);
    for (const relativePath of files) {
      assert.equal(
        readFileSync(join(outB, relativePath), 'utf8'),
        readFileSync(join(outA, relativePath), 'utf8'),
        relativePath + ' must be byte-identical across builds'
      );
    }

    const again = run([
      'build',
      '--input', fixturePath('site-spec-v2.signal.json'),
      '--out', outA,
      '--scope', scopeKey
    ]);
    assert.notEqual(again.status, 0);
    assert.match(again.stderr, /Output directory already exists/);

    const refusedOut = join(directory, 'refused');
    const badOrigin = run([
      'build',
      '--input', fixturePath('site-spec-v2.signal.json'),
      '--out', refusedOut,
      '--scope', scopeKey,
      '--origin', 'http://northline.example'
    ]);
    assert.equal(badOrigin.status, 1);
    const badOriginJson = JSON.parse(badOrigin.stdout);
    assert.equal(badOriginJson.ok, false);
    assert.ok(badOriginJson.errors.some(error => error.code === 'invalid_canonical_origin'));
    assert.equal(existsSync(refusedOut), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('build supports validated contact form attachment and refuses missing or invalid attachments before writing', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws6-form-build-'));
  try {
    const formSpec = clone(fieldnote);
    formSpec.modules = formSpec.modules.map(entry =>
      entry.id === 'contact.direct' ? { id: 'contact.form' } : entry
    );
    const specPath = join(directory, 'form-spec.json');
    const formPath = join(directory, 'form.json');
    const badFormPath = join(directory, 'bad-form.json');
    writeFileSync(specPath, JSON.stringify(formSpec));
    writeFileSync(formPath, JSON.stringify(FORM));
    writeFileSync(badFormPath, JSON.stringify({ workerUrl: 'https://evil.example', sitekey: 'sitekey-12345678' }));

    const out = join(directory, 'form-site');
    const built = parse(run([
      'build',
      '--input', specPath,
      '--out', out,
      '--scope', 'site:alder-form-build',
      '--contact-form', formPath
    ]));
    assert.equal(built.ok, true);
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    assert.match(html, /<form class="lo-form" action="https:\/\/demo-form\.acct\.workers\.dev\/submit" method="post">/);
    assert.match(html, /<form [^>]*>[^]*<div class="cf-turnstile" data-sitekey="sitekey-12345678"><\/div>[^]*<\/form>/);
    assert.doesNotMatch(html, /lo-form-(?:sent|error)|message was (?:not )?sent|role="(?:alert|status)"/);
    for (const invalid of [
      html.replace('cf-turnstile', 'cf-turnstile lo-form-field'),
      html.replace('sitekey-12345678', 'sitekey-87654321'),
      html.replace('class="lo-form"', 'class="cf-turnstile"'),
      html.replace('data-sitekey=', 'aria-label=')
    ]) {
      assert.equal(validateRenderedHtml(invalid, { contactForm: FORM }).ok, false);
    }
    assert.match(html, /<script src="https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js" async defer><\/script>/);
    assert.equal(validateRenderedHtml(html, { contactForm: FORM }).ok, true);

    const missingOut = join(directory, 'missing-form');
    const missing = run([
      'build',
      '--input', specPath,
      '--out', missingOut,
      '--scope', 'site:alder-form-build'
    ]);
    assert.equal(missing.status, 1);
    assert.equal(JSON.parse(missing.stdout).ok, false);
    assert.equal(existsSync(missingOut), false);

    const badOut = join(directory, 'bad-form');
    const bad = run([
      'build',
      '--input', specPath,
      '--out', badOut,
      '--scope', 'site:alder-form-build',
      '--contact-form', badFormPath
    ]);
    assert.equal(bad.status, 1);
    assert.equal(JSON.parse(bad.stdout).ok, false);
    assert.equal(existsSync(badOut), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('local preview server serves only the fixed preview routes on loopback with safe headers', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws6-server-'));
  let server;
  try {
    const out = join(directory, 'site');
    const preview = parse(run([
      'preview',
      '--input', fixturePath('site-spec-v2.signal.json'),
      '--out', out,
      '--scope', 'site:northline-preview',
      '--origin', 'https://northline.example'
    ]));
    assert.equal(preview.ok, true);
    assert.ok(existsSync(join(out, 'sitemap.xml')));

    server = createPreviewServer({ directory: out });
    await new Promise((resolveListen, rejectListen) => {
      server.once('error', rejectListen);
      server.listen(0, '127.0.0.1', resolveListen);
    });
    const port = server.address().port;
    const home = await httpRequest({ port, path: '/' });
    assert.equal(home.status, 200);
    assert.equal(home.headers['content-type'], 'text/html; charset=utf-8');
    assert.equal(home.headers['cache-control'], 'no-store');
    assert.equal(home.headers['x-content-type-options'], 'nosniff');
    assert.match(home.body, /<title>Northline Works \| Fabrication and repair for small studios<\/title>/);
    assert.equal(home.body, readFileSync(join(out, 'index.html'), 'utf8'));
    assert.match(home.headers['content-security-policy'], /style-src 'self';/);
    const stylesheet = await httpRequest({ port, path: '/site.css' });
    assert.equal(stylesheet.status, 200);
    assert.equal(stylesheet.headers['content-type'], 'text/css; charset=utf-8');
    assert.equal(stylesheet.body, readFileSync(join(out, 'site.css'), 'utf8'));

    const about = await httpRequest({ port, path: '/about/' });
    assert.equal(about.status, 200);
    assert.match(about.body, /<h1 class="lo-heading">About<\/h1>/);

    const sitemap = await httpRequest({ port, path: '/sitemap.xml' });
    assert.equal(sitemap.status, 200);
    assert.equal(sitemap.headers['content-type'], 'application/xml; charset=utf-8');
    assert.match(sitemap.body, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);

    const robots = await httpRequest({ port, path: '/robots.txt' });
    assert.equal(robots.status, 200);
    assert.match(robots.body, /Sitemap: https:\/\/northline\.example\/sitemap\.xml/);

    const missing = await httpRequest({ port, path: '/nope/' });
    assert.equal(missing.status, 404);
    const posted = await httpRequest({ port, method: 'POST', path: '/' });
    assert.equal(posted.status, 405);
    assert.equal(posted.headers.allow, 'GET, HEAD');
    const head = await httpRequest({ port, method: 'HEAD', path: '/' });
    assert.equal(head.status, 200);
    assert.equal(head.body, '');
  } finally {
    if (server) await new Promise(resolveClose => server.close(resolveClose));
    rmSync(directory, { recursive: true, force: true });
  }
});
