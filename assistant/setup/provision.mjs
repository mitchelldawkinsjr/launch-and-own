// Customer-run assistant provisioning (ADR-001 B1, provisioning-plan.md).
// Builds the shared plan and runs it when an authenticated provider backend
// can verify the tenant and the pinned artifact. The owner configures Access
// and the GitHub App in their own accounts.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';

import { digestOf, sha256Hex } from '../../src/ws2-provisioning/index.mjs';
import {
  assistantFence,
  assistantManifestDigest,
  assistantSourceArtifact,
  buildAssistantManifest,
  buildAssistantPreflight,
  buildAssistantReview,
  verifyAssistantApproval
} from '../provisioning/contract.mjs';
import {
  reconcileAssistantAttempt, runAssistantProvisioning, verifyAssistantProvisioning
} from '../provisioning/run.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_MANIFEST = join(ROOT, 'provisioning', 'manifest.json');
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const SHA = /^[a-f0-9]{40}$/i;
const STEPS = ['preflight', 'repo', 'd1', 'worker', 'access', 'github-app', 'install', 'self-check'];

export function fillName(template, { owner, siteSlug }) {
  return String(template || '').replaceAll('{owner}', owner).replaceAll('{siteSlug}', siteSlug);
}

export function consentText({ owner, siteSlug, workersPlan = 'free', email = '<owner email>', websiteRepo }) {
  const paid = workersPlan === 'paid'
    ? 'Your account is on Workers Paid. Usage above the included amounts is billed by Cloudflare (Workers AI: $0.011 per 1,000 Neurons). The assistant\'s daily budget limits this, but Cloudflare bills your account directly.'
    : 'On the Workers Free plan these fit within free limits: 100,000 requests/day, 10,000 Workers AI Neurons/day, and D1\'s free rows and storage. If a daily limit is reached, the assistant stops until the next day (midnight UTC). You are not charged.';
  return [
    'Set up your private website assistant',
    '',
    'This creates the following in your accounts. Launch & Own does not receive access to any of it.',
    '',
    'GitHub (' + owner + ')',
    '- Private repository ' + owner + '/' + siteSlug + '-assistant',
    '- Private GitHub App ' + siteSlug + '-assistant, installed only on ' + websiteRepo,
    '',
    'Cloudflare',
    '- Worker lo-assistant-' + siteSlug,
    '- D1 database lo-assistant-' + siteSlug,
    '- Workers AI from your daily allocation (budget 8,000 Neurons/day)',
    '- An Access application that lets only ' + email + ' sign in (you create this in the Cloudflare dashboard)',
    '',
    'Cost. ' + paid + ' Domain registration and other services are separate. Limits are set by the providers and can change.',
    '',
    'Removing it. Delete the GitHub App, the Worker, the D1 database and the Access application. See assistant/UNINSTALL.md. Your website and its history stay untouched.',
    '',
    'You will pause twice: once to create the Access app, once to install the GitHub App on only the website repo.'
  ].join('\n');
}

export function accessGuide({ siteSlug, origin }) {
  return [
    'Manual step: Cloudflare Access',
    '1. Open https://one.dash.cloudflare.com/ and create an Access application named Launch & Own Assistant (' + siteSlug + ').',
    '2. Application domain: ' + origin.replace(/^https:\/\//, ''),
    '3. Policy: Allow only your email. Session duration ≤ 24 hours.',
    '4. Copy the team domain and Application Audience (AUD).',
    '5. Configure those values and redeploy the approved artifact in your account, then resume.',
    'Until Access is configured, every route except /healthz returns 503.'
  ].join('\n');
}

export function installGuide({ appSlug, websiteRepo }) {
  return [
    'Manual step: install the GitHub App',
    '1. Open https://github.com/apps/' + encodeURIComponent(appSlug) + '/installations/new',
    '2. Choose Only select repositories → ' + websiteRepo + ' (never the assistant repo).',
    '3. Copy the installation id and the website repository numeric id.',
    '4. Set GH_INSTALLATION_ID and WEBSITE_REPO_ID on the approved Worker in your account, then resume.'
  ].join('\n');
}

export function newState({ siteSlug, owner, websiteRepo, upstreamSha, runId = randomUUID() }) {
  return {
    version: 1,
    runId,
    siteSlug,
    owner,
    websiteRepo,
    upstreamSha,
    createdAt: new Date().toISOString(),
    steps: Object.fromEntries(STEPS.map(id => [id, { status: 'pending' }])),
    createdThisRun: [],
    secrets: [],
    access: null,
    githubApp: null,
    install: null,
    simulated: false,
    contract: null
  };
}

export function statePath(dir, runId) {
  return join(dir, 'state.' + runId + '.json');
}

export async function loadManifest(path = DEFAULT_MANIFEST) {
  return JSON.parse(await readFile(path, 'utf8'));
}

export async function saveState(path, state) {
  await mkdir(dirname(path), { recursive: true });
  const staged = path + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(staged, JSON.stringify(state, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    await rename(staged, path);
  } finally {
    await rm(staged, { force: true });
  }
}

function runCmd(cmd, args, { cwd, env, spawnFn = spawn } = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawnFn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', c => { out += c; });
    child.stderr.on('data', c => { err += c; });
    child.on('error', reject);
    child.on('exit', code => code === 0
      ? resolvePromise({ code, out, err })
      : reject(Object.assign(Error(cmd + ' ' + args.join(' ') + ' exited ' + code), { code, out, err })));
  });
}

