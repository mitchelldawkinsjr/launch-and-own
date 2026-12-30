// M0 design-contract wiring verification (hub #313).
//
// Keeps the three M0 design streams linked from the shared files that make
// them real: the shared documentation indexes, the existing `tests/*-check.mjs`
// glob in `npm test`, the existing product CI workflow and each stream's
// `index.mjs` entry point. It also proves the milestone stays contract-only:
// no Worker route or import, no Wrangler key or binding change, no D1
// migration, no npm package/workspace and no release-matrix surface.
//
// It does not call a provider and does not change runtime behavior.
//
// Run: node --test tests/m0-define-wiring-check.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws1read from '../src/ws1-read/index.mjs';
import * as ws2define from '../src/ws2-define/index.mjs';
import * as ws3define from '../src/ws3-define/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFileSync(join(ROOT, path), 'utf8');
const json = path => JSON.parse(read(path));

const HUB = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313';

const STREAMS = [
  {
    id: 'WS1-READ',
    contractDoc: 'docs/contracts/WS1-READ.md',
    entry: 'src/ws1-read/index.mjs',
    modules: ['src/ws1-read/index.mjs', 'src/ws1-read/baseline.mjs'],
    fixtures: [
      'tests/fixtures/ws1-read/baseline-evidence.json',
      'tests/fixtures/ws1-read/willow-studio-export.json'
    ],
    check: 'tests/ws1-read-check.mjs',
    command: 'node --test tests/ws1-read-check.mjs',
    exports: {
      BASELINE_VERSION: 'number',
      SCOPE: 'object',
      ADR: 'object',
      findPreview: 'function',
      summarizeBaseline: 'function',
      renderMarkdownSummary: 'function'
    }
  },
  {
    id: 'WS2-DEFINE',
    contractDoc: 'docs/contracts/WS2-DEFINE.md',
    entry: 'src/ws2-define/index.mjs',
    modules: [
      'src/ws2-define/index.mjs',
      'src/ws2-define/contract.mjs',
      'src/ws2-define/presets.mjs',
      'src/ws2-define/modules.mjs',
      'src/ws2-define/routes-assets.mjs',
      'src/ws2-define/site-spec.mjs',
      'src/ws2-define/scoped-css.mjs',
      'src/ws2-define/sha256.mjs'
    ],
    fixtures: [
      'tests/fixtures/ws2-define/provenance.json',
      'tests/fixtures/ws2-define/resolved-tokens.json',
      'tests/fixtures/ws2-define/scope-ids.json',
      'tests/fixtures/ws2-define/scoped-css.fieldnote.css',
      'tests/fixtures/ws2-define/site-spec-legacy.json',
      'tests/fixtures/ws2-define/site-spec-v2.fieldnote.json',
      'tests/fixtures/ws2-define/site-spec-v2.signal.json'
    ],
    check: 'tests/ws2-define-check.mjs',
    command: 'node --test tests/ws2-define-check.mjs',
    exports: {
      CONTRACT_VERSION: 'number',
      SCOPE: 'object',
      PRESET_IDS: 'object',
      MODULE_IDS: 'object',
      ROUTES: 'object',
      validateSiteSpecV2: 'function',
      validateScopedCss: 'function',
      buildProvenance: 'function'
    }
  },
  {
    id: 'WS3-DEFINE',
    contractDoc: 'docs/contracts/WS3-DEFINE.md',
    entry: 'src/ws3-define/index.mjs',
    modules: [
      'src/ws3-define/index.mjs',
      'src/ws3-define/assets.mjs',
      'src/ws3-define/contract.mjs',
      'src/ws3-define/fixtures.mjs',
      'src/ws3-define/manifest.mjs',
      'src/ws3-define/props.mjs',
      'src/ws3-define/render-contract.mjs',
      'src/ws3-define/review.mjs',
      'src/ws3-define/safety.mjs',
      'src/ws3-define/shell-slots.mjs'
    ],
    fixtures: [
      'tests/fixtures/ws3-define/asset-records.json',
      'tests/fixtures/ws3-define/contract-snapshot.json',
      'tests/fixtures/ws3-define/module-fixtures.json',
      'tests/fixtures/ws3-define/render-plans.json',
      'tests/fixtures/ws3-define/rendered-contract-form-sample.html',
      'tests/fixtures/ws3-define/rendered-contract-sample.html'
    ],
    check: 'tests/ws3-define-check.mjs',
    command: 'node --test tests/ws3-define-check.mjs',
    exports: {
      CONTRACT_VERSION: 'number',
      SCOPE: 'object',
      PROJECT_BOUNDARIES: 'object',
      CI_GATE_COMMANDS: 'object',
      PACKAGE_SCOPES: 'object',
      OWNER_REVIEW_CONTRACT: 'object',
      validateModuleProps: 'function',
      validateRenderedHtml: 'function',
      buildRenderPlan: 'function',
      buildExportManifest: 'function',
      computePlanDigest: 'function',
      verifyOwnerReview: 'function'
    }
  }
];

