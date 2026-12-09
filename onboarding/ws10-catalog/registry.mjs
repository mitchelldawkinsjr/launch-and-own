// WS10 versioned trusted service registry.
//
// The registry is the single place the activation shell (WS6) and the
// operational inventory (WS12) may learn which services exist, what they
// depend on, which resources an adapter may touch, and which site facts make
// the service compatible with a discovered website.
//
// Two rules make it "trusted":
//
// 1. **Code, not uploads.** A descriptor is created by `defineExtension()` in
//    a reviewed module. A plain object, a parsed JSON manifest, a Buffer or a
//    descriptor produced by spreading another one is refused. A descriptor may
//    not carry a function, a URL, an endpoint, a method, an operation id, a
//    provider name or a credential field. The registry never executes
//    anything a caller supplies.
// 2. **The WS2 catalogue stays closed.** A descriptor binds to exactly one
//    WS2 service and a subset of that service's already-registered resources.
//    It cannot add a service, a resource, an operation or a provider. A
//    genuinely new service is a reviewed WS2 catalogue revision first; this
//    module refuses to build until that service has reviewed site rules.
//
// Every entry is digest-pinned to the catalogue, operation, scope and cost
// policy versions it was built against. `assertAligned()` re-derives the entry
// from the live WS2 catalogue and refuses on drift, so a descriptor cannot
// quietly keep pointing at a resource or operation that moved.

import {
  SERVICES,
  SERVICE_CATALOG_VERSION,
  SERVICE_IDS,
  OPERATION_VERSION,
  deepFreeze,
  digestOf,
  getService,
  manualRequirements,
  validateServiceCatalog
} from '../../src/ws2-provisioning/index.mjs';
import { COST_POLICY_VERSION, SCOPE_POLICY_VERSION } from '../../src/ws3-security/index.mjs';
import { CatalogError, refuse } from './errors.mjs';

export const REGISTRY_VERSION = 1;
export const REGISTRY_KIND = 'launch-and-own-service-registry';
export const EXTENSION_KIND = 'launch-and-own-service-extension';
export const ENTRY_KINDS = Object.freeze(['platform', 'extension']);
export const AVAILABILITIES = Object.freeze(['not_available', 'planned', 'fixture_only']);

