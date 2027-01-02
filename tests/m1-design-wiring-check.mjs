// M1 design-cleanup wiring verification (hub #433, work thread #439).
//
// Keeps the four M1 design-cleanup streams (WS33-WS36) and the workstream E
// acceptance harness linked from the shared files that make them real: the
// existing zero-install site-spec CI job, the existing Playwright browser
// workflow, the root `tests/*-check.mjs` npm test glob, and the repository and
// package indexes. It proves the milestone stays offline and non-production:
// no source slice, package export/script, Worker route or import, Wrangler
// key/binding/route value change, D1 migration, runtime dependency or npm
// workspace, duplicate package, release-matrix change, provider call or
// deployment is added. Existing bindings and configuration values stay
// unchanged except for the approved WS36 shared-stylesheet checks already
// implemented and exercised by that stream's suite.
//
// It does not call a provider and does not change runtime behavior.
//
// Run: node --test tests/m1-design-wiring-check.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as packageEntry from '../packages/site-spec/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFileSync(join(ROOT, path), 'utf8');
const json = path => JSON.parse(read(path));

const HUB = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/433';
const WORK_THREAD = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/439';
const WIRING_DOC = 'docs/M1_DESIGN_WIRING.md';
const WIRING_CHECK = 'tests/m1-design-wiring-check.mjs';

const STREAMS = [
  {
    id: 'WS33',
    slice: 'ws33-remove',
    testDir: 'packages/site-spec/test/ws33-remove',
    testFile: 'packages/site-spec/test/ws33-remove/renderer-captions.test.mjs',
    testGlob: 'packages/site-spec/test/ws33-remove/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws33-remove/*.test.mjs',
    browserSpec: null
  },
  {
    id: 'WS34',
    slice: 'ws34-give',
    testDir: 'packages/site-spec/test/ws34-give',
    testFile: 'packages/site-spec/test/ws34-give/layout-rules.test.mjs',
    testGlob: 'packages/site-spec/test/ws34-give/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws34-give/*.test.mjs',
    browserSpec: 'tests/ws34-give/alignment.spec.mjs'
  },
  {
    id: 'WS35',
    slice: 'ws35-use',
    testDir: 'packages/site-spec/test/ws35-use',
    testFile: 'packages/site-spec/test/ws35-use/menu-slider.test.mjs',
    testGlob: 'packages/site-spec/test/ws35-use/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws35-use/*.test.mjs',
    browserSpec: 'tests/ws35-use/menu-slider.spec.mjs'
  },
  {
    id: 'WS36',
    slice: 'ws36-move',
    testDir: 'packages/site-spec/test/ws36-move',
    testFile: 'packages/site-spec/test/ws36-move/stylesheet.test.mjs',
    testGlob: 'packages/site-spec/test/ws36-move/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws36-move/*.test.mjs',
    browserSpec: 'tests/ws36-move/shared-stylesheet.spec.mjs'
  }
];

const ACCEPTANCE_PATHS = [
  'tests/m1-acceptance/README.md',
  'tests/m1-acceptance/fixtures.mjs',
  'tests/m1-acceptance.test.mjs',
  'tests/m1-acceptance-check.mjs',
  'tests/m1-acceptance/browser.spec.mjs',
  'tests/m1-acceptance/evaluators.spec.mjs'
];

const SHARED_DOCS = ['README.md', 'AGENTS.md', 'docs/README.md'];
const PACKAGE_DOCS = [
  'packages/site-spec/README.md',
  'packages/site-spec/src/README.md',
  'packages/site-spec/test/README.md'
];

