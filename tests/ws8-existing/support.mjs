// Shared fakes for the WS8 existing-toolkit adapter tests and demonstration.
//
// No network and no credential is claimed. The fakes implement exactly the
// provider, approval-store and HTTP surfaces the shipped modules already call,
// so the adapters exercise the real `consumeStoredToolkitApproval` and
// `publishSiteFiles` code paths instead of a parallel harness.
import { buildDomainApprovalReview } from '../../pipeline/domain-approval-review.mjs';
import { base64Decode, base64Encode, gitBlobSha } from '../../imported/bytes.mjs';
import { createExistingRemovalProvider } from '../../onboarding/ws8-existing/provider.mjs';
import { buildPublicationDecision } from '../../onboarding/ws8-existing/decisions.mjs';
import { verifyExistingRemovalAuthorization } from '../../onboarding/ws8-existing/removal.mjs';

const now = () => Math.floor(Date.now() / 1000);

export const ACCOUNT = 'abcdef0123456789abcdef0123456789';
export const ZONE = 'b'.repeat(32);
export const ANALYTICS_TAG = 'c'.repeat(32);
export const ANALYTICS_TOKEN = 'd'.repeat(32);
export const JOB = '11111111-1111-4111-8111-111111111111';
export const GITHUB_USER = 42;
export const LOGIN = 'tester';
export const REPOSITORY = 'esp-willow';
export const REPOSITORY_ID = 101;
export const PROJECT = 'esp-willow-site';
export const PROJECT_ID = 'pages-project-101';
export const BASE = 'a'.repeat(40);
export const HOSTNAME = 'willow.example';
export const MAILBOX = 'owner@example.net';
export const ALIAS = 'contact@' + HOSTNAME;
export const RULE_ID = 'e'.repeat(32);
export const APPROVAL_ID = '12345678-1234-4234-8234-123456789abc';
export const RESUME_ID = 'f8b9b0ed-ca61-44b2-829b-33a3dc2fc23a';
export const REMOVAL_ID = '1'.repeat(32);

export const SITE = Object.freeze({
  jobId: JOB,
  repositoryId: REPOSITORY_ID,
  repositoryName: REPOSITORY,
  pagesProjectId: PROJECT_ID,
  pagesProjectName: PROJECT,
  productionBranch: 'main',
  baseCommitSha: BASE
});

export const OWNER = Object.freeze({
  githubUserId: GITHUB_USER,
  githubLogin: LOGIN,
  cloudflareAccountId: ACCOUNT
});

export const DOMAIN_DIGEST = buildDomainApprovalReview({
  githubUserId: GITHUB_USER,
  cloudflareAccountId: ACCOUNT,
  hostname: HOSTNAME,
  domainConsent: true
}).approvalDigest;

export function managedProject(site = {}) {
  const name = site.pagesProjectName ?? PROJECT;
  return {
    id: site.pagesProjectId ?? PROJECT_ID,
    name,
    subdomain: name + '.pages.dev',
    production_branch: 'main',
    uses_functions: false,
    build_config: {
      build_command: '', root_dir: '', destination_dir: 'public',
      web_analytics_tag: null, web_analytics_token: null
    },
    source: {
      type: 'github',
      config: {
        owner: LOGIN,
        owner_id: String(GITHUB_USER),
        repo_name: REPOSITORY,
        repo_id: String(REPOSITORY_ID),
        production_deployments_enabled: true,
        preview_deployment_setting: 'none',
        pr_comments_enabled: false
      }
    }
  };
}

