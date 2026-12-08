// Credential lifetime, storage and audience policy.
//
// A credential is usable only inside the policy that names its storage, its
// audience, its maximum lifetime and how it is revoked. The policy is closed:
// a caller cannot invent a class or extend a lifetime by passing a larger value.
//
// The important distinction is customer-owned versus platform:
//   - customer-owned credentials are created in the owner's GitHub/Cloudflare
//     account. Launch & Own may hold one only for the short, encrypted session
//     that is using it, never as a durable central credential.
//   - platform credentials are Launch & Own's own OAuth client secrets and
//     encryption key. They are Worker secrets, never customer data.

import { deepFreeze } from '../ws2-provisioning/canonical.mjs';
import { fail } from './errors.mjs';

export const CREDENTIAL_POLICY_VERSION = 1;

export const CREDENTIAL_AUDIENCES = Object.freeze([
  'onboarding-worker',
  'customer-worker',
  'provider',
  'browser'
]);

const credential = (id, input) => Object.freeze({
  id,
  provider: input.provider ?? null,
  customerOwned: input.customerOwned,
  platform: input.platform ?? false,
  central: input.central,
  durable: input.durable ?? false,
  storage: input.storage,
  audience: input.audience,
  maxLifetimeSeconds: input.maxLifetimeSeconds ?? null,
  sessionBound: input.sessionBound ?? false,
  singleUse: input.singleUse ?? false,
  refresh: input.refresh ?? null,
  revocation: input.revocation,
  note: input.note,
  evidence: Object.freeze([...(input.evidence ?? [])])
});

