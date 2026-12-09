// Shared fixtures for the WS7 forms adapter tests and demonstration.
// No network, no credentials and no live provider is claimed.
import { base64Decode, base64Encode, gitBlobSha } from '../../imported/bytes.mjs';
import { CUSTOMER_FORM_WORKER_MODULE } from '../../pipeline/customer-form-worker-source.mjs';
import { formsResourceNames } from '../../pipeline/forms-provider-plan.mjs';
import { planCustomer } from '../../pipeline/plan-customer.mjs';
import { materializeApprovedFormsCostPrivacyRow,
  verifyStoredFormsCostPrivacyApproval } from '../../pipeline/forms-cost-privacy-approval.mjs';
import { createFormsRevocationProvider } from '../../onboarding/ws7-forms/revocation-provider.mjs';
import { buildFormsRemovalAuthorization } from '../../onboarding/ws7-forms/removal.mjs';

export const ACCOUNT = 'abcdef0123456789abcdef0123456789';
export const PROJECT = 'esp-willow-site';
export const HOST = PROJECT + '.pages.dev';
export const DBID = '11111111-2222-3333-4444-555555555555';
export const GITHUB_USER = 42;
export const LOGIN = 'tester';
export const REPOSITORY = 'esp-willow';
export const REPOSITORY_ID = 101;
export const PAGES_PROJECT_ID = 'pages-project-101';
export const SITE_NAME = 'Willow';
export const OWNER_EMAIL = 'owner@example.net';
export const BASE = 'a'.repeat(40);
export const JOB = '11111111-1111-4111-8111-111111111111';
export const AUTHORIZATION_ID = '12345678-1234-4234-8234-123456789abc';
export const REMOVAL_ID = 'a'.repeat(32);
export const SITEKEY = '0x4AAAAAAAtestkey';
export const TURNSTILE_SECRET = '0x4AAAAAAA-test-secret-value';
export const GATE = 'f2345678-1234-4234-8234-123456789abc';
export const SCRIPT = formsResourceNames(PROJECT).script;
export const WORKER_URL = 'https://' + SCRIPT + '.acct.workers.dev';
export const FORMS_DIGEST = planCustomer({
  name: SITE_NAME,
  accountId: ACCOUNT,
  githubOwner: LOGIN,
  forms: true,
  formsConsent: true,
  ownerEmail: OWNER_EMAIL,
  hostname: HOST
}).formsReview.approvalDigest;

const encoder = new TextEncoder();
export const bytes = value => encoder.encode(value);

export const CONSENT = Object.freeze({
  retentionDays: 30,
  maxSubmissionsPerDay: 20,
  maxBodyBytes: 8192,
  costApproved: true,
  privacyApproved: true
});

export const SITE = Object.freeze({
  pagesProjectName: PROJECT,
  githubLogin: LOGIN,
  repositoryName: REPOSITORY,
  repositoryId: REPOSITORY_ID,
  pagesProjectId: PAGES_PROJECT_ID,
  name: SITE_NAME,
  ownerEmail: OWNER_EMAIL,
  productionBranch: 'main',
  baseCommitSha: BASE
});

export function reviewInput({ files } = {}) {
  return {
    jobId: JOB,
    owner: { githubUserId: GITHUB_USER, cloudflareAccountId: ACCOUNT },
    site: { ...SITE },
    files: files ?? contactSiteFiles(),
    formsDigest: FORMS_DIGEST,
    consent: { ...CONSENT },
    costPrivacyApprovalId: GATE
  };
}

export function contactSiteFiles() {
  return [
    {
      path: 'index.html',
      bytes: bytes('<!doctype html><html><head><title>Willow</title>' +
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; form-action \'none\'">' +
        '</head><body><main><h1>Willow Studio</h1>' +
        '<form class="search" role="search"><input type="search" name="q"></form>' +
        '<form id="booking-form"><label for="name">Name</label><input id="name" name="name">' +
        '<label for="email">Email</label><input id="email" name="email" type="email">' +
        '<label for="message">Message</label><textarea id="message" name="message"></textarea>' +
        '<button type="submit" disabled>Send</button></form></main></body></html>')
    },
    { path: 'styles.css', bytes: bytes('body{font-family:system-ui}') }
  ];
}

