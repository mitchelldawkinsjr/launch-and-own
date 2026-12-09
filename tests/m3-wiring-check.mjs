// M3 wiring verification.
//
// This check keeps the M3 streams linked from the shared files that make them
// real: the central npm test run, product CI, the repository/source indexes and
// the module entry points. M3 is an extensible-catalogue milestone, not a
// release: it must not add a hosted onboarding route, Wrangler key or D1
// migration, and it must not claim a live service.
//
// WS10 (catalogue and extension SDK) and WS12 (operational UX) are route-less
// offline modules. WS11's chatbot Worker, Wrangler template and D1 migration
// belong to the customer's own Cloudflare account, and its reviewed WS2/WS3
// catalogue revision stays uninstalled until the owner records a scope decision
// and the M0 contract owners land the exact patch.
//
// It does not call a provider and does not change runtime behavior.
//
// Run: node --test tests/m3-wiring-check.mjs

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
    id: 'WS10',
    name: 'catalogue and extension SDK',
    module: 'onboarding/ws10-catalog',
    entry: 'onboarding/ws10-catalog/index.mjs',
    testGlob: 'tests/ws10-catalog/*.test.mjs',
    docCommand: 'node --test tests/ws10-catalog/*.test.mjs',
    indexDocs: ['README.md', 'AGENTS.md', 'docs/README.md', 'onboarding/README.md'],
    exports: {
      createServiceRegistry: 'function',
      defineExtension: 'function',
      detectSiteProfile: 'function',
      compatibleServices: 'function',
      describeService: 'function',
      createExtensionAdapter: 'function',
      createFixtureRegistry: 'function',
      refuseUploadedManifest: 'function'
    }
  },
  {
    id: 'WS11',
    name: 'customer AI chatbot',
    module: 'assistant/chatbot',
    entry: 'assistant/chatbot/index.mjs',
    testGlob: 'tests/ws11-first/*.test.mjs',
    docCommand: 'node --test tests/ws11-first/*.test.mjs',
    indexDocs: ['README.md', 'AGENTS.md', 'docs/README.md', 'onboarding/README.md', 'assistant/README.md'],
    exports: {
      verifyProviderEvidence: 'function',
      createOwnerScopeDecision: 'function',
      readSelection: 'function',
      installationStatus: 'function',
      assertInstalled: 'function',
      chatbotPlan: 'function',
      createChatbotAdapter: 'function',
      verifyChatbotReachability: 'function',
      assertChatbotRuntimeIsolation: 'function'
    }
  },
  {
    id: 'WS12',
    name: 'operational UX',
    module: 'onboarding/ws12-operational',
    entry: 'onboarding/ws12-operational/index.mjs',
    testGlob: 'tests/ws12-operational/*.test.mjs',
    docCommand: 'node --test tests/ws12-operational/*.test.mjs',
    indexDocs: ['README.md', 'AGENTS.md', 'docs/README.md', 'onboarding/README.md'],
    exports: {
      createOperationalInventory: 'function',
      createOperationalActions: 'function',
      servicePaths: 'function',
      levelsFor: 'function',
      inventoryBody: 'function',
      detailBody: 'function',
      formatServiceRecord: 'function'
    }
  }
];

const SHARED_DOCS = ['README.md', 'AGENTS.md', 'docs/README.md'];
const MANUAL_COMMANDS = [
  'tests/ws10-catalog/demo-run.mjs',
  'tests/ws11-first/preview-lifecycle.mjs',
  'tests/ws12-operational/demo-run.mjs',
  'assistant/chatbot/demo.mjs'
];

const pkg = json('package.json');
const worker = read('onboarding/worker.mjs');
const wrangler = json('onboarding/wrangler.jsonc');
const migrations = readdirSync(join(ROOT, 'onboarding/migrations'));
const testWorkflow = read('.github/workflows/test.yml');

