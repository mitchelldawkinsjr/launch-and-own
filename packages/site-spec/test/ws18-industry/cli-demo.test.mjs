// WS18 CLI and runnable demo tests (M4 hub #313): catalog, validate, build,
// refusal paths, secret redaction, editable spec build output and the offline
// four-demo run.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws18 from '../../src/ws18-industry/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CLI = join(ROOT, 'packages/site-spec/src/ws18-industry/cli.mjs');
const DEMO = join(ROOT, 'packages/site-spec/src/ws18-industry/demo.mjs');
const FIXTURE_DIR = join(ROOT, 'packages/site-spec/src/ws18-industry/fixtures');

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

test('WS18 CLI catalog is deterministic and lists four presets sharing the 35-variant catalog', () => {
  const first = parseOk(runCli(['catalog']));
  const second = parseOk(runCli(['catalog']));
  assert.equal(first.schema, ws18.WS18_CLI_SCHEMA);
  assert.equal(first.version, ws18.WS18_CLI_VERSION);
  assert.equal(first.command, 'catalog');
  assert.equal(first.ok, true);
  assert.equal(first.catalog.industryCount, 4);
  assert.deepEqual(first.catalog.industryIds, ws18.WS18_INDUSTRY_IDS);
  assert.equal(first.catalog.sharedCatalog.variantCount, 35);
  assert.equal(JSON.stringify(first), JSON.stringify(second));
});

