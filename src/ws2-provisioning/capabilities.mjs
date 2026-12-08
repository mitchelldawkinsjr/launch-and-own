// Capability and preflight report.
//
// Preflight is a pure projection of provider evidence that the caller already
// collected server-side. It never calls a provider, never reads a secret and
// never mutates anything. Its only job is to answer, before an owner is asked to
// approve: which declared capability is present, which is missing, and which
// owner action is still outstanding.
//
// The caller must supply a fresh, fenced snapshot. A digest is not consent; the
// approval builder binds this report and the adapter must re-check live
// authorization immediately before each write.

import { digestOf, canonicalJson, deepFreeze } from './canonical.mjs';
import { fail } from './errors.mjs';
import { validateFence, sameFence } from './identity.mjs';
import { validateManifest } from './manifest.mjs';
import { getService } from './services.mjs';

export const PREFLIGHT_VERSION = 1;
export const DEFAULT_MAX_EVIDENCE_AGE_SECONDS = 15 * 60;
export const PREFLIGHT_STATUSES = Object.freeze([
  'ready', 'needs_manual_step', 'blocked', 'stale_evidence', 'fence_mismatch'
]);

const SCHEMA = /^[a-z][a-z0-9_.:-]{0,80}$/;
const FEATURE = /^[a-z][a-z0-9_]{0,63}$/;

const isPlainObject = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

function strings(value, label) {
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string' || !SCHEMA.test(item))) {
    fail('invalid_capability_snapshot', label + ' must be an array of scope ids');
  }
  return Object.freeze([...new Set(value)].sort());
}

function providerEvidence(provider, raw, fence) {
  if (!isPlainObject(raw)) fail('invalid_capability_snapshot', 'providers.' + provider + ' is required');
  if (raw.provider !== undefined && raw.provider !== provider) {
    fail('invalid_capability_snapshot', 'providers.' + provider + '.provider disagrees with its key');
  }
  if (typeof raw.connected !== 'boolean') {
    fail('invalid_capability_snapshot', 'providers.' + provider + '.connected must be boolean');
  }
  if (!['free', 'paid', 'unknown'].includes(raw.plan)) {
    fail('invalid_capability_snapshot', 'providers.' + provider + '.plan is invalid');
  }
  const scopes = strings(raw.scopes ?? [], 'providers.' + provider + '.scopes');
  const features = raw.features ?? {};
  if (!isPlainObject(features)) {
    fail('invalid_capability_snapshot', 'providers.' + provider + '.features must be an object');
  }
  for (const [key, value] of Object.entries(features)) {
    if (!FEATURE.test(key) || typeof value !== 'boolean') {
      fail('invalid_capability_snapshot', 'providers.' + provider + '.features is invalid');
    }
  }
  if (provider === 'cloudflare' && raw.accountId !== undefined && raw.accountId !== fence.account.accountId) {
    fail('account_mismatch', 'The capability snapshot belongs to a different Cloudflare account');
  }
  return deepFreeze({
    connected: raw.connected,
    plan: raw.plan,
    scopes,
    features: Object.freeze({ ...features })
  });
}

export function validateCapabilitySnapshot(snapshot, fence) {
  if (!isPlainObject(snapshot)) fail('invalid_capability_snapshot', 'A capability snapshot is required');
  const keys = Object.keys(snapshot).sort().join(',');
  if (keys !== 'expiresAt,fence,observedAt,providers,v') {
    fail('invalid_capability_snapshot', 'Capability snapshot has unexpected or missing fields');
  }
  if (snapshot.v !== PREFLIGHT_VERSION) fail('invalid_capability_snapshot', 'Unsupported snapshot version');
  const snapshotFence = validateFence(snapshot.fence);
  if (!Number.isSafeInteger(snapshot.observedAt) || snapshot.observedAt < 1) {
    fail('invalid_capability_snapshot', 'observedAt must be an epoch second');
  }
  if (!Number.isSafeInteger(snapshot.expiresAt) || snapshot.expiresAt <= snapshot.observedAt) {
    fail('invalid_capability_snapshot', 'expiresAt must be after observedAt');
  }
  if (!isPlainObject(snapshot.providers)) fail('invalid_capability_snapshot', 'providers is required');
  const providerKeys = Object.keys(snapshot.providers).sort().join(',');
  if (providerKeys !== 'cloudflare,github') {
    fail('invalid_capability_snapshot', 'providers must contain exactly github and cloudflare');
  }
  return deepFreeze({
    v: PREFLIGHT_VERSION,
    fence: snapshotFence,
    observedAt: snapshot.observedAt,
    expiresAt: snapshot.expiresAt,
    providers: {
      github: providerEvidence('github', snapshot.providers.github, snapshotFence),
      cloudflare: providerEvidence('cloudflare', snapshot.providers.cloudflare, snapshotFence)
    }
  });
}

