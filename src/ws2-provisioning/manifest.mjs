// Versioned service manifest: the only shape an owner approval may describe.
//
// A manifest selects one service from the closed catalogue and supplies typed
// values for that service's resources. It cannot add resources, operations,
// providers, endpoints, headers or credentials. Unknown fields are rejected
// rather than ignored, so a calling stream cannot smuggle a provider call into
// a manifest and have a future adapter honour it.
//
// Manifest versions: a breaking shape change increments MANIFEST_VERSION and
// SERVICE_CATALOG_VERSION together. Existing approvals are never reinterpreted.

import { digestOf, deepFreeze } from './canonical.mjs';
import { fail } from './errors.mjs';
import { assertOperationParams, getOperation } from './operations.mjs';
import { validateFence, resourceIdentity } from './identity.mjs';
import { getService, manualRequirements, SERVICE_CATALOG_VERSION } from './services.mjs';

export const MANIFEST_VERSION = 1;
export const MANIFEST_KINDS = Object.freeze(['provision', 'update', 'uninstall']);
export const ARTIFACT_KINDS = Object.freeze(['zip', 'files', 'none']);
export const FACT_KEYS = Object.freeze([
  'costReview',
  'dataClassification',
  'deletionPlan',
  'durableCentralCredentials',
  'manualStepsAcknowledged',
  'privacyReviewed',
  'providerPlan',
  'retentionDays'
]);
export const UNINSTALL_FACT_KEYS = Object.freeze([...FACT_KEYS, 'deleteData'].sort());
export const BASE_KEYS = Object.freeze(['approvalDigest', 'artifactDigest', 'manifestDigest', 'revision']);
export const RESOURCE_KEYS = Object.freeze(['key', 'params']);
export const UNINSTALL_RESOURCE_KEYS = Object.freeze(['disposition', 'key']);

const MAX_ARTIFACT_BYTES = 8 * 1024 * 1024;
const MAX_ARTIFACT_FILES = 128;
const MAX_RESOURCES = 64;
const DIGEST = /^[a-f0-9]{64}$/;
const REVISION = /^[A-Za-z0-9._:-]{1,128}$/;
const STEP_ID = /^[a-z][a-z0-9-]{0,63}$/;
const UI_ACTIONS = new Set(['delete', 'retain', 'manual', 'cascade']);

const PROVIDER_CALL_KEYS = new Set([
  'adapter', 'body', 'endpoint', 'fetch', 'header', 'headers', 'host', 'http', 'https',
  'method', 'operation', 'operationid', 'payload', 'port', 'providercall', 'providerrequest',
  'query', 'queryparams', 'request', 'requests', 'response', 'uri', 'url', 'verb'
]);
const SECRET_KEYS = new Set([
  'accesstoken', 'apikey', 'authorization', 'clientsecret', 'cookie', 'credential', 'credentials',
  'password', 'privatekey', 'refreshtoken', 'secret', 'token', 'turnstile_secret'
]);
const URL_VALUE = /^https?:\/\//i;

const isPlainObject = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

function exactKeys(value, expected, code, label) {
  if (!isPlainObject(value)) fail(code, label + ' must be an object');
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  if (actual.join(',') !== wanted.join(',')) {
    fail(code, label + ' has unexpected or missing fields',
      { expected: wanted, actual });
  }
}

// Scans every key and value in a manifest for provider-call shapes and secret
// material. Both are contract violations even if a future adapter would ignore
// them; the safest manifest is one that cannot describe a request at all.
function scan(value, path, { forbidCalls }) {
  if (typeof value === 'string') {
    if (URL_VALUE.test(value)) {
      fail('manifest_provider_call_forbidden', 'Manifests cannot contain provider URLs', { path });
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => scan(item, path + '[' + index + ']', { forbidCalls }));
    return;
  }
  if (!isPlainObject(value)) return;
  for (const [key, child] of Object.entries(value)) {
    const lowered = key.toLowerCase().replace(/[_-]/g, '');
    if (forbidCalls && PROVIDER_CALL_KEYS.has(lowered)) {
      fail('manifest_provider_call_forbidden',
        'Manifests cannot describe provider calls (' + key + ')', { path: path + '.' + key });
    }
    if (SECRET_KEYS.has(lowered)) {
      fail('manifest_secret_field',
        'Manifests cannot contain credential fields (' + key + ')', { path: path + '.' + key });
    }
    scan(child, path + '.' + key, { forbidCalls });
  }
}

export function assertManifestSafe(value, path = '$') {
  scan(value, path, { forbidCalls: true });
}

