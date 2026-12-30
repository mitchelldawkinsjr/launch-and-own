// M2 core-engine wiring verification (hub #313, work thread #338).
//
// Keeps the six M2 site-spec streams linked from the shared files that make
// them real: the package entry/exports, the shared documentation indexes, the
// existing site-spec CI job and the root `tests/*-check.mjs` npm test glob. It
// proves the milestone stays offline and non-production: no Worker route or
// import, no Wrangler key/binding/route value change, no D1 migration, no new
// runtime dependency or npm workspace, and no release-matrix change. WS10's
// automated review stops at pending owner acceptance and its owner gate refuses
// stale/substituted evidence without invoking callbacks.
//
// It does not call a provider and does not change runtime behavior.
//
// Run: node --test tests/m2-engine-wiring-check.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as packageEntry from '../packages/site-spec/index.mjs';
import { collectRepositorySnapshot, proofInputsFromSnapshot } from '../packages/site-spec/src/ws10-independent/repository.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFileSync(join(ROOT, path), 'utf8');
const json = path => JSON.parse(read(path));

const HUB = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313';
const WORK_THREAD = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/338';
const WIRING_DOC = 'docs/M2_ENGINE_WIRING.md';
const WIRING_CHECK = 'tests/m2-engine-wiring-check.mjs';

const STREAMS = [
  {
    id: 'WS5',
    name: 'typed schema, registry and validator',
    slice: 'ws5-implement',
    module: 'packages/site-spec/src/ws5-implement',
    entry: 'packages/site-spec/src/ws5-implement/index.mjs',
    readme: 'packages/site-spec/src/ws5-implement/README.md',
    testDir: 'packages/site-spec/test/ws5-implement',
    testGlob: 'packages/site-spec/test/ws5-implement/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws5-implement/*.test.mjs',
    packageExport: './ws5',
    script: 'ws5',
    scriptCommand: 'node ./src/ws5-implement/demo.mjs',
    exports: {
      validateSiteSpec: 'function',
      DEFAULT_MODULE_REGISTRY: 'object',
      validateLinkSet: 'function',
      validateAssets: 'function',
      checkVersionCompatibility: 'function',
      formatValidationErrors: 'function'
    }
  },
  {
    id: 'WS6',
    name: 'deterministic static composition, shell, CLI and SEO/local assets',
    slice: 'ws6-implement',
    module: 'packages/site-spec/src/ws6-implement',
    entry: 'packages/site-spec/src/ws6-implement/index.mjs',
    readme: 'packages/site-spec/src/ws6-implement/README.md',
    testDir: 'packages/site-spec/test/ws6-implement',
    testGlob: 'packages/site-spec/test/ws6-implement/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws6-implement/*.test.mjs',
    packageExport: './ws6',
    script: 'ws6',
    scriptCommand: 'node ./src/ws6-implement/cli.mjs',
    exports: {
      composeSite: 'function',
      buildCatalog: 'function',
      CLI_COMMANDS: 'object',
      buildPageMetadata: 'function',
      normalizeCanonicalOrigin: 'function'
    }
  },
  {
    id: 'WS7',
    name: 'shell and content variants',
    slice: 'ws7-implement',
    module: 'packages/site-spec/src/ws7-implement',
    entry: 'packages/site-spec/src/ws7-implement/index.mjs',
    readme: 'packages/site-spec/src/ws7-implement/README.md',
    testDir: 'packages/site-spec/test/ws7-implement',
    testGlob: 'packages/site-spec/test/ws7-implement/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws7-implement/*.test.mjs',
    packageExport: './ws7',
    script: 'ws7',
    scriptCommand: 'node ./src/ws7-implement/cli.mjs',
    exports: {
      composeVariantSite: 'function',
      WS7_VARIANT_IDS: 'object',
      WS7_MODULE_REGISTRY: 'object'
    }
  },
  {
    id: 'WS8',
    name: 'content variants',
    slice: 'ws8-implement',
    module: 'packages/site-spec/src/ws8-implement',
    entry: 'packages/site-spec/src/ws8-implement/index.mjs',
    readme: 'packages/site-spec/src/ws8-implement/README.md',
    testDir: 'packages/site-spec/test/ws8-implement',
    testGlob: 'packages/site-spec/test/ws8-implement/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws8-implement/*.test.mjs',
    packageExport: './ws8',
    script: 'ws8',
    scriptCommand: 'node ./src/ws8-implement/cli.mjs',
    exports: {
      composeWs8Site: 'function',
      validateWs8Spec: 'function',
      WS8_MODULE_IDS: 'object'
    }
  },
  {
    id: 'WS9',
    name: 'nonprofit and home-services proof sites',
    slice: 'ws9-compose',
    module: 'packages/site-spec/src/ws9-compose',
    entry: 'packages/site-spec/src/ws9-compose/index.mjs',
    readme: 'packages/site-spec/src/ws9-compose/README.md',
    testDir: 'packages/site-spec/test/ws9-compose',
    testGlob: 'packages/site-spec/test/ws9-compose/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws9-compose/*.test.mjs',
    packageExport: './ws9',
    script: 'ws9',
    scriptCommand: 'node ./src/ws9-compose/cli.mjs',
    exports: {
      composeWs9Site: 'function',
      validateWs9Spec: 'function',
      WS9_SUPPORTED_MODULE_IDS: 'object',
      buildModuleExamples: 'function'
    }
  },
  {
    id: 'WS10',
    name: 'independent review, licenses, markup safety and owner acceptance',
    slice: 'ws10-independent',
    module: 'packages/site-spec/src/ws10-independent',
    entry: 'packages/site-spec/src/ws10-independent/index.mjs',
    readme: 'packages/site-spec/src/ws10-independent/README.md',
    testDir: 'packages/site-spec/test/ws10-independent',
    testGlob: 'packages/site-spec/test/ws10-independent/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws10-independent/*.test.mjs',
    packageExport: './ws10',
    script: 'ws10',
    scriptCommand: 'node ./src/ws10-independent/cli.mjs',
    exports: {
      buildReviewReport: 'function',
      verifyOwnerAcceptance: 'function',
      WS10_REQUIRED_CHECK_IDS: 'object',
      validateCheckEvidence: 'function',
      buildWs10Catalog: 'function'
    }
  }
];