export function noFormSiteFiles() {
  return [
    {
      path: 'index.html',
      bytes: bytes('<!doctype html><html><head><title>Willow</title></head><body><main>' +
        '<h1>Willow Studio</h1><p>Call us.</p></main></body></html>')
    },
    { path: 'styles.css', bytes: bytes('body{font-family:system-ui}') }
  ];
}

/** A receipt store with the same write-once semantics as migration 0010/0013. */
export function createMemoryReceiptStore() {
  let receipt = null;
  let failField = null;
  return {
    get value() { return receipt; },
    failNextRecord(field) { failField = field; },
    async read() { return receipt; },
    async record(fields) {
      if (!fields || typeof fields.gateApprovalId !== 'string' || !fields.gateApprovalId) return null;
      if (failField && Object.hasOwn(fields, failField)) {
        failField = null;
        throw Object.assign(new Error('receipt_write_failed'), { code: 'receipt_write_failed' });
      }
      if (receipt && receipt.gateApprovalId !== fields.gateApprovalId) return null;
      const next = { ...(receipt || {}), ...fields };
      if (receipt) {
        for (const [key, value] of Object.entries(fields)) {
          if (key === 'gateApprovalId') continue;
          if (receipt[key] !== undefined && receipt[key] !== null && receipt[key] !== value) return null;
        }
      }
      receipt = Object.freeze(next);
      return receipt;
    }
  };
}

/** A small revocation state store: read once, then merge every recorded step. */
export function createMemoryRevocationStore() {
  let state = null;
  return {
    get value() { return state; },
    async read() { return state; },
    async record(fields) {
      state = Object.freeze({ ...(state || {}), ...fields });
      return state;
    }
  };
}

/** Simulate the separately stored #89 row; review creation never emits it. */
export function approvedCostPrivacyRow(review) {
  return materializeApprovedFormsCostPrivacyRow({
    status: 'awaiting_cost_privacy_storage',
    plan: review.costPrivacy.plan,
    approvalDigest: review.costPrivacy.approvalDigest
  }, { approvalId: review.gate.approvalId });
}

/**
 * Simulate the shared stored-approval contract (claim/finish/fail + live site
 * fence + #89 gate + stored removal authorization). The adapter still drives
 * the real `consumeStoredToolkitApproval`; this is only the storage boundary.
 */
