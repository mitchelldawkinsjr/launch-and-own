// Single-use write permits.
//
// The chain is deliberately narrow:
//
//   one WS2 approval  ->  one permit  ->  one adapter call
//
// A permit binds the approval, the manifest, the capability report, one
// operation identity and one fresh live tenant fence. It expires with the
// earliest of five minutes, the approval, the preflight report and the live
// evidence. It is consumed immediately before the adapter call under a unique
// constraint; a second use is a replay, not a retry.
//
// The wiring stream still owns the atomic database update. This module defines
// the values and checks; it never claims a write.

import { deepFreeze, digestOf, isDigest, canonicalJson } from '../ws2-provisioning/canonical.mjs';
import { validateManifest } from '../ws2-provisioning/manifest.mjs';
import { verifyApproval } from '../ws2-provisioning/approval.mjs';
import { getService } from '../ws2-provisioning/services.mjs';
import { resourceIdentity, sameFence, fenceDigest } from '../ws2-provisioning/identity.mjs';
import { assertLiveFence, verifyLiveFence } from './fencing.mjs';
import { fail } from './errors.mjs';

export const WRITE_PERMIT_VERSION = 1;
export const WRITE_PERMIT_KIND = 'launch-and-own-write-permit';
export const MAX_WRITE_PERMIT_LIFETIME_SECONDS = 300;

const NONCE = /^[a-f0-9]{32}$/;
const APPROVAL_ID = /^[a-f0-9]{32}$/;
const PERMIT_ID = /^[a-f0-9]{64}$/;
const PERMIT_KEYS = Object.freeze([
  'approvalDigest', 'approvalId', 'authorizationDigest', 'authorizationEpoch',
  'capabilityDigest', 'decision', 'expiresAt', 'fence', 'fenceDigest', 'idempotencyKey',
  'identityDigest', 'issuedAt', 'kind', 'manifestDigest', 'nonce', 'operationId',
  'permitDigest', 'permitId', 'provider', 'providerName', 'resourceKey', 'resourceKind',
  'service', 'sessionHash', 'singleUse', 'v'
]);

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exactKeys(value, expected) {
  if (!isPlainObject(value)) return false;
  return Object.keys(value).sort().join(',') === [...expected].sort().join(',');
}

function reject(code, detail) {
  return deepFreeze({ ok: false, code, detail: detail ?? null });
}

function resourceEntry(manifest, resourceKey) {
  const entry = manifest.resources.find(resource => resource.key === resourceKey);
  if (!entry) fail('write_permit_resource_missing', 'The manifest has no resource ' + resourceKey);
  return entry;
}

function sourceEntry(manifest, baseManifest, resourceKey) {
  if (manifest.kind !== 'uninstall') return resourceEntry(manifest, resourceKey);
  if (!baseManifest) fail('write_permit_base_required', 'An uninstall permit needs the base manifest');
  const normalizedBase = validateManifest(baseManifest);
  const entry = normalizedBase.resources.find(resource => resource.key === resourceKey);
  if (!entry) fail('write_permit_base_missing', 'The base manifest has no resource ' + resourceKey);
  return entry;
}

function operationFor(manifest, descriptor, operationId) {
  const expected = manifest.kind === 'uninstall'
    ? descriptor.operations.remove
    : descriptor.operations.apply;
  if (!expected || expected !== operationId) {
    fail('write_permit_operation_mismatch',
      'Operation ' + String(operationId) + ' is not the ' + manifest.kind + ' operation for ' + descriptor.key,
      { expected, actual: operationId });
  }
  return expected;
}

function identityFor({ manifest, baseManifest, descriptor, resourceKey }) {
  const entry = sourceEntry(manifest, baseManifest, resourceKey);
  return resourceIdentity({
    fence: manifest.fence,
    serviceId: manifest.service,
    descriptor,
    params: entry.params
  });
}

