// M1 wiring verification.
//
// This check keeps the M1 streams linked from the shared files that make them
// real: the central npm test run, the CI workflows, the repository/source
// indexes and the onboarding module index. It also proves the integration is
// backward-compatible: M1 is composed from the M0 contracts but is not yet
// imported by the onboarding Worker, so it adds no route, Wrangler key or D1
// migration and cannot change live service availability.
//
// It does not call a provider and does not change runtime behavior.
//
// Run: node --test tests/m1-wiring-check.mjs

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
    id: 'WS4',
    name: 'orchestration',
    module: 'onboarding/ws4-orchestration',
    testGlob: 'tests/ws4-orchestration/*.test.mjs',
    docCommand: 'node --test tests/ws4-orchestration/*.test.mjs',
    exports: {
      createProvisioningEngine: 'function',
      createMemoryJobStore: 'function',
      createProviderRegistry: 'function',
      buildMutationPlan: 'function',
      reconcileUnknownAttempt: 'function',
      newCheckpoint: 'function'
    }
  },
  {
    id: 'WS5',
    name: 'lifecycle and failure recovery',
    module: 'onboarding/ws5-lifecycle',
    testGlob: 'tests/ws5-lifecycle/*.test.mjs',
    docCommand: 'node --test tests/ws5-lifecycle/*.test.mjs',
    exports: {
      createLifecycleManager: 'function',
      createActivationGateway: 'function',
      createRollbackRunner: 'function',
      createExportLedger: 'function',
      createVersionLedger: 'function',
      runDataExport: 'function'
    }
  },
  {
    id: 'WS6',
    name: 'browser activation shell',
    module: 'onboarding/activation-shell',
    testGlob: 'onboarding/*.test.mjs',
    testFile: 'onboarding/activation-shell.test.mjs',
    docCommand: 'node --test onboarding/activation-shell.test.mjs',
    exports: {
      createActivationShell: 'function',
      createActivationContext: 'function',
      auditScreen: 'function',
      serviceBoard: 'function',
      missingConsentFor: 'function',
      verifiedActions: 'function'
    }
  }
];

const SHARED_DOCS = ['README.md', 'AGENTS.md', 'docs/README.md', 'onboarding/README.md'];
const worker = read('onboarding/worker.mjs');
const wrangler = json('onboarding/wrangler.jsonc');
const migrations = readdirSync(join(ROOT, 'onboarding/migrations'));
const pkg = json('package.json');
const testWorkflow = read('.github/workflows/test.yml');
const browserWorkflow = read('.github/workflows/onboarding-browser.yml');
const playwrightConfig = read('playwright.config.mjs');

test('npm test runs every M1 Node suite', () => {
  assert.match(testWorkflow, /-\s*run:\s*npm test\b/, 'product CI must run npm test');
  assert.match(pkg.scripts.test, /onboarding\/\*\.test\.mjs/, 'WS6 Node suite is an onboarding test');
  assert.match(pkg.scripts.test, /tests\/\*-check\.mjs/, 'checks under tests/ run in npm test');

  for (const stream of STREAMS) {
    assert.ok(pkg.scripts.test.includes(stream.testGlob),
      `${stream.id} test glob missing from package.json test: ${stream.testGlob}`);
  }
});

test('each M1 test file exists and is covered by the CI glob', () => {
  for (const stream of STREAMS) {
    if (stream.testFile) {
      assert.ok(existsSync(join(ROOT, stream.testFile)), `${stream.testFile} must exist`);
      const directory = stream.testGlob.slice(0, stream.testGlob.lastIndexOf('/'));
      assert.equal(dirname(stream.testFile), directory,
        `${stream.testFile} must sit under the ${stream.testGlob} glob`);
      continue;
    }

    const directory = stream.testGlob.slice(0, stream.testGlob.lastIndexOf('/'));
    const files = readdirSync(join(ROOT, directory)).filter(name => name.endsWith('.test.mjs'));
    assert.ok(files.length > 0, `${directory} must contain at least one test file`);
  }

  assert.ok(existsSync(join(ROOT, 'tests/ws6-browser/accessibility.spec.mjs')),
    'the WS6 Playwright spec must exist');
});

test('the browser workflow runs the WS6 Playwright spec on pull requests and main', () => {
  assert.match(browserWorkflow, /^on:\s*$/m);
  assert.match(browserWorkflow, /^\s*push:\s*$/m);
  assert.match(browserWorkflow, /^\s*branches:\s*\[main\]\s*$/m);
  assert.match(browserWorkflow, /^\s*pull_request:\s*$/m);
  assert.match(browserWorkflow, /-\s*run:\s*npm run test:browser\b/);
  assert.match(playwrightConfig, /testDir:\s*'\.\/tests'/,
    'the shared Playwright config must discover tests/ws6-browser');
});

test('each M1 index exports the wiring surface the streams document', async () => {
  for (const stream of STREAMS) {
    const index = await import(`../${stream.module}/index.mjs`);
    for (const [symbol, type] of Object.entries(stream.exports)) {
      assert.equal(typeof index[symbol], type,
        `${stream.module}/index.mjs must export ${symbol}`);
    }
    assert.ok(existsSync(join(ROOT, stream.module, 'README.md')),
      `${stream.module}/README.md must exist`);
  }
});

test('the shared indexes link every M1 stream', () => {
  for (const doc of SHARED_DOCS) {
    const text = read(doc);
    assert.ok(text.includes(HUB), `${doc} must link the #237 hub`);
    for (const stream of STREAMS) {
      const directory = stream.module.split('/').pop() + '/';
      assert.ok(text.includes(directory),
        `${doc} must link ${stream.module}/ (${stream.id})`);
    }
  }

  const docsIndex = read('docs/README.md');
  for (const stream of STREAMS) {
    assert.ok(docsIndex.includes(stream.docCommand),
      `docs/README.md must give the ${stream.id} verification command`);
  }
});

test('M1 stays offline: no Worker import, route, Wrangler key or migration', () => {
  for (const stream of STREAMS) {
    assert.ok(!worker.includes(stream.module),
      `onboarding/worker.mjs must not import ${stream.module} in M1`);
  }
  assert.ok(!worker.includes("'/services'") && !worker.includes('"/services"'),
    'M1 must not register a /services route');

  const engineKeys = Object.keys(wrangler.vars ?? {})
    .filter(name => /PROVISION|ORCHESTRAT|ACTIVATION_SHELL|WS4|WS5|WS6/.test(name));
  assert.deepEqual(engineKeys, [],
    'M1 adds no Wrangler key; a hosted binding needs its own release decision');

  const engineMigrations = migrations
    .filter(name => /orchestrat|lifecycle|activation.shell/i.test(name));
  assert.deepEqual(engineMigrations, [],
    'M1 adds no D1 migration; the engine store is injected by its caller');
});