export function createAuthorizationHarness({ review, costPrivacyRow } = {}) {
  const progressById = new Map();
  const state = { status: 'approved', result: null, reason: null };
  const removals = new Map();
  const usedRemovals = new Set();
  const raw = {
    id: AUTHORIZATION_ID,
    job_id: review.jobId,
    github_user_id: review.owner.githubUserId,
    cloudflare_account_id: review.owner.cloudflareAccountId,
    kind: 'forms',
    approval_digest: review.gate.formsDigest,
    payload_json: JSON.stringify(review.authorizationRequest.payload),
    status: 'approved'
  };
  const executions = new Map([[AUTHORIZATION_ID, state]]);
  const liveSite = {
    jobId: review.jobId,
    githubUserId: review.owner.githubUserId,
    githubLogin: review.site.githubLogin,
    cloudflareAccountId: review.owner.cloudflareAccountId,
    repositoryId: review.site.repositoryId,
    repositoryName: review.site.repositoryName,
    pagesProjectId: review.site.pagesProjectId,
    pagesProjectName: review.site.pagesProjectName,
    productionBranch: 'main',
    expectedCommitSha: review.site.baseCommitSha,
    status: 'live'
  };
  const approvalStore = {
    async readApproved({ id }) {
      const execution = executions.get(id);
      if (execution?.status !== 'approved') return null;
      return { ...raw, id, status: execution.status };
    },
    async claimApproved(row) {
      const execution = executions.get(row.id);
      if (execution?.status !== 'approved') return false;
      execution.status = 'applying';
      return true;
    },
    async finish(row, result) {
      const execution = executions.get(row.id);
      if (execution?.status !== 'applying') return false;
      execution.status = 'applied';
      execution.result = result;
      return true;
    },
    async fail(row, { reason } = {}) {
      const execution = executions.get(row.id);
      execution.status = 'failed';
      execution.reason = reason || 'unknown';
      return true;
    }
  };
  let removalActive = true;
  const authorizations = {
    approvalStore,
    siteStore: { async readLiveSite() { return state.status === 'revoked' ? null : liveSite; } },
    assertCurrentAuthorization: async () => true,
    async verifyFormsCostPrivacyGate({ jobId, owner, site, formsDigest }) {
      const gate = verifyStoredFormsCostPrivacyApproval(costPrivacyRow, {
        jobId,
        githubUserId: owner.githubUserId,
        cloudflareAccountId: owner.cloudflareAccountId,
        pagesProjectId: site.pagesProjectId,
        formsDigest
      });
      return { ...gate, approvalDigest: costPrivacyRow.approval_digest };
    },
    async readAuthorizationState({ authorizationId }) {
      const execution = executions.get(authorizationId);
      if (!execution) return null;
      return {
        ...execution,
        reviewDigest: review.reviewDigest,
        baseCommitSha: review.site.baseCommitSha,
        costPrivacyApprovalDigest: review.gate.approvalDigest,
        gateApprovalId: review.gate.approvalId
      };
    },
    async readVerifiedActivationProgress({ authorizationId }) {
      return progressById.get(authorizationId) ?? null;
    },
    async assertCurrentRemoval({ authorizationId, approvalDigest }) {
      return removalActive && usedRemovals.has(authorizationId) &&
        removals.get(authorizationId)?.approvalDigest === approvalDigest;
    },
    async consumeRemoval({ authorizationId }) {
      const authorization = removals.get(authorizationId);
      if (!authorization || usedRemovals.has(authorizationId))
        throw Object.assign(new Error('removal authorization unavailable'), { code: 'removal_authorization_consumed' });
      usedRemovals.add(authorizationId);
      return authorization;
    }
  };
  return {
    authorizations,
    state,
    raw,
    liveSite,
    revokeRemoval() { removalActive = false; },
    recordVerifiedProgress(fields) {
      progressById.set(AUTHORIZATION_ID, { authorizationId: AUTHORIZATION_ID,
        reviewDigest: review.reviewDigest, unresolved: false, fields });
    },
    reauthorize() {
      const id = 'f8b9b0ed-ca61-44b2-829b-33a3dc2fc23a';
      executions.set(id, { status: 'approved', resumesAuthorizationId: AUTHORIZATION_ID });
      return id;
    },
    storeRemoval(authorization) {
      removals.set(authorization.approvalId, authorization);
      return authorization;
    }
  };
}

/** A fake account-scoped Cloudflare request behind the real revocation provider. */
export function createCloudflareRevocationHarness({ live } = {}) {
  const state = live ?? { worker: true, widget: true, database: true, schema: true,
    subdomain: true, workersSubdomain: 'acct' };
  const calls = [];
  const json = result => ({ success: true, result });
  const request = async ({ method, path, body }) => {
    calls.push({ method, path, body });
    const names = formsResourceNames(PROJECT);
    if (method === 'GET' && path === '/accounts/' + ACCOUNT + '/workers/scripts')
      return json(state.worker ? [{ id: SCRIPT }] : []);
    if (method === 'GET' && path.startsWith('/accounts/' + ACCOUNT + '/challenges/widgets?')) {
      const page = Number(new URL(path, 'https://cloudflare.test').searchParams.get('page'));
      return { ...json(state.widget && page === (state.widgetPage ?? 1)
        ? [{ sitekey: SITEKEY, name: names.widget }] : []),
        result_info: { total_pages: state.widgetPage ?? 1 } };
    }
    if (method === 'GET' && path.startsWith('/accounts/' + ACCOUNT + '/d1/database?name='))
      return json(state.database ? [{ uuid: DBID, name: names.database }] : []);
    if (method === 'POST' && path === '/accounts/' + ACCOUNT + '/d1/database/' + DBID + '/query') {
      if (!body || typeof body.sql !== 'string') throw new Error('schema query expected');
      return { success: true, result: [{ results: state.schema
        ? [{ name: 'contact_submissions' }, { name: 'turnstile_token_uses' }]
        : [] }] };
    }
    if (method === 'GET' && path === '/accounts/' + ACCOUNT + '/workers/subdomain')
      return json({ subdomain: state.workersSubdomain });
    if (method === 'GET' && path === '/accounts/' + ACCOUNT + '/workers/scripts/' + SCRIPT + '/subdomain')
      return json({ enabled: state.subdomain });
    if (method === 'DELETE' && path === '/accounts/' + ACCOUNT + '/workers/scripts/' + SCRIPT) {
      state.worker = false;
      return { success: true };
    }
    if (method === 'DELETE' && path === '/accounts/' + ACCOUNT + '/challenges/widgets/' + SITEKEY) {
      state.widget = false;
      return { success: true };
    }
    if (method === 'DELETE' && path === '/accounts/' + ACCOUNT + '/d1/database/' + DBID) {
      state.database = false;
      return { success: true };
    }
    throw new Error('unmocked revocation request: ' + method + ' ' + path);
  };
  return {
    state,
    calls,
    provider: createFormsRevocationProvider({ accountId: ACCOUNT, request })
  };
}

