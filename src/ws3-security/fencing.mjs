// Live tenant fencing.
//
// An approval binds a tenant fence, but a stored fence is not evidence that the
// current session still belongs to that tenant. Immediately before each write
// the wiring stream must collect fresh, fenced evidence and pass it here:
//
//   - the authenticated owner and selected Cloudflare account still match;
//   - the session and its authorization epoch still match the approved epoch;
//   - the live grant still covers the operation's provider scopes;
//   - the operation target and its prerequisites are in the fenced namespace.
//
// Initial provisioning is the normal case, not an exception: a create target is
// provider-confirmed absent. A mutation or deletion target must already exist
// with its provider ID. A content upsert (file commit, schema apply, hostname
// attach, preview-policy read) may start absent but still requires its declared
// prerequisite resources and applied service dependencies.
//
// A mismatch is a refusal, never a warning. The returned stable facts are the
// authorization half of a WS3 write permit; observation timestamps are checked
// for freshness on every read, not compared across reads.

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
import { getOperation } from '../ws2-provisioning/operations.mjs';
import { transitiveDependencies } from '../ws2-provisioning/graph.mjs';
import { missingScopesForGrants, requiredScopesForService } from './scopes.mjs';
import { fail } from './errors.mjs';

export const FENCE_CHECK_VERSION = 1;
export const LIVE_EVIDENCE_MAX_AGE_SECONDS = 900;
export const AUTHORIZATION_FACTS_KIND = 'live-tenant-authorization-facts';

// These operations have a mutate/read effect in WS2 but create their own state
// in a parent object. Their first execution has no target ID to find yet.
export const ABSENT_TARGET_ALLOWED = Object.freeze([
  'github.files.commit',
  'cloudflare.pages.domain.attach',
  'cloudflare.d1.schema.apply',
  'cloudflare.pages.preview_policy.verify'
]);

const ABSENT_ALLOWED = new Set(ABSENT_TARGET_ALLOWED);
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

function operationFor(manifest, descriptor, requestedOperation) {
  const expected = manifest.kind === 'uninstall'
    ? descriptor.operations.remove
    : descriptor.operations.apply;
  if (!requestedOperation) return expected;
  if (!expected || requestedOperation !== expected) {
    fail('fence_operation_mismatch',
      'Operation ' + requestedOperation + ' is not the ' + manifest.kind + ' operation for ' + descriptor.key,
      { expected, actual: requestedOperation });
  }
  return expected;
}

function targetMayBeAbsent(operationId) {
  if (!operationId) return false;
  const operation = getOperation(operationId);
  return operation.effect === 'create' || ABSENT_ALLOWED.has(operationId);
}

function sourceEntry(manifest, baseManifest, key) {
  if (manifest.kind !== 'uninstall') {
    return manifest.resources.find(entry => entry.key === key) ?? null;
  }
  return baseManifest.resources.find(entry => entry.key === key) ?? null;
}

function checkResource({
  key, descriptor, identity, liveResource, foundRequired, fence
}) {
  if (!liveResource) {
    return reject('resource_not_found', 'No live evidence for ' + key);
  }
  if (liveResource.found !== undefined && typeof liveResource.found !== 'boolean') {
    return reject('invalid_live_evidence', 'Live resource ' + key + ' has a non-boolean found flag');
  }
  const found = liveResource.found !== false;
  if (liveResource.provider !== descriptor.provider) {
    return reject('resource_provider_mismatch', key + ' belongs to another provider');
  }
  if (liveResource.name !== identity.providerName) {
    return reject('resource_identity_mismatch',
      key + ' is not the deterministic resource ' + identity.providerName);
  }
  if (liveResource.identityDigest !== undefined &&
      liveResource.identityDigest !== identity.identityDigest) {
    return reject('resource_identity_mismatch', key + ' identity digest differs');
  }

  if (!found) {
    if (foundRequired) {
      return reject('resource_not_found', key + ' is absent but this operation requires it');
    }
    if (liveResource.resourceId !== undefined && liveResource.resourceId !== null) {
      return reject('resource_absent_with_id', key + ' claims absence but carries a provider id');
    }
  } else if (typeof liveResource.resourceId !== 'string' ||
      !PROVIDER_RESOURCE_ID.test(liveResource.resourceId)) {
    return reject('resource_id_invalid', key + ' has no usable provider id');
  }

  if (descriptor.provider === 'github') {
    if (!integer(liveResource.ownerId) || liveResource.ownerId !== fence.owner.id) {
      return reject('resource_owner_mismatch', key + ' belongs to another GitHub owner');
    }
    if (typeof liveResource.ownerLogin !== 'string' ||
        liveResource.ownerLogin.toLowerCase() !== fence.owner.login.toLowerCase()) {
      return reject('resource_owner_mismatch', key + ' belongs to another GitHub login');
    }
  } else if (descriptor.provider === 'cloudflare') {
    if (typeof liveResource.accountId !== 'string' ||
        liveResource.accountId !== fence.account.accountId) {
      return reject('resource_account_mismatch', key + ' belongs to another Cloudflare account');
    }
  }

  return deepFreeze({
    ok: true,
    checked: Object.freeze({
      key,
      provider: descriptor.provider,
      name: identity.providerName,
      found,
      resourceId: found ? liveResource.resourceId : null,
      identityDigest: identity.identityDigest
    })
  });
}

