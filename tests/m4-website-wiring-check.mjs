// M4 website-milestone wiring verification (hub #313, work thread #384).
//
// Keeps the five M4 site-spec streams linked from the shared files that make
// them real: the package entry/exports, the shared documentation indexes, the
// existing site-spec CI job and the root `tests/*-check.mjs` npm test glob. It
// proves the milestone stays offline and non-production: no Worker route or
// import, no Wrangler key/binding/route value change, no D1 migration, no new
// runtime dependency or npm workspace, and no release-matrix change. The wired
// WS22 handoff validator accepts the exact committed evidence and refuses
// stale, substituted or self-approving evidence without invoking callbacks.
//
// It does not call a provider and does not change runtime behavior.
//
// Run: node --test tests/m4-website-wiring-check.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as packageEntry from '../packages/site-spec/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFileSync(join(ROOT, path), 'utf8');
const json = path => JSON.parse(read(path));

const HUB = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313';
const WORK_THREAD = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/384';
const WIRING_DOC = 'docs/M4_WEBSITE_WIRING.md';
const WIRING_CHECK = 'tests/m4-website-wiring-check.mjs';

const STREAMS = [
  {
    id: 'WS18',
    name: 'industry presets',
    slice: 'ws18-industry',
    module: 'packages/site-spec/src/ws18-industry',
    entry: 'packages/site-spec/src/ws18-industry/index.mjs',
    readme: 'packages/site-spec/src/ws18-industry/README.md',
    testDir: 'packages/site-spec/test/ws18-industry',
    testGlob: 'packages/site-spec/test/ws18-industry/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws18-industry/*.test.mjs',
    packageExport: './ws18',
    script: 'ws18',
    scriptCommand: 'node ./src/ws18-industry/cli.mjs',
    exports: {
      validateWs18Spec: 'function',
      composeWs18Site: 'function',
      buildWs18Catalog: 'function',
      WS18_INDUSTRY_PRESETS: 'object',
      WS18_WIRING_PATCH: 'object',
      WS18_CI_INTEGRATION: 'object'
    }
  },
  {
    id: 'WS19',
    name: 'multi-page and one-page composition',
    slice: 'ws19-multi',
    module: 'packages/site-spec/src/ws19-multi',
    entry: 'packages/site-spec/src/ws19-multi/index.mjs',
    readme: 'packages/site-spec/src/ws19-multi/README.md',
    testDir: 'packages/site-spec/test/ws19-multi',
    testGlob: 'packages/site-spec/test/ws19-multi/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws19-multi/*.test.mjs',
    packageExport: './ws19',
    script: 'ws19',
    scriptCommand: 'node ./src/ws19-multi/cli.mjs',
    exports: {
      validateWs19Spec: 'function',
      composeWs19Site: 'function',
      buildWs19RoutePlan: 'function',
      buildWs19Seo: 'function',
      WS19_WIRING_PATCH: 'object',
      WS19_CI_INTEGRATION: 'object'
    }
  },
  {
    id: 'WS20',
    name: 'local module catalog and website preview',
    slice: 'ws20-local',
    module: 'packages/site-spec/src/ws20-local',
    entry: 'packages/site-spec/src/ws20-local/index.mjs',
    readme: 'packages/site-spec/src/ws20-local/README.md',
    testDir: 'packages/site-spec/test/ws20-local',
    testGlob: 'packages/site-spec/test/ws20-local/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws20-local/*.test.mjs',
    packageExport: './ws20',
    script: 'ws20',
    scriptCommand: 'node ./src/ws20-local/cli.mjs',
    exports: {
      buildWs20Catalog: 'function',
      buildWs20Registry: 'function',
      composeWs20Preview: 'function',
      validateWs20PreviewBundle: 'function',
      WS20_WIRING_PATCH: 'object',
      WS20_CI_INTEGRATION: 'object'
    }
  },
  {
    id: 'WS21',
    name: 'continuous QA and visual acceptance',
    slice: 'ws21-run',
    module: 'packages/site-spec/src/ws21-run',
    entry: 'packages/site-spec/src/ws21-run/index.mjs',
    readme: 'packages/site-spec/src/ws21-run/README.md',
    testDir: 'packages/site-spec/test/ws21-run',
    testGlob: 'packages/site-spec/test/ws21-run/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws21-run/*.test.mjs',
    packageExport: './ws21',
    script: 'ws21',
    scriptCommand: 'node ./src/ws21-run/cli.mjs',
    exports: {
      buildWs21Matrix: 'function',
      validateWs21BrowserReport: 'function',
      validateWs21VisualReview: 'function',
      evaluateWs21Acceptance: 'function',
      WS21_WIRING_PATCH: 'object',
      WS21_CI_INTEGRATION: 'object'
    }
  },
  {
    id: 'WS22',
    name: 'independent integration review and release handoff',
    slice: 'ws22-independent',
    module: 'packages/site-spec/src/ws22-independent',
    entry: 'packages/site-spec/src/ws22-independent/index.mjs',
    readme: 'packages/site-spec/src/ws22-independent/README.md',
    testDir: 'packages/site-spec/test/ws22-independent',
    testGlob: 'packages/site-spec/test/ws22-independent/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws22-independent/*.test.mjs',
    packageExport: './ws22',
    script: 'ws22',
    scriptCommand: 'node ./src/ws22-independent/cli.mjs',
    exports: {
      buildWs22Review: 'function',
      buildWs22ReleaseHandoff: 'function',
      validateWs22PerformanceReport: 'function',
      validateWs22ReleaseHandoff: 'function',
      WS22_WIRING_PATCH: 'object',
      WS22_CI_INTEGRATION: 'object'
    }
  }
];

