// Live tenant fencing.
//
// An approval binds a tenant fence, but a stored fence is not evidence that the
// current session still belongs to that tenant. Immediately before each write
// the wiring stream must collect fresh, fenced evidence and pass it here:
//
//   - the authenticated owner and selected Cloudflare account still match;
//   - the session and its authorization epoch still match the approved epoch;
//   - the live grants still cover the service's scopes;
//   - every live provider resource is the deterministic resource WS2 named.
//
// A mismatch is a refusal, never a warning. The output digest is the
// authorization half of a WS3 write permit.

import { deepFreeze, digestOf, isDigest } from '../ws2-provisioning/canonical.mjs';
import {
  PROVIDER_RESOURCE_ID,
  fenceDigest,
  resourceIdentity,
  sameFence,
  validateFence
} from '../ws2-provisioning/identity.mjs';
import { getService } from '../ws2-provisioning/services.mjs';
import { validateManifest } from '../ws2-provisioning/manifest.mjs';
import { missingScopesForService, requiredScopesForService } from './scopes.mjs';
import { fail } from './errors.mjs';

export const FENCE_CHECK_VERSION = 1;
export const LIVE_EVIDENCE_MAX_AGE_SECONDS = 900;

const ACCOUNT = /^[a-f0-9]{32}$/;
const SESSION_HASH = /^[a-f0-9]{64}$/i;

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function reject(code, detail) {
  return deepFreeze({ ok: false, code, detail: detail ?? null });
}

function integer(value) {
  return Number.isSafeInteger(value) && value >= 1;
}

function normalizeScopes(value) {
  if (!Array.isArray(value)) return null;
  if (value.some(scope => typeof scope !== 'string' || !scope.trim())) return null;
  return [...new Set(value.map(scope => scope.trim()))].sort();
}

function grantFor(live, provider) {
  const grant = live.grants?.[provider];
  if (!isPlainObject(grant)) return null;
  return grant;
}

