import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { accountId, connectTenant, harness, origin, originalFetch } from './worker-test-support.mjs';
import { provisionGithubAssistant } from './assistant-bootstrap.mjs';
import { toolkitAssistantCta } from './assistant-setup.mjs';

const SHA = 'a'.repeat(40), D1 = '22222222-2222-2222-2222-222222222222', ID = '11111111-1111-4111-8111-111111111111';
const SOURCE = '/* manifest_context_invalid CUSTOMER_MANIFEST_SETUP assistant_owner_sessions */'.padEnd(10_001, ' ');
const DIGEST = createHash('sha256').update(SOURCE).digest('hex');
const job = { id: ID, site_slug: 'site', repository_id: 99, github_user_id: 42, github_login: 'tester', cloudflare_account_id: accountId };

/** A small in-memory Cloudflare + GitHub account. */
function accounts({ subdomain = 'acct', worker = null, fail = null } = {}) {
  const state = { subdomain, worker, repo: null, d1: null, sql: [], uploads: [], writes: [], fail };
  const ok = result => Response.json({ success: true, result });
  const fetchFn = async (url, init = {}) => {
    const path = String(url).replace('https://api.cloudflare.com/client/v4/accounts/' + accountId, ''), method = init.method || 'GET';
    if (method !== 'GET' && !/oauth/.test(path)) state.writes.push(method + ' ' + path);
    if (state.fail?.(method, path)) return Response.json({ success: false }, { status: 500 });
    if (path === 'https://api.github.com/repos/tester/esp-site') return Response.json({ id: 99, owner: { id: 42 }, private: true, full_name: 'tester/esp-site' });
    if (path === 'https://api.github.com/repos/tester/site-assistant') return state.repo ? Response.json(state.repo) : new Response(null, { status: 404 });
    if (path === 'https://api.github.com/user/repos') return Response.json(state.repo = { private: true, full_name: 'tester/site-assistant' }, { status: 201 });
    if (path === '/workers/subdomain' && method === 'GET') return state.subdomain ? ok({ subdomain: state.subdomain }) : Response.json({ success: false, errors: [{ code: 10007 }] }, { status: 404 });
    if (path === '/workers/subdomain') return ok({ subdomain: state.subdomain = JSON.parse(init.body).subdomain });
    if (path.startsWith('/d1/database?')) return ok(state.d1 ? [state.d1] : []);
    if (path === '/d1/database') return ok(state.d1 = { uuid: D1, name: JSON.parse(init.body).name });
    if (path === '/d1/database/' + D1 + '/query') { state.sql.push(JSON.parse(init.body).sql); return ok([{ success: true }]); }
    if (path.endsWith('/assets-upload-session')) return ok({ jwt: 'assets', buckets: [] });
    if (path.endsWith('/subdomain')) return ok({ enabled: true });
    if (path.endsWith('/settings')) { state.reads = (state.reads || 0) + 1; state.onRead?.(state.reads); return state.worker ? ok({ bindings: state.worker }) : new Response('{}', { status: 404 }); }
    if (path === '/workers/scripts/lo-assistant-site' && method === 'PUT') {
      const metadata = JSON.parse(await init.body.get('metadata').text());
      const kek = metadata.bindings.find(b => b.name === 'KEK') || state.worker?.find(b => b.name === 'KEK');
      state.uploads.push(metadata);
      state.worker = [...metadata.bindings.filter(b => b.name !== 'KEK'), kek];
      return ok({ id: 'lo-assistant-site' });
    }
    if (path.endsWith('.workers.dev/healthz')) return new Response('ok', { status: state.health || 200 });
    return null;
  };
  return { state, fetchFn };
}
const run = (a, over = {}) => provisionGithubAssistant({
  accountId, job, cloudflareToken: 'cf', githubToken: 'gh', releaseSha: SHA, upstreamSha: SHA, bundleDigest: DIGEST, source: SOURCE,
  loadAssets: async () => [{ path: '/index.html', text: 'x', contentType: 'text/html' }], fetchFn: a.fetchFn, ...over
});