const REUSED_PATHS = [
  'packages/site-spec/src/index.mjs',
  'packages/site-spec/index.mjs',
  'packages/site-spec/package.json',
  'packages/site-spec/config.mjs',
  'packages/site-spec/src/router.mjs',
  'packages/site-spec/start.mjs',
  'packages/site-spec/test/scaffold/skeleton.test.mjs',
  'packages/site-spec/design-system/README.md',
  'packages/site-spec/design-system/styles.mjs',
  'packages/site-spec/design-system/primitives.mjs',
  'packages/site-spec/src/ws6-implement/renderers.mjs',
  'packages/site-spec/src/ws7-implement/renderers.mjs',
  'packages/site-spec/src/ws12-shell/renderers.mjs',
  'packages/site-spec/src/ws13-service/renderers.mjs',
  'packages/site-spec/src/ws19-multi/renderers.mjs',
  'packages/site-spec/src/ws6-implement/local-assets.mjs',
  'packages/site-spec/src/ws6-implement/compose.mjs',
  'packages/site-spec/src/ws19-multi/compose.mjs',
  'packages/site-spec/src/ws20-local/validation.mjs',
  'packages/site-spec/src/ws20-local/cli.mjs',
  'packages/site-spec/src/ws20-local/fixtures/registry.ws20.json',
  'packages/site-spec/src/ws23-verify/contract.js',
  'packages/site-spec/src/ws26-deterministic/exporter.js',
  'packages/site-spec/src/ws27-standalone/validate.js',
  'src/ws3-define/safety.mjs',
  'src/ws3-define/render-contract.mjs',
  'src/ws1-read/index.mjs',
  'src/ws2-define/index.mjs',
  'src/ws3-define/index.mjs',
  'onboarding/worker.mjs',
  'onboarding/wrangler.jsonc',
  'onboarding/migrations',
  'distribution/release-matrix.json',
  'package.json',
  'package-lock.json',
  '.github/workflows/test.yml',
  '.github/workflows/onboarding-browser.yml',
  'playwright.config.mjs',
  'site/render-site.mjs',
  'site/render-site-bundle.mjs',
  'scripts/export-preview.mjs',
  'scripts/serve-preview.mjs',
  'docs/M0_DEFINE_WIRING.md',
  'docs/M2_ENGINE_WIRING.md',
  'docs/M3_CATALOG_WIRING.md',
  'docs/M4_WEBSITE_WIRING.md',
  'docs/M5_WEBSITE_WIRING.md',
  'docs/M6_WEBSITE_WIRING.md',
  'docs/contracts/WS4-DESIGN-SYSTEM.md'
];

const EXISTING_MIGRATIONS = [
  '0001_initial.sql',
  '0002_token_rotation.sql',
  '0003_launch_receipts.sql',
  '0004_launch_jobs.sql',
  '0005_option_approvals.sql',
  '0006_option_executions.sql',
  '0007_option_kinds_analytics_previews.sql',
  '0008_forms_cost_privacy_approvals.sql',
  '0009_option_kinds_seo_redirects.sql',
  '0010_forms_provisioning_receipts.sql',
  '0011_cloudflare_pages_access.sql',
  '0012_imported_edit_approvals.sql',
  '0013_forms_worker_receipts.sql',
  '0014_forms_incremental_consent.sql',
  '0015_assistant_bootstrap.sql',
  '0016_assistant_manifest_handoff.sql',
  '0017_assistant_access_automation.sql'
];

const PRODUCTION_FILES = [
  'onboarding/worker.mjs',
  'site/render-site.mjs',
  'site/render-site-bundle.mjs',
  'scripts/export-preview.mjs',
  'scripts/serve-preview.mjs',
  'pipeline/provision-site.mjs',
  'pipeline/verify-site.mjs'
];

const FORBIDDEN_PACKAGE_PATHS = [
  'packages/design-system',
  'packages/site-engine',
  'src/design-renderer'
];

const pkg = json('package.json');
const packageManifest = json('packages/site-spec/package.json');
const worker = read('onboarding/worker.mjs');
const wrangler = json('onboarding/wrangler.jsonc');
const flow = read('.github/workflows/test.yml');
const browserFlow = read('.github/workflows/onboarding-browser.yml');
const playwrightConfig = read('playwright.config.mjs');
const migrations = readdirSync(join(ROOT, 'onboarding/migrations')).sort();
const matrix = json('distribution/release-matrix.json');

