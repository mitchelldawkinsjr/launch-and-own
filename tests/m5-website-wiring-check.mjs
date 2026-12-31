// M5 website-milestone wiring verification (hub #313, work thread #403).
//
// Keeps the six M5 site-spec streams linked from the shared files that make
// them real: the package entry/exports, the shared documentation indexes, the
// existing site-spec CI job and the root `tests/*-check.mjs` npm test glob. It
// proves the milestone stays offline and non-production: no Worker route or
// import, no Wrangler key/binding/route value change, no D1 migration, no new
// runtime dependency or npm workspace, and no release-matrix change. It also
// checks M5 `.js` core purity/adapter isolation and exercises the wired M5
// trust boundaries through the shared package entry, asserting refusals never
// invoke a provider, export sink or mutation callback.
//
// It does not call a provider and does not change runtime behavior.
//
// Run: node --test tests/m5-website-wiring-check.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as packageEntry from '../packages/site-spec/index.mjs';
import { collectEngineSourceFiles } from '../packages/site-spec/src/ws27-standalone/repository.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFileSync(join(ROOT, path), 'utf8');
const json = path => JSON.parse(read(path));
const sha256 = value => createHash('sha256').update(value).digest('hex');
const canonicalJson = value => {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
};

const HUB = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313';
const WORK_THREAD = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/403';
const WIRING_DOC = 'docs/M5_WEBSITE_WIRING.md';
const WIRING_CHECK = 'tests/m5-website-wiring-check.mjs';

