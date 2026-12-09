import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  accessGuide, consentText, contractAdapters, defaultAdapters, fillName, installGuide,
  preflight, rollback, runProvision
} from './provision.mjs';
import { projectSetupState, assistantSourceArtifact } from '../provisioning/contract.mjs';
import { digestOf } from '../../src/ws2-provisioning/index.mjs';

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
    readProviderAuthority: async ({ origin, owner }) => {
      const now = Math.floor(Date.now() / 1000);
      return {
        ownerLogin: owner, ownerId: OWNER_ID, accountId: ACCOUNT,
        origin, workersPlan: 'free', websiteRepositoryId: 67890,
        evidence: {
          observedAt: now, expiresAt: now + 600,
          github: { connected: true, plan: 'free',
            scopes: ['repository_creation:write', 'administration:write', 'contents:write'] },
          cloudflare: { connected: true, plan: 'free', accountId: ACCOUNT,
            scopes: ['d1.write', 'workers-scripts.admin', 'ai.write'] }
        }
      };
    },
    authorizeMutation: async mutation => ({
      authorized: true, approvalDigest: mutation.approvalDigest, mutationDigest: digestOf(mutation),
      ownerId: OWNER_ID, accountId: ACCOUNT, artifact: { upstreamSha: mutation.upstreamSha, digest: 'b'.repeat(64) }
    }),
    inspectDeployment: async ({ origin, worker }) => ({
      ...assistantSourceArtifact({ upstreamSha: SHA }), origin, workerId: worker.resourceId,
      accountId: ACCOUNT, deploymentId: 'deployed-version', artifactDigest: 'b'.repeat(64)
    }),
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
    deploy: async () => {
      calls.push(['deploy']);
      return { workerId: 'lo-assistant-willow', artifactDigest: 'b'.repeat(64) };
    },
    secretPut: async (name) => { calls.push(['secretPut', name]); },
    deleteD1: async (name) => { calls.push(['deleteD1', name]); },
    deleteWorker: async (name) => { calls.push(['deleteWorker', name]); },
    healthz: async () => ({ status: 200, body: 'ok' }),
    selfCheck: async () => ({ status: 200, body: '{"github":"ok"}', repositoryId: 67890 }),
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
    if (/Type CONFIGURED/.test(question)) return 'CONFIGURED';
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
    assert.equal(calls.filter(call => call[0] === 'deploy').length, 1,
      'owner setup does not redeploy the Worker from the CLI');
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
    deploy: async () => {
      calls.push(['deploy']);
      return { workerId: 'lo-assistant-willow', artifactDigest: 'b'.repeat(64) };
    },
    secretPut: async (name) => { calls.push(['secretPut', name]); },
    healthz: async () => ({ status: 200, body: 'ok' }),
    selfCheck: async () => ({ status: 200, body: '{"github":"ok"}', repositoryId: 67890 }),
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
    if (/Type CONFIGURED/.test(question)) {
      if (phase === 'interrupt') throw Error('paused by test');
      return 'CONFIGURED';
    }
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
    assert.equal(calls.filter(call => ['createD1', 'migrateD1', 'deploy'].includes(call[0])).length, before);
    assert.equal(resumed.state.steps.install.status, 'done');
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

    await assert.rejects(runProvision({}, { adapters, resumePath: result.path }),
      /setup_mode_changed/);
    await assert.rejects(rollback(), /approved_uninstall_required/);
    assert.deepEqual(calls, []);

  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('contract adapters return the exact WS2 result shape for every operation', async () => {
  const adapters = baseAdapters({
    createD1: async (name) => ({ name, id: 'db-1' }),
    migrateD1: async () => {},
    deploy: async () => ({ workerId: 'lo-assistant-willow', artifactDigest: 'b'.repeat(64) }),
    secretPut: async () => {},
    healthz: async () => ({ status: 200, body: 'ok' }),
    writeWranglerVars: async () => {},
    ensureRepo: async () => ({ name: 'tester/willow-assistant', id: 'tester/willow-assistant', created: true })
  });
  const state = { owner: 'tester', siteSlug: 'willow' };
  const built = contractAdapters({ adapters, state, upstreamSha: SHA,
    origin: 'https://assistant.example.com',
    authorize: async () => ({ artifact: { upstreamSha: SHA, digest: 'b'.repeat(64) } }) });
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

test('owner self-check supplies Access credentials and the CSRF token for the actual route', async () => {
  const origin = 'https://assistant.example.com';
  const requests = [];
  const csrf = 'a'.repeat(64);
  const adapters = defaultAdapters({
    getAccessToken: async value => { assert.equal(value, origin); return 'a.b.c'; },
    fetchFn: async (url, options) => {
      requests.push({ url, options });
      return url.endsWith('/status')
        ? Response.json({ access: 'ok', csrf })
        : Response.json({ github: 'ok' }, { headers: { 'x-assistant-repository-id': '67890' } });
    }
  });
  const result = await adapters.selfCheck(origin);
  assert.equal(result.status, 200);
  assert.equal(result.repositoryId, 67890);
  assert.deepEqual(requests.map(request => request.url), [origin + '/status', origin + '/self-check']);
  assert.equal(requests[1].options.body.get('csrf'), csrf);
  assert.equal(requests[1].options.headers['cf-access-jwt-assertion'], 'a.b.c');
  assert.equal(requests[1].options.redirect, 'manual');
});

test('an interrupted migration preserves the database ID and blocks duplicate creation', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lo-migration-resume-'));
  let count = 0;
  let observedId;
  const adapters = baseAdapters({
    createD1: async () => { count += 1; return { id: 'db-1' }; },
    migrateD1: async () => { throw Error('migration connection lost'); },
    observeResource: async (_context, target) => {
      observedId = target.targetResourceId;
      return { found: false, provider: null, output: null,
        error: { code: 'provider_observation_unavailable', retryable: true } };
    }
  });
  const input = {
    siteSlug: 'willow', owner: 'tester', websiteRepo: 'tester/esp-willow', upstreamSha: SHA,
    origin: 'https://assistant.example.com'
  };
  const prompt = async question => /Type ([a-f0-9]{12}) to approve/.exec(question)?.[1] ?? 'YES';
  try {
    await assert.rejects(runProvision(input, { adapters, prompt, stateDir: dir }), /migration connection lost/);
    const path = join(dir, (await readdir(dir)).find(name => name.startsWith('state.')));
    const saved = JSON.parse(await readFile(path, 'utf8'));
    assert.equal(saved.contract.provisionalDatabase.resourceId, 'db-1');
    assert.equal(saved.contract.receipts[0].outcome, 'unknown');
    await assert.rejects(runProvision(input, { adapters, prompt, resumePath: path }), /observation failed/);
    assert.equal(observedId, 'db-1');
    assert.equal(count, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