function markdownLinks(doc) {
  const text = read(doc);
  return [...text.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map(match => match[1]);
}

function resolveDocLinks(doc) {
  const resolved = new Map();
  const broken = [];
  for (const target of markdownLinks(doc)) {
    if (/^(?:https?:|mailto:|#)/.test(target)) continue;
    const [clean] = target.split('#');
    if (!clean) continue;
    const absolute = resolve(ROOT, dirname(doc), decodeURIComponent(clean));
    if (!existsSync(absolute)) {
      broken.push(target);
      continue;
    }
    resolved.set(relative(ROOT, absolute).split(sep).join('/'), target);
  }
  return { resolved, broken };
}

function assertDocLinks(doc, requiredPaths = []) {
  const { resolved, broken } = resolveDocLinks(doc);
  assert.deepEqual(broken, [], `${doc} has broken relative links`);
  for (const required of requiredPaths) {
    assert.ok(resolved.has(required), `${doc} must link ${required}`);
  }
}

function jobBlock(name) {
  const marker = `\n  ${name}:\n`;
  const start = flow.indexOf(marker);
  assert.ok(start >= 0, `workflow must contain the ${name} job`);
  const rest = flow.slice(start + marker.length);
  const next = rest.search(/\n  [a-zA-Z0-9_-]+:\n/);
  return next >= 0 ? rest.slice(0, next) : rest;
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'vendor', '.wrangler', 'dist', 'coverage', '.seos']);
const WORKER_GRAPH_ROOTS = ['src', 'onboarding', 'pipeline', 'imported', 'assistant', 'site', 'integration'];
const CLEANUP_FORBIDDEN_PREFIXES = [
  'packages/site-spec/',
  'tests/m1-acceptance/',
  ...STREAMS.map(stream => stream.testDir + '/')
];
const CLEANUP_FORBIDDEN_TOKENS = [
  ...STREAMS.map(stream => stream.slice),
  ...STREAMS.map(stream => stream.id.toLowerCase()),
  'm1-design-wiring'
];

function sourceIndex() {
  const byPath = new Map();
  function walk(directory) {
    let entries;
    try {
      entries = readdirSync(join(ROOT, directory), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const rel = directory + '/' + entry.name;
      if (entry.isDirectory()) {
        walk(rel);
        continue;
      }
      if (!/\.(?:mjs|js|jsonc|json)$/.test(entry.name)) continue;
      byPath.set(rel, read(rel));
    }
  }
  for (const directory of WORKER_GRAPH_ROOTS) walk(directory);
  return byPath;
}

function specifiersOf(text) {
  const found = new Set();
  for (const match of text.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) found.add(match[1]);
  for (const match of text.matchAll(/\bimport\s+['"]([^'"]+)['"]/g)) found.add(match[1]);
  for (const match of text.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) found.add(match[1]);
  return [...found];
}

function resolveFrom(fromPath, specifier) {
  const parts = fromPath.split('/').slice(0, -1);
  for (const part of specifier.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

function walkWorkerGraph({ byPath = sourceIndex(), overrides = new Map() } = {}) {
  const visited = new Set();
  const queue = ['onboarding/worker.mjs'];
  const offending = [];
  const unresolved = [];

  while (queue.length > 0) {
    const current = queue.shift();
    if (visited.has(current)) continue;
    visited.add(current);

    const text = overrides.get(current) ?? byPath.get(current);
    if (text === undefined) {
      unresolved.push(current);
      continue;
    }

    for (const specifier of specifiersOf(text)) {
      if (!specifier.startsWith('.')) continue;
      const resolved = resolveFrom(current, specifier);
      if (CLEANUP_FORBIDDEN_PREFIXES.some(prefix => resolved === prefix || resolved.startsWith(prefix))) {
        offending.push(resolved);
        continue;
      }
      if (byPath.has(resolved)) {
        if (!visited.has(resolved)) queue.push(resolved);
      } else {
        unresolved.push(resolved);
      }
    }
  }

  return {
    visited: [...visited],
    offending: [...new Set(offending)].sort(),
    unresolved: [...new Set(unresolved)].sort()
  };
}

test('existing CI entry points run every M1 cleanup suite, browser spec, acceptance harness and wiring guard', () => {
  const productJob = jobBlock('test');
  assert.match(productJob, /-\s*run:\s*npm test\b/, 'product CI must run root npm test');
  assert.match(productJob, /-\s*run:\s*npm run qa:distribution\b/, 'product CI must keep the distribution release gates');
  assert.match(productJob, /-\s*run:\s*npm run preflight:onboarding\b/, 'product CI must keep the onboarding preflight');
  assert.match(productJob, /-\s*run:\s*node --check onboarding\/worker\.mjs\b/, 'product CI must keep the Worker syntax check');

  const siteSpecJob = jobBlock('site-spec');
  assert.match(siteSpecJob, /working-directory:\s*packages\/site-spec/);
  assert.match(siteSpecJob, /-\s*run:\s*npm start\b/);
  assert.match(siteSpecJob, /-\s*run:\s*npm test\b/);
  assert.doesNotMatch(siteSpecJob, /\bnpm\s+(?:ci|install)\b/, 'site-spec CI must stay zero-install');
  assert.equal(packageManifest.scripts.test, 'node --test',
    'site-spec npm test must keep the node --test auto-discovery command');
  assert.equal(packageManifest.scripts.start, 'node ./start.mjs');

  assert.match(browserFlow, /-\s*run:\s*npm run test:browser\b/,
    'the existing browser workflow must keep running npm run test:browser');
  assert.match(playwrightConfig, /testDir:\s*'\.\/tests'/,
    'the Playwright config must keep scanning tests/ for M1 cleanup browser specs');

  const testTokens = pkg.scripts.test.split(/\s+/);
  assert.equal(testTokens.filter(token => token === 'tests/*-check.mjs').length, 1,
    'the existing tests/*-check.mjs glob must stay in root package.json test exactly once');
  assert.ok(!testTokens.includes(WIRING_CHECK),
    'the wiring guard is discovered by tests/*-check.mjs and must not be listed explicitly');
  assert.ok(!testTokens.includes('tests/m1-acceptance.test.mjs'),
    'the acceptance Node suite is spawned by tests/m1-acceptance-check.mjs, not duplicated in root test');
  assert.match(pkg.scripts.test, /node --test\b/);
  assert.equal(pkg.scripts['qa:distribution'], 'node distribution/release-gates.mjs');
  assert.equal(pkg.scripts['preflight:onboarding'], 'node onboarding/validate-config.mjs');
  assert.ok(existsSync(join(ROOT, WIRING_CHECK)) && read(WIRING_CHECK).includes('test('));

  const acceptanceCheck = read('tests/m1-acceptance-check.mjs');
  assert.match(acceptanceCheck, /spawnSync\(/);
  assert.ok(acceptanceCheck.includes("'tests/m1-acceptance.test.mjs'"),
    'the acceptance check must spawn the AC-001/AC-002 Node suite');
  assert.equal(read('tests/m1-acceptance.test.mjs').match(/test\.skip\(/g)?.length, 1,
    'AC-002 stays skipped in the harness-covered Node suite because CI runs site-spec directly');
  assert.match(read('tests/m1-acceptance.test.mjs'), /test\('AC-001:/,
    'AC-001 must run unskipped in the acceptance Node suite');
  assert.doesNotMatch(read('tests/m1-acceptance/browser.spec.mjs'), /test\.skip\(/,
    'the AC-001 browser spec must stay enabled');

  for (const stream of STREAMS) {
    assert.ok(existsSync(join(ROOT, stream.testDir)), `${stream.testDir} must exist`);
    assert.ok(statSync(join(ROOT, stream.testDir)).isDirectory());
    assert.ok(existsSync(join(ROOT, stream.testFile)), `${stream.testFile} must exist`);
    const files = readdirSync(join(ROOT, stream.testDir)).filter(name => name.endsWith('.test.mjs'));
    assert.ok(files.length > 0, `${stream.testDir} must contain at least one .test.mjs`);
    assert.equal(stream.testGlob, stream.testDir + '/*.test.mjs');
    if (stream.browserSpec) {
      assert.ok(existsSync(join(ROOT, stream.browserSpec)), `${stream.browserSpec} must exist`);
      assert.match(stream.browserSpec, /^tests\/.+\.spec\.mjs$/);
      assert.match(playwrightConfig, /testDir:\s*'\.\/tests'/);
    }
  }
  for (const path of ACCEPTANCE_PATHS) {
    assert.ok(existsSync(join(ROOT, path)), `${path} must exist`);
  }
  assert.match(read('tests/m1-acceptance/browser.spec.mjs'), /M1_ACCEPTANCE_VIEWPORTS/);
  assert.ok(read('tests/m1-acceptance/fixtures.mjs').includes('375') &&
    read('tests/m1-acceptance/fixtures.mjs').includes('768') &&
    read('tests/m1-acceptance/fixtures.mjs').includes('1440'),
  'acceptance fixtures must cover the 375/768/1440 viewports');
});

test('M1 cleanup adds no source slice, package export/script or package manifest change; existing entries and router stay unchanged', () => {
  assert.equal(packageManifest.private, true);
  assert.equal(packageManifest.type, 'module');
  assert.equal(packageManifest.engines.node, '>=22.5.0');
  assert.equal(Object.hasOwn(packageManifest, 'dependencies'), false);
  assert.equal(Object.hasOwn(packageManifest, 'devDependencies'), false);
  assert.equal(Object.hasOwn(packageManifest, 'workspaces'), false);
  for (const stream of STREAMS) {
    assert.equal(Object.hasOwn(packageManifest.exports, './' + stream.id.toLowerCase()), false,
      `${stream.id} adds no package export; it edits existing modules`);
    assert.equal(Object.hasOwn(packageManifest.scripts, stream.id.toLowerCase()), false,
      `${stream.id} adds no CLI script`);
    assert.equal(existsSync(join(ROOT, 'packages/site-spec/src', stream.slice)), false,
      `packages/site-spec/src/${stream.slice} must not be fabricated for the cleanup stream`);
  }
  for (const [name, target] of Object.entries(packageManifest.exports)) {
    const resolved = resolve(ROOT, 'packages/site-spec', target);
    assert.ok(existsSync(resolved), `package export ${name} must resolve: ${target}`);
  }
  for (const [name, command] of Object.entries(packageManifest.scripts)) {
    const match = /^node\s+(\.\/\S+)$/.exec(command);
    if (!match) continue;
    assert.ok(existsSync(resolve(ROOT, 'packages/site-spec', match[1])),
      `package script ${name} must resolve: ${command}`);
  }

  assert.equal(typeof packageEntry.createDesignSystem, 'function');
  assert.equal(typeof packageEntry.composeWs20Preview, 'function');
  assert.equal(typeof packageEntry.composeWs19Site, 'function');
  assert.equal(typeof packageEntry.validateSiteSpec, 'function');
  assert.deepEqual(packageEntry.router.listAreas(), [],
    'the package router must stay empty with no routed mounts');
  assert.deepEqual(packageEntry.PACKAGE_CONFIG.areas, []);
  const sourceIndexFile = read('packages/site-spec/src/index.mjs');
  for (const stream of STREAMS) {
    assert.ok(!sourceIndexFile.includes(stream.slice),
      `packages/site-spec/src/index.mjs must not add a re-export for ${stream.slice}`);
  }
});

test('the shared indexes link every M1 cleanup stream, test suite, browser spec, acceptance harness, wiring record and wiring check', () => {
  for (const doc of SHARED_DOCS) {
    const text = read(doc);
    assert.ok(text.includes(HUB), `${doc} must link the #433 hub`);
    assert.ok(text.includes(WORK_THREAD), `${doc} must link work thread #439`);
    assert.ok(text.includes('M1_DESIGN_WIRING.md'), `${doc} must link the M1 design-cleanup wiring record`);
    assert.ok(text.includes('m1-design-wiring-check.mjs'), `${doc} must link the M1 design-cleanup wiring check`);
    assert.ok(text.includes('packages/site-spec'), `${doc} must link the site-spec package`);
    assert.ok(text.includes('tests/m1-acceptance'), `${doc} must link the M1 acceptance harness`);
    for (const stream of STREAMS) {
      assert.ok(text.includes(stream.id), `${doc} must name ${stream.id}`);
      assert.ok(text.includes(stream.testDir), `${doc} must reference ${stream.testDir}`);
      if (stream.browserSpec) {
        assert.ok(text.includes(stream.browserSpec), `${doc} must reference ${stream.browserSpec}`);
      }
    }
    assertDocLinks(doc, [
      WIRING_DOC,
      WIRING_CHECK,
      'packages/site-spec/README.md',
      'tests/m1-acceptance/README.md',
      ...STREAMS.flatMap(stream => [
        stream.testDir,
        ...(stream.browserSpec ? [stream.browserSpec] : [])
      ])
    ]);
  }

  const docsIndex = read('docs/README.md');
  for (const stream of STREAMS) {
    assert.ok(docsIndex.includes(stream.docCommand),
      `docs/README.md must give the ${stream.id} verification command`);
  }
  assert.ok(docsIndex.includes('M1_DESIGN_WIRING.md'));
  assert.ok(docsIndex.includes('m1-design-wiring-check.mjs'));
  assert.ok(docsIndex.includes('npx playwright test tests/m1-acceptance/browser.spec.mjs'));

  for (const doc of [WIRING_DOC, 'packages/site-spec/README.md', ...PACKAGE_DOCS]) {
    assertDocLinks(doc);
  }
  for (const doc of PACKAGE_DOCS) {
    const text = read(doc);
    assert.ok(text.includes('M1_DESIGN_WIRING.md'), `${doc} must link the M1 design-cleanup wiring record`);
    assert.ok(text.includes('m1-design-wiring-check.mjs'), `${doc} must link the wiring check`);
    for (const stream of STREAMS) {
      assert.ok(text.includes(stream.slice), `${doc} must reference ${stream.slice}`);
    }
  }
});

test('the wiring record maps index, router, app config and migration surfaces and records non-applicable surfaces', () => {
  const doc = read(WIRING_DOC);
  assert.ok(doc.includes(HUB), 'wiring record must link the #433 hub');
  assert.ok(doc.includes(WORK_THREAD), 'wiring record must link work thread #439');
  assert.ok(doc.includes('M1_DESIGN_WIRING.md'), 'wiring record must name itself');

  const requiredLinks = [
    WIRING_CHECK,
    ...ACCEPTANCE_PATHS,
    ...STREAMS.flatMap(stream => [
      stream.testDir,
      stream.testFile,
      ...(stream.browserSpec ? [stream.browserSpec] : [])
    ]),
    ...REUSED_PATHS
  ];
  assertDocLinks(WIRING_DOC, requiredLinks);

  for (const stream of STREAMS) {
    assert.ok(doc.includes(stream.id), `wiring record must name ${stream.id}`);
    assert.ok(doc.includes(stream.docCommand), `wiring record must give ${stream.docCommand}`);
    const mapRow = doc.split('\n')
      .filter(line => line.startsWith(`| ${stream.id} `))
      .find(line => line.includes('Added: none'));
    assert.ok(mapRow,
      `wiring record must have a map row for ${stream.id} recording non-applicable surfaces as Added: none`);
    assert.ok(mapRow.includes('Router') || mapRow.includes('router') || mapRow.includes('src/router.mjs'),
      `${stream.id} map row must identify the reused/unchanged router surface`);
  }

  for (const surface of [
    'Index',
    'Router',
    'App config',
    'Migration',
    'Existing files that need no edits',
    'Surfaces that do not apply',
    'npm workspaces',
    'packages/design-system',
    'packages/site-engine',
    'src/design-renderer',
    'AC-001',
    'AC-002',
    '375',
    '768',
    '1440',
    'fresh owner approval',
    'offline',
    'loopback',
    'release-matrix'
  ]) {
    assert.ok(doc.includes(surface), `wiring record must document ${surface}`);
  }
  for (const path of [...REUSED_PATHS, ...ACCEPTANCE_PATHS]) {
    assert.ok(existsSync(join(ROOT, path)), `existing wired/reused path ${path} must still exist`);
  }
});

test('existing bindings, configuration values, migrations, release matrix and production isolation stay unchanged', () => {
  assert.equal(wrangler.name, 'launch-and-own-onboarding-beta');
  assert.equal(wrangler.main, 'worker.mjs');
  assert.equal(wrangler.compatibility_date, '2026-11-21');
  assert.deepEqual(wrangler.routes, [{ pattern: 'onboard.360web.cloud', custom_domain: true }]);
  assert.equal(wrangler.assets.directory, '../vendor/launch-and-own-site-editor');
  assert.equal(wrangler.assets.binding, 'ASSETS');
  assert.deepEqual(
    wrangler.d1_databases.map(database => ({
      binding: database.binding,
      database_name: database.database_name,
      database_id: database.database_id,
      migrations_dir: database.migrations_dir
    })),
    [{
      binding: 'DB',
      database_name: 'launch-and-own-onboarding-beta',
      database_id: 'b89fb8aa-67a2-49fa-b48c-584e305b5bb2',
      migrations_dir: 'migrations'
    }]
  );
  assert.deepEqual(wrangler.r2_buckets.map(bucket => bucket.binding), ['ZIP_ARTIFACTS']);
  assert.deepEqual(wrangler.analytics_engine_datasets.map(dataset => dataset.binding), ['FUNNEL']);
  assert.equal(wrangler.vars.ONBOARDING_ORIGIN, 'https://onboard.360web.cloud');
  assert.equal(wrangler.vars.BRIDGE_ORIGIN, 'https://mcp.360web.cloud');
  assert.equal(wrangler.vars.OPTION_FORMS_ENABLED, 'true');
  assert.equal(wrangler.vars.OPTION_ASSISTANT_BOOTSTRAP_ENABLED, 'true');
  const cleanupWranglerVars = Object.keys(wrangler.vars).filter(name =>
    /^(?:M1|WS3[3-6]|CLEANUP|DESIGN_CLEANUP|SHARED_STYLESHEET|SITE_CSS|MENU_NAV|LAYOUT|SITE_SPEC|SITE-SPEC|RENDERER|PACKAGE)/i.test(name));
  assert.deepEqual(cleanupWranglerVars, [], 'M1 cleanup wiring must add no Wrangler key, flag or binding');

  assert.deepEqual(migrations, [...EXISTING_MIGRATIONS].sort(),
    'M1 cleanup wiring must add or remove no onboarding D1 migration');

  assert.deepEqual(Object.keys(matrix.surfaces).sort(), [
    'browser_manual',
    'browser_zip',
    'chatgpt_connector',
    'claude_plugin',
    'customer_owned_assistant',
    'portable_skill',
    'shared_mcp_api',
    'site_updates'
  ], 'M1 cleanup wiring must add no release-matrix surface');
  assert.equal(matrix.surfaces.browser_manual.access, 'hosted_beta');
  assert.equal(matrix.surfaces.browser_zip.access, 'hosted_beta');
  assert.equal(matrix.surfaces.site_updates.access, 'hosted_beta');
  assert.equal(matrix.surfaces.customer_owned_assistant.access, 'not_available');

  assert.equal(Object.hasOwn(pkg, 'workspaces'), false);
  assert.equal(Object.hasOwn(pkg, 'dependencies'), false);
  assert.deepEqual(Object.keys(pkg.devDependencies).sort(),
    ['@axe-core/playwright', '@playwright/test', 'playwright']);
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.private, true);

  const lock = json('package-lock.json');
  assert.equal(lock.name, pkg.name);
  assert.equal(lock.version, pkg.version);
  assert.deepEqual(Object.keys(lock.packages).sort(), [
    '',
    'node_modules/@axe-core/playwright',
    'node_modules/@playwright/test',
    'node_modules/axe-core',
    'node_modules/playwright',
    'node_modules/playwright-core'
  ]);

  for (const path of FORBIDDEN_PACKAGE_PATHS) {
    assert.equal(existsSync(join(ROOT, path)), false, `${path} must remain absent`);
  }
  assert.ok(existsSync(join(ROOT, 'packages/site-spec/design-system/README.md')));
  assert.ok(existsSync(join(ROOT, 'packages/site-spec/src/ws20-local/fixtures/registry.ws20.json')));
  assert.ok(read('src/ws3-define/render-contract.mjs').includes('MAX_PAGE_HTML_BYTES = 32768'),
    'the WS36-approved page-size budget must stay 32768 bytes');
  assert.ok(read('package-lock.json').length > 0);

  for (const path of PRODUCTION_FILES) {
    const source = read(path);
    for (const forbidden of [
      'packages/site-spec',
      'design-renderer',
      ...CLEANUP_FORBIDDEN_TOKENS
    ]) {
      assert.ok(!source.includes(forbidden), `${path} must not reference ${forbidden}`);
    }
  }
  for (const id of STREAMS.map(stream => stream.id.toLowerCase())) {
    assert.ok(!worker.includes(`'/ws${id.slice(2)}'`) && !worker.includes(`"/ws${id.slice(2)}"`));
  }
  assert.ok(!worker.includes("'/site-spec'") && !worker.includes('"/site-spec"'));
  assert.ok(worker.includes("from './post-launch-options.mjs'"),
    'the onboarding Worker must keep the shipped post-launch options route');

  const graph = walkWorkerGraph();
  assert.deepEqual(graph.unresolved, [],
    'every relative Worker import must resolve so the walk cannot stop at an unknown boundary');
  assert.deepEqual(graph.offending, [],
    'onboarding/worker.mjs must not reach any M1 cleanup site-spec module or acceptance fixture');
  assert.ok(graph.visited.includes('onboarding/launch-jobs.mjs'));
});

test('the Worker import guard fails closed on a direct or transitive M1 cleanup import', () => {
  const byPath = sourceIndex();
  const workerText = byPath.get('onboarding/worker.mjs');
  assert.equal(typeof workerText, 'string');

  const direct = walkWorkerGraph({
    byPath,
    overrides: new Map([['onboarding/worker.mjs',
      workerText + "\nimport '../packages/site-spec/src/ws20-local/index.mjs';\n"]])
  });
  assert.deepEqual(direct.offending, ['packages/site-spec/src/ws20-local/index.mjs'],
    'a direct relative site-spec import must be caught');

  const intermediatePath = 'onboarding/launch-jobs.mjs';
  const intermediateText = byPath.get(intermediatePath);
  assert.equal(typeof intermediateText, 'string');
  const transitive = walkWorkerGraph({
    byPath,
    overrides: new Map([[intermediatePath,
      intermediateText + "\nimport '../tests/m1-acceptance/fixtures.mjs';\n"]])
  });
  assert.deepEqual(transitive.offending, ['tests/m1-acceptance/fixtures.mjs'],
    'an M1 cleanup acceptance import behind an intermediate Worker module must be caught');
});