export function assertPermitIssuable({ approval, consumedApprovalIds = [] } = {}) {
  if (!approval || typeof approval !== 'object') {
    fail('invalid_approval', 'An approval is required before a write permit');
  }
  if (typeof approval.approvalId !== 'string' || !APPROVAL_ID.test(approval.approvalId)) {
    fail('invalid_approval', 'The approval id is invalid');
  }
  if (!Array.isArray(consumedApprovalIds)) {
    fail('invalid_approval_ledger', 'The consumed approval list must be an array');
  }
  if (consumedApprovalIds.includes(approval.approvalId)) {
    fail('approval_consumed', 'This approval was already used to issue a write permit');
  }
  return true;
}

export function buildWritePermit({
  manifest,
  approval,
  preflight,
  authorization,
  live,
  expected,
  resourceKey,
  operationId,
  nonce,
  now = Math.floor(Date.now() / 1000),
  ttlSeconds = MAX_WRITE_PERMIT_LIFETIME_SECONDS,
  baseManifest
} = {}) {
  if (!Number.isSafeInteger(now) || now < 1) fail('invalid_permit_time', 'now must be an epoch second');
  if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds < 1 ||
      ttlSeconds > MAX_WRITE_PERMIT_LIFETIME_SECONDS) {
    fail('invalid_permit_lifetime', 'A write permit may live at most five minutes');
  }
  if (typeof nonce !== 'string' || !NONCE.test(nonce)) {
    fail('invalid_permit_nonce', 'A write permit needs a 32-character hex nonce');
  }

  const normalized = validateManifest(manifest);
  const verified = verifyApproval({ approval, manifest: normalized, preflight, now, baseManifest });
  if (!verified.ok) {
    fail('write_permit_approval_invalid', 'The approval is not valid for this write',
      { code: verified.code, detail: verified.detail });
  }

  const service = getService(normalized.service);
  const descriptor = service.resources.find(resource => resource.key === resourceKey);
  if (!descriptor) fail('write_permit_resource_missing', 'Unknown resource ' + String(resourceKey));
  if (descriptor.manual) fail('write_permit_manual_resource', 'Manual steps do not receive write permits');
  const operation = operationFor(normalized, descriptor, operationId);
  const identity = identityFor({ manifest: normalized, baseManifest, descriptor, resourceKey });

  let auth = authorization;
  if (!auth && live) {
    auth = assertLiveFence({ manifest: normalized, baseManifest, approval, expected, live, now });
  }
  if (!auth || auth.ok !== true || auth.kind !== 'live-tenant-authorization' ||
      !isDigest(auth.authorizationDigest)) {
    fail('write_permit_authorization_invalid', 'A successful live tenant authorization is required');
  }
  if (!Number.isSafeInteger(auth.expiresAt) || auth.expiresAt <= now) {
    fail('write_permit_authorization_expired', 'The live tenant authorization has expired');
  }
  if (auth.fenceDigest !== fenceDigest(normalized.fence) ||
      !sameFence(auth.fence, normalized.fence)) {
    fail('write_permit_fence_mismatch', 'The live authorization belongs to another tenant');
  }
  if (!Array.isArray(auth.resources) ||
      !auth.resources.some(resource => resource.key === resourceKey &&
        resource.identityDigest === identity.identityDigest)) {
    fail('write_permit_identity_mismatch', 'The live authorization does not cover this resource identity');
  }

  const scopeEntry = approval.scope.resources.find(resource => resource.key === resourceKey);
  if (!scopeEntry || scopeEntry.identityDigest !== identity.identityDigest ||
      scopeEntry.operation !== operation) {
    fail('write_permit_scope_mismatch', 'The approval scope does not cover this operation');
  }

  const expiresAt = Math.min(
    now + ttlSeconds,
    approval.expiresAt,
    preflight.expiresAt,
    auth.expiresAt
  );
  if (expiresAt <= now) fail('write_permit_expired', 'The approval or evidence expires before the permit');

  const permitId = digestOf({
    v: WRITE_PERMIT_VERSION,
    kind: 'write-permit-id',
    approvalId: approval.approvalId,
    operationId: operation,
    resourceKey,
    identityDigest: identity.identityDigest,
    authorizationDigest: auth.authorizationDigest,
    nonce
  });
  if (!PERMIT_ID.test(permitId)) fail('invalid_permit_id', 'The derived permit id is invalid');

  const payload = {
    v: WRITE_PERMIT_VERSION,
    kind: WRITE_PERMIT_KIND,
    permitId,
    nonce,
    approvalId: approval.approvalId,
    approvalDigest: approval.approvalDigest,
    manifestDigest: digestOf(normalized),
    capabilityDigest: preflight.digest,
    decision: normalized.kind,
    fence: normalized.fence,
    fenceDigest: fenceDigest(normalized.fence),
    service: normalized.service,
    operationId: operation,
    resourceKey,
    resourceKind: descriptor.kind,
    provider: descriptor.provider,
    providerName: identity.providerName,
    identityDigest: identity.identityDigest,
    idempotencyKey: identity.idempotencyKey,
    authorizationDigest: auth.authorizationDigest,
    authorizationEpoch: auth.authorizationEpoch,
    sessionHash: auth.sessionHash,
    issuedAt: now,
    expiresAt,
    singleUse: true
  };
  return deepFreeze({ ...payload, permitDigest: digestOf(payload) });
}

