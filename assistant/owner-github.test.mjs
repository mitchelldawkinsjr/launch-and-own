// ADR-006: GitHub sign-in for the customer-owned assistant (mocks only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handle } from './worker.mjs';
import { githubOwnerTarget, SESSION_SECONDS } from './owner-github.mjs';
import { GITHUB_OWNER_SCHEMA } from './setup/customer-manifest.mjs';
import { bindApproval } from '../imported/approval.mjs';

const ORIGIN = 'https://lo-assistant-site.acct.workers.dev', OWNER = 7, REPO = 42;
const keys = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const permissions = { contents: 'write', pull_requests: 'write', metadata: 'read' };
const APP = { id: 9, slug: 'my-helper', name: 'My Helper', owner: { id: OWNER, login: 'ada' }, public: false, permissions, events: [],
  pem: keys.privateKey, client_id: 'Iv23liABCDEFGH', client_secret: 's'.repeat(40) };

function setup({ app = APP, userId = OWNER, install = {}, installed = true } = {}) {
  const sql = new DatabaseSync(':memory:');
  for (const m of ['0001_assistant', '0002_manifest_setup', '0003_github_owner']) sql.exec(readFileSync(new URL('./migrations/' + m + '.sql', import.meta.url), 'utf8'));
  const state = { app, userId, install, installed, lookup: 404 }, calls = [], jar = new Map(), clock = { t: Date.UTC(2027, 0, 1) };
  const env = {
    OWNER_AUTH: 'github', CUSTOMER_MANIFEST_SETUP: 'on', KEK: 'k'.repeat(64), ASSISTANT_ORIGIN: ORIGIN, UPSTREAM_SHA: 'a'.repeat(40),
    WEBSITE_OWNER: 'ada', WEBSITE_REPO: 'esp-site', WEBSITE_REPO_ID: String(REPO), OWNER_GITHUB_ID: String(OWNER), MANIFEST_APP_NAME: 'loa-site-42',
    DB: { prepare: q => ({ bind: (...a) => ({
      first: async () => sql.prepare(q).get(...a) || null,
      run: async () => ({ meta: { changes: Number(sql.prepare(q).run(...a).changes) } })
    }) }) }
  };
  const fetchFn = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', body: init.body, headers: init.headers });
    const path = String(url);
    if (path.includes('/conversions')) return Response.json(state.app, { status: 201 });
    if (path === 'https://github.com/login/oauth/access_token') return Response.json({ access_token: 'ghu_temp', token_type: 'bearer' });
    if (path === 'https://api.github.com/user') return Response.json({ id: state.userId });
    if (path === 'https://api.github.com/app') return Response.json(state.app);
    if (path === 'https://api.github.com/apps/my-helper') return new Response(null, { status: state.lookup });
    if (path.endsWith('/token') && init.method === 'DELETE') return new Response(null, { status: 204 });
    if (path.endsWith('/installation')) return state.installed ? Response.json({ id: 99, app_id: 9, account: { id: OWNER }, repository_selection: 'selected', permissions, ...state.install }) : new Response(null, { status: 404 });
    if (path.endsWith('/access_tokens')) return Response.json({ token: 'ghs_x', permissions: { metadata: 'read' } }, { status: 201 });
    if (path.includes('/installation/repositories')) return Response.json({ total_count: 1, repositories: [{ id: REPO }] });
    return new Response('unexpected', { status: 599 });
  };
  const go = async (path, { method = 'GET', form, origin, cookies = jar } = {}) => {
    const response = await handle(new Request(new URL(path, ORIGIN), { method, redirect: 'manual', body: form ? new URLSearchParams(form) : undefined,
      headers: { ...(cookies.size ? { cookie: [...cookies].map(c => c.join('=')).join('; ') } : {}), ...(origin ? { origin } : {}) } }), env, { fetchFn, now: () => clock.t });
    for (const c of response.headers.getSetCookie()) {
      assert.match(c, /^__Host-[\w]+=[^;]*; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=\d+$/);
      const [name, value] = c.split(';')[0].split('=');
      if (/Max-Age=0$/.test(c)) cookies.delete(name); else cookies.set(name, value);
    }
    return response;
  };
  return { env, sql, state, calls, jar, clock, go };
}
const manifestState = html => /state=([a-f0-9]{64})/.exec(html)[1];
async function createApp(s) {
  const start = await s.go('/setup/github/start');
  return s.go('/setup/github/callback?code=validcode1&state=' + manifestState(await start.text()));
}
async function signIn(s, from = '/auth/github/callback?code=installcode&installation_id=99&setup_action=install') {
  const again = await s.go(from);
  const login = again.headers.get('location') === '/auth/github/login' ? await s.go('/auth/github/login') : again;
  const state = new URL(login.headers.get('location')).searchParams.get('state');
  return s.go('/auth/github/callback?code=logincode1&state=' + state);
}

