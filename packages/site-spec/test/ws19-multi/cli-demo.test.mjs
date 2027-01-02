// WS19 CLI, loopback exact preview server and demo tests (M4 hub #313).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws19 from '../../src/ws19-multi/index.mjs';
import {
  WS19_BUILD_MANIFEST_SCHEMA,
  WS19_PREVIEW_MANIFEST_SCHEMA,
  createWs19PreviewServer
} from '../../src/ws19-multi/cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CLI = join(ROOT, 'packages/site-spec/src/ws19-multi/cli.mjs');
const DEMO = join(ROOT, 'packages/site-spec/src/ws19-multi/demo.mjs');
const FIXTURES = join(ROOT, 'packages/site-spec/src/ws19-multi/fixtures');
const multiPath = join(FIXTURES, 'multi-page-fieldnote.json');
const singlePath = join(FIXTURES, 'single-page-signal.json');
const multi = JSON.parse(readFileSync(multiPath, 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));
const ORIGIN = 'https://cedar-lane.example';
const SCOPE = 'site:ws19-cli';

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

function httpRequest({ port, method = 'GET', path = '/' }) {
  return new Promise((resolveRequest, rejectRequest) => {
    const req = request({ host: '127.0.0.1', port, method, path }, res => {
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

test('catalog command is deterministic and lists page types, modules, routes and wiring patch', () => {
  const first = runCli(['catalog']);
  const output = parseOk(first);
  assert.equal(output.schema, 'launch-and-own/ws19-cli');
  assert.equal(output.version, 1);
  assert.equal(output.command, 'catalog');
  assert.equal(output.ok, true);
  const catalog = output.catalog;
  assert.equal(catalog.schema, ws19.WS19_CATALOG_SCHEMA);
  assert.deepEqual(catalog.pageTypes, ['home', 'about', 'services', 'service-detail', 'contact', 'blog', 'article-detail']);
  assert.deepEqual(catalog.detailPageTypes, ['service-detail', 'article-detail']);
  assert.equal(catalog.reusableModuleCount, 35);
  assert.equal(catalog.reusableModules.length, 35);
  assert.equal(catalog.reusableModules.filter(entry => entry.usableAsSection).length, 30);
  assert.equal(catalog.builtinSectionModules.includes('ws19.collection-index'), true);
  assert.ok(catalog.wiring.patch.some(entry => entry.file === 'packages/site-spec/src/index.mjs'));
  assert.ok(catalog.wiring.patch.some(entry => entry.file === 'packages/site-spec/package.json' && entry.after.includes('./ws19')));
  assert.equal(catalog.wiring.ci.ciEditRequired, false);
  assert.deepEqual(catalog.dependencies.packageDependenciesAdded, []);
  assert.equal(runCli(['catalog']).stdout, first.stdout);
  const help = runCli(['catalog', '--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: node packages\/site-spec\/src\/ws19-multi\/cli\.mjs catalog/);
});

test('validate command accepts valid specs, reports structured errors and redacts secrets', () => {
  const valid = parseOk(runCli([
    'validate',
    '--input', multiPath,
    '--scope', SCOPE,
    '--origin', ORIGIN
  ]));
  assert.equal(valid.command, 'validate');
  assert.equal(valid.ok, true);
  assert.equal(valid.scopeProvided, true);
  assert.equal(valid.errors.length, 0);
  assert.equal(valid.summary.routeCount, 9);
  assert.equal(valid.summary.collectionRouteCount, 4);
  assert.equal(valid.summary.origin, ORIGIN);

  const noScope = parseOk(runCli(['validate', '--input', singlePath]));
  assert.equal(noScope.ok, true);
  assert.equal(noScope.scopeProvided, false);
  assert.equal(noScope.summary.routeCount, 1);

  const directory = mkdtempSync(join(tmpdir(), 'ws19-validate-'));
  try {
    const invalid = clone(multi);
    delete invalid.pages.blog;
    const invalidPath = join(directory, 'invalid.json');
    writeFileSync(invalidPath, JSON.stringify(invalid));
    const invalidRun = runCli(['validate', '--input', invalidPath, '--scope', SCOPE]);
    assert.equal(invalidRun.status, 1);
    const invalidOutput = JSON.parse(invalidRun.stdout);
    assert.equal(invalidOutput.ok, false);
    assert.ok(invalidOutput.errors.some(entry => entry.code === 'missing_page_definition'));
    assert.match(invalidOutput.formattedErrors, /blog/);

    const token = 'ghp_' + 'b'.repeat(36);
    const secretSpec = clone(multi);
    secretSpec.site.name = token;
    const secretPath = join(directory, 'secret.json');
    writeFileSync(secretPath, JSON.stringify(secretSpec));
    const secretRun = runCli(['validate', '--input', secretPath, '--scope', SCOPE]);
    assert.equal(secretRun.status, 1);
    assert.equal(secretRun.stdout.includes(token), false);
    assert.equal(secretRun.stderr.includes(token), false);
    const secretOutput = JSON.parse(secretRun.stdout);
    assert.equal(secretOutput.ok, false);
    assert.ok(secretOutput.errors.some(entry => entry.code === 'secret_detected'));

    const badOrigin = runCli(['validate', '--input', multiPath, '--scope', SCOPE, '--origin', 'http://cedar-lane.example']);
    assert.equal(badOrigin.status, 1);
    assert.ok(JSON.parse(badOrigin.stdout).errors.some(entry => entry.code === 'invalid_canonical_origin'));

    const formSpec = clone(multi);
    formSpec.pages.contact.sections = [{ key: 'contact', module: 'contact.split-form', props: { heading: 'Contact' } }];
    const formSpecPath = join(directory, 'form-spec.json');
    writeFileSync(formSpecPath, JSON.stringify(formSpec));
    const formPath = join(directory, 'form.json');
    writeFileSync(formPath, JSON.stringify({
      workerUrl: 'https://demo-form.acct.workers.dev',
      sitekey: 'sitekey-12345678'
    }));
    const withForm = parseOk(runCli([
      'validate',
      '--input', formSpecPath,
      '--contact-form', formPath,
      '--scope', SCOPE
    ]));
    assert.equal(withForm.ok, true);
    const badFormPath = join(directory, 'bad-form.json');
    writeFileSync(badFormPath, JSON.stringify({ workerUrl: 'http://bad.example', sitekey: 'bad' }));
    const badForm = runCli(['validate', '--input', formSpecPath, '--contact-form', badFormPath, '--scope', SCOPE]);
    assert.equal(badForm.status, 1);
    assert.equal(JSON.parse(badForm.stdout).ok, false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }

  const missingInput = runCli(['validate']);
  assert.equal(missingInput.status, 2);
  assert.match(missingInput.stderr, /--input/);
  const unknownFlag = runCli(['validate', '--input', multiPath, '--nope']);
  assert.equal(unknownFlag.status, 2);
  assert.match(unknownFlag.stderr, /Unknown option/);
  const help = runCli(['validate', '--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^Usage: node packages\/site-spec\/src\/ws19-multi\/cli\.mjs validate/);
  const unknownCommand = runCli(['bogus']);
  assert.equal(unknownCommand.status, 2);
});

test('preview and build write byte-identical pages/SEO files with exact manifests and refuse overwrites', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws19-preview-'));
  try {
    const previewDir = join(directory, 'preview');
    const buildDir = join(directory, 'build');
    const previewRun = parseOk(runCli([
      'preview',
      '--input', multiPath,
      '--out', previewDir,
      '--scope', SCOPE,
      '--origin', ORIGIN
    ]));
    assert.equal(previewRun.command, 'preview');
    assert.equal(previewRun.ok, true);
    assert.equal(previewRun.exact, true);
    assert.equal(previewRun.pageCount, 9);
    assert.equal(previewRun.fileCount, 12);
    assert.equal(previewRun.manifest, 'preview-manifest.json');
    assert.match(previewRun.notice, /exact offline preview/);

    const buildRun = parseOk(runCli([
      'build',
      '--input', multiPath,
      '--out', buildDir,
      '--scope', SCOPE,
      '--origin', ORIGIN
    ]));
    assert.equal(buildRun.command, 'build');
    assert.equal(buildRun.ok, true);
    assert.equal(buildRun.previewDigest, previewRun.previewDigest);
    assert.equal(buildRun.approvalDigest, previewRun.approvalDigest);

    const previewFiles = listFiles(previewDir);
    const buildFiles = listFiles(buildDir);
    const previewPayload = previewFiles.filter(name => !name.startsWith('preview-manifest'));
    const buildPayload = buildFiles.filter(name => name !== 'build-manifest.json' && name !== 'design-export.json');
    assert.deepEqual(previewPayload, buildPayload);
    for (const relativeName of previewPayload) {
      const a = readFileSync(join(previewDir, relativeName));
      const b = readFileSync(join(buildDir, relativeName));
      assert.equal(Buffer.compare(a, b), 0, relativeName + ' must be byte-identical between preview and build');
    }
    const previewManifest = JSON.parse(readFileSync(join(previewDir, 'preview-manifest.json'), 'utf8'));
    const buildManifest = JSON.parse(readFileSync(join(buildDir, 'build-manifest.json'), 'utf8'));
    assert.equal(previewManifest.schema, WS19_PREVIEW_MANIFEST_SCHEMA);
    assert.equal(buildManifest.schema, WS19_BUILD_MANIFEST_SCHEMA);
    assert.equal(previewManifest.exact, true);
    assert.equal(previewManifest.previewDigest, buildManifest.previewDigest);
    assert.equal(previewManifest.approvalDigest, buildManifest.approvalDigest);
    assert.equal(previewManifest.pages.length, 9);
    assert.equal(previewManifest.files.length, 12);
    assert.equal(existsSync(join(buildDir, 'design-export.json')), true);
    const designExport = JSON.parse(readFileSync(join(buildDir, 'design-export.json'), 'utf8'));
    assert.equal(designExport.schema, ws19.WS19_EXPORT_MANIFEST_SCHEMA);
    assert.equal(designExport.pageCount, 9);
    for (const name of previewPayload) {
      assert.equal(readFileSync(join(previewDir, name), 'utf8').includes(SCOPE), false, name + ' leaks scopeKey');
    }

    const again = runCli([
      'preview',
      '--input', multiPath,
      '--out', previewDir,
      '--scope', SCOPE
    ]);
    assert.equal(again.status, 2);
    assert.match(again.stderr, /already exists/);

    const invalidSpec = clone(multi);
    invalidSpec.pages.home.sections[0].module = 'unknown.variant';
    const invalidPath = join(directory, 'invalid.json');
    writeFileSync(invalidPath, JSON.stringify(invalidSpec));
    const invalidOut = join(directory, 'invalid-out');
    const invalidPreview = runCli(['preview', '--input', invalidPath, '--out', invalidOut, '--scope', SCOPE]);
    assert.equal(invalidPreview.status, 1);
    assert.equal(JSON.parse(invalidPreview.stdout).ok, false);
    assert.equal(existsSync(invalidOut), false);

    const singleDir = join(directory, 'single');
    const singleRun = parseOk(runCli([
      'build',
      '--input', singlePath,
      '--out', singleDir,
      '--scope', 'site:ws19-single-cli'
    ]));
    assert.equal(singleRun.pageCount, 1);
    assert.equal(singleRun.fileCount, 2);
    assert.deepEqual(listFiles(singleDir), ['build-manifest.json', 'design-export.json', 'index.html', 'site.css']);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('loopback exact preview server serves the written preview bytes and safe refusals', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws19-serve-'));
  let server;
  try {
    const previewDir = join(directory, 'preview');
    parseOk(runCli([
      'preview',
      '--input', multiPath,
      '--out', previewDir,
      '--scope', SCOPE,
      '--origin', ORIGIN
    ]));
    const bundle = ws19.composeWs19Site(multi, { scopeKey: SCOPE, origin: ORIGIN });
    const routeMap = new Map();
    for (const file of bundle.files) {
      if (file.kind === 'page') {
        const route = bundle.routes.find(entry => entry.pageId === file.pageId);
        routeMap.set(file.urlPath, file.localPath);
        for (const alias of route.urlAliases) routeMap.set(alias, file.localPath);
      } else if (file.kind === 'stylesheet') {
        routeMap.set('/site.css', file.localPath);
      } else if (file.kind === 'seo-sitemap') {
        routeMap.set('/sitemap.xml', file.localPath);
      } else if (file.kind === 'seo-robots') {
        routeMap.set('/robots.txt', file.localPath);
      }
    }
    server = createWs19PreviewServer({ directory: previewDir, routeMap });
    await new Promise((resolveListen, rejectListen) => {
      server.once('error', rejectListen);
      server.listen(0, '127.0.0.1', resolveListen);
    });
    const port = server.address().port;

    const home = await httpRequest({ port, path: '/' });
    assert.equal(home.status, 200);
    assert.equal(home.body, readFileSync(join(previewDir, 'index.html'), 'utf8'));
    assert.match(home.headers['content-security-policy'], /style-src 'self';/);
    const stylesheet = await httpRequest({ port, path: '/site.css' });
    assert.equal(stylesheet.status, 200);
    assert.equal(stylesheet.headers['content-type'], 'text/css; charset=utf-8');
    assert.equal(stylesheet.body, readFileSync(join(previewDir, 'site.css'), 'utf8'));
    assert.match(home.headers['content-type'], /text\/html/);
    assert.equal(home.headers['cache-control'], 'no-store');
    assert.equal(home.headers['x-content-type-options'], 'nosniff');

    const detail = await httpRequest({ port, path: '/services/workshops/' });
    assert.equal(detail.status, 200);
    assert.equal(detail.body, readFileSync(join(previewDir, 'services/workshops/index.html'), 'utf8'));
    const alias = await httpRequest({ port, path: '/services/workshops/index.html' });
    assert.equal(alias.status, 200);
    assert.equal(alias.body, detail.body);

    const article = await httpRequest({ port, path: '/blog/paper-notes/' });
    assert.equal(article.status, 200);
    assert.equal(article.body, readFileSync(join(previewDir, 'blog/paper-notes/index.html'), 'utf8'));

    const sitemap = await httpRequest({ port, path: '/sitemap.xml' });
    assert.equal(sitemap.status, 200);
    assert.equal(sitemap.body, readFileSync(join(previewDir, 'sitemap.xml'), 'utf8'));
    assert.match(sitemap.headers['content-type'], /application\/xml/);

    const head = await httpRequest({ port, method: 'HEAD', path: '/' });
    assert.equal(head.status, 200);
    assert.equal(head.body, '');

    const missing = await httpRequest({ port, path: '/services/missing/' });
    assert.equal(missing.status, 404);
    const post = await httpRequest({ port, method: 'POST', path: '/' });
    assert.equal(post.status, 405);
    assert.equal(post.headers.allow, 'GET, HEAD');
  } finally {
    if (server) await new Promise(resolveClose => server.close(resolveClose));
    rmSync(directory, { recursive: true, force: true });
  }
});

test('offline demo composes both fixtures deterministically and writes a new output directory only', () => {
  const first = spawnSync(process.execPath, [DEMO], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
  assert.equal(first.status, 0, first.stderr + '\n' + first.stdout);
  assert.match(first.stdout, /launch-and-own\/ws19-demo v1/);
  const second = spawnSync(process.execPath, [DEMO], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
  assert.equal(second.stdout, first.stdout);
  const jsonStart = first.stdout.indexOf('{');
  const summary = JSON.parse(first.stdout.slice(jsonStart));
  assert.equal(summary.ok, true);
  assert.equal(summary.multiPage.layout, 'multi-page');
  assert.equal(summary.multiPage.routeCount, 9);
  assert.equal(summary.multiPage.collectionRouteCount, 4);
  assert.equal(summary.multiPage.breadcrumbCount, 8);
  assert.equal(summary.multiPage.deterministic, true);
  assert.equal(summary.multiPage.exactPreview, true);
  assert.equal(summary.singlePage.layout, 'single-page');
  assert.equal(summary.singlePage.routeCount, 1);
  assert.equal(summary.singlePage.collectionRouteCount, 0);
  assert.equal(summary.singlePage.deterministic, true);
  assert.equal(summary.singlePage.exactPreview, true);

  const directory = mkdtempSync(join(tmpdir(), 'ws19-demo-'));
  try {
    const outDir = join(directory, 'out');
    const wrote = spawnSync(process.execPath, [DEMO, '--out', outDir], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
    assert.equal(wrote.status, 0, wrote.stderr + '\n' + wrote.stdout);
    assert.equal(existsSync(join(outDir, 'multi-page/index.html')), true);
    assert.equal(existsSync(join(outDir, 'multi-page/services/workshops/index.html')), true);
    assert.equal(existsSync(join(outDir, 'multi-page/blog/paper-notes/index.html')), true);
    assert.equal(existsSync(join(outDir, 'multi-page/sitemap.xml')), true);
    assert.equal(existsSync(join(outDir, 'single-page/index.html')), true);
    assert.equal(existsSync(join(outDir, 'single-page/services/workshops/index.html')), false);
    assert.equal(statSync(join(outDir, 'export-manifest.json')).isFile(), true);
    const manifests = JSON.parse(readFileSync(join(outDir, 'export-manifest.json'), 'utf8'));
    assert.equal(manifests.multiPage.pageCount, 9);
    assert.equal(manifests.singlePage.pageCount, 1);
    const repeat = spawnSync(process.execPath, [DEMO, '--out', outDir], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
    assert.equal(repeat.status, 1);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