test('one run creates everything with GitHub sign-in and no Access settings', async () => {
  const a = accounts({ subdomain: null });
  const out = await run(a);
  assert.match(a.state.subdomain, /^tester-[a-f0-9]{8}$/, 'an account without a workers.dev address gets one');
  assert.equal(out.workerOrigin, 'https://lo-assistant-site.' + a.state.subdomain + '.workers.dev');
  assert.deepEqual(out.createdThisRun.map(r => r.id), ['assistant-repo', 'd1', 'worker']);
  const upload = a.state.uploads[0], names = upload.bindings.map(b => b.name);
  assert.equal(upload.bindings.find(b => b.name === 'OWNER_AUTH').text, 'github');
  assert.equal(upload.bindings.find(b => b.name === 'OWNER_GITHUB_ID').text, '42');
  assert.match(upload.bindings.find(b => b.name === 'KEK').text, /^[a-f0-9]{64}$/);
  assert.ok(!names.some(n => /^ACCESS_|^OWNER_SUB$|^GH_/.test(n)));
  assert.equal(upload.observability.enabled, false, 'one-time codes are never logged');
  assert.doesNotMatch(JSON.stringify(out), new RegExp(upload.bindings.find(b => b.name === 'KEK').text));
  assert.match(a.state.sql[0], /assistant_owner_sessions/);
});

test('a repeat keeps the KEK and sign-in records; a foreign Worker is never touched', async () => {
  const a = accounts();
  await run(a);
  const kek = a.state.worker.find(b => b.name === 'KEK').text;
  const again = await run(a);
  assert.deepEqual(again.createdThisRun, []);
  assert.equal(a.state.worker.find(b => b.name === 'KEK').text, kek);
  assert.deepEqual(a.state.uploads[1].keep_bindings, ['secret_text']);
  assert.match(a.state.sql[0], /DELETE FROM/); assert.doesNotMatch(a.state.sql[1], /DELETE FROM/);

  const access = accounts({ worker: [{ type: 'plain_text', name: 'ACCESS_AUD', text: 'x' }, { type: 'secret_text', name: 'KEK' }] });
  await assert.rejects(run(access), /assistant_worker_conflict/);
  assert.deepEqual(access.state.writes, [], 'an Access-based assistant is left exactly as it is');
});

test('overlapping runs keep the first key, set up again clears only sign-in records, and a slow address is not a failure', async () => {
  const race = accounts(), other = [{ type: 'secret_text', name: 'KEK' }];
  race.state.onRead = n => { if (n === 2) race.state.worker = other; };
  await assert.rejects(run(race), /interrupted/);
  assert.equal(race.state.worker, other);

  const a = accounts();
  assert.equal((await run(a)).reachable, true);
  const kek = a.state.worker.find(b => b.name === 'KEK').text;
  a.state.health = 410;
  assert.equal((await run(a, { reset: true })).reachable, false);
  assert.match(a.state.sql.at(-1), /DELETE FROM assistant_manifest_setup; DELETE FROM assistant_owner_sessions;/);
  assert.doesNotMatch(a.state.sql.at(-1), /DELETE FROM onboarding_imported/);
  assert.equal(a.state.worker.find(b => b.name === 'KEK').text, kek);

  const broken = accounts({ fail: (method, path) => path.endsWith('/settings') });
  await assert.rejects(run(broken), /cloudflare_api_500/);
  assert.deepEqual(broken.state.writes, [], 'an unreadable Worker is not treated as absent');
});

test('nothing is created from an unreviewed bundle or for another owner, account or repository', async () => {
  for (const over of [{ bundleDigest: 'b'.repeat(64) }, { upstreamSha: 'b'.repeat(40) }, { accountId: 'f'.repeat(32) },
    { job: { ...job, repository_id: 98 } }, { job: { ...job, github_user_id: 43 } },
    { source: SOURCE.replace('assistant_owner_sessions', ''), bundleDigest: createHash('sha256').update(SOURCE.replace('assistant_owner_sessions', '')).digest('hex') }]) {
    const a = accounts();
    await assert.rejects(run(a, over), /not_approved|input_invalid|website_unverified/);
    assert.deepEqual(a.state.writes, []);
  }
});