export function defaultAdapters({
  cwd = process.cwd(), spawnFn = spawn, fetchFn = fetch,
  getAccessToken = async origin => (await runCmd('cloudflared', ['access', 'token', '-app=' + origin],
    { spawnFn })).out.trim()
} = {}) {
  const wrangler = (args) => runCmd('npx', ['wrangler', ...args], { cwd, spawnFn });
  return {
    nodeVersion: () => process.versions.node,
    whoami: async () => {
      const { out } = await wrangler(['whoami']);
      return out;
    },
    listD1: async () => {
      const { out } = await wrangler(['d1', 'list', '--json']);
      try { return JSON.parse(out); } catch { return []; }
    },
    // The shared fence needs the numeric owner and account ids. They come from
    // the owner's own sessions; a flag overrides either one.
    accountId: async () => {
      try {
        const { out } = await wrangler(['whoami']);
        return /\b([a-f0-9]{32})\b/i.exec(out)?.[1]?.toLowerCase() ?? null;
      } catch { return null; }
    },
    ownerId: async () => {
      try {
        const { out } = await runCmd('gh', ['api', 'user', '--jq', '.id']);
        const id = Number(out.trim());
        return Number.isSafeInteger(id) && id > 0 ? id : null;
      } catch { return null; }
    },
    healthz: async (origin) => {
      const response = await fetchFn(origin + '/healthz', { redirect: 'manual' });
      return { status: response.status, body: await response.text() };
    },
    selfCheck: async value => {
      if (!isHttpsOrigin(value)) throw Error('assistant HTTPS origin required');
      const origin = value;
      let token;
      try { token = await getAccessToken(origin); }
      catch { throw Error('Sign in as the assistant owner through Cloudflare Access'); }
      if (typeof token !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token))
        throw Error('Sign in as the assistant owner through Cloudflare Access');
      const headers = { 'cf-access-jwt-assertion': token };
      const status = await fetchFn(origin + '/status', { headers, redirect: 'manual', cache: 'no-store' });
      if (status.status !== 200) throw Error('Authenticated assistant status is unavailable');
      const { csrf, access: accessState } = await status.json();
      if (accessState !== 'ok' || typeof csrf !== 'string' || !/^[a-f0-9]{64}$/.test(csrf))
        throw Error('Authenticated assistant status did not supply a CSRF token');
      const response = await fetchFn(origin + '/self-check', {
        method: 'POST', headers: { ...headers, origin }, body: new URLSearchParams({ csrf }),
        redirect: 'manual', cache: 'no-store'
      });
      return {
        status: response.status, body: await response.text(),
        repositoryId: Number(response.headers.get('x-assistant-repository-id'))
      };
    },
  };
}

export async function preflight(input, adapters) {
  const node = adapters.nodeVersion();
  const parts = String(node).split('.').map(Number);
  if (parts[0] < 22 || (parts[0] === 22 && parts[1] < 12)) {
    return { ok: false, errors: ['Node ≥ 22.12 required (got ' + node + ')'] };
  }
  if (!SLUG.test(input.siteSlug)) return { ok: false, errors: ['invalid siteSlug'] };
  if (!SHA.test(input.upstreamSha || '')) return { ok: false, errors: ['upstreamSha must be a 40-hex commit'] };
  if (!/^[\w.-]+\/[\w.-]+$/.test(input.websiteRepo || '')) return { ok: false, errors: ['invalid websiteRepo'] };
  const who = await adapters.whoami();
  const d1 = await adapters.listD1();
  const count = Array.isArray(d1) ? d1.length : (d1?.result?.length ?? 0);
  const errors = [];
  if (count >= 10) errors.push('D1 database limit reached (10)');

  // The shared fence needs the numeric owner and account ids. They come from
  // the owner's own provider sessions, or explicit flags.
  let ownerId = input.ownerId;
  if (!Number.isSafeInteger(ownerId) && typeof adapters.ownerId === 'function') {
    ownerId = await adapters.ownerId();
  }
  let accountId = input.accountId;
  if (!accountId && typeof adapters.accountId === 'function') {
    accountId = await adapters.accountId();
  }
  if (!Number.isSafeInteger(ownerId) || ownerId < 1) {
    errors.push('GitHub owner id unavailable: pass --owner-id (numeric)');
  }
  if (!/^[a-f0-9]{32}$/.test(String(accountId || ''))) {
    errors.push('Cloudflare account id unavailable: pass --account-id (32 hex)');
  }
  return {
    ok: errors.length === 0,
    errors,
    report: {
      node,
      wranglerWhoami: who.trim().slice(0, 500),
      d1Count: count,
      workersPlan: input.workersPlan || 'unknown',
      ownerId: Number.isSafeInteger(ownerId) ? ownerId : null,
      accountId: /^[a-f0-9]{32}$/.test(String(accountId || '')) ? accountId : null
    }
  };
}

