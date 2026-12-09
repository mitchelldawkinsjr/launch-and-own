// WS12 catalogue projections shared by the inventory, the action paths and
// the screens.
//
// Everything here is read from the reviewed WS2 catalogue and the reviewed
// WS3 cost policy. The operational inventory does not invent a second service
// table, a second price or a second uninstall policy: it projects the same
// closed catalogue the provisioning contracts enforce.
//
// No I/O, no provider call, no credential and no stored owner data.

import {
  deepFreeze,
  getOperation,
  getService
} from '../../src/ws2-provisioning/index.mjs';
import {
  PROVIDER_LIMITS,
  SERVICE_COST_POLICY
} from '../../src/ws3-security/index.mjs';

export const EFFECTS = Object.freeze(['create', 'mutate', 'read', 'delete', 'unknown']);

// A checkpoint names a service id; an inventory row may name an id this build
// cannot read (for example a row written by a newer catalogue). Such a row is
// reported honestly instead of crashing the whole list.
export function serviceDescriptor(serviceId) {
  try {
    return getService(serviceId);
  } catch {
    return null;
  }
}

export function resourceDescriptor(serviceId, resourceKey) {
  const service = serviceDescriptor(serviceId);
  if (!service) return null;
  return service.resources.find(resource => resource.key === resourceKey) ?? null;
}

export function operationEffect(operationId) {
  try {
    return getOperation(operationId).effect;
  } catch {
    return 'unknown';
  }
}

function resourceRisk(service) {
  const dataAtRisk = [];
  const dispositions = [];
  for (const resource of service.resources) {
    const uninstall = resource.uninstall;
    dispositions.push(deepFreeze({
      resourceKey: resource.key,
      disposition: uninstall.disposition,
      requiresDataDeletionAcknowledgement:
        uninstall.requiresDataDeletionAcknowledgement === true,
      reason: uninstall.reason ?? null
    }));
    if (uninstall.requiresDataDeletionAcknowledgement !== true) continue;
    if (uninstall.disposition === 'delete' || uninstall.disposition === 'cascade') {
      dataAtRisk.push(resource.key);
    }
  }
  return deepFreeze({
    destructive: dataAtRisk.length > 0,
    dataAtRisk: Object.freeze([...dataAtRisk].sort()),
    dispositions: Object.freeze(dispositions),
    contract: Object.freeze({ ...(service.uninstallContract ?? {}) })
  });
}

/**
 * What an uninstall would destroy for this catalogue service. Derived from
 * the reviewed WS2 uninstall dispositions — never from the browser and never
 * from a manifest the owner has not reviewed.
 */
export function uninstallRiskFor(serviceId) {
  const service = serviceDescriptor(serviceId);
  if (!service) {
    return deepFreeze({
      known: false,
      destructive: false,
      dataAtRisk: Object.freeze([]),
      dispositions: Object.freeze([]),
      contract: Object.freeze({})
    });
  }
  return deepFreeze({ known: true, ...resourceRisk(service) });
}

function limitsFor(policy) {
  if (!policy || !Array.isArray(policy.products) || policy.products.length === 0) {
    return Object.freeze([]);
  }
  const products = new Set(policy.products);
  return Object.freeze(Object.entries(PROVIDER_LIMITS)
    .filter(([, limits]) => products.has(limits.product))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, limits]) => deepFreeze({ id, ...limits })));
}

/**
 * Published limits and the reviewed cost policy for an installed service.
 * `usage` is deliberately null: this inventory holds no measured usage, and a
 * published allowance must never be rendered as the owner's current usage.
 */
export function limitsViewFor(serviceId) {
  const service = serviceDescriptor(serviceId);
  const policy = SERVICE_COST_POLICY[serviceId] ?? null;
  if (!policy) {
    return deepFreeze({
      known: false,
      review: 'unknown',
      billing: 'unknown',
      owner: 'unknown',
      products: Object.freeze([]),
      limits: Object.freeze({}),
      providerLimits: Object.freeze([]),
      usage: null,
      note: service
        ? 'No cost policy is recorded for this service.'
        : 'This service is not in the catalogue this build knows.'
    });
  }
  return deepFreeze({
    known: true,
    review: policy.review,
    billing: policy.billing,
    owner: policy.owner,
    products: Object.freeze([...(policy.products ?? [])]),
    limits: Object.freeze({ ...(policy.limits ?? {}) }),
    providerLimits: limitsFor(policy),
    usage: null,
    note: policy.note ?? null
  });
}

export function providersOf(resources) {
  const providers = new Set();
  for (const resource of resources) {
    if (typeof resource.provider === 'string' && resource.provider) {
      providers.add(resource.provider);
    }
  }
  return Object.freeze([...providers].sort());
}

// Closed set of key/value pairs the screens may show. Keeping this list here
// makes an accidental future field addition visible in review instead of
// silently reaching a page.
export const RECORD_KEYS = Object.freeze([
  'v', 'kind', 'service', 'entryId', 'entryKind', 'label', 'summary',
  'releaseAvailability', 'status', 'statusLabel', 'siteId', 'fenceDigest',
  'jobId', 'jobLink', 'detailHref', 'latestJobId', 'liveJobId',
  'attention', 'activity', 'pendingVerification',
  'levels', 'evidence', 'resources', 'providers', 'limits', 'uninstall',
  'links', 'actions', 'generatedAt'
]);
