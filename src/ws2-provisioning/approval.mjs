// Exact approval binding.
//
// An approval is not a boolean and not a digest alone. It is a canonical
// envelope over: the tenant fence, the exact manifest (which itself contains
// typed resources, artifact bytes and cost/privacy/retention facts), the
// preflight report, the resource identity scope, the acknowledged manual steps,
// the decision kind and an expiry. Recomputing the digest from fresh inputs is
// the only accepted proof; a stored "approved: true" is never enough.
//
// A digest is also not consent. The adapter must still re-read live
// authorization immediately before a write (WS3 owns that fence).

import { canonicalJson, digestOf, deepFreeze, isDigest } from './canonical.mjs';
import { fail } from './errors.mjs';
import { sameFence, resourceIdentity } from './identity.mjs';
import { validateManifest } from './manifest.mjs';
import { getService, manualRequirements } from './services.mjs';
import { transitiveDependencies } from './graph.mjs';
import { assertPreflightMatches } from './capabilities.mjs';

export const APPROVAL_VERSION = 1;
export const APPROVAL_KIND = 'launch-and-own-provisioning-approval';
export const DECISION_KINDS = Object.freeze(['provision', 'update', 'uninstall']);
export const MAX_APPROVAL_LIFETIME_SECONDS = 60 * 60;
const APPROVAL_ID = /^[a-f0-9]{32}$/;

const ENVELOPE_KEYS = Object.freeze([
  'approvalDigest', 'approvalId', 'artifactDigest', 'capabilityDigest', 'decision',
  'expiresAt', 'factsDigest', 'fence', 'issuedAt', 'kind', 'manifestDigest',
  'manualSteps', 'scope', 'service', 'singleUse', 'v'
]);
const SCOPE_KEYS = Object.freeze([
  'dependencies', 'destructive', 'manual', 'resources', 'retained'
]);

const isPlainObject = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

function exactKeys(value, expected, code, label) {
  if (!isPlainObject(value)) return false;
  return Object.keys(value).sort().join(',') === [...expected].sort().join(',');
}

function assertTime(issuedAt, expiresAt) {
  if (!Number.isSafeInteger(issuedAt) || issuedAt < 1) fail('invalid_approval_time', 'issuedAt must be an epoch second');
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= issuedAt) fail('invalid_approval_time', 'expiresAt must follow issuedAt');
  if (expiresAt - issuedAt > MAX_APPROVAL_LIFETIME_SECONDS) {
    fail('invalid_approval_time', 'An approval may live at most one hour');
  }
}

function artifactDigestOf(manifest) {
  return manifest.artifact.digest ?? digestOf(manifest.artifact);
}

function identitiesFor(manifest, baseManifest) {
  const service = getService(manifest.service);
  const source = manifest.kind === 'uninstall' ? baseManifest : manifest;
  if (!source) fail('base_required', 'An uninstall approval needs the base manifest');
  if (manifest.kind === 'uninstall' && digestOf(validateManifest(source)) !== manifest.base.manifestDigest) {
    fail('base_changed', 'The uninstall base manifest no longer matches');
  }
  const byKey = new Map(source.resources.map(entry => [entry.key, entry]));
  const identities = [];
  for (const entry of manifest.resources) {
    const descriptor = service.resources.find(resource => resource.key === entry.key);
    if (descriptor.manual) {
      identities.push(deepFreeze({
        key: descriptor.key,
        identityDigest: null,
        providerName: null,
        ownership: descriptor.ownership,
        operation: null,
        disposition: manifest.kind === 'uninstall' ? entry.disposition : null
      }));
      continue;
    }
    const sourceEntry = byKey.get(entry.key);
    if (!sourceEntry) fail('base_changed', 'Uninstall resource ' + entry.key + ' is absent from the base manifest');
    if (manifest.kind === 'uninstall' && descriptor.uninstall.disposition === 'manual') {
      identities.push(deepFreeze({
        key: descriptor.key, identityDigest: null, providerName: null,
        ownership: descriptor.ownership, operation: null, disposition: 'manual'
      }));
      continue;
    }
    const identity = resourceIdentity({
      fence: source.fence,
      serviceId: manifest.service,
      descriptor,
      params: sourceEntry.params
    });
    identities.push(deepFreeze({
      key: descriptor.key,
      identityDigest: identity.identityDigest,
      providerName: identity.providerName,
      ownership: descriptor.ownership,
      operation: manifest.kind === 'uninstall'
        ? (entry.disposition === 'delete' ? descriptor.operations.remove ?? null : null)
        : descriptor.operations.apply,
      disposition: manifest.kind === 'uninstall' ? entry.disposition : null
    }));
  }
  return identities.sort((a, b) => a.key.localeCompare(b.key));
}