test('the whole GitHub half is two GitHub presses: create, then install', async () => {
  const s = setup();
  const start = await s.go('/setup/github/start');
  const html = await start.text();
  const manifest = JSON.parse(/name="manifest" value="([^"]+)"/.exec(html)[1].replace(/&quot;/g, '"'));
  assert.equal(manifest.public, false);
  assert.equal(manifest.request_oauth_on_install, true);
  assert.deepEqual(manifest.callback_urls, [ORIGIN + '/auth/github/callback']);
  assert.deepEqual(manifest.default_permissions, permissions);
  // The one inline script submits the form and is allowed by its exact hash only.
  const script = /<script>(.*?)<\/script>/.exec(html)[1];
  assert.ok(start.headers.get('content-security-policy').includes("script-src 'sha256-" + createHash('sha256').update(script).digest('base64') + "'"));
  assert.match(start.headers.get('content-security-policy'), /form-action https:\/\/github\.com;/);

  const created = await s.go('/setup/github/callback?code=validcode1&state=' + manifestState(html));
  assert.equal(created.status, 303);
  assert.equal(created.headers.get('location'), 'https://github.com/apps/my-helper/installations/new/permissions?suggested_target_id=7&repository_ids[]=42');
  const done = await signIn(s);
  assert.equal(done.headers.get('location'), '/');
  assert.equal(s.sql.prepare('SELECT status FROM assistant_manifest_setup').get().status, 'installed');
  const status = await (await s.go('/status')).json();
  assert.equal(status.signIn, 'github');
  assert.equal(status.github, 'configured');

  // Nothing readable is stored, and the code that came with the install was never exchanged.
  const stored = JSON.stringify([s.sql.prepare('SELECT * FROM assistant_manifest_setup').all(), s.sql.prepare('SELECT * FROM assistant_owner_sessions').all()]);
  assert.doesNotMatch(stored, /PRIVATE KEY|ssssssss|ghu_temp/);
  assert.ok(!stored.includes(s.jar.get('__Host-loa_session')));
  assert.ok(!s.calls.some(c => String(c.body).includes('installcode')));
  const login = s.calls.find(c => c.url.endsWith('/access_token'));
  assert.match(login.body, /code_verifier=[a-f0-9]{64}/);
  assert.ok(s.calls.some(c => c.method === 'DELETE' && c.url.endsWith('/applications/Iv23liABCDEFGH/token')), 'user token revoked');
});

test('strangers get no session, no site data and no database read', async () => {
  const s = setup({ userId: 8 });
  await createApp(s);
  const denied = await signIn(s);
  assert.equal(denied.status, 403);
  assert.equal(s.jar.has('__Host-loa_session'), false);
  assert.ok(s.calls.some(c => c.method === 'DELETE' && c.url.endsWith('/token')), 'their token is revoked too');
  const empty = new Map();
  const prepare = s.env.DB.prepare;
  s.env.DB.prepare = () => { throw Error('no database read expected'); };
  for (const path of ['/status', '/files', '/review', '/live/index.html', '/site-editor/index.html', '/signout'])
    assert.equal((await s.go(path, { cookies: empty })).status, 401, path);
  for (const path of ['/approve', '/preview', '/visual-preview', '/self-check', '/setup/github/verify'])
    assert.equal((await s.go(path, { method: 'POST', form: { csrf: 'x' }, cookies: empty })).status, 401, path);
  s.env.DB.prepare = prepare;
  assert.equal((await s.go('/status', { cookies: new Map([['__Host-loa_session', 'f'.repeat(64)]]) })).status, 401, 'guessed session');
});

test('an App that is not privately owned by the exact owner is never stored', async () => {
  for (const app of [{ ...APP, owner: { id: 8, login: 'mallory' } }, { ...APP, public: true }, { ...APP, permissions: { ...permissions, administration: 'write' } }, { ...APP, client_secret: undefined }]) {
    const s = setup({ app });
    const response = await createApp(s);
    assert.equal(response.status, 400);
    assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM assistant_manifest_setup').get().n, 0, 'a failed attempt does not lock the owner out');
    s.state.app = APP;
    assert.equal((await createApp(s)).status, 303);
  }
});

test('setup and sign-in callbacks need the same browser, exact state and a live flow', async () => {
  const s = setup();
  const state = manifestState(await (await s.go('/setup/github/start')).text());
  assert.equal((await s.go('/setup/github/callback?code=validcode1&state=' + state, { cookies: new Map() })).status, 400);
  assert.equal(s.calls.length, 0, 'no code exchanged');
  const second = manifestState(await (await s.go('/setup/github/start')).text());
  assert.notEqual(second, state);
  s.clock.t += 3601_000;
  assert.equal((await s.go('/setup/github/callback?code=validcode1&state=' + second)).status, 400);
  assert.equal((await createApp(s)).status, 303);
  const login = await s.go('/auth/github/login');
  assert.equal((await s.go('/auth/github/callback?code=logincode1&state=' + 'b'.repeat(64))).status, 400);
  const good = new URL(login.headers.get('location')).searchParams.get('state');
  assert.equal((await s.go('/auth/github/callback?code=logincode1&state=' + good)).status, 400, 'flow cookie is single use');
  assert.ok(!s.calls.some(c => c.url.endsWith('/access_token')));
});