export function verifyLiveFence({
  manifest,
  baseManifest,
  approval,
  expected = {},
  live,
  now = Math.floor(Date.now() / 1000)
} = {}) {
  if (!Number.isSafeInteger(now) || now < 1) return reject('invalid_fence_time', 'now must be an epoch second');

  let normalized;
  let normalizedBase = null;
  try {
    normalized = validateManifest(manifest);
    if (normalized.kind === 'uninstall') {
      if (!baseManifest) return reject('fence_base_missing', 'An uninstall fence needs the base manifest');
      normalizedBase = validateManifest(baseManifest);
      if (!sameFence(normalizedBase.fence, normalized.fence) ||
          normalizedBase.service !== normalized.service) {
        return reject('fence_base_mismatch', 'The uninstall base belongs to another tenant or service');
      }
    }
  } catch (error) {
    return reject('fence_manifest_invalid', error.code ?? error.message);
  }
  if (!approval || !approval.fence || !sameFence(normalized.fence, approval.fence)) {
    return reject('tenant_fence_mismatch', 'The approval and manifest fences differ');
  }
  if (typeof approval.manifestDigest !== 'string' || approval.manifestDigest !== digestOf(normalized)) {
    return reject('fence_manifest_mismatch', 'The approval does not cover this manifest');
  }

  const fence = validateFence(normalized.fence);
  // A fresh session starts at epoch 0 and increments on account changes, so 0
  // is a valid approved epoch.
  if (!Number.isSafeInteger(expected.authorizationEpoch) || expected.authorizationEpoch < 0) {
    return reject('authorization_epoch_missing', 'The approved authorization epoch is required');
  }
  if (typeof expected.sessionHash !== 'string' || !SESSION_HASH.test(expected.sessionHash)) {
    return reject('session_evidence_missing', 'The approved session hash is required');
  }

  if (!isPlainObject(live) || live.v !== FENCE_CHECK_VERSION) {
    return reject('invalid_live_evidence', 'Live fence evidence is missing or has a bad version');
  }
  if (live.authenticated !== true) return reject('session_unauthenticated', 'No authenticated owner session');
  if (!integer(live.observedAt) || !integer(live.expiresAt)) {
    return reject('invalid_live_evidence', 'Live evidence needs observedAt and expiresAt');
  }
  if (live.observedAt > now) return reject('evidence_from_future', 'Live evidence is future-dated');
  if (now - live.observedAt > LIVE_EVIDENCE_MAX_AGE_SECONDS) {
    return reject('evidence_stale', 'Live evidence is older than 15 minutes');
  }
  if (live.expiresAt <= now) return reject('evidence_expired', 'Live evidence has expired');
  if (typeof live.siteId !== 'string' || !live.siteId) {
    return reject('invalid_live_evidence', 'Live evidence must name the selected site');
  }
  if (live.siteId !== fence.site.id) return reject('tenant_site_mismatch', 'A different site is selected');

  const session = live.session;
  if (!isPlainObject(session)) return reject('invalid_live_evidence', 'A live session is required');
  if (typeof session.hash !== 'string' || !SESSION_HASH.test(session.hash)) {
    return reject('invalid_live_evidence', 'The live session hash is invalid');
  }
  if (session.hash !== expected.sessionHash) return reject('session_mismatch', 'A different owner session is active');
  if (!Number.isSafeInteger(session.authorizationEpoch) || session.authorizationEpoch < 0) {
    return reject('invalid_live_evidence', 'The live authorization epoch is invalid');
  }
  if (session.authorizationEpoch !== expected.authorizationEpoch) {
    return reject('authorization_epoch_changed',
      'The owner re-authorized or changed account after this approval');
  }
  if (!integer(session.expiresAt) || session.expiresAt <= now) {
    return reject('session_expired', 'The owner session has expired');
  }
  if (!integer(session.ownerId) || session.ownerId !== fence.owner.id) {
    return reject('tenant_owner_mismatch', 'The authenticated GitHub owner differs from the fence');
  }
  if (typeof session.ownerLogin !== 'string' ||
      session.ownerLogin.toLowerCase() !== fence.owner.login.toLowerCase()) {
    return reject('tenant_owner_mismatch', 'The authenticated GitHub login differs from the fence');
  }
  if (typeof session.accountId !== 'string' || !ACCOUNT.test(session.accountId) ||
      session.accountId !== fence.account.accountId) {
    return reject('tenant_account_mismatch', 'The selected Cloudflare account differs from the fence');
  }

  const service = getService(normalized.service);
  const usedProviders = new Set();
  for (const entry of normalized.resources) {
    const descriptor = service.resources.find(resource => resource.key === entry.key);
    if (!descriptor || descriptor.manual) continue;
    if (normalized.kind === 'uninstall' &&
        (entry.disposition === 'retain' || entry.disposition === 'manual')) continue;
    usedProviders.add(descriptor.provider);
  }

  const grants = {};
  let grantExpiry = live.expiresAt;
  for (const provider of [...usedProviders].sort()) {
    const grant = grantFor(live, provider);
    if (!grant || grant.connected !== true) {
      return reject('grant_not_connected', 'The ' + provider + ' grant is not connected');
    }
    if (!integer(grant.expiresAt) || grant.expiresAt <= now) {
      return reject('grant_expired', 'The ' + provider + ' grant has expired');
    }
    const scopes = normalizeScopes(grant.scopes);
    if (!scopes) return reject('invalid_live_evidence', 'The ' + provider + ' scope list is invalid');
    grants[provider] = Object.freeze({ scopes: Object.freeze(scopes), expiresAt: grant.expiresAt });
    grantExpiry = Math.min(grantExpiry, grant.expiresAt);
  }

  const granted = Object.values(grants).flatMap(grant => grant.scopes);
  // Only providers used by this manifest's operations need a live grant. A
  // domain attach depends on an existing launch, but it must not demand the
  // GitHub grant again just because zip_launch is a service dependency.
  const missing = missingScopesForService(normalized.service, granted, {
    // Dependencies are already applied. The live check covers the service that
    // is writing now, not a prerequisite's historical grant.
    includeDependencies: false,
    providers: [...usedProviders]
  });
  if (missing.length) {
    return reject('grant_scope_missing', 'The live grant is missing scope(s): ' + missing.join(', '));
  }

  if (!Array.isArray(live.resources)) {
    return reject('invalid_live_evidence', 'Live resource evidence must be an array');
  }
  const liveByKey = new Map();
  for (const item of live.resources) {
    if (!isPlainObject(item) || typeof item.key !== 'string') {
      return reject('invalid_live_evidence', 'Every live resource needs a key');
    }
    if (liveByKey.has(item.key)) return reject('resource_duplicate', 'Duplicate live resource ' + item.key);
    liveByKey.set(item.key, item);
  }

  const checked = [];
  const expectedKeys = new Set();
  for (const entry of normalized.resources) {
    const descriptor = service.resources.find(resource => resource.key === entry.key);
    if (!descriptor || descriptor.manual) continue;
    if (normalized.kind === 'uninstall' &&
        (entry.disposition === 'retain' || entry.disposition === 'manual')) continue;
    expectedKeys.add(entry.key);
    const liveResource = liveByKey.get(entry.key);
    if (!liveResource) return reject('resource_not_found', 'No live resource for ' + entry.key);

    const sourceEntry = normalized.kind === 'uninstall'
      ? normalizedBase.resources.find(resource => resource.key === entry.key)
      : entry;
    if (!sourceEntry) return reject('resource_not_found', 'The base manifest has no ' + entry.key);

    let identity;
    try {
      identity = resourceIdentity({
        fence,
        serviceId: normalized.service,
        descriptor,
        params: sourceEntry.params
      });
    } catch (error) {
      return reject('resource_identity_invalid', entry.key + ': ' + (error.code ?? error.message));
    }

    if (liveResource.provider !== descriptor.provider) {
      return reject('resource_provider_mismatch', entry.key + ' belongs to another provider');
    }
    if (liveResource.name !== identity.providerName) {
      return reject('resource_identity_mismatch',
        entry.key + ' is not the deterministic resource ' + identity.providerName);
    }
    if (typeof liveResource.resourceId !== 'string' || !PROVIDER_RESOURCE_ID.test(liveResource.resourceId)) {
      return reject('resource_id_invalid', entry.key + ' has no usable provider id');
    }
    if (liveResource.identityDigest !== undefined && liveResource.identityDigest !== identity.identityDigest) {
      return reject('resource_identity_mismatch', entry.key + ' identity digest differs');
    }

    if (descriptor.provider === 'github') {
      if (!integer(liveResource.ownerId) || liveResource.ownerId !== fence.owner.id) {
        return reject('resource_owner_mismatch', entry.key + ' belongs to another GitHub owner');
      }
      if (typeof liveResource.ownerLogin !== 'string' ||
          liveResource.ownerLogin.toLowerCase() !== fence.owner.login.toLowerCase()) {
        return reject('resource_owner_mismatch', entry.key + ' belongs to another GitHub login');
      }
    } else if (descriptor.provider === 'cloudflare') {
      if (typeof liveResource.accountId !== 'string' ||
          liveResource.accountId !== fence.account.accountId) {
        return reject('resource_account_mismatch', entry.key + ' belongs to another Cloudflare account');
      }
    }

    checked.push(Object.freeze({
      key: entry.key,
      provider: descriptor.provider,
      name: identity.providerName,
      resourceId: liveResource.resourceId,
      identityDigest: identity.identityDigest
    }));
  }

  // Evidence for a retained or manual resource is allowed but not checked: an
  // uninstall still leaves those provider objects in place. Evidence for a
  // resource the manifest never names is an escalation and is refused.
  const manifestKeys = new Set(normalized.resources.map(entry => entry.key));
  for (const key of liveByKey.keys()) {
    if (!manifestKeys.has(key)) return reject('resource_unexpected', 'Live evidence includes ' + key);
  }

  const expiresAt = Math.min(live.expiresAt, session.expiresAt, grantExpiry,
    live.observedAt + LIVE_EVIDENCE_MAX_AGE_SECONDS);
  const payload = {
    v: FENCE_CHECK_VERSION,
    kind: 'live-tenant-authorization',
    fence,
    fenceDigest: fenceDigest(fence),
    sessionHash: session.hash,
    authorizationEpoch: session.authorizationEpoch,
    observedAt: live.observedAt,
    expiresAt,
    grants,
    resources: checked,
    requiredScopes: requiredScopesForService(normalized.service, {
      includeDependencies: false,
      providers: [...usedProviders]
    })
  };
  return deepFreeze({
    ok: true,
    ...payload,
    authorizationDigest: digestOf(payload)
  });
}

export function assertLiveFence(input = {}) {
  const result = verifyLiveFence(input);
  if (!result.ok) {
    fail('live_fence_refused', 'The live tenant fence was refused: ' + result.code,
      { code: result.code, detail: result.detail });
  }
  return result;
}

export function authorizationDigest(authorization) {
  if (!authorization || authorization.kind !== 'live-tenant-authorization') {
    fail('invalid_authorization', 'A live tenant authorization is required');
  }
  if (!isDigest(authorization.authorizationDigest)) {
    fail('invalid_authorization', 'The live authorization digest is missing');
  }
  return authorization.authorizationDigest;
}