const SHARED_INDEXES = ['README.md', 'AGENTS.md', 'docs/README.md'];
const WIRING_DOC = 'docs/M0_DEFINE_WIRING.md';
const WIRING_CHECK = 'tests/m0-define-wiring-check.mjs';

// Existing paths the contracts read, align with or record; none are edited by
// the wiring stream. The wiring doc must link every one of them and they must
// still exist.
const REUSED_PATHS = [
  'site/render-site.mjs',
  'site/render-site-bundle.mjs',
  'scripts/export-preview.mjs',
  'scripts/serve-preview.mjs',
  'imported/preview.mjs',
  'onboarding/zip-preview-worker.mjs',
  'onboarding/wrangler.jsonc',
  'package.json',
  '.github/workflows/test.yml',
  'distribution/release-matrix.json',
  'onboarding/migrations',
  'pipeline/managed-site-config.mjs',
  'onboarding/worker.mjs',
  'src/ws1-baseline/inventory.mjs',
  'docs/contracts/WS1-BASELINE.md',
  'docs/contracts/WS2-PROVISIONING.md',
  'docs/contracts/WS3-SECURITY.md'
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

const pkg = json('package.json');
const worker = read('onboarding/worker.mjs');
const wrangler = json('onboarding/wrangler.jsonc');
const matrix = json('distribution/release-matrix.json');
const testWorkflow = read('.github/workflows/test.yml');
const migrations = readdirSync(join(ROOT, 'onboarding/migrations')).sort();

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

function assertDocLinks(doc, requiredPaths) {
  const { resolved, broken } = resolveDocLinks(doc);
  assert.deepEqual(broken, [], `${doc} has broken relative links`);
  for (const required of requiredPaths) {
    assert.ok(resolved.has(required), `${doc} must link ${required}`);
  }
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'vendor', '.wrangler', 'dist', 'coverage', '.seos']);
const WORKER_GRAPH_ROOTS = ['src', 'onboarding', 'pipeline', 'imported', 'assistant', 'site', 'integration'];
const DESIGN_DIRECTORIES = [
  'src/ws1-read/',
  'src/ws2-define/',
  'src/ws3-define/',
  'src/design-renderer/'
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

// Walk the onboarding Worker's import graph transitively so a design module
// hidden behind an intermediate Worker import cannot pass on a string match.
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
      if (DESIGN_DIRECTORIES.some(directory => resolved.startsWith(directory))) {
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

test('npm test and the existing product CI entry point run every M0 design check', () => {
  assert.match(testWorkflow, /-\s*run:\s*npm test\b/, 'product CI must run npm test');
  assert.match(testWorkflow, /-\s*run:\s*npm run qa:distribution\b/,
    'product CI must keep the distribution release gates');
  assert.match(testWorkflow, /-\s*run:\s*npm run preflight:onboarding\b/,
    'product CI must keep the onboarding preflight');
  assert.match(testWorkflow, /-\s*run:\s*node --check onboarding\/worker\.mjs\b/,
    'product CI must keep the Worker syntax check');

  const testTokens = pkg.scripts.test.split(/\s+/);
  assert.equal(testTokens.filter(token => token === 'tests/*-check.mjs').length, 1,
    'the existing tests/*-check.mjs glob must stay in package.json test exactly once');

  for (const stream of STREAMS) {
    assert.ok(stream.check.startsWith('tests/') && stream.check.endsWith('-check.mjs'),
      `${stream.id} check must sit under the tests/*-check.mjs glob`);
    assert.match(stream.check.slice('tests/'.length), /^[^/]+-check\.mjs$/,
      `${stream.id} check must be a top-level tests/*-check.mjs file`);
    assert.ok(existsSync(join(ROOT, stream.check)), `${stream.check} must exist`);
    assert.ok(read(stream.check).includes('test('), `${stream.check} must contain tests`);
    assert.ok(!testTokens.includes(stream.check),
      `${stream.check} is already selected by tests/*-check.mjs and must not be listed explicitly twice`);
    assert.ok(!testTokens.includes(stream.command),
      `${stream.id} command must not be duplicated in package.json test`);
  }

  // The CI gate commands WS3 proposed must agree with the existing workflow
  // and with real files; wiring only links them through npm test.
  for (const gate of ws3define.CI_GATE_COMMANDS) {
    if (gate.command.startsWith('node --test ')) {
      const file = gate.command.slice('node --test '.length);
      assert.ok(existsSync(join(ROOT, file)), `CI gate file missing: ${file}`);
    } else {
      assert.ok(testWorkflow.includes('- run: ' + gate.command),
        `existing CI workflow must run the agreed gate: ${gate.command}`);
    }
  }
});

test('each M0 stream entry point exports its documented pure surface', async () => {
  for (const stream of STREAMS) {
    assert.ok(existsSync(join(ROOT, stream.contractDoc)), `${stream.contractDoc} must exist`);
    assert.ok(existsSync(join(ROOT, stream.entry)), `${stream.entry} must exist`);
    for (const modulePath of stream.modules) {
      assert.ok(existsSync(join(ROOT, modulePath)), `${modulePath} must exist`);
    }
    for (const fixture of stream.fixtures) {
      assert.ok(existsSync(join(ROOT, fixture)), `${fixture} must exist`);
    }

    const index = await import(`../${stream.entry}`);
    for (const [symbol, type] of Object.entries(stream.exports)) {
      assert.equal(typeof index[symbol], type, `${stream.entry} must export ${symbol}`);
    }

    // Index entry points re-export sibling pure modules only: no Node
    // builtins, dynamic imports or network/provider access.
    const source = read(stream.entry);
    assert.doesNotMatch(source, /\bfrom\s+['"]node:/, `${stream.entry} must not import node builtins`);
    assert.doesNotMatch(source, /\bfetch\s*\(/, `${stream.entry} must not call fetch`);
    assert.doesNotMatch(source, /\bimport\s*\(/, `${stream.entry} must not dynamically import`);
    for (const match of source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) {
      assert.match(match[1], /^\.\/[\w-]+\.mjs$/, `${stream.entry} may only import siblings: ${match[1]}`);
    }
  }

  assert.match(ws1read.renderMarkdownSummary(), /WS1-READ/);
  assert.deepEqual([...ws2define.PRESET_IDS], ['fieldnote', 'signal']);
  assert.match(ws3define.computePlanDigest(), /^[a-f0-9]{64}$/);
});

test('the shared indexes link every M0 stream and the wiring record, and links resolve', () => {
  for (const doc of SHARED_INDEXES) {
    const text = read(doc);
    assert.ok(text.includes(HUB), `${doc} must link the #313 hub`);
    for (const stream of STREAMS) {
      assert.ok(text.includes(stream.id), `${doc} must name ${stream.id}`);
      assert.ok(
        text.includes(stream.contractDoc) || text.includes(stream.contractDoc.replace(/^docs\//, '')),
        `${doc} must reference ${stream.contractDoc}`
      );
      assert.ok(text.includes(stream.entry), `${doc} must reference ${stream.entry}`);
      assert.ok(text.includes(stream.check), `${doc} must reference ${stream.check}`);
    }
    assertDocLinks(doc, [
      WIRING_DOC,
      WIRING_CHECK,
      ...STREAMS.flatMap(stream => [stream.contractDoc, stream.entry, stream.check])
    ]);
  }

  const docsIndex = read('docs/README.md');
  for (const stream of STREAMS) {
    assert.ok(docsIndex.includes(stream.command),
      `docs/README.md must give the ${stream.id} verification command`);
  }
  assert.ok(docsIndex.includes('m0-define-wiring-check.mjs'),
    'docs/README.md must link the M0 design wiring check');
  assertDocLinks('docs/README.md', REUSED_PATHS);

  // Contract documents are part of the linked index surface; their relative
  // links must keep resolving too.
  for (const stream of STREAMS) assertDocLinks(stream.contractDoc, []);
});

test('the wiring record maps index, router, app config and migration and marks non-applicable surfaces', () => {
  const doc = read(WIRING_DOC);
  assert.ok(doc.includes(HUB), 'wiring record must link the #313 hub');
  assert.ok(doc.includes('M0_DEFINE_WIRING.md'), 'wiring record must name itself');

  const requiredLinks = [
    WIRING_CHECK,
    ...STREAMS.flatMap(stream => [
      stream.contractDoc,
      stream.entry,
      stream.check
    ]),
    ...REUSED_PATHS
  ];
  assertDocLinks(WIRING_DOC, requiredLinks);

  for (const stream of STREAMS) {
    assert.ok(doc.includes(stream.id), `wiring record must name ${stream.id}`);
    assert.ok(doc.includes(stream.command), `wiring record must give ${stream.command}`);
    const mapRow = doc.split('\n')
      .filter(line => line.startsWith(`| ${stream.id}`))
      .find(line => line.includes('Added: none'));
    assert.ok(mapRow, `wiring record must have a map row for ${stream.id} recording non-applicable surfaces as Added: none`);
  }

  for (const surface of [
    'Index',
    'Router',
    'App config',
    'Migration',
    'Existing files that need no edits',
    'Surfaces that do not apply',
    'npm workspaces',
    'src/design-renderer'
  ]) {
    assert.ok(doc.includes(surface), `wiring record must document ${surface}`);
  }
  for (const path of REUSED_PATHS) {
    assert.ok(existsSync(join(ROOT, path)), `reused path ${path} must still exist`);
  }
});

test('existing routes, bindings, configuration values and migrations stay unchanged', () => {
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
  const designVars = Object.keys(wrangler.vars)
    .filter(name => /^(?:WS1|WS2|WS3|M0_|DESIGN|PRESET|TOKEN|RENDERER|PACKAGE)/i.test(name));
  assert.deepEqual(designVars, [], 'M0 design wiring must add no Wrangler key or flag');

  assert.deepEqual(migrations, [...EXISTING_MIGRATIONS].sort(),
    'M0 design wiring must add or remove no onboarding D1 migration');

  assert.equal(Object.hasOwn(pkg, 'workspaces'), false, 'no npm workspaces in M0');
  assert.equal(Object.hasOwn(pkg, 'dependencies'), false, 'no runtime dependencies in M0');
  assert.deepEqual(Object.keys(pkg.devDependencies).sort(),
    ['@axe-core/playwright', '@playwright/test', 'playwright'],
    'existing devDependencies stay unchanged');
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.private, true);
  assert.equal(pkg.scripts.test.includes('tests/*-check.mjs'), true);
  assert.equal(pkg.scripts['preflight:onboarding'], 'node onboarding/validate-config.mjs');
  assert.equal(pkg.scripts['qa:distribution'], 'node distribution/release-gates.mjs');
  assert.equal(pkg.scripts['demo:export'],
    'node scripts/export-preview.mjs --input examples/willow-studio.json --out ./site-preview');

  // M1 WS4 later adds the isolated packages/site-spec design-system slice; the
  // other package/renderer surfaces remain absent and M0 still adds no
  // workspace, root dependency or runtime wiring.
  for (const absent of [
    'packages/design-system',
    'packages/site-engine',
    'src/design-renderer'
  ]) {
    assert.equal(existsSync(join(ROOT, absent)), false,
      `${absent} does not apply in M0 and must not be created`);
  }
  assert.ok(existsSync(join(ROOT, 'packages/site-spec/index.mjs')),
    'M1 WS4 design-system entry point must exist under packages/site-spec');

  assert.deepEqual(Object.keys(matrix.surfaces).sort(), [
    'browser_manual',
    'browser_zip',
    'chatgpt_connector',
    'claude_plugin',
    'customer_owned_assistant',
    'portable_skill',
    'shared_mcp_api',
    'site_updates'
  ], 'M0 design wiring must add no release-matrix surface');
  assert.equal(matrix.surfaces.browser_manual.access, 'hosted_beta');
  assert.equal(matrix.surfaces.browser_zip.access, 'hosted_beta');
  assert.equal(matrix.surfaces.site_updates.access, 'hosted_beta');
  assert.equal(matrix.surfaces.customer_owned_assistant.access, 'not_available');

  for (const path of [
    'onboarding/worker.mjs',
    'site/render-site.mjs',
    'site/render-site-bundle.mjs',
    'scripts/export-preview.mjs'
  ]) {
    assert.doesNotMatch(read(path), /ws1-read|ws2-define|ws3-define|design-renderer/,
      `${path} must not be wired into the design contracts in M0`);
  }
});

test('the Worker import guard fails closed on a direct or transitive design import', () => {
  const graph = walkWorkerGraph();
  assert.deepEqual(graph.unresolved, [],
    'every relative Worker import must resolve so the walk cannot stop at an unknown boundary');
  assert.deepEqual(graph.offending, [], 'onboarding/worker.mjs must not reach any M0 design module');
  assert.ok(graph.visited.includes('onboarding/launch-jobs.mjs'),
    'the Worker graph must cover existing Worker modules');

  assert.ok(!worker.includes("'/design'") && !worker.includes('"/design"'),
    'M0 design wiring must not register a /design route');
  assert.ok(worker.includes("from './post-launch-options.mjs'"),
    'the onboarding Worker must keep the shipped post-launch options route');

  const byPath = sourceIndex();
  const workerText = byPath.get('onboarding/worker.mjs');
  assert.equal(typeof workerText, 'string');

  const direct = walkWorkerGraph({
    byPath,
    overrides: new Map([[ 'onboarding/worker.mjs',
      workerText + "\nimport '../src/ws1-read/index.mjs';\n"]])
  });
  assert.deepEqual(direct.offending, ['src/ws1-read/index.mjs'],
    'a direct relative design import must be caught');

  const intermediatePath = 'onboarding/launch-jobs.mjs';
  const intermediateText = byPath.get(intermediatePath);
  assert.equal(typeof intermediateText, 'string');
  const transitive = walkWorkerGraph({
    byPath,
    overrides: new Map([[intermediatePath,
      intermediateText + "\nimport '../src/ws2-define/index.mjs';\n"]])
  });
  assert.deepEqual(transitive.offending, ['src/ws2-define/index.mjs'],
    'a design import behind an intermediate Worker module must be caught');
});

test('the wired WS3 owner-review entry refuses stale or substituted evidence without callbacks', () => {
  const planDigest = ws3define.computePlanDigest();
  const artifactDigests = Object.fromEntries(
    ws3define.OWNER_REVIEW_CONTRACT.reviewArtifacts.map(artifact => [
      artifact.id,
      createHash('sha256').update(read(artifact.path), 'utf8').digest('hex')
    ])
  );
  const approvedRecord = {
    reviewer: 'Fixture Owner',
    role: 'Repository owner',
    decision: 'approved',
    recordedAt: '2026-12-30',
    planDigest,
    artifacts: ws3define.OWNER_REVIEW_CONTRACT.reviewArtifacts.map(artifact => ({
      id: artifact.id,
      path: artifact.path,
      digest: artifactDigests[artifact.id]
    })),
    notes: 'Owner-reviewed design/ADR, WS2-DEFINE, WS3-DEFINE and exact plan digest.'
  };
  const options = { expectedPlanDigest: planDigest, expectedArtifacts: artifactDigests };

  const verified = ws3define.verifyOwnerReview(approvedRecord, options);
  assert.deepEqual(verified, {
    ok: true,
    status: 'approved-plan-verified',
    planDigest,
    errors: []
  });

  const expectRefusal = (result, code) => {
    assert.equal(result.ok, false);
    assert.ok(result.errors.some(error => error.code === code),
      `expected refusal ${code}, got ${result.errors.map(error => error.code).join(', ')}`);
  };

  expectRefusal(
    ws3define.verifyOwnerReview({ ...approvedRecord, planDigest: '0'.repeat(64) }, options),
    'stale_or_substituted_plan_digest'
  );
  expectRefusal(
    ws3define.verifyOwnerReview(approvedRecord, { ...options, expectedPlanDigest: 'f'.repeat(64) }),
    'stale_or_substituted_plan_digest'
  );
  expectRefusal(
    ws3define.verifyOwnerReview({
      ...approvedRecord,
      artifacts: approvedRecord.artifacts.map((artifact, index) =>
        index === 0 ? { ...artifact, digest: 'f'.repeat(64) } : artifact)
    }, options),
    'stale_or_substituted_artifact_digest'
  );
  expectRefusal(
    ws3define.verifyOwnerReview({ ...approvedRecord, decision: 'changes-requested' }, {}),
    'owner_not_approved'
  );

  let callbackCalls = 0;
  const callbackRecord = { ...approvedRecord, onApprove: () => { callbackCalls += 1; } };
  expectRefusal(ws3define.verifyOwnerReview(callbackRecord, options), 'unknown_review_field');
  assert.equal(callbackCalls, 0, 'owner-review verification must never invoke callbacks');
});
