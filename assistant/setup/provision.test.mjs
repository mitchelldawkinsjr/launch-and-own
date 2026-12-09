import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  accessGuide, consentText, contractAdapters, fillName, installGuide, newState,
  preflight, rollback, runProvision
} from './provision.mjs';
import { projectSetupState, assistantSourceArtifact } from '../provisioning/contract.mjs';

const SHA = 'a'.repeat(40);
const ACCOUNT = 'a'.repeat(32);
const OWNER_ID = 4242;

function baseAdapters(overrides = {}) {
  return {
    nodeVersion: () => '22.12.0',
    whoami: async () => 'account tester ' + ACCOUNT,
    listD1: async () => [],
    accountId: async () => ACCOUNT,
    ownerId: async () => OWNER_ID,
    ...overrides
  };
}

test('fillName and consent copy stay customer-owned and pause for Access and App install', () => {
  assert.equal(fillName('{owner}/{siteSlug}-assistant', { owner: 'tester', siteSlug: 'willow' }), 'tester/willow-assistant');
  const text = consentText({
    owner: 'tester', siteSlug: 'willow', websiteRepo: 'tester/esp-willow', workersPlan: 'free', email: 'a@example.com'
  });
  assert.match(text, /Launch & Own does not receive access/);
  assert.match(text, /pause twice/);
  assert.doesNotMatch(text, /free forever/i);
  assert.match(accessGuide({ siteSlug: 'willow', origin: 'https://assistant.example.com' }), /Access application/);
  assert.match(installGuide({ appSlug: 'willow-assistant', websiteRepo: 'tester/esp-willow' }), /Only select repositories/);
});

test('preflight refuses old Node, bad inputs and a missing fence identity', async () => {
  assert.equal((await preflight({
    siteSlug: 'willow', websiteRepo: 'tester/esp-willow', upstreamSha: SHA
  }, baseAdapters({ nodeVersion: () => '20.0.0' }))).ok, false);

  assert.equal((await preflight({
    siteSlug: 'Bad_Slug', websiteRepo: 'tester/esp-willow', upstreamSha: SHA
  }, baseAdapters())).ok, false);

  const noIds = await preflight({
    siteSlug: 'willow', websiteRepo: 'tester/esp-willow', upstreamSha: SHA
  }, baseAdapters({ accountId: async () => null, ownerId: async () => null }));
  assert.equal(noIds.ok, false);
  assert.ok(noIds.errors.some(error => /owner id/.test(error)));
  assert.ok(noIds.errors.some(error => /account id/.test(error)));

  const ok = await preflight({
    siteSlug: 'willow', websiteRepo: 'tester/esp-willow', upstreamSha: SHA
  }, baseAdapters());
  assert.equal(ok.ok, true);
  assert.equal(ok.report.d1Count, 0);
  assert.equal(ok.report.ownerId, OWNER_ID);
  assert.equal(ok.report.accountId, ACCOUNT);
});