export function verifyWritePermit({
  permit,
  manifest,
  approval,
  preflight,
  live,
  now = Math.floor(Date.now() / 1000),
  consumedPermitIds = [],
  approvalConsumed = false,
  baseManifest
} = {}) {
  if (!Number.isSafeInteger(now) || now < 1) return reject('invalid_permit_time');
  if (!exactKeys(permit, PERMIT_KEYS)) return reject('invalid_permit', 'Unexpected or missing permit fields');
  if (permit.v !== WRITE_PERMIT_VERSION || permit.kind !== WRITE_PERMIT_KIND) {
    return reject('invalid_permit', 'Unsupported permit version or kind');
  }
  if (permit.singleUse !== true) return reject('invalid_permit', 'A permit must be single use');
  if (!PERMIT_ID.test(permit.permitId ?? '') || !NONCE.test(permit.nonce ?? '')) {
    return reject('invalid_permit', 'The permit id or nonce is invalid');
  }
  if (!Number.isSafeInteger(permit.issuedAt) || !Number.isSafeInteger(permit.expiresAt) ||
      permit.expiresAt <= permit.issuedAt ||
      permit.expiresAt - permit.issuedAt > MAX_WRITE_PERMIT_LIFETIME_SECONDS) {
    return reject('invalid_permit_time');
  }
  if (now < permit.issuedAt) return reject('permit_not_yet_valid');
  if (now >= permit.expiresAt) return reject('permit_expired');
  if (approvalConsumed !== true) {
    return reject('approval_not_consumed', 'The approval was not consumed when the permit was issued');
  }
  if (!Array.isArray(consumedPermitIds)) return reject('invalid_permit_ledger');
  if (consumedPermitIds.includes(permit.permitId)) return reject('write_permit_consumed', 'This permit was already used');

  const { permitDigest: stored, ...envelope } = permit;
  try {
    if (!isDigest(stored) || digestOf(envelope) !== stored) return reject('permit_mismatch');
  } catch {
    return reject('permit_mismatch', 'The permit is not canonical');
  }

  let normalized;
  try {
    normalized = validateManifest(manifest);
  } catch (error) {
    return reject('permit_manifest_invalid', error.code ?? error.message);
  }
  if (!approval || approval.approvalId !== permit.approvalId ||
      approval.approvalDigest !== permit.approvalDigest) {
    return reject('permit_approval_mismatch');
  }
  if (digestOf(normalized) !== permit.manifestDigest) return reject('permit_manifest_changed');
  if (!preflight || preflight.digest !== permit.capabilityDigest) {
    return reject('permit_capability_changed');
  }
  if (!sameFence(normalized.fence, permit.fence) ||
      fenceDigest(normalized.fence) !== permit.fenceDigest) {
    return reject('permit_fence_mismatch');
  }
  const verified = verifyApproval({ approval, manifest: normalized, preflight, now, baseManifest });
  if (!verified.ok) return reject('permit_approval_invalid', verified.code);

  const service = getService(normalized.service);
  const descriptor = service.resources.find(resource => resource.key === permit.resourceKey);
  if (!descriptor) return reject('permit_resource_missing');
  if (descriptor.manual) return reject('permit_manual_resource');
  if (descriptor.provider !== permit.provider || descriptor.kind !== permit.resourceKind) {
    return reject('permit_resource_changed');
  }
  let operation;
  try {
    operation = operationFor(normalized, descriptor, permit.operationId);
  } catch (error) {
    return reject(error.code ?? 'permit_operation_mismatch');
  }
  let identity;
  try {
    identity = identityFor({ manifest: normalized, baseManifest, descriptor, resourceKey: permit.resourceKey });
  } catch (error) {
    return reject(error.code ?? 'permit_identity_changed');
  }
  if (identity.identityDigest !== permit.identityDigest ||
      identity.idempotencyKey !== permit.idempotencyKey ||
      identity.providerName !== permit.providerName ||
      operation !== permit.operationId) {
    return reject('permit_identity_changed');
  }

  if (!live) return reject('live_evidence_missing', 'Fresh live tenant evidence is required at consumption');
  // Re-read live authorization immediately before the write. The permit's
  // stored authorization digest is not evidence: the same fence, epoch, scopes
  // and deterministic resources are re-derived from the fresh snapshot.
  const authorization = verifyLiveFence({
    manifest: normalized,
    baseManifest,
    approval,
    expected: {
      authorizationEpoch: permit.authorizationEpoch,
      sessionHash: permit.sessionHash
    },
    live,
    now
  });
  if (!authorization.ok) return reject('permit_live_fence_changed', authorization.code);
  if (authorization.authorizationDigest !== permit.authorizationDigest) {
    return reject('permit_authorization_changed');
  }
  if (authorization.expiresAt < permit.expiresAt) {
    return reject('permit_authorization_expired', 'The fresh authorization expires before the permit');
  }

  return deepFreeze({
    ok: true,
    permitId: permit.permitId,
    approvalId: permit.approvalId,
    operationId: permit.operationId,
    resourceKey: permit.resourceKey,
    expiresAt: permit.expiresAt
  });
}

