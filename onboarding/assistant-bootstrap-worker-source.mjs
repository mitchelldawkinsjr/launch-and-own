// Deployable bootstrap Worker for hosted assistant setup (ADR-001 D-style pilot).
// Uploaded verbatim into the customer's Cloudflare account. Fail-closed until Access
// vars + KEK are set. Full site-editor UI ships from the private assistant repo later;
// this shell is enough for /healthz, Access, /status and /self-check hand-off.
export const ASSISTANT_BOOTSTRAP_WORKER_MODULE = 'assistant.mjs';

export const ASSISTANT_BOOTSTRAP_WORKER_SOURCE = String.raw`
const HEADERS = {
  'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
};
const send = (status, body, type = 'text/plain; charset=utf-8') =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { ...HEADERS, 'content-type': type } });
const asJson = (status, body) => send(status, body, 'application/json');

const b64url = text => {
  const pad = text + '='.repeat((4 - (text.length % 4)) % 4);
  const bin = atob(pad.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const jsonPart = part => JSON.parse(new TextDecoder().decode(b64url(part)));

function accessConfigured(env) {
  return Boolean(env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD && env.OWNER_SUB && env.ASSISTANT_ORIGIN &&
    typeof env.KEK === 'string' && env.KEK.length >= 32);
}

function setupFlags(env) {
  return {
    ACCESS_TEAM_DOMAIN: Boolean(env.ACCESS_TEAM_DOMAIN),
    ACCESS_AUD: Boolean(env.ACCESS_AUD),
    OWNER_SUB: Boolean(env.OWNER_SUB),
    ASSISTANT_ORIGIN: Boolean(env.ASSISTANT_ORIGIN),
    KEK: typeof env.KEK === 'string' && env.KEK.length >= 32,
    GH_APP_ID: Boolean(env.GH_APP_ID),
    GH_INSTALLATION_ID: Boolean(env.GH_INSTALLATION_ID),
    GH_APP_PRIVATE_KEY: Boolean(env.GH_APP_PRIVATE_KEY)
  };
}

async function verifyAccessJwt(token, env, now) {
  if (typeof token !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return null;
  const [h, p, s] = token.split('.');
  let header, claims;
  try { header = jsonPart(h); claims = jsonPart(p); } catch { return null; }
  if (header?.alg !== 'RS256' || typeof header.kid !== 'string') return null;
  const certs = await fetch('https://' + env.ACCESS_TEAM_DOMAIN + '/cdn-cgi/access/certs', { redirect: 'manual' });
  if (!certs.ok) return null;
  const body = await certs.json();
  const jwk = (Array.isArray(body?.keys) ? body.keys : []).find(k => k?.kid === header.kid && k.kty === 'RSA');
  if (!jwk) return null;
  let key;
  try {
    key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  } catch { return null; }
  let ok = false;
  try { ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(s), new TextEncoder().encode(h + '.' + p)); } catch { return null; }
  if (!ok) return null;
  const seconds = Math.floor(now / 1000);
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== 'https://' + env.ACCESS_TEAM_DOMAIN || !audiences.includes(env.ACCESS_AUD)) return null;
  if (typeof claims.exp !== 'number' || !Number.isFinite(claims.exp) || claims.exp <= seconds ||
      (claims.nbf != null && (typeof claims.nbf !== 'number' || !Number.isFinite(claims.nbf) || claims.nbf > seconds))) return null;
  if (typeof claims.sub !== 'string' || !claims.sub) return null;
  return claims;
}

function githubConfig(env) {
  const repositoryId = Number(env.WEBSITE_REPO_ID);
  return env.GH_APP_ID && env.GH_INSTALLATION_ID && env.GH_APP_PRIVATE_KEY &&
    Number.isSafeInteger(repositoryId) && repositoryId > 0
    ? { appId: env.GH_APP_ID, installationId: env.GH_INSTALLATION_ID, privateKeyPem: env.GH_APP_PRIVATE_KEY, repositoryId }
    : null;
}

async function selfCheck(env) {
  const gh = githubConfig(env);
  if (!gh) return { github: 'not_configured' };
  return { github: 'configured' };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/healthz' && request.method === 'GET') return send(200, 'ok');
    if (request.method === 'GET' && url.pathname === '/setup-status')
      return asJson(accessConfigured(env) ? 200 : 503, {
        access: accessConfigured(env) ? 'ok' : 'not_configured',
        present: setupFlags(env),
        shell: 'hosted-bootstrap'
      });
    // A single-purpose identity bridge; all other routes remain fail closed.
    if (url.pathname === '/setup/verify-owner' && env.SETUP_OWNER_CHALLENGE && !env.OWNER_SUB) {
      if (!env.DB || typeof env.KEK !== 'string' || env.KEK.length < 32 || !env.SETUP_OWNER_EMAIL ||
          !/^[a-f0-9]{64}$/.test(env.SETUP_OWNER_CHALLENGE) ||
          !/^[a-z0-9][a-z0-9-]*\.cloudflareaccess\.com$/.test(env.ACCESS_TEAM_DOMAIN || '') ||
          !/^[a-f0-9]{64}$/.test(env.ACCESS_AUD || '') ||
          url.origin !== env.ASSISTANT_ORIGIN) return send(403, 'Forbidden');
      const cookie = (request.headers.get('cookie') || '').split(';').map(x => x.trim())
        .find(x => x.startsWith('CF_Authorization='));
      const token = request.headers.get('cf-access-jwt-assertion') || cookie?.slice('CF_Authorization='.length);
      const claims = await verifyAccessJwt(token, env, Date.now()).catch(() => null);
      if (!claims || typeof claims.email !== 'string' ||
          claims.email.toLowerCase() !== env.SETUP_OWNER_EMAIL ||
          !/^[a-zA-Z0-9_-]{1,80}$/.test(claims.sub)) return send(403, 'Forbidden');
      const row = await env.DB.prepare('SELECT expires_at, owner_sub FROM assistant_owner_challenge WHERE challenge=?')
        .bind(env.SETUP_OWNER_CHALLENGE).first();
      if (!row || row.expires_at <= Math.floor(Date.now()/1000) ||
          (row.owner_sub && row.owner_sub !== claims.sub)) return send(409, 'Return to Launch & Own and restart identity verification.');
      if (request.method === 'GET') return send(200,
        '<!doctype html><html><head><meta charset="utf-8"><title>Verify assistant owner</title></head><body><h1>Confirm your identity</h1>' +
        '<p>Confirm that this Cloudflare identity owns your private assistant.</p><form method="post"><button type="submit">Confirm identity</button></form></body></html>',
        'text/html; charset=utf-8');
      if (request.method !== 'POST' || request.headers.get('origin') !== env.ASSISTANT_ORIGIN) return send(403, 'Forbidden');
      if (!row.owner_sub) {
        const saved = await env.DB.prepare('UPDATE assistant_owner_challenge SET owner_sub=? WHERE challenge=? AND owner_sub IS NULL AND expires_at>?')
          .bind(claims.sub, env.SETUP_OWNER_CHALLENGE, Math.floor(Date.now()/1000)).run();
        if (saved?.meta?.changes !== 1) return send(409, 'Identity verification changed. Return to Launch & Own.');
      }
      return send(200, 'Identity verified. Return to the Launch & Own tab and select Continue.');
    }
    if (!accessConfigured(env)) {
      const present = setupFlags(env);
      const missing = Object.keys(present).filter(k => !present[k] &&
        ['ACCESS_TEAM_DOMAIN', 'ACCESS_AUD', 'OWNER_SUB', 'ASSISTANT_ORIGIN', 'KEK'].includes(k));
      return send(503, 'Access not configured. Missing: ' + (missing.join(', ') || 'unknown') +
        '. Re-enter Access in Launch & Own assistant setup.');
    }
    const claims = await verifyAccessJwt(request.headers.get('cf-access-jwt-assertion'), env, Date.now());
    if (!claims) return send(403, 'Forbidden');
    if (claims.sub !== env.OWNER_SUB) {
      return send(403,
        'Forbidden. Access signed you in as sub ' + claims.sub +
        '. Paste that exact value into Your Access sub in Launch & Own, then save again.');
    }
    if (request.method === 'POST' && url.pathname === '/self-check')
      return asJson(200, await selfCheck(env));
    if (request.method === 'GET' && url.pathname === '/status') {
      return asJson(200, {
        version: env.ASSISTANT_VERSION || '0.1.0-bootstrap',
        upstreamSha: env.UPSTREAM_SHA || null,
        access: 'ok',
        github: githubConfig(env) ? 'configured' : 'not_configured',
        shell: 'hosted-bootstrap'
      });
    }
    if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '')) {
      return send(200,
        '<!doctype html><html><head><meta charset="utf-8"><title>Your website assistant</title></head>' +
        '<body><h1>Your private website assistant</h1>' +
        '<p>Access is configured. Open <a href="/status">/status</a> for setup details.</p>' +
        '<p>This is the hosted bootstrap shell. Full editing ships from your private assistant repository.</p></body></html>',
        'text/html; charset=utf-8');
    }
    return send(404, 'Not found');
  }
};
`;