// ---------------------------------------------------------------- contract
// The CLI runs the same shared manifest/lifecycle path as the tests and demo:
// exact owner approval over the manifest digest, provider writes through the
// typed adapters, receipts persisted on the state file, and an owner-observable
// verification that needs the deployed revision to match the approved one.

const ASSISTANT_BINDINGS = Object.freeze(['DB', 'AI', 'ASSETS']);
const ASSISTANT_SECRETS = Object.freeze(['KEK', 'GH_APP_ID', 'GH_APP_PRIVATE_KEY', 'GH_INSTALLATION_ID']);
const BINDINGS_DIGEST = sha256Hex('launch-and-own-assistant-bindings-v1:' +
  JSON.stringify({ bindings: ASSISTANT_BINDINGS, secrets: ASSISTANT_SECRETS }));

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

function isHttpsOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && value === url.origin;
  } catch { return false; }
}

function sha256(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

async function compatibilityDateFor() {
  try {
    const config = await readFile(join(ROOT, 'wrangler.example.jsonc'), 'utf8');
    const found = /"compatibility_date"\s*:\s*"(\d{4}-\d{2}-\d{2})"/.exec(config);
    return found ? found[1] : '2026-11-21';
  } catch {
    return '2026-11-21';
  }
}

// Hypothetical scopes are only used for the simulated plan.
function simulatedCapabilityEvidence(report, now) {
  return {
    observedAt: now,
    expiresAt: now + 600,
    github: {
      connected: true,
      plan: 'free',
      scopes: ['repository_creation:write', 'administration:write', 'contents:write']
    },
    cloudflare: {
      connected: true,
      plan: report.workersPlan === 'paid' ? 'paid' : 'free',
      scopes: ['d1.write', 'workers-scripts.admin', 'ai.write'],
      accountId: report.accountId
    }
  };
}

function reviewerText(review, approvalCode) {
  const summary = review.ownerSummary;
  return [
    'Exact provisioning approval',
    '  manifest:  ' + summary.manifestDigest,
    '  upstream:  ' + summary.source.upstreamSha,
    '  source:    ' + summary.source.sourceSha256,
    '',
    'Provider objects:',
    ...summary.resources.map(resource =>
      '  - ' + resource.resourceKey.padEnd(18) + resource.provider.padEnd(10) +
      (resource.providerName || '') + (resource.action ? '  [' + resource.action + ']' : '')),
    '',
    'Scopes:      ' + summary.scope.newScopes.join(', '),
    'Owner pauses: ' + summary.manualSteps.map(step => step.id).join(', '),
    'Cloudflare actions: create the named database, apply the pinned migrations there, ' +
      'deploy the pinned Worker artifact, and set its KEK.',
    'Access and GitHub App configuration, secrets and redeploys are performed by the owner.',
    'Data:        ' + summary.facts.dataClassification + ', ' +
      summary.facts.retentionDays + ' days, ' + summary.facts.deletionPlan,
    '',
    'Type ' + approvalCode + ' to approve this exact plan (anything else stops):'
  ].join('\n');
}

async function approveManifest({ manifest, preflight: report, upstreamSha, ask }) {
  const review = buildAssistantReview({
    manifest,
    preflight: report,
    approvalId: randomBytes(16).toString('hex'),
    now: nowSeconds(),
    upstreamSha
  });
  const approvalCode = review.approval.approvalDigest.slice(0, 12);
  const answer = await ask(reviewerText(review, approvalCode));
  if (String(answer).trim().toLowerCase() !== approvalCode) throw Error('approval declined');
  return review.approval;
}

// Provider adapters over the CLI's own provider actions. Every wrapper returns
// the exact WS2 adapter result shape; nothing here invents a URL or a secret.
export function contractAdapters({ adapters, state, upstreamSha, origin, authorize, recordDatabase }) {
  const outputDigest = context => sha256('assistant-output-v1:' +
    context.identity.idempotencyKey + ':' + upstreamSha);
  const applied = (provider, context, extra = {}) => ({
    outcome: extra.reused ? 'reused' : 'applied',
    provider: {
      provider,
      resourceId: extra.resourceId ?? context.identity.providerName,
      resourceName: context.identity.providerName
    },
    output: { digest: extra.outputDigest ?? outputDigest(context), revision: upstreamSha },
    error: null
  });
  const deleted = (provider, context, targetResourceId) => ({
    outcome: 'deleted',
    provider: {
      provider,
      resourceId: targetResourceId ?? context.identity.providerName,
      resourceName: context.identity.providerName
    },
    output: { digest: null, revision: null },
    error: null
  });
  const confirmDeletion = async (context, targetResourceId) => {
    const observation = await observe(context, { targetResourceId });
    const result = deleted('cloudflare', context, targetResourceId);
    if (observation?.found !== false || observation.error) {
      return { ...result, outcome: 'unknown', output: null, error: null };
    }
    return result;
  };
  const failed = code => ({
    outcome: 'failed',
    provider: null,
    output: null,
    error: { code, retryable: true }
  });
  const preflight = async () => ({ ok: true, observations: [] });
  const inconclusive = () => ({
    found: false, provider: null, output: null,
    error: { code: 'provider_observation_unavailable', retryable: true }
  });
  const observe = async (context, target) => {
    if (typeof adapters.observeResource !== 'function') return inconclusive();
    const database = context.operationId === 'cloudflare.d1.database.create'
      ? state.contract?.provisionalDatabase : null;
    const observed = await adapters.observeResource(context, {
      ...target, fence: state.contract?.fence, upstreamSha, origin,
      ...(database ? { targetResourceId: database.resourceId } : {})
    });
    if (database && (!observed.found || observed.provider?.resourceId !== database.resourceId))
      return inconclusive();
    return observed;
  };
  const permit = async (context, action, target = {}) => {
    if (typeof authorize !== 'function') throw Error('verified provider authorization required');
    return authorize({ context, action, target: { name: context.identity.providerName, ...target } });
  };

  return {
    github: {
      v: 1,
      id: 'assistant-cli-github',
      provider: 'github',
      implementations: {
        'github.repository.create': {
          v: 1,
          operation: 'github.repository.create',
          preflight,
          apply: async context => {
            const options = await permit(context, 'repository');
            const created = await adapters.ensureRepo({
              owner: state.owner,
              siteSlug: state.siteSlug,
              upstreamSha
            }, options);
            if (!created?.id) throw Error('provider repository identity is unavailable');
            return applied('github', context, {
              reused: created?.created === false,
              resourceId: created?.id ?? created?.name
            });
          },
          observe,
          remove: null
        }
      }
    },
    cloudflare: {
      v: 1,
      id: 'assistant-cli-cloudflare',
      provider: 'cloudflare',
      implementations: {
        'cloudflare.d1.database.create': {
          v: 1,
          operation: 'cloudflare.d1.database.create',
          preflight,
          apply: async context => {
            const name = context.identity.providerName;
            const options = await permit(context, 'database');
            const created = await adapters.createD1(name, options);
            if (typeof created?.id !== 'string' || !created.id)
              throw Error('provider database identity is unavailable');
            if (recordDatabase) await recordDatabase({
              resourceId: created.id, name, approvalDigest: context.approvalDigest
            });
            const migration = await permit(context, 'database_migrations', { resourceId: created.id });
            await adapters.migrateD1(created.id, migration);
            return applied('cloudflare', context, { resourceId: created.id });
          },
          observe,
          remove: null
        },
        'cloudflare.d1.database.delete': {
          v: 1,
          operation: 'cloudflare.d1.database.delete',
          preflight,
          apply: null,
          observe,
          remove: async (context, { targetResourceId } = {}) => {
            if (!targetResourceId) throw Error('installed database ID required');
            const options = await permit(context, 'delete_database', { resourceId: targetResourceId });
            await adapters.deleteD1(targetResourceId, options);
            return confirmDeletion(context, targetResourceId);
          }
        },
        'cloudflare.workers.script.upload': {
          v: 1,
          operation: 'cloudflare.workers.script.upload',
          preflight,
          apply: async context => {
            const options = await permit(context, 'worker_artifact');
            if (!/^[a-f0-9]{64}$/.test(options.artifact?.digest || ''))
              throw Error('pinned deploy artifact required');
            const deployed = await adapters.deploy(options);
            if (!deployed?.workerId || deployed.artifactDigest !== options.artifact.digest)
              throw Error('provider did not verify the pinned Worker artifact');
            const secret = await permit(context, 'worker_secret', {
              resourceId: deployed.workerId, secretName: 'KEK'
            });
            await adapters.secretPut('KEK', randomBytes(32).toString('base64url'), secret);
            const health = await adapters.healthz(origin);
            if (health.status !== 200) return failed('worker_unhealthy');
            return applied('cloudflare', context, {
              resourceId: deployed.workerId, outputDigest: deployed.artifactDigest
            });
          },
          observe,
          remove: null
        },
        'cloudflare.workers.script.delete': {
          v: 1,
          operation: 'cloudflare.workers.script.delete',
          preflight,
          apply: null,
          observe,
          remove: async (context, { targetResourceId } = {}) => {
            if (!targetResourceId) throw Error('installed Worker ID required');
            const options = await permit(context, 'delete_worker', { resourceId: targetResourceId });
            await adapters.deleteWorker(context.identity.providerName, options);
            return confirmDeletion(context, targetResourceId);
          }
        }
      }
    }
  };
}

export async function runProvision(input, {
  adapters,
  prompt,
  stateDir = join(ROOT, 'provisioning'),
  dryRun = false,
  resumePath = null
} = {}) {
  if (!adapters) throw Error('adapters required');
  let state;
  let path;
  if (resumePath) {
    state = JSON.parse(await readFile(resumePath, 'utf8'));
    path = resumePath;
  } else {
    state = newState(input);
    path = statePath(stateDir, state.runId);
  }
  const simulatedState = state.simulated === true || state.contract?.simulated === true ||
    Object.values(state.steps).some(step => step.dryRun === true);
  if (resumePath && simulatedState !== dryRun)
    throw Error('setup_mode_changed: start a new run to change the provisioning mode');
  if (state.origin && input.origin && state.origin !== input.origin)
    throw Error('assistant_origin_changed: the owner handoff belongs to this run\'s original origin');
  if (!dryRun && ['readProviderAuthority', 'authorizeMutation', 'inspectDeployment']
    .some(method => typeof adapters[method] !== 'function')) {
    throw Error('live_provider_verification_required: use the owner setup handoff or run a simulated plan');
  }

  const provider = dryRun ? null : await adapters.readProviderAuthority({
    owner: state.owner, siteSlug: state.siteSlug, websiteRepo: state.websiteRepo,
    accountId: state.accountId ?? input.accountId, upstreamSha: state.upstreamSha,
    origin: state.origin ?? input.origin
  });
  if (!dryRun && (!provider || typeof provider.ownerLogin !== 'string' ||
      provider.ownerLogin.toLowerCase() !== state.owner.toLowerCase() ||
      !Number.isSafeInteger(provider.ownerId) || provider.ownerId < 1 ||
      !Number.isSafeInteger(provider.websiteRepositoryId) || provider.websiteRepositoryId < 1 ||
      !/^[a-f0-9]{32}$/.test(provider.accountId || '') ||
      (state.ownerId ?? input.ownerId ?? provider.ownerId) !== provider.ownerId ||
      (state.accountId ?? input.accountId ?? provider.accountId) !== provider.accountId ||
      (state.websiteRepositoryId ?? provider.websiteRepositoryId) !== provider.websiteRepositoryId ||
      !isHttpsOrigin(provider.origin) ||
      (state.origin ?? input.origin ?? provider.origin) !== provider.origin ||
      !provider.evidence)) throw Error('live_provider_authority_changed');

  // A completed live run is idempotent: reopening it never re-prompts or
  // re-writes, even after the original approval has expired.
  if (!dryRun && state.contract?.verified?.artifactDigest && state.contract.lifecycle === 'live' &&
      state.steps['self-check']?.status === 'done') {
    return { state, path, dryRun, contract: state.contract };
  }

  const mark = async (step, status, detail = {}) => {
    state.steps[step] = { status, ...detail, at: new Date().toISOString() };
    await saveState(path, state);
  };

  const ask = async (question) => {
    if (typeof prompt === 'function') return prompt(question);
    throw Error('interactive prompt required for: ' + question);
  };

  // Step 0 — preflight (node, wrangler, capacity, fence inputs, consent).
  let report = state.steps.preflight.report ?? null;
  if (state.steps.preflight.status !== 'done') {
    const check = await preflight({ ...input, ...(state.ownerId ? { ownerId: state.ownerId } : {}) }, adapters);
    if (!check.ok) throw Error('preflight failed: ' + check.errors.join('; '));
    report = check.report;
    if (!dryRun) {
      report = { ...report, ownerId: provider.ownerId, accountId: provider.accountId,
        workersPlan: provider.workersPlan };
      const consent = consentText({
        owner: state.owner, siteSlug: state.siteSlug, websiteRepo: state.websiteRepo,
        workersPlan: provider.workersPlan, email: input.email
      });
      const answer = await ask(consent + '\n\nType YES to continue: ');
      if (String(answer).trim() !== 'YES') throw Error('consent declined');
    }
    await mark('preflight', 'done', { report, dryRun });
  }
  if (!report) {
    const refreshed = await preflight(input, adapters);
    if (!refreshed.ok) throw Error('preflight failed: ' + refreshed.errors.join('; '));
    report = refreshed.report;
  }
  state.ownerId = provider?.ownerId ?? report.ownerId;
  state.accountId = provider?.accountId ?? report.accountId;
  if (provider) state.websiteRepositoryId = provider.websiteRepositoryId;

  const workerName = 'lo-assistant-' + state.siteSlug;
  const origin = provider?.origin ?? (input.origin || state.origin || ('https://' + workerName + '.workers.dev'));
  state.origin = origin;

  // The shared manifest is rebuilt from the persisted inputs on every call, so
  // resume cannot drift from what the owner approved.
  const fence = assistantFence({
    ownerLogin: state.owner,
    ownerId: state.ownerId,
    accountId: state.accountId,
    siteSlug: state.siteSlug
  });
  const compatibilityDate = state.compatibilityDate ?? await compatibilityDateFor();
  state.compatibilityDate = compatibilityDate;
  const manifest = buildAssistantManifest({
    fence,
    upstreamSha: state.upstreamSha,
    description: state.siteSlug + ' assistant',
    bindingsDigest: BINDINGS_DIGEST,
    compatibilityDate
  });
  const manifestDigest = assistantManifestDigest(manifest);
  const source = assistantSourceArtifact({ upstreamSha: state.upstreamSha });
  const evidence = provider?.evidence ?? simulatedCapabilityEvidence(report, nowSeconds());

  state.contract = state.contract ?? {};
  if (state.contract.manifestDigest && state.contract.manifestDigest !== manifestDigest) {
    throw Error('contract_changed: the setup inputs differ from this run\'s approval; start a new run');
  }
  state.contract.manifestDigest = manifestDigest;
  state.contract.upstreamSha = state.upstreamSha;
  state.contract.sourceSha256 = source.sourceSha256;
  state.contract.fence = fence;
  state.contract.receipts = state.contract.receipts ?? [];
  state.contract.simulated = dryRun;
  state.contract.lifecycle = state.contract.lifecycle ?? 'draft';
  await saveState(path, state);

  let preflightReport = null;
  let approval = null;
  if (!dryRun) {
    const stillValid = state.contract.approval && state.contract.preflight &&
      verifyAssistantApproval({
        approval: state.contract.approval,
        manifest,
        preflight: state.contract.preflight,
        now: nowSeconds()
      }).ok;
    if (stillValid) {
      approval = state.contract.approval;
      preflightReport = state.contract.preflight;
    } else {
      preflightReport = buildAssistantPreflight({ manifest, now: nowSeconds(), evidence });
      const prior = state.contract.approval;
      approval = await approveManifest({ manifest, preflight: preflightReport, upstreamSha: state.upstreamSha, ask });
      state.contract.approval = approval;
      state.contract.preflight = preflightReport;
      state.contract.lifecycle = 'approved';
      if (prior && prior.approvalDigest !== approval.approvalDigest) {
        // The expired approval's receipts stay valid progress, but only because
        // this exact approval explicitly supersedes it.
        state.contract.supersededApprovals = {
          ...(state.contract.supersededApprovals ?? {}),
          [approval.approvalDigest]: [
            ...(state.contract.supersededApprovals?.[prior.approvalDigest] ?? []),
            prior.approvalDigest
          ]
        };
      }
      await saveState(path, state);
    }
  } else {
    preflightReport = buildAssistantPreflight({ manifest, now: nowSeconds(), evidence });
    const preview = buildAssistantReview({
      manifest,
      preflight: preflightReport,
      approvalId: randomBytes(16).toString('hex'),
      now: nowSeconds(),
      upstreamSha: state.upstreamSha
    });
    state.contract.preview = preview.ownerSummary;
    console.log(reviewerText(preview, '(dry run — approval not requested)'));
    console.log('');
  }

  // Steps 1–3 — provider writes through the shared executor.
  if (!dryRun) {
    const authorize = async ({ context, action, target }) => {
      if (context.approvalDigest !== approval.approvalDigest || context.manifestDigest !== manifestDigest)
        throw Error('provider_mutation_outside_review');
      const mutation = {
        fence, upstreamSha: state.upstreamSha, origin, approvalDigest: approval.approvalDigest,
        manifestDigest, operationId: context.operationId, action, target
      };
      const verified = await adapters.authorizeMutation(mutation);
      if (verified?.authorized !== true || verified.approvalDigest !== approval.approvalDigest ||
          verified.mutationDigest !== digestOf(mutation) ||
          verified.accountId !== fence.account.accountId || verified.ownerId !== fence.owner.id ||
          (action === 'worker_artifact' && verified.artifact?.upstreamSha !== state.upstreamSha))
        throw Error('live_provider_mutation_refused');
      const at = nowSeconds();
      const current = verifyAssistantApproval({ approval, manifest, preflight: preflightReport, now: at });
      if (!current.ok) throw Error(current.code ?? 'approval_expired');
      return { fence, target, origin, artifact: verified.artifact };
    };
    const configuredAdapters = contractAdapters({
      adapters, state, upstreamSha: state.upstreamSha, origin, authorize,
      recordDatabase: async target => {
        state.contract.provisionalDatabase = target;
        await saveState(path, state);
      }
    });
    const supersededApprovals = state.contract.supersededApprovals ?? {};
    for (const attempt of state.contract.receipts.filter(receipt => receipt.outcome === 'unknown')) {
      const reconciliation = await reconcileAssistantAttempt({
        manifest, approval, adapters: configuredAdapters, receipts: state.contract.receipts,
        resourceKey: attempt.resourceKey, supersededApprovals, now: nowSeconds
      });
      state.contract.receipts = reconciliation.receipts;
      await saveState(path, state);
    }
    let run;
    try {
      run = await runAssistantProvisioning({
        manifest,
        approval,
        preflight: preflightReport,
        adapters: configuredAdapters,
        receipts: state.contract.receipts,
        supersededApprovals,
        now: nowSeconds,
        onAttempt: async ({ receipt }) => {
          state.contract.receipts = [...state.contract.receipts, receipt];
          state.contract.lifecycle = 'provisioning';
          await saveState(path, state);
        },
        onStep: async ({ step, receipt }) => {
          state.contract.receipts = state.contract.receipts.map(saved =>
            saved.receiptId === receipt.receiptId ? receipt : saved);
          state.contract.lifecycle = 'provisioning';
          const stepId = step.resourceKey === 'repository' ? 'repo'
            : step.resourceKey === 'database' ? 'd1' : 'worker';
          if (receipt.outcome === 'applied' || receipt.outcome === 'reused') {
            await mark(stepId, 'done', {
              providerName: receipt.provider?.resourceName ?? null,
              receiptId: receipt.receiptId,
              resourceId: receipt.provider?.resourceId ?? null
            });
            if (receipt.outcome === 'applied') {
              const created = step.resourceKey === 'repository'
                ? { id: 'assistant-repo', name: receipt.provider.resourceName }
                : step.resourceKey === 'database'
                  ? { id: 'd1', name: receipt.provider.resourceName, databaseId: receipt.provider.resourceId }
                  : { id: 'worker', name: receipt.provider.resourceName };
              if (!state.createdThisRun.some(item => item.id === created.id)) {
                state.createdThisRun.push(created);
              }
            }
          } else {
            await mark(stepId, 'waiting', {
              receiptId: receipt.receiptId,
              outcome: receipt.outcome
            });
          }
        }
      });
    } catch (error) {
      state.contract.lifecycle = 'failed';
      await saveState(path, state);
      throw error;
    }
    state.contract.lifecycle = run.lifecycle;
    state.contract.receipts = run.receipts;
    await saveState(path, state);
    if (run.lifecycle === 'needs_reauthorization') {
      throw Error('approval_expired: provider writes stopped before they went stale; ' +
        'resume this run to approve the remaining steps');
    }
    if (run.lifecycle === 'reconciling' || run.lifecycle === 'failed') {
      throw Error('provisioning_' + run.lifecycle + ': ' +
        run.nextActions.map(action => action.action + (action.resourceKey ? ':' + action.resourceKey : '')).join(', '));
    }
  }

  // Access, GitHub App creation and installation are owner-operated. They
  // never cause the CLI to mutate the Worker outside the approved steps.
  if (!dryRun) {
    const confirm = async (step, guide) => {
      if (state.steps[step].status === 'done') return;
      await mark(step, 'waiting', { guide });
      if (String(await ask(guide + '\n\nType CONFIGURED when finished: ')).trim() !== 'CONFIGURED')
        throw Error('owner_setup_pending: ' + step);
      await mark(step, 'done');
    };
    await confirm('access', accessGuide({ siteSlug: state.siteSlug, origin }));
    await confirm('github-app',
      'Use assistant/setup/manifest-exchange.mjs to create your private App, then configure the ' +
      'App ID and private key on the approved Worker in your own account.');
    await confirm('install', installGuide({
      appSlug: state.siteSlug + '-assistant', websiteRepo: state.websiteRepo
    }));
  }

  // Step 7 — self-check plus contract verification.
  if (state.steps['self-check'].status !== 'done') {
    if (dryRun) {
      state.simulated = true;
      for (const id of STEPS) {
        if (state.steps[id].status !== 'done') await mark(id, 'done', { dryRun: true });
      }
      state.contract.lifecycle = 'draft';
      await saveState(path, state);
    } else {
      const check = await adapters.selfCheck(origin);
      if (check.status !== 200) throw Error('Authenticated assistant self-check failed: ' + check.status);
      let body;
      try { body = JSON.parse(check.body); } catch { throw Error('Invalid assistant self-check response'); }
      if (body.github !== 'ok' || check.repositoryId !== state.websiteRepositoryId)
        throw Error('Assistant self-check did not verify the approved GitHub repository');
      const worker = state.contract.receipts.find(receipt =>
        receipt.resourceKey === 'worker' && ['applied', 'reused'].includes(receipt.outcome));
      const deployment = await adapters.inspectDeployment({
        fence, worker: worker?.provider, origin, upstreamSha: state.upstreamSha
      });
      const provenance = deployment?.accountId === fence.account.accountId &&
        deployment.workerId === worker?.provider?.resourceId && deployment.origin === origin &&
        typeof deployment.deploymentId === 'string' && deployment.deploymentId &&
        /^[a-f0-9]{64}$/.test(deployment.artifactDigest || '') &&
        deployment.artifactDigest === worker?.output?.digest &&
        deployment.upstreamSha === state.upstreamSha ? deployment : null;
      const verified = verifyAssistantProvisioning({
        manifest,
        approval,
        preflight: preflightReport,
        receipts: state.contract.receipts,
        supersededApprovals: state.contract.supersededApprovals ?? {},
        manualStepsConfirmed: ['assistant-access-application', 'assistant-github-app'],
        selfCheck: { ok: true },
        deployedSource: provenance,
        now: nowSeconds()
      });
      state.contract.lifecycle = verified.lifecycle;
      state.contract.verified = {
        lifecycle: verified.lifecycle,
        sourceVerified: verified.sourceVerified,
        selfCheckOk: verified.selfCheckOk,
        ...(verified.lifecycle === 'live' ? {
          artifactDigest: provenance.artifactDigest, deploymentId: provenance.deploymentId
        } : {})
      };
      if (verified.lifecycle !== 'live') {
        await mark('self-check', 'waiting', {
          result: body,
          lifecycle: verified.lifecycle,
          next: verified.nextActions.map(action => action.action || action.stepId)
        });
        throw Error('verification_incomplete: ' +
          verified.nextActions.map(action => action.action || action.stepId).join(', '));
      }
      await mark('self-check', 'done', {
        result: body,
        lifecycle: verified.lifecycle,
        sourceVerified: verified.sourceVerified,
        upstreamSha: provenance?.upstreamSha ?? null
      });
    }
  }

  if (!dryRun && state.contract.lifecycle !== 'live')
    throw Error('verification_incomplete: the assistant has not been verified live');
  return { state, path, dryRun, contract: state.contract ?? null };
}

// The old convenience path deleted names from an editable local file. Send
// removal through the exact authority and base receipts in runAssistantUninstall.
export async function rollback() {
  throw Error('approved_uninstall_required: use the shared uninstall plan or the owner removal guide');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name) => {
    const i = process.argv.indexOf('--' + name);
    return i >= 0 ? process.argv[i + 1] : undefined;
  };
  const dryRun = process.argv.includes('--dry-run');
  const resume = arg('resume');
  const siteSlug = arg('site-slug');
  const owner = arg('owner');
  const websiteRepo = arg('website-repo');
  const upstreamSha = arg('upstream-sha');
  const email = arg('email') || '<owner email>';
  const origin = arg('origin');
  const workersPlan = arg('workers-plan') || 'free';
  const ownerId = arg('owner-id') ? Number(arg('owner-id')) : undefined;
  const accountId = arg('account-id');

  if (!resume && (!siteSlug || !owner || !websiteRepo || !upstreamSha)) {
    console.error('Usage: node assistant/setup/provision.mjs --site-slug <slug> --owner <login> --website-repo <owner/repo> --upstream-sha <40hex> [--owner-id <numeric>] [--account-id <32hex>] [--dry-run]\n   or: node assistant/setup/provision.mjs --resume <provisioning/state.<runId>.json>');
    process.exit(2);
  }

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const adapters = defaultAdapters({ cwd: process.cwd() });
    const saved = resume ? JSON.parse(await readFile(resume, 'utf8')) : null;
    const input = resume ? {
      siteSlug: saved.siteSlug,
      owner: saved.owner,
      websiteRepo: saved.websiteRepo,
      upstreamSha: saved.upstreamSha,
      email,
      origin: origin ?? saved.origin,
      workersPlan,
      ownerId: ownerId ?? saved.ownerId ?? saved.contract?.fence?.owner?.id,
      accountId: accountId ?? saved.accountId ?? saved.contract?.fence?.account?.accountId
    } : { siteSlug, owner, websiteRepo, upstreamSha, email, origin, workersPlan, ownerId, accountId };
    const result = await runProvision(input, {
      adapters,
      prompt: q => rl.question(q),
      dryRun,
      resumePath: resume || null
    });
    console.log('State saved at ' + result.path);
    console.log('Contract manifest ' + (result.contract?.manifestDigest ?? 'not built') +
      ' · lifecycle ' + (result.contract?.lifecycle ?? 'unknown'));
    console.log(dryRun
      ? 'Dry run complete (simulated). No provider resources were created and nothing is live.'
      : 'Provisioning complete. Open ' + result.state.origin + '/status');
  } finally {
    rl.close();
  }
}