function requirementId(requirement) {
  switch (requirement.kind) {
    case 'connection': return 'connection:' + requirement.provider;
    case 'scope': return 'scope:' + requirement.provider + ':' + requirement.values.join('|');
    case 'feature': return 'feature:' + requirement.provider + ':' + requirement.value;
    case 'manual': return 'manual:' + requirement.id;
    default: return 'unknown:' + canonicalJson(requirement);
  }
}

function requirementSort(a, b) {
  return a.id.localeCompare(b.id);
}

function evaluateRequirement(requirement, evidence, stale, acknowledged) {
  if (requirement.kind === 'manual') {
    const isAcknowledged = acknowledged.includes(requirement.id);
    return {
      id: requirementId(requirement),
      kind: 'manual',
      provider: null,
      target: requirement.id,
      state: isAcknowledged ? 'satisfied' : 'manual',
      code: isAcknowledged ? null : 'manual_step_required:' + requirement.id,
      description: requirement.description
    };
  }
  const provider = evidence[requirement.provider];
  if (!provider) {
    return {
      id: requirementId(requirement), kind: requirement.kind, provider: requirement.provider,
      target: requirement.values?.join('|') ?? requirement.value ?? null,
      state: 'missing', code: 'provider_unknown:' + requirement.provider
    };
  }
  if (stale) {
    return {
      id: requirementId(requirement), kind: requirement.kind, provider: requirement.provider,
      target: requirement.values?.join('|') ?? requirement.value ?? null,
      state: 'unknown', code: 'evidence_stale'
    };
  }
  if (requirement.kind === 'connection') {
    return {
      id: requirementId(requirement), kind: 'connection', provider: requirement.provider, target: null,
      state: provider.connected ? 'satisfied' : 'missing',
      code: provider.connected ? null : 'provider_not_connected'
    };
  }
  if (requirement.kind === 'scope') {
    const present = requirement.mode === 'any'
      ? requirement.values.some(scope => provider.scopes.includes(scope))
      : requirement.values.every(scope => provider.scopes.includes(scope));
    return {
      id: requirementId(requirement), kind: 'scope', provider: requirement.provider,
      target: requirement.values.join(requirement.mode === 'any' ? ' | ' : ' & '),
      state: present ? 'satisfied' : 'missing',
      code: present ? null : 'scope_missing:' + requirement.values.join('|')
    };
  }
  if (requirement.kind === 'feature') {
    const present = provider.features[requirement.value] === true;
    return {
      id: requirementId(requirement), kind: 'feature', provider: requirement.provider,
      target: requirement.value,
      state: present ? 'satisfied' : 'missing',
      code: present ? null : 'feature_unavailable:' + requirement.value
    };
  }
  return {
    id: requirementId(requirement), kind: requirement.kind, provider: requirement.provider,
    target: null, state: 'unknown', code: 'unknown_requirement'
  };
}