// Receipts record an operation id and provider identity but still must never
// carry a credential or a provider URL.
export function assertNoCredentialMaterial(value, path = '$') {
  scan(value, path, { forbidCalls: false });
}

function validateArtifact(artifact, service, kind) {
  exactKeys(artifact, ['bytes', 'digest', 'fileCount', 'kind'], 'invalid_artifact', 'artifact');
  if (!ARTIFACT_KINDS.includes(artifact.kind)) fail('invalid_artifact', 'Unknown artifact kind');
  if (!Number.isSafeInteger(artifact.bytes) || artifact.bytes < 0 || artifact.bytes > MAX_ARTIFACT_BYTES) {
    fail('invalid_artifact', 'artifact.bytes is outside the 8 MiB limit');
  }
  if (!Number.isSafeInteger(artifact.fileCount) || artifact.fileCount < 0 || artifact.fileCount > MAX_ARTIFACT_FILES) {
    fail('invalid_artifact', 'artifact.fileCount is outside the 128 file limit');
  }
  if (artifact.kind === 'none') {
    if (artifact.digest !== null || artifact.bytes !== 0 || artifact.fileCount !== 0) {
      fail('invalid_artifact', 'A none artifact has no digest, bytes or files');
    }
  } else if (typeof artifact.digest !== 'string' || !DIGEST.test(artifact.digest)) {
    fail('invalid_artifact', 'artifact.digest must be 64 lowercase hex characters');
  }
  if (kind === 'uninstall' && artifact.kind !== 'none') {
    fail('invalid_artifact', 'An uninstall manifest carries no new artifact');
  }
  const writesFiles = service.resources.some(resource =>
    !resource.manual && resource.kind === 'github-files');
  if (kind !== 'uninstall' && artifact.kind === 'none' && writesFiles) {
    fail('artifact_required', 'This service publishes files and needs an exact artifact');
  }
  if (!writesFiles && artifact.kind !== 'none') {
    fail('invalid_artifact', 'This service publishes no files and must carry a none artifact');
  }
  return deepFreeze({
    kind: artifact.kind,
    digest: artifact.digest,
    bytes: artifact.bytes,
    fileCount: artifact.fileCount
  });
}