async function live(a, flags = {}) {
  const h = harness();
  h.sqlite.exec("ALTER TABLE onboarding_assistant_bootstrap ADD COLUMN manifest_handoff TEXT NOT NULL DEFAULT 'none'");
  const asked = [];
  globalThis.fetch = async (url, init = {}) => {
    if (url === 'https://dash.cloudflare.com/oauth2/token' && h.assistantScope) return Response.json({ access_token: 'cf_assistant', token_type: 'bearer', expires_in: 3600, refresh_token: 'cf_keep_me_not', scope: h.assistantScope });
    return await a.fetchFn(url, init) || await h.fetchFn(url, init);
  };
  Object.assign(h.env, { OPTION_ASSISTANT_BOOTSTRAP_ENABLED: 'true', OPTION_ASSISTANT_GITHUB_SIGNIN_ENABLED: 'true', CF_SCOPES: 'page.read page.write', CF_ASSISTANT_SCOPES: 'd1.write workers-scripts.admin ai.write',
    OPTION_ASSISTANT_ACCESS_DISCOVERY_ENABLED: 'true', OPTION_ASSISTANT_ACCESS_AUTOMATION_ENABLED: 'true', CF_ASSISTANT_ACCESS_WRITE_SCOPE: 'access.write', CF_ASSISTANT_IDENTITY_READ_SCOPE: 'user-details.read', ...flags });
  const { cookie } = await connectTenant(h);
  const time = Math.floor(Date.now() / 1000);
  h.sqlite.prepare(`INSERT INTO onboarding_launch_jobs (id, github_user_id, github_login, cloudflare_account_id, customer_name, site_slug, plan_json,
    approved_html, approval_digest, status, approved_at, updated_at, expires_at, next_attempt_at, repository_id, production_branch, expected_commit_sha, pages_project_id, provisioned_at)
    VALUES (?,42,'tester',?,'Ada','site','{}','<p>x</p>',?,'live',?,?,?,?,99,'main',?,'proj',?)`).run(ID, accountId, 'b'.repeat(64), time, time, time + 86400, time, 'c'.repeat(40), time);
  const row = () => h.sqlite.prepare('SELECT * FROM onboarding_assistant_bootstrap').get();
  const session = () => h.sqlite.prepare('SELECT * FROM onboarding_sessions').get();
  const page = async () => (await h.request('/assistant-setup?id=' + ID, { cookie })).text();
  const post = async (body = {}) => {
    const csrf = /name="csrf" value="([^"]+)"/.exec(await page())?.[1] || h.lastCsrf;
    h.lastCsrf = csrf;
    return h.request('/assistant-setup/add', { method: 'POST', cookie, headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ csrf, id: ID, ...body }).toString() });
  };
  const allow = async () => {
    const start = await h.request('/connect/cloudflare?purpose=assistant&job=' + ID, { cookie });
    const to = new URL(start.headers.get('location'));
    h.assistantScope = to.searchParams.get('scope');
    asked.push(h.assistantScope.split(' '));
    const jobCookie = start.headers.getSetCookie().find(c => c.startsWith('__Host-esp_asst_job=')).split(';')[0];
    return h.request('/oauth/cloudflare/callback?code=valid&state=' + to.searchParams.get('state'), { cookie: cookie + '; ' + jobCookie });
  };
  return { h, cookie, row, session, page, post, allow, asked, run: () => h.request('/assistant-setup/run?id=' + ID, { cookie }) };
}

test('approval, Cloudflare, then the run: two presses and the owner lands on their own Worker', async () => {
  const a = accounts();
  try {
    const s = await live(a);
    const first = await s.page();
    assert.match(first, /Add private assistant/);
    assert.match(first, /lo-assistant-site/);
    assert.equal(s.row(), undefined, 'looking creates nothing');
    const added = await s.post();
    assert.equal(added.status, 200, 'not a redirect: form-action would stop the hop to Cloudflare');
    assert.equal(added.headers.get('refresh'), '0;url=/connect/cloudflare?purpose=assistant&job=' + ID);
    assert.equal(s.row().step, 'cf_grant');
    assert.deepEqual(a.state.writes, [], 'nothing is created before Cloudflare is allowed');
    assert.equal((await s.run()).headers.get('location'), '/assistant-setup?id=' + ID, 'the run refuses without the grant');
    assert.deepEqual(a.state.writes, []);

    assert.equal((await s.allow()).headers.get('location'), '/assistant-setup?id=' + ID);
    assert.ok(s.asked[0].includes('workers-scripts.admin'));
    assert.ok(!s.asked[0].some(x => /^access|user-details/.test(x)), 'no Access or identity permission is asked for');
    assert.equal(s.session().cloudflare_refresh_token_ct, null, 'no lasting Cloudflare credential');
    assert.ok(s.session().cloudflare_token_expires_at <= Math.floor(Date.now() / 1000) + 901);
    const waiting = await s.h.request('/assistant-setup?id=' + ID, { cookie: s.cookie });
    assert.equal(waiting.headers.get('refresh'), '0;url=/assistant-setup/run?id=' + ID);

    // The shipped bundle predates GitHub sign-in, so the real gate must refuse it.
    Object.assign(s.h.env, { ASSISTANT_UPSTREAM_SHA: SHA, ASSISTANT_MANIFEST_RELEASE_SHA: SHA, ASSISTANT_MANIFEST_BUNDLE_SHA256: DIGEST });
    assert.equal((await s.run()).headers.get('location'), '/assistant-setup?id=' + ID);
    assert.equal(s.row().error_code, 'assistant_release_not_approved');
    assert.deepEqual(a.state.writes, []);
    assert.match(await s.page(), /not approved for release yet[\s\S]*Try again/);
  } finally { globalThis.fetch = originalFetch; }
});