const SHARED_DOCS = ['README.md', 'AGENTS.md', 'docs/README.md'];
const PACKAGE_DOCS = [
  'packages/site-spec/README.md',
  'packages/site-spec/src/README.md',
  'packages/site-spec/test/README.md',
  'packages/site-spec/src/ws20-local/AUTHORING.md',
  ...STREAMS.map(stream => stream.readme)
];
const REQUIRED_DOC_LINKS = [
  WIRING_CHECK,
  'packages/site-spec/src/index.mjs',
  'packages/site-spec/index.mjs',
  'packages/site-spec/package.json',
  'packages/site-spec/config.mjs',
  'packages/site-spec/src/router.mjs',
  'packages/site-spec/start.mjs',
  'packages/site-spec/design-system/index.mjs',
  'packages/site-spec/design-system/primitives.mjs',
  'packages/site-spec/src/ws17-registry/index.mjs',
  'packages/site-spec/src/ws10-independent/repository.mjs',
  'packages/site-spec/src/ws18-industry/fixtures/industry-nonprofit.json',
  'packages/site-spec/src/ws18-industry/fixtures/industry-home-services.json',
  'packages/site-spec/src/ws18-industry/fixtures/industry-wellness-creator.json',
  'packages/site-spec/src/ws18-industry/fixtures/industry-professional-services.json',
  'packages/site-spec/src/ws19-multi/fixtures/multi-page-fieldnote.json',
  'packages/site-spec/src/ws19-multi/fixtures/single-page-signal.json',
  'packages/site-spec/src/ws20-local/fixtures/registry.ws20.json',
  'packages/site-spec/src/ws20-local/AUTHORING.md',
  'packages/site-spec/test/ws20-local/snapshots',
  'packages/site-spec/test/ws21-run/evidence/browser-report.json',
  'packages/site-spec/test/ws21-run/evidence/visual-review.json',
  'packages/site-spec/test/ws21-run/evidence/ci-report.json',
  'packages/site-spec/test/ws22-independent/evidence/performance-report.json',
  'packages/site-spec/test/ws22-independent/evidence/review-report.json',
  'packages/site-spec/test/ws22-independent/evidence/release-handoff.json',
  'packages/site-spec/test/ws22-independent/evidence/release-handoff.md',
  'packages/site-spec/test/ws18-industry',
  'packages/site-spec/test/ws19-multi',
  'packages/site-spec/test/ws20-local',
  'packages/site-spec/test/ws21-run',
  'packages/site-spec/test/ws22-independent'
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
  'packages/site-spec/src/ws5-implement/index.mjs',
  'packages/site-spec/src/ws6-implement/index.mjs',
  'packages/site-spec/src/ws7-implement/index.mjs',
  'packages/site-spec/src/ws10-independent/repository.mjs',
  'packages/site-spec/src/ws12-shell/index.mjs',
  'packages/site-spec/src/ws13-service/index.mjs',
  'packages/site-spec/src/ws15-conversion/index.mjs',
  'packages/site-spec/src/ws16-people/index.mjs',
  'packages/site-spec/src/ws17-registry/index.mjs',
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
  'docs/M2_ENGINE_WIRING.md',
  'docs/M3_CATALOG_WIRING.md',
  'docs/contracts/WS1-READ.md',
  'docs/contracts/WS2-DEFINE.md',
  'docs/contracts/WS3-DEFINE.md',
  'docs/contracts/WS4-DESIGN-SYSTEM.md',
  'src/ws1-read/index.mjs',
  'src/ws2-define/index.mjs',
  'src/ws3-define/index.mjs',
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
const M4_FORBIDDEN_PREFIXES = [
  'packages/site-spec/',
  ...STREAMS.map(stream => stream.module + '/')
];
const M4_FORBIDDEN_TOKENS = [
  ...STREAMS.map(stream => stream.slice),
  ...STREAMS.map(stream => stream.id.toLowerCase())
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
      if (M4_FORBIDDEN_PREFIXES.some(prefix => resolved === prefix || resolved.startsWith(prefix))) {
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

test('existing CI entry points run every M4 website suite and the wiring guard', () => {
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
    assert.equal(stream.testGlob, stream.testDir + '/*.test.mjs');
  }
});

test('each M4 website slice entry exports its documented pure surface through the wired package entry', async () => {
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
      assert.strictEqual(packageEntry[symbol], index[symbol],
        `the package entry must expose the wired ${stream.id} export ${symbol}`);
    }

    const source = read(stream.entry);
    assert.doesNotMatch(source, /\bfrom\s+['"]node:/, `${stream.entry} must not import Node built-ins`);
    assert.doesNotMatch(source, /\bfetch\s*\(/, `${stream.entry} must not call fetch`);
    assert.doesNotMatch(source, /\bimport\s*\(/, `${stream.entry} must not dynamically import`);
    for (const match of source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) {
      assert.match(match[1], /^\.{1,2}\/[\w./-]+\.mjs$/, `${stream.entry} may only import relative slice modules: ${match[1]}`);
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

  assert.equal(typeof packageEntry.createDesignSystem, 'function');
  assert.equal(typeof packageEntry.validateSiteSpec, 'function');
  assert.equal(typeof packageEntry.composeSite, 'function');
  assert.equal(typeof packageEntry.buildReviewReport, 'function');
  assert.equal(typeof packageEntry.verifyOwnerApproval, 'function');
  assert.equal(typeof packageEntry.composeWs16Site, 'function');
  assert.equal(packageEntry.WS17_MODULE_REGISTRY.moduleIds.length, 35);
  assert.equal(packageEntry.WS17_VARIANT_IDS.length, 35);
  assert.equal(new Set(packageEntry.WS17_VARIANT_IDS.map(id => id.split('.')[0])).size, 18);
  assert.deepEqual(packageEntry.router.listAreas(), [],
    'the package router must stay empty with no routed mounts');
  assert.deepEqual(packageEntry.PACKAGE_CONFIG.areas, []);
});

test('the shared indexes link every M4 website stream, the wiring record and the wiring check, and links resolve', () => {
  for (const doc of SHARED_DOCS) {
    const text = read(doc);
    assert.ok(text.includes(HUB), `${doc} must link the #313 hub`);
    assert.ok(text.includes('M4_WEBSITE_WIRING.md'), `${doc} must link the M4 website wiring record`);
    assert.ok(text.includes('m4-website-wiring-check.mjs'), `${doc} must link the M4 website wiring check`);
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
  assert.ok(docsIndex.includes('M4_WEBSITE_WIRING.md'));
  assert.ok(docsIndex.includes('m4-website-wiring-check.mjs'));

  for (const doc of [WIRING_DOC, 'packages/site-spec/README.md', ...PACKAGE_DOCS]) {
    assertDocLinks(doc);
  }
});

test('the wiring record maps index, router, app config and migration surfaces and records non-applicable surfaces', () => {
  const doc = read(WIRING_DOC);
  assert.ok(doc.includes(HUB), 'wiring record must link the #313 hub');
  assert.ok(doc.includes(WORK_THREAD), 'wiring record must link work thread #384');
  assert.ok(doc.includes('M4_WEBSITE_WIRING.md'), 'wiring record must name itself');

  const requiredLinks = [
    WIRING_CHECK,
    ...STREAMS.flatMap(stream => [stream.readme, stream.entry, stream.testDir]),
    ...REQUIRED_DOC_LINKS,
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
    'Accepted catalog revision',
    'npm workspaces',
    'packages/design-system',
    'packages/site-engine',
    'src/design-renderer',
    'owner release',
    'WCAG 2.2 AA',
    'loopback',
    'offline'
  ]) {
    assert.ok(doc.includes(surface), `wiring record must document ${surface}`);
  }
  for (const digest of [
    'bcd76831dab6cdfe82f9838a492ed5f6ff91d854439a3f666463fce72e38a747',
    '3026128d240d420ab0ac22ecbf737983a664b60522968a7022d46287746bc4b1',
    '1eedae7022481484',
    '652208db6de161e068148066ed9d24d1f738408246f2e95f710256ba2669ce2a'
  ]) {
    assert.ok(doc.includes(digest), `wiring record must preserve the historical accepted catalog/handoff digest ${digest}`);
  }
  for (const digest of [
    '8afcdb65f5191c4081b0922a64f550bac3006eea35957bab260d37d638d42f23',
    '473ef9bd25397382084f2eaa0fca2fc7fd2c550b09644146aa44c762111b76a7',
    '68762ad10c4b1025',
    '9eeaff1fe8a6cba97b027f15dd7af81aa56cd4f9e26dbbf92592e6178f8685f3'
  ]) {
    assert.ok(doc.includes(digest), `wiring record must record the WS35 candidate catalog/handoff digest ${digest}`);
  }
  assert.ok(doc.includes('WS23_M4_ACCEPTED_BASELINE'), 'wiring record must name the historical baseline');
  assert.ok(doc.includes('WS23_M4_WS35_CANDIDATE'), 'wiring record must name the separately versioned WS35 candidate');
  assert.match(doc, /fresh owner approval/i, 'wiring record must require fresh owner approval for candidate bytes');
  for (const path of [...REUSED_PATHS, ...REQUIRED_DOC_LINKS]) {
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
  const m4WranglerVars = Object.keys(wrangler.vars).filter(name =>
    /^(?:M4|WS1[8-9]|WS2[0-2]|INDUSTRY|MULTIPAGE|MULTI_PAGE|LOCAL_PREVIEW|MODULE_CATALOG|VISUAL_REVIEW|LIGHTHOUSE|RELEASE_HANDOFF|SITE_SPEC|SITE-SPEC|DESIGN|RENDERER|PACKAGE)/i.test(name));
  assert.deepEqual(m4WranglerVars, [], 'M4 website wiring must add no Wrangler key, flag or binding');

  assert.deepEqual(migrations, [...EXISTING_MIGRATIONS].sort(),
    'M4 website wiring must add or remove no onboarding D1 migration');

  assert.deepEqual(Object.keys(matrix.surfaces).sort(), [
    'browser_manual',
    'browser_zip',
    'chatgpt_connector',
    'claude_plugin',
    'customer_owned_assistant',
    'portable_skill',
    'shared_mcp_api',
    'site_updates'
  ], 'M4 website wiring must add no release-matrix surface');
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
    for (const forbidden of [
      'packages/site-spec',
      'design-renderer',
      ...M4_FORBIDDEN_TOKENS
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
    'onboarding/worker.mjs must not reach any M4 website site-spec module');
  assert.ok(graph.visited.includes('onboarding/launch-jobs.mjs'));
});

test('the Worker import guard fails closed on a direct or transitive M4 website slice import', () => {
  const byPath = sourceIndex();
  const workerText = byPath.get('onboarding/worker.mjs');
  assert.equal(typeof workerText, 'string');

  const direct = walkWorkerGraph({
    byPath,
    overrides: new Map([['onboarding/worker.mjs',
      workerText + "\nimport '../packages/site-spec/src/ws18-industry/index.mjs';\n"]])
  });
  assert.deepEqual(direct.offending, ['packages/site-spec/src/ws18-industry/index.mjs'],
    'a direct relative M4 website import must be caught');

  const intermediatePath = 'onboarding/launch-jobs.mjs';
  const intermediateText = byPath.get(intermediatePath);
  assert.equal(typeof intermediateText, 'string');
  const transitive = walkWorkerGraph({
    byPath,
    overrides: new Map([[intermediatePath,
      intermediateText + "\nimport '../packages/site-spec/src/ws20-local/index.mjs';\n"]])
  });
  assert.deepEqual(transitive.offending, ['packages/site-spec/src/ws20-local/index.mjs'],
    'an M4 website import behind an intermediate Worker module must be caught');
});

test('the wired WS22 handoff entry accepts exact evidence and refuses stale, substituted or self-approving evidence without callbacks', () => {
  const handoff = json('packages/site-spec/test/ws22-independent/evidence/release-handoff.json');
  const review = json('packages/site-spec/test/ws22-independent/evidence/review-report.json');
  const performanceReport = json('packages/site-spec/test/ws22-independent/evidence/performance-report.json');
  const options = {
    review,
    performanceReport,
    expectedCatalogRevision: handoff.acceptedCatalogRevision,
    expectedMatrixDigest: handoff.releaseSections.evidence.matrixDigest
  };

  const exact = packageEntry.validateWs22ReleaseHandoff(handoff, options);
  assert.equal(exact.ok, true, exact.formattedErrors.join('\n'));
  assert.equal(exact.status, 'ready-for-owner-release-review');
  assert.deepEqual(exact.acceptedCatalogRevision, handoff.acceptedCatalogRevision);

  const staleMatrix = packageEntry.validateWs22ReleaseHandoff(handoff, {
    ...options,
    expectedMatrixDigest: '0'.repeat(16)
  });
  assert.equal(staleMatrix.ok, false);
  assert.ok(staleMatrix.errors.some(error => error.code === 'stale_matrix_digest'));

  const substituted = structuredClone(handoff);
  substituted.releaseSections.evidence.ws20PreviewDigest = 'f'.repeat(64);
  const substitutedResult = packageEntry.validateWs22ReleaseHandoff(substituted, options);
  assert.equal(substitutedResult.ok, false);
  assert.ok(substitutedResult.errors.some(error =>
    error.code === 'handoff_evidence_digest_mismatch' || error.code === 'handoff_digest_mismatch'));

  const selfApproved = structuredClone(handoff);
  selfApproved.selfApproved = true;
  selfApproved.handoffDigest = packageEntry.computeWs22HandoffDigest(selfApproved);
  const selfApprovedResult = packageEntry.validateWs22ReleaseHandoff(selfApproved, options);
  assert.equal(selfApprovedResult.ok, false);
  assert.ok(selfApprovedResult.errors.some(error => error.code === 'handoff_self_approval'));

  let approvalCalls = 0;
  assert.throws(() => packageEntry.validateWs22ReleaseHandoff(handoff, {
    ...options,
    onApprove: () => { approvalCalls += 1; }
  }), /Unknown validateWs22ReleaseHandoff option/);
  assert.equal(approvalCalls, 0, 'WS22 handoff validation must never invoke callbacks');
});