function validateFacts(facts, service, kind) {
  const expected = kind === 'uninstall' ? UNINSTALL_FACT_KEYS : FACT_KEYS;
  exactKeys(facts, expected, 'invalid_facts', 'facts');
  if (!['free', 'paid'].includes(facts.providerPlan)) fail('invalid_facts', 'facts.providerPlan is invalid');
  if (!['none', 'public', 'private', 'personal'].includes(facts.dataClassification)) {
    fail('invalid_facts', 'facts.dataClassification is invalid');
  }
  if (!Number.isSafeInteger(facts.retentionDays) || facts.retentionDays < 0 || facts.retentionDays > 365) {
    fail('invalid_facts', 'facts.retentionDays must be an integer from 0 to 365');
  }
  if (!['none', 'owner-delete', 'time-bound'].includes(facts.deletionPlan)) {
    fail('invalid_facts', 'facts.deletionPlan is invalid');
  }
  if (!['not_required', 'reviewed'].includes(facts.costReview)) {
    fail('invalid_facts', 'facts.costReview is invalid');
  }
  if (typeof facts.privacyReviewed !== 'boolean') fail('invalid_facts', 'facts.privacyReviewed must be boolean');
  if (facts.durableCentralCredentials !== false) {
    fail('durable_credentials_forbidden', 'Launch & Own never holds a durable central customer credential');
  }
  if (!Array.isArray(facts.manualStepsAcknowledged) ||
      facts.manualStepsAcknowledged.some(step => typeof step !== 'string' || !STEP_ID.test(step)) ||
      new Set(facts.manualStepsAcknowledged).size !== facts.manualStepsAcknowledged.length) {
    fail('invalid_facts', 'facts.manualStepsAcknowledged must be unique step ids');
  }
  if (kind === 'uninstall' && typeof facts.deleteData !== 'boolean') {
    fail('invalid_facts', 'An uninstall manifest states facts.deleteData explicitly');
  }

  const policy = service.factPolicy;
  if (!policy.dataClassifications.includes(facts.dataClassification)) {
    fail('facts_policy_mismatch', 'This service does not allow classification ' + facts.dataClassification);
  }
  if (facts.retentionDays < policy.retentionDays.min || facts.retentionDays > policy.retentionDays.max) {
    fail('facts_policy_mismatch', 'This service does not allow that retention period');
  }
  if (!policy.deletionPlans.includes(facts.deletionPlan)) {
    fail('facts_policy_mismatch', 'This service does not allow deletion plan ' + facts.deletionPlan);
  }
  if (!policy.costReview.includes(facts.costReview)) {
    fail('facts_policy_mismatch', 'This service requires cost review ' + policy.costReview.join(', '));
  }
  if (!policy.privacyReviewed.includes(facts.privacyReviewed)) {
    fail('facts_policy_mismatch', 'This service requires privacyReviewed=' + policy.privacyReviewed.join(','));
  }
  // Mirrors the optional-service budget rule: no stored data means no retention
  // and no deletion plan; retained data needs a declared deletion plan. A
  // zero-retention public aggregate (Web Analytics) is allowed without a plan
  // because the provider keeps it, not Launch & Own.
  if (facts.dataClassification === 'none' && facts.retentionDays !== 0) {
    fail('facts_policy_mismatch', 'No stored data means zero retention');
  }
  if (facts.dataClassification === 'none' && facts.deletionPlan !== 'none') {
    fail('facts_policy_mismatch', 'No stored data needs no deletion plan');
  }
  if (facts.retentionDays === 0 && facts.deletionPlan !== 'none') {
    fail('facts_policy_mismatch', 'Zero retention needs no deletion plan');
  }
  if (facts.retentionDays > 0 && facts.deletionPlan === 'none') {
    fail('facts_policy_mismatch', 'Retained data needs a deletion plan');
  }
  if (facts.dataClassification === 'personal' && facts.deletionPlan !== 'time-bound') {
    fail('facts_policy_mismatch', 'Personal data requires a time-bound deletion plan');
  }
  if (kind === 'uninstall' && facts.deleteData &&
      facts.dataClassification === 'none') {
    fail('facts_policy_mismatch', 'There is no data to delete for this service');
  }

  const manualIds = manualRequirements(service.id).map(step => step.id);
  const acknowledged = [...facts.manualStepsAcknowledged].sort();
  for (const step of acknowledged) {
    if (!manualIds.includes(step)) {
      fail('unknown_manual_step', 'Unknown manual step ' + step + ' for service ' + service.id);
    }
  }
  return deepFreeze({
    providerPlan: facts.providerPlan,
    dataClassification: facts.dataClassification,
    retentionDays: facts.retentionDays,
    deletionPlan: facts.deletionPlan,
    costReview: facts.costReview,
    privacyReviewed: facts.privacyReviewed,
    durableCentralCredentials: false,
    manualStepsAcknowledged: Object.freeze(acknowledged),
    ...(kind === 'uninstall' ? { deleteData: facts.deleteData } : {})
  });
}

function validateBase(base) {
  exactKeys(base, BASE_KEYS, 'invalid_base', 'base');
  for (const field of ['manifestDigest', 'artifactDigest', 'approvalDigest']) {
    if (typeof base[field] !== 'string' || !DIGEST.test(base[field])) {
      fail('invalid_base', 'base.' + field + ' must be a digest');
    }
  }
  if (typeof base.revision !== 'string' || !REVISION.test(base.revision)) {
    fail('invalid_base', 'base.revision is invalid');
  }
  return deepFreeze({ ...base });
}