/** Fake of the shipped Cloudflare extension provider surface (never network). */
export function createFakeExtensionProvider({ domainStatus = 'active' } = {}) {
  const calls = [];
  const state = {
    domains: new Map(),
    zoneId: ZONE,
    rule: null,
    rum: null,
    destinationVerified: true,
    routing: { enabled: true, status: 'ready' },
    mx: ['route1.mx.cloudflare.net', 'route2.mx.cloudflare.net', 'route3.mx.cloudflare.net']
      .map((content, index) => ({
        type: 'MX', name: HOSTNAME, priority: index * 10, content
      })),
    commit: BASE
  };
  const enter = step => { calls.push({ step }); };

  return {
    calls,
    state,
    async readPagesProject() { enter('read_pages'); return managedProject(); },
    async readGithubRepository() {
      enter('read_repository');
      return {
        id: REPOSITORY_ID, name: REPOSITORY, private: true, default_branch: 'main',
        owner: { id: GITHUB_USER, login: LOGIN }
      };
    },
    async readGithubBranchHead() { enter('read_branch'); return { commit: { sha: state.commit } }; },
    async readPagesDomain(_site, hostname) {
      enter('read_domain');
      return state.domains.get(hostname) ?? null;
    },
    async attachPagesDomain(_site, { name }) {
      enter('attach_domain');
      state.domains.set(name, { name, status: domainStatus });
      return { name, status: domainStatus };
    },
    async readOwnedZone() {
      enter('read_zone');
      return { id: state.zoneId, name: HOSTNAME, status: 'active', account: { id: ACCOUNT } };
    },
    async readEmailRoutingSettings() { enter('read_routing'); return state.routing; },
    async readRoutingMxRecords() { enter('read_mx'); return state.mx; },
    async readVerifiedDestination() {
      enter('read_destination');
      return state.destinationVerified
        ? { email: MAILBOX, verified: '2026-12-01T00:00:00Z' }
        : null;
    },
    async readEmailRoutingRule() {
      enter('read_rule');
      return state.rule;
    },
    async createEmailRoutingRule(_zoneId, rule) {
      enter('create_rule');
      state.rule = {
        id: RULE_ID,
        enabled: true,
        source: 'api',
        zone: { tag: ZONE },
        matchers: rule.matchers,
        actions: rule.actions
      };
      return state.rule;
    },
    async ensureWebAnalyticsSite() {
      enter('ensure_analytics');
      state.rum = { host: PROJECT + '.pages.dev', site_tag: ANALYTICS_TAG };
      return { tag: ANALYTICS_TAG, token: ANALYTICS_TOKEN };
    },
    async enablePagesAnalytics(_site, beacon) {
      enter('enable_beacon');
      if (beacon.tag !== ANALYTICS_TAG) throw new Error('wrong beacon');
      return { enabled: true };
    }
  };
}

