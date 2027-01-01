// M3 #240: customer-Worker-only manifest exchange primitives (ADR-002 A2).
// Not wired to public routes. Caller MUST validate Access JWT, owner subject,
// exact origin, CSRF on begin, and verified immutable website identity.
// Store is the CUSTOMER D1 only; never use onboarding D1 or log callback URLs.
import { appJwt } from '../github-app.mjs';
const enc = new TextEncoder(), dec = new TextDecoder();
const APP_PERMISSIONS = Object.freeze({ contents: 'write', pull_requests: 'write', metadata: 'read' });
const validId = n => Number.isSafeInteger(n) && n > 0;
const validSlug = s => typeof s === 'string' && /^[a-z0-9][a-z0-9-]{0,62}$/i.test(s);
const validState = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
const digest = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const randomState = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const to64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const from64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

function checkTarget(t) {
  if (!t || !validSlug(t.appName) || !validSlug(t.ownerLogin) ||
      !validId(t.ownerId) || !validId(t.repoId) ||
      typeof t.repoName !== 'string' || !/^[\w.-]{1,100}$/.test(t.repoName) ||
      typeof t.ownerSub !== 'string' || !t.ownerSub || t.ownerSub.length > 128 ||
      !/^[a-f0-9]{40}$/i.test(t.upstreamSha || '')) throw Error('manifest_target_invalid');
  let u;
  try { u = new URL(t.origin); } catch { throw Error('manifest_target_invalid'); }
  if (u.protocol !== 'https:' || u.origin !== t.origin || u.username || u.password ||
      !/^[a-z0-9.-]+$/i.test(u.hostname)) throw Error('manifest_target_invalid');
  return JSON.stringify([t.origin,t.ownerSub,t.ownerId,t.ownerLogin,t.repoId,t.repoName,t.appName,t.upstreamSha]);
}

// Setup nonces bind to the exact release, while persisted credentials bind
// to stable owner/repository/origin identity so a later approved update works.
function credentialBinding(t) {
  checkTarget(t);
  return JSON.stringify([t.origin,t.ownerSub,t.ownerId,t.ownerLogin,t.repoId,t.repoName,t.appName]);
}
const nonceHash = (state,t) => digest(state+':'+t.upstreamSha.toLowerCase());

// ownerSignIn (ADR-006): the same private App also signs the owner in, so GitHub asks for both in one install step.
export function buildCustomerManifest(t, { ownerSignIn = false } = {}) {
  checkTarget(t);
  return {
    name: t.appName, url: t.origin, public: false,
    redirect_url: t.origin + '/setup/github/callback',
    hook_attributes: { url: t.origin + '/no-webhooks', active: false },
    default_permissions: APP_PERMISSIONS, default_events: [],
    ...(ownerSignIn ? { callback_urls: [t.origin + '/auth/github/callback'], request_oauth_on_install: true } : {})
  };
}
async function key(kek) {
  if (typeof kek !== 'string' || kek.length < 32) throw Error('manifest_kek_invalid');
  // KEK is a generated high-entropy Worker secret, not a human password.
  const raw = await crypto.subtle.digest('SHA-256', enc.encode('loa-manifest-v1:' + kek));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt','decrypt']);
}
export async function sealCustomerApp(t, kek, app, { ownerSignIn = false } = {}) {
  const aad = enc.encode(credentialBinding(t));
  if (!validId(app?.id) || !validSlug(app?.slug) ||
      typeof app.pem !== 'string' || app.pem.length > 16384 ||
      !/-----BEGIN (?:RSA )?PRIVATE KEY-----/.test(app.pem)) throw Error('manifest_app_invalid');
  // The client secret is kept only when the App also signs the owner in; otherwise it is discarded as before.
  if (ownerSignIn && (!/^[\w.-]{10,64}$/.test(app.client_id || '') || !/^[\w-]{20,128}$/.test(app.client_secret || ''))) throw Error('manifest_app_invalid');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},await key(kek),
    enc.encode(JSON.stringify({id:app.id,slug:app.slug,pem:app.pem,
      ...(ownerSignIn?{clientId:app.client_id,clientSecret:app.client_secret}:{})})));
  return { iv:to64(iv), ciphertext:to64(ct) };
}
export async function unsealCustomerApp(t, kek, sealed) {
  const clear = await crypto.subtle.decrypt({name:'AES-GCM',iv:from64(sealed.iv),additionalData:enc.encode(credentialBinding(t))},
    await key(kek),from64(sealed.ciphertext));
  return JSON.parse(dec.decode(clear));
}