export function buildPreflightReport({
  manifest, capabilitySnapshot, now = Math.floor(Date.now() / 1000),
  maxAgeSeconds = DEFAULT_MAX_EVIDENCE_AGE_SECONDS
} = {}) {
  const normalized = validateManifest(manifest);
  if (!Number.isSafeInteger(now) || now < 1) fail('invalid_preflight_time', 'now must be an epoch second');
  if (!Number.isSafeInteger(maxAgeSeconds) || maxAgeSeconds < 30 || maxAgeSeconds > 3600) {
    fail('invalid_preflight_time', 'maxAgeSeconds must be 30..3600');
  }
  const snapshot = validateCapabilitySnapshot(capabilitySnapshot, normalized.fence);
  const service = getService(normalized.service);

  const fenceMatch = sameFence(snapshot.fence, normalized.fence);
  const age = now - snapshot.observedAt;
  const staleEvidence = age < 0 || age >= maxAgeSeconds || snapshot.expiresAt <= now;
  const stale = !fenceMatch || staleEvidence;
  const acknowledged = normalized.facts.manualStepsAcknowledged;
  const requirements = [];

  for (const requirement of service.requires) {
    requirements.push(evaluateRequirement(requirement, snapshot.providers, stale, acknowledged));
  }
  for (const entry of normalized.resources) {
    const descriptor = service.resources.find(resource => resource.key === entry.key);
    for (const requirement of descriptor.requires) {
      requirements.push(evaluateRequirement(requirement, snapshot.providers, stale, acknowledged));
    }
  }

  const unique = new Map();
  for (const requirement of requirements) {
    // Two resources can require the same scope. Report it once, but keep every
    // requirement kind distinct so the UI can explain it.
    if (!unique.has(requirement.id)) unique.set(requirement.id, requirement);
  }
  const sorted = [...unique.values()].sort(requirementSort);
  const missing = sorted.filter(item => item.state === 'missing');
  const manualSteps = sorted.filter(item => item.state === 'manual');
  const blockingCodes = [...new Set([
    ...(fenceMatch ? [] : ['fence_mismatch']),
    ...(staleEvidence ? ['evidence_stale'] : []),
    ...missing.map(item => item.code).filter(Boolean),
    ...manualSteps.map(item => item.code).filter(Boolean)
  ])].sort();

  let status;
  if (!fenceMatch) status = 'fence_mismatch';
  else if (staleEvidence) status = 'stale_evidence';
  else if (missing.length) status = 'blocked';
  else if (manualSteps.length) status = 'needs_manual_step';
  else status = 'ready';

  // The report may not outlive either piece of evidence: the provider snapshot
  // expiry or the configured maximum age measured from observedAt. Binding only
  // to snapshot.expiresAt would let evidence that already failed the age check
  // at build time become acceptable at a later approval check.
  const evidenceExpiresAt = Math.min(snapshot.expiresAt, snapshot.observedAt + maxAgeSeconds);

  const payload = {
    v: PREFLIGHT_VERSION,
    kind: 'capability-preflight-report',
    fence: normalized.fence,
    service: normalized.service,
    manifestDigest: digestOf(normalized),
    observedAt: snapshot.observedAt,
    maxAgeSeconds,
    expiresAt: evidenceExpiresAt,
    status,
    requirements: sorted,
    manualSteps: manualSteps.map(item => Object.freeze({
      id: item.target,
      description: item.description
    })),
    blockingCodes,
    resourceKeys: normalized.resources.map(entry => entry.key),
    providerPlan: {
      github: snapshot.providers.github.plan,
      cloudflare: snapshot.providers.cloudflare.plan
    },
    readyForApproval: status === 'ready' || status === 'needs_manual_step',
    canProvision: status === 'ready'
  };
  const digest = digestOf(payload);
  return deepFreeze({
    ...payload,
    digest
  });
}

export function preflightDigest(report) {
  return report.digest;
}

// Runtime check used by the approval verifier and the wiring stream. It does
// not trust a stored report merely because it carries a digest.
export function assertPreflightMatches(report, manifest, now = Math.floor(Date.now() / 1000)) {
  if (!report || typeof report !== 'object') fail('invalid_preflight', 'A preflight report is required');
  if (!PREFLIGHT_STATUSES.includes(report.status)) {
    fail('invalid_preflight', 'Unknown preflight status: ' + String(report.status));
  }
  if (report.manifestDigest !== digestOf(validateManifest(manifest))) {
    fail('preflight_manifest_mismatch', 'The preflight report belongs to a different manifest');
  }
  if (!sameFence(report.fence, manifest.fence)) {
    fail('fence_mismatch', 'The preflight report belongs to a different tenant fence');
  }
  if (!Number.isSafeInteger(now) || now < 1) fail('invalid_preflight_time', 'now must be an epoch second');
  if (!Number.isSafeInteger(report.observedAt) || report.observedAt < 1) {
    fail('invalid_preflight', 'The preflight report needs an observedAt epoch second');
  }
  if (!Number.isSafeInteger(report.maxAgeSeconds) || report.maxAgeSeconds < 30 ||
      report.maxAgeSeconds > 3600) {
    fail('invalid_preflight', 'The preflight report needs a bounded evidence age');
  }
  if (!Number.isSafeInteger(report.expiresAt) ||
      report.expiresAt > report.observedAt + report.maxAgeSeconds) {
    fail('invalid_preflight', 'The preflight expiry exceeds its evidence age');
  }
  if (report.expiresAt <= now) fail('preflight_stale', 'The preflight evidence has expired');
  if (report.canProvision !== (report.status === 'ready') ||
      report.readyForApproval !== (report.status === 'ready' || report.status === 'needs_manual_step')) {
    fail('invalid_preflight', 'Preflight derived flags disagree with its status');
  }
  const { digest, ...payload } = report;
  if (digestOf(payload) !== digest) {
    fail('preflight_digest_mismatch', 'The preflight report was modified after it was built');
  }
  return true;
}