const ID = /^[a-z][a-z0-9._-]{2,40}$/;
const LABEL = /^[A-Za-z0-9][A-Za-z0-9 .,:()'/&-]{0,79}$/;
const SUMMARY = /^[A-Za-z0-9][A-Za-z0-9 .,:;()'/&+-]{0,239}$/;
const NOTE = /^[A-Za-z0-9][A-Za-z0-9 .,:;()'/&+-]{0,199}$/;
const SITE_PATH = /^(?!.*(?:^|\/)\.{1,2}(?:\/|$))public\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/;

const EXTENSION_KEYS = Object.freeze([
  'availability', 'id', 'kind', 'label', 'notes', 'ownerActions', 'resourceKeys', 'service', 'summary'
]);

// Fields that would turn a descriptor into an executable or uploaded manifest.
// They are refused before the unknown-key check so the refusal names the
// boundary instead of looking like a typo.
const EXECUTABLE_KEYS = Object.freeze([
  'adapter', 'base64', 'body', 'bytes', 'code', 'command', 'digest', 'endpoint', 'entry',
  'eval', 'exec', 'execute', 'fetch', 'function', 'handler', 'headers', 'host', 'http',
  'https', 'import', 'manifest', 'method', 'module', 'operation', 'operations', 'payload',
  'port', 'provider', 'query', 'request', 'require', 'script', 'source', 'url', 'verb'
]);

const SECRET_KEYS = Object.freeze([
  'accesstoken', 'apikey', 'authorization', 'clientsecret', 'cookie', 'credential',
  'credentials', 'password', 'privatekey', 'refreshtoken', 'secret', 'token'
]);

// A descriptor is only trusted when `defineExtension()` created it in this
// process. Spreading, JSON-cloning or re-wrapping the object loses the brand.
const trusted = new WeakSet();

/** Site facts every service declares. All fields are required by design. */
export const SITE_RULE_KEYS = Object.freeze([
  'externalSetup',
  'foundation',
  'forbidsExistingFiles',
  'requiresHostname',
  'requiresPagesProject',
  'requiresPublicIndexHtml',
  'requiresRepository',
  'requiresStaticHosting',
  'requiresVerifiedCommit',
  'sourceKinds',
  'writesFiles'
]);

// Source kinds a discovered site may carry. `unknown` never satisfies a rule
// that lists a kind; it is reported as a missing fact instead.
export const SITE_SOURCE_KINDS = Object.freeze(['zip', 'managed-existing', 'imported', 'unknown']);

const rules = input => {
  const value = {
    foundation: input.foundation === true,
    externalSetup: input.externalSetup === true,
    sourceKinds: Object.freeze([...(input.sourceKinds ?? [])]),
    requiresRepository: input.requiresRepository === true,
    requiresPagesProject: input.requiresPagesProject === true,
    requiresVerifiedCommit: input.requiresVerifiedCommit === true,
    requiresStaticHosting: input.requiresStaticHosting === true,
    requiresPublicIndexHtml: input.requiresPublicIndexHtml === true,
    requiresHostname: input.requiresHostname === true,
    forbidsExistingFiles: Object.freeze([...(input.forbidsExistingFiles ?? [])]),
    writesFiles: input.writesFiles === true
  };
  return Object.freeze(value);
};

// Reviewed site rules per WS2 service. Adding a WS2 service without adding a
// rule here makes registry construction refuse (`site_rules_missing`) rather
// than silently treating the new service as compatible everywhere.
export const SERVICE_SITE_RULES = Object.freeze({
  zip_launch: rules({
    foundation: true,
    writesFiles: true
  }),
  forms: rules({
    sourceKinds: ['zip', 'managed-existing', 'imported'],
    requiresRepository: true,
    requiresPagesProject: true,
    requiresVerifiedCommit: true,
    requiresStaticHosting: true,
    requiresPublicIndexHtml: true,
    writesFiles: true
  }),
  domain: rules({
    sourceKinds: ['zip', 'managed-existing', 'imported'],
    requiresPagesProject: true,
    requiresVerifiedCommit: true,
    requiresStaticHosting: true
  }),
  redirects: rules({
    sourceKinds: ['zip', 'managed-existing', 'imported'],
    requiresRepository: true,
    requiresPagesProject: true,
    requiresVerifiedCommit: true,
    requiresStaticHosting: true,
    forbidsExistingFiles: ['public/_redirects'],
    writesFiles: true
  }),
  email_routing: rules({
    sourceKinds: ['zip', 'managed-existing', 'imported'],
    requiresPagesProject: true,
    requiresVerifiedCommit: true,
    requiresStaticHosting: true,
    requiresHostname: true
  }),
  analytics: rules({
    sourceKinds: ['zip', 'managed-existing', 'imported'],
    requiresPagesProject: true,
    requiresVerifiedCommit: true,
    requiresStaticHosting: true
  }),
  previews: rules({
    sourceKinds: ['zip', 'managed-existing', 'imported'],
    requiresPagesProject: true,
    requiresVerifiedCommit: true,
    requiresStaticHosting: true
  }),
  assistant: rules({
    externalSetup: true,
    sourceKinds: ['zip', 'managed-existing'],
    requiresRepository: true,
    requiresPagesProject: true,
    requiresVerifiedCommit: true,
    requiresStaticHosting: true,
    writesFiles: true
  })
});

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function loweredKeys(value) {
  return Object.keys(value).map(key => key.toLowerCase().replace(/[_-]/g, ''));
}

function assertMetadataString(value, pattern, code, label, details = null) {
  if (typeof value !== 'string' || !pattern.test(value)) {
    refuse(code, label + ' is not a valid catalogue value', details);
  }
  return value;
}

function assertNoExecutableShape(input) {
  if (!isPlainObject(input)) {
    refuse('untrusted_extension_descriptor',
      'A service descriptor must be a plain object created by defineExtension()');
  }
  const lowered = new Set(loweredKeys(input));
  for (const key of EXECUTABLE_KEYS) {
    if (lowered.has(key)) {
      refuse('extension_executable_forbidden',
        'A service descriptor cannot carry executable or provider-call fields (' + key + ')');
    }
  }
  for (const key of SECRET_KEYS) {
    if (lowered.has(key)) {
      refuse('extension_secret_forbidden',
        'A service descriptor cannot carry credential fields (' + key + ')');
    }
  }
  for (const [key, value] of Object.entries(input)) {
    if (typeof value === 'function') {
      refuse('extension_executable_forbidden',
        'A service descriptor cannot carry a function (' + key + ')');
    }
    if (typeof value === 'string' && /^https?:\/\//i.test(value)) {
      refuse('extension_executable_forbidden',
        'A service descriptor cannot carry a URL (' + key + ')');
    }
  }
}

function uniqueStrings(value, code, label, { min = 0, max = 24 } = {}) {
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
    refuse(code, label + ' must be an array of strings');
  }
  const sorted = [...new Set(value)];
  if (sorted.length !== value.length) refuse(code, label + ' must not repeat values');
  if (sorted.length < min || sorted.length > max) {
    refuse(code, label + ' is outside the allowed size');
  }
  return sorted;
}

/**
 * Register one extension adapter descriptor. This is the only constructor the
 * registry trusts. It validates metadata and returns a frozen, branded
 * descriptor; it never accepts an implementation, a provider call or a URL.
 *
 * @param {object} input
 * @param {string} input.id stable entry id (never a WS2 service id)
 * @param {string} input.service the WS2 service this adapter binds to
 * @param {string[]} input.resourceKeys the subset of that service's resources
 * @param {string} input.label short owner-facing label
 * @param {string} input.summary one-sentence honest summary
 * @param {string} [input.availability] `not_available` | `planned` | `fixture_only`
 * @param {string[]} [input.notes] reviewed caveats shown next to the service
 * @param {string[]} [input.ownerActions] manual steps, defaulting to the WS2 ones
 */
export function defineExtension(input) {
  assertNoExecutableShape(input);
  const actual = Object.keys(input).sort().join(',');
  const expected = [...EXTENSION_KEYS].sort().join(',');
  if (actual !== expected) {
    refuse('extension_descriptor_invalid',
      'A service descriptor has unexpected or missing fields',
      { expected: [...EXTENSION_KEYS].sort(), actual: Object.keys(input).sort() });
  }
  if (input.kind !== EXTENSION_KIND) {
    refuse('extension_descriptor_invalid', 'A service descriptor must name kind ' + EXTENSION_KIND);
  }
  const id = assertMetadataString(input.id, ID, 'extension_descriptor_invalid', 'id');
  if (SERVICE_IDS.includes(id)) {
    refuse('extension_id_shadows_service',
      'An extension id may not shadow a WS2 catalogue service id (' + id + ')');
  }
  const serviceId = assertMetadataString(input.service,
    /^[a-z][a-z0-9_]{1,40}$/, 'extension_descriptor_invalid', 'service');
  const service = getService(serviceId);
  const resourceKeys = uniqueStrings(input.resourceKeys,
    'extension_descriptor_invalid', 'resourceKeys', { min: 1, max: 64 }).sort();
  for (const key of resourceKeys) {
    if (!service.resources.some(resource => resource.key === key)) {
      refuse('extension_resource_unknown',
        'Service ' + serviceId + ' has no resource ' + key);
    }
  }
  const label = assertMetadataString(input.label, LABEL, 'extension_descriptor_invalid', 'label');
  const summary = assertMetadataString(input.summary, SUMMARY,
    'extension_descriptor_invalid', 'summary');
  const availability = input.availability ?? 'planned';
  if (!AVAILABILITIES.includes(availability)) {
    refuse('extension_descriptor_invalid', 'Unknown extension availability ' + String(availability));
  }
  const notes = uniqueStrings(input.notes ?? [], 'extension_descriptor_invalid', 'notes', { max: 12 })
    .map(note => assertMetadataString(note, NOTE, 'extension_descriptor_invalid', 'notes[]'));

  const declared = uniqueStrings(input.ownerActions ?? [],
    'extension_descriptor_invalid', 'ownerActions', { max: 16 }).sort();
  const available = manualRequirements(serviceId).map(item => item.id);
  for (const step of declared) {
    if (!available.includes(step)) {
      refuse('extension_owner_action_unknown',
        'Manual step ' + step + ' is not declared by the WS2 service ' + serviceId);
    }
  }
  // An extension cannot drop an owner action the WS2 service requires.
  const ownerActions = available.slice().sort();

  const descriptor = Object.freeze({
    v: REGISTRY_VERSION,
    kind: EXTENSION_KIND,
    id,
    service: serviceId,
    resourceKeys: Object.freeze(resourceKeys),
    label,
    summary,
    availability,
    notes: Object.freeze(notes),
    ownerActions: Object.freeze(ownerActions)
  });
  trusted.add(descriptor);
  return descriptor;
}

export function isTrustedExtension(value) {
  return Boolean(value) && typeof value === 'object' && trusted.has(value);
}

/**
 * The explicit refusal for an uploaded/caller-supplied manifest. It exists so
 * the wiring stream can route a rejected upload to a named boundary.
 */
export function refuseUploadedManifest() {
  refuse('uploaded_service_manifest_forbidden',
    'Services are registered in reviewed code only; an uploaded manifest is never executable');
}

/** Project one WS2 catalogue service into a platform registry entry. */
function platformEntry(service, siteRules) {
  const operations = service.resources
    .map(resource => Object.freeze({
      resourceKey: resource.key,
      apply: resource.operations.apply ?? null,
      remove: resource.operations.remove ?? null
    }))
    .sort((a, b) => a.resourceKey.localeCompare(b.resourceKey));
  const ownerActions = manualRequirements(service.id)
    .map(item => Object.freeze({ id: item.id, description: item.description }));
  const payload = {
    v: REGISTRY_VERSION,
    kind: 'platform',
    id: service.id,
    service: service.id,
    resourceKeys: Object.freeze(service.resources.map(resource => resource.key).sort()),
    operations: Object.freeze(operations),
    label: service.label,
    summary: service.summary,
    availability: 'not_available',
    write: service.mutates === true,
    foundation: siteRules.foundation,
    externalSetup: siteRules.externalSetup,
    ownerActions: Object.freeze(ownerActions),
    notes: Object.freeze([]),
    siteRules
  };
  return deepFreeze({ ...payload, digest: digestOf(payload) });
}

function extensionEntry(descriptor) {
  const service = getService(descriptor.service);
  const siteRules = SERVICE_SITE_RULES[descriptor.service];
  if (!siteRules) {
    refuse('site_rules_missing',
      'Service ' + descriptor.service + ' has no reviewed site rules');
  }
  const operations = descriptor.resourceKeys.map(key => {
    const resource = service.resources.find(candidate => candidate.key === key);
    return Object.freeze({
      resourceKey: key,
      apply: resource.operations.apply ?? null,
      remove: resource.operations.remove ?? null
    });
  }).sort((a, b) => a.resourceKey.localeCompare(b.resourceKey));
  const ownerIds = new Set(descriptor.ownerActions);
  const ownerActions = manualRequirements(descriptor.service)
    .filter(item => ownerIds.has(item.id))
    .map(item => Object.freeze({ id: item.id, description: item.description }));
  const payload = {
    v: REGISTRY_VERSION,
    kind: 'extension',
    id: descriptor.id,
    service: descriptor.service,
    resourceKeys: Object.freeze([...descriptor.resourceKeys]),
    operations: Object.freeze(operations),
    label: descriptor.label,
    summary: descriptor.summary,
    availability: descriptor.availability,
    write: service.mutates === true,
    foundation: siteRules.foundation,
    externalSetup: siteRules.externalSetup,
    ownerActions: Object.freeze(ownerActions),
    notes: Object.freeze([...descriptor.notes]),
    siteRules
  };
  return deepFreeze({ ...payload, digest: digestOf(payload) });
}

/**
 * Build the immutable registry. `extensions` must contain only descriptors
 * created by `defineExtension()` in this process; anything else is refused
 * before a single entry is produced.
 *
 * @param {object} [options]
 * @param {object[]} [options.extensions] reviewed `defineExtension()` values
 * @param {string} [options.registryVersion] the wiring's expected registry version
 */
export function createServiceRegistry({ extensions = [], registryVersion = REGISTRY_VERSION } = {}) {
  if (registryVersion !== REGISTRY_VERSION) {
    refuse('registry_version_unsupported',
      'This wiring expects registry version ' + REGISTRY_VERSION);
  }
  validateServiceCatalog();
  if (!Array.isArray(extensions)) {
    refuse('extension_list_invalid', 'extensions must be an array of reviewed descriptors');
  }

  const entries = [];
  for (const id of SERVICE_IDS) {
    const siteRules = SERVICE_SITE_RULES[id];
    if (!siteRules) {
      refuse('site_rules_missing', 'Service ' + id + ' has no reviewed site rules');
    }
    entries.push(platformEntry(getService(id), siteRules));
  }

  const seen = new Set(entries.map(entry => entry.id));
  for (const extension of extensions) {
    if (!isTrustedExtension(extension)) {
      refuse('untrusted_extension_descriptor',
        'Only descriptors created by defineExtension() in reviewed code may be registered');
    }
    if (seen.has(extension.id)) {
      refuse('duplicate_service_id', 'Duplicate registry id ' + extension.id);
    }
    seen.add(extension.id);
    entries.push(extensionEntry(extension));
  }

  const sorted = entries.slice().sort((a, b) => a.id.localeCompare(b.id));
  const byId = new Map(sorted.map(entry => [entry.id, entry]));
  const pin = deepFreeze({
    registryVersion: REGISTRY_VERSION,
    serviceCatalogVersion: SERVICE_CATALOG_VERSION,
    operationVersion: OPERATION_VERSION,
    scopePolicyVersion: SCOPE_POLICY_VERSION,
    costPolicyVersion: COST_POLICY_VERSION
  });
  const payload = {
    v: REGISTRY_VERSION,
    kind: REGISTRY_KIND,
    pin,
    entries: sorted
  };

  function assertAligned() {
    validateServiceCatalog();
    for (const entry of sorted) {
      const service = getService(entry.service);
      if (service.mutates !== entry.write) {
        refuse('registry_catalogue_drift',
          'Entry ' + entry.id + ' no longer matches the service mutation flag');
      }
      for (const resourceKey of entry.resourceKeys) {
        const resource = service.resources.find(candidate => candidate.key === resourceKey);
        if (!resource) {
          refuse('registry_catalogue_drift',
            'Entry ' + entry.id + ' points at a removed resource ' + resourceKey);
        }
        const pinned = entry.operations.find(item => item.resourceKey === resourceKey);
        if (!pinned || pinned.apply !== (resource.operations.apply ?? null) ||
            pinned.remove !== (resource.operations.remove ?? null)) {
          refuse('registry_catalogue_drift',
            'Entry ' + entry.id + ' no longer matches ' + resourceKey + ' operations');
        }
      }
      const siteRules = SERVICE_SITE_RULES[entry.service];
      if (!siteRules || digestOf(siteRules) !== digestOf(entry.siteRules)) {
        refuse('registry_catalogue_drift',
          'Entry ' + entry.id + ' no longer matches the reviewed site rules');
      }
      const ownerIds = manualRequirements(entry.service).map(item => item.id).sort();
      if (ownerIds.join(',') !== entry.ownerActions.map(item => item.id).join(',')) {
        refuse('registry_catalogue_drift',
          'Entry ' + entry.id + ' no longer matches the service manual steps');
      }
    }
    return Object.freeze({ ok: true, entries: sorted.length, digest: registryDigest() });
  }

  function list({ kind = null, availability = null, service = null } = {}) {
    return Object.freeze(sorted.filter(entry =>
      (kind === null || entry.kind === kind) &&
      (availability === null || entry.availability === availability) &&
      (service === null || entry.service === service)));
  }

  function get(id) {
    const entry = byId.get(id);
    if (!entry) {
      refuse('unknown_service', 'Unknown catalogue service ' + String(id));
    }
    return entry;
  }

  function registryDigest() {
    return digestOf(payload);
  }

  return deepFreeze({
    v: REGISTRY_VERSION,
    kind: REGISTRY_KIND,
    pin,
    digest: registryDigest(),
    entries: Object.freeze(sorted),
    assertAligned,
    get,
    list,
    has: id => byId.has(id),
    register() {
      refuse('registry_immutable',
        'The registry is built once from reviewed code; register a defineExtension() descriptor instead');
    },
    describe() {
      return deepFreeze({
        v: REGISTRY_VERSION,
        kind: REGISTRY_KIND,
        pin,
        digest: registryDigest(),
        entries: sorted.map(entry => deepFreeze({
          v: entry.v,
          kind: entry.kind,
          id: entry.id,
          service: entry.service,
          resourceKeys: entry.resourceKeys,
          label: entry.label,
          availability: entry.availability,
          write: entry.write,
          digest: entry.digest
        }))
      });
    }
  });
}

export { CatalogError };