// Schema must be applied to the customer database during a separately reviewed
// rollout. One assistant = one record; no restart over completed/claimed state.
export const CUSTOMER_MANIFEST_SCHEMA = `CREATE TABLE IF NOT EXISTS assistant_manifest_setup (
  id INTEGER PRIMARY KEY CHECK(id=1),
  state_hash TEXT NOT NULL,
  target_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','claimed','created','installed')),
  sealed_json TEXT,
  installation_id INTEGER
);`;
// Owner sessions for GitHub sign-in (ADR-006); identical to assistant/migrations/0003.
export const GITHUB_OWNER_SCHEMA = `CREATE TABLE IF NOT EXISTS assistant_owner_sessions (
  id_hash TEXT PRIMARY KEY CHECK (length(id_hash) = 64),
  expires_at INTEGER NOT NULL
);`;
export function customerManifestStore(db) {
  const changed = r => r?.meta?.changes === 1;
  return {
    async begin({stateHash,targetHash,expiresAt,now}) {
      const r = await db.prepare(`INSERT INTO assistant_manifest_setup
        (id,state_hash,target_hash,expires_at,status) VALUES(1,?,?,?,'pending')
        ON CONFLICT(id) DO UPDATE SET state_hash=excluded.state_hash,target_hash=excluded.target_hash,
        expires_at=excluded.expires_at WHERE status='pending' AND expires_at<=?`)
        .bind(stateHash,targetHash,expiresAt,now).run();
      return changed(r);
    },
    async claim({stateHash,targetHash,now}) {
      const r = await db.prepare(`UPDATE assistant_manifest_setup SET status='claimed'
        WHERE id=1 AND state_hash=? AND target_hash=? AND expires_at>? AND status='pending'`)
        .bind(stateHash,targetHash,now).run();
      return changed(r);
    },
    async save({targetHash,sealed}) {
      const r = await db.prepare(`UPDATE assistant_manifest_setup SET status='created',sealed_json=?
        WHERE id=1 AND target_hash=? AND status='claimed'`)
        .bind(JSON.stringify(sealed),targetHash).run();
      return changed(r);
    },
    async read(targetHash) {
      const row=await db.prepare('SELECT status,sealed_json,installation_id FROM assistant_manifest_setup WHERE id=1 AND target_hash=?')
        .bind(targetHash).first();
      return row||null;
    },
    async finish({targetHash,installationId}) {
      if(!validId(installationId)) return false;
      const r=await db.prepare(`UPDATE assistant_manifest_setup SET status='installed',installation_id=?
        WHERE id=1 AND target_hash=? AND status='created'`)
        .bind(installationId,targetHash).run();
      return changed(r);
    }
  };
}
export const manifestTargetHash = target => digest(credentialBinding(target));
export async function readCustomerManifest({target,store,kek}) {
  const targetHash=await digest(credentialBinding(target));
  const row=await store.read(targetHash);
  if(!row) return {status:'not_started'};
  if(!['created','installed'].includes(row.status)) return {status:row.status};
  if(typeof row.sealed_json!=='string') throw Error('manifest_credential_unavailable');
  const app=await unsealCustomerApp(target,kek,JSON.parse(row.sealed_json));
  return {status:row.status,app,installationId:row.installation_id,targetHash};
}
export async function finishCustomerManifest({target,store,kek,fetchFn=fetch,signAppJwt=appJwt}) {
  const current=await readCustomerManifest({target,store,kek});
  if(current.status!=='created') throw Error('manifest_install_unverified');
  const result=await verifyCustomerInstallation({target,app:current.app,fetchFn,signAppJwt});
  if(!await store.finish({targetHash:current.targetHash,installationId:result.installationId}))
    throw Error('manifest_install_checkpoint_failed');
  return result;
}
export async function beginCustomerManifest({target,store,now=Date.now()}) {
  const targetHash = await digest(credentialBinding(target));
  const manifest = buildCustomerManifest(target);
  const state = randomState();
  if (!await store.begin({stateHash:await nonceHash(state,target),targetHash,expiresAt:now+15*60_000,now}))
    throw Error('manifest_already_started');
  return { manifest, state, action:'https://github.com/settings/apps/new?state='+state };
}
export function appResponseMatches(app,t) {
  return validId(app?.id) && validSlug(app?.slug) && app.owner?.id===t.ownerId &&
    String(app.owner?.login).toLowerCase()===t.ownerLogin.toLowerCase() &&
    app.name===t.appName && (app.public===undefined || app.public===false) &&
    app.permissions?.contents==='write' && app.permissions?.pull_requests==='write' &&
    app.permissions?.metadata==='read' &&
    Object.keys(app.permissions).every(k=>Object.hasOwn(APP_PERMISSIONS,k)) &&
    Array.isArray(app.events) && app.events.length===0;
}
const headers = token => ({
  accept:'application/vnd.github+json','x-github-api-version':'2022-11-28',
  'user-agent':'launch-and-own-assistant-setup', ...(token?{authorization:'Bearer '+token}:{})
});
// GitHub's documented conversion/integration response does not include a
// visibility field. If absent, prove this exact App exists via its own JWT,
// then require the public-only, unauthenticated slug lookup to return 404.
// A public response or ambiguous provider error must never authorize setup.
// ownerSignIn: the anonymous lookup shares GitHub's per-address limit, and the code is already spent, so an
// inconclusive answer must not strand the owner. Access there rests on the numeric owner id and the exact
// one-repository install, not on visibility. A confirmed public App is still refused.
export async function verifyManifestVisibility(app,target,fetchFn,{ownerSignIn=false}={}) {
  if (app.public===false) return;
  if (app.public!==undefined) throw Error('app_visibility_unverified');
  const jwt=await appJwt({appId:app.id,privateKeyPem:app.pem});
  const identity=await fetchFn('https://api.github.com/app',{
    method:'GET',redirect:'manual',headers:headers(jwt)
  });
  if(identity.status!==200)throw Error('app_identity_unverified');
  const confirmed=await identity.json();
  if(!appResponseMatches(confirmed,target)||confirmed.id!==app.id||confirmed.slug!==app.slug)
    throw Error('app_identity_unverified');
  if(confirmed.public===false)return;
  const publicLookup=await fetchFn('https://api.github.com/apps/'+encodeURIComponent(app.slug),{
    method:'GET',redirect:'manual',headers:headers()
  });
  if(ownerSignIn?publicLookup.status===200:publicLookup.status!==404)throw Error('app_visibility_unverified');
}
export async function exchangeCustomerManifest({target,store,state,code,kek,fetchFn=fetch,now=Date.now()}) {
  const targetHash=await digest(credentialBinding(target));
  if (!validState(state) || typeof code!=='string' || !/^[\w-]{8,100}$/.test(code))
    throw Error('manifest_callback_invalid');
  await key(kek); // Fail before consuming the one-shot state if the local secret is missing.
  if (!await store.claim({stateHash:await nonceHash(state,target),targetHash,now})) throw Error('manifest_state_invalid');
  // Once claimed, never retry an ambiguous exchange: the app may already exist.
  let app;
  try {
    const res=await fetchFn('https://api.github.com/app-manifests/'+code+'/conversions',
      {method:'POST',redirect:'manual',headers:headers()});
    if (res.status!==201) throw Error('exchange_failed');
    app=await res.json();
    if (!appResponseMatches(app,target)) throw Error('app_mismatch');
    await verifyManifestVisibility(app,target,fetchFn);
    const sealed=await sealCustomerApp(target,kek,app);
    if (!await store.save({targetHash,sealed})) throw Error('save_failed');
  } catch { throw Error('manifest_exchange_needs_reconciliation'); }
  // Never return PEM, client_secret, webhook_secret or the conversion code.
  return {appId:app.id,slug:app.slug,installUrl:'https://github.com/apps/'+encodeURIComponent(app.slug)+'/installations/new'};
}