/** Fake stored-approval store, live-site store and fence for the shared consumer. */
export function createApprovalHarness({ review } = {}) {
  const executions = new Map();
  const progress = new Map();
  const removals = new Map();
  let currentAuthorization = true;
  const raw = {
    id: APPROVAL_ID,
    job_id: review.site.jobId,
    github_user_id: review.owner.githubUserId,
    cloudflare_account_id: review.owner.cloudflareAccountId,
    kind: review.approval.kind,
    approval_digest: review.approval.digest,
    payload_json: JSON.stringify(review.authorizationRequest.payload),
    status: 'approved'
  };
  executions.set(APPROVAL_ID, { status: 'approved', result: null });

  const liveSite = {
    jobId: review.site.jobId,
    githubUserId: review.owner.githubUserId,
    githubLogin: review.owner.githubLogin,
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
      return { ...raw, id, kind: review.approval.kind, status: execution.status };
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
      if (execution) {
        execution.status = 'failed';
        execution.reason = reason || 'unknown';
      }
      return true;
    },
    async readAppliedDomain() {
      return review.service === 'email_routing'
        ? {
          id: '22222222-2222-4222-8222-222222222222',
          job_id: review.site.jobId,
          github_user_id: review.owner.githubUserId,
          cloudflare_account_id: review.owner.cloudflareAccountId,
          kind: 'domain',
          approval_digest: DOMAIN_DIGEST,
          payload_json: JSON.stringify({ hostname: HOSTNAME }),
          status: 'applied'
        }
        : null;
    }
  };

  return {
    approvalStore,
    liveSite,
    executions,
    raw,
    get status() { return executions.get(APPROVAL_ID)?.status; },
    setAuthorization(value) { currentAuthorization = value; },
    recordVerifiedProgress(fields, authorizationId = APPROVAL_ID) {
      progress.set(authorizationId, {
        authorizationId,
        reviewDigest: review.reviewDigest,
        unresolved: false,
        fields: fields ?? {}
      });
    },
    grantRemoval(envelope) {
      removals.set(envelope.approvalId, { envelope, claimed: false });
      return envelope.approvalId;
    },
    reauthorize(authorizationId = RESUME_ID) {
      executions.set(authorizationId, { status: 'approved' });
      return authorizationId;
    },
    authorizations: {
      approvalStore,
      siteStore: { async readLiveSite() { return liveSite; } },
      async assertCurrentAuthorization() { return currentAuthorization; },
      async readVerifiedActivationProgress({ authorizationId }) {
        return progress.get(authorizationId) ?? null;
      },
      async consumeRemoval({ authorizationId, review: currentReview, receipt }) {
        const entry = removals.get(authorizationId);
        if (!entry)
          throw Object.assign(new Error('removal_authorization_required'),
            { code: 'removal_authorization_required' });
        if (entry.claimed)
          throw Object.assign(new Error('removal_already_consumed'),
            { code: 'removal_already_consumed' });
        const verified = verifyExistingRemovalAuthorization({
          authorization: entry.envelope, review: currentReview, receipt
        });
        if (!verified.ok) throw Object.assign(new Error(verified.code), { code: verified.code });
        entry.claimed = true;
        return entry.envelope;
      },
      async assertCurrentRemoval({ authorizationId, review: currentReview, receipt }) {
        const entry = removals.get(authorizationId);
        // The claim must still be held by this attempt: only the winner of
        // the atomic consume reaches the destructive call, and the fence must
        // keep confirming it.
        if (!entry || !entry.claimed || !currentAuthorization) return false;
        const verified = verifyExistingRemovalAuthorization({
          authorization: entry.envelope, review: currentReview, receipt
        });
        return verified.ok;
      }
    }
  };
}

/** Stored single-use publication decisions plus the live tenant/site fence. */
export function createPublicationHarness({ review } = {}) {
  const decisions = new Map();
  let currentAuthorization = true;
  const liveSite = {
    jobId: review.site.jobId,
    githubUserId: review.owner.githubUserId,
    githubLogin: review.owner.githubLogin,
    cloudflareAccountId: review.owner.cloudflareAccountId,
    repositoryId: review.site.repositoryId,
    repositoryName: review.site.repositoryName,
    pagesProjectId: review.site.pagesProjectId,
    pagesProjectName: review.site.pagesProjectName,
    productionBranch: 'main',
    expectedCommitSha: review.site.baseCommitSha,
    status: 'live'
  };

  function grant({ decision, decisionId, receipt = null } = {}) {
    const envelope = buildPublicationDecision({
      review, decision, decisionId,
      issuedAt: now(), expiresAt: now() + 600,
      ...(decision === 'revert' ? { receipt } : {})
    });
    decisions.set(decisionId, { envelope, status: 'approved', decision });
    return envelope;
  }

  const decisionStore = {
    async readDecision({ decisionId, decision }) {
      const entry = decisions.get(decisionId);
      return entry && entry.decision === decision ? entry.envelope : null;
    },
    async claimDecision({ decisionId, decision, envelopeDigest, claimId }) {
      const entry = decisions.get(decisionId);
      if (!entry || entry.decision !== decision || entry.status !== 'approved' ||
          entry.envelope.approvalDigest !== envelopeDigest) return false;
      entry.status = 'applying';
      entry.claimId = claimId;
      return true;
    },
    async assertCurrentDecision({ decisionId, decision, envelopeDigest, claimId }) {
      const entry = decisions.get(decisionId);
      return Boolean(currentAuthorization && entry && entry.decision === decision && entry.status === 'applying' &&
        entry.claimId === claimId && entry.envelope.approvalDigest === envelopeDigest);
    },
    async resumeDecision({ decisionId, decision, evidence, claimId }) {
      const entry = decisions.get(decisionId);
      if (!entry || entry.decision !== decision || entry.status !== 'applying' ||
          entry.claimId !== claimId || evidence?.status !== 'absent') return false;
      entry.status = 'approved';
      return true;
    },
    async finishDecision({ decisionId, decision, status, receipt, claimId }) {
      const entry = decisions.get(decisionId);
      if (!entry || entry.decision !== decision || entry.claimId !== claimId) return false;
      entry.status = status;
      entry.receipt = receipt ?? null;
      return true;
    }
  };

  return {
    decisions,
    liveSite,
    setAuthorization(value) { currentAuthorization = value; },
    grant,
    authorizations: {
      decisionStore,
      siteStore: { async readLiveSite() { return liveSite; } },
      async assertCurrentAuthorization() { return currentAuthorization; }
    }
  };
}