test('a wrong repository choice is explained to the signed-in owner and fixed without starting over', async () => {
  const s = setup({ install: { repository_selection: 'all' } });
  await createApp(s);
  assert.equal((await signIn(s)).headers.get('location'), '/');
  const home = await (await s.go('/')).text();
  assert.match(home, /Only select repositories/);
  assert.equal((await s.go('/files')).status, 409, 'no editor before the install is exact');
  const csrf = /name="csrf" value="([a-f0-9]{64})"/.exec(home)[1];
  assert.equal((await s.go('/setup/github/verify', { method: 'POST', form: { csrf: 'bad' }, origin: ORIGIN })).status, 403);
  assert.equal((await s.go('/setup/github/verify', { method: 'POST', form: { csrf }, origin: 'https://evil.example' })).status, 403);
  assert.equal((await s.go('/setup/github/verify', { method: 'POST', form: { csrf }, origin: ORIGIN })).status, 409);
  s.state.install = {};
  assert.equal((await s.go('/setup/github/verify', { method: 'POST', form: { csrf }, origin: ORIGIN })).status, 303);
  assert.equal((await s.go('/status')).status, 200);
});

test('sessions end after 24 hours and on sign-out, and the form token belongs to one session', async () => {
  const s = setup();
  await createApp(s); await signIn(s);
  const first = (await (await s.go('/status')).json()).csrf;
  s.clock.t += (SESSION_SECONDS + 1) * 1000;
  assert.equal((await s.go('/status')).status, 401);
  assert.equal((await s.go('/')).headers.get('location'), '/auth/github/login');
  await signIn(s, '/auth/github/login');
  const second = (await (await s.go('/status')).json()).csrf;
  assert.notEqual(first, second);
  const old = new Map(s.jar);
  assert.equal((await s.go('/signout')).status, 200);
  assert.equal((await s.go('/signout', { method: 'POST', form: { csrf: second }, origin: ORIGIN })).status, 200);
  assert.equal((await s.go('/status', { cookies: old })).status, 401, 'a copied cookie stops working too');
});

test('mixed, partial or unknown sign-in settings stay closed', async () => {
  for (const change of [{ OWNER_AUTH: 'none' }, { OWNER_AUTH: '' }, { KEK: 'short' }, { OWNER_GITHUB_ID: '0' }, { ACCESS_AUD: 'a'.repeat(64) }, { GH_APP_PRIVATE_KEY: 'x' }, { CUSTOMER_MANIFEST_SETUP: undefined }]) {
    const s = setup();
    Object.assign(s.env, change);
    assert.equal(githubOwnerTarget(s.env), null);
    for (const path of ['/', '/status', '/setup/github/start', '/auth/github/login']) assert.equal((await s.go(path)).status, 503, JSON.stringify(change) + path);
  }
});

test('GitHub\'s real reply without a visibility field works, even when the anonymous lookup is rate limited', async () => {
  const { public: _, ...documented } = APP;
  for (const [status, expected] of [[404, 303], [403, 303], [429, 303], [200, 400]]) {
    const s = setup({ app: documented });
    s.state.lookup = status;
    assert.equal((await createApp(s)).status, expected, 'lookup ' + status);
  }
});

test('a stranger cannot replace or remove an App that setup already stored', async () => {
  const s = setup();
  await createApp(s);
  const before = JSON.stringify(s.sql.prepare('SELECT * FROM assistant_manifest_setup').all()), calls = s.calls.length;
  const empty = new Map();
  assert.equal((await s.go('/setup/github/start', { cookies: empty })).headers.get('location'), '/');
  assert.equal((await s.go('/setup/github/callback?code=validcode1&state=' + 'a'.repeat(64), { cookies: empty })).headers.get('location'), '/');
  assert.equal(s.calls.length, calls, 'and causes no call with the App key');
  assert.equal(JSON.stringify(s.sql.prepare('SELECT * FROM assistant_manifest_setup').all()), before);
});

test('approvals accept a GitHub owner only when it is the repository owner; schema matches the migration', async () => {
  const base = { explicitlyApproved: false, githubUserId: OWNER };
  await assert.rejects(bindApproval({ ...base, owner: { provider: 'github', id: '8' } }), e => e.code === 'approval-owner-mismatch');
  await assert.rejects(bindApproval({ ...base, owner: { provider: 'github', id: '7' } }), e => e.code === 'approval-required');
  const migration = readFileSync(new URL('./migrations/0003_github_owner.sql', import.meta.url), 'utf8').replace(/^--.*\n/, '').trim();
  assert.equal(GITHUB_OWNER_SCHEMA, migration);
});
