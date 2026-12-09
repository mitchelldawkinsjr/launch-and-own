// M2 wiring verification.
//
// This check keeps the M2 streams linked from the shared files that make them
// real: the central npm test run, product CI, the repository/source indexes,
// the reused Worker app config and the existing D1 migration ledger.
//
// M2 is a migration milestone, not a release. It must not add a new onboarding
// route, Wrangler key or migration, and it must not claim live availability.
// WS7's review/digest module is the one shared-runtime touch: the existing
// option-execution store imports it. The forms adapter itself stays unbound
// from a live execution path, and WS9's `/provenance` route belongs to the
// customer-owned assistant Worker rather than the hosted onboarding Worker.
//
// It does not call a provider and does not change runtime behavior.
//
// Run: node --test tests/m2-wiring-check.mjs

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
    id: 'WS7',
    name: 'forms adapter',
    module: 'onboarding/ws7-forms',
    entry: 'onboarding/ws7-forms/index.mjs',
    testGlob: 'tests/ws7-forms/*.test.mjs',
    docCommand: 'node --test tests/ws7-forms/*.test.mjs',
    exports: {
      createFormsAdapter: 'function',
      buildFormsAdapterReview: 'function',
      assertFormsReviewUnchanged: 'function',
      formsReviewDigest: 'function',
      formsExecutionGrantId: 'function',
      describeFormsMutation: 'function',
      buildFormsRemovalAuthorization: 'function',
      createFormsRevocationProvider: 'function',
      proveFormsSubmissionAndReadback: 'function',
      verifyFormsLiveEvidence: 'function'
    }
  },
  {
    id: 'WS8',
    name: 'existing toolkit adapters',
    module: 'onboarding/ws8-existing',
    entry: 'onboarding/ws8-existing/index.mjs',
    testGlob: 'tests/ws8-existing/*.test.mjs',
    docCommand: 'node --test tests/ws8-existing/*.test.mjs',
    exports: {
      createDomainAdapter: 'function',
      createEmailAdapter: 'function',
      createAnalyticsAdapter: 'function',
      createPublicationAdapter: 'function',
      createPreviewAdapter: 'function',
      createMigrationRegistry: 'function',
      assertNoForbiddenMutations: 'function',
      buildPublicationDecision: 'function',
      verifyExistingLiveEvidence: 'function'
    }
  },
  {
    id: 'WS9',
    name: 'assistant integration',
    module: 'assistant/provisioning',
    entry: 'assistant/provisioning/contract.mjs',
    testGlob: 'tests/ws9-assistant/*.test.mjs',
    docCommand: 'node --test tests/ws9-assistant/*.test.mjs',
    exports: {
      buildAssistantManifest: 'function',
      buildAssistantUpdate: 'function',
      buildAssistantReview: 'function',
      verifyAssistantApproval: 'function',
      assistantPlan: 'function',
      assistantSourceArtifact: 'function',
      compareProvisioningManifest: 'function'
    }
  }
];

const SHARED_DOCS = ['README.md', 'AGENTS.md', 'docs/README.md'];
const REUSED_FLAGS = [
  'OPTION_FORMS_ENABLED',
  'OPTION_DOMAIN_ENABLED',
  'OPTION_EMAIL_ENABLED',
  'OPTION_ANALYTICS_ENABLED',
  'OPTION_SITE_FILES_ENABLED'
];

const pkg = json('package.json');
const worker = read('onboarding/worker.mjs');
const executionStore = read('onboarding/option-execution-store.mjs');
const assistantWorker = read('assistant/worker.mjs');
const wrangler = json('onboarding/wrangler.jsonc');
const migrations = readdirSync(join(ROOT, 'onboarding/migrations'));
const testWorkflow = read('.github/workflows/test.yml');

test('npm test runs every M2 Node suite and product CI runs npm test', () => {
  assert.match(testWorkflow, /-\s*run:\s*npm test\b/, 'product CI must run npm test');

  for (const stream of STREAMS) {
    assert.ok(pkg.scripts.test.includes(stream.testGlob),
      `${stream.id} test glob missing from package.json test: ${stream.testGlob}`);
  }

  // The direct globs replace the per-stream import stubs; keeping a stub would
  // run the same tests twice under the onboarding/*.test.mjs glob.
  assert.ok(!existsSync(join(ROOT, 'onboarding/ws7-forms.test.mjs')),
    'the WS7 import stub must be removed once tests/ws7-forms runs directly');
  assert.ok(!existsSync(join(ROOT, 'onboarding/ws8-existing.test.mjs')),
    'the WS8 import stub must be removed once tests/ws8-existing runs directly');
});

test('each M2 test directory exists and holds a test file', () => {
  for (const stream of STREAMS) {
    const directory = stream.testGlob.slice(0, stream.testGlob.lastIndexOf('/'));
    assert.ok(existsSync(join(ROOT, directory)), `${directory} must exist`);
    const files = readdirSync(join(ROOT, directory)).filter(name => name.endsWith('.test.mjs'));
    assert.ok(files.length > 0, `${directory} must contain at least one .test.mjs file`);
  }
});

test('the WS9 demo and plan commands stay out of the default test run', () => {
  assert.ok(!pkg.scripts.test.includes('demo-run.mjs'),
    'demo runs print a walkthrough and are manual, not CI');
  assert.ok(!pkg.scripts.test.includes('live-siteverify.mjs'),
    'the WS7 live Siteverify check needs real network keys and stays opt-in');
});

