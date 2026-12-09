// WS10 owner-facing dependency, permission and cost display model.
//
// One projection per registry entry, built only from reviewed sources:
// the WS2 dependency graph and manual steps, the WS3 scope catalogue and
// consent copy, and the WS3 cost policy with its published provider limits.
// Nothing here estimates a dollar amount, enables billing, calls a provider or
// renders HTML: WS6 owns the browser shell and WS12 owns the inventory, and
// both consume this model.
//
// The truthfulness rule is explicit in every card: a registry entry is a
// capability descriptor, not a release. `availability` stays `not_available`
// until the release matrix and real evidence say otherwise.

import {
  deepFreeze,
  getService,
  manualRequirements,
  transitiveDependencies
} from '../../src/ws2-provisioning/index.mjs';
import {
  PROVIDER_LIMITS,
  SERVICE_COST_POLICY,
  planScopeRequest,
  requiredScopesForService,
  scopeConsentCopy,
  scopeRequirementsForService,
  servicePurpose
} from '../../src/ws3-security/index.mjs';
import { assessCompatibility } from './compatibility.mjs';
import { refuse } from './errors.mjs';

export const DISPLAY_VERSION = 1;
export const LIFECYCLE_STEPS = Object.freeze(['review', 'approve', 'apply', 'verify']);

const isPlainObject = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

function grantsList(grants) {
  if (grants === null || grants === undefined) return null;
  if (Array.isArray(grants)) return grants;
  if (!isPlainObject(grants)) {
    refuse('invalid_site_grants', 'grants must be an array or an object keyed by provider');
  }
  const all = [];
  for (const provider of ['github', 'cloudflare']) {
    const value = grants[provider];
    const scopes = Array.isArray(value) ? value : value?.scopes;
    if (scopes !== undefined) {
      if (!Array.isArray(scopes) || scopes.some(item => typeof item !== 'string')) {
        refuse('invalid_site_grants', 'grants.' + provider + ' must be an array of scopes');
      }
      all.push(...scopes);
    }
  }
  return all;
}

function dependencyView(registry, entry) {
  if (entry.foundation) return Object.freeze([]);
  return Object.freeze(transitiveDependencies(entry.service).map(id => {
    const dependency = getService(id);
    return Object.freeze({ id, label: dependency.label });
  }));
}

function permissionView(entry, grants) {
  const serviceId = entry.service;
  const scopes = grantsList(grants);
  const plan = planScopeRequest({
    serviceId,
    ...(scopes === null ? {} : { grantedScopes: scopes })
  });
  const consent = scopeConsentCopy(serviceId, plan);
  const requirements = scopes === null ? Object.freeze([]) : scopeRequirementsForService(serviceId, {
    grantedScopes: scopes
  });
  return deepFreeze({
    purpose: servicePurpose(serviceId),
    checked: scopes !== null,
    requiredScopes: requiredScopesForService(serviceId),
    requestedScopes: plan.requestedScopes,
    purposeScopes: plan.purposeScopes,
    newScopes: plan.newScopes,
    missingScopes: plan.missingScopes,
    providerConsentRequired: plan.providerConsentRequired,
    requirements,
    heading: consent.heading,
    body: consent.body
  });
}

function providerLimitsFor(policy) {
  if (!policy || !Array.isArray(policy.products) || policy.products.length === 0) {
    return Object.freeze([]);
  }
  const products = new Set(policy.products);
  return Object.freeze(Object.entries(PROVIDER_LIMITS)
    .filter(([, limits]) => products.has(limits.product))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, limits]) => Object.freeze({ id, ...limits })));
}

function costView(entry, costReviewed) {
  const policy = SERVICE_COST_POLICY[entry.service];
  if (!policy) {
    return Object.freeze({
      review: 'unknown',
      acknowledged: false,
      billing: 'unknown',
      owner: 'unknown',
      products: Object.freeze([]),
      limits: Object.freeze({}),
      providerLimits: Object.freeze([]),
      note: 'No cost policy is recorded for this service.',
      acknowledgementRequired: false
    });
  }
  return deepFreeze({
    review: policy.review,
    acknowledged: costReviewed === true,
    billing: policy.billing,
    owner: policy.owner,
    products: Object.freeze([...(policy.products ?? [])]),
    limits: Object.freeze({ ...(policy.limits ?? {}) }),
    providerLimits: providerLimitsFor(policy),
    note: policy.note ?? null,
    acknowledgementRequired: policy.review === 'reviewed'
  });
}

function lifecycleView(entry) {
  const readOnly = entry.write !== true;
  let path = 'activation_shell';
  if (entry.foundation) path = 'existing_launch_flow';
  else if (entry.externalSetup) path = 'existing_external_setup';
  else if (entry.kind === 'extension' && entry.availability === 'fixture_only') path = 'fixture_demo';
  return deepFreeze({
    path,
    steps: readOnly
      ? Object.freeze(['review', 'verify'])
      : LIFECYCLE_STEPS,
    availability: 'not_available',
    liveVerified: false,
    note: readOnly
      ? 'This service only verifies an existing provider policy; it creates nothing.'
      : 'Every write runs through the shared review, approval, apply and verify path.'
  });
}