/** Fake of the existing Cloudflare extension provider surface, never network. */
export function createFakeProvider({ failAt = null } = {}) {
  const calls = [];
  const live = { worker: false, widget: false, database: false };
  let failures = failAt ? [].concat(failAt) : [];

  const enter = step => {
    calls.push({ step });
    if (failures.includes(step)) {
      failures = failures.filter(item => item !== step);
      throw Object.assign(new Error('provider temporarily unavailable'), {
        code: 'provider_temporarily_unavailable', retryable: true
      });
    }
  };

  return {
    calls,
    live,
    failOnce(step) { failures.push(step); },
    async createTurnstileWidget() {
      enter('turnstile_widget');
      live.widget = true;
      return { sitekey: SITEKEY };
    },
    async createCustomerD1() {
      enter('customer_d1');
      live.database = true;
      return { id: DBID, name: PROJECT + '-forms' };
    },
    async applyCustomerSchema(_site, { databaseId }) {
      enter('customer_schema');
      if (databaseId !== DBID) throw new Error('wrong database');
      return { databaseId };
    },
    async rotateTurnstileSecret(_site, { sitekey }) {
      enter('turnstile_secret');
      if (sitekey !== SITEKEY) throw new Error('wrong widget');
      return TURNSTILE_SECRET;
    },
    async readWorkersSubdomain() {
      enter('read_subdomain');
      return 'acct';
    },
    async uploadFormWorker(_site, { databaseId, gate, secret }) {
      enter('form_worker');
      if (databaseId !== DBID || gate.retentionDays !== CONSENT.retentionDays ||
          typeof secret !== 'string' || secret.length < 16) throw new Error('bad worker upload');
      live.worker = true;
      return { script: SCRIPT };
    },
    async enableFormWorkerSubdomain() {
      enter('worker_subdomain');
      return { enabled: true };
    },
    async setFormWorkerSchedule() {
      enter('worker_schedule');
      return { cron: '17 3 * * *' };
    },
    async readPagesProject() {
      enter('read_pages');
      return {
        id: PAGES_PROJECT_ID,
        name: PROJECT,
        subdomain: HOST,
        production_branch: 'main',
        uses_functions: false,
        build_config: { build_command: null, root_dir: '', destination_dir: 'public' },
        source: { type: 'github', config: {
          owner: LOGIN, owner_id: String(GITHUB_USER), repo_name: REPOSITORY,
          repo_id: String(REPOSITORY_ID), production_deployments_enabled: true
        } }
      };
    },
    async readGithubRepository() {
      enter('read_repository');
      return {
        id: REPOSITORY_ID, name: REPOSITORY, private: true, default_branch: 'main',
        owner: { id: GITHUB_USER, login: LOGIN }
      };
    },
    async readGithubBranchHead() {
      enter('read_branch');
      return { commit: { sha: BASE } };
    }
  };
}