function validateResources(manifest, service) {
  if (!Array.isArray(manifest.resources) || manifest.resources.length < 1 ||
      manifest.resources.length > MAX_RESOURCES) {
    fail('invalid_resources', 'resources must contain 1 to 64 entries');
  }
  const expectedKeys = manifest.kind === 'uninstall' ? UNINSTALL_RESOURCE_KEYS : RESOURCE_KEYS;
  const provided = new Map();
  for (const entry of manifest.resources) {
    exactKeys(entry, expectedKeys, 'invalid_resource_entry', 'resource entry');
    const descriptor = service.resources.find(candidate => candidate.key === entry.key);
    if (!descriptor) fail('unknown_resource', 'Service ' + service.id + ' has no resource ' + entry.key);
    if (provided.has(entry.key)) fail('duplicate_resource', 'Duplicate resource ' + entry.key);
    provided.set(entry.key, { entry, descriptor });
  }
  for (const descriptor of service.resources) {
    if (!descriptor.optional && !provided.has(descriptor.key)) {
      fail('missing_resource', 'Required resource ' + descriptor.key + ' is absent');
    }
  }

  const normalized = [];
  for (const { entry, descriptor } of provided.values()) {
    if (manifest.kind === 'uninstall') {
      if (!UI_ACTIONS.has(entry.disposition)) fail('invalid_disposition', 'Unknown uninstall disposition');
      const allowed = descriptor.uninstall.disposition === 'delete'
        ? ['delete', 'retain']
        : descriptor.uninstall.disposition === 'cascade'
          ? ['cascade', 'retain']
          : descriptor.uninstall.disposition === 'manual'
            ? ['manual']
            : ['retain'];
      if (!allowed.includes(entry.disposition)) {
        fail('invalid_disposition',
          'Resource ' + descriptor.key + ' cannot be uninstalled with disposition ' + entry.disposition);
      }
      normalized.push(Object.freeze({ key: descriptor.key, disposition: entry.disposition }));
    } else {
      const apply = descriptor.operations.apply;
      if (apply) {
        assertOperationParams(apply, entry.params);
      } else if (!isPlainObject(entry.params) || Object.keys(entry.params).length !== 0) {
        fail('invalid_resource_params', 'Manual resource ' + descriptor.key + ' takes no params');
      }
      normalized.push(Object.freeze({ key: descriptor.key, params: deepFreeze({ ...entry.params }) }));
    }
  }
  normalized.sort((a, b) => a.key.localeCompare(b.key));

  for (const item of normalized) {
    const descriptor = service.resources.find(candidate => candidate.key === item.key);
    for (const dependency of descriptor.dependsOn) {
      if (!provided.has(dependency)) {
        fail('dependency_missing',
          'Resource ' + descriptor.key + ' requires present dependency ' + dependency);
      }
    }
  }

  // Provider names must be unique inside one manifest. Names are unique per
  // provider namespace, so compare provider + resource kind + name: a D1
  // database and a Worker may deliberately share a display name.
  if (manifest.kind !== 'uninstall') {
    const seen = new Set();
    for (const item of normalized) {
      const descriptor = service.resources.find(candidate => candidate.key === item.key);
      if (descriptor.manual) continue;
      const identity = resourceIdentity({
        fence: manifest.fence,
        serviceId: service.id,
        descriptor,
        params: item.params
      });
      const nameKey = identity.provider + ':' + descriptor.kind + ':' + identity.providerName;
      if (seen.has(nameKey)) {
        fail('duplicate_provider_name', 'Two resources resolve to ' + nameKey);
      }
      seen.add(nameKey);
    }
  }
  return Object.freeze(normalized);
}

export function validateManifest(manifest) {
  if (!isPlainObject(manifest)) fail('invalid_manifest', 'A manifest must be an object');
  if (!MANIFEST_KINDS.includes(manifest.kind)) fail('invalid_manifest', 'Unknown manifest kind');
  const topKeys = manifest.kind === 'provision'
    ? ['artifact', 'facts', 'fence', 'kind', 'manifestVersion', 'resources', 'service', 'v']
    : ['artifact', 'base', 'facts', 'fence', 'kind', 'manifestVersion', 'resources', 'service', 'v'];
  exactKeys(manifest, topKeys, 'manifest_unknown_field', 'manifest');
  if (manifest.v !== MANIFEST_VERSION) fail('manifest_version_unsupported', 'Unsupported manifest version');
  if (manifest.manifestVersion !== SERVICE_CATALOG_VERSION) {
    fail('manifest_version_unsupported', 'Service catalogue version mismatch');
  }
  const service = getService(manifest.service);
  const fence = validateFence(manifest.fence);
  const artifact = validateArtifact(manifest.artifact, service, manifest.kind);
  const facts = validateFacts(manifest.facts, service, manifest.kind);
  const base = manifest.kind === 'provision' ? undefined : validateBase(manifest.base);
  const resources = validateResources({ ...manifest, fence }, service);

  const normalized = {
    v: MANIFEST_VERSION,
    kind: manifest.kind,
    service: service.id,
    manifestVersion: SERVICE_CATALOG_VERSION,
    fence,
    resources,
    artifact,
    facts,
    ...(base ? { base } : {})
  };
  assertManifestSafe(normalized);
  return deepFreeze(normalized);
}

export function manifestDigest(manifest) {
  return digestOf(validateManifest(manifest));
}

export function resourcesOf(manifest) {
  const service = getService(manifest.service);
  return manifest.resources.map(entry => {
    const descriptor = service.resources.find(resource => resource.key === entry.key);
    return Object.freeze({ descriptor, entry });
  });
}

export function presentResourceKeys(manifest) {
  return Object.freeze(manifest.resources.map(entry => entry.key));
}

