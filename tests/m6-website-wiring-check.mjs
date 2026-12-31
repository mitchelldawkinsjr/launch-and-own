// M6 website-milestone wiring verification (hub #313, work thread #422).
//
// Keeps the four M6 site-spec streams (WS29-WS32) linked from the shared files
// that make them real: the package entry/exports, the shared documentation
// indexes, the existing zero-install site-spec CI job, the existing browser
// workflow discovering tests/ws29-browser.spec.mjs through `npm run
// test:browser`, and the root `tests/*-check.mjs` npm test glob. It proves the
// milestone stays offline and non-production: no Worker route or import, no
// Wrangler key/binding/route value change, no D1 migration, no new runtime
// dependency or npm workspace, and no release-matrix change. It also checks M6
// `.js` core purity/adapter isolation and exercises offline M6 refusal
// boundaries without calling a provider, export sink, release service or
// callback.
//
// It does not call a provider and does not change runtime behavior.
//
// Run: node --test tests/m6-website-wiring-check.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as packageEntry from '../packages/site-spec/index.mjs';
import { auditUnavailableContact } from '../packages/site-spec/src/ws30-independent/review.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFileSync(join(ROOT, path), 'utf8');
const json = path => JSON.parse(read(path));

const HUB = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313';
const WORK_THREAD = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/422';
const WIRING_DOC = 'docs/M6_WEBSITE_WIRING.md';
const WIRING_CHECK = 'tests/m6-website-wiring-check.mjs';