/** Trusted Pages deployment record for the exact reviewed publication. */
export function createDeploymentRecord({
  review, publication, origin, origins = null, files = null, commitSha
} = {}) {
  return {
    verifiedAt: now(),
    status: 'success',
    cloudflareAccountId: review.owner.cloudflareAccountId,
    pagesProjectId: review.site.pagesProjectId,
    pagesProjectName: review.site.pagesProjectName,
    deploymentId: 'deployment-1',
    origin,
    servedAlias: origins && !origins.includes(origin) ? null : {
      origin, deploymentId: 'deployment-1'
    },
    commitSha: commitSha ?? publication.headSha,
    ...(files ? { sourceFiles: files } : {})
  };
}

/**
 * Adapter-injected authenticated Pages deployment reader over one record. The
 * adapter calls it with the trusted receipt; the caller of `verifyPublication`
 * can never substitute a per-call deployment object.
 */
export function createDeploymentReader(record) {
  return async () => record;
}

/** Map the authorized Pages origin onto a loopback server for the test only. */
export function loopbackFetch(serverOrigin) {
  return async (url, options) => {
    const target = new URL(url);
    return fetch(serverOrigin + target.pathname + target.search, options);
  };
}

/** Fenced `{read, record}` state with merge semantics. */
export function createMemoryStore() {
  let state = null;
  return {
    get value() { return state; },
    async read() { return state; },
    async record(fields) {
      if (!fields || typeof fields !== 'object') return null;
      state = Object.freeze({ ...(state || {}), ...fields });
      return state;
    }
  };
}