const SHARED_DOCS = ['README.md', 'AGENTS.md', 'docs/README.md'];
const PACKAGE_DOCS = [
  'packages/site-spec/README.md',
  'packages/site-spec/src/README.md',
  'packages/site-spec/test/README.md',
  ...STREAMS.map(stream => stream.readme)
];
const REUSED_PATHS = [
  'packages/site-spec/src/index.mjs',
  'packages/site-spec/index.mjs',
  'packages/site-spec/package.json',
  'packages/site-spec/config.mjs',
  'packages/site-spec/src/router.mjs',
  'packages/site-spec/start.mjs',
  'packages/site-spec/design-system/index.mjs',
  'packages/site-spec/design-system/README.md',
  'package.json',
  'package-lock.json',
  '.github/workflows/test.yml',
  'onboarding/worker.mjs',
  'onboarding/wrangler.jsonc',
  'onboarding/migrations',
  'distribution/release-matrix.json',
  'site/render-site.mjs',
  'site/render-site-bundle.mjs',
  'scripts/export-preview.mjs',
  'scripts/serve-preview.mjs',
  'pipeline/provision-site.mjs',
  'pipeline/verify-site.mjs',
  'docs/M0_DEFINE_WIRING.md',
  'docs/contracts/WS1-READ.md',
  'docs/contracts/WS2-DEFINE.md',
  'docs/contracts/WS3-DEFINE.md',
  'docs/contracts/WS4-DESIGN-SYSTEM.md',
  'src/ws1-read/index.mjs',
  'src/ws2-define/index.mjs',
  'src/ws3-define/index.mjs',
  'packages/site-spec/src/ws9-compose/fixtures/proof-nonprofit.json',
  'packages/site-spec/src/ws9-compose/fixtures/proof-home-services.json',
  'packages/site-spec/src/ws9-compose/fixtures/module-examples.json',
  'packages/site-spec/test/ws9-compose/evidence/browser-evidence.json',
  'packages/site-spec/src/ws10-independent/review.mjs'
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
const M2_FORBIDDEN_PREFIXES = ['packages/site-spec/', ...STREAMS.map(stream => stream.module + '/')];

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
      if (M2_FORBIDDEN_PREFIXES.some(prefix => resolved === prefix || resolved.startsWith(prefix))) {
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

test('existing CI entry points run every M2 suite and the wiring guard', () => {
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

  const testTokens = pkg.scripts.test.split(/\s+/);
  assert.equal(testTokens.filter(token => token === 'tests/*-check.mjs').length, 1,
    'the existing tests/*-check.mjs glob must stay in root package.json test exactly once');
  assert.ok(!testTokens.includes(WIRING_CHECK),
    'the wiring guard is discovered by tests/*-check.mjs and must not be listed explicitly');
  assert.match(pkg.scripts.test, /node --test\b/);
  assert.equal(pkg.scripts['qa:distribution'], 'node distribution/release-gates.mjs');
  assert.equal(pkg.scripts['preflight:onboarding'], 'node onboarding/validate-config.mjs');
  assert.ok(existsSync(join(ROOT, WIRING_CHECK)) && read(WIRING_CHECK).includes('test('));
  assert.match(pkg.scripts['test:site-spec-ws6'],
    /^node --test packages\/site-spec\/test\/ws6-implement\/\*\.test\.mjs$/);

  for (const stream of STREAMS) {
    assert.ok(existsSync(join(ROOT, stream.testDir)), `${stream.testDir} must exist`);
    assert.ok(statSync(join(ROOT, stream.testDir)).isDirectory());
    const files = readdirSync(join(ROOT, stream.testDir)).filter(name => name.endsWith('.test.mjs'));
    assert.ok(files.length > 0, `${stream.testDir} must contain at least one .test.mjs`);
    assert.ok(existsSync(join(ROOT, stream.module)), `${stream.module} must exist`);
    assert.ok(existsSync(join(ROOT, stream.entry)), `${stream.entry} must exist`);
    assert.ok(existsSync(join(ROOT, stream.readme)), `${stream.readme} must exist`);
  }
});

test('each M2 slice entry exports its documented pure surface through the wired package entry', async () => {
  const sharedIndex = read('packages/site-spec/src/index.mjs');
  assert.ok(sharedIndex.includes("export * from './router.mjs';"));
  assert.ok(sharedIndex.includes("export * from '../config.mjs';"));
  assert.equal(Object.hasOwn(packageManifest, 'dependencies'), false);
  assert.equal(Object.hasOwn(packageManifest, 'devDependencies'), false);
  assert.equal(Object.hasOwn(packageManifest, 'workspaces'), false);

  for (const stream of STREAMS) {
    const index = await import(`../${stream.entry}`);
    for (const [symbol, type] of Object.entries(stream.exports)) {
      assert.equal(typeof index[symbol], type, `${stream.entry} must export ${type} ${symbol}`);
    }

    const source = read(stream.entry);
    assert.doesNotMatch(source, /\bfrom\s+['"]node:/, `${stream.entry} must not import Node built-ins`);
    assert.doesNotMatch(source, /\bfetch\s*\(/, `${stream.entry} must not call fetch`);
    assert.doesNotMatch(source, /\bimport\s*\(/, `${stream.entry} must not dynamically import`);
    for (const match of source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) {
      assert.match(match[1], /^\.\/[\w-]+\.mjs$/, `${stream.entry} may only import siblings: ${match[1]}`);
    }

    const exportLine = `export * from './${stream.slice}/index.mjs';`;
    assert.equal(sharedIndex.split(exportLine).length, 2,
      `packages/site-spec/src/index.mjs must re-export ${stream.slice} exactly once`);
    assert.equal(packageManifest.exports[stream.packageExport], `./src/${stream.slice}/index.mjs`);
    const exportTarget = resolve(ROOT, 'packages/site-spec', packageManifest.exports[stream.packageExport]);
    assert.ok(existsSync(exportTarget), `${stream.packageExport} export target must exist`);
    assert.equal(packageManifest.scripts[stream.script], stream.scriptCommand);
    const scriptTarget = packageManifest.scripts[stream.script].replace(/^node\s+/, '');
    assert.ok(existsSync(resolve(ROOT, 'packages/site-spec', scriptTarget)),
      `${stream.script} script target must exist`);
  }

  assert.equal(typeof packageEntry.validateSiteSpec, 'function');
  assert.equal(typeof packageEntry.composeSite, 'function');
  assert.equal(typeof packageEntry.composeVariantSite, 'function');
  assert.equal(typeof packageEntry.composeWs8Site, 'function');
  assert.equal(typeof packageEntry.composeWs9Site, 'function');
  assert.equal(typeof packageEntry.buildReviewReport, 'function');
  assert.equal(typeof packageEntry.createDesignSystem, 'function');
  assert.deepEqual(packageEntry.router.listAreas(), [],
    'the package router must stay empty with no routed mounts');
  assert.deepEqual(packageEntry.PACKAGE_CONFIG.areas, []);
});

test('the shared indexes link every M2 stream, the wiring record and the wiring check, and links resolve', () => {
  for (const doc of SHARED_DOCS) {
    const text = read(doc);
    assert.ok(text.includes(HUB), `${doc} must link the #313 hub`);
    assert.ok(text.includes('M2_ENGINE_WIRING.md'), `${doc} must link the M2 wiring record`);
    assert.ok(text.includes('m2-engine-wiring-check.mjs'), `${doc} must link the M2 wiring check`);
    assert.ok(text.includes('packages/site-spec'), `${doc} must link the site-spec package`);
    for (const stream of STREAMS) {
      assert.ok(text.includes(stream.id), `${doc} must name ${stream.id}`);
      assert.ok(text.includes(stream.module), `${doc} must reference ${stream.module}`);
      assert.ok(text.includes(stream.readme), `${doc} must link ${stream.readme}`);
    }
    assertDocLinks(doc, [
      WIRING_DOC,
      WIRING_CHECK,
      'packages/site-spec/README.md',
      ...STREAMS.flatMap(stream => [stream.readme, stream.testDir])
    ]);
  }

  const docsIndex = read('docs/README.md');
  for (const stream of STREAMS) {
    assert.ok(docsIndex.includes(stream.docCommand),
      `docs/README.md must give the ${stream.id} verification command`);
  }
  assert.ok(docsIndex.includes('M2_ENGINE_WIRING.md'));
  assert.ok(docsIndex.includes('m2-engine-wiring-check.mjs'));

  for (const doc of [WIRING_DOC, 'packages/site-spec/README.md', ...PACKAGE_DOCS]) {
    assertDocLinks(doc);
  }
});

test('the wiring record maps index, router, app config and migration surfaces and records non-applicable surfaces', () => {
  const doc = read(WIRING_DOC);
  assert.ok(doc.includes(HUB), 'wiring record must link the #313 hub');
  assert.ok(doc.includes(WORK_THREAD), 'wiring record must link work thread #338');
  assert.ok(doc.includes('M2_ENGINE_WIRING.md'), 'wiring record must name itself');

  const requiredLinks = [
    WIRING_CHECK,
    'packages/site-spec/src/index.mjs',
    'packages/site-spec/index.mjs',
    'packages/site-spec/package.json',
    'packages/site-spec/config.mjs',
    'packages/site-spec/src/router.mjs',
    'packages/site-spec/start.mjs',
    ...STREAMS.flatMap(stream => [stream.readme, stream.entry, stream.testDir]),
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
    'owner-acceptance',
    'pending-owner-acceptance'
  ]) {
    assert.ok(doc.includes(surface), `wiring record must document ${surface}`);
  }
  for (const path of REUSED_PATHS) {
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
  const m2Vars = Object.keys(wrangler.vars).filter(name => /^(?:M2|WS[5-9]|WS10|SITE_SPEC|SITE-SPEC|DESIGN|RENDERER|PACKAGE)/i.test(name));
  assert.deepEqual(m2Vars, [], 'M2 wiring must add no Wrangler key, flag or binding');

  assert.deepEqual(migrations, [...EXISTING_MIGRATIONS].sort(),
    'M2 wiring must add or remove no onboarding D1 migration');

  assert.deepEqual(Object.keys(matrix.surfaces).sort(), [
    'browser_manual',
    'browser_zip',
    'chatgpt_connector',
    'claude_plugin',
    'customer_owned_assistant',
    'portable_skill',
    'shared_mcp_api',
    'site_updates'
  ], 'M2 wiring must add no release-matrix surface');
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

  for (const path of PRODUCTION_FILES) {
    const source = read(path);
    for (const forbidden of ['packages/site-spec', 'ws5-implement', 'ws6-implement', 'ws7-implement', 'ws8-implement', 'ws9-compose', 'ws10-independent', 'design-renderer']) {
      assert.ok(!source.includes(forbidden), `${path} must not reference ${forbidden}`);
    }
  }
  assert.ok(!worker.includes("'/ws5'") && !worker.includes('"/ws5"'));
  assert.ok(!worker.includes("'/site-spec'") && !worker.includes('"/site-spec"'));
  assert.ok(worker.includes("from './post-launch-options.mjs'"),
    'the onboarding Worker must keep the shipped post-launch options route');

  const graph = walkWorkerGraph();
  assert.deepEqual(graph.unresolved, [],
    'every relative Worker import must resolve so the walk cannot stop at an unknown boundary');
  assert.deepEqual(graph.offending, [],
    'onboarding/worker.mjs must not reach any M2 site-spec module');
  assert.ok(graph.visited.includes('onboarding/launch-jobs.mjs'));
});

test('the Worker import guard fails closed on a direct or transitive M2 slice import', () => {
  const byPath = sourceIndex();
  const workerText = byPath.get('onboarding/worker.mjs');
  assert.equal(typeof workerText, 'string');

  const direct = walkWorkerGraph({
    byPath,
    overrides: new Map([['onboarding/worker.mjs',
      workerText + "\nimport '../packages/site-spec/src/ws6-implement/index.mjs';\n"]])
  });
  assert.deepEqual(direct.offending, ['packages/site-spec/src/ws6-implement/index.mjs'],
    'a direct relative M2 import must be caught');

  const intermediatePath = 'onboarding/launch-jobs.mjs';
  const intermediateText = byPath.get(intermediatePath);
  assert.equal(typeof intermediateText, 'string');
  const transitive = walkWorkerGraph({
    byPath,
    overrides: new Map([[intermediatePath,
      intermediateText + "\nimport '../packages/site-spec/src/index.mjs';\n"]])
  });
  assert.deepEqual(transitive.offending, ['packages/site-spec/src/index.mjs'],
    'an M2 import behind an intermediate Worker module must be caught');
});

test('the wired WS10 owner-acceptance entry accepts exact evidence and refuses stale or substituted evidence without callbacks', () => {
  const COMMIT = 'a'.repeat(40);
  const OTHER_COMMIT = 'b'.repeat(40);
  const snapshot = collectRepositorySnapshot();
  const passingCheckEvidence = packageEntry.buildCheckEvidence(
    packageEntry.WS10_REQUIRED_CHECK_COMMANDS.map(definition => ({
      id: definition.id,
      status: definition.required ? 'passed' : 'skipped',
      exitCode: definition.required ? 0 : 1,
      stdoutSha256: 'c'.repeat(64),
      stdoutBytes: 64,
      stderrSha256: 'd'.repeat(64),
      stderrBytes: 0,
      reason: definition.required ? null : 'Test-only skipped optional browser rerun'
    })),
    COMMIT
  );
  const report = packageEntry.buildReviewReport({
    snapshot: { ...snapshot, commit: COMMIT },
    proofInputs: proofInputsFromSnapshot(snapshot),
    checkEvidence: passingCheckEvidence,
    requireCheckEvidence: true
  });
  assert.equal(report.ok, true, JSON.stringify(report.summary));
  const proof = packageEntry.buildIntegrationProof({ commit: COMMIT, report });
  assert.equal(proof.status, 'pending-owner-acceptance');
  assert.equal(packageEntry.WS10_CONTRACT.boundaries.canSelfApprove, false);

  const acceptanceRecord = {
    schema: 'launch-and-own/ws10-owner-acceptance',
    version: 1,
    notice: 'WS10 owner acceptance verifies the exact reviewed commit and proof digest only; it is not deployment or live-service acceptance.',
    reviewer: 'Synthetic Test Owner',
    role: 'Repository owner (test fixture)',
    decision: 'approved',
    recordedAt: '2026-12-30',
    commit: COMMIT,
    proofDigest: proof.proofDigest,
    notes: 'Test-only synthetic approval fixture; not a real owner acceptance.'
  };
  const options = { proof, expectedCommit: COMMIT, expectedProofDigest: proof.proofDigest };
  const accepted = packageEntry.verifyOwnerAcceptance(acceptanceRecord, options);
  assert.equal(accepted.ok, true, JSON.stringify(accepted.errors));
  assert.equal(accepted.status, 'owner-accepted');

  const expectRefusal = (result, code) => {
    assert.equal(result.ok, false);
    assert.ok(result.errors.some(error => error.code === code),
      `expected refusal ${code}, got ${result.errors.map(error => error.code).join(', ')}`);
  };

  expectRefusal(
    packageEntry.verifyOwnerAcceptance({ ...acceptanceRecord, commit: OTHER_COMMIT }, options),
    'stale_or_substituted_commit'
  );
  expectRefusal(
    packageEntry.verifyOwnerAcceptance(acceptanceRecord, { ...options, expectedCommit: OTHER_COMMIT }),
    'stale_or_substituted_commit'
  );
  expectRefusal(
    packageEntry.verifyOwnerAcceptance({ ...acceptanceRecord, proofDigest: 'f'.repeat(64) }, options),
    'stale_or_substituted_proof_digest'
  );
  expectRefusal(
    packageEntry.verifyOwnerAcceptance(acceptanceRecord, { ...options, expectedProofDigest: 'f'.repeat(64) }),
    'stale_or_substituted_proof_digest'
  );
  expectRefusal(
    packageEntry.verifyOwnerAcceptance({ ...acceptanceRecord, decision: 'rejected' }, options),
    'owner_not_approved'
  );
  expectRefusal(
    packageEntry.verifyOwnerAcceptance(acceptanceRecord, {}),
    'missing_proof'
  );

  let acceptanceCalls = 0;
  const callbackRecord = { ...acceptanceRecord, onApprove: () => { acceptanceCalls += 1; } };
  expectRefusal(packageEntry.verifyOwnerAcceptance(callbackRecord, options), 'unknown_acceptance_field');
  assert.equal(acceptanceCalls, 0, 'owner-acceptance verification must never invoke callbacks');

  let proofCalls = 0;
  const callbackProof = {
    ...JSON.parse(JSON.stringify(proof)),
    onAccept: () => { proofCalls += 1; }
  };
  assert.equal(packageEntry.verifyOwnerAcceptance(acceptanceRecord, {
    ...options,
    proof: callbackProof
  }).ok, false);
  assert.equal(proofCalls, 0, 'proof validation must never invoke callbacks');
});