function ownerActionsView(entry, acknowledgedManualSteps) {
  const acknowledged = new Set(acknowledgedManualSteps);
  const ids = new Set(entry.ownerActions.map(item => item.id));
  return Object.freeze(manualRequirements(entry.service)
    .filter(item => ids.has(item.id))
    .map(item => Object.freeze({
      id: item.id,
      description: item.description,
      acknowledged: acknowledged.has(item.id)
    })));
}

/**
 * Build the complete display model for one registry entry. With no site the
 * compatibility section says `needs_site`; with no grants the permission
 * section is marked unchecked instead of assuming a grant.
 */
export function describeService({
  registry, serviceId, site = null, readyServices = [], grants = null,
  capabilitySnapshot = null, acknowledgedManualSteps = [], costReviewed = false,
  now = Math.floor(Date.now() / 1000)
} = {}) {
  if (!registry || typeof registry.get !== 'function') {
    refuse('registry_required', 'A service registry is required');
  }
  const entry = registry.get(serviceId);
  const compatibility = site === null
    ? deepFreeze({
      v: 1,
      state: 'needs_site',
      canAttempt: false,
      verified: false,
      reasons: Object.freeze([{ code: 'needs_site', message: 'No discovered site was supplied', kind: 'missing' }]),
      checks: Object.freeze({}),
      missing: Object.freeze({ dependencies: [], scopes: [], features: [], manualSteps: [] })
    })
    : assessCompatibility({
      registry, serviceId, site, readyServices, grants, capabilitySnapshot,
      acknowledgedManualSteps, costReviewed, now
    });

  return deepFreeze({
    v: DISPLAY_VERSION,
    kind: 'launch-and-own-service-display',
    id: entry.id,
    kindOfEntry: entry.kind,
    service: entry.service,
    label: entry.label,
    summary: entry.summary,
    notes: entry.notes,
    availability: entry.availability,
    dependencies: dependencyView(registry, entry),
    permissions: permissionView(entry, grants),
    cost: costView(entry, costReviewed),
    ownerActions: ownerActionsView(entry, acknowledgedManualSteps),
    lifecycle: lifecycleView(entry),
    compatibility,
    truth: Object.freeze({
      availability: 'not_available',
      liveVerified: false,
      releaseMatrixGoverns: true,
      note: 'A registry entry is a reviewed capability, not a live-service claim.'
    })
  });
}

/** Every entry for a site board, most actionable first. */
export function describeBoard({ registry, ...rest } = {}) {
  if (!registry || typeof registry.list !== 'function') {
    refuse('registry_required', 'A service registry is required');
  }
  return Object.freeze(registry.list().map(entry =>
    describeService({ registry, serviceId: entry.id, ...rest })));
}

/**
 * Deterministic plain-text card for the developer guide, CLI output and tests.
 * It never renders HTML and never re-orders owner decisions.
 */
export function formatServiceCard(view) {
  if (!isPlainObject(view) || view.v !== DISPLAY_VERSION ||
      view.kind !== 'launch-and-own-service-display' ||
      !view.compatibility || !view.permissions || !view.cost || !view.lifecycle ||
      !view.truth || !Array.isArray(view.dependencies) || !Array.isArray(view.ownerActions)) {
    refuse('invalid_display_view', 'A display model produced by describeService is required');
  }
  const lines = [];
  lines.push(view.label + ' [' + view.id + '] (' + view.kindOfEntry + ' → ' + view.service + ')');
  lines.push('  ' + view.summary);
  lines.push('  State: ' + view.compatibility.state +
    (view.compatibility.canAttempt ? ' (can be added)' : ' (not addable yet)'));
  if (view.compatibility.reasons.length > 0) {
    for (const item of view.compatibility.reasons) {
      lines.push('  - ' + item.message + ' [' + item.code + ']');
    }
  }
  lines.push('  Depends on: ' + (view.dependencies.length === 0
    ? 'nothing else'
    : view.dependencies.map(item => item.id + ' (' + item.label + ')').join(', ')));
  lines.push('  Permissions: ' + (view.permissions.requiredScopes.length === 0
    ? 'none'
    : view.permissions.requiredScopes.join(', ')) +
    (view.permissions.checked
      ? view.permissions.missingScopes.length === 0 ? ' — covered' :
        ' — missing ' + view.permissions.missingScopes.join(', ')
      : ' — not checked against a current grant'));
  lines.push('  Cost: ' + view.cost.review + ', billing ' + view.cost.billing +
    ', owner ' + view.cost.owner +
    (view.cost.acknowledgementRequired
      ? view.cost.acknowledged ? ' — acknowledged' : ' — acknowledgement required'
      : ''));
  const outstanding = view.ownerActions.filter(action => !action.acknowledged);
  lines.push('  Owner steps: ' + (view.ownerActions.length === 0
    ? 'none'
    : outstanding.length === 0
      ? 'all acknowledged'
      : outstanding.map(action => action.id).join(', ') + ' outstanding'));
  lines.push('  Lifecycle: ' + view.lifecycle.path + ' → ' + view.lifecycle.steps.join(' → '));
  lines.push('  Availability: ' + view.truth.availability + ' — ' + view.truth.note);
  return lines.join('\n');
}
