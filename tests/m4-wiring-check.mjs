// M4 wiring verification.
//
// This check keeps the M4 streams linked from the shared files that make them
// real: the central npm test run, product CI, the repository/source indexes and
// the module entry points. M4 is independent acceptance and release QA, not a
// release: it must not add a hosted onboarding route, Wrangler key or D1
// migration, write `distribution/release-matrix.json`, or claim a live service
// or independent customer acceptance.
//
// WS13 (friction parity), WS14 (security and resilience) and WS15 (release and
// documentation) are route-less offline modules. The runnable QA reports stay
// manual because they print measured findings and exit non-zero while criteria
// are unmet; only the test suites run in `npm test`.
//
// It does not call a provider and does not change runtime behavior.
//
// Run: node --test tests/m4-wiring-check.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFileSync(join(ROOT, path), 'utf8');
const json = path => JSON.parse(read(path));

const HUB = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/237';

const STREAMS = [
  {
    id: 'WS13',
    name: 'friction parity QA',
    module: 'onboarding/ws13-friction',
    entry: 'onboarding/ws13-friction/index.mjs',
    testGlob: 'tests/ws13-friction/*.test.mjs',
    docCommand: 'node --test tests/ws13-friction/*.test.mjs',
    indexDocs: ['README.md', 'AGENTS.md', 'docs/README.md', 'onboarding/README.md'],
    exports: {
      FRICTION_TARGET_MS: 'number',
      createFrictionRecorder: 'function',
      summarizeFriction: 'function',
      compareParity: 'function',
      assertBaselineConsistency: 'function',
      zipBaseline: 'function',
      measureLiveTrace: 'function',
      buildFrictionReport: 'function',
      formatFrictionReport: 'function'
    }
  },
  {
    id: 'WS14',
    name: 'security and resilience QA',
    module: 'onboarding/ws14-security',
    entry: 'onboarding/ws14-security/index.mjs',
    testGlob: 'tests/ws14-security/*.test.mjs',
    docCommand: 'node --test tests/ws14-security/*.test.mjs',
    indexDocs: ['README.md', 'AGENTS.md', 'docs/README.md', 'onboarding/README.md'],
    exports: {
      THREAT_CATEGORIES: 'object',
      EVIDENCE_KINDS: 'object',
      scanIndependence: 'function',
      assertIndependenceScan: 'function',
      buildSecurityReview: 'function',
      assertReviewPassed: 'function',
      reviewExitCode: 'function',
      formatReview: 'function'
    }
  },
  {
    id: 'WS15',
    name: 'release and documentation',
    module: 'onboarding/ws15-release',
    entry: 'onboarding/ws15-release/index.mjs',
    testGlob: 'tests/ws15-release/*.test.mjs',
    docCommand: 'node --test tests/ws15-release/*.test.mjs',
    indexDocs: ['README.md', 'AGENTS.md', 'docs/README.md', 'onboarding/README.md'],
    exports: {
      RELEASE_SCOPE_SERVICES: 'object',
      CONSENT_SCOPES: 'object',
      createPilotRegistry: 'function',
      recordPilot: 'function',
      reviewPilot: 'function',
      buildServiceGuide: 'function',
      planRollout: 'function',
      planRollback: 'function',
      proposeMatrixUpdate: 'function',
      reviewMatrixProposal: 'function',
      applyMatrixProposal: 'function',
      buildReleaseRecord: 'function'
    }
  }
];

const SHARED_DOCS = ['README.md', 'AGENTS.md', 'docs/README.md'];
const MANUAL_COMMANDS = [
  'tests/ws13-friction/run.mjs',
  'tests/ws14-security/run.mjs',
  'tests/ws15-release/run.mjs',
  'onboarding/ws13-friction/cli.mjs',
  'onboarding/ws14-security/cli.mjs',
  'onboarding/ws15-release/cli.mjs'
];

