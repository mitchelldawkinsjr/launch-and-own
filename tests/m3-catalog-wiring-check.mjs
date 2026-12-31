// M3 website component-catalog wiring verification (hub #313, work thread #362).
//
// Keeps the seven M3 site-spec streams linked from the shared files that make
// them real: the package entry/exports, WS11 plan-path aliases, the shared
// documentation indexes, the existing site-spec CI job and the root
// `tests/*-check.mjs` npm test glob. It proves the milestone stays offline and
// non-production: no Worker route or import, no Wrangler key/binding/route
// value change, no D1 migration, no new runtime dependency or npm workspace,
// and no release-matrix change. The wired WS17 validator accepts an exact
// reconciliation report and refuses stale/substituted evidence without
// invoking callbacks.
//
// It does not call a provider and does not change runtime behavior.
//
// Run: node --test tests/m3-catalog-wiring-check.mjs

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
const WORK_THREAD = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/362';
const WIRING_DOC = 'docs/M3_CATALOG_WIRING.md';
const WIRING_CHECK = 'tests/m3-catalog-wiring-check.mjs';

const STREAMS = [
  {
    id: 'WS11',
    name: 'confirmation, conventions and scoped plan',
    slice: 'ws11-confirm',
    module: 'packages/site-spec/src/ws11-confirm',
    entry: 'packages/site-spec/src/ws11-confirm/index.mjs',
    readme: 'packages/site-spec/src/ws11-confirm/README.md',
    testDir: 'packages/site-spec/test/ws11-confirm',
    testGlob: 'packages/site-spec/test/ws11-confirm/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws11-confirm/*.test.mjs',
    packageExport: './ws11',
    script: 'ws11',
    scriptCommand: 'node ./src/ws11-confirm/cli.mjs',
    alias: null,
    exports: {
      verifyOwnerApproval: 'function',
      validateScopedPlan: 'function',
      buildCatalogCompletionMatrix: 'function',
      WS11_WIRING_PATCH: 'object',
      WS11_CI_INTEGRATION: 'object'
    }
  },
  {
    id: 'WS12',
    name: 'shell and hero variants',
    slice: 'ws12-shell',
    module: 'packages/site-spec/src/ws12-shell',
    entry: 'packages/site-spec/src/ws12-shell/index.mjs',
    readme: 'packages/site-spec/src/ws12-shell/README.md',
    testDir: 'packages/site-spec/test/ws12-shell',
    testGlob: 'packages/site-spec/test/ws12-shell/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws12-shell/*.test.mjs',
    packageExport: './ws12',
    script: 'ws12',
    scriptCommand: 'node ./src/ws12-shell/cli.mjs',
    alias: {
      slice: 'ws12-shell-hero',
      entry: 'packages/site-spec/src/ws12-shell-hero/index.mjs',
      testDir: 'packages/site-spec/test/ws12-shell-hero',
      testGlob: 'packages/site-spec/test/ws12-shell-hero/*.test.mjs'
    },
    exports: {
      validateWs12Spec: 'function',
      composeWs12Site: 'function',
      renderHeroSlider: 'function',
      WS12_VARIANT_IDS: 'object',
      WS12_MODULE_REGISTRY: 'object',
      WS12_WIRING_PATCH: 'object',
      WS12_CI_INTEGRATION: 'object'
    }
  },
  {
    id: 'WS13',
    name: 'service and story variants',
    slice: 'ws13-service',
    module: 'packages/site-spec/src/ws13-service',
    entry: 'packages/site-spec/src/ws13-service/index.mjs',
    readme: 'packages/site-spec/src/ws13-service/README.md',
    testDir: 'packages/site-spec/test/ws13-service',
    testGlob: 'packages/site-spec/test/ws13-service/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws13-service/*.test.mjs',
    packageExport: './ws13',
    script: 'ws13',
    scriptCommand: 'node ./src/ws13-service/cli.mjs',
    alias: {
      slice: 'ws13-service-story',
      entry: 'packages/site-spec/src/ws13-service-story/index.mjs',
      testDir: 'packages/site-spec/test/ws13-service-story',
      testGlob: 'packages/site-spec/test/ws13-service-story/*.test.mjs'
    },
    exports: {
      validateWs13Spec: 'function',
      composeWs13Site: 'function',
      renderFeaturesAlternating: 'function',
      WS13_MODULE_IDS: 'object',
      WS13_MODULE_REGISTRY: 'object',
      WS13_WIRING_PATCH: 'object',
      WS13_CI_INTEGRATION: 'object'
    }
  },
  {
    id: 'WS14',
    name: 'trust and projects variants',
    slice: 'ws14-trust',
    module: 'packages/site-spec/src/ws14-trust',
    entry: 'packages/site-spec/src/ws14-trust/index.mjs',
    readme: 'packages/site-spec/src/ws14-trust/README.md',
    testDir: 'packages/site-spec/test/ws14-trust',
    testGlob: 'packages/site-spec/test/ws14-trust/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws14-trust/*.test.mjs',
    packageExport: './ws14',
    script: 'ws14',
    scriptCommand: 'node ./src/ws14-trust/demo.mjs',
    alias: {
      slice: 'ws14-trust-projects',
      entry: 'packages/site-spec/src/ws14-trust-projects/index.mjs',
      testDir: 'packages/site-spec/test/ws14-trust-projects',
      testGlob: 'packages/site-spec/test/ws14-trust-projects/*.test.mjs'
    },
    exports: {
      renderWs14Module: 'function',
      WS14_RENDERERS: 'object',
      WS14_MODULE_REGISTRY: 'object',
      WS14_VARIANT_IDS: 'object'
    }
  },
  {
    id: 'WS15',
    name: 'conversion variants',
    slice: 'ws15-conversion',
    module: 'packages/site-spec/src/ws15-conversion',
    entry: 'packages/site-spec/src/ws15-conversion/index.mjs',
    readme: 'packages/site-spec/src/ws15-conversion/README.md',
    testDir: 'packages/site-spec/test/ws15-conversion',
    testGlob: 'packages/site-spec/test/ws15-conversion/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws15-conversion/*.test.mjs',
    packageExport: './ws15',
    script: 'ws15',
    scriptCommand: 'node ./src/ws15-conversion/cli.mjs',
    alias: null,
    exports: {
      validateWs15Spec: 'function',
      composeWs15Site: 'function',
      renderContactSplitForm: 'function',
      WS15_MODULE_IDS: 'object',
      WS15_WIRING_PATCH: 'object',
      WS15_CI_INTEGRATION: 'object'
    }
  },
  {
    id: 'WS16',
    name: 'people and editorial variants',
    slice: 'ws16-people',
    module: 'packages/site-spec/src/ws16-people',
    entry: 'packages/site-spec/src/ws16-people/index.mjs',
    readme: 'packages/site-spec/src/ws16-people/README.md',
    testDir: 'packages/site-spec/test/ws16-people',
    testGlob: 'packages/site-spec/test/ws16-people/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws16-people/*.test.mjs',
    packageExport: './ws16',
    script: 'ws16',
    scriptCommand: 'node ./src/ws16-people/cli.mjs',
    alias: {
      slice: 'ws16-people-editorial',
      entry: 'packages/site-spec/src/ws16-people-editorial/index.mjs',
      testDir: 'packages/site-spec/test/ws16-people-editorial',
      testGlob: 'packages/site-spec/test/ws16-people-editorial/*.test.mjs'
    },
    exports: {
      validateWs16Spec: 'function',
      composeWs16Site: 'function',
      renderBreadcrumbBanner: 'function',
      WS16_MODULE_IDS: 'object',
      WS16_WIRING_PATCH: 'object',
      WS16_CI_INTEGRATION: 'object'
    }
  },
  {
    id: 'WS17',
    name: 'registry reconciliation',
    slice: 'ws17-registry',
    module: 'packages/site-spec/src/ws17-registry',
    entry: 'packages/site-spec/src/ws17-registry/index.mjs',
    readme: 'packages/site-spec/src/ws17-registry/README.md',
    testDir: 'packages/site-spec/test/ws17-registry',
    testGlob: 'packages/site-spec/test/ws17-registry/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws17-registry/*.test.mjs',
    packageExport: './ws17',
    script: 'ws17',
    scriptCommand: 'node ./src/ws17-registry/cli.mjs',
    alias: {
      slice: 'ws17-reconcile',
      entry: 'packages/site-spec/src/ws17-reconcile/index.mjs',
      testDir: 'packages/site-spec/test/ws17-reconcile',
      testGlob: 'packages/site-spec/test/ws17-reconcile/*.test.mjs'
    },
    exports: {
      reconcileWs17Registry: 'function',
      validateWs17ReconciliationReport: 'function',
      renderIsolatedModule: 'function',
      WS17_VARIANT_IDS: 'object',
      WS17_MODULE_REGISTRY: 'object',
      WS17_WIRING_PATCH: 'object',
      WS17_CI_INTEGRATION: 'object'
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
  'docs/M2_ENGINE_WIRING.md',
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
const M3_FORBIDDEN_PREFIXES = [
  'packages/site-spec/',
  ...STREAMS.map(stream => stream.module + '/'),
  ...STREAMS.filter(stream => stream.alias).map(stream => `packages/site-spec/src/${stream.alias.slice}/`)
];
const M3_FORBIDDEN_TOKENS = [
  ...STREAMS.map(stream => stream.slice),
  ...STREAMS.filter(stream => stream.alias).map(stream => stream.alias.slice)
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
      if (M3_FORBIDDEN_PREFIXES.some(prefix => resolved === prefix || resolved.startsWith(prefix))) {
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

test('existing CI entry points run every M3 catalog suite and the wiring guard', () => {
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
    for (const directory of [stream.testDir, stream.alias?.testDir].filter(Boolean)) {
      assert.ok(existsSync(join(ROOT, directory)), `${directory} must exist`);
      assert.ok(statSync(join(ROOT, directory)).isDirectory());
      const files = readdirSync(join(ROOT, directory)).filter(name => name.endsWith('.test.mjs'));
      assert.ok(files.length > 0, `${directory} must contain at least one .test.mjs`);
    }
    assert.ok(existsSync(join(ROOT, stream.module)), `${stream.module} must exist`);
    assert.ok(existsSync(join(ROOT, stream.entry)), `${stream.entry} must exist`);
    assert.ok(existsSync(join(ROOT, stream.readme)), `${stream.readme} must exist`);
    if (stream.alias) {
      assert.ok(existsSync(join(ROOT, stream.alias.entry)), `${stream.alias.entry} must exist`);
    }
  }
});

test('each M3 catalog slice entry exports its documented pure surface through the wired package entry', async () => {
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

    if (stream.alias) {
      const aliasSource = await import(`../${stream.alias.entry}`);
      assert.deepEqual(Object.keys(aliasSource).sort(), Object.keys(index).sort(),
        `${stream.alias.entry} must re-export the canonical ${stream.id} surface`);
      assert.strictEqual(aliasSource[Object.keys(stream.exports)[0]], index[Object.keys(stream.exports)[0]]);
      const aliasText = read(stream.alias.entry);
      assert.ok(aliasText.includes(`export * from '../${stream.slice}/index.mjs';`),
        `${stream.alias.entry} must be a thin re-export, not a duplicate implementation`);
      assert.equal((aliasText.match(/^export /gm) ?? []).length, 1,
        `${stream.alias.entry} must export exactly one re-export line`);
    }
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

test('the shared indexes link every M3 catalog stream, the wiring record and the wiring check, and links resolve', () => {
  for (const doc of SHARED_DOCS) {
    const text = read(doc);
    assert.ok(text.includes(HUB), `${doc} must link the #313 hub`);
    assert.ok(text.includes('M3_CATALOG_WIRING.md'), `${doc} must link the M3 catalog wiring record`);
    assert.ok(text.includes('m3-catalog-wiring-check.mjs'), `${doc} must link the M3 catalog wiring check`);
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
  assert.ok(docsIndex.includes('M3_CATALOG_WIRING.md'));
  assert.ok(docsIndex.includes('m3-catalog-wiring-check.mjs'));

  for (const doc of [WIRING_DOC, 'packages/site-spec/README.md', ...PACKAGE_DOCS]) {
    assertDocLinks(doc);
  }
});

test('the wiring record maps index, router, app config and migration surfaces, aliases and non-applicable surfaces', () => {
  const doc = read(WIRING_DOC);
  assert.ok(doc.includes(HUB), 'wiring record must link the #313 hub');
  assert.ok(doc.includes(WORK_THREAD), 'wiring record must link work thread #362');
  assert.ok(doc.includes('M3_CATALOG_WIRING.md'), 'wiring record must name itself');

  const requiredLinks = [
    WIRING_CHECK,
    'packages/site-spec/src/index.mjs',
    'packages/site-spec/index.mjs',
    'packages/site-spec/package.json',
    'packages/site-spec/config.mjs',
    'packages/site-spec/src/router.mjs',
    'packages/site-spec/start.mjs',
    ...STREAMS.flatMap(stream => [
      stream.readme,
      stream.entry,
      stream.testDir,
      ...(stream.alias ? [stream.alias.entry, stream.alias.testDir] : [])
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
    'WS11 assigned paths and wired aliases',
    'npm workspaces',
    'packages/design-system',
    'packages/site-engine',
    'src/design-renderer',
    'WS11 plan',
    'owner approval',
    'offline'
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
  const m3CatalogVars = Object.keys(wrangler.vars).filter(name =>
    /^(?:M3|WS1[1-7]|CATALOG|TRUST|CONVERSION|PEOPLE|RECONCIL|SITE_SPEC|SITE-SPEC|DESIGN|RENDERER|PACKAGE)/i.test(name));
  assert.deepEqual(m3CatalogVars, [], 'M3 catalog wiring must add no Wrangler key, flag or binding');

  assert.deepEqual(migrations, [...EXISTING_MIGRATIONS].sort(),
    'M3 catalog wiring must add or remove no onboarding D1 migration');

  assert.deepEqual(Object.keys(matrix.surfaces).sort(), [
    'browser_manual',
    'browser_zip',
    'chatgpt_connector',
    'claude_plugin',
    'customer_owned_assistant',
    'portable_skill',
    'shared_mcp_api',
    'site_updates'
  ], 'M3 catalog wiring must add no release-matrix surface');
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
      ...M3_FORBIDDEN_TOKENS
    ]) {
      assert.ok(!source.includes(forbidden), `${path} must not reference ${forbidden}`);
    }
  }
  assert.ok(!worker.includes("'/ws11'") && !worker.includes('"/ws11"'));
  assert.ok(!worker.includes("'/site-spec'") && !worker.includes('"/site-spec"'));
  assert.ok(worker.includes("from './post-launch-options.mjs'"),
    'the onboarding Worker must keep the shipped post-launch options route');

  const graph = walkWorkerGraph();
  assert.deepEqual(graph.unresolved, [],
    'every relative Worker import must resolve so the walk cannot stop at an unknown boundary');
  assert.deepEqual(graph.offending, [],
    'onboarding/worker.mjs must not reach any M3 site-spec module');
  assert.ok(graph.visited.includes('onboarding/launch-jobs.mjs'));
});

test('the Worker import guard fails closed on a direct or transitive M3 catalog slice import', () => {
  const byPath = sourceIndex();
  const workerText = byPath.get('onboarding/worker.mjs');
  assert.equal(typeof workerText, 'string');

  const direct = walkWorkerGraph({
    byPath,
    overrides: new Map([['onboarding/worker.mjs',
      workerText + "\nimport '../packages/site-spec/src/ws12-shell/index.mjs';\n"]])
  });
  assert.deepEqual(direct.offending, ['packages/site-spec/src/ws12-shell/index.mjs'],
    'a direct relative M3 catalog import must be caught');

  const intermediatePath = 'onboarding/launch-jobs.mjs';
  const intermediateText = byPath.get(intermediatePath);
  assert.equal(typeof intermediateText, 'string');
  const transitive = walkWorkerGraph({
    byPath,
    overrides: new Map([[intermediatePath,
      intermediateText + "\nimport '../packages/site-spec/src/ws17-reconcile/index.mjs';\n"]])
  });
  assert.deepEqual(transitive.offending, ['packages/site-spec/src/ws17-reconcile/index.mjs'],
    'an M3 catalog import behind an intermediate Worker module must be caught');
});

test('the wired WS17 reconciliation entry accepts exact evidence and refuses stale or substituted evidence without callbacks', () => {
  const fixtures = json('packages/site-spec/src/ws17-registry/fixtures/module-fixtures.ws17.json');
  const report = packageEntry.reconcileWs17Registry(fixtures);
  assert.equal(report.ok, true, JSON.stringify(report.summary));
  assert.equal(report.summary.variantCount, 35);
  assert.equal(report.summary.familyCount, 18);
  const exact = packageEntry.validateWs17ReconciliationReport(report, { expectedDigest: report.digest });
  assert.equal(exact.ok, true, exact.errors.map(error => error.code).join(', '));

  const stale = packageEntry.validateWs17ReconciliationReport(report, { expectedDigest: 'f'.repeat(64) });
  assert.equal(stale.ok, false);
  assert.ok(stale.errors.some(error => error.code === 'stale_report_digest'));

  const substituted = packageEntry.validateWs17ReconciliationReport({ ...report, digest: 'f'.repeat(64) });
  assert.equal(substituted.ok, false);
  assert.ok(substituted.errors.some(error => error.code === 'report_digest_mismatch'));

  let acceptanceCalls = 0;
  const withCallback = { ...report, onAccept: () => { acceptanceCalls += 1; } };
  const callbackCheck = packageEntry.validateWs17ReconciliationReport(withCallback);
  assert.equal(callbackCheck.ok, false);
  assert.ok(callbackCheck.errors.some(error => error.code === 'unknown_report_field'));
  assert.equal(acceptanceCalls, 0, 'WS17 report validation must never invoke callbacks');
});