// Convenience constructor for streams that already have owner decisions. It
// fills only values the catalogue already fixes: manual steps, a single allowed
// classification/deletion plan, and a none artifact for a read-only service.
export function createServiceManifest({
  service: serviceId, kind = 'provision', fence, resources = {}, artifact, facts = {}, base
} = {}) {
  const service = getService(serviceId);
  const entries = [];
  for (const descriptor of service.resources) {
    if (descriptor.optional && !Object.hasOwn(resources, descriptor.key)) continue;
    if (kind === 'uninstall') {
      let disposition = resources[descriptor.key] ?? descriptor.uninstall.disposition;
      if (resources[descriptor.key] === undefined && descriptor.uninstall.disposition === 'cascade') {
        const parentKey = descriptor.uninstall.cascadeWith;
        const parentDescriptor = service.resources.find(candidate => candidate.key === parentKey);
        const parentDisposition = resources[parentKey] ?? parentDescriptor?.uninstall.disposition;
        disposition = parentDisposition === 'delete' ? 'cascade' : 'retain';
      }
      entries.push({ key: descriptor.key, disposition });
    } else {
      entries.push({
        key: descriptor.key,
        params: resources[descriptor.key] ?? {}
      });
    }
  }
  for (const key of Object.keys(resources)) {
    if (!service.resources.some(descriptor => descriptor.key === key)) {
      fail('unknown_resource', 'Service ' + service.id + ' has no resource ' + key);
    }
  }

  const policy = service.factPolicy;
  if (facts.durableCentralCredentials !== undefined && facts.durableCentralCredentials !== false) {
    fail('durable_credentials_forbidden', 'Launch & Own never holds a durable central customer credential');
  }
  const defaultClassification = policy.dataClassifications.length === 1 ? policy.dataClassifications[0] : undefined;
  const defaultDeletion = policy.deletionPlans.length === 1 ? policy.deletionPlans[0] : undefined;
  const defaultCost = policy.costReview.length === 1 ? policy.costReview[0] : undefined;
  const defaultPrivacy = policy.privacyReviewed.length === 1 ? policy.privacyReviewed[0] : undefined;
  const defaultRetention = policy.retentionDays.min === policy.retentionDays.max
    ? policy.retentionDays.min
    : undefined;

  const completeFacts = {
    providerPlan: facts.providerPlan ?? 'free',
    dataClassification: facts.dataClassification ?? defaultClassification,
    retentionDays: facts.retentionDays ?? defaultRetention,
    deletionPlan: facts.deletionPlan ?? defaultDeletion,
    costReview: facts.costReview ?? defaultCost,
    privacyReviewed: facts.privacyReviewed ?? defaultPrivacy,
    durableCentralCredentials: false,
    manualStepsAcknowledged: facts.manualStepsAcknowledged ??
      manualRequirements(service.id).map(step => step.id),
    ...(kind === 'uninstall' ? { deleteData: facts.deleteData ?? false } : {})
  };

  // Only a service that publishes files needs an artifact; a service that
  // creates databases, rules or a repository carries an explicit `none`.
  const writesFiles = service.resources.some(descriptor =>
    !descriptor.manual && descriptor.kind === 'github-files');
  const completeArtifact = artifact ?? (kind === 'uninstall' || !writesFiles
    ? { kind: 'none', digest: null, bytes: 0, fileCount: 0 }
    : undefined);

  return validateManifest({
    v: MANIFEST_VERSION,
    kind,
    service: service.id,
    manifestVersion: SERVICE_CATALOG_VERSION,
    fence,
    resources: entries,
    artifact: completeArtifact,
    facts: completeFacts,
    ...(kind === 'provision' ? {} : { base })
  });
}

export function assertSameFence(manifest, fence) {
  if (digestOf(manifest.fence) !== digestOf(validateFence(fence))) {
    fail('fence_mismatch', 'The manifest belongs to a different tenant fence');
  }
  return true;
}

export function operationFor(manifest, resourceKey) {
  const service = getService(manifest.service);
  const descriptor = service.resources.find(resource => resource.key === resourceKey);
  if (!descriptor) fail('unknown_resource', 'Unknown resource ' + resourceKey);
  if (manifest.kind === 'uninstall') {
    if (descriptor.uninstall.disposition === 'delete' || descriptor.uninstall.disposition === 'cascade') {
      return descriptor.operations.remove ? getOperation(descriptor.operations.remove) : null;
    }
    return null;
  }
  return descriptor.operations.apply ? getOperation(descriptor.operations.apply) : null;
}