export function approvalScope({ manifest, preflight, baseManifest }) {
  const normalized = validateManifest(manifest);
  const resources = identitiesFor(normalized, baseManifest);
  const manual = manualRequirements(normalized.service).map(step => step.id).sort();
  const destructive = normalized.kind === 'uninstall'
    ? resources
      .filter(item => item.disposition === 'delete' || item.disposition === 'cascade')
      .map(item => item.key)
      .sort()
    : [];
  const retained = normalized.kind === 'uninstall'
    ? resources.filter(item => item.disposition === 'retain').map(item => item.key).sort()
    : [];
  return deepFreeze({
    resources,
    dependencies: transitiveDependencies(normalized.service),
    destructive,
    retained,
    manual
  });
}

function buildEnvelope({ manifest, preflight, approvalId, issuedAt, expiresAt, baseManifest }) {
  const normalized = validateManifest(manifest);
  if (!APPROVAL_ID.test(approvalId ?? '')) {
    fail('invalid_approval_id', 'approvalId must be 32 lowercase hex characters');
  }
  assertTime(issuedAt, expiresAt);
  if (preflight.manifestDigest !== digestOf(normalized)) {
    fail('preflight_manifest_mismatch', 'The preflight report belongs to a different manifest');
  }
  if (!sameFence(preflight.fence, normalized.fence)) {
    fail('fence_mismatch', 'The preflight report belongs to a different tenant fence');
  }
  if (preflight.status === 'blocked' || preflight.status === 'stale_evidence' ||
      preflight.status === 'fence_mismatch') {
    fail('preflight_not_ready', 'Preflight is not ready for approval', { status: preflight.status });
  }
  const acknowledged = [...normalized.facts.manualStepsAcknowledged].sort();
  const requiredManual = manualRequirements(normalized.service).map(step => step.id).sort();
  if (acknowledged.join(',') !== requiredManual.join(',')) {
    fail('manual_steps_not_acknowledged',
      'Every outstanding manual step must be acknowledged before approval',
      { expected: requiredManual, actual: acknowledged });
  }
  const scope = approvalScope({ manifest: normalized, preflight, baseManifest });
  return {
    v: APPROVAL_VERSION,
    kind: APPROVAL_KIND,
    decision: normalized.kind,
    approvalId,
    fence: normalized.fence,
    service: normalized.service,
    manifestDigest: digestOf(normalized),
    capabilityDigest: preflight.digest,
    factsDigest: digestOf(normalized.facts),
    artifactDigest: artifactDigestOf(normalized),
    scope,
    manualSteps: scope.manual,
    issuedAt,
    expiresAt,
    singleUse: true
  };
}

export function buildApprovalRequest({
  manifest, preflight, approvalId, issuedAt, expiresAt, baseManifest
} = {}) {
  const envelope = buildEnvelope({ manifest, preflight, approvalId, issuedAt, expiresAt, baseManifest });
  return deepFreeze({ ...envelope, approvalDigest: digestOf(envelope) });
}

function reject(code, detail) {
  return deepFreeze({ ok: false, code, detail: detail ?? null });
}