test('the run is claimed once, saves only receipts and then shows one link', async () => {
  const { createAssistantSetupRoutes } = await import('./assistant-setup.mjs');
  const { createAssistantBootstrapStore } = await import('./assistant-bootstrap-store.mjs');
  const a = accounts();
  try {
    const s = await live(a);
    const now = () => Math.floor(Date.now() / 1000);
    let calls = 0, outcome = async () => { throw Error('cloudflare_api_500'); };
    const fail = (message, status = 400) => new Response(message, { status });
    const routes = createAssistantSetupRoutes({
      view: (title, body) => new Response(title + body), fail, escape: x => String(x), button: () => '', assertCsrf: () => {}, now,
      formData: async r => new URLSearchParams(await r.text()), redirect: to => new Response(null, { status: 303, headers: { location: to } }),
      readOwnedJob: async () => ({ ...job, status: 'live' }), freshToken: async ({ provider }) => provider, provisionGithub: async args => { calls++; return outcome(args); }
    });
    const current = { github_user_id: 42, cloudflare_account_id: accountId, cloudflare_assistant_grant: 1, cloudflare_token_expires_at: now() + 800, csrf: 'c' };
    const store = createAssistantBootstrapStore(s.h.env, current);
    const add = () => routes.github.add(new Request(origin, { method: 'POST', body: new URLSearchParams({ id: ID }) }), s.h.env, current);
    const go = () => routes.github.run(s.h.env, current, new Request(origin + '/assistant-setup/run?id=' + ID));
    await add();
    await go();
    assert.equal((await store.read(ID)).step, 'failed');
    await go();
    assert.equal(calls, 1, 'a failed run needs the owner to press again');
    await add();
    outcome = async () => ({ assistantRepo: 'tester/site-assistant', workerName: 'lo-assistant-site', d1Id: D1, workerOrigin: 'https://lo-assistant-site.acct.workers.dev', createdThisRun: [{ id: 'worker', name: 'lo-assistant-site' }], reachable: true });
    const [one, two] = await Promise.all([go(), go()]);
    assert.equal(calls, 2, 'two tabs, one run');
    assert.ok([one, two].some(r => r.headers.get('location') === 'https://lo-assistant-site.acct.workers.dev/setup/github/start'));
    const saved = await store.read(ID);
    assert.equal(saved.step, 'ready');
    assert.deepEqual(saved.createdThisRun.map(r => r.id), ['owner_auth', 'worker']);
    const shown = await (await routes.page(s.h.env, current, new Request(origin + '/assistant-setup?id=' + ID))).text();
    assert.match(shown, /https:\/\/lo-assistant-site\.acct\.workers\.dev\//);
    const polled = await routes.page(s.h.env, current, new Request(origin + '/assistant-setup?waiting=1&id=' + ID));
    assert.equal(polled.headers.get('refresh'), '0;url=https://lo-assistant-site.acct.workers.dev/setup/github/start', 'a reloaded tab goes on to GitHub by itself');
    await add(); await go();
    assert.equal(calls, 2, 'a finished setup never runs again by itself');

    for (const old of ['create', 'access', 'deployApp', 'githubApp', 'install']) {
      const r = await routes[old](new Request(origin, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'id=' + ID }), s.h.env, current);
      assert.equal(r.status, 409, old);
    }
    let asked;
    outcome = async args => { asked = args.reset; return { assistantRepo: 'x', workerName: 'lo-assistant-site', d1Id: D1, workerOrigin: 'https://lo-assistant-site.acct.workers.dev', createdThisRun: [], reachable: false }; };
    await routes.github.add(new Request(origin, { method: 'POST', body: new URLSearchParams({ id: ID, again: '1' }) }), s.h.env, current);
    s.h.env.OPTION_ASSISTANT_GITHUB_SIGNIN_ENABLED = 'false';
    await go();
    assert.equal(calls, 2, 'switching the flag off stops a waiting run');
    s.h.env.OPTION_ASSISTANT_GITHUB_SIGNIN_ENABLED = 'true';
    const stale = (await store.read(ID)).runId;
    assert.equal((await go()).headers.get('location'), '/assistant-setup?id=' + ID, 'an address that is still starting shows the link');
    assert.equal(asked, true);
    assert.deepEqual((await store.read(ID)).createdThisRun.map(r => r.id), ['owner_auth', 'worker']);
    assert.equal(await store.advance(ID, { runId: stale, step: 'failed', errorCode: 'late' }), null);
    assert.equal((await store.read(ID)).step, 'ready', 'a late run cannot overwrite a newer result');

    // Reloading or leaving during the run: the work is kept alive, and the tab polls until it is done.
    await add(); await routes.github.add(new Request(origin, { method: 'POST', body: new URLSearchParams({ id: ID, again: '1' }) }), s.h.env, current);
    let finish; const made = await outcome({}), kept = [];
    outcome = () => new Promise(resolve => { finish = () => resolve(made); });
    const left = routes.github.run(s.h.env, current, new Request(origin + '/assistant-setup/run?id=' + ID), { waitUntil: p => kept.push(p) });
    while (!finish) await new Promise(resolve => setImmediate(resolve));
    assert.equal(kept.length, 1);
    const still = await routes.page(s.h.env, current, new Request(origin + '/assistant-setup?id=' + ID));
    assert.equal(still.headers.get('refresh'), '5;url=/assistant-setup?id=' + ID + '&waiting=1');
    finish(); await kept[0]; await left;
    assert.equal((await store.read(ID)).step, 'ready');
  } finally { globalThis.fetch = originalFetch; }
});