export function assertWritePermit(input = {}) {
  const result = verifyWritePermit(input);
  if (!result.ok) {
    fail('write_permit_refused', 'The write permit was refused: ' + result.code,
      { code: result.code, detail: result.detail });
  }
  return result;
}

export function consumeWritePermit({ permit, permitId, consumedPermitIds = [] } = {}) {
  const id = permitId ?? permit?.permitId;
  if (typeof id !== 'string' || !PERMIT_ID.test(id)) {
    fail('invalid_permit', 'A valid permit id is required');
  }
  if (!Array.isArray(consumedPermitIds)) fail('invalid_permit_ledger', 'The permit ledger must be an array');
  if (consumedPermitIds.includes(id)) {
    fail('write_permit_consumed', 'This permit was already consumed', { permitId: id });
  }
  return deepFreeze([...consumedPermitIds, id]);
}

export function isWritePermit(value) {
  return Boolean(value) && isPlainObject(value) &&
    value.v === WRITE_PERMIT_VERSION && value.kind === WRITE_PERMIT_KIND &&
    typeof value.permitId === 'string' && PERMIT_ID.test(value.permitId);
}

export function permitDigest(permit) {
  const { permitDigest: stored, ...envelope } = permit ?? {};
  return stored ?? digestOf(envelope);
}

export function canonicalPermit(permit) {
  return canonicalJson(permit);
}