export function verifyApproval({
  approval, manifest, preflight, now = Math.floor(Date.now() / 1000),
  consumedApprovalIds = [], baseManifest
} = {}) {
  if (!Number.isSafeInteger(now) || now < 1) return reject('invalid_approval_time');
  if (!isPlainObject(approval) || !exactKeys(approval, ENVELOPE_KEYS, 'invalid_approval', 'approval')) {
    return reject('invalid_approval', 'The approval envelope has unexpected or missing fields');
  }
  if (approval.v !== APPROVAL_VERSION || approval.kind !== APPROVAL_KIND) {
    return reject('invalid_approval', 'Unsupported approval version or kind');
  }
  if (approval.singleUse !== true) return reject('invalid_approval', 'Approvals must be single use');
  if (!DECISION_KINDS.includes(approval.decision)) return reject('invalid_approval', 'Unknown decision');
  if (!APPROVAL_ID.test(approval.approvalId)) return reject('invalid_approval', 'Invalid approval id');
  if (!exactKeys(approval.scope, SCOPE_KEYS, 'invalid_approval', 'scope')) {
    return reject('invalid_approval', 'The approval scope has unexpected or missing fields');
  }
  for (const key of SCOPE_KEYS) {
    if (!Array.isArray(approval.scope[key])) {
      return reject('invalid_approval', 'The approval scope.' + key + ' must be an array');
    }
  }
  if (!Array.isArray(approval.manualSteps) ||
      approval.manualSteps.some(step => typeof step !== 'string')) {
    return reject('invalid_approval', 'The approval manualSteps must be an array of step ids');
  }
  if (!Number.isSafeInteger(approval.issuedAt) || !Number.isSafeInteger(approval.expiresAt) ||
      approval.expiresAt <= approval.issuedAt ||
      approval.expiresAt - approval.issuedAt > MAX_APPROVAL_LIFETIME_SECONDS) {
    return reject('invalid_approval_time');
  }
  if (now < approval.issuedAt) return reject('approval_not_yet_valid');
  if (now >= approval.expiresAt) return reject('approval_expired');

  let normalized;
  try {
    normalized = validateManifest(manifest);
  } catch (error) {
    return reject('manifest_changed', error.code ?? 'invalid_manifest');
  }
  if (normalized.kind !== approval.decision) return reject('decision_mismatch');
  if (!sameFence(normalized.fence, approval.fence)) return reject('fence_mismatch');
  if (digestOf(normalized) !== approval.manifestDigest) return reject('manifest_changed');
  if (digestOf(normalized.facts) !== approval.factsDigest) return reject('facts_changed');
  if (artifactDigestOf(normalized) !== approval.artifactDigest) return reject('artifact_changed');

  if (!preflight || preflight.digest !== approval.capabilityDigest) return reject('capability_changed');
  if (preflight.manifestDigest !== approval.manifestDigest) return reject('preflight_manifest_mismatch');
  if (preflight.expiresAt <= now) return reject('preflight_stale');
  // A digest field is not evidence. Recompute the report from its payload and
  // re-check the manifest, fence and expiry before trusting it.
  try {
    assertPreflightMatches(preflight, normalized, now);
  } catch (error) {
    return reject(error.code ?? 'capability_changed', error.message);
  }
  if (preflight.status !== 'ready' && preflight.status !== 'needs_manual_step') {
    return reject('preflight_not_ready', 'Preflight is ' + String(preflight.status));
  }

  let expectedScope;
  try {
    expectedScope = approvalScope({ manifest: normalized, preflight, baseManifest });
  } catch (error) {
    return reject(error.code === 'base_required' ? 'base_missing' : 'base_changed');
  }
  try {
    if (canonicalJson(expectedScope) !== canonicalJson(approval.scope)) return reject('scope_changed');
    if (canonicalJson([...approval.manualSteps].sort()) !== canonicalJson(expectedScope.manual)) {
      return reject('scope_changed');
    }
  } catch {
    return reject('invalid_approval', 'The approval scope is not canonical');
  }

  const { approvalDigest, ...envelope } = approval;
  try {
    if (!isDigest(approvalDigest) || digestOf(envelope) !== approvalDigest) {
      return reject('approval_mismatch');
    }
  } catch {
    return reject('approval_mismatch', 'The approval envelope is not canonical');
  }
  if (consumedApprovalIds.includes(approval.approvalId)) return reject('approval_consumed');

  return deepFreeze({ ok: true, approvalId: approval.approvalId, decision: approval.decision });
}

export function approvalDigest(approval) {
  const { approvalDigest: stored, ...envelope } = approval;
  return stored ?? digestOf(envelope);
}

export const APPROVAL_ENVELOPE_KEYS = ENVELOPE_KEYS;
export const APPROVAL_SCOPE_KEYS = SCOPE_KEYS;