export const CREDENTIAL_CLASSES = Object.freeze({
  'oauth-access-token': credential('oauth-access-token', {
    provider: 'github|cloudflare',
    customerOwned: true,
    central: true,
    durable: false,
    storage: 'aes-gcm-session-d1',
    audience: 'onboarding-worker',
    maxLifetimeSeconds: 3600,
    sessionBound: true,
    refresh: 'provider-refresh-with-one-time-lease',
    revocation: 'provider-revoke-on-sign-out',
    note: 'Provider tokens may live longer, but this product keeps them only for the one-hour owner session and seals them with an AAD bound to the session hash and provider.',
    evidence: ['onboarding/token-lifecycle.mjs', 'onboarding/worker.mjs', 'onboarding/crypto.mjs']
  }),
  'oauth-refresh-token': credential('oauth-refresh-token', {
    provider: 'github|cloudflare',
    customerOwned: true,
    central: true,
    durable: false,
    storage: 'aes-gcm-session-d1',
    audience: 'onboarding-worker',
    maxLifetimeSeconds: 3600,
    sessionBound: true,
    singleUse: true,
    refresh: 'one-time-rotation-with-30-second-lease',
    revocation: 'deleted-with-session',
    note: 'A refresh token rotates one at a time under a 30-second D1 lease. It is never usable after the owner session ends.',
    evidence: ['onboarding/token-lifecycle.mjs', 'onboarding/migrations/0002_token_rotation.sql']
  }),
  'oauth-flow-state': credential('oauth-flow-state', {
    provider: 'github|cloudflare',
    customerOwned: false,
    central: true,
    durable: false,
    storage: 'hashed-single-use-d1',
    audience: 'onboarding-worker',
    maxLifetimeSeconds: 600,
    singleUse: true,
    revocation: 'consumed-or-expired',
    note: 'PKCE state is stored as a hash with a binding hash, consumed by one atomic update and expires in ten minutes.',
    evidence: ['onboarding/worker.mjs', 'pipeline/cloudflare-oauth.mjs']
  }),
  'session-cookie': credential('session-cookie', {
    customerOwned: false,
    central: false,
    durable: false,
    storage: 'host-only-httponly-cookie',
    audience: 'browser',
    maxLifetimeSeconds: 3600,
    sessionBound: true,
    revocation: 'cleared-on-sign-out',
    note: '__Host-esp_session is Secure, HttpOnly, SameSite=Lax and carries an opaque token whose hash alone is stored.',
    evidence: ['onboarding/worker.mjs']
  }),
  'login-flow-cookie': credential('login-flow-cookie', {
    customerOwned: false,
    central: false,
    durable: false,
    storage: 'host-only-httponly-cookie',
    audience: 'browser',
    maxLifetimeSeconds: 600,
    singleUse: true,
    revocation: 'cleared-on-callback',
    note: '__Host-esp_login binds the OAuth callback to the browser that started the flow.',
    evidence: ['onboarding/worker.mjs']
  }),
  'pages-access-token': credential('pages-access-token', {
    provider: 'cloudflare',
    customerOwned: true,
    central: true,
    durable: false,
    storage: 'aes-gcm-session-d1',
    audience: 'onboarding-worker',
    maxLifetimeSeconds: 3600,
    sessionBound: true,
    revocation: 'deleted-with-session',
    note: 'The optional fallback Pages token is customer-issued but encrypted, expires with the owner session, is limited to read or edit mode and is used only on the exact selected account Pages prefix.',
    evidence: ['onboarding/pages-access.mjs', 'onboarding/migrations/0011_cloudflare_pages_access.sql']
  }),
  'provisioning-approval': credential('provisioning-approval', {
    customerOwned: false,
    central: true,
    durable: false,
    storage: 'server-side-single-use-record',
    audience: 'onboarding-worker',
    maxLifetimeSeconds: 3600,
    singleUse: true,
    revocation: 'consumed-or-expired',
    note: 'WS2 approvals are single-use and expire within one hour. Consumption must happen under a unique constraint before a write.',
    evidence: ['src/ws2-provisioning/approval.mjs', 'docs/contracts/WS2-PROVISIONING.md']
  }),
  'imported-site-approval': credential('imported-site-approval', {
    customerOwned: false,
    central: true,
    durable: false,
    storage: 'server-side-single-use-record',
    audience: 'onboarding-worker',
    maxLifetimeSeconds: 900,
    singleUse: true,
    revocation: 'consumed-or-expired',
    note: 'The imported-site approval lives 15 minutes and is consumed in the same transaction that checks it, before any GitHub write.',
    evidence: ['docs/contracts/IMPORTED_SITE_CONTRACTS.md']
  }),
  'write-permit': credential('write-permit', {
    customerOwned: false,
    central: true,
    durable: false,
    storage: 'server-side-single-use-record',
    audience: 'onboarding-worker',
    maxLifetimeSeconds: 300,
    singleUse: true,
    revocation: 'consumed-or-expired',
    note: 'A WS3 permit binds one approval, one operation identity and one live tenant fence. It is consumed immediately before the adapter call.',
    evidence: ['src/ws3-security/permits.mjs']
  }),
  'assistant-app-private-key': credential('assistant-app-private-key', {
    provider: 'github',
    customerOwned: true,
    central: false,
    durable: true,
    storage: 'customer-worker-secret',
    audience: 'customer-worker',
    maxLifetimeSeconds: null,
    revocation: 'owner-uninstall-or-key-rotation',
    note: 'The customer-created GitHub App key never reaches Launch & Own. It is a Worker secret in the customer account and is rotated manually after a new key exists.',
    evidence: ['docs/design/personal-assistant/adr-002-github-credential-model.md',
      'docs/design/personal-assistant/threat-model.md', 'assistant/wrangler.example.jsonc']
  }),
  'assistant-installation-token': credential('assistant-installation-token', {
    provider: 'github',
    customerOwned: true,
    central: false,
    durable: false,
    storage: 'in-memory',
    audience: 'customer-worker',
    maxLifetimeSeconds: 3600,
    singleUse: true,
    revocation: 'expires-or-github-app-removed',
    note: 'Minted per operation for one repository and the contents/pull-request permissions only. It is never stored.',
    evidence: ['docs/design/personal-assistant/adr-002-github-credential-model.md',
      'docs/design/personal-assistant/threat-model.md']
  }),
  'assistant-app-jwt': credential('assistant-app-jwt', {
    provider: 'github',
    customerOwned: true,
    central: false,
    durable: false,
    storage: 'in-memory',
    audience: 'customer-worker',
    maxLifetimeSeconds: 600,
    singleUse: false,
    revocation: 'expires',
    note: 'The App JWT lives at most nine to ten minutes and is used only to mint a one-repository installation token.',
    evidence: ['docs/design/personal-assistant/threat-model.md']
  }),
  'turnstile-secret': credential('turnstile-secret', {
    provider: 'cloudflare',
    customerOwned: true,
    central: false,
    durable: true,
    storage: 'customer-worker-secret',
    audience: 'customer-worker',
    maxLifetimeSeconds: null,
    revocation: 'rotate-in-cloudflare-and-redeploy',
    note: 'The Turnstile secret stays in the customer Worker. Launch & Own stores no copy and never logs Siteverify bodies.',
    evidence: ['pipeline/turnstile-siteverify.mjs', 'pipeline/customer-form-worker.mjs']
  }),
  'platform-oauth-client-secret': credential('platform-oauth-client-secret', {
    provider: 'github|cloudflare',
    customerOwned: false,
    platform: true,
    central: true,
    durable: true,
    storage: 'worker-secret',
    audience: 'onboarding-worker',
    maxLifetimeSeconds: null,
    revocation: 'rotate-in-provider-and-worker',
    note: 'Launch & Own\'s own client secret is a platform credential, not a customer credential. It is installed as a Worker secret and never committed or returned.',
    evidence: ['onboarding/wrangler.jsonc', 'docs/HANDOFF_DOMAIN_OAUTH.md']
  }),
  'token-encryption-key': credential('token-encryption-key', {
    customerOwned: false,
    platform: true,
    central: true,
    durable: true,
    storage: 'worker-secret',
    audience: 'onboarding-worker',
    maxLifetimeSeconds: null,
    revocation: 'key-rotation-runbook',
    note: 'A single 32-byte AES-GCM key protects session-sealed customer grants. Rotation is a documented residual gap before general availability.',
    evidence: ['onboarding/crypto.mjs', 'onboarding/wrangler.jsonc']
  })
});