export function verifyLiveFence({
  manifest,
  baseManifest,
  approval,
  expected = {},
  live,
  resourceKey = null,
  operationId = null,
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
  if (normalized.kind !== 'uninstall') {
    const dependencies = transitiveDependencies(normalized.service);
    if (dependencies.length) {
      if (!Array.isArray(live.appliedServices) ||
          live.appliedServices.some(id => typeof id !== 'string')) {
        return reject('service_state_missing',
          'Live evidence must name the applied service dependencies for ' + normalized.service);
      }
      for (const dependency of dependencies) {
        if (!live.appliedServices.includes(dependency)) {
          return reject('service_dependency_missing',
            'Service ' + normalized.service + ' requires applied ' + dependency);
        }
      }
    }
  }

  let targetDescriptor = null;
  let targetOperation = null;
  if (resourceKey !== null && resourceKey !== undefined) {
    targetDescriptor = service.resources.find(descriptor => descriptor.key === resourceKey);
    if (!targetDescriptor) return reject('resource_not_found', 'Unknown resource ' + resourceKey);
    if (targetDescriptor.manual) return reject('resource_not_found', 'Manual resources have no provider write');
    try {
      targetOperation = operationFor(normalized, targetDescriptor, operationId);
    } catch (error) {
      return reject(error.code ?? 'fence_operation_mismatch', error.message);
    }
  } else if (operationId !== null && operationId !== undefined) {
    return reject('resource_not_found', 'An operationId requires its resourceKey');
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

  const keysToCheck = new Map();
  if (targetDescriptor) {
    keysToCheck.set(targetDescriptor.key, {
      descriptor: targetDescriptor,
      foundRequired: !targetMayBeAbsent(targetOperation)
    });
    if (normalized.kind !== 'uninstall') {
      for (const dependency of targetDescriptor.dependsOn) {
        const descriptor = service.resources.find(resource => resource.key === dependency);
        if (!descriptor) continue;
        keysToCheck.set(dependency, { descriptor, foundRequired: true });
      }
    }
  } else {
    for (const entry of normalized.resources) {
      const descriptor = service.resources.find(resource => resource.key === entry.key);
      if (!descriptor || descriptor.manual) continue;
      if (normalized.kind === 'uninstall' &&
          (entry.disposition === 'retain' || entry.disposition === 'manual')) continue;
      const operation = normalized.kind === 'uninstall'
        ? descriptor.operations.remove
        : descriptor.operations.apply;
      keysToCheck.set(entry.key, { descriptor, foundRequired: !targetMayBeAbsent(operation) });
    }
  }

  // An operation-scoped fence needs the writing provider's grant. Prerequisite
  // resources are read as evidence; they are not written by this operation and
  // must not turn into a second provider authorization.
  const usedProviders = targetDescriptor
    ? new Set([targetDescriptor.provider])
    : new Set([...keysToCheck.values()].map(item => item.descriptor.provider));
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
    grants[provider] = Object.freeze({ connected: true, scopes: Object.freeze(scopes), expiresAt: grant.expiresAt });
    grantExpiry = Math.min(grantExpiry, grant.expiresAt);
  }

  const missing = missingScopesForGrants(normalized.service, grants, {
    includeDependencies: false,
    providers: [...usedProviders]
  });
  if (missing.length) {
    return reject('grant_scope_missing', 'The live grant is missing scope(s): ' + missing.join(', '));
  }

  const checked = [];
  for (const [key, requirement] of keysToCheck) {
    const entry = sourceEntry(normalized, normalizedBase, key);
    if (!entry) return reject('resource_not_found', 'The base manifest has no ' + key);
    let identity;
    try {
      identity = resourceIdentity({
        fence,
        serviceId: normalized.service,
        descriptor: requirement.descriptor,
        params: entry.params
      });
    } catch (error) {
      return reject('resource_identity_invalid', key + ': ' + (error.code ?? error.message));
    }
    const checkedResource = checkResource({
      key,
      descriptor: requirement.descriptor,
      identity,
      liveResource: liveByKey.get(key),
      foundRequired: requirement.foundRequired,
      fence
    });
    if (!checkedResource.ok) return checkedResource;
    checked.push(checkedResource.checked);
  }

  // Evidence for a retained or manual resource is allowed but not checked. An
  // operation-scoped fence may also carry evidence for other manifest resources.
  const manifestKeys = new Set(normalized.resources.map(entry => entry.key));
  for (const key of liveByKey.keys()) {
    if (!manifestKeys.has(key)) return reject('resource_unexpected', 'Live evidence includes ' + key);
  }

  checked.sort((a, b) => a.key.localeCompare(b.key));
  const expiresAt = Math.min(live.expiresAt, session.expiresAt, grantExpiry,
    live.observedAt + LIVE_EVIDENCE_MAX_AGE_SECONDS);
  const stableGrants = Object.fromEntries(Object.entries(grants)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([provider, grant]) => [provider, Object.freeze({ scopes: grant.scopes })]));
  const payload = {
    v: FENCE_CHECK_VERSION,
    kind: 'live-tenant-authorization',
    fence,
    fenceDigest: fenceDigest(fence),
    sessionHash: session.hash,
    authorizationEpoch: session.authorizationEpoch,
    siteId: live.siteId,
    service: normalized.service,
    resourceKey: targetDescriptor ? targetDescriptor.key : null,
    operationId: targetOperation,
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
    authorizationDigest: digestOf(payload),
    authorizationFactsDigest: digestOf({
      v: FENCE_CHECK_VERSION,
      kind: AUTHORIZATION_FACTS_KIND,
      fence,
      fenceDigest: payload.fenceDigest,
      sessionHash: session.hash,
      authorizationEpoch: session.authorizationEpoch,
      siteId: live.siteId,
      service: normalized.service,
      resourceKey: payload.resourceKey,
      operationId: payload.operationId,
      grants: stableGrants,
      resources: checked,
      requiredScopes: payload.requiredScopes
    })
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

export function authorizationFacts(authorization) {
  if (!authorization || authorization.kind !== 'live-tenant-authorization') {
    fail('invalid_authorization', 'A live tenant authorization is required');
  }
  if (!Array.isArray(authorization.resources) || !isPlainObject(authorization.grants)) {
    fail('invalid_authorization', 'The live authorization facts are incomplete');
  }
  const grants = Object.fromEntries(Object.entries(authorization.grants)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([provider, grant]) => [provider, Object.freeze({
      scopes: Object.freeze([...(grant.scopes ?? [])].sort())
    })]));
  return deepFreeze({
    v: FENCE_CHECK_VERSION,
    kind: AUTHORIZATION_FACTS_KIND,
    fence: authorization.fence,
    fenceDigest: authorization.fenceDigest,
    sessionHash: authorization.sessionHash,
    authorizationEpoch: authorization.authorizationEpoch,
    siteId: authorization.siteId,
    service: authorization.service,
    resourceKey: authorization.resourceKey,
    operationId: authorization.operationId,
    grants,
    resources: authorization.resources,
    requiredScopes: authorization.requiredScopes
  });
}

export function authorizationFactsDigest(authorization) {
  return digestOf(authorizationFacts(authorization));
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