test('the live flow executes the shared contract, requires exact approval and persists receipts', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lo-contract-'));
  const calls = [];
  const provenance = assistantSourceArtifact({ upstreamSha: SHA });
  const adapters = baseAdapters({
    createD1: async (name) => { calls.push(['createD1', name]); return { name, id: 'db-1' }; },
    migrateD1: async (name) => { calls.push(['migrateD1', name]); },
    deploy: async () => { calls.push(['deploy']); },
    secretPut: async (name) => { calls.push(['secretPut', name]); },
    deleteD1: async (name) => { calls.push(['deleteD1', name]); },
    deleteWorker: async (name) => { calls.push(['deleteWorker', name]); },
    healthz: async () => ({ status: 200, body: 'ok' }),
    selfCheck: async () => ({ status: 200, body: '{"access":"ok","github":"ok"}' }),
    provenance: async () => provenance,
    ensureRepo: async () => ({ name: 'tester/willow-assistant', id: 'tester/willow-assistant', created: true }),
    writeWranglerVars: async (vars) => { calls.push(['vars', Object.keys(vars).join(',')]); },
    runManifestExchange: async () => ({ appId: 99, slug: 'willow-assistant', secretSaved: true })
  });

  const questions = [];
  let approvedDigest = null;
  const answers = new Map();
  const prompt = async (question) => {
    questions.push(question);
    if (/Type YES/.test(question)) return 'YES';
    const code = /Type ([a-f0-9]{12}) to approve/.exec(question);
    if (code) { approvedDigest = code[1]; return code[1]; }
    if (/Access team domain/.test(question)) return 'team.example.com';
    if (/Access AUD/.test(question)) return 'aud-1';
    if (/Access sub/.test(question)) return 'owner-sub';
    if (/Installation id/.test(question)) return '12345';
    if (/Website repository id/.test(question)) return '67890';
    if (/Press Enter/.test(question)) return '';
    if (answers.has(question)) return answers.get(question);
    throw Error('unexpected prompt: ' + question);
  };

  try {
    const result = await runProvision({
      siteSlug: 'willow', owner: 'tester', websiteRepo: 'tester/esp-willow',
      upstreamSha: SHA, email: 'a@example.com', workersPlan: 'free',
      origin: 'https://assistant.example.com'
    }, { adapters, prompt, stateDir: dir });

    // Exact owner approval was requested over the manifest digest, before any write.
    assert.match(questions[1], /Exact provisioning approval/);
    assert.match(questions[1], new RegExp('upstream:\\s+' + SHA));
    assert.ok(approvedDigest);
    assert.equal(result.state.contract.approval.approvalDigest.slice(0, 12), approvedDigest);
    assert.equal(result.state.contract.lifecycle, 'live');
    assert.equal(result.state.steps['self-check'].status, 'done');
    assert.equal(result.state.contract.verified.sourceVerified, true);
    assert.equal(projectSetupState(result.state).state, 'live');

    // Three provider receipts, persisted on disk, in dependency order.
    assert.deepEqual(result.state.contract.receipts.map(receipt => receipt.resourceKey),
      ['database', 'repository', 'worker']);
    const saved = JSON.parse(await readFile(result.path, 'utf8'));
    assert.equal(saved.contract.receipts.length, 3);
    assert.equal(saved.contract.manifestDigest, result.state.contract.manifestDigest);
    assert.doesNotMatch(JSON.stringify(saved), /KEK=|BEGIN .*PRIVATE KEY|base64url/);
    assert.deepEqual(result.state.createdThisRun.map(item => item.id),
      ['d1', 'assistant-repo', 'worker']);
    assert.equal(calls.filter(call => call[0] === 'createD1').length, 1);
    assert.equal(calls.filter(call => call[0] === 'deploy').length, 3,
      'worker deploy plus the Access and install redeploys');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an interrupted run resumes from persisted receipts without repeating provider writes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lo-resume-'));
  const calls = [];
  const provenance = assistantSourceArtifact({ upstreamSha: SHA });
  const makeAdapters = () => baseAdapters({
    createD1: async (name) => { calls.push(['createD1', name]); return { name, id: 'db-1' }; },
    migrateD1: async (name) => { calls.push(['migrateD1', name]); },
    deploy: async () => { calls.push(['deploy']); },
    secretPut: async (name) => { calls.push(['secretPut', name]); },
    healthz: async () => ({ status: 200, body: 'ok' }),
    selfCheck: async () => ({ status: 200, body: '{"access":"ok","github":"ok"}' }),
    provenance: async () => provenance,
    ensureRepo: async () => ({ name: 'tester/willow-assistant', id: 'tester/willow-assistant', created: true }),
    writeWranglerVars: async (vars) => { calls.push(['vars', Object.keys(vars).join(',')]); },
    runManifestExchange: async () => ({ appId: 99, slug: 'willow-assistant', secretSaved: true })
  });

  let phase = 'interrupt';
  const prompt = async (question) => {
    if (/Type YES/.test(question)) return 'YES';
    const code = /Type ([a-f0-9]{12}) to approve/.exec(question);
    if (code) return code[1];
    if (/Access team domain/.test(question)) {
      // First pass: the owner stops here, after the three provider writes.
      if (phase === 'interrupt') throw Error('paused by test');
      return 'team.example.com';
    }
    if (/Access AUD/.test(question)) return 'aud-1';
    if (/Access sub/.test(question)) return 'owner-sub';
    if (/Installation id/.test(question)) return '12345';
    if (/Website repository id/.test(question)) return '67890';
    if (/Press Enter/.test(question)) return '';
    throw Error('unexpected prompt: ' + question);
  };

  try {
    await assert.rejects(runProvision({
      siteSlug: 'willow', owner: 'tester', websiteRepo: 'tester/esp-willow',
      upstreamSha: SHA, email: 'a@example.com', workersPlan: 'free',
      origin: 'https://assistant.example.com'
    }, { adapters: makeAdapters(), prompt, stateDir: dir }), /paused by test/);

    const files = await readdir(dir);
    const savedPath = join(dir, files.find(name => name.startsWith('state.')));
    const interrupted = await readFile(savedPath, 'utf8');
    assert.equal(JSON.parse(interrupted).contract.receipts.length, 3);

    const before = calls.filter(call => ['createD1', 'migrateD1', 'deploy'].includes(call[0])).length;
    phase = 'resume';
    const resumed = await runProvision({
      siteSlug: 'willow', owner: 'tester', websiteRepo: 'tester/esp-willow',
      upstreamSha: SHA, email: 'a@example.com', workersPlan: 'free',
      origin: 'https://assistant.example.com'
    }, { adapters: makeAdapters(), prompt, resumePath: savedPath });

    assert.equal(resumed.state.contract.lifecycle, 'live');
    assert.equal(resumed.state.contract.receipts.length, 3, 'no new write receipts');
    const repeatedCreates = calls.filter(call => call[0] === 'createD1').length;
    assert.equal(repeatedCreates, 1, 'the D1 database was never created twice');
    assert.ok(calls.filter(call => ['createD1', 'migrateD1'].includes(call[0])).length <= 2);
    assert.ok(calls.length > before, 'the resume continued with the owner pauses');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('dry-run builds the contract plan but never reports live and creates nothing', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lo-dry-'));
  const calls = [];
  const adapters = baseAdapters({
    createD1: async (name) => { calls.push(['createD1', name]); return { name, id: 'db-1' }; },
    deploy: async () => { calls.push(['deploy']); },
    deleteD1: async (name) => { calls.push(['deleteD1', name]); },
    deleteWorker: async (name) => { calls.push(['deleteWorker', name]); },
    deleteRepo: async (name) => { calls.push(['deleteRepo', name]); },
    healthz: async () => ({ status: 200, body: 'ok' }),
    selfCheck: async () => ({ status: 200, body: '{"access":"ok"}' }),
    ensureRepo: async () => ({ name: 'tester/willow-assistant', id: 'tester/willow-assistant', created: true }),
    writeWranglerVars: async () => {},
    runManifestExchange: async () => ({ appId: 99, slug: 'willow-assistant', secretSaved: true })
  });

  try {
    const result = await runProvision({
      siteSlug: 'willow', owner: 'tester', websiteRepo: 'tester/esp-willow',
      upstreamSha: SHA, email: 'a@example.com', workersPlan: 'free',
      origin: 'https://assistant.example.com'
    }, { adapters, dryRun: true, stateDir: dir, prompt: async () => 'YES' });

    assert.deepEqual(calls, [], 'dry-run creates no provider resources');
    assert.equal(result.state.steps['self-check'].status, 'done');
    assert.equal(result.state.simulated, true);
    assert.equal(result.state.contract.simulated, true);
    // A completed dry run is simulated, not live — including through plan --state.
    const projection = projectSetupState(result.state);
    assert.equal(projection.simulated, true);
    assert.notEqual(projection.state, 'live');
    assert.equal(projection.next, 'deploy');
    assert.ok(result.state.contract.preview.source.upstreamSha === SHA);
    const saved = JSON.parse(await readFile(result.path, 'utf8'));
    assert.equal(saved.simulated, true);
    assert.doesNotMatch(JSON.stringify(saved), /pem|BEGIN/);

    // Rollback retains the repository, matching the shared rollback contract.
    const live = newState({
      siteSlug: 'willow', owner: 'tester', websiteRepo: 'tester/esp-willow', upstreamSha: SHA, runId: 'run-live'
    });
    live.createdThisRun = [
      { id: 'assistant-repo', name: 'tester/willow-assistant' },
      { id: 'd1', name: 'lo-assistant-willow' },
      { id: 'worker', name: 'lo-assistant-willow' }
    ];
    const report = await rollback(live, adapters);
    assert.deepEqual(report, [
      'deleted worker lo-assistant-willow',
      'deleted d1 lo-assistant-willow',
      'retained repo tester/willow-assistant (remove it yourself if you do not want it)'
    ]);
    assert.deepEqual(calls, [
      ['deleteWorker', 'lo-assistant-willow'],
      ['deleteD1', 'lo-assistant-willow']
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('contract adapters return the exact WS2 result shape for every operation', async () => {
  const adapters = baseAdapters({
    createD1: async (name) => ({ name, id: 'db-1' }),
    migrateD1: async () => {},
    deploy: async () => {},
    secretPut: async () => {},
    healthz: async () => ({ status: 200, body: 'ok' }),
    writeWranglerVars: async () => {},
    ensureRepo: async () => ({ name: 'tester/willow-assistant', id: 'tester/willow-assistant', created: true })
  });
  const state = { owner: 'tester', siteSlug: 'willow' };
  const built = contractAdapters({ adapters, state, upstreamSha: SHA, origin: 'https://assistant.example.com' });
  assert.equal(built.github.provider, 'github');
  assert.equal(built.cloudflare.provider, 'cloudflare');
  const implementation = built.cloudflare.implementations['cloudflare.workers.script.upload'];
  assert.equal(typeof implementation.apply, 'function');
  assert.equal(implementation.remove, null);
  const removal = built.cloudflare.implementations['cloudflare.d1.database.delete'];
  assert.equal(removal.apply, null);
  assert.equal(typeof removal.remove, 'function');
  // A fake context is enough to prove the shape the shared validator expects.
  const result = await implementation.apply({
    operationId: 'cloudflare.workers.script.upload',
    identity: { idempotencyKey: 'k'.repeat(64), providerName: 'lo-assistant-willow' }
  });
  assert.equal(result.outcome, 'applied');
  assert.deepEqual(Object.keys(result).sort(), ['error', 'outcome', 'output', 'provider']);
  assert.equal(result.provider.resourceName, 'lo-assistant-willow');
  assert.match(result.output.digest, /^[a-f0-9]{64}$/);
  assert.equal(result.output.revision, SHA);
});