test('npm test runs every M3 Node suite and product CI runs npm test', () => {
  assert.match(testWorkflow, /-\s*run:\s*npm test\b/, 'product CI must run npm test');
  assert.match(testWorkflow, /-\s*run:\s*npm run qa:distribution\b/,
    'product CI must keep the distribution release gates');
  assert.match(testWorkflow, /-\s*run:\s*npm run preflight:onboarding\b/,
    'product CI must keep the onboarding preflight');

  for (const stream of STREAMS) {
    assert.ok(pkg.scripts.test.includes(stream.testGlob),
      `${stream.id} test glob missing from package.json test: ${stream.testGlob}`);
  }

  // The direct globs replace the per-stream import aggregators; keeping an
  // aggregator would run the same tests twice under the onboarding/* or
  // assistant/* glob.
  assert.ok(!existsSync(join(ROOT, 'onboarding/ws10-catalog.test.mjs')),
    'the WS10 import aggregator must be removed once tests/ws10-catalog runs directly');
  assert.ok(!existsSync(join(ROOT, 'assistant/ws11-first.test.mjs')),
    'the WS11 import aggregator must be removed once tests/ws11-first runs directly');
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

test('each M3 test directory exists and the demo runs stay manual', () => {
  for (const stream of STREAMS) {
    const directory = stream.testGlob.slice(0, stream.testGlob.lastIndexOf('/'));
    assert.ok(existsSync(join(ROOT, directory)), `${directory} must exist`);
    const files = readdirSync(join(ROOT, directory)).filter(name => name.endsWith('.test.mjs'));
    assert.ok(files.length > 0, `${directory} must contain at least one .test.mjs file`);
  }

  for (const command of MANUAL_COMMANDS) {
    assert.ok(existsSync(join(ROOT, command)), `${command} must exist`);
    assert.ok(!pkg.scripts.test.includes(command),
      `${command} is a manual walkthrough and stays out of the default test run`);
  }
});

test('each M3 entry point exports the surface its stream documents', async () => {
  for (const stream of STREAMS) {
    const index = await import(`../${stream.entry}`);
    for (const [symbol, type] of Object.entries(stream.exports)) {
      assert.equal(typeof index[symbol], type,
        `${stream.entry} must export ${symbol}`);
    }
    assert.ok(existsSync(join(ROOT, stream.module, 'README.md')),
      `${stream.module}/README.md must exist`);
  }
});

test('the shared indexes link every M3 stream and its verification command', () => {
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

  const onboardingIndex = read('onboarding/README.md');
  assert.ok(onboardingIndex.includes('ws10-catalog/README.md'),
    'onboarding/README must link the WS10 catalogue');
  assert.ok(onboardingIndex.includes('ws12-operational/README.md'),
    'onboarding/README must link the WS12 operational UX');
  assert.ok(onboardingIndex.includes('../assistant/chatbot/README.md'),
    'onboarding/README must point WS11 to the customer-owned chatbot');

  const assistantIndex = read('assistant/README.md');
  assert.ok(assistantIndex.includes('chatbot/README.md'),
    'assistant/README must link the WS11 chatbot');
  assert.ok(assistantIndex.includes('tests/ws11-first/*.test.mjs'),
    'assistant/README must say the WS11 suite runs in npm test');

  for (const stream of STREAMS) {
    for (const doc of stream.indexDocs) {
      const text = read(doc);
      assert.ok(text.includes(stream.testGlob),
        `${doc} must name the ${stream.id} npm test glob: ${stream.testGlob}`);
    }
  }
});

test('M3 adds no hosted app-config key and no onboarding migration', () => {
  const vars = wrangler.vars ?? {};
  const m3Keys = Object.keys(vars).filter(name => /WS1[012]|M3_|CATALOG|CHATBOT/i.test(name));
  assert.deepEqual(m3Keys, [],
    'M3 adds no hosted Wrangler key; WS11 bindings stay in the customer-owned template');

  const m3Migrations = migrations.filter(name => /ws1[012]|chatbot|catalog/i.test(name));
  assert.deepEqual(m3Migrations, [],
    'M3 adds no onboarding D1 migration; WS11 owns its customer database');
});

test('the hosted onboarding Worker gains no M3 route or import', () => {
  for (const stream of STREAMS) {
    assert.ok(!worker.includes(stream.module),
      `onboarding/worker.mjs must not import ${stream.module}`);
  }
  for (const route of [
    "'/services'", '"/services"', "'/catalog'", '"/catalog"',
    "'/chatbot'", '"/chatbot"', "'/chat'", '"/chat"'
  ]) {
    assert.ok(!worker.includes(route), `M3 must not register a ${route} route`);
  }
  assert.ok(worker.includes("from './post-launch-options.mjs'"),
    'the onboarding Worker must keep the shipped post-launch options route');
});

test('WS11 routes and bindings live in the customer-owned deployment', async () => {
  const chatbot = await import('../assistant/chatbot/index.mjs');
  const chatbotWorker = read('assistant/chatbot/worker.mjs');
  assert.deepEqual([...chatbot.CHATBOT_ROUTES],
    ['/chat', '/widget.js', '/chatbot/healthz', '/chatbot/provenance'],
    'the customer chatbot serves exactly the four reviewed same-origin routes');
  assert.match(chatbotWorker, /CHATBOT_ROUTE_PATHS/,
    'the customer chatbot Worker must route through the shared route table');
  assert.ok(!chatbotWorker.includes('../provisioning'),
    'the public chatbot must not import the private assistant');
  assert.ok(!chatbotWorker.includes('../../onboarding/worker.mjs'),
    'the customer chatbot must not import the hosted onboarding Worker');

  const template = read('assistant/chatbot/wrangler.example.jsonc');
  assert.ok(template.includes('lo-chatbot-<site-slug>'),
    'the WS11 Wrangler template must name the customer-owned Worker');
  for (const route of chatbot.CHATBOT_ROUTES) {
    assert.ok(template.includes('<site-hostname>' + route),
      `the WS11 template must route ${route} on the site hostname`);
  }
  for (const binding of ['"binding": "DB"', '"binding": "AI"', '"binding": "AI_SEARCH"']) {
    assert.ok(template.includes(binding), `the WS11 template must bind ${binding}`);
  }
  assert.ok(template.includes('TURNSTILE_SECRET'),
    'the WS11 template must document the Turnstile secret as a Worker secret');

  const migration = read('assistant/chatbot/migrations/0001_init.sql');
  assert.equal(migration, read('assistant/chatbot/schema.sql'),
    'the applied WS11 migration must match the pinned schema digest input');

  const docsIndex = read('docs/README.md');
  assert.ok(docsIndex.includes('assistant/chatbot/README.md'),
    'docs/README.md must link the WS11 deploy guide');
});

test('M3 claims no live service and keeps the WS11 revision honest', async () => {
  const catalog = await import('../onboarding/ws10-catalog/index.mjs');
  const registry = catalog.createServiceRegistry();
  registry.assertAligned();

  for (const entry of registry.entries) {
    assert.ok(['not_available', 'fixture_only'].includes(entry.availability),
      `registry entry ${entry.id} must not claim availability in M3`);
    if (entry.kind === 'platform') {
      assert.equal(entry.availability, 'not_available',
        `platform entry ${entry.id} stays not_available until the release matrix says otherwise`);
    }
  }

  const chatbot = await import('../assistant/chatbot/index.mjs');
  const status = chatbot.installationStatus();
  for (const entry of status.patch) {
    assert.ok(existsSync(join(ROOT, entry.file)),
      `the WS11 catalogue patch target ${entry.file} must exist`);
  }
  if (status.installed) {
    assert.deepEqual(status.missing, [], 'an installed revision reports no missing insertion');
  } else {
    assert.ok(status.missing.length > 0, 'an uninstalled revision names every missing insertion');
    assert.throws(() => chatbot.assertInstalled(), error => {
      assert.equal(error.code, 'catalogue_revision_not_installed');
      assert.equal(error.details.installed, false);
      return true;
    }, 'the chatbot adapter must refuse until the reviewed catalogue revision lands');
  }
  assert.equal(registry.has(chatbot.CHATBOT_SERVICE_ID), status.installed,
    'the WS10 registry exposes the chatbot service only when the revision is installed');

  const matrix = json('distribution/release-matrix.json');
  const claimed = Object.keys(matrix.surfaces ?? {}).filter(name => /chatbot|catalog/i.test(name));
  assert.deepEqual(claimed, [],
    'M3 adds no release-matrix surface; installing the chatbot is a separate owner decision');
});