/** Account-scoped fake Cloudflare API behind the real removal provider. */
export function createCloudflareHarness({ domainPresent = true, rulePresent = true, rumPresent = true } = {}) {
  const calls = [];
  const state = {
    domain: domainPresent ? { name: HOSTNAME, status: 'active' } : null,
    rule: rulePresent ? {
      id: RULE_ID, enabled: true, zone: { tag: ZONE }, source: 'api',
      name: 'Launch & Own contact forwarding for ' + HOSTNAME,
      priority: 0,
      matchers: [{ type: 'literal', field: 'to', value: ALIAS }],
      actions: [{ type: 'forward', value: [MAILBOX] }]
    } : null,
    rum: rumPresent ? { host: PROJECT + '.pages.dev', site_tag: ANALYTICS_TAG } : null,
    analyticsTag: null
  };
  const project = () => {
    const value = managedProject();
    value.build_config.web_analytics_tag = state.analyticsTag;
    return value;
  };
  const json = result => ({ success: true, result });
  const ruleGet = rule => {
    if (!rule) return null;
    const { zone, ...documented } = rule;
    void zone;
    return documented;
  };
  const request = async ({ method, path }) => {
    calls.push({ method, path });
    const pagesRoot = '/accounts/' + ACCOUNT + '/pages/projects/' + PROJECT;
    if (method === 'GET' && path === pagesRoot) return json(project());
    if (method === 'GET' && path === pagesRoot + '/domains/' + HOSTNAME)
      return state.domain ? json(state.domain) : null;
    if (method === 'DELETE' && path === pagesRoot + '/domains/' + HOSTNAME) {
      state.domain = null;
      return { success: true };
    }
    if (method === 'GET' && path === '/accounts/' + ACCOUNT + '/email/routing/rules?page=1&per_page=50')
      return { ...json(state.rule ? [state.rule] : []),
        result_info: { page: 1, total_pages: 1, total_count: state.rule ? 1 : 0 } };
    if (method === 'GET' && path === '/zones/' + ZONE + '/email/routing/rules/' + RULE_ID)
      return state.rule ? json(ruleGet(state.rule)) : null;
    if (method === 'DELETE' && path === '/zones/' + ZONE + '/email/routing/rules/' + RULE_ID) {
      if (!state.rule) throw new Error('rule already absent');
      state.rule = null;
      return { success: true };
    }
    if (method === 'GET' && path === '/accounts/' + ACCOUNT + '/rum/site_info/list?per_page=100')
      return json(state.rum ? [state.rum] : []);
    if (method === 'GET' && path === '/accounts/' + ACCOUNT + '/rum/site_info/' + ANALYTICS_TAG)
      return state.rum ? json(state.rum) : null;
    if (method === 'DELETE' && path === '/accounts/' + ACCOUNT + '/rum/site_info/' + ANALYTICS_TAG) {
      state.rum = null;
      return { success: true };
    }
    throw new Error('unmocked Cloudflare request: ' + method + ' ' + path);
  };
  return {
    state,
    calls,
    provider: createExistingRemovalProvider({ accountId: ACCOUNT, request })
  };
}

/**
 * Fake GitHub API sufficient for the shipped `publishSiteFiles` path. The
 * publisher adds `headSha` from `state.head` so the demonstration can correlate
 * served bytes with the exact commit. Created blobs are stored by sha so the
 * adapter's trusted readback can fetch `/git/blobs/{sha}` and verify the exact
 * reviewed bytes at the head.
 */