export const NO_DURABLE_CENTRAL_CREDENTIALS = deepFreeze({
  v: CREDENTIAL_POLICY_VERSION,
  kind: 'launch-and-own-no-durable-central-credentials',
  principle: 'Launch & Own never keeps a durable central credential for a customer provider account.',
  allowedCentral: [
    'Launch & Own\'s own OAuth client secrets',
    'the token-encryption key used to seal an active owner session',
    'single-use approval, flow and write-permit records'
  ],
  forbiddenCentral: [
    'a customer GitHub App private key',
    'a customer Cloudflare API token beyond the active owner session',
    'a customer OAuth refresh token beyond the active owner session',
    'assistant conversation or form submission data'
  ],
  customerOwnedClasses: Object.freeze(Object.values(CREDENTIAL_CLASSES)
    .filter(item => item.customerOwned)
    .map(item => item.id)
    .sort())
});

export function credentialPolicy(classId) {
  const found = Object.hasOwn(CREDENTIAL_CLASSES, classId) ? CREDENTIAL_CLASSES[classId] : null;
  if (!found) {
    fail('unknown_credential_class', 'Unknown credential class: ' + String(classId), { classId });
  }
  return found;
}

function assertIntegerOrNull(value, label) {
  if (value === undefined || value === null) return null;
  if (!Number.isSafeInteger(value) || value < 1) {
    fail('invalid_credential_time', label + ' must be a positive epoch second');
  }
  return value;
}

export function credentialExpiry({ classId, issuedAt, providerExpiresAt, sessionExpiresAt } = {}) {
  const policy = credentialPolicy(classId);
  const issued = assertIntegerOrNull(issuedAt, 'issuedAt');
  if (issued === null) fail('invalid_credential_time', 'issuedAt is required');
  const candidates = [];
  if (policy.maxLifetimeSeconds !== null) candidates.push(issued + policy.maxLifetimeSeconds);
  const providerExpiry = assertIntegerOrNull(providerExpiresAt, 'providerExpiresAt');
  const sessionExpiry = assertIntegerOrNull(sessionExpiresAt, 'sessionExpiresAt');
  if (policy.sessionBound && sessionExpiry === null) {
    fail('credential_session_expiry_required',
      'A session-bound credential needs the validated session expiry', { classId });
  }
  if (providerExpiry !== null) candidates.push(providerExpiry);
  if (sessionExpiry !== null) candidates.push(sessionExpiry);
  if (candidates.length === 0) return null;
  return Math.min(...candidates);
}

export function assertCredentialUsable({
  classId, now = Math.floor(Date.now() / 1000), issuedAt, providerExpiresAt = null,
  sessionExpiresAt = null, sessionActive, revokedAt = null, atRest,
  storedExpiresAt = null, audience
} = {}) {
  const policy = credentialPolicy(classId);
  if (!Number.isSafeInteger(now) || now < 1) fail('invalid_credential_time', 'now must be an epoch second');
  if (typeof audience !== 'string' || !audience) {
    fail('credential_audience_required', 'The credential audience must be supplied',
      { classId, expected: policy.audience });
  }
  if (audience !== policy.audience) {
    fail('credential_audience_mismatch', 'This credential may not be used by ' + String(audience),
      { classId, expected: policy.audience, actual: audience });
  }
  const issued = assertIntegerOrNull(issuedAt, 'issuedAt');
  if (issued === null) fail('invalid_credential_time', 'issuedAt is required');
  if (issued > now) fail('credential_not_yet_valid', 'The credential was issued in the future');

  const revoked = assertIntegerOrNull(revokedAt, 'revokedAt');
  if (revoked !== null && revoked <= now) {
    fail('credential_revoked', 'The credential was revoked', { classId, revokedAt: revoked });
  }
  if (policy.sessionBound) {
    if (sessionActive !== true) {
      fail('credential_session_inactive',
        'The credential is bound to an owner session that is no longer active');
    }
    if (!Number.isSafeInteger(sessionExpiresAt) || sessionExpiresAt < 1) {
      fail('credential_session_expiry_required',
        'A session-bound credential needs the validated session expiry',
        { classId });
    }
  }
  if (policy.storage.startsWith('aes-gcm') && atRest !== true) {
    fail('credential_not_at_rest', 'This credential must be sealed at rest');
  }

  const expiresAt = credentialExpiry({
    classId,
    issuedAt: issued,
    providerExpiresAt,
    sessionExpiresAt
  });
  if (expiresAt !== null && now >= expiresAt) {
    fail('credential_expired', 'The credential has expired', { classId, expiresAt, now });
  }
  if (storedExpiresAt !== null && storedExpiresAt !== undefined && storedExpiresAt !== expiresAt) {
    fail('credential_expiry_mismatch', 'The stored expiry does not match the policy',
      { classId, storedExpiresAt, expiresAt });
  }
  return deepFreeze({
    ok: true,
    classId,
    expiresAt,
    remainingSeconds: expiresAt === null ? null : expiresAt - now
  });
}