const STREAMS = [
  {
    id: 'WS29',
    name: 'integration QA for vertical presets, routes, output integrity and backwards compatibility',
    slice: 'ws29-integration',
    module: 'packages/site-spec/src/ws29-integration',
    entry: 'packages/site-spec/src/ws29-integration/index.js',
    readme: 'packages/site-spec/src/ws29-integration/README.md',
    testDir: 'packages/site-spec/test/ws29-integration',
    testGlob: 'packages/site-spec/test/ws29-integration/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws29-integration/*.test.mjs',
    packageExport: './ws29',
    exportTarget: './src/ws29-integration/index.js',
    reexportLine: "export * from './ws29-integration/index.js';",
    script: 'ws29',
    scriptCommand: 'node ./src/ws29-integration/cli.js',
    pureEntry: true,
    adapters: ['cli.js', 'runner.js'],
    nodeOnlyAdapters: ['cli.js', 'runner.js'],
    exports: {
      auditContactClaims: 'function',
      auditIndustryPreset: 'function',
      auditLinks: 'function',
      auditMarkupA11y: 'function',
      auditPreviewExportIntegrity: 'function',
      auditRouteBundle: 'function',
      auditScopedCssHtml: 'function',
      runNegativeChecks: 'function',
      scanForUnsupportedClaims: 'function',
      WS29_CONTRACT: 'object',
      WS29_WIRING_PATCH: 'object',
      WS29_CI_INTEGRATION: 'object'
    }
  },
  {
    id: 'WS30',
    name: 'independent adversarial review of guardrails',
    slice: 'ws30-independent',
    module: 'packages/site-spec/src/ws30-independent',
    entry: 'packages/site-spec/src/ws30-independent/review.js',
    readme: 'packages/site-spec/src/ws30-independent/README.md',
    testDir: 'packages/site-spec/test/ws30-independent',
    testGlob: 'packages/site-spec/test/ws30-independent/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws30-independent/*.test.mjs',
    packageExport: './ws30',
    exportTarget: './src/ws30-independent/review.js',
    reexportLine: null,
    script: null,
    scriptCommand: null,
    pureEntry: false,
    adapters: ['review.js'],
    nodeOnlyAdapters: ['review.js'],
    exports: {
      auditApprovalBoundary: 'function',
      auditUnavailableContact: 'function',
      auditStandaloneArtifacts: 'function'
    }
  },
  {
    id: 'WS31',
    name: 'owner review handoff',
    slice: 'ws31-write',
    module: 'packages/site-spec/src/ws31-write',
    entry: 'packages/site-spec/src/ws31-write/index.js',
    readme: 'packages/site-spec/src/ws31-write/README.md',
    testDir: 'packages/site-spec/test/ws31-write',
    testGlob: 'packages/site-spec/test/ws31-write/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws31-write/*.test.mjs',
    packageExport: './ws31',
    exportTarget: './src/ws31-write/index.js',
    reexportLine: "export * from './ws31-write/index.js';",
    script: 'ws31',
    scriptCommand: 'node ./src/ws31-write/cli.js',
    pureEntry: true,
    adapters: ['cli.js', 'exporter.js', 'runner.js', 'verify.js'],
    nodeOnlyAdapters: ['cli.js', 'exporter.js', 'runner.js', 'verify.js'],
    exports: {
      buildWs31OwnerReviewRegistry: 'function',
      buildWs31CompatibilityReport: 'function',
      buildWs31PerformanceReport: 'function',
      computeWs31HandoffDigest: 'function',
      buildWs31Handoff: 'function',
      validateWs31Handoff: 'function',
      renderWs31HandoffMarkdown: 'function',
      WS31_WIRING_PATCH: 'object',
      WS31_CI_INTEGRATION: 'object'
    }
  },
  {
    id: 'WS32',
    name: 'owner acceptance gate',
    slice: 'ws32-owner',
    module: 'packages/site-spec/src/ws32-owner',
    entry: 'packages/site-spec/src/ws32-owner/index.js',
    readme: 'packages/site-spec/src/ws32-owner/README.md',
    testDir: 'packages/site-spec/test/ws32-owner',
    testGlob: 'packages/site-spec/test/ws32-owner/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws32-owner/*.test.mjs',
    packageExport: './ws32',
    exportTarget: './src/ws32-owner/index.js',
    reexportLine: "export * from './ws32-owner/index.js';",
    script: 'ws32',
    scriptCommand: 'node ./src/ws32-owner/cli.js',
    pureEntry: true,
    adapters: ['cli.js', 'recorder.js', 'runner.js', 'verify.js'],
    nodeOnlyAdapters: ['cli.js', 'recorder.js', 'runner.js', 'verify.js'],
    exports: {
      buildOriginalDesignFacts: 'function',
      computeOriginalDesignDigest: 'function',
      buildOriginalDesignReview: 'function',
      buildCustomerOwnershipReview: 'function',
      evaluateWs32RollbackPlan: 'function',
      buildRollbackReview: 'function',
      computeWs32ReviewDigest: 'function',
      computeWs32DecisionRecordDigest: 'function',
      buildWs32Review: 'function',
      validateWs32Review: 'function',
      validateWs32OwnerDecision: 'function',
      buildWs32ReleaseIssueRequest: 'function',
      buildWs32DecisionRecord: 'function',
      validateWs32DecisionRecord: 'function',
      renderWs32ReviewMarkdown: 'function',
      renderWs32DecisionMarkdown: 'function',
      WS32_WIRING_PATCH: 'object',
      WS32_CI_INTEGRATION: 'object'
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
const REQUIRED_DOC_LINKS = [
  WIRING_CHECK,
  'tests/ws29-browser.spec.mjs',
  'playwright.config.mjs',
  '.github/workflows/onboarding-browser.yml',
  'tests/ws14-security/assert-probes.mjs',
  'packages/site-spec/src/ws18-industry/fixtures/industry-nonprofit.json',
  'packages/site-spec/src/ws18-industry/fixtures/industry-home-services.json',
  'packages/site-spec/src/ws18-industry/fixtures/industry-wellness-creator.json',
  'packages/site-spec/src/ws18-industry/fixtures/industry-professional-services.json',
  'packages/site-spec/src/ws19-multi/fixtures/multi-page-fieldnote.json',
  'packages/site-spec/src/ws19-multi/fixtures/single-page-signal.json',
  'packages/site-spec/src/ws25-approved/fixtures/sample-brief.json',
  'packages/site-spec/src/ws27-standalone/fixtures/host.json',
  'packages/site-spec/src/ws28-contact/fixtures/sample-config.json',
  'packages/site-spec/src/ws28-contact/fixtures/sample-fields.json',
  'packages/site-spec/src/ws28-contact/fixtures/sample-demo-config.json',
  'packages/site-spec/test/ws29-integration',
  'packages/site-spec/test/ws30-independent',
  'packages/site-spec/test/ws31-write',
  'packages/site-spec/test/ws32-owner'
];
const REUSED_PATHS = [
  'packages/site-spec/src/index.mjs',
  'packages/site-spec/index.mjs',
  'packages/site-spec/package.json',
  'packages/site-spec/config.mjs',
  'packages/site-spec/src/router.mjs',
  'packages/site-spec/start.mjs',
  'packages/site-spec/src/ws10-independent/review.mjs',
  'packages/site-spec/test/scaffold/skeleton.test.mjs',
  'packages/site-spec/design-system/index.mjs',
  'packages/site-spec/design-system/README.md',
  'packages/site-spec/src/ws5-implement/index.mjs',
  'packages/site-spec/src/ws6-implement/index.mjs',
  'packages/site-spec/src/ws17-registry/index.mjs',
  'packages/site-spec/src/ws18-industry/index.mjs',
  'packages/site-spec/src/ws19-multi/index.mjs',
  'packages/site-spec/src/ws20-local/index.mjs',
  'packages/site-spec/src/ws22-independent/contract.mjs',
  'packages/site-spec/src/ws23-verify/index.js',
  'packages/site-spec/src/ws24-security/index.js',
  'packages/site-spec/src/ws25-approved/index.js',
  'packages/site-spec/src/ws26-deterministic/index.js',
  'packages/site-spec/src/ws27-standalone/index.js',
  'packages/site-spec/src/ws27-standalone/repository.js',
  'packages/site-spec/src/ws27-standalone/exporter.js',
  'packages/site-spec/src/ws27-standalone/contract.js',
  'packages/site-spec/src/ws28-contact/index.js',
  'tests/ws29-browser.spec.mjs',
  'tests/ws14-security/assert-probes.mjs',
  'package.json',
  'package-lock.json',
  '.github/workflows/test.yml',
  '.github/workflows/onboarding-browser.yml',
  'playwright.config.mjs',
  'onboarding/worker.mjs',
  'onboarding/wrangler.jsonc',
  'onboarding/migrations',
  'onboarding/website-zip.mjs',
  'onboarding/zip-artifacts.mjs',
  'distribution/release-matrix.json',
  'site/render-site.mjs',
  'site/draft-site.mjs',
  'site/render-site-bundle.mjs',
  'scripts/export-preview.mjs',
  'scripts/serve-preview.mjs',
  'pipeline/provision-site.mjs',
  'pipeline/verify-site.mjs',
  'src/ws3-define/safety.mjs',
  'docs/M0_DEFINE_WIRING.md',
  'docs/M2_ENGINE_WIRING.md',
  'docs/M3_CATALOG_WIRING.md',
  'docs/M4_WEBSITE_WIRING.md',
  'docs/M5_WEBSITE_WIRING.md',
  'docs/contracts/WS1-READ.md',
  'docs/contracts/WS2-DEFINE.md',
  'docs/contracts/WS3-DEFINE.md',
  'docs/contracts/WS4-DESIGN-SYSTEM.md',
  'src/ws1-read/index.mjs',
  'src/ws2-define/index.mjs',
  'src/ws3-define/index.mjs'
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
  'site/draft-site.mjs',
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
const M6_FORBIDDEN_PREFIXES = [
  'packages/site-spec/',
  ...STREAMS.map(stream => stream.module + '/')
];
const M6_FORBIDDEN_TOKENS = [
  ...STREAMS.map(stream => stream.slice),
  ...STREAMS.map(stream => stream.id.toLowerCase()),
  'm6-website'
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

function dynamicImportSpecifiersOf(text) {
  return [...text.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)].map(match => match[1]);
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
      if (M6_FORBIDDEN_PREFIXES.some(prefix => resolved === prefix || resolved.startsWith(prefix))) {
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

test('existing CI entry points run every M6 website suite, the WS29 browser spec and the wiring guard', () => {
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
    'the Playwright config must keep scanning tests/ for the WS29 browser spec');
  assert.equal(existsSync(join(ROOT, 'tests/ws29-browser.spec.mjs')), true);
  assert.match(read('tests/ws29-browser.spec.mjs'), /packages\/site-spec\/test\/ws29-integration\/browser-check\.mjs/);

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

test('each M6 slice entry exports its documented surface through the wired package entry', async () => {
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
      assert.strictEqual(packageEntry[symbol], stream.reexportLine ? index[symbol] : undefined,
        `the package entry must expose ${stream.id} export ${symbol} only when re-exported`);
    }

    const source = read(stream.entry);
    if (stream.pureEntry) {
      assert.doesNotMatch(source, /\bfrom\s+['"]node:/, `${stream.entry} must not import Node built-ins`);
      assert.doesNotMatch(source, /\bfetch\s*\(/, `${stream.entry} must not call fetch`);
      assert.doesNotMatch(source, /\bimport\s*\(/, `${stream.entry} must not dynamically import`);
      for (const adapter of stream.nodeOnlyAdapters) {
        assert.equal(specifiersOf(source).includes('./' + adapter), false,
          `${stream.entry} must not re-export Node-only adapter ${adapter}`);
      }
      for (const match of source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) {
        assert.match(match[1], /^\.{1,2}\/[\w./-]+\.(?:mjs|js)$/,
          `${stream.entry} may only import relative slice modules: ${match[1]}`);
      }
    } else {
      // WS30 intentionally has no separate pure core: review.js is a Node-only
      // adversarial review module and stays fetch/dynamic-import free.
      assert.doesNotMatch(source, /\bfetch\s*\(/, `${stream.entry} must not call fetch`);
      assert.doesNotMatch(source, /\bimport\s*\(/, `${stream.entry} must not dynamically import`);
    }

    if (stream.reexportLine) {
      assert.equal(sharedIndex.split(stream.reexportLine).length, 2,
        `packages/site-spec/src/index.mjs must re-export ${stream.slice} exactly once`);
    } else {
      assert.equal(specifiersOf(sharedIndex).some(specifier => specifier.includes(stream.slice)), false,
        `packages/site-spec/src/index.mjs must not re-export Node-only ${stream.slice}`);
    }
    assert.equal(packageManifest.exports[stream.packageExport], stream.exportTarget);
    const exportTarget = resolve(ROOT, 'packages/site-spec', packageManifest.exports[stream.packageExport]);
    assert.ok(existsSync(exportTarget), `${stream.packageExport} export target must exist`);
    if (stream.script) {
      assert.equal(packageManifest.scripts[stream.script], stream.scriptCommand);
      const scriptTarget = packageManifest.scripts[stream.script].replace(/^node\s+/, '');
      assert.ok(existsSync(resolve(ROOT, 'packages/site-spec', scriptTarget)),
        `${stream.script} script target must exist`);
    } else {
      assert.equal(Object.hasOwn(packageManifest.scripts, 'ws30'), false,
        'WS30 has no CLI script and must not gain a fake script');
    }
  }

  assert.equal(typeof packageEntry.createDesignSystem, 'function');
  assert.equal(typeof packageEntry.validateSiteSpec, 'function');
  assert.equal(typeof packageEntry.composeSite, 'function');
  assert.equal(typeof packageEntry.buildReviewReport, 'function');
  assert.equal(typeof packageEntry.verifyOwnerApproval, 'function');
  assert.equal(packageEntry.WS17_MODULE_REGISTRY.moduleIds.length, 35);
  assert.equal(new Set(packageEntry.WS17_VARIANT_IDS.map(id => id.split('.')[0])).size, 18);
  assert.deepEqual(packageEntry.router.listAreas(), [],
    'the package router must stay empty with no routed mounts');
  assert.deepEqual(packageEntry.PACKAGE_CONFIG.areas, []);
});

test('M6 .js core modules stay pure ESM and Node-only adapters stay isolated', () => {
  for (const stream of STREAMS) {
    const files = readdirSync(join(ROOT, stream.module)).filter(name => name.endsWith('.js')).sort();
    assert.ok(files.length > 0, `${stream.module} must contain .js ESM source`);
    for (const file of files) {
      const path = `${stream.module}/${file}`;
      const source = read(path);
      const specs = specifiersOf(source);
      assert.doesNotMatch(source, /\bfetch\s*\(/, `${path} must not call fetch`);
      for (const dynamicSpecifier of dynamicImportSpecifiersOf(source)) {
        assert.ok(dynamicSpecifier.startsWith('.'),
          `${path} may only dynamically import relative modules: ${dynamicSpecifier}`);
      }
      if (stream.adapters.includes(file)) {
        for (const specifier of specs) {
          assert.ok(specifier.startsWith('.') || specifier.startsWith('node:'),
            `${path} adapter may only import relative modules or node built-ins: ${specifier}`);
        }
        continue;
      }
      assert.doesNotMatch(source, /\bfrom\s+['"]node:/, `${path} core must not import Node built-ins`);
      assert.doesNotMatch(source, /\bimport\s*\(/, `${path} core must not dynamically import`);
      for (const specifier of specs) {
        assert.ok(specifier.startsWith('.'), `${path} core may only import relative modules: ${specifier}`);
      }
    }
  }
  for (const [entry, forbidden] of [
    ['packages/site-spec/src/ws29-integration/index.js', ['runner.js', 'cli.js']],
    ['packages/site-spec/src/ws31-write/index.js', ['runner.js', 'exporter.js', 'verify.js', 'cli.js']],
    ['packages/site-spec/src/ws32-owner/index.js', ['runner.js', 'recorder.js', 'verify.js', 'cli.js']]
  ]) {
    const specs = specifiersOf(read(entry));
    for (const adapter of forbidden) {
      assert.equal(specs.includes('./' + adapter), false,
        `${entry} must keep Node-only ${adapter} outside the pure re-export`);
    }
  }
});

test('the shared indexes link every M6 website stream, the wiring record and the wiring check, and links resolve', () => {
  for (const doc of SHARED_DOCS) {
    const text = read(doc);
    assert.ok(text.includes(HUB), `${doc} must link the #313 hub`);
    assert.ok(text.includes(WORK_THREAD), `${doc} must link work thread #422`);
    assert.ok(text.includes('M6_WEBSITE_WIRING.md'), `${doc} must link the M6 website wiring record`);
    assert.ok(text.includes('m6-website-wiring-check.mjs'), `${doc} must link the M6 website wiring check`);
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
  assert.ok(docsIndex.includes('M6_WEBSITE_WIRING.md'));
  assert.ok(docsIndex.includes('m6-website-wiring-check.mjs'));

  for (const doc of [WIRING_DOC, 'packages/site-spec/README.md', ...PACKAGE_DOCS]) {
    assertDocLinks(doc);
  }
});

test('the wiring record maps index, router, app config and migration surfaces and records non-applicable surfaces', () => {
  const doc = read(WIRING_DOC);
  assert.ok(doc.includes(HUB), 'wiring record must link the #313 hub');
  assert.ok(doc.includes(WORK_THREAD), 'wiring record must link work thread #422');
  assert.ok(doc.includes('M6_WEBSITE_WIRING.md'), 'wiring record must name itself');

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
    'npm workspaces',
    'packages/design-system',
    'packages/site-engine',
    'src/design-renderer',
    'owner approval',
    'owner acceptance',
    'offline',
    'loopback',
    'release-matrix'
  ]) {
    assert.ok(doc.includes(surface), `wiring record must document ${surface}`);
  }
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
  const m6WranglerVars = Object.keys(wrangler.vars).filter(name =>
    /^(?:M6|WS29|WS3[0-2]|HANDOFF|OWNER|ACCEPTANCE|PILOT|RELEASE_ISSUE|SITE_SPEC|SITE-SPEC|DESIGN|RENDERER|PACKAGE)/i.test(name));
  assert.deepEqual(m6WranglerVars, [], 'M6 website wiring must add no Wrangler key, flag or binding');

  assert.deepEqual(migrations, [...EXISTING_MIGRATIONS].sort(),
    'M6 website wiring must add or remove no onboarding D1 migration');

  assert.deepEqual(Object.keys(matrix.surfaces).sort(), [
    'browser_manual',
    'browser_zip',
    'chatgpt_connector',
    'claude_plugin',
    'customer_owned_assistant',
    'portable_skill',
    'shared_mcp_api',
    'site_updates'
  ], 'M6 website wiring must add no release-matrix surface');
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
      ...M6_FORBIDDEN_TOKENS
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
    'onboarding/worker.mjs must not reach any M6 website site-spec module');
  assert.ok(graph.visited.includes('onboarding/launch-jobs.mjs'));
});

test('the Worker import guard fails closed on a direct or transitive M6 website slice import', () => {
  const byPath = sourceIndex();
  const workerText = byPath.get('onboarding/worker.mjs');
  assert.equal(typeof workerText, 'string');

  const direct = walkWorkerGraph({
    byPath,
    overrides: new Map([['onboarding/worker.mjs',
      workerText + "\nimport '../packages/site-spec/src/ws29-integration/index.js';\n"]])
  });
  assert.deepEqual(direct.offending, ['packages/site-spec/src/ws29-integration/index.js'],
    'a direct relative M6 website import must be caught');

  const intermediatePath = 'onboarding/launch-jobs.mjs';
  const intermediateText = byPath.get(intermediatePath);
  assert.equal(typeof intermediateText, 'string');
  const transitive = walkWorkerGraph({
    byPath,
    overrides: new Map([[intermediatePath,
      intermediateText + "\nimport '../packages/site-spec/src/ws31-write/index.js';\n"]])
  });
  assert.deepEqual(transitive.offending, ['packages/site-spec/src/ws31-write/index.js'],
    'an M6 website import behind an intermediate Worker module must be caught');
});

test('wired M6 contracts stay offline, non-production and never auto-promote or broaden effects', () => {
  assert.equal(packageEntry.WS29_CONTRACT.productionWired, false);
  assert.equal(packageEntry.WS29_CONTRACT.productionSideEffects, false);
  assert.equal(packageEntry.WS29_SCOPE.ownerAcceptanceRecorded, false);
  assert.equal(packageEntry.WS29_GROUP_IDS.length, 15);
  assert.equal(packageEntry.WS29_VERTICAL_PRESETS.length, 4);
  assert.equal(packageEntry.WS29_REPEATED_PRESET.id, 'nonprofit-repeated');
  assert.equal(packageEntry.WS29_ROUTE_FIXTURES.length, 2);
  assert.equal(packageEntry.WS29_CI_INTEGRATION.ciEditRequired, false);
  assert.equal(packageEntry.WS29_CI_INTEGRATION.discoveredTestGlob,
    'packages/site-spec/test/ws29-integration/*.test.mjs');
  assert.ok(packageEntry.WS29_WIRING_PATCH.some(entry =>
    entry.file === '.github/workflows/test.yml' && entry.action === 'none-required'));
  const registry = packageEntry.buildWs31OwnerReviewRegistry();
  assert.equal(registry.productionWired, false);
  assert.equal(registry.ownerAcceptanceRecorded, false);
  assert.ok(registry.streams.every(entry => entry.productionWired === false));
  assert.ok(registry.docs.some(entry =>
    entry.path === 'docs/M6_WEBSITE_WIRING.md' && entry.kind === 'proposed-wiring-record'));
  assert.equal(packageEntry.WS31_SCOPE.productionWired, false);
  assert.equal(packageEntry.WS31_SCOPE.ownerAcceptanceRecorded, false);
  assert.equal(packageEntry.WS31_SCOPE.releaseMatrixChanged, false);
  assert.equal(packageEntry.WS31_PILOT_PROPOSAL.started, false);
  assert.equal(packageEntry.WS31_PILOT_PROPOSAL.startsAutomatically, false);
  assert.equal(packageEntry.WS31_INDEPENDENT_ACCEPTANCE_PROPOSAL.started, false);
  assert.equal(packageEntry.WS31_INDEPENDENT_ACCEPTANCE_PROPOSAL.startsAutomatically, false);
  assert.equal(packageEntry.WS31_ROLLBACK_PROCEDURE.releaseMatrixTouched, false);
  for (const flag of packageEntry.WS31_FEATURE_FLAGS) {
    assert.equal(flag.enabledByHandoff, false, flag.id);
    assert.equal(flag.requiresOptIn, true, flag.id);
  }
  assert.equal(packageEntry.WS31_CI_INTEGRATION.ciEditRequired, false);
  assert.equal(packageEntry.WS31_WIRING_PATCH.find(entry =>
    entry.file === 'distribution/release-matrix.json').action, 'none');
  assert.equal(packageEntry.WS31_WIRING_PATCH.find(entry =>
    entry.file === '.github/workflows/test.yml').action, 'none-required');

  for (const value of Object.values(packageEntry.WS32_EFFECTS_POLICY)) {
    assert.equal(value, false, 'every WS32 effect must stay explicitly false');
  }
  assert.equal(packageEntry.WS32_SCOPE.productionWired, false);
  assert.equal(packageEntry.WS32_SCOPE.autoPromotion, false);
  assert.equal(packageEntry.WS32_SCOPE.pilotStarted, false);
  assert.equal(packageEntry.WS32_SCOPE.releaseIssueCreated, false);
  assert.equal(packageEntry.WS32_SCOPE.releaseMatrixChanged, false);
  assert.equal(packageEntry.WS32_ROLLBACK_PLAN.productionRollbackRequired, false);
  assert.equal(packageEntry.WS32_ROLLBACK_PLAN.dataRollbackRequired, false);
  assert.equal(packageEntry.WS32_ROLLBACK_PLAN.releaseMatrixTouched, false);
  assert.equal(packageEntry.WS32_ROLLBACK_PLAN.removesOnlyOwnedPaths, true);
  assert.equal(packageEntry.evaluateWs32RollbackPlan(packageEntry.WS32_ROLLBACK_PLAN).ok, true);
  assert.equal(packageEntry.WS32_RELEASE_ISSUE_POLICY.automaticCreation, false);
  assert.equal(packageEntry.WS32_RELEASE_ISSUE_POLICY.createsIssue, false);
  assert.equal(packageEntry.WS32_RELEASE_ISSUE_POLICY.requiresApprovedDecision, true);
  assert.equal(packageEntry.WS32_WIRING_PATCH.find(entry =>
    entry.file === 'distribution/release-matrix.json').action, 'none');
  assert.equal(packageEntry.WS32_WIRING_PATCH.find(entry =>
    entry.file === '.github/workflows/test.yml').action, 'none-required');
  assert.equal(packageEntry.WS32_CI_INTEGRATION.ciEditRequired, false);
  assert.equal(packageEntry.WS32_CI_INTEGRATION.discoveredTestGlob,
    'packages/site-spec/test/ws32-owner/*.test.mjs');

  const designs = packageEntry.buildOriginalDesignFacts();
  assert.deepEqual(designs.presets.ids, ['fieldnote', 'signal']);
  assert.equal(designs.presets.tokenCount, 63);
  assert.equal(designs.catalog.variantCount, 35);
  assert.ok(packageEntry.resolveNativeSiteSpecAdapter().active === false);
});

test('the package root entry resolves without any Node built-in (WS30 stays on ./ws30)', () => {
  const seen = new Set();
  const offenders = [];
  const walk = file => {
    // A missing path is text inside a generated-source string; a real one would fail the import above.
    if (seen.has(file) || !existsSync(file)) return;
    seen.add(file);
    for (const [, specifier] of readFileSync(file, 'utf8')
      .matchAll(/^(?:import\s*|(?:import|export)\b[^'";=(]*?\bfrom\s*)['"]([^'"]+)['"]/gm)) {
      if (specifier.startsWith('.')) walk(resolve(dirname(file), specifier));
      else offenders.push(`${relative(ROOT, file)} -> ${specifier}`);
    }
  };
  walk(resolve(ROOT, 'packages/site-spec/index.mjs'));
  assert.ok(seen.size > 50, 'the walk must cover the real entry graph');
  assert.deepEqual(offenders, []);
});

test('wired M6 trust boundaries refuse stale or substituted evidence and callbacks without side effects', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error('network is forbidden');
  };
  try {
    // WS30's unavailable/demo contact states stay non-submittable with no send/verify.
    auditUnavailableContact();

    // WS32 pure validation refuses callbacks and accessors without invoking them.
    let invoked = 0;
    const callbackDecision = {
      schema: packageEntry.WS32_OWNER_DECISION_SCHEMA,
      version: packageEntry.WS32_OWNER_DECISION_VERSION,
      get notes() {
        invoked += 1;
        return 'should never be read';
      }
    };
    const callbackResult = packageEntry.validateWs32OwnerDecision(callbackDecision, {});
    assert.equal(callbackResult.ok, false);
    assert.ok(callbackResult.errors.some(entry => entry.code === 'callback_not_allowed'));
    assert.equal(invoked, 0, 'WS32 must not invoke callback or accessor fields');

    const functionDecision = packageEntry.validateWs32OwnerDecision({
      schema: packageEntry.WS32_OWNER_DECISION_SCHEMA,
      version: packageEntry.WS32_OWNER_DECISION_VERSION,
      reviewDigest: () => {
        invoked += 1;
        return 'f'.repeat(64);
      }
    }, {});
    assert.equal(functionDecision.ok, false);
    assert.ok(functionDecision.errors.some(entry => entry.code === 'callback_not_allowed'));
    assert.equal(invoked, 0);

    // Stale/substituted/empty artifacts are refused by the pure WS31/WS32 validators.
    const staleHandoff = packageEntry.validateWs31Handoff({});
    assert.equal(staleHandoff.ok, false);
    const staleReview = packageEntry.validateWs32Review({});
    assert.equal(staleReview.ok, false);
    const staleRecord = packageEntry.validateWs32DecisionRecord({});
    assert.equal(staleRecord.ok, false);

    // Synthetic stale owner decision without a matching review/commit is refused.
    const staleDecision = packageEntry.validateWs32OwnerDecision({
      schema: packageEntry.WS32_OWNER_DECISION_SCHEMA,
      version: packageEntry.WS32_OWNER_DECISION_VERSION,
      notice: packageEntry.WS32_DECISION_NOTICE,
      scope: packageEntry.WS32_DECISION_SCOPE,
      reviewer: 'Synthetic Test Owner',
      role: 'Test fixture',
      decision: 'approved',
      recordedAt: '2026-12-31',
      exactCommit: 'a'.repeat(40),
      handoffDigest: 'b'.repeat(64),
      reviewDigest: 'c'.repeat(64),
      requestSeparateReleaseIssue: false,
      notes: 'stale synthetic fixture'
    }, {});
    assert.equal(staleDecision.ok, false);

    // WS29 pure claim, CSS and link guards refuse unsafe output; honest negation is allowed.
    assert.equal(packageEntry.scanForUnsupportedClaims(
      '<html><body><form action="/checkout"><button>Buy now</button></form></body></html>'
    ).ok, false);
    assert.equal(packageEntry.scanForUnsupportedClaims(
      '<html><body><p>Offline mock only: nothing was sent and no provider was called.</p></body></html>',
      { allowSubmittedNotice: true }
    ).ok, true);
    const appearance = { preset: 'fieldnote', colorMode: 'light', density: 'comfortable' };
    assert.equal(packageEntry.auditScopedCssHtml(
      '<div class="lo-root" data-lo-scope="lo-0123456789ab"><style>body{color:red}</style></div>',
      { appearance }
    ).ok, false);
    const routeMap = new Map([['/', { localPath: 'index.html', path: 'public/index.html' }]]);
    const files = new Map([['index.html', '<a href="https://evil.example">x</a>']]);
    assert.equal(packageEntry.auditLinks({
      pages: [{ label: 'bad', html: files.get('index.html'), urlPath: '/' }],
      routeMap,
      filesByLocalPath: files,
      contactEmail: 'hello@example.example'
    }).ok, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(fetchCalls, 0, 'M6 wired trust boundaries must make no network or provider call');
});
