// Customer-run assistant provisioning (ADR-001 B1, provisioning-plan.md).
// Automates preflight, D1, bootstrap Worker + KEK, and state/resume/rollback.
// Access policy and GitHub App install stay explicit owner pauses.
// Launch & Own never receives credentials. Nothing runs against live accounts unless the owner runs this CLI.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';

import { sha256Hex } from '../../src/ws2-provisioning/index.mjs';
import {
  assistantFence,
  assistantManifestDigest,
  assistantSourceArtifact,
  buildAssistantManifest,
  buildAssistantPreflight,
  buildAssistantReview,
  verifyAssistantApproval
} from '../provisioning/contract.mjs';
import { runAssistantProvisioning, verifyAssistantProvisioning } from '../provisioning/run.mjs';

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
    '5. Resume this script with those values; it writes them into wrangler.jsonc and redeploys.',
    'Until Access is configured, every route except /healthz returns 503.'
  ].join('\n');
}

export function installGuide({ appSlug, websiteRepo }) {
  return [
    'Manual step: install the GitHub App',
    '1. Open https://github.com/apps/' + encodeURIComponent(appSlug) + '/installations/new',
    '2. Choose Only select repositories → ' + websiteRepo + ' (never the assistant repo).',
    '3. Copy the installation id and the website repository numeric id.',
    '4. Resume this script so it can store GH_INSTALLATION_ID and WEBSITE_REPO_ID.'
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
  await writeFile(path, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });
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

export function defaultAdapters({ cwd = process.cwd(), spawnFn = spawn } = {}) {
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
    createD1: async (name) => {
      const { out } = await wrangler(['d1', 'create', name]);
      const id = /database_id\s*[:=]\s*["']?([0-9a-f-]{36})/i.exec(out)?.[1] || null;
      return { name, id, out };
    },
    migrateD1: async (name) => wrangler(['d1', 'migrations', 'apply', name, '--remote']),
    deleteD1: async (name) => wrangler(['d1', 'delete', name, '--skip-confirmation']),
    deploy: async () => wrangler(['deploy']),
    deleteWorker: async (name) => wrangler(['delete', name, '--force']),
    secretPut: async (name, value) => {
      await new Promise((resolvePromise, reject) => {
        const child = spawnFn('npx', ['wrangler', 'secret', 'put', name], { cwd, stdio: ['pipe', 'ignore', 'inherit'] });
        child.on('error', reject);
        child.on('exit', code => code === 0 ? resolvePromise() : reject(Error('secret put ' + name + ' exited ' + code)));
        child.stdin.end(value);
      });
    },
    ensureRepo: async () => { throw Error('ensureRepo adapter required for live runs (create private assistant repo from the pinned template)'); },
    deleteRepo: async () => { throw Error('deleteRepo adapter required'); },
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
    provenance: async (origin) => {
      const response = await fetch(origin + '/provenance', { redirect: 'manual' });
      if (response.status !== 200) throw Error('provenance unavailable: ' + response.status);
      return response.json();
    },
    healthz: async (origin) => {
      const response = await fetch(origin + '/healthz', { redirect: 'manual' });
      return { status: response.status, body: await response.text() };
    },
    selfCheck: async (origin, headers = {}) => {
      const response = await fetch(origin + '/self-check', { method: 'POST', headers: { ...headers, origin }, redirect: 'manual' });
      return { status: response.status, body: await response.text() };
    },
    writeWranglerVars: async () => { throw Error('writeWranglerVars adapter required for live runs'); },
    runManifestExchange: async () => { throw Error('runManifestExchange adapter required for live runs'); }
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

// The CLI acts inside the owner's own provider sessions: there is no third
// party holding a narrower grant to prove. The hosted path must use the WS4
// server-side evidence collector instead of this projection.
function capabilityEvidence(report, now) {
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
export function contractAdapters({ adapters, state, upstreamSha, origin }) {
  const outputDigest = context => sha256('assistant-output-v1:' +
    context.identity.idempotencyKey + ':' + upstreamSha);
  const applied = (provider, context, extra = {}) => ({
    outcome: extra.reused ? 'reused' : 'applied',
    provider: {
      provider,
      resourceId: extra.resourceId ?? context.identity.providerName,
      resourceName: context.identity.providerName
    },
    output: { digest: outputDigest(context), revision: upstreamSha },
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
  const failed = code => ({
    outcome: 'failed',
    provider: null,
    output: null,
    error: { code, retryable: true }
  });
  const preflight = async () => ({ ok: true, observations: [] });
  const absent = async () => ({ found: false, provider: null, output: null, error: null });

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
            const created = await adapters.ensureRepo({
              owner: state.owner,
              siteSlug: state.siteSlug,
              upstreamSha
            });
            return applied('github', context, {
              reused: created?.created === false,
              resourceId: created?.id ?? created?.name
            });
          },
          observe: absent,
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
            const created = await adapters.createD1(name);
            await adapters.migrateD1(name);
            return applied('cloudflare', context, { resourceId: created?.id ?? name });
          },
          observe: absent,
          remove: null
        },
        'cloudflare.d1.database.delete': {
          v: 1,
          operation: 'cloudflare.d1.database.delete',
          preflight,
          apply: null,
          observe: absent,
          remove: async (context, { targetResourceId } = {}) => {
            await adapters.deleteD1(context.identity.providerName);
            return deleted('cloudflare', context, targetResourceId);
          }
        },
        'cloudflare.workers.script.upload': {
          v: 1,
          operation: 'cloudflare.workers.script.upload',
          preflight,
          apply: async context => {
            // The deployed Worker reports this revision on /provenance, which
            // is what verification compares with the approved manifest.
            await adapters.writeWranglerVars({ UPSTREAM_SHA: upstreamSha });
            await adapters.deploy();
            await adapters.secretPut('KEK', randomBytes(32).toString('base64url'));
            const health = await adapters.healthz(origin);
            if (health.status !== 200) return failed('worker_unhealthy');
            return applied('cloudflare', context);
          },
          observe: absent,
          remove: null
        },
        'cloudflare.workers.script.delete': {
          v: 1,
          operation: 'cloudflare.workers.script.delete',
          preflight,
          apply: null,
          observe: absent,
          remove: async (context, { targetResourceId } = {}) => {
            await adapters.deleteWorker(context.identity.providerName);
            return deleted('cloudflare', context, targetResourceId);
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

  // A completed live run is idempotent: reopening it never re-prompts or
  // re-writes, even after the original approval has expired.
  if (!dryRun && state.contract?.lifecycle === 'live' &&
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
      const consent = consentText({
        owner: state.owner, siteSlug: state.siteSlug, websiteRepo: state.websiteRepo,
        workersPlan: input.workersPlan || 'free', email: input.email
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
  state.ownerId = report.ownerId;
  state.accountId = report.accountId;

  const workerName = 'lo-assistant-' + state.siteSlug;
  const d1Name = 'lo-assistant-' + state.siteSlug;
  const origin = input.origin || state.origin || ('https://' + workerName + '.workers.dev');
  state.origin = origin;

  // The shared manifest is rebuilt from the persisted inputs on every call, so
  // resume cannot drift from what the owner approved.
  const fence = assistantFence({
    ownerLogin: state.owner,
    ownerId: report.ownerId,
    accountId: report.accountId,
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
  const evidence = capabilityEvidence(report, nowSeconds());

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
            ...(state.contract.supersededApprovals?.[approval.approvalDigest] ?? []),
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
    let run;
    try {
      run = await runAssistantProvisioning({
        manifest,
        approval,
        preflight: preflightReport,
        adapters: contractAdapters({ adapters, state, upstreamSha: state.upstreamSha, origin }),
        receipts: state.contract.receipts,
        supersededApprovals: state.contract.supersededApprovals ?? {},
        now: nowSeconds,
        onStep: async ({ step, receipt }) => {
          state.contract.receipts = [...state.contract.receipts, receipt];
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

  // Step 4 — Access (manual pause).
  if (state.steps.access.status !== 'done') {
    if (dryRun) await mark('access', 'done', { dryRun: true });
    else {
      await mark('access', 'waiting', { guide: accessGuide({ siteSlug: state.siteSlug, origin }) });
      const teamDomain = String(await ask(accessGuide({ siteSlug: state.siteSlug, origin }) + '\n\nAccess team domain: ')).trim();
      const aud = String(await ask('Access AUD: ')).trim();
      const ownerSub = String(await ask('Your Access sub (from a JWT or /cdn-cgi/access/get-identity): ')).trim();
      if (!teamDomain || !aud || !ownerSub) throw Error('Access values required');
      await adapters.writeWranglerVars({
        ACCESS_TEAM_DOMAIN: teamDomain, ACCESS_AUD: aud, OWNER_SUB: ownerSub, ASSISTANT_ORIGIN: origin
      });
      await adapters.deploy();
      state.access = { teamDomain, aud, ownerSub };
      await mark('access', 'done', { teamDomain, audSet: true });
    }
  }

  // Step 5 — GitHub App exchange (manual).
  if (state.steps['github-app'].status !== 'done') {
    if (dryRun) await mark('github-app', 'done', { dryRun: true });
    else {
      const result = await adapters.runManifestExchange({
        name: state.siteSlug + '-assistant',
        origin,
        repo: state.websiteRepo
      });
      state.githubApp = { appId: result.appId, slug: result.slug };
      if (result.appId) {
        await adapters.writeWranglerVars({ GH_APP_ID: String(result.appId) });
        state.secrets.push('GH_APP_PRIVATE_KEY');
      }
      await mark('github-app', 'done', state.githubApp);
    }
  }

  // Step 6 — install (manual pause).
  if (state.steps.install.status !== 'done') {
    if (dryRun) await mark('install', 'done', { dryRun: true });
    else {
      const slug = state.githubApp?.slug || (state.siteSlug + '-assistant');
      await mark('install', 'waiting', { guide: installGuide({ appSlug: slug, websiteRepo: state.websiteRepo }) });
      const installationId = String(await ask(installGuide({ appSlug: slug, websiteRepo: state.websiteRepo }) + '\n\nInstallation id: ')).trim();
      const repoId = String(await ask('Website repository id: ')).trim();
      if (!/^\d+$/.test(installationId) || !/^\d+$/.test(repoId)) throw Error('installation id and repo id must be numeric');
      await adapters.secretPut('GH_INSTALLATION_ID', installationId);
      await adapters.writeWranglerVars({
        GH_INSTALLATION_ID: installationId, WEBSITE_REPO_ID: repoId,
        WEBSITE_OWNER: state.websiteRepo.split('/')[0], WEBSITE_REPO: state.websiteRepo.split('/')[1]
      });
      await adapters.deploy();
      state.install = { installationId, repoId };
      state.secrets.push('GH_INSTALLATION_ID');
      await mark('install', 'done', state.install);
    }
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
      if (check.status !== 200) throw Error('self-check failed: ' + check.status + ' ' + check.body.slice(0, 200));
      let body = {};
      try { body = JSON.parse(check.body); } catch { body = { raw: check.body.slice(0, 200) }; }
      if (body.github && body.github !== 'ok') throw Error('self-check github: ' + body.github);
      const provenance = typeof adapters.provenance === 'function'
        ? await adapters.provenance(origin).catch(() => null)
        : null;
      const verified = verifyAssistantProvisioning({
        manifest,
        approval,
        preflight: preflightReport,
        receipts: state.contract.receipts,
        manualStepsConfirmed: ['assistant-access-application', 'assistant-github-app'],
        selfCheck: { ok: true, ...body },
        deployedSource: provenance,
        now: nowSeconds()
      });
      state.contract.lifecycle = verified.lifecycle;
      state.contract.verified = {
        lifecycle: verified.lifecycle,
        sourceVerified: verified.sourceVerified,
        selfCheckOk: verified.selfCheckOk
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

  return { state, path, dryRun, contract: state.contract ?? null };
}

export async function rollback(state, adapters) {
  const created = [...(state.createdThisRun || [])].reverse();
  const report = [];
  for (const item of created) {
    if (item.id === 'worker') {
      await adapters.deleteWorker(item.name);
      report.push('deleted worker ' + item.name);
    } else if (item.id === 'd1') {
      await adapters.deleteD1(item.name);
      report.push('deleted d1 ' + item.name);
    } else if (item.id === 'assistant-repo') {
      // The shared WS2/WS5 rollback contract retains owner repositories even
      // when this run created them, so a failed run never destroys git history.
      report.push('retained repo ' + item.name + ' (remove it yourself if you do not want it)');
    }
  }
  return report;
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
    // Live repo/wrangler-var helpers stay explicit so dry-run and tests do not invent provider writes.
    adapters.ensureRepo = async ({ owner: o, siteSlug: s }) => {
      const name = o + '/' + s + '-assistant';
      console.log('Create private repo ' + name + ' from the pinned upstream template (or confirm it already exists).');
      const created = String(await rl.question('Did this run create that repo? [y/N]: ')).trim().toLowerCase() === 'y';
      return { name, id: name, created };
    };
    adapters.writeWranglerVars = async (vars) => {
      console.log('Set these in wrangler.jsonc (then this script redeploys):');
      console.log(JSON.stringify(vars, null, 2));
      await rl.question('Press Enter after editing wrangler.jsonc: ');
    };
    adapters.runManifestExchange = async ({ name, origin: o, repo }) => {
      console.log('Run: node assistant/setup/manifest-exchange.mjs --name ' + name + ' --origin ' + o + ' --repo ' + repo);
      const appId = await rl.question('GH_APP_ID: ');
      const slug = await rl.question('App slug: ');
      return { appId: Number(appId), slug, secretSaved: true };
    };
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
      : 'Provisioning complete. Open ' + (origin || ('https://lo-assistant-' + result.state.siteSlug + '.workers.dev')) + '/status');
  } finally {
    rl.close();
  }
}