export function createGitHubHarness({ files = [{ path: 'public/index.html', content: '<h1>Willow</h1>' }] } = {}) {
  const blobs = new Map();
  const state = {
    base: BASE,
    treeSha: '2'.repeat(40),
    nextTree: '3'.repeat(40),
    head: '4'.repeat(40),
    pulls: [],
    changed: [],
    merged: false,
    branch: null
  };
  const root = '/repos/' + LOGIN + '/' + REPOSITORY;
  const json = (value, status = 200) => Response.json(value, { status });
  const fetchFn = async (url, options = {}) => {
    const method = options.method || 'GET';
    const parsed = new URL(url);
    const path = decodeURIComponent(parsed.pathname);
    const body = options.body ? JSON.parse(options.body) : null;
    if (path === root) return json({
      id: REPOSITORY_ID, name: REPOSITORY, private: true, default_branch: 'main',
      description: 'Launch & Own managed site: willow',
      owner: { login: LOGIN, id: GITHUB_USER }
    });
    if (path === root + '/branches/main')
      return json({ commit: { sha: state.merged ? state.head : state.base } });
    if (path === root + '/git/commits/' + state.base)
      return json({ sha: state.base, tree: { sha: state.treeSha } });
    if (path === root + '/git/trees/' + state.treeSha)
      return json({
        sha: state.treeSha, truncated: false,
        tree: [{ path: 'public', mode: '040000', type: 'tree', sha: '5'.repeat(40) },
          ...files.map(file => ({ path: file.path, mode: '100644', type: 'blob',
            sha: '6'.repeat(40) }))]
      });
    if (path === root + '/git/blobs' && method === 'POST') {
      const value = base64Decode(body.content);
      const sha = await gitBlobSha(value);
      blobs.set(sha, value);
      return json({ sha }, 201);
    }
    if (path.startsWith(root + '/git/blobs/') && method === 'GET') {
      const sha = path.slice(root.length + '/git/blobs/'.length);
      if (!blobs.has(sha)) return json({ message: 'Not Found' }, 404);
      return json({ sha, content: base64Encode(blobs.get(sha)), encoding: 'base64' });
    }
    if (path === root + '/git/trees' && method === 'POST') {
      state.changed = body.tree.map(file => ({ path: file.path, sha: file.sha }));
      return json({ sha: state.nextTree }, 201);
    }
    if (path === root + '/git/commits' && method === 'POST')
      return json({ sha: state.head }, 201);
    if (path === root + '/git/refs' && method === 'POST') {
      state.branch = body.ref.replace(/^refs\/heads\//, '');
      return json({ ref: body.ref, object: { sha: state.head } }, 201);
    }
    if (path.startsWith(root + '/git/ref/heads/') && method === 'GET') {
      const branch = path.slice((root + '/git/ref/heads/').length);
      if (state.branch !== branch) return json({ message: 'Not Found' }, 404);
      return json({ ref: 'refs/heads/' + branch, object: { sha: state.head } });
    }
    if (path === root + '/commits/' + state.head) return json({
      sha: state.head,
      parents: [{ sha: state.base }],
      files: state.changed.map(file => ({
        filename: file.path, status: 'added', sha: file.sha
      }))
    });
    if (path === root + '/pulls' && method === 'GET') {
      const listed = state.pulls.map(pull => ({
        ...pull,
        merged: state.merged,
        merged_at: state.merged ? '2026-12-09T00:00:00Z' : null
      }));
      return json(listed);
    }
    if (path === root + '/pulls' && method === 'POST') {
      const pull = {
        number: 7,
        state: 'open',
        html_url: 'https://github.com/' + LOGIN + '/' + REPOSITORY + '/pull/7',
        head: { ref: body.head, sha: state.head, repo: { id: REPOSITORY_ID } },
        base: { ref: 'main', sha: state.base },
        merged: false,
        merged_at: null,
        merge_commit_sha: null
      };
      state.pulls.push(pull);
      return json(pull, 201);
    }
    if (path === root + '/pulls/7' && method === 'GET') {
      const pull = state.pulls[0];
      if (!pull) return json({ message: 'Not Found' }, 404);
      return json({
        ...pull,
        merged: state.merged,
        merged_at: state.merged ? '2026-12-09T00:00:00Z' : null,
        merge_commit_sha: state.merged ? '7'.repeat(40) : null
      });
    }
    if (path === root + '/pulls/7/merge' && method === 'PUT') {
      state.merged = true;
      return json({ merged: true, sha: '7'.repeat(40) });
    }
    throw new Error('unmocked GitHub request: ' + method + ' ' + path);
  };
  // The shipped publisher does not return the head commit; the adapter reads
  // the exact PR/commit/blobs back from GitHub instead of trusting this value.
  const publisher = async (input, options) => {
    const { publishSiteFiles } = await import('../../pipeline/publish-site-files.mjs');
    const out = await publishSiteFiles(input, { ...options, fetchFn: options?.fetchFn ?? fetchFn });
    return { ...out, headSha: state.merged ? '7'.repeat(40) : state.head };
  };
  return { state, fetchFn, publisher, files, blobs };
}

/** A real loopback HTTP server that serves reviewed files and redirects. */
export async function startPublicationServer({ files = [], redirects = [] }) {
  const { createServer } = await import('node:http');
  const byPath = new Map(files.map(file => [
    '/' + file.path.replace(/^public\//, ''), file.content
  ]));
  const rules = new Map(redirects.map(rule => [rule.from, rule.to]));
  const requests = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    requests.push(url.pathname);
    if (rules.has(url.pathname)) {
      response.writeHead(301, { location: rules.get(url.pathname) });
      response.end();
      return;
    }
    if (byPath.has(url.pathname)) {
      response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      response.end(byPath.get(url.pathname));
      return;
    }
    response.writeHead(404);
    response.end('not found');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    origin: 'http://127.0.0.1:' + port,
    requests,
    close: () => new Promise(resolve => server.close(resolve))
  };
}
