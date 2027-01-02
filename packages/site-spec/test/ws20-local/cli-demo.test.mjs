// WS20 CLI, loopback local preview server and runnable demo tests (M4 hub
// #313): catalog/registry/config/validate/preview commands, exact written
// files, brand controls, refusals, secret redaction and offline demo output.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws20 from '../../src/ws20-local/index.mjs';
import { createWs20PreviewServer } from '../../src/ws20-local/cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CLI = join(ROOT, 'packages/site-spec/src/ws20-local/cli.mjs');
const DEMO = join(ROOT, 'packages/site-spec/src/ws20-local/demo.mjs');
const FIXTURES = join(ROOT, 'packages/site-spec/src');
const industryPath = join(FIXTURES, 'ws18-industry/fixtures/industry-nonprofit.json');
const multiPath = join(FIXTURES, 'ws19-multi/fixtures/multi-page-fieldnote.json');
const clone = value => JSON.parse(JSON.stringify(value));
const SCOPE = 'site:ws20-cli';

function runCli(args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 60000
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

test('CLI catalog, registry and config commands are deterministic and write new JSON files only', () => {
  const catalogRun = runCli(['catalog']);
  const catalogOut = parseOk(catalogRun);
  assert.equal(catalogOut.schema, ws20.WS20_CLI_SCHEMA);
  assert.equal(catalogOut.version, ws20.WS20_CLI_VERSION);
  assert.equal(catalogOut.command, 'catalog');
  assert.equal(catalogOut.ok, true);
  assert.equal(catalogOut.catalog.variantCount, 35);
  assert.equal(catalogOut.catalog.familyCount, 18);
  assert.equal(catalogOut.catalog.fixtures.caseCount, 70);
  assert.deepEqual(catalogOut.catalog.deviceWidths.map(entry => entry.width), [375, 768, 1440]);
  assert.deepEqual(catalogOut.catalog.brandControls.presetIds, ['fieldnote', 'signal']);
  assert.equal(catalogOut.catalog.generatedConfig.sites.length, 6);
  assert.equal(runCli(['catalog']).stdout, catalogRun.stdout);

  const registryOut = parseOk(runCli(['registry']));
  assert.equal(registryOut.command, 'registry');
  assert.equal(registryOut.registry.schema, ws20.WS20_REGISTRY_SCHEMA);
  assert.equal(registryOut.registry.catalogDigest, catalogOut.catalog.catalogDigest);
  assert.deepEqual(registryOut.registry, JSON.parse(readFileSync(join(ROOT, 'packages/site-spec/src/ws20-local/fixtures/registry.ws20.json'), 'utf8')));

  const configOut = parseOk(runCli(['config']));
  assert.equal(configOut.command, 'config');
  assert.equal(configOut.config.schema, ws20.WS20_PREVIEW_CONFIG_SCHEMA);
  assert.equal(configOut.config.configDigest, catalogOut.catalog.generatedConfig.configDigest);
  assert.equal(JSON.stringify(configOut.config), JSON.stringify(ws20.buildWs20PreviewConfig()));

  const directory = mkdtempSync(join(tmpdir(), 'ws20-cli-json-'));
  try {
    const catalogPath = join(directory, 'catalog.json');
    const written = parseOk(runCli(['catalog', '--out', catalogPath]));
    assert.equal(written.writtenTo, catalogPath);
    assert.deepEqual(JSON.parse(readFileSync(catalogPath, 'utf8')), catalogOut.catalog);
    const repeat = runCli(['catalog', '--out', catalogPath]);
    assert.equal(repeat.status, 2);
    assert.match(repeat.stderr, /already exists/i);
    const registryPath = join(directory, 'registry.json');
    parseOk(runCli(['registry', '--out', registryPath]));
    assert.deepEqual(JSON.parse(readFileSync(registryPath, 'utf8')), registryOut.registry);
    const configPath = join(directory, 'config.json');
    parseOk(runCli(['config', '--out', configPath]));
    assert.deepEqual(JSON.parse(readFileSync(configPath, 'utf8')), configOut.config);

    const snapsDir = join(directory, 'snapshots');
    const snapsRun = parseOk(runCli(['snapshots', '--out', snapsDir]));
    assert.equal(snapsRun.command, 'snapshots');
    assert.equal(snapsRun.files.length, 5);
    assert.equal(readFileSync(join(snapsDir, 'registry.ws20.json'), 'utf8'),
      readFileSync(join(ROOT, 'packages/site-spec/src/ws20-local/fixtures/registry.ws20.json'), 'utf8'));
    for (const name of ['catalog-summary.snapshot.json', 'preview-config.snapshot.json', 'module-previews.snapshot.json', 'preview-files.snapshot.json']) {
      assert.equal(readFileSync(join(snapsDir, name), 'utf8'),
        readFileSync(join(ROOT, 'packages/site-spec/test/ws20-local/snapshots', name), 'utf8'), name);
    }
    const snapsExisting = runCli(['snapshots', '--out', snapsDir]);
    assert.equal(snapsExisting.status, 2);
    assert.match(snapsExisting.stderr, /already exists/i);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }

  const help = runCli(['catalog', '--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: node packages\/site-spec\/src\/ws20-local\/cli\.mjs catalog/);
  const noArgs = runCli([]);
  assert.equal(noArgs.status, 2);
  assert.match(noArgs.stdout, /Usage: node packages\/site-spec\/src\/ws20-local\/cli\.mjs/);
  const unknown = runCli(['bogus']);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /Unknown command/);
});

test('CLI validate accepts edited specs and brand controls, and refuses invalid or secret input', () => {
  const valid = parseOk(runCli([
    'validate',
    '--input', industryPath,
    '--scope', SCOPE,
    '--origin', 'https://lantern-square.example'
  ]));
  assert.equal(valid.command, 'validate');
  assert.equal(valid.ok, true);
  assert.equal(valid.kind, 'industry');
  assert.equal(valid.layout, 'single-page');
  assert.equal(valid.contrastPasses, true);
  assert.equal(valid.pageCount, 1);

  const branded = parseOk(runCli([
    'validate',
    '--input', multiPath,
    '--kind', 'site',
    '--scope', SCOPE,
    '--origin', 'https://cedar-lane.example',
    '--preset', 'signal',
    '--color-mode', 'dark',
    '--density', 'compact',
    '--brand-name', 'Edited CLI Brand',
    '--brand-accent', '#d9652b',
    '--brand-accent-foreground', '#141414',
    '--brand-focus-ring', '#7fd4ff'
  ]));
  assert.equal(branded.ok, true);
  assert.equal(branded.kind, 'site');
  assert.equal(branded.preset, 'signal');
  assert.equal(branded.colorMode, 'dark');
  assert.equal(branded.density, 'compact');
  assert.equal(branded.brandName, 'Edited CLI Brand');
  assert.equal(branded.controlsApplied.branding.name, 'Edited CLI Brand');

  const noScope = parseOk(runCli(['validate', '--input', multiPath]));
  assert.equal(noScope.ok, true);
  assert.equal(noScope.kind, 'site');
  assert.equal(noScope.pageCount, 9);

  const badContrast = runCli([
    'validate',
    '--input', industryPath,
    '--scope', SCOPE,
    '--brand-accent', '#f0f0f0',
    '--brand-accent-foreground', '#ffffff',
    '--brand-focus-ring', '#ffffff'
  ]);
  assert.equal(badContrast.status, 1);
  const badContrastOut = JSON.parse(badContrast.stdout);
  assert.equal(badContrastOut.ok, false);
  assert.ok(badContrastOut.errors.some(entry => entry.code === 'branding_contrast_failed'));

  const directory = mkdtempSync(join(tmpdir(), 'ws20-cli-validate-'));
  try {
    const invalid = clone(JSON.parse(readFileSync(multiPath, 'utf8')));
    delete invalid.pages.blog;
    const invalidPath = join(directory, 'invalid.json');
    writeFileSync(invalidPath, JSON.stringify(invalid));
    const invalidRun = runCli(['validate', '--input', invalidPath, '--scope', SCOPE]);
    assert.equal(invalidRun.status, 1);
    const invalidOut = JSON.parse(invalidRun.stdout);
    assert.equal(invalidOut.ok, false);
    assert.ok(invalidOut.errors.some(entry => entry.code === 'missing_page_definition'));
    assert.match(invalidOut.formattedErrors, /missing_page_definition/);

    const scripted = clone(JSON.parse(readFileSync(industryPath, 'utf8')));
    scripted.script = '<script>alert(1)</script>';
    const scriptedPath = join(directory, 'scripted.json');
    writeFileSync(scriptedPath, JSON.stringify(scripted));
    const scriptedRun = runCli(['validate', '--input', scriptedPath, '--scope', SCOPE]);
    assert.equal(scriptedRun.status, 1);
    assert.ok(JSON.parse(scriptedRun.stdout).errors.some(entry => entry.code === 'unknown_field'));

    const token = 'ghp_' + 'w'.repeat(36);
    const secretSpec = clone(JSON.parse(readFileSync(industryPath, 'utf8')));
    secretSpec.name = token;
    const secretPath = join(directory, 'secret.json');
    writeFileSync(secretPath, JSON.stringify(secretSpec));
    const secretRun = runCli(['validate', '--input', secretPath, '--scope', SCOPE]);
    assert.equal(secretRun.status, 1);
    assert.equal(secretRun.stdout.includes(token), false);
    assert.equal(secretRun.stderr.includes(token), false);
    assert.ok(JSON.parse(secretRun.stdout).errors.some(entry => entry.code === 'secret_detected'));

    const brokenPath = join(directory, 'broken.json');
    writeFileSync(brokenPath, '{ not json');
    const brokenRun = runCli(['validate', '--input', brokenPath]);
    assert.equal(brokenRun.status, 2);
    assert.match(brokenRun.stderr, /Invalid JSON/);

    const unknownKind = runCli(['validate', '--input', industryPath, '--kind', 'blog']);
    assert.equal(unknownKind.status, 1);
    assert.ok(JSON.parse(unknownKind.stdout).errors.some(entry => entry.code === 'unsupported_site_kind'));

    const missingInput = runCli(['validate']);
    assert.equal(missingInput.status, 2);
    assert.match(missingInput.stderr, /--input/);
    const unknownFlag = runCli(['validate', '--input', industryPath, '--nope']);
    assert.equal(unknownFlag.status, 2);
    assert.match(unknownFlag.stderr, /Unknown option/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('CLI preview writes exact local files, config, registry, index and site/module previews to a new dir only', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws20-preview-'));
  try {
    const outDir = join(directory, 'preview');
    const run = parseOk(runCli(['preview', '--out', outDir]));
    assert.equal(run.schema, ws20.WS20_CLI_SCHEMA);
    assert.equal(run.version, ws20.WS20_CLI_VERSION);
    assert.equal(run.command, 'preview');
    assert.equal(run.ok, true);
    assert.equal(run.exact, true);
    assert.equal(run.mode, 'bundled');
    assert.equal(run.siteCount, 6);
    assert.equal(run.pageCount, 23);
    assert.equal(run.routeCount, 23);
    assert.equal(run.fileCount, 114);
    assert.equal(run.modulePreviewCount, 35);
    assert.equal(run.modulePreviewCaseCount, 70);
    assert.match(run.notice, /local website preview|loopback/i);
    assert.match(run.configDigest, /^[a-f0-9]{64}$/);
    assert.match(run.previewDigest, /^[a-f0-9]{64}$/);
    assert.equal(JSON.stringify(run).includes('scopeKey'), false);

    assert.equal(existsSync(join(outDir, 'index.html')), true);
    assert.equal(existsSync(join(outDir, 'preview-config.json')), true);
    assert.equal(existsSync(join(outDir, 'registry.json')), true);
    const index = readFileSync(join(outDir, 'index.html'), 'utf8');
    assert.match(index, /WS20 local module catalog and website preview/);
    assert.match(index, /Device widths/);
    assert.match(index, /Brand controls/);
    assert.match(index, /Generated config/);
    for (const variantId of ws20.buildWs20Catalog().variantIds) assert.ok(index.includes(variantId));
    const config = JSON.parse(readFileSync(join(outDir, 'preview-config.json'), 'utf8'));
    assert.equal(config.configDigest, run.configDigest);
    assert.equal(config.sites.length, 6);
    const registry = JSON.parse(readFileSync(join(outDir, 'registry.json'), 'utf8'));
    assert.equal(registry.schema, ws20.WS20_REGISTRY_SCHEMA);
    assert.equal(registry.catalog.variants.length, 35);

    assert.equal(existsSync(join(outDir, 'sites/industry-nonprofit/index.html')), true);
    assert.equal(existsSync(join(outDir, 'sites/industry-professional-services/contact/index.html')), true);
    assert.equal(existsSync(join(outDir, 'sites/site-multi-page-fieldnote/services/workshops/index.html')), true);
    assert.equal(existsSync(join(outDir, 'sites/site-multi-page-fieldnote/blog/paper-notes/index.html')), true);
    assert.equal(existsSync(join(outDir, 'sites/site-single-page-signal/index.html')), true);
    assert.equal(existsSync(join(outDir, 'sites/site-single-page-signal/services/workshops/index.html')), false);
    assert.equal(existsSync(join(outDir, 'modules/hero.slider/fieldnote/index.html')), true);
    assert.equal(existsSync(join(outDir, 'modules/contact.split-form/signal/index.html')), true);
    assert.equal(existsSync(join(outDir, 'modules/features.card-grid/fieldnote/index.html')), true);
    const files = listFiles(outDir);
    assert.equal(files.length, 114);
    for (const file of files) {
      const content = readFileSync(join(outDir, file), 'utf8');
      assert.doesNotMatch(content, /site:ws20-/);
      if (file.endsWith('.html')) {
        assert.doesNotMatch(content, /<script\b|<form\b|<iframe\b|<img\b|\bsrc\s*=|\son[a-z]+\s*=|url\s*\(|javascript:/i, file);
      }
    }
    const expectedBundle = ws20.composeWs20Preview();
    for (const file of expectedBundle.files) {
      assert.equal(readFileSync(join(outDir, file.localPath), 'utf8'), file.content, file.localPath + ' exact bytes');
    }

    const again = runCli(['preview', '--out', outDir]);
    assert.equal(again.status, 2);
    assert.match(again.stderr, /already exists/i);
    const brandWithoutInput = runCli(['preview', '--out', join(directory, 'bad'), '--preset', 'signal']);
    assert.equal(brandWithoutInput.status, 2);
    assert.match(brandWithoutInput.stderr, /require --input/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('CLI preview composes a custom edited spec with validated brand controls and refuses invalid specs before writing', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws20-custom-preview-'));
  try {
    const spec = clone(JSON.parse(readFileSync(industryPath, 'utf8')));
    spec.name = 'Edited CLI Preview Trust';
    spec.modules.find(entry => entry.id === 'cta.banner').props.actionLabel = 'Open edited CLI contact';
    const specPath = join(directory, 'edited-nonprofit.json');
    writeFileSync(specPath, JSON.stringify(spec));
    const outDir = join(directory, 'custom');
    const run = parseOk(runCli([
      'preview',
      '--input', specPath,
      '--out', outDir,
      '--id', 'edited-nonprofit',
      '--kind', 'industry',
      '--scope', SCOPE,
      '--origin', 'https://lantern-square.example',
      '--preset', 'signal',
      '--color-mode', 'light',
      '--density', 'compact',
      '--brand-name', 'Edited CLI Preview Brand',
      '--brand-accent', '#0b3a67',
      '--brand-accent-foreground', '#ffffff',
      '--brand-focus-ring', '#0b5cad'
    ]));
    assert.equal(run.ok, true);
    assert.equal(run.mode, 'custom');
    assert.equal(run.siteCount, 1);
    assert.equal(run.pageCount, 1);
    assert.equal(run.sites[0].id, 'edited-nonprofit');
    assert.equal(run.sites[0].preset, 'signal');
    assert.equal(run.sites[0].colorMode, 'light');
    assert.equal(run.sites[0].brandName, 'Edited CLI Preview Brand');
    assert.equal(existsSync(join(outDir, 'sites/edited-nonprofit/index.html')), true);
    assert.equal(existsSync(join(outDir, 'sites/site-multi-page-fieldnote/index.html')), false);
    assert.equal(existsSync(join(outDir, 'modules/hero.slider/fieldnote/index.html')), true);
    const html = readFileSync(join(outDir, 'sites/edited-nonprofit/index.html'), 'utf8');
    assert.match(html, /Edited CLI Preview Trust/);
    assert.match(html, /Open edited CLI contact/);
    assert.match(readFileSync(join(outDir, 'sites/edited-nonprofit/site.css'), 'utf8'), /#0b3a67/);
    const config = JSON.parse(readFileSync(join(outDir, 'preview-config.json'), 'utf8'));
    assert.equal(config.sites.length, 1);
    assert.equal(config.sites[0].id, 'edited-nonprofit');
    assert.equal(config.sites[0].fixturePath, null);
    assert.equal(ws20.validateWs20PreviewConfig(config, { expectedDigest: config.configDigest }).ok, true);
    assert.equal(readFileSync(join(outDir, 'index.html'), 'utf8').includes('site:ws20-cli'), false);

    const customMulti = clone(JSON.parse(readFileSync(multiPath, 'utf8')));
    customMulti.site.name = 'Edited CLI Multi Studio';
    const multiSpecPath = join(directory, 'edited-multi.json');
    writeFileSync(multiSpecPath, JSON.stringify(customMulti));
    const multiOut = join(directory, 'custom-multi');
    const multiRun = parseOk(runCli([
      'preview',
      '--input', multiSpecPath,
      '--out', multiOut,
      '--id', 'edited-multi',
      '--scope', 'site:ws20-cli-multi',
      '--origin', 'https://cedar-lane.example'
    ]));
    assert.equal(multiRun.sites[0].layout, 'multi-page');
    assert.equal(multiRun.pageCount, 9);
    assert.equal(existsSync(join(multiOut, 'sites/edited-multi/services/workshops/index.html')), true);
    assert.equal(existsSync(join(multiOut, 'sites/edited-multi/blog/paper-notes/index.html')), true);

    const badSpec = clone(spec);
    badSpec.modules[1].props = { name: () => 1 };
    const badFunctionPath = join(directory, 'function.json');
    writeFileSync(badFunctionPath, JSON.stringify({ ...badSpec }));
    const badOut = join(directory, 'bad-out');
    const bad = runCli(['preview', '--input', badFunctionPath, '--out', badOut, '--scope', SCOPE]);
    assert.equal(bad.status, 1);
    assert.equal(existsSync(badOut), false);

    const unknown = clone(spec);
    unknown.script = 'alert(1)';
    const unknownPath = join(directory, 'unknown.json');
    writeFileSync(unknownPath, JSON.stringify(unknown));
    const unknownOut = join(directory, 'unknown-out');
    const refused = runCli(['preview', '--input', unknownPath, '--out', unknownOut, '--scope', SCOPE]);
    assert.equal(refused.status, 1);
    assert.equal(existsSync(unknownOut), false);
    assert.ok(JSON.parse(refused.stdout).errors.some(entry => entry.code === 'unknown_field'));

    const badBrand = runCli([
      'preview', '--input', specPath, '--out', join(directory, 'bad-brand-out'),
      '--scope', SCOPE,
      '--brand-accent', '#f0f0f0', '--brand-accent-foreground', '#ffffff', '--brand-focus-ring', '#ffffff'
    ]);
    assert.equal(badBrand.status, 1);
    assert.equal(existsSync(join(directory, 'bad-brand-out')), false);
    assert.ok(JSON.parse(badBrand.stdout).errors.some(entry => entry.code === 'branding_contrast_failed'));

    const missingScope = runCli(['preview', '--input', specPath, '--out', join(directory, 'no-scope')]);
    assert.equal(missingScope.status, 2);
    assert.match(missingScope.stderr, /--scope/);
    const portWithoutServe = runCli(['preview', '--out', join(directory, 'port'), '--port', '8080']);
    assert.equal(portWithoutServe.status, 2);
    assert.match(portWithoutServe.stderr, /--port requires --serve/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('loopback local preview server serves exact generated files with safe refusals and no-script headers', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws20-serve-'));
  let server;
  try {
    const previewDir = join(directory, 'preview');
    parseOk(runCli(['preview', '--out', previewDir]));
    const bundle = ws20.composeWs20Preview();
    const routeMap = ws20.buildWs20PreviewRouteMap(bundle);
    server = createWs20PreviewServer({ directory: previewDir, routeMap });
    await new Promise((resolveListen, rejectListen) => {
      server.once('error', rejectListen);
      server.listen(0, '127.0.0.1', resolveListen);
    });
    const port = server.address().port;
    assert.equal(server.address().address, '127.0.0.1');

    const home = await httpRequest({ port, path: '/' });
    assert.equal(home.status, 200);
    assert.equal(home.body, readFileSync(join(previewDir, 'index.html'), 'utf8'));
    assert.match(home.headers['content-type'], /text\/html/);
    assert.equal(home.headers['cache-control'], 'no-store');
    assert.equal(home.headers['x-content-type-options'], 'nosniff');
    assert.equal(home.headers['x-frame-options'], 'DENY');
    assert.match(home.headers['content-security-policy'], /default-src 'none'/);
    assert.match(home.headers['content-security-policy'], /form-action 'none'/);

    const config = await httpRequest({ port, path: '/preview-config.json' });
    assert.equal(config.status, 200);
    assert.match(config.headers['content-type'], /application\/json/);
    assert.equal(JSON.parse(config.body).configDigest, bundle.config.configDigest);
    const registry = await httpRequest({ port, path: '/registry.json' });
    assert.equal(registry.status, 200);
    assert.equal(JSON.parse(registry.body).schema, ws20.WS20_REGISTRY_SCHEMA);
    const alias = await httpRequest({ port, path: '/catalog.json' });
    assert.equal(alias.status, 200);
    assert.equal(alias.body, registry.body);

    const sitePage = await httpRequest({ port, path: '/sites/site-multi-page-fieldnote/services/workshops/' });
    assert.equal(sitePage.status, 200);
    assert.equal(sitePage.body, readFileSync(join(previewDir, 'sites/site-multi-page-fieldnote/services/workshops/index.html'), 'utf8'));
    assert.match(sitePage.headers['content-security-policy'], /style-src 'self';/);
    const stylesheet = await httpRequest({ port, path: '/sites/site-multi-page-fieldnote/site.css' });
    assert.equal(stylesheet.status, 200);
    assert.equal(stylesheet.headers['content-type'], 'text/css; charset=utf-8');
    assert.equal(stylesheet.body, readFileSync(join(previewDir, 'sites/site-multi-page-fieldnote/site.css'), 'utf8'));
    const siteIndex = await httpRequest({ port, path: '/sites/industry-nonprofit/index.html' });
    assert.equal(siteIndex.status, 200);
    const sitemap = await httpRequest({ port, path: '/sites/site-multi-page-fieldnote/sitemap.xml' });
    assert.equal(sitemap.status, 200);
    assert.match(sitemap.headers['content-type'], /application\/xml/);
    const modulePage = await httpRequest({ port, path: '/modules/hero.slider/fieldnote/' });
    assert.equal(modulePage.status, 200);
    assert.equal(modulePage.body, readFileSync(join(previewDir, 'modules/hero.slider/fieldnote/index.html'), 'utf8'));

    const head = await httpRequest({ port, method: 'HEAD', path: '/' });
    assert.equal(head.status, 200);
    assert.equal(head.body, '');
    const post = await httpRequest({ port, method: 'POST', path: '/' });
    assert.equal(post.status, 405);
    assert.equal(post.headers.allow, 'GET, HEAD');
    const missing = await httpRequest({ port, path: '/sites/missing/' });
    assert.equal(missing.status, 404);
    const traversal = await httpRequest({ port, path: '/../package.json' });
    assert.equal(traversal.status, 404);
    const unknown = await httpRequest({ port, path: '/%2e%2e/package.json' });
    assert.equal(unknown.status, 404);
  } finally {
    if (server) await new Promise(resolveClose => server.close(resolveClose));
    rmSync(directory, { recursive: true, force: true });
  }
});

test('offline demo prints deterministic catalog/preview evidence and writes a new output directory only', () => {
  const first = spawnSync(process.execPath, [DEMO], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
  assert.equal(first.status, 0, first.stderr + '\n' + first.stdout);
  const second = spawnSync(process.execPath, [DEMO], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
  assert.equal(second.stdout, first.stdout);
  assert.match(first.stdout, /launch-and-own\/ws20-local-demo v1/);
  assert.match(first.stdout, /catalog: variants=35 families=18 fixtures=70 deviceWidths=375,768,1440 brandPresets=fieldnote,signal tokens=63 contrastPairs=12/);
  assert.match(first.stdout, /site: industry-nonprofit\s+kind=industry layout=single-page\s+pages= 1 routes= 1/);
  assert.match(first.stdout, /site: site-multi-page-fieldnote\s+kind=site\s+layout=multi-page\s+pages= 9 routes= 9/);
  assert.match(first.stdout, /site: site-single-page-signal\s+kind=site\s+layout=single-page\s+pages= 1 routes= 1/);
  assert.match(first.stdout, /module-previews: variants=35\/35 cases=70\/70 ok=true/);
  assert.match(first.stdout, /preview: sites=6 pages=23 routes=23 files=114 exact=true deterministic=true/);
  assert.match(first.stdout, /policy: noExecutableContent=true noRemoteAssets=true noScopeKeyLeak=true noPaidOrLiveServices=true/);
  assert.match(first.stdout, /overall: ok=true/);

  const directory = mkdtempSync(join(tmpdir(), 'ws20-demo-'));
  try {
    const outDir = join(directory, 'out');
    const wrote = spawnSync(process.execPath, [DEMO, '--out', outDir], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
    assert.equal(wrote.status, 0, wrote.stderr + '\n' + wrote.stdout);
    assert.equal(existsSync(join(outDir, 'index.html')), true);
    assert.equal(existsSync(join(outDir, 'preview-config.json')), true);
    assert.equal(existsSync(join(outDir, 'registry.json')), true);
    assert.equal(existsSync(join(outDir, 'demo-summary.json')), true);
    assert.equal(existsSync(join(outDir, 'sites/site-multi-page-fieldnote/blog/paper-notes/index.html')), true);
    assert.equal(existsSync(join(outDir, 'modules/hero.slider/signal/index.html')), true);
    const summary = JSON.parse(readFileSync(join(outDir, 'demo-summary.json'), 'utf8'));
    assert.equal(summary.schema, ws20.WS20_DEMO_SCHEMA);
    assert.equal(summary.ok, true);
    assert.equal(summary.checks.deterministic, true);
    assert.equal(summary.checks.noPaidOrLiveServices, true);
    const repeat = spawnSync(process.execPath, [DEMO, '--out', outDir], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
    assert.equal(repeat.status, 1);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