const STREAMS = [
  {
    id: 'WS23',
    name: 'M2/M4 acceptance verification, boundary map, opt-in native adapter, allowed paths and rollback',
    slice: 'ws23-verify',
    module: 'packages/site-spec/src/ws23-verify',
    entry: 'packages/site-spec/src/ws23-verify/index.js',
    readme: 'packages/site-spec/src/ws23-verify/README.md',
    testDir: 'packages/site-spec/test/ws23-verify',
    testGlob: 'packages/site-spec/test/ws23-verify/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws23-verify/*.test.mjs',
    packageExport: './ws23',
    script: 'ws23',
    scriptCommand: 'node ./src/ws23-verify/cli.js',
    exports: {
      validateNativeSiteSpecAdapterConfig: 'function',
      resolveNativeSiteSpecAdapter: 'function',
      evaluateContractVersions: 'function',
      evaluateBoundaryMap: 'function',
      buildWs23VerificationReport: 'function',
      WS23_WIRING_PATCH: 'object',
      WS23_CI_INTEGRATION: 'object'
    }
  },
  {
    id: 'WS24',
    name: 'security/ownership review and exact export consent boundary',
    slice: 'ws24-security',
    module: 'packages/site-spec/src/ws24-security',
    entry: 'packages/site-spec/src/ws24-security/index.js',
    readme: 'packages/site-spec/src/ws24-security/ADR.md',
    testDir: 'packages/site-spec/test/ws24-security',
    testGlob: 'packages/site-spec/test/ws24-security/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws24-security/*.test.mjs',
    packageExport: './ws24',
    script: 'ws24',
    scriptCommand: 'node ./src/ws24-security/index.js',
    exports: {
      review: 'function',
      exportApproved: 'function',
      artifactManifest: 'function',
      scope: 'string'
    }
  },
  {
    id: 'WS25',
    name: 'approved offline onboarding/business brief to site-spec adapter',
    slice: 'ws25-approved',
    module: 'packages/site-spec/src/ws25-approved',
    entry: 'packages/site-spec/src/ws25-approved/index.js',
    readme: 'packages/site-spec/src/ws25-approved/README.md',
    testDir: 'packages/site-spec/test/ws25-approved',
    testGlob: 'packages/site-spec/test/ws25-approved/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws25-approved/*.test.mjs',
    packageExport: './ws25',
    script: 'ws25',
    scriptCommand: 'node ./src/ws25-approved/cli.js',
    exports: {
      adaptManualBriefToSiteSpec: 'function',
      adaptBriefToSiteSpec: 'function',
      describeBriefAdapterPlan: 'function',
      validateBusinessBrief: 'function',
      WS25_WIRING_PATCH: 'object',
      WS25_CI_INTEGRATION: 'object'
    }
  },
  {
    id: 'WS26',
    name: 'deterministic generation and exact preview',
    slice: 'ws26-deterministic',
    module: 'packages/site-spec/src/ws26-deterministic',
    entry: 'packages/site-spec/src/ws26-deterministic/index.js',
    readme: 'packages/site-spec/src/ws26-deterministic/README.md',
    testDir: 'packages/site-spec/test/ws26-deterministic',
    testGlob: 'packages/site-spec/test/ws26-deterministic/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws26-deterministic/*.test.mjs',
    packageExport: './ws26',
    script: 'ws26',
    scriptCommand: 'node ./src/ws26-deterministic/cli.js',
    exports: {
      generateExactPreview: 'function',
      generateBriefExactPreview: 'function',
      verifyExactPreview: 'function',
      exportApprovedModular: 'function',
      WS26_WIRING_PATCH: 'object',
      WS26_CI_INTEGRATION: 'object'
    }
  },
  {
    id: 'WS27',
    name: 'standalone customer-owned source and static build export',
    slice: 'ws27-standalone',
    module: 'packages/site-spec/src/ws27-standalone',
    entry: 'packages/site-spec/src/ws27-standalone/index.js',
    readme: 'packages/site-spec/src/ws27-standalone/README.md',
    testDir: 'packages/site-spec/test/ws27-standalone',
    testGlob: 'packages/site-spec/test/ws27-standalone/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws27-standalone/*.test.mjs',
    packageExport: './ws27',
    script: 'ws27',
    scriptCommand: 'node ./src/ws27-standalone/cli.js',
    exports: {
      createStandaloneExport: 'function',
      verifyStandaloneExport: 'function',
      exportApprovedStandalone: 'function',
      toStaticZipImportFiles: 'function',
      toPublicationFiles: 'function',
      WS27_WIRING_PATCH: 'object',
      WS27_CI_INTEGRATION: 'object'
    }
  },
  {
    id: 'WS28',
    name: 'opt-in contact integration adapter',
    slice: 'ws28-contact',
    module: 'packages/site-spec/src/ws28-contact',
    entry: 'packages/site-spec/src/ws28-contact/index.js',
    readme: 'packages/site-spec/src/ws28-contact/README.md',
    testDir: 'packages/site-spec/test/ws28-contact',
    testGlob: 'packages/site-spec/test/ws28-contact/*.test.mjs',
    docCommand: 'node --test packages/site-spec/test/ws28-contact/*.test.mjs',
    packageExport: './ws28',
    script: 'ws28',
    scriptCommand: 'node ./src/ws28-contact/cli.js',
    exports: {
      validateContactIntegrationConfig: 'function',
      resolveContactIntegration: 'function',
      validateContactFields: 'function',
      simulateContactSubmission: 'function',
      renderContactPage: 'function',
      verifyContactSubmission: 'function',
      WS28_WIRING_PATCH: 'object',
      WS28_CI_INTEGRATION: 'object'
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
  'packages/site-spec/src/ws25-approved/fixtures/sample-brief.json',
  'packages/site-spec/src/ws26-deterministic/fixtures/host.json',
  'packages/site-spec/src/ws27-standalone/fixtures/host.json',
  'packages/site-spec/src/ws28-contact/fixtures/sample-config.json',
  'packages/site-spec/test/ws23-verify',
  'packages/site-spec/test/ws24-security',
  'packages/site-spec/test/ws25-approved',
  'packages/site-spec/test/ws26-deterministic',
  'packages/site-spec/test/ws27-standalone',
  'packages/site-spec/test/ws28-contact'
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
  'packages/site-spec/src/ws15-conversion/index.mjs',
  'packages/site-spec/src/ws22-independent/cli.mjs',
  'package.json',
  'package-lock.json',
  '.github/workflows/test.yml',
  'onboarding/worker.mjs',
  'onboarding/wrangler.jsonc',
  'onboarding/migrations',
  'onboarding/website-zip.mjs',
  'onboarding/zip-artifacts.mjs',
  'onboarding/zip-preview-worker.mjs',
  'onboarding/zip-preview-access.mjs',
  'onboarding/launch-jobs.mjs',
  'onboarding/ws7-forms/standard-form.mjs',
  'onboarding/ws7-forms/proof.mjs',
  'distribution/release-matrix.json',
  'site/render-site.mjs',
  'site/draft-site.mjs',
  'site/render-site-bundle.mjs',
  'scripts/export-preview.mjs',
  'scripts/serve-preview.mjs',
  'pipeline/provision-imported-site.mjs',
  'pipeline/plan-customer.mjs',
  'pipeline/provision-site.mjs',
  'pipeline/verify-site.mjs',
  'pipeline/launch-site.mjs',
  'pipeline/publish-site-files.mjs',
  'pipeline/propose-site-update.mjs',
  'pipeline/managed-site-tree-preflight.mjs',
  'pipeline/site-files-proposal.mjs',
  'pipeline/reviewed-homepage-revert.mjs',
  'pipeline/site-update-read.mjs',
  'pipeline/forms-provider-plan.mjs',
  'pipeline/forms-cost-privacy-approval.mjs',
  'pipeline/turnstile-form-review.mjs',
  'pipeline/customer-form-worker-source.mjs',
  'src/ws3-define/safety.mjs',
  'docs/M0_DEFINE_WIRING.md',
  'docs/M2_ENGINE_WIRING.md',
  'docs/M3_CATALOG_WIRING.md',
  'docs/M4_WEBSITE_WIRING.md',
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
const M5_ADAPTER_FILES = new Set(['cli.js', 'exporter.js', 'repository.js', 'toolkit.js']);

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
const M5_FORBIDDEN_PREFIXES = [
  'packages/site-spec/',
  ...STREAMS.map(stream => stream.module + '/')
];
const M5_FORBIDDEN_TOKENS = [
  ...STREAMS.map(stream => stream.slice),
  ...STREAMS.map(stream => stream.id.toLowerCase()),
  'native-site-spec'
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
      if (M5_FORBIDDEN_PREFIXES.some(prefix => resolved === prefix || resolved.startsWith(prefix))) {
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

function makeHost(fixturePath) {
  const fixture = json(fixturePath);
  return {
    session: { ...fixture.session },
    site: { ...fixture.site },
    config: { ...fixture.config }
  };
}

test('existing CI entry points run every M5 website suite and the wiring guard', () => {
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

test('each M5 slice entry exports its documented pure surface through the wired package entry', async () => {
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
    assert.doesNotMatch(source, /(?:from\s+['"]\.\/)(?:cli|exporter|toolkit)\.js['"]/,
      `${stream.entry} must not re-export Node-only adapters`);
    for (const match of source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) {
      assert.match(match[1], /^\.{1,2}\/[\w./-]+\.(?:mjs|js)$/,
        `${stream.entry} may only import relative slice modules: ${match[1]}`);
    }

    const exportLine = `export * from './${stream.slice}/index.js';`;
    assert.equal(sharedIndex.split(exportLine).length, 2,
      `packages/site-spec/src/index.mjs must re-export ${stream.slice} exactly once`);
    assert.equal(packageManifest.exports[stream.packageExport], `./src/${stream.slice}/index.js`);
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
  assert.equal(packageEntry.WS17_MODULE_REGISTRY.moduleIds.length, 35);
  assert.equal(new Set(packageEntry.WS17_VARIANT_IDS.map(id => id.split('.')[0])).size, 18);
  assert.deepEqual(packageEntry.router.listAreas(), [],
    'the package router must stay empty with no routed mounts');
  assert.deepEqual(packageEntry.PACKAGE_CONFIG.areas, []);
});

test('M5 .js core modules stay pure ESM and Node-only adapters stay isolated', () => {
  for (const stream of STREAMS) {
    const files = readdirSync(join(ROOT, stream.module)).filter(name => name.endsWith('.js')).sort();
    assert.ok(files.length > 0, `${stream.module} must contain .js ESM source`);
    for (const file of files) {
      const path = `${stream.module}/${file}`;
      const source = read(path);
      const specs = specifiersOf(source);
      if (M5_ADAPTER_FILES.has(file)) {
        assert.doesNotMatch(source, /\bfetch\s*\(/, `${path} adapter must not call fetch`);
        assert.doesNotMatch(source, /\bimport\s*\(/, `${path} adapter must not dynamically import`);
        for (const specifier of specs) {
          assert.ok(specifier.startsWith('.') || specifier.startsWith('node:'),
            `${path} adapter may only import relative modules or node built-ins: ${specifier}`);
        }
        continue;
      }
      assert.doesNotMatch(source, /\bfrom\s+['"]node:/, `${path} core must not import Node built-ins`);
      assert.doesNotMatch(source, /\bfetch\s*\(/, `${path} core must not call fetch`);
      assert.doesNotMatch(source, /\bimport\s*\(/, `${path} core must not dynamically import`);
      for (const specifier of specs) {
        assert.ok(specifier.startsWith('.'), `${path} core may only import relative modules: ${specifier}`);
      }
    }
  }
  const ws28Index = read('packages/site-spec/src/ws28-contact/index.js');
  assert.equal(specifiersOf(ws28Index).includes('./toolkit.js'), false,
    'the WS28 Node-only toolkit bridge must stay outside the pure re-export');
  assert.equal(specifiersOf(ws28Index).includes('./cli.js'), false,
    'the WS28 CLI must stay outside the pure re-export');
});

test('the shared indexes link every M5 website stream, the wiring record and the wiring check, and links resolve', () => {
  for (const doc of SHARED_DOCS) {
    const text = read(doc);
    assert.ok(text.includes(HUB), `${doc} must link the #313 hub`);
    assert.ok(text.includes('M5_WEBSITE_WIRING.md'), `${doc} must link the M5 website wiring record`);
    assert.ok(text.includes('m5-website-wiring-check.mjs'), `${doc} must link the M5 website wiring check`);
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
  assert.ok(docsIndex.includes('M5_WEBSITE_WIRING.md'));
  assert.ok(docsIndex.includes('m5-website-wiring-check.mjs'));

  for (const doc of [WIRING_DOC, 'packages/site-spec/README.md', ...PACKAGE_DOCS]) {
    assertDocLinks(doc);
  }
});

test('the wiring record maps index, router, app config and migration surfaces and records non-applicable surfaces', () => {
  const doc = read(WIRING_DOC);
  assert.ok(doc.includes(HUB), 'wiring record must link the #313 hub');
  assert.ok(doc.includes(WORK_THREAD), 'wiring record must link work thread #403');
  assert.ok(doc.includes('M5_WEBSITE_WIRING.md'), 'wiring record must name itself');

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
    'offline',
    'loopback'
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
  const m5WranglerVars = Object.keys(wrangler.vars).filter(name =>
    /^(?:M5|WS2[3-8]|NATIVE|BRIEF|EXACT_PREVIEW|STANDALONE|CONTACT_ADAPTER|SITE_SPEC|SITE-SPEC|DESIGN|RENDERER|PACKAGE)/i.test(name));
  assert.deepEqual(m5WranglerVars, [], 'M5 website wiring must add no Wrangler key, flag or binding');

  assert.deepEqual(migrations, [...EXISTING_MIGRATIONS].sort(),
    'M5 website wiring must add or remove no onboarding D1 migration');

  assert.deepEqual(Object.keys(matrix.surfaces).sort(), [
    'browser_manual',
    'browser_zip',
    'chatgpt_connector',
    'claude_plugin',
    'customer_owned_assistant',
    'portable_skill',
    'shared_mcp_api',
    'site_updates'
  ], 'M5 website wiring must add no release-matrix surface');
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
      ...M5_FORBIDDEN_TOKENS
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
    'onboarding/worker.mjs must not reach any M5 website site-spec module');
  assert.ok(graph.visited.includes('onboarding/launch-jobs.mjs'));
});

test('the Worker import guard fails closed on a direct or transitive M5 website slice import', () => {
  const byPath = sourceIndex();
  const workerText = byPath.get('onboarding/worker.mjs');
  assert.equal(typeof workerText, 'string');

  const direct = walkWorkerGraph({
    byPath,
    overrides: new Map([['onboarding/worker.mjs',
      workerText + "\nimport '../packages/site-spec/src/ws23-verify/index.js';\n"]])
  });
  assert.deepEqual(direct.offending, ['packages/site-spec/src/ws23-verify/index.js'],
    'a direct relative M5 website import must be caught');

  const intermediatePath = 'onboarding/launch-jobs.mjs';
  const intermediateText = byPath.get(intermediatePath);
  assert.equal(typeof intermediateText, 'string');
  const transitive = walkWorkerGraph({
    byPath,
    overrides: new Map([[intermediatePath,
      intermediateText + "\nimport '../packages/site-spec/src/ws24-security/index.js';\n"]])
  });
  assert.deepEqual(transitive.offending, ['packages/site-spec/src/ws24-security/index.js'],
    'an M5 website import behind an intermediate Worker module must be caught');
});

test('wired M5 verification and adapter contract stay offline, opt-in and non-production', () => {
  assert.equal(packageEntry.resolveNativeSiteSpecAdapter().active, false);
  assert.equal(packageEntry.resolveNativeSiteSpecAdapter().status, 'disabled');
  const optIn = packageEntry.resolveNativeSiteSpecAdapter({
    config: { ...packageEntry.WS23_NATIVE_ADAPTER_DEFAULT_CONFIG, enabled: true }
  });
  assert.equal(optIn.ok, true, JSON.stringify(optIn.errors));
  assert.equal(optIn.active, true);
  assert.equal(optIn.productionWired, false);
  assert.equal(packageEntry.WS23_CONTRACT.productionWired, false);
  assert.equal(packageEntry.evaluateNativeAdapterPosture().ok, true);
  assert.equal(packageEntry.evaluateRollbackPlan(packageEntry.WS23_ROLLBACK_PLAN).ok, true);
  assert.equal(packageEntry.evaluateContractVersions().ok, true,
    'wired M0-M4 contract versions must match WS23 pins');
  const adr = read('packages/site-spec/src/ws24-security/ADR.md');
  assert.match(adr, /Proposed for owner approval/);
  assert.match(adr, /ADR-WS24-001/);
  assert.ok(packageEntry.WS23_CONTRACT.rollbackPlan.productionSideEffects === false);
});

test('wired M5 trust boundaries accept authenticated success and refuse stale or substituted evidence without callbacks', async () => {
  const host = makeHost('packages/site-spec/src/ws26-deterministic/fixtures/host.json');
  const brief = json('packages/site-spec/src/ws25-approved/fixtures/sample-brief.json');

  let callbacks = 0;
  const callbackConfig = { ...host.config, onPublish: () => { callbacks += 1; } };
  const refusedConfig = packageEntry.resolveNativeSiteSpecAdapter({ config: callbackConfig });
  assert.equal(refusedConfig.ok, false);
  assert.equal(refusedConfig.active, false);
  assert.equal(callbacks, 0, 'WS23 adapter config callbacks must not be invoked');
  const importedZip = packageEntry.resolveNativeSiteSpecAdapter({ source: 'imported-zip' });
  assert.equal(importedZip.ok, false);
  assert.ok(importedZip.errors.some(entry => entry.code === 'imported_zip_separate'));

  assert.throws(() => packageEntry.adaptManualBriefToSiteSpec(brief, {}), { code: 'adapter_disabled' });
  assert.throws(() => packageEntry.adaptManualBriefToSiteSpec(
    { ...brief, source: 'imported-zip' }, { config: host.config }
  ), { code: 'imported_zip_separate' });
  let aiCalls = 0;
  const adapted = await packageEntry.adaptBriefToSiteSpec(brief, {
    config: host.config,
    useAi: true,
    env: { AI: { run: () => { aiCalls += 1; throw new Error('provider must not be called for complete manual copy'); } }, SITE_AI_MODEL: 'test-model' }
  });
  assert.equal(adapted.ok, true, JSON.stringify(adapted.errors));
  assert.equal(adapted.mode, 'manual');
  assert.equal(adapted.aiUsed, false);
  assert.equal(aiCalls, 0, 'WS25 complete manual copy must not call the AI provider');

  const preview = packageEntry.review(host, adapted.specJson);
  assert.equal(preview.files.length > 0, true);
  assert.equal(preview.plan.tenantId, host.site.tenantId);
  for (const mutatedHost of [
    { ...host, session: { ...host.session, tenantId: 'other-tenant' } },
    { ...host, session: { ...host.session, userId: 'other-owner' } },
    { ...host, config: { ...host.config, enabled: false } }
  ]) {
    assert.throws(() => packageEntry.review(mutatedHost, adapted.specJson), /forbidden|disabled/);
  }
  let writes = 0;
  const write = () => { writes += 1; };
  const forgedReport = {
    schema: packageEntry.WS23_VERIFICATION_SCHEMA,
    version: packageEntry.WS23_VERIFICATION_VERSION,
    ok: true,
    prerequisitesAccepted: true,
    status: 'verified'
  };
  const forgedHost = {
    ...host,
    decision: { adr: 'ADR-WS24-001', scope: packageEntry.scope, status: 'owner-approved' },
    approval: {
      ownerId: host.site.ownerId,
      action: 'export',
      scope: packageEntry.scope,
      digest: preview.digest,
      reportHash: sha256(canonicalJson(forgedReport))
    },
    report: forgedReport
  };
  assert.throws(() => packageEntry.exportApproved(forgedHost, adapted.specJson, preview, write),
    /approval_required/);
  assert.throws(() => packageEntry.exportApproved(
    { ...host, decision: { adr: 'ADR-WS24-001', scope: packageEntry.scope, status: 'owner-approved' } },
    adapted.specJson,
    { ...preview, files: [{ ...preview.files[0], content: 'changed' }] },
    write
  ), /stale_preview|artifact_mismatch/);
  assert.equal(writes, 0, 'WS24 refused exports must not call the sink');

  const exact = packageEntry.generateExactPreview({ host, approvedOutput: adapted });
  assert.equal(exact.ok, true);
  assert.equal(exact.approvalRecorded, false);
  assert.equal(exact.publication, false);
  assert.equal(exact.routes.length > 0, true);
  assert.equal(packageEntry.verifyExactPreview({ host, approvedOutput: adapted, preview: exact }).ok, true);
  const staleHost = { ...host, site: { ...host.site, revision: '2' } };
  const staleCheck = packageEntry.verifyExactPreview({ host: staleHost, approvedOutput: adapted, preview: exact });
  assert.equal(staleCheck.ok, false);
  assert.ok(staleCheck.errors.some(entry => entry.code === 'stale_preview'));
  const tamperedPreview = {
    ...exact,
    files: [{ ...exact.files[0], content: exact.files[0].content + '<!-- tampered -->' }]
  };
  assert.ok(packageEntry.verifyExactPreview({ host, approvedOutput: adapted, preview: tamperedPreview })
    .errors.some(entry => entry.code === 'preview_content_mismatch'));
  writes = 0;
  assert.throws(() => packageEntry.exportApprovedModular({
    host: { ...host, decision: null },
    approvedOutput: adapted,
    preview: exact,
    sink: write
  }), /scope_required/);
  assert.throws(() => packageEntry.exportApprovedModular({
    host: staleHost,
    approvedOutput: adapted,
    preview: exact,
    sink: write
  }), /stale_preview|preview_content_mismatch/);
  assert.equal(writes, 0, 'WS26 refused exports must not call the sink');

  const engineSources = collectEngineSourceFiles();
  const bundle = packageEntry.createStandaloneExport({ host, approvedOutput: adapted, engineSources });
  assert.equal(bundle.schema, packageEntry.WS27_SCHEMA);
  assert.equal(bundle.approvalRecorded, false);
  assert.equal(bundle.publication, false);
  assert.equal(bundle.sourcePackage.lockfile.lockfileVersion, 3);
  assert.equal(bundle.staticBuild.files.length > 0, true);
  assert.equal(packageEntry.toPublicationFiles(bundle).every(file => file.path.startsWith('public/')), true);
  assert.equal(packageEntry.validateStandaloneOutputFiles([
    { path: '../index.html', content: '<p>x</p>' }
  ]).ok, false);
  assert.ok(packageEntry.validateStandaloneOutputFiles([
    { path: 'index.html', content: '<p>' + 'ghp_' + 'a'.repeat(30) + '</p>' }
  ]).errors.some(entry => entry.code === 'secret_detected'));
  let standaloneSinkCalls = 0;
  const standaloneSink = () => { standaloneSinkCalls += 1; };
  assert.throws(() => packageEntry.exportApprovedStandalone({
    host: { ...host, decision: null },
    approvedOutput: adapted,
    preview: exact,
    engineSources,
    sink: standaloneSink
  }), /scope_required/);
  assert.throws(() => packageEntry.exportApprovedStandalone({
    host: { ...host, site: { ...host.site, revision: '2' } },
    approvedOutput: adapted,
    preview: exact,
    engineSources,
    sink: standaloneSink
  }), /stale_preview|preview_mismatch|preview_content_mismatch/);
  assert.equal(standaloneSinkCalls, 0, 'WS27 refused exports must not call the sink');

  const unconfigured = packageEntry.resolveContactIntegration();
  assert.equal(unconfigured.state, 'unconfigured');
  assert.equal(unconfigured.canSubmit, false);
  const demo = packageEntry.resolveContactIntegration({ config: { enabled: true, mode: 'demo' } });
  assert.equal(demo.state, 'demo');
  const demoSubmit = packageEntry.simulateContactSubmission({
    integration: demo,
    input: {
      fields: { name: 'Ada Example', email: 'ada@example.net', message: 'Hello from the WS28 offline mock.' },
      turnstileToken: 'tok_valid_00000001'
    }
  });
  assert.equal(demoSubmit.ok, false);
  assert.equal(demoSubmit.code, 'demo_not_submittable');
  assert.equal(demoSubmit.providerCalled, false);
  assert.equal(demoSubmit.externalSend, false);
  const liveConfig = json('packages/site-spec/src/ws28-contact/fixtures/sample-config.json');
  const live = packageEntry.resolveContactIntegration({ config: liveConfig });
  assert.equal(live.state, 'configured');
  assert.equal(live.providerCalled, false);
  assert.equal(live.createsWorker, false);
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => { fetchCalls += 1; throw new Error('network is forbidden'); };
  try {
    const submitted = packageEntry.simulateContactSubmission({
      integration: live,
      store: packageEntry.createContactMockStore({ day: '2026-12-31' }),
      input: {
        fields: { name: 'Ada Example', email: 'ada@example.net', message: 'Hello from the WS28 offline mock.' },
        turnstileToken: 'tok_valid_00000001'
      },
      now: 1800000000
    });
    assert.equal(submitted.ok, true);
    assert.equal(submitted.status, 'submitted');
    assert.equal(submitted.verified, false);
    assert.equal(submitted.simulated, true);
    assert.equal(submitted.providerCalled, false);
    assert.equal(submitted.externalSend, false);
    const fakeVerified = packageEntry.verifyContactSubmission({
      integration: live,
      submission: submitted,
      now: 1800000005
    });
    assert.equal(fakeVerified.ok, false);
    assert.equal(fakeVerified.verified, false);
    assert.equal(fakeVerified.providerCalled, false);
    assert.throws(() => packageEntry.renderContactPage({
      integration: live,
      view: 'verified',
      submission: { status: 'verified', verified: true }
    }));
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(fetchCalls, 0, 'WS28 must make no network or provider call');
  const callbackIntegration = packageEntry.resolveContactIntegration({
    config: { ...liveConfig, onSubmitted: () => { callbacks += 1; } }
  });
  assert.equal(callbackIntegration.ok, false);
  assert.equal(callbacks, 0, 'WS28 contact config callbacks must not be invoked');
});