test('each M2 entry point exports the surface its stream documents', async () => {
  for (const stream of STREAMS) {
    const index = await import(`../${stream.entry}`);
    for (const [symbol, type] of Object.entries(stream.exports)) {
      assert.equal(typeof index[symbol], type,
        `${stream.entry} must export ${symbol}`);
    }
    assert.ok(existsSync(join(ROOT, stream.module)),
      `${stream.module} must exist`);
  }

  const run = await import('../assistant/provisioning/run.mjs');
  for (const symbol of [
    'runAssistantProvisioning', 'runAssistantUpdate', 'verifyAssistantProvisioning',
    'verifyAssistantUpdate', 'runAssistantUninstall', 'reconcileAssistantAttempt'
  ]) {
    assert.equal(typeof run[symbol], 'function', `assistant/provisioning/run.mjs must export ${symbol}`);
  }
});

test('the shared indexes link every M2 stream and its verification command', () => {
  for (const doc of SHARED_DOCS) {
    const text = read(doc);
    assert.ok(text.includes(HUB), `${doc} must link the #237 hub`);
    for (const stream of STREAMS) {
      assert.ok(text.includes(stream.module + '/') || text.includes(stream.module),
        `${doc} must link ${stream.module} (${stream.id})`);
    }
  }

  const docsIndex = read('docs/README.md');
  for (const stream of STREAMS) {
    assert.ok(docsIndex.includes(stream.docCommand),
      `docs/README.md must give the ${stream.id} verification command`);
  }

  const onboardingIndex = read('onboarding/README.md');
  assert.ok(onboardingIndex.includes('ws7-forms/README.md'), 'onboarding/README must link WS7');
  assert.ok(onboardingIndex.includes('ws8-existing/README.md'), 'onboarding/README must link WS8');
  assert.ok(onboardingIndex.includes('assistant/provisioning'), 'onboarding/README must point WS9 to the assistant contract');

  // WS7/WS8 reuse the hosted dispatch, app config and schema rather than adding
  // their own. The M2 index must link each shared integration point it reuses.
  for (const target of [
    'worker.mjs', 'post-launch-options.mjs', 'execute-option.mjs',
    'option-execution-store.mjs', 'wrangler.jsonc', 'migrations/'
  ]) {
    assert.ok(onboardingIndex.includes(target),
      `onboarding/README must link the reused integration point ${target}`);
  }

  const assistantContract = read('assistant/provisioning/CONTRACT.md');
  const assistantIndex = read('assistant/README.md');
  // WS9 runs in the customer's accounts, so its index links the customer-owned
  // setup, Worker, Wrangler example and migration directory.
  for (const target of [
    '../setup/provision.mjs', '../worker.mjs', '../wrangler.example.jsonc', '../migrations/'
  ]) {
    assert.ok(assistantContract.includes(`](${target})`),
      `the WS9 contract must link ${target}`);
    assert.ok(existsSync(join(ROOT, 'assistant/provisioning', target)),
      `the WS9 contract link ${target} must resolve`);
  }
  assert.ok(assistantIndex.includes('tests/ws9-assistant/*.test.mjs'),
    'assistant/README must say the WS9 suite runs in npm test');
  assert.ok(assistantContract.includes('tests/ws9-assistant/*.test.mjs'),
    'the WS9 contract must name its npm test glob');
});

test('M2 reuses the shipped app config instead of adding a key', () => {
  const vars = wrangler.vars ?? {};
  for (const flag of REUSED_FLAGS) {
    assert.ok(flag in vars, `M2 depends on the existing ${flag} flag`);
  }

  const m2Keys = Object.keys(vars).filter(name => /WS7|WS8|WS9|M2_|ADAPTER/i.test(name));
  assert.deepEqual(m2Keys, [],
    'M2 adds no Wrangler key; the adapters reuse the existing option flags');

  for (const flag of REUSED_FLAGS) {
    assert.equal(typeof vars[flag], 'string', `${flag} must stay a string var`);
  }
});

test('M2 adds no D1 migration to the onboarding ledger', () => {
  const m2Migrations = migrations.filter(name => /ws7|ws8|ws9/i.test(name));
  assert.deepEqual(m2Migrations, [],
    'M2 adds no D1 migration; WS7 reuses the existing forms/option schema');
});

test('the onboarding Worker gains no M2 route and only WS7 review is linked', () => {
  for (const stream of STREAMS) {
    if (stream.id === 'WS7') continue;
    assert.ok(!worker.includes(stream.module),
      `onboarding/worker.mjs must not import ${stream.module} in M2`);
  }
  assert.ok(!worker.includes('createFormsAdapter'),
    'the WS7 adapter must not be bound to the live execution path');
  for (const route of ["'/ws7'", "'/ws8'", "'/ws9'", '"/ws7"', '"/ws8"', '"/ws9"']) {
    assert.ok(!worker.includes(route), `M2 must not register a ${route} route`);
  }

  // The one intended shared-runtime touch: the existing execution store
  // imports the WS7 review/digest module, and the shipped options route still
  // goes through that store.
  assert.match(executionStore, /from '\.\/ws7-forms\/review\.mjs'/,
    'option-execution-store.mjs must keep importing the WS7 review module');
  assert.ok(worker.includes("from './post-launch-options.mjs'"),
    'the onboarding Worker must keep the shipped post-launch options route');
});

test('WS9 lives in the customer-owned assistant, including its provenance route', () => {
  assert.match(assistantWorker, /url\.pathname === '\/provenance'/,
    'the customer-owned assistant Worker exposes /provenance for update verification');
  assert.match(assistantWorker, /url\.pathname === '\/self-check'/,
    'the customer-owned assistant Worker exposes /self-check');
  assert.ok(!worker.includes('assistant/provisioning'),
    'the hosted onboarding Worker does not import the customer-run assistant contract');

  const manifest = json('assistant/provisioning/manifest.json');
  assert.equal(manifest.contract?.service, 'assistant',
    'the assistant manifest must stay stamped with the shared service id');
});