// Discover installation from the exact repository, not a callback query ID.
// Verify the App, owner and selected-repository mode. A metadata-only token
// proves that the installation contains exactly the intended repository.
export async function verifyCustomerInstallation({target,app,fetchFn=fetch,signAppJwt=appJwt}) {
  checkTarget(target);
  if (!validId(app?.id)) throw Error('manifest_install_invalid');
  const jwt=await signAppJwt({appId:app.id,privateKeyPem:app.pem});
  const url='https://api.github.com/repos/'+encodeURIComponent(target.ownerLogin)+'/'+encodeURIComponent(target.repoName)+'/installation';
  const result=await fetchFn(url,{method:'GET',redirect:'manual',headers:headers(jwt)});
  if (!result.ok) throw Error('manifest_install_unverified');
  const install=await result.json();
  if (!validId(install.id) || install.app_id!==app.id || install.account?.id!==target.ownerId ||
      install.repository_selection!=='selected' || install.suspended_at ||
      install.permissions?.contents!=='write' || install.permissions?.pull_requests!=='write' ||
      Object.keys(install.permissions||{}).some(k=>!Object.hasOwn(APP_PERMISSIONS,k)))
    throw Error('manifest_install_unverified');
  const mint=await fetchFn('https://api.github.com/app/installations/'+install.id+'/access_tokens',{
    method:'POST',redirect:'manual',headers:{...headers(jwt),'content-type':'application/json'},
    body:JSON.stringify({permissions:{metadata:'read'}})
  });
  if(mint.status!==201) throw Error('manifest_install_unverified');
  const token=await mint.json();
  if(typeof token.token!=='string'||!token.token) throw Error('manifest_install_unverified');
  try {
    if(token.permissions?.metadata!=='read'||Object.keys(token.permissions||{}).some(k=>k!=='metadata'))
      throw Error('manifest_install_unverified');
    const list=await fetchFn('https://api.github.com/installation/repositories?per_page=2',{
      method:'GET',redirect:'manual',headers:headers(token.token)});
    if(!list.ok) throw Error('manifest_install_unverified');
    const body=await list.json();
    if(body.total_count!==1 || body.repositories?.length!==1 ||
        body.repositories[0]?.id!==target.repoId) throw Error('manifest_install_unverified');
    return {installationId:install.id,repositoryId:target.repoId};
  } finally {
    // Best-effort immediate revocation; never store this metadata-only token.
    try { await fetchFn('https://api.github.com/installation/token',{method:'DELETE',redirect:'manual',headers:headers(token.token)}); } catch {}
  }
}