test('WS18 CLI validate accepts edited specs and returns structured refusals without leaking secrets', () => {
  const fixture = join(FIXTURE_DIR, 'industry-nonprofit.json');
  const valid = parseOk(runCli([
    'validate',
    '--input', fixture,
    '--scope', 'site:ws18-nonprofit',
    '--origin', 'https://lantern-square.example'
  ]));
  assert.equal(valid.ok, true);
  assert.equal(valid.summary.industry, 'nonprofit');
  assert.equal(valid.summary.layout, 'single-page');
  assert.equal(valid.summary.contrastPasses, true);
  assert.equal(valid.summary.instancePlanBuilt, true);
  assert.equal(valid.summary.dependencySummary.missingCount, 0);
  assert.equal(valid.summary.variantCount, 11);

  const noScope = parseOk(runCli(['validate', '--input', fixture]));
  assert.equal(noScope.ok, true);
  assert.equal(noScope.scopeProvided, false);
  assert.equal(noScope.summary.instancePlanBuilt, false);

  const directory = mkdtempSync(join(tmpdir(), 'ws18-cli-'));
  try {
    const spec = JSON.parse(readFileSync(fixture, 'utf8'));
    spec.modules.splice(2, 0, { id: 'unknown.variant' });
    const badPath = join(directory, 'bad-module.json');
    writeFileSync(badPath, JSON.stringify(spec));
    const bad = runCli(['validate', '--input', badPath, '--scope', 'site:ws18-bad']);
    assert.equal(bad.status, 1);
    const badParsed = JSON.parse(bad.stdout);
    assert.equal(badParsed.ok, false);
    assert.ok(badParsed.errors.some(entry => entry.code === 'unknown_module_id'));
    assert.match(badParsed.formattedErrors, /unknown_module_id/);

    const secretSpec = JSON.parse(readFileSync(fixture, 'utf8'));
    const secret = 'ghp_' + 'q'.repeat(36);
    secretSpec.name = secret;
    const secretPath = join(directory, 'secret.json');
    writeFileSync(secretPath, JSON.stringify(secretSpec));
    const secretResult = runCli(['validate', '--input', secretPath, '--scope', 'site:ws18-secret']);
    assert.equal(secretResult.status, 1);
    assert.equal(secretResult.stdout.includes(secret), false);
    assert.equal(secretResult.stderr.includes(secret), false);
    assert.ok(JSON.parse(secretResult.stdout).errors.some(entry => entry.code === 'secret_detected'));

    const brokenPath = join(directory, 'broken.json');
    writeFileSync(brokenPath, '{ not json');
    const broken = runCli(['validate', '--input', brokenPath]);
    assert.equal(broken.status, 1);
    assert.equal(JSON.parse(broken.stdout).code, 'cli_error');

    const unknown = runCli(['bogus']);
    assert.equal(unknown.status, 1);
    assert.equal(JSON.parse(unknown.stdout).error, 'Unknown command');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('WS18 CLI build writes static pages, SEO files, export manifest and editable spec to a new directory only', () => {
  const fixture = join(FIXTURE_DIR, 'industry-home-services.json');
  const directory = mkdtempSync(join(tmpdir(), 'ws18-build-'));
  try {
    const outDir = join(directory, 'site');
    const built = parseOk(runCli([
      'build',
      '--input', fixture,
      '--out', outDir,
      '--scope', 'site:ws18-home-services',
      '--origin', 'https://copper-latch.example'
    ]));
    assert.equal(built.command, 'build');
    assert.equal(built.ok, true);
    assert.equal(built.writtenTo, outDir);
    assert.equal(built.summary.industry, 'home-services');
    assert.equal(built.summary.pageCount, 4);
    assert.equal(built.assetRights.licensedCount > 0, true);
    assert.equal(existsSync(join(outDir, 'index.html')), true);
    assert.equal(existsSync(join(outDir, 'about/index.html')), true);
    assert.equal(existsSync(join(outDir, 'services/index.html')), true);
    assert.equal(existsSync(join(outDir, 'contact/index.html')), true);
    assert.equal(existsSync(join(outDir, 'sitemap.xml')), true);
    assert.equal(existsSync(join(outDir, 'robots.txt')), true);
    assert.equal(existsSync(join(outDir, 'design-export.json')), true);
    assert.equal(existsSync(join(outDir, 'site-spec.json')), true);
    const html = readFileSync(join(outDir, 'index.html'), 'utf8');
    assert.match(html, /aria-label="Main navigation"/);
    assert.match(html, /class="lo-cta/);
    assert.equal(html.includes('site:ws18-home-services'), false);
    const savedSpec = JSON.parse(readFileSync(join(outDir, 'site-spec.json'), 'utf8'));
    assert.equal(savedSpec.industry, 'home-services');
    const manifest = JSON.parse(readFileSync(join(outDir, 'design-export.json'), 'utf8'));
    assert.equal(ws18.validateWs18ExportManifest(manifest, {
      spec: savedSpec,
      pages: built.files.filter(file => file.kind === 'page').map(file => ({
        path: file.path,
        html: readFileSync(join(outDir, file.localPath), 'utf8')
      }))
    }).ok, true);

    const existing = runCli([
      'build', '--input', fixture, '--out', outDir,
      '--scope', 'site:ws18-home-services'
    ]);
    assert.equal(existing.status, 1);
    assert.match(JSON.parse(existing.stdout).message, /already exists/i);

    const invalidSpec = JSON.parse(readFileSync(fixture, 'utf8'));
    invalidSpec.branding.accent = '#f0f0f0';
    invalidSpec.branding.accentForeground = '#ffffff';
    invalidSpec.branding.focusRing = '#ffffff';
    const invalidPath = join(directory, 'invalid.json');
    writeFileSync(invalidPath, JSON.stringify(invalidSpec));
    const invalidOut = join(directory, 'invalid-out');
    const refused = runCli([
      'build', '--input', invalidPath, '--out', invalidOut,
      '--scope', 'site:ws18-invalid'
    ]);
    assert.equal(refused.status, 1);
    assert.equal(existsSync(invalidOut), false);
    assert.ok(JSON.parse(refused.stdout).errors.some(entry => entry.code === 'branding_contrast_failed'));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('WS18 offline demo validates and composes all four demos with 35/35 catalog coverage and writes new output only', () => {
  const result = spawnSync(process.execPath, [DEMO], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 60000
  });
  assert.equal(result.status, 0, result.stderr + '\n' + result.stdout);
  assert.match(result.stdout, /launch-and-own\/ws18-demo v1/);
  assert.match(result.stdout, /catalogCoverage: 35\/35/);
  assert.match(result.stdout, /checks: nonprofit=ok home-services=ok wellness-creator=ok professional-services=ok/);
  assert.match(result.stdout, /overall: ok=true/);
  const industryLines = result.stdout.split('\n').filter(line => line.startsWith('industry: '));
  assert.equal(industryLines.length, 4);
  assert.equal(industryLines.every(line => line.endsWith('ok=true')), true);
  assert.ok(industryLines.some(line => line.includes('nonprofit') && line.includes('layout=single-page') && line.includes('licensed= 2')));
  assert.ok(industryLines.some(line => line.includes('home-services') && line.includes('layout=multi-page')));
  assert.ok(industryLines.some(line => line.includes('wellness-creator') && line.includes('layout=multi-page')));
  assert.ok(industryLines.some(line => line.includes('professional-services') && line.includes('layout=multi-page')));

  const directory = mkdtempSync(join(tmpdir(), 'ws18-demo-'));
  try {
    const outDir = join(directory, 'out');
    const wrote = spawnSync(process.execPath, [DEMO, '--out', outDir], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 60000
    });
    assert.equal(wrote.status, 0, wrote.stderr + '\n' + wrote.stdout);
    assert.equal(existsSync(join(outDir, 'demo-summary.json')), true);
    assert.equal(existsSync(join(outDir, 'asset-licenses.json')), true);
    for (const preset of ws18.WS18_INDUSTRY_PRESETS) {
      const siteDir = join(outDir, preset.id);
      assert.equal(existsSync(join(siteDir, 'index.html')), true);
      assert.equal(existsSync(join(siteDir, 'design-export.json')), true);
      assert.equal(existsSync(join(siteDir, 'site-spec.json')), true);
    }
    const summary = JSON.parse(readFileSync(join(outDir, 'demo-summary.json'), 'utf8'));
    assert.equal(summary.schema, ws18.WS18_DEMO_SCHEMA);
    assert.equal(summary.ok, true);
    assert.equal(summary.catalogCoverage.covered, 35);
    assert.equal(summary.catalogCoverage.total, 35);
    assert.deepEqual(summary.catalogCoverage.missing, []);
    assert.equal(summary.industries.length, 4);
    for (const industry of summary.industries) {
      assert.equal(industry.ok, true, industry.id + ' demo must pass all checks');
      assert.equal(industry.checks.responsiveNavigation, true);
      assert.equal(industry.checks.accessiblePrimaryCta, true);
      assert.equal(industry.checks.fictionalDemoData, true);
      assert.equal(industry.checks.licensedAssets, true);
      assert.equal(industry.checks.contrastPasses, true);
      assert.equal(industry.checks.deterministic, true);
      assert.equal(industry.pages.every(page => page.withinLimit && page.oneH1), true);
    }
    const licenses = JSON.parse(readFileSync(join(outDir, 'asset-licenses.json'), 'utf8'));
    assert.equal(licenses.schema, 'launch-and-own/ws18-demo-asset-licenses');
    assert.equal(licenses.items.some(item => item.rights === 'licensed'), true);
    for (const id of ws18.WS18_INDUSTRY_IDS) {
      assert.ok(licenses.items.some(item => item.industry === id && item.rights === 'licensed'), id + ' needs licensed asset metadata');
    }

    const existing = spawnSync(process.execPath, [DEMO, '--out', outDir], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 60000
    });
    assert.equal(existing.status, 1);
    assert.match(existing.stderr, /EEXIST|exist/i);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