const pkg = json('package.json');
const worker = read('onboarding/worker.mjs');
const wrangler = json('onboarding/wrangler.jsonc');
const migrations = readdirSync(join(ROOT, 'onboarding/migrations'));
const testWorkflow = read('.github/workflows/test.yml');
const matrix = json('distribution/release-matrix.json');

// M4 module directories, matched against a *resolved* import path. The Worker
// lives inside `onboarding/`, so a relative `./ws15-release/...` import resolves
// to `onboarding/ws15-release/...` — matching the module path in the Worker
// text would never catch it.
const M4_DIRECTORIES = STREAMS.map(stream => stream.module + '/');
const WORKER_GRAPH_ROOTS = ['src', 'onboarding', 'pipeline', 'imported', 'assistant', 'site', 'integration'];
const SKIP_DIRS = new Set(['node_modules', '.git', 'vendor', '.wrangler', 'dist', 'coverage', '.seos']);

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
      const relative = directory + '/' + entry.name;
      if (entry.isDirectory()) {
        walk(relative);
        continue;
      }
      if (!/\.(?:mjs|js|jsonc|json)$/.test(entry.name)) continue;
      byPath.set(relative, read(relative));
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

// Walk the onboarding Worker's import graph transitively, exactly as the WS14
// independence check does, so an M4 module hidden behind an intermediate file
// is caught rather than passing on a direct-import string match. `overrides`
// lets a test inject an import without touching the working tree.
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
      if (M4_DIRECTORIES.some(directory =>
        resolved === directory.slice(0, -1) || resolved.startsWith(directory))) {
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

test('npm test runs every M4 suite and product CI runs the shared checks', () => {
  assert.match(testWorkflow, /-\s*run:\s*npm test\b/, 'product CI must run npm test');
  assert.match(testWorkflow, /-\s*run:\s*npm run qa:distribution\b/,
    'product CI must keep the distribution release gates');
  assert.match(testWorkflow, /-\s*run:\s*npm run preflight:onboarding\b/,
    'product CI must keep the onboarding preflight');
  assert.match(testWorkflow, /-\s*run:\s*node --check onboarding\/worker\.mjs\b/,
    'product CI must keep the Worker syntax check');

  for (const stream of STREAMS) {
    assert.ok(pkg.scripts.test.includes(stream.testGlob),
      `${stream.id} test glob missing from package.json test: ${stream.testGlob}`);
  }

  // The direct globs replace any per-stream import aggregator; keeping one
  // would run the same tests twice under the onboarding/* glob.
  for (const stream of STREAMS) {
    const directory = stream.module.slice('onboarding/'.length);
    assert.ok(!existsSync(join(ROOT, 'onboarding', directory + '.test.mjs')),
      `the ${stream.id} import aggregator must not exist once ${stream.testGlob} runs directly`);
  }
});

test('every Node test directory under tests/ is wired into npm test', () => {
  const testScript = pkg.scripts.test;
  const directories = readdirSync(join(ROOT, 'tests'), { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => 'tests/' + entry.name);

  for (const directory of directories) {
    const files = readdirSync(join(ROOT, directory)).filter(name => name.endsWith('.test.mjs'));
    if (files.length === 0) continue;
    assert.ok(testScript.includes(directory + '/*.test.mjs'),
      `${directory} holds ${files.length} Node tests but npm test has no ${directory}/*.test.mjs glob`);
  }
});

test('each M4 test directory exists and the runnable reports stay manual', () => {
  for (const stream of STREAMS) {
    const directory = stream.testGlob.slice(0, stream.testGlob.lastIndexOf('/'));
    assert.ok(existsSync(join(ROOT, directory)), `${directory} must exist`);
    const files = readdirSync(join(ROOT, directory)).filter(name => name.endsWith('.test.mjs'));
    assert.ok(files.length > 0, `${directory} must contain at least one .test.mjs file`);
  }

  for (const command of MANUAL_COMMANDS) {
    assert.ok(existsSync(join(ROOT, command)), `${command} must exist`);
    assert.ok(!pkg.scripts.test.includes(command),
      `${command} prints measured findings and stays out of the default test run`);
  }
});

test('each M4 entry point exports the surface its stream documents', async () => {
  for (const stream of STREAMS) {
    const index = await import(`../${stream.entry}`);
    for (const [symbol, type] of Object.entries(stream.exports)) {
      assert.equal(typeof index[symbol], type,
        `${stream.entry} must export ${symbol}`);
    }
    assert.ok(existsSync(join(ROOT, stream.module, 'README.md')),
      `${stream.module}/README.md must exist`);
    const readme = read(join(stream.module, 'README.md'));
    assert.ok(readme.includes(HUB), `${stream.module}/README.md must link the #237 hub`);
    assert.ok(readme.includes(stream.docCommand),
      `${stream.module}/README.md must document ${stream.docCommand}`);
  }
});

test('the shared indexes link every M4 stream and its verification command', () => {
  for (const doc of SHARED_DOCS) {
    const text = read(doc);
    assert.ok(text.includes(HUB), `${doc} must link the #237 hub`);
    for (const stream of STREAMS) {
      assert.ok(text.includes(stream.module),
        `${doc} must link ${stream.module} (${stream.id})`);
    }
  }

  const docsIndex = read('docs/README.md');
  for (const stream of STREAMS) {
    assert.ok(docsIndex.includes(stream.docCommand),
      `docs/README.md must give the ${stream.id} verification command`);
  }
  assert.ok(docsIndex.includes('tests/m4-wiring-check.mjs'),
    'docs/README.md must link the M4 wiring check');

  const onboardingIndex = read('onboarding/README.md');
  for (const stream of STREAMS) {
    const directory = stream.module.slice('onboarding/'.length);
    assert.ok(onboardingIndex.includes(directory + '/README.md'),
      `onboarding/README must link ${stream.module}`);
  }
  assert.ok(onboardingIndex.includes('../tests/m4-wiring-check.mjs'),
    'onboarding/README must link the M4 wiring check');

  assert.ok(read('README.md').includes('tests/m4-wiring-check.mjs'),
    'README.md must link the M4 wiring check');

  for (const stream of STREAMS) {
    for (const doc of stream.indexDocs) {
      const text = read(doc);
      assert.ok(text.includes(stream.testGlob),
        `${doc} must name the ${stream.id} npm test glob: ${stream.testGlob}`);
    }
  }

  // The five-minute target is measured, not promised.
  for (const doc of ['README.md', 'AGENTS.md', 'docs/README.md', 'onboarding/README.md']) {
    const text = read(doc);
    assert.ok(/measured/i.test(text) && /five-minute/i.test(text),
      `${doc} must describe the five-minute target as measured`);
  }
});

test('M4 adds no hosted app-config key and no onboarding migration', () => {
  const vars = wrangler.vars ?? {};
  const m4Keys = Object.keys(vars).filter(name => /WS1[345]|M4_|FRICTION|SECURITY.?QA|RELEASE.?READINESS/i.test(name));
  assert.deepEqual(m4Keys, [],
    'M4 adds no hosted Wrangler key; every stream is offline');

  const m4Migrations = migrations.filter(name => /ws1[345]|friction|security.?qa|release/i.test(name));
  assert.deepEqual(m4Migrations, [],
    'M4 adds no onboarding D1 migration');
});

test('the hosted onboarding Worker gains no M4 route or import', () => {
  // Match the import graph, not the module path: the Worker is inside
  // onboarding/, so its M4 imports are relative (`./ws15-release/...`).
  const graph = walkWorkerGraph();
  assert.deepEqual(graph.unresolved, [],
    'every relative Worker import must resolve so the walk cannot stop at an unknown boundary');
  assert.deepEqual(graph.offending, [],
    'onboarding/worker.mjs must not reach any M4 module');

  for (const route of [
    "'/friction'", '"/friction"',
    "'/security-review'", '"/security-review"',
    "'/release'", '"/release"',
    "'/pilots'", '"/pilots"',
    "'/guides'", '"/guides"'
  ]) {
    assert.ok(!worker.includes(route), `M4 must not register a ${route} route`);
  }
  assert.ok(worker.includes("from './post-launch-options.mjs'"),
    'the onboarding Worker must keep the shipped post-launch options route');
});

test('the Worker guard fails closed on a direct or transitive M4 import', () => {
  const byPath = sourceIndex();
  const workerText = byPath.get('onboarding/worker.mjs');
  assert.equal(typeof workerText, 'string', 'the real Worker source must be indexed');

  const direct = walkWorkerGraph({
    byPath,
    overrides: new Map([['onboarding/worker.mjs',
      workerText + "\nimport './ws15-release/redaction.mjs';\n"]])
  });
  assert.deepEqual(direct.offending, ['onboarding/ws15-release/redaction.mjs'],
    'a direct relative M4 import must be caught');

  const intermediatePath = 'onboarding/ui.mjs';
  const intermediateText = byPath.get(intermediatePath);
  assert.equal(typeof intermediateText, 'string', 'the Worker reaches onboarding/ui.mjs');
  const transitive = walkWorkerGraph({
    byPath,
    overrides: new Map([[intermediatePath,
      intermediateText + "\nimport './ws15-release/redaction.mjs';\n"]])
  });
  assert.deepEqual(transitive.offending, ['onboarding/ws15-release/redaction.mjs'],
    'an M4 import behind an intermediate Worker module must be caught');
});

test('the WS14 independence scan covers every M4 module', async () => {
  const ws14 = await import('../onboarding/ws14-security/independence.mjs');

  for (const stream of STREAMS) {
    const fragment = stream.module.slice('onboarding/'.length);
    assert.ok(ws14.PROVISIONING_MODULE_FRAGMENTS.includes(fragment),
      `the WS14 independence scan must list ${fragment} as a provisioning module`);
  }
  for (const allowed of ws14.WORKER_ALLOWED_PROVISIONING_IMPORTS) {
    assert.ok(!M4_DIRECTORIES.some(directory => allowed.startsWith(directory)),
      `the Worker allowlist must not admit the M4 module ${allowed}`);
  }

  // The real scan — not only this guard — fails on a direct relative M4 import.
  const result = ws14.scanIndependence({
    files: [
      {
        path: 'onboarding/worker.mjs',
        text: "import './ws15-release/redaction.mjs';\nexport default { fetch() {} };\n"
      },
      {
        path: 'onboarding/ws15-release/redaction.mjs',
        text: 'export const redact = value => value;\n'
      }
    ]
  });
  const check = result.checks.find(entry => entry.id === 'worker_has_no_provisioning_import');
  assert.equal(check.ok, false,
    'the WS14 independence scan must fail when the Worker imports an M4 module');
  assert.match(check.detail, /ws15-release/);
});

test('M4 writes no release matrix and claims no independent acceptance', async () => {
  const m4Surfaces = Object.keys(matrix.surfaces ?? {})
    .filter(name => /m4|ws1[345]|friction|release.?readiness|security.?review/i.test(name));
  assert.deepEqual(m4Surfaces, [],
    'M4 adds no release-matrix surface of its own; availability stays governed by existing surfaces');

  const matrixModule = read('onboarding/ws15-release/matrix.mjs');
  assert.ok(matrixModule.includes('wrote: false'),
    'WS15 must apply a matrix proposal in memory only (wrote = false)');
  assert.ok(!/node:fs|writeFile/.test(matrixModule),
    'WS15 must not import a filesystem writer into the matrix path');

  const releaseModule = read('onboarding/ws15-release/release.mjs');
  assert.ok(!/node:fs|writeFile/.test(releaseModule),
    'the WS15 release record must not write the release matrix');

  const friction = await import('../onboarding/ws13-friction/index.mjs');
  assert.equal(friction.FRICTION_TARGET_MS, 300000,
    'the five-minute target stays a measured criterion, not a promise');
});
