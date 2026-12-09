// WS9: the plan CLI runs against the shared contracts.
//
// The command is the owner-facing dry run: it prints the exact provider names,
// the incremental scopes, the preflight result from owner evidence and the
// approval digest, and it never claims "ready" without evidence.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { ACCOUNT_ID, NOW, OWNER, SITE, UPSTREAM_SHA, BINDINGS } from './scenario.mjs';

const run = promisify(execFile);
const CLI = fileURLToPath(new URL('../../assistant/provisioning/plan.mjs', import.meta.url));

async function cli(args, { expectFailure = false } = {}) {
  try {
    const { stdout, stderr } = await run(process.execPath, [CLI, ...args], { encoding: 'utf8' });
    assert.equal(expectFailure, false, 'expected the command to fail');
    return { stdout, stderr, code: 0 };
  } catch (error) {
    if (!expectFailure) throw error;
    return { stdout: error.stdout ?? '', stderr: error.stderr ?? '', code: error.code };
  }
}

function args(extra = []) {
  return [
    '--owner', OWNER.login,
    '--owner-id', String(OWNER.id),
    '--account-id', ACCOUNT_ID,
    '--site-slug', SITE.slug,
    '--site-id', SITE.id,
    '--upstream-sha', UPSTREAM_SHA,
    '--bindings-sha', BINDINGS,
    '--description', 'Willow Studio assistant',
    '--now', String(NOW),
    ...extra
  ];
}

test('without evidence the plan prints and preflight is honestly not run', async () => {
  const { stdout } = await cli(args());
  assert.match(stdout, /shared WS2\/WS3 contract/);
  assert.match(stdout, /lo-assistant-willow-studio/);
  assert.match(stdout, /willow-studio-assistant-app/);
  assert.match(stdout, /ai.write, d1.write, workers-scripts.admin/);
  assert.match(stdout, /preflight: not run/);
  assert.match(stdout, /Nothing is approved/);
  assert.match(stdout, /local plan drift: clean/);
});

test('with owner evidence the plan shows a ready preflight and an approval digest', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ws9-evidence-'));
  const evidencePath = join(dir, 'evidence.json');
  await writeFile(evidencePath, JSON.stringify({
    observedAt: NOW,
    expiresAt: NOW + 600,
    github: { connected: true, plan: 'free', scopes: ['repository_creation:write', 'contents:write'] },
    cloudflare: {
      connected: true, plan: 'free',
      scopes: ['d1.write', 'workers-scripts.admin', 'ai.write'],
      accountId: ACCOUNT_ID
    }
  }), 'utf8');
  try {
    const { stdout } = await cli(args(['--evidence', evidencePath, '--json']));
    const report = JSON.parse(stdout);
    assert.equal(report.preflight.status, 'ready');
    assert.deepEqual(report.preflight.blockers, []);
    assert.deepEqual(report.scope.newScopes, ['ai.write', 'd1.write', 'workers-scripts.admin']);
    assert.match(report.approval.approvalDigest, /^[a-f0-9]{64}$/);
    assert.equal(report.source.upstreamSha, UPSTREAM_SHA);
    assert.match(report.source.sourceSha256, /^[a-f0-9]{64}$/);
    assert.equal(report.drift.ok, true);
    assert.deepEqual(report.lifecycle,
      ['draft', 'preflight_ready', 'awaiting_approval', 'approved', 'queued',
        'provisioning', 'pending_deployment', 'live']);
    const worker = report.resources.find(resource => resource.resourceKey === 'worker');
    assert.equal(worker.providerName, 'lo-assistant-willow-studio');
    assert.equal(worker.operation, 'cloudflare.workers.script.upload');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a blocked preflight still prints the plan and withholds the approval', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ws9-blocked-'));
  const evidencePath = join(dir, 'evidence.json');
  await writeFile(evidencePath, JSON.stringify({
    observedAt: NOW,
    expiresAt: NOW + 600,
    github: { connected: true, plan: 'free', scopes: ['repository_creation:write', 'contents:write'] },
    cloudflare: {
      connected: true, plan: 'free',
      scopes: ['d1.write'],
      accountId: ACCOUNT_ID
    }
  }), 'utf8');
  try {
    const { stdout } = await cli(args(['--evidence', evidencePath, '--json']));
    const report = JSON.parse(stdout);
    assert.equal(report.preflight.status, 'blocked');
    assert.equal(report.approval, null);
    assert.equal(report.approvalError, 'preflight_not_ready');
    assert.ok(report.preflight.blockers.some(code => code.includes('ai.write')));
    assert.ok(report.resources.some(resource => resource.resourceKey === 'worker'));

    const text = await cli(args(['--evidence', evidencePath]));
    assert.match(text.stdout, /approval:  withheld \(preflight_not_ready\)/);
    assert.match(text.stdout, /lo-assistant-willow-studio/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the plan also projects an existing resumable setup state', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ws9-state-'));
  const statePath = join(dir, 'state.json');
  await writeFile(statePath, JSON.stringify({
    runId: 'run-1',
    steps: {
      preflight: { status: 'done' },
      repo: { status: 'done' },
      d1: { status: 'done' },
      worker: { status: 'done' },
      access: { status: 'waiting' },
      'github-app': { status: 'pending' },
      install: { status: 'pending' },
      'self-check': { status: 'pending' }
    }
  }), 'utf8');
  try {
    const { stdout } = await cli(args(['--state', statePath, '--json']));
    const report = JSON.parse(stdout);
    assert.equal(report.state.state, 'pending_deployment');
    assert.equal(report.state.next, 'access');
    assert.deepEqual(report.state.remaining,
      ['access', 'github-app', 'install', 'self-check']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a simulated setup state is shown as simulated, never as live', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ws9-sim-'));
  const statePath = join(dir, 'state.json');
  const steps = ['preflight', 'repo', 'd1', 'worker', 'access', 'github-app', 'install', 'self-check'];
  await writeFile(statePath, JSON.stringify({
    simulated: true,
    steps: Object.fromEntries(steps.map(id => [id, { status: 'done', dryRun: true }]))
  }), 'utf8');
  try {
    const { stdout } = await cli(args(['--state', statePath, '--json']));
    const report = JSON.parse(stdout);
    assert.equal(report.state.simulated, true);
    assert.notEqual(report.state.state, 'live');
    assert.equal(report.state.next, 'deploy');
    const text = await cli(args(['--state', statePath]));
    assert.match(text.stdout, /simulated — nothing deployed/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('missing inputs exit with usage instead of guessing a fence', async () => {
  const { code, stderr } = await cli(['--owner', 'someone'], { expectFailure: true });
  assert.equal(code, 2);
  assert.match(stderr, /Missing required inputs/);
  const badArgs = args();
  badArgs[badArgs.indexOf('--account-id') + 1] = 'short';
  const bad = await cli(badArgs, { expectFailure: true });
  assert.equal(bad.code, 1);
  assert.match(bad.stderr, /invalid_fence/);
});
