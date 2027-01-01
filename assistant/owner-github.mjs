// "Sign in with GitHub" for the customer-owned assistant (ADR-006). Runs only in the customer's Worker.
// The private GitHub App that edits the site also proves who the owner is, so no Cloudflare Access app is needed.
// Fail closed: nothing but this module's own routes answers before a session for the exact numeric GitHub owner.
// Launch & Own never sees the App key, the client secret, a code, a user token or a session.
import { openTicket, sealTicket } from './edit-flow.mjs';
import {
  appResponseMatches, buildCustomerManifest, customerManifestStore, finishCustomerManifest, manifestTargetHash,
  readCustomerManifest, sealCustomerApp, verifyManifestVisibility
} from './setup/customer-manifest.mjs';

export const SESSION_SECONDS = 86_400; // same 24 hours as the Access policy it replaces
const SETUP_SECONDS = 3600, LOGIN_SECONDS = 600;
const SESSION = '__Host-loa_session', SETUP = '__Host-loa_setup', LOGIN = '__Host-loa_login';
const HEX64 = /^[a-f0-9]{64}$/, CODE = /^[\w-]{8,200}$/;
const AUTO_SUBMIT = 'document.forms[0].submit()';
const enc = new TextEncoder();

const hex = bytes => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha256 = async text => hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const base64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const escape = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length &&
  [...a].reduce((d, c, i) => d | (c.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0;
const setCookie = (name, value, maxAge) => `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
const readCookie = (request, name) => (request.headers.get('cookie') || '').split(';').map(c => c.trim())
  .find(c => c.startsWith(name + '='))?.slice(name.length + 1) || null;
const ghHeaders = authorization => ({
  accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'launch-and-own-assistant',
  ...(authorization ? { authorization } : {})
});

const BASE = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY' };
function respond(body, { status = 200, cookies = [], csp = "form-action 'self'", headers = {} } = {}) {
  const out = new Headers({ ...BASE, 'content-type': 'text/html; charset=utf-8',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; " + csp, ...headers });
  for (const c of cookies) out.append('set-cookie', c);
  return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>Your website assistant</title>' +
    '<style>body{font:16px/1.5 system-ui,sans-serif;max-width:34rem;margin:12vh auto;padding:0 20px;color:#14253c}' +
    'a.b,button{display:inline-block;font:inherit;font-weight:700;padding:10px 18px;border:0;border-radius:8px;background:#2457b8;color:#fff;text-decoration:none;cursor:pointer}</style>' +
    '</head><body><main>' + body + '</main></body></html>', { status, headers: out });
}
function redirect(location, cookies = []) {
  const headers = new Headers({ ...BASE, location });
  for (const c of cookies) headers.append('set-cookie', c);
  return new Response(null, { status: 303, headers });
}

/** Every value below is written by setup. A half-configured or mixed (Access + GitHub) Worker must not start. */
export function githubOwnerTarget(env) {
  const ownerId = Number(env.OWNER_GITHUB_ID), repoId = Number(env.WEBSITE_REPO_ID);
  if (env.OWNER_AUTH !== 'github' || env.CUSTOMER_MANIFEST_SETUP !== 'on' || !env.DB ||
      typeof env.KEK !== 'string' || env.KEK.length < 32 ||
      ['ACCESS_TEAM_DOMAIN', 'ACCESS_AUD', 'OWNER_SUB', 'GH_APP_ID', 'GH_INSTALLATION_ID', 'GH_APP_PRIVATE_KEY'].some(k => env[k])) return null;
  const target = { appName: env.MANIFEST_APP_NAME, ownerLogin: env.WEBSITE_OWNER, ownerId, repoName: env.WEBSITE_REPO, repoId,
    ownerSub: 'github:' + ownerId, origin: env.ASSISTANT_ORIGIN, upstreamSha: env.UPSTREAM_SHA };
  try { buildCustomerManifest(target); } catch { return null; }
  return target;
}

// suggested_target_id + repository_ids[] preselect the one website repository on GitHub's install page.
export const installUrl = (app, target) => 'https://github.com/apps/' + encodeURIComponent(app.slug) +
  '/installations/new/permissions?suggested_target_id=' + target.ownerId + '&repository_ids[]=' + target.repoId;

async function startSetup(env, target, now) {
  const state = random();
  const cookie = await sealTicket(env, 'gh_setup', target.ownerSub, { state }, now, SETUP_SECONDS);
  const script = base64(await crypto.subtle.digest('SHA-256', enc.encode(AUTO_SUBMIT)));
  return respond('<h1>Connect GitHub</h1><p>Taking you to GitHub to create your private GitHub App.</p>' +
    '<form method="post" action="https://github.com/settings/apps/new?state=' + state + '"><input type="hidden" name="manifest" value="' +
    escape(JSON.stringify(buildCustomerManifest(target, { ownerSignIn: true }))) + '"><button>Continue on GitHub</button></form><script>' + AUTO_SUBMIT + '</script>', {
    cookies: [setCookie(SETUP, cookie, SETUP_SECONDS)],
    csp: "form-action https://github.com; script-src 'sha256-" + script + "'"
  });
}

/** Exchange the one-time manifest code. Only a private App owned by the exact GitHub owner is ever stored. */
async function createApp({ env, target, code, fetchFn }) {
  const response = await fetchFn('https://api.github.com/app-manifests/' + code + '/conversions', { method: 'POST', redirect: 'manual', headers: ghHeaders() });
  if (response.status !== 201) throw Error('exchange_failed');
  const app = await response.json();
  // The owner may edit the App's name on GitHub, so the name is not part of its identity here.
  const expected = { ...target, appName: app?.name };
  if (!appResponseMatches(app, expected)) throw Error('app_mismatch');
  await verifyManifestVisibility(app, expected, fetchFn, { ownerSignIn: true });
  const sealed = await sealCustomerApp(target, env.KEK, app, { ownerSignIn: true });
  const saved = await env.DB.prepare(`INSERT INTO assistant_manifest_setup (id,state_hash,target_hash,expires_at,status,sealed_json)
    VALUES (1,'',?,0,'created',?) ON CONFLICT(id) DO NOTHING`).bind(await manifestTargetHash(target), JSON.stringify(sealed)).run();
  if (saved?.meta?.changes !== 1) throw Error('save_failed');
  return app;
}

async function startLogin(env, target, app, now) {
  const state = random(), verifier = random();
  const cookie = await sealTicket(env, 'gh_login', target.ownerSub, { state, verifier }, now, LOGIN_SECONDS);
  const url = new URL('https://github.com/login/oauth/authorize');
  url.search = new URLSearchParams({
    client_id: app.clientId, redirect_uri: target.origin + '/auth/github/callback', state, allow_signup: 'false', login: target.ownerLogin,
    code_challenge: base64(await crypto.subtle.digest('SHA-256', enc.encode(verifier))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
    code_challenge_method: 'S256'
  }).toString();
  return redirect(url.href, [setCookie(LOGIN, cookie, LOGIN_SECONDS)]);
}

/** Who is this? Reads only the numeric id, then revokes the user token at once; it is never stored. */
async function githubUserId({ app, target, code, verifier, fetchFn }) {
  const response = await fetchFn('https://github.com/login/oauth/access_token', {
    method: 'POST', redirect: 'manual', headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: app.clientId, client_secret: app.clientSecret, code, redirect_uri: target.origin + '/auth/github/callback', code_verifier: verifier }).toString()
  });
  const grant = response.ok ? await response.json().catch(() => null) : null;
  if (typeof grant?.access_token !== 'string' || !grant.access_token) return null;
  try {
    const me = await fetchFn('https://api.github.com/user', { method: 'GET', redirect: 'manual', headers: ghHeaders('Bearer ' + grant.access_token) });
    const user = me.ok ? await me.json().catch(() => null) : null;
    return Number.isSafeInteger(user?.id) ? user.id : null;
  } finally {
    try {
      await fetchFn('https://api.github.com/applications/' + encodeURIComponent(app.clientId) + '/token', {
        method: 'DELETE', redirect: 'manual', headers: { ...ghHeaders('Basic ' + btoa(app.clientId + ':' + app.clientSecret)), 'content-type': 'application/json' },
        body: JSON.stringify({ access_token: grant.access_token })
      });
    } catch { /* best effort: the token expires by itself */ }
  }
}

async function openSession(env, now) {
  const id = random(), seconds = Math.floor(now / 1000);
  await env.DB.prepare('DELETE FROM assistant_owner_sessions WHERE expires_at<=?').bind(seconds).run();
  await env.DB.prepare('INSERT INTO assistant_owner_sessions (id_hash,expires_at) VALUES (?,?)').bind(await sha256(id), seconds + SESSION_SECONDS).run();
  return setCookie(SESSION, id, SESSION_SECONDS);
}
async function currentSession(request, env, now) {
  const id = readCookie(request, SESSION);
  if (!HEX64.test(id || '')) return null; // no database read for visitors without a cookie
  const idHash = await sha256(id);
  const row = await env.DB.prepare('SELECT 1 AS ok FROM assistant_owner_sessions WHERE id_hash=? AND expires_at>?').bind(idHash, Math.floor(now / 1000)).first();
  return row ? idHash : null;
}
export async function endSession(env, idHash) {
  await env.DB.prepare('DELETE FROM assistant_owner_sessions WHERE id_hash=?').bind(idHash).run();
  return respond('<h1>Signed out</h1><p><a class="b" href="/auth/github/login">Sign in with GitHub</a></p>', { cookies: [setCookie(SESSION, '', 0)] });
}
export const signOutPage = csrf => respond('<h1>Sign out?</h1><form method="post" action="/signout"><input type="hidden" name="csrf" value="' + escape(csrf) + '"><button>Sign out</button></form>');

const failed = (message, status = 400, cookies = []) => respond('<h1>Sign-in did not finish</h1><p>' + message + '</p><p><a class="b" href="/">Try again</a></p>', { status, cookies });

/**
 * Gate for every request in GitHub sign-in mode. Returns { response } to stop, or the verified owner
 * { sub, csrfSubject, session, setup } where setup.current.status is 'created' or 'installed'.
 */
export async function githubOwnerGate(request, url, env, { fetchFn = fetch, now = Date.now() } = {}) {
  const target = githubOwnerTarget(env);
  if (!target || url.origin !== target.origin) return { response: new Response('Assistant sign-in not configured', { status: 503, headers: BASE }) };
  const store = customerManifestStore(env.DB);
  const read = () => readCustomerManifest({ target, store, kek: env.KEK });
  const get = request.method === 'GET';
  try {
    if (get && url.pathname === '/setup/github/start') {
      // An existing App is never replaced from here. If it was deleted on GitHub, the owner runs "Set up again" in Launch & Own.
      return { response: (await read()).status === 'not_started' ? await startSetup(env, target, now) : redirect('/') };
    }
    if (get && url.pathname === '/setup/github/callback') {
      const clear = [setCookie(SETUP, '', 0)];
      if ((await read()).status !== 'not_started') return { response: redirect('/', clear) };
      const code = url.searchParams.get('code') || '';
      const flow = await openTicket(env, 'gh_setup', target.ownerSub, readCookie(request, SETUP), now).catch(() => null);
      if (!flow || !same(url.searchParams.get('state'), flow.state) || !CODE.test(code))
        return { response: failed('This setup link expired or was opened in another browser.', 400, clear) };
      try {
        const app = await createApp({ env, target, code, fetchFn });
        return { response: redirect(installUrl(app, target), clear) };
      } catch {
        return { response: failed('GitHub did not confirm a private App owned by your account. If a new App shows in your ' +
          '<a href="https://github.com/settings/apps" rel="noreferrer">GitHub Apps</a>, delete it before you try again.', 400, clear) };
      }
    }
    if (get && url.pathname === '/auth/github/login') {
      const current = await read();
      return { response: current.app ? await startLogin(env, target, current.app, now) : redirect('/setup/github/start') };
    }
    if (get && url.pathname === '/auth/github/callback') {
      const clear = [setCookie(LOGIN, '', 0)];
      const current = await read();
      if (!current.app) return { response: redirect('/setup/github/start', clear) };
      if (url.searchParams.has('error')) return { response: failed('GitHub sign-in was cancelled.', 400, clear) };
      const code = url.searchParams.get('code') || '';
      const flow = await openTicket(env, 'gh_login', target.ownerSub, readCookie(request, LOGIN), now).catch(() => null);
      if (!flow || !same(url.searchParams.get('state'), flow.state) || !CODE.test(code)) {
        // GitHub also returns here after an install, without our state. Never use that code: start a
        // fresh sign-in, which GitHub completes without another press because the App was just authorized.
        if (url.searchParams.has('installation_id')) return { response: redirect('/auth/github/login') };
        return { response: failed('This sign-in expired or was opened in another browser.', 400, clear) };
      }
      const id = await githubUserId({ app: current.app, target, code, verifier: flow.verifier, fetchFn });
      if (id === null) return { response: failed('GitHub could not confirm your account. Try again.', 502, clear) };
      if (id !== target.ownerId) return { response: failed('This GitHub account does not own this assistant.', 403, clear) };
      if (current.status === 'created') {
        try { await finishCustomerManifest({ target, store, kek: env.KEK, fetchFn }); } catch { /* the owner sees the install page */ }
      }
      return { response: redirect('/', [...clear, await openSession(env, now)]) };
    }

    const session = await currentSession(request, env, now);
    if (!session) {
      if (get && url.pathname === '/') return { response: redirect('/auth/github/login') };
      return { response: respond('<h1>Sign in</h1><p><a class="b" href="/auth/github/login">Sign in with GitHub</a></p>', { status: 401 }) };
    }
    const current = await read();
    if (!current.app) return { response: redirect('/setup/github/start') };
    return { sub: target.ownerSub, csrfSubject: target.ownerSub + ':' + session, session, owner: { provider: 'github', id: String(target.ownerId) },
      setup: { target, store, current, kek: env.KEK } };
  } catch {
    return { response: new Response('Assistant sign-in unavailable', { status: 503, headers: BASE }) };
  }
}

/** Shown to the signed-in owner until the App is installed on exactly the website repository. */
export async function unfinishedInstall(request, url, { target, store, current, kek }, { csrf, fetchFn }) {
  let note = '';
  if (request.method === 'POST' && url.pathname === '/setup/github/verify') {
    try { await finishCustomerManifest({ target, store, kek, fetchFn }); return redirect('/'); }
    catch { note = '<p role="status"><strong>GitHub does not show that yet.</strong></p>'; }
  }
  return respond('<h1>Choose your website on GitHub</h1>' + note + '<p>The assistant needs access to <strong>only</strong> <code>' +
    escape(target.ownerLogin + '/' + target.repoName) + '</code>. On GitHub pick <em>Only select repositories</em> and that one repository.</p>' +
    '<p><a class="b" href="' + escape(installUrl(current.app, target)) + '" rel="noreferrer">Open GitHub</a></p>' +
    '<form method="post" action="/setup/github/verify"><input type="hidden" name="csrf" value="' + escape(csrf) + '"><button>I chose it, check again</button></form>',
  { status: request.method === 'GET' && url.pathname === '/' ? 200 : 409 });
}