export function assertNoDurableCentralCustomerCredential({ classId, durable, central } = {}) {
  const policy = credentialPolicy(classId);
  if (!policy.customerOwned) return true;
  if (policy.platform) {
    fail('credential_policy_invalid', 'A customer-owned credential may not be classified as platform');
  }
  if (policy.central && policy.durable) {
    fail('durable_central_credential_forbidden',
      'A durable customer credential may not be held centrally', { classId });
  }
  if (durable === true && central === true) {
    fail('durable_central_credential_forbidden',
      'A customer-owned credential may not be durable and central', { classId });
  }
  return true;
}

export function credentialInventory() {
  const classes = Object.values(CREDENTIAL_CLASSES).sort((a, b) => a.id.localeCompare(b.id));
  return deepFreeze({
    v: CREDENTIAL_POLICY_VERSION,
    kind: 'launch-and-own-credential-inventory',
    classes,
    customerOwned: classes.filter(item => item.customerOwned).map(item => item.id),
    platform: classes.filter(item => item.platform).map(item => item.id),
    durableCentralCustomerCredentials: classes
      .filter(item => item.customerOwned && item.central && item.durable)
      .map(item => item.id)
  });
}

export function validateCredentialPolicy() {
  const problems = [];
  const add = (code, detail) => problems.push(Object.freeze({ code, detail }));

  for (const found of Object.values(CREDENTIAL_CLASSES)) {
    if (!CREDENTIAL_AUDIENCES.includes(found.audience)) {
      add('invalid_audience', found.id + ': ' + found.audience);
    }
    if (found.customerOwned && found.platform) {
      add('customer_credential_marked_platform', found.id);
    }
    if (found.customerOwned && found.central && (!found.sessionBound || found.durable)) {
      add('customer_credential_durable_central', found.id);
    }
    if (!found.revocation) add('revocation_missing', found.id);
    if (!Array.isArray(found.evidence) || found.evidence.length === 0) {
      add('evidence_missing', found.id);
    }
    if (found.maxLifetimeSeconds === null && found.customerOwned && !found.durable) {
      add('unbounded_ephemeral_credential', found.id);
    }
  }

  if (CREDENTIAL_CLASSES['oauth-access-token'].maxLifetimeSeconds !== 3600) {
    add('session_credential_lifetime_changed', 'oauth-access-token');
  }
  if (CREDENTIAL_CLASSES['oauth-flow-state'].maxLifetimeSeconds !== 600 ||
      !CREDENTIAL_CLASSES['oauth-flow-state'].singleUse) {
    add('flow_state_policy_changed', 'oauth-flow-state');
  }
  if (CREDENTIAL_CLASSES['pages-access-token'].durable ||
      !CREDENTIAL_CLASSES['pages-access-token'].sessionBound) {
    add('pages_token_not_session_bound', 'pages-access-token');
  }
  if (CREDENTIAL_CLASSES['assistant-app-private-key'].central) {
    add('assistant_key_central', 'assistant-app-private-key');
  }
  if (CREDENTIAL_CLASSES['write-permit'].maxLifetimeSeconds > 300) {
    add('write_permit_too_long', 'write-permit');
  }

  const inventory = credentialInventory();
  if (inventory.durableCentralCustomerCredentials.length) {
    add('durable_central_customer_credential', inventory.durableCentralCustomerCredentials.join(','));
  }

  return Object.freeze(problems);
}