/** Fake GitHub API sufficient for the existing imported pull-request path. */
export function createGitHubHarness({ files = contactSiteFiles(), repositoryId = 101 } = {}) {
  const shaBlobs = new Map();
  const root = '/repos/' + LOGIN + '/' + REPOSITORY;
  const state = { pulls: [], ref: null, base: BASE, head: 'b'.repeat(40), tree: 'c'.repeat(40),
    nextTree: 'd'.repeat(40), writes: 0 };

  async function baseEntries() {
    const entries = [{ path: 'public', mode: '040000', type: 'tree', sha: '2'.repeat(40) }];
    for (const file of files) {
      const sha = await gitBlobSha(file.bytes);
      shaBlobs.set(sha, file.bytes);
      entries.push({ path: 'public/' + file.path, mode: '100644', type: 'blob', sha });
    }
    return entries.sort((left, right) => left.path.localeCompare(right.path));
  }

  async function headEntries(changed) {
    const entries = await baseEntries();
    return entries.map(entry => {
      const changedFile = changed.find(file => file.path === entry.path);
      return changedFile
        ? { ...entry, sha: changedFile.sha }
        : entry;
    });
  }

  const json = (value, status = 200) => Response.json(value, { status });
  const fetchFn = async (url, options = {}) => {
    const method = options.method || 'GET';
    const path = decodeURIComponent(new URL(url).pathname);
    const body = options.body ? JSON.parse(options.body) : null;
    if (path === '/user') return json({ login: LOGIN, id: GITHUB_USER });
    if (path === root) return json({
      id: repositoryId, name: REPOSITORY, private: true, default_branch: 'main',
      description: 'Launch & Own managed site: willow',
      owner: { login: LOGIN, id: GITHUB_USER }
    });
    if (path === root + '/branches/main') return json({ commit: { sha: state.base } });
    if (path === root + '/git/commits/' + state.base) return json({ sha: state.base, tree: { sha: state.tree } });
    if (path === root + '/git/trees/' + state.tree) return json({ sha: state.tree, truncated: false, tree: await baseEntries() });
    if (path.startsWith(root + '/git/blobs/') && method === 'GET') {
      const sha = path.slice((root + '/git/blobs/').length);
      const value = shaBlobs.get(sha);
      if (!value) return json({}, 404);
      return json({ sha, encoding: 'base64', content: base64Encode(value) });
    }
    if (path === root + '/git/ref/heads/launch-and-own/edit-') return json({}, 404);
    if (path.startsWith(root + '/git/ref/heads/')) {
      return state.ref ? json({ object: { sha: state.ref, type: 'commit' } }) : json({}, 404);
    }
    if (path === root + '/git/refs' && method === 'POST') {
      state.ref = state.base;
      return json({ ref: body.ref, object: { sha: state.base } }, 201);
    }
    if (path === root + '/git/blobs' && method === 'POST') {
      const value = base64Decode(body.content);
      const sha = await gitBlobSha(value);
      shaBlobs.set(sha, value);
      return json({ sha }, 201);
    }
    if (path === root + '/git/trees' && method === 'POST') {
      state.changed = body.tree;
      return json({ sha: state.nextTree }, 201);
    }
    if (path === root + '/git/commits' && method === 'POST') {
      state.ref = state.head;
      return json({ sha: state.head }, 201);
    }
    if (path.startsWith(root + '/git/refs/heads/') && method === 'PATCH') {
      state.ref = body.sha;
      state.writes += 1;
      return json({ object: { sha: body.sha } });
    }
    if (path === root + '/commits/' + state.head) {
      return json({
        sha: state.head,
        parents: [{ sha: state.base }],
        commit: { tree: { sha: state.nextTree } },
        files: state.changed.map(file => ({ filename: file.path, status: 'modified', sha: file.sha }))
      });
    }
    if (path === root + '/git/trees/' + state.nextTree) {
      return json({ sha: state.nextTree, truncated: false, tree: await headEntries(state.changed) });
    }
    if (path === root + '/pulls' && method === 'GET') return json(state.pulls);
    if (path === root + '/pulls' && method === 'POST') {
      const ownerPull = {
        number: 7, state: 'open',
        html_url: 'https://github.com/' + LOGIN + '/' + REPOSITORY + '/pull/7',
        head: { ref: body.head, sha: state.head, repo: { id: repositoryId } },
        base: { ref: 'main', sha: state.base, repo: { id: repositoryId } }
      };
      state.pulls.push(ownerPull);
      return json(ownerPull, 201);
    }
    throw new Error('unmocked GitHub request: ' + method + ' ' + path);
  };

  return { fetchFn, state, baseEntries, headEntries, root, module: CUSTOMER_FORM_WORKER_MODULE };
}