test('flag off changes nothing: existing assistants and the current flow stay', async () => {
  const a = accounts();
  try {
    const s = await live(a, { OPTION_ASSISTANT_GITHUB_SIGNIN_ENABLED: 'false' });
    assert.match(await s.page(), /consent_create/);
    assert.equal((await s.post()).status, 404);
    await s.allow();
    assert.ok(s.asked[0].includes('access.write'));
  } finally { globalThis.fetch = originalFetch; }
  const args = { jobId: ID, verified: true, escape: x => x, siteSlug: 'site', csrf: 'token' };
  assert.match(toolkitAssistantCta({ ...args, env: { OPTION_ASSISTANT_BOOTSTRAP_ENABLED: 'true' } }), /href="\/assistant-setup/);
  const on = { OPTION_ASSISTANT_BOOTSTRAP_ENABLED: 'true', OPTION_ASSISTANT_GITHUB_SIGNIN_ENABLED: 'true' };
  assert.match(toolkitAssistantCta({ ...args, env: on }), /action="\/assistant-setup\/add"[\s\S]*Add private assistant/);
  assert.equal(toolkitAssistantCta({ ...args, verified: false, env: on }), '');
});

test('a pilot list opens the new flow for the listed GitHub accounts only', async () => {
  const a = accounts();
  const off = { OPTION_ASSISTANT_GITHUB_SIGNIN_ENABLED: 'false' };
  try {
    const listed = await live(a, { ...off, ASSISTANT_GITHUB_SIGNIN_PILOT_IDS: '7, 42' });
    assert.match(await (await listed.h.request('/toolkit', { cookie: listed.cookie })).text(), /action="\/assistant-setup\/add"/);
    assert.match(await listed.page(), /Add private assistant/);
    assert.equal((await listed.post()).status, 200);
    await listed.allow();
    assert.ok(!listed.asked[0].some(x => /^access|user-details/.test(x)));
    const other = await live(a, { ...off, ASSISTANT_GITHUB_SIGNIN_PILOT_IDS: '421' });
    assert.match(await other.page(), /consent_create/);
    assert.equal((await other.post()).status, 404);
  } finally { globalThis.fetch = originalFetch; }
  const env = { OPTION_ASSISTANT_BOOTSTRAP_ENABLED: 'true', ASSISTANT_GITHUB_SIGNIN_PILOT_IDS: '42' };
  const args = { jobId: ID, verified: true, escape: x => x, siteSlug: 'site', csrf: 'token', env };
  assert.match(toolkitAssistantCta({ ...args, githubUserId: 42 }), /Add private assistant/);
  for (const githubUserId of [7, 4, null, undefined, '', '42,7', true])
    assert.match(toolkitAssistantCta({ ...args, githubUserId }), /Set up private assistant/, String(githubUserId));
  assert.equal(toolkitAssistantCta({ ...args, githubUserId: 42, env: { ...env, OPTION_ASSISTANT_BOOTSTRAP_ENABLED: 'false' } }), '');
});
