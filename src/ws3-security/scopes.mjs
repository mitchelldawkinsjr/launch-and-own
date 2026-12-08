// Least-privilege scope policy for the WS2 service catalogue.
//
// The catalogue is closed: a service names the scopes it needs, and this module
// decides which of those belong in the ordinary launch grant, which must be
// requested only for one purpose, and which are broader than the operation
// actually performs. It never requests a provider scope from input.
//
// Two grants are deliberately separate:
//   current  - what the committed Worker configuration requests today (WS1)
//   approved - the narrower launch base this contract recommends
//
// The difference is a review finding, not a silent config change. Domain/OAuth
// owns the OAuth client registration; the wiring stream owns the consent route.

import { deepFreeze, digestOf } from '../ws2-provisioning/canonical.mjs';
import { getService, SERVICES, SERVICE_IDS } from '../ws2-provisioning/services.mjs';
import { transitiveDependencies } from '../ws2-provisioning/graph.mjs';
import { SCOPE_BASELINE } from '../ws1-baseline/inventory.mjs';
import { fail } from './errors.mjs';

export const SCOPE_POLICY_VERSION = 1;

export const PROVIDERS = Object.freeze(['github', 'cloudflare']);

export const PURPOSES = Object.freeze([
  'sign_in',
  'forms',
  'domain',
  'redirects',
  'email_routing',
  'analytics',
  'previews',
  'assistant',
  'edits'
]);

export const SCOPE_TIERS = Object.freeze([
  'launch_base',
  'optional_incremental',
  'current_base_optional',
  'conditional'
]);

const GITHUB = 'github';
const CLOUDFLARE = 'cloudflare';

const entry = (provider, id, input) => Object.freeze({
  provider,
  id,
  tier: input.tier,
  purposes: Object.freeze([...input.purposes].sort()),
  operations: Object.freeze([...input.operations]),
  risk: input.risk,
  leastPrivilege: input.leastPrivilege,
  note: input.note,
  evidence: Object.freeze([...input.evidence])
});

export const SCOPE_CATALOG = Object.freeze({
  github: Object.freeze({
    'contents:write': entry(GITHUB, 'contents:write', {
      tier: 'launch_base',
      purposes: ['sign_in', 'forms', 'redirects', 'assistant', 'edits'],
      operations: ['commit approved files', 'create the reviewed edit branch'],
      risk: 'high',
      leastPrivilege: 'required',
      note: 'The launch writes one atomic commit and later an edit writes one reviewed branch. It cannot be narrowed further for this operation.',
      evidence: ['onboarding/wrangler.jsonc', 'pipeline/provision-imported-site.mjs', 'docs/contracts/WS1-BASELINE.md']
    }),
    'repository_creation:write': entry(GITHUB, 'repository_creation:write', {
      tier: 'launch_base',
      purposes: ['sign_in', 'assistant'],
      operations: ['create the customer repository'],
      risk: 'high',
      leastPrivilege: 'required',
      note: 'Preferred over administration:write. It creates a repository but does not administer an existing account or repository.',
      evidence: ['onboarding/wrangler.jsonc', 'pipeline/provision-site.mjs', 'docs/contracts/WS1-BASELINE.md']
    }),
    'administration:write': entry(GITHUB, 'administration:write', {
      tier: 'current_base_optional',
      purposes: ['sign_in'],
      operations: ['broader repository administration'],
      risk: 'high',
      leastPrivilege: 'narrowable',
      note: 'An alternative label for repository creation in the baseline. Request repository_creation:write instead; keep this only if GitHub rejects that permission on the live App.',
      evidence: ['src/ws1-baseline/inventory.mjs', 'docs/HANDOFF_DOMAIN_OAUTH.md']
    }),
    'pull_requests:write': entry(GITHUB, 'pull_requests:write', {
      tier: 'optional_incremental',
      purposes: ['edits'],
      operations: ['open the reviewed pull request', 'merge the exact approved PR when the owner chose publish'],
      risk: 'high',
      leastPrivilege: 'required',
      note: 'Separate from launch. It is requested only through the reviewed edit flow, never at ordinary sign-in.',
      evidence: ['docs/contracts/IMPORTED_SITE_CONTRACTS.md', 'pipeline/merge-approved-pr.mjs']
    }),
    'metadata:read': entry(GITHUB, 'metadata:read', {
      tier: 'launch_base',
      purposes: ['sign_in', 'forms', 'domain', 'redirects', 'email_routing', 'analytics', 'previews', 'assistant', 'edits'],
      operations: ['read repository and installation metadata'],
      risk: 'low',
      leastPrivilege: 'required',
      note: 'Needed to verify the owner and repository identity before a write.',
      evidence: ['docs/contracts/WS1-BASELINE.md', 'onboarding/worker.mjs']
    })
  }),
  cloudflare: Object.freeze({
    'account-settings.read': entry(CLOUDFLARE, 'account-settings.read', {
      tier: 'launch_base',
      purposes: ['sign_in'],
      operations: ['list the owner account'],
      risk: 'low',
      leastPrivilege: 'required',
      note: 'The account selector needs the account list. It grants no write.',
      evidence: ['onboarding/wrangler.jsonc', 'onboarding/worker.mjs']
    }),
    'account-settings.write': entry(CLOUDFLARE, 'account-settings.write', {
      tier: 'launch_base',
      purposes: ['sign_in', 'analytics', 'forms'],
      operations: ['register Web Analytics', 'create a Turnstile widget'],
      risk: 'high',
      leastPrivilege: 'required',
      note: 'Used by the bundled analytics registration and the owned Turnstile widget. The exact site/project is bound in the approval.',
      evidence: ['pipeline/web-analytics.mjs', 'pipeline/customer-form-worker.mjs', 'docs/contracts/WS1-BASELINE.md']
    }),
    'page.read': entry(CLOUDFLARE, 'page.read', {
      tier: 'launch_base',
      purposes: ['sign_in', 'domain', 'redirects', 'analytics', 'previews'],
      operations: ['read the Pages project', 'verify the preview policy'],
      risk: 'low',
      leastPrivilege: 'required',
      note: 'Required to verify the owner project before any attach or publish.',
      evidence: ['pipeline/provision-site.mjs', 'pipeline/pages-preview-policy.mjs']
    }),
    'page.write': entry(CLOUDFLARE, 'page.write', {
      tier: 'launch_base',
      purposes: ['sign_in', 'domain'],
      operations: ['create the Pages project', 'attach the reviewed hostname'],
      risk: 'high',
      leastPrivilege: 'required',
      note: 'Cloudflare exposes one Pages write scope. The operation is narrowed by the approved project name, account and exact hostname.',
      evidence: ['pipeline/provision-site.mjs', 'pipeline/domain-approval-review.mjs']
    }),
    'offline_access': entry(CLOUDFLARE, 'offline_access', {
      tier: 'launch_base',
      purposes: ['sign_in'],
      operations: ['refresh a short-lived OAuth grant'],
      risk: 'medium',
      leastPrivilege: 'required',
      note: 'Without it a one-hour launch would fail mid-run. Refresh rotation and the 30-second lease are bounded by the session.',
      evidence: ['onboarding/token-lifecycle.mjs', 'onboarding/wrangler.jsonc']
    }),
    'zone.read': entry(CLOUDFLARE, 'zone.read', {
      tier: 'current_base_optional',
      purposes: ['domain', 'email_routing'],
      operations: ['read the owner zone'],
      risk: 'medium',
      leastPrivilege: 'optional',
      note: 'Not needed to launch a pages.dev site. It belongs in the domain or email purpose request, not ordinary sign-in.',
      evidence: ['src/ws1-baseline/inventory.mjs', 'onboarding/wrangler.jsonc']
    }),
    'zone-settings.read': entry(CLOUDFLARE, 'zone-settings.read', {
      tier: 'current_base_optional',
      purposes: ['domain', 'email_routing'],
      operations: ['read zone settings'],
      risk: 'medium',
      leastPrivilege: 'unnecessary',
      note: 'No WS2 operation requires it. Remove it from the ordinary sign-in grant and add it only if a future reviewed domain step proves it is needed.',
      evidence: ['src/ws1-baseline/inventory.mjs', 'onboarding/wrangler.jsonc']
    }),
    'dns.read': entry(CLOUDFLARE, 'dns.read', {
      tier: 'current_base_optional',
      purposes: ['domain', 'email_routing'],
      operations: ['read the owner DNS state'],
      risk: 'medium',
      leastPrivilege: 'optional',
      note: 'Needed only to verify a domain or Email Routing precondition. Launch does not read DNS.',
      evidence: ['src/ws1-baseline/inventory.mjs', 'docs/POST_LAUNCH_OPTIONS_APPROVALS.md']
    }),
    'email-routing-address.read': entry(CLOUDFLARE, 'email-routing-address.read', {
      tier: 'current_base_optional',
      purposes: ['email_routing'],
      operations: ['read verified destination addresses'],
      risk: 'medium',
      leastPrivilege: 'optional',
      note: 'Only the email purpose needs it; ordinary launch does not touch mail.',
      evidence: ['src/ws1-baseline/inventory.mjs', 'docs/contracts/WS1-BASELINE.md']
    }),
    'email-routing-rule.read': entry(CLOUDFLARE, 'email-routing-rule.read', {
      tier: 'current_base_optional',
      purposes: ['email_routing'],
      operations: ['read the existing forwarding rule'],
      risk: 'medium',
      leastPrivilege: 'optional',
      note: 'Only the email purpose needs it; it is not part of launch.',
      evidence: ['src/ws1-baseline/inventory.mjs', 'pipeline/domain-approval-review.mjs']
    }),
    'email-routing-rule.write': entry(CLOUDFLARE, 'email-routing-rule.write', {
      tier: 'current_base_optional',
      purposes: ['email_routing'],
      operations: ['create the exact contact@hostname rule'],
      risk: 'high',
      leastPrivilege: 'optional-write',
      note: 'The highest-risk scope currently present before the owner asks for email. Move it to purpose=email_routing and keep the fixed alias, verified destination and applied-domain gates.',
      evidence: ['onboarding/wrangler.jsonc', 'docs/POST_LAUNCH_OPTIONS_APPROVALS.md', 'docs/contracts/WS1-BASELINE.md']
    }),
    'email-routing-account-rule.read': entry(CLOUDFLARE, 'email-routing-account-rule.read', {
      tier: 'current_base_optional',
      purposes: ['email_routing'],
      operations: ['read account-level email routing rules'],
      risk: 'medium',
      leastPrivilege: 'unnecessary',
      note: 'WS2 does not declare this scope for any operation. Remove it from ordinary sign-in unless a live provider check proves a read is required.',
      evidence: ['src/ws1-baseline/inventory.mjs', 'onboarding/wrangler.jsonc']
    }),
    'd1.write': entry(CLOUDFLARE, 'd1.write', {
      tier: 'optional_incremental',
      purposes: ['forms', 'assistant'],
      operations: ['create the customer D1 database', 'delete the recorded customer database after acknowledgement'],
      risk: 'high',
      leastPrivilege: 'required',
      note: 'Purpose-scoped to forms or assistant. The owner consent screen names the exact database and site; this is never a sign-in scope.',
      evidence: ['onboarding/wrangler.jsonc', 'onboarding/worker.mjs', 'docs/CUSTOMER_FORM_WORKER.md']
    }),
    'workers-scripts.admin': entry(CLOUDFLARE, 'workers-scripts.admin', {
      tier: 'optional_incremental',
      purposes: ['forms', 'assistant'],
      operations: ['upload the reviewed Worker script', 'delete the recorded Worker'],
      risk: 'high',
      leastPrivilege: 'required',
      note: 'Cloudflare has no narrower Worker-upload scope. The script source, bindings and exact name are bound to the approval; forms and assistant each ask separately.',
      evidence: ['onboarding/wrangler.jsonc', 'pipeline/customer-form-worker.mjs', 'assistant/worker.mjs']
    }),
    'ai.write': entry(CLOUDFLARE, 'ai.write', {
      tier: 'optional_incremental',
      purposes: ['assistant'],
      operations: ['bind Workers AI for the customer assistant'],
      risk: 'high',
      leastPrivilege: 'required',
      note: 'Only the assistant purpose requests it. The model gets no credentials, and a daily Neuron budget is checked before inference.',
      evidence: ['onboarding/assistant-setup.mjs', 'docs/design/personal-assistant/threat-model.md']
    }),
    'access-org.read': entry(CLOUDFLARE, 'access-org.read', {
      tier: 'conditional',
      purposes: ['assistant', 'previews'],
      operations: ['read the owner Access organisation when discovery is explicitly enabled'],
      risk: 'medium',
      leastPrivilege: 'conditional',
      note: 'Requested only with OPTION_ASSISTANT_ACCESS_DISCOVERY_ENABLED. It is never part of sign-in or the beta assistant grant.',
      evidence: ['onboarding/assistant-setup.mjs']
    }),
    'access-app.read': entry(CLOUDFLARE, 'access-app.read', {
      tier: 'conditional',
      purposes: ['assistant', 'previews'],
      operations: ['read the owner Access application when discovery is explicitly enabled'],
      risk: 'medium',
      leastPrivilege: 'conditional',
      note: 'Read-only discovery only. No Access write scope exists, so preview protection remains a manual review.',
      evidence: ['onboarding/assistant-setup.mjs', 'docs/PAGES_PR_PREVIEW_SAFETY.md']
    })
  })
});

Object.freeze(SCOPE_CATALOG.cloudflare);

export const CURRENT_BASE_SCOPES = deepFreeze({
  github: [...SCOPE_BASELINE.github.appPermissions]
    .map(value => value.replace(/\s*\(.*\)$/, '').trim())
    .filter(value => !value.includes(' '))
    .sort(),
  cloudflare: [...SCOPE_BASELINE.cloudflare.base].sort()
});

export const APPROVED_BASE_SCOPES = deepFreeze({
  github: ['contents:write', 'metadata:read', 'repository_creation:write'].sort(),
  cloudflare: [
    'account-settings.read',
    'account-settings.write',
    'offline_access',
    'page.read',
    'page.write'
  ].sort()
});

export const PREFERRED_ALTERNATIVE = Object.freeze({
  github: 'repository_creation:write'
});

export const SERVICE_PURPOSES = Object.freeze({
  zip_launch: 'sign_in',
  forms: 'forms',
  domain: 'domain',
  redirects: 'redirects',
  email_routing: 'email_routing',
  analytics: 'analytics',
  previews: 'previews',
  assistant: 'assistant'
});

const CONSENT_ACTIONS = Object.freeze({
  zip_launch: 'create your private website repository, commit the files you approved, create the Pages project and register visitor insights',
  forms: 'create a dedicated contact-form database and Worker in your Cloudflare account and turn on the one form you reviewed',
  domain: 'attach the hostname you reviewed to your own Pages project; DNS and TLS stay yours',
  redirects: 'publish the exact _redirects file you reviewed',
  email_routing: 'create the one contact@hostname forwarding rule you reviewed; MX and routing enablement stay yours',
  analytics: 'review the visitor insights site for your project',
  previews: 'read your Pages preview policy; this does not turn previews on',
  assistant: 'create the assistant database and Worker in your account; the GitHub App and Access application stay yours'
});

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function normalizedScopes(scopes) {
  if (Array.isArray(scopes)) {
    return [...new Set(scopes.map(scope => String(scope).trim()).filter(Boolean))].sort();
  }
  if (!isPlainObject(scopes)) return [];
  const all = [];
  for (const provider of PROVIDERS) {
    const list = scopes[provider];
    if (!Array.isArray(list)) continue;
    all.push(...list.map(scope => String(scope).trim()).filter(Boolean));
  }
  return [...new Set(all)].sort();
}

export function scopeEntry(provider, id) {
  if (!PROVIDERS.includes(provider)) fail('invalid_provider', 'Unknown scope provider: ' + String(provider));
  const found = Object.hasOwn(SCOPE_CATALOG[provider], id) ? SCOPE_CATALOG[provider][id] : null;
  if (!found) fail('unknown_scope', 'Scope ' + String(id) + ' is not in the WS3 catalogue', { provider, scope: id });
  return found;
}

export function listScopes(provider) {
  if (!PROVIDERS.includes(provider)) fail('invalid_provider', 'Unknown scope provider: ' + String(provider));
  return Object.freeze(Object.values(SCOPE_CATALOG[provider]).sort((a, b) => a.id.localeCompare(b.id)));
}

export function servicePurpose(serviceId) {
  getService(serviceId);
  const purpose = SERVICE_PURPOSES[serviceId];
  if (!purpose) fail('scope_purpose_missing', 'Service ' + serviceId + ' has no WS3 purpose');
  return purpose;
}

function serviceIdsFor(serviceId, includeDependencies) {
  getService(serviceId);
  const ids = [serviceId];
  if (includeDependencies) {
    for (const dependency of transitiveDependencies(serviceId)) {
      if (!ids.includes(dependency)) ids.push(dependency);
    }
  }
  return ids.sort();
}

function groupsFor(serviceId, includeDependencies, providers = null) {
  const groups = new Map();
  const wanted = providers ? new Set(providers) : null;
  for (const id of serviceIdsFor(serviceId, includeDependencies)) {
    const service = getService(id);
    for (const requirement of service.requires) {
      if (requirement.kind !== 'scope') continue;
      if (wanted && !wanted.has(requirement.provider)) continue;
      if (!PROVIDERS.includes(requirement.provider)) {
        fail('scope_provider_unknown', 'Service ' + id + ' declares an unknown provider');
      }
      const values = [...requirement.values].sort();
      for (const value of values) scopeEntry(requirement.provider, value);
      const key = requirement.provider + '|' + requirement.mode + '|' + values.join(',');
      if (groups.has(key)) continue;
      groups.set(key, Object.freeze({
        id: key,
        provider: requirement.provider,
        mode: requirement.mode === 'any' ? 'any' : 'all',
        values: Object.freeze(values)
      }));
    }
    for (const resource of service.resources) {
      for (const requirement of resource.requires) {
        if (requirement.kind !== 'scope') continue;
        if (wanted && !wanted.has(requirement.provider)) continue;
        const values = [...requirement.values].sort();
        for (const value of values) scopeEntry(requirement.provider, value);
        const key = requirement.provider + '|' + requirement.mode + '|' + values.join(',');
        if (groups.has(key)) continue;
        groups.set(key, Object.freeze({
          id: key,
          provider: requirement.provider,
          mode: requirement.mode === 'any' ? 'any' : 'all',
          values: Object.freeze(values)
        }));
      }
    }
  }
  return Object.freeze([...groups.values()].sort((a, b) => a.id.localeCompare(b.id)));
}

function preferredValues(group) {
  if (group.mode === 'all') return [...group.values];
  const preferred = PREFERRED_ALTERNATIVE[group.provider];
  if (preferred && group.values.includes(preferred)) return [preferred];
  return [group.values[0]];
}

function groupSatisfied(group, granted) {
  if (group.mode === 'any') return group.values.some(value => granted.has(value));
  return group.values.every(value => granted.has(value));
}

export function requiredScopesForService(serviceId, { includeDependencies = true, providers = null } = {}) {
  const all = new Set();
  for (const group of groupsFor(serviceId, includeDependencies, providers)) {
    for (const value of group.values) all.add(value);
  }
  return Object.freeze([...all].sort());
}

export function scopeRequirementsForService(
  serviceId,
  { includeDependencies = true, grantedScopes = [], providers = null } = {}
) {
  const granted = new Set(normalizedScopes(grantedScopes));
  return Object.freeze(groupsFor(serviceId, includeDependencies, providers).map(group => Object.freeze({
    id: group.id,
    provider: group.provider,
    mode: group.mode,
    values: group.values,
    preferred: Object.freeze(preferredValues(group)),
    satisfied: groupSatisfied(group, granted)
  })));
}

export function missingScopesForService(
  serviceId,
  grantedScopes,
  { includeDependencies = true, providers = null } = {}
) {
  const granted = new Set(normalizedScopes(grantedScopes));
  const missing = new Set();
  for (const group of groupsFor(serviceId, includeDependencies, providers)) {
    if (groupSatisfied(group, granted)) continue;
    for (const value of preferredValues(group)) missing.add(value);
  }
  return Object.freeze([...missing].sort());
}

// A grant is provider-scoped. Pooling GitHub and Cloudflare scopes lets a
// permission recorded against the wrong provider satisfy the intended group.
export function missingScopesForGrants(
  serviceId,
  grants,
  { includeDependencies = false, providers = null } = {}
) {
  const byProvider = {};
  for (const provider of PROVIDERS) {
    const value = isPlainObject(grants) ? grants[provider] : null;
    byProvider[provider] = new Set(normalizedScopes(value?.scopes ?? []));
  }
  const missing = new Set();
  for (const group of groupsFor(serviceId, includeDependencies, providers)) {
    const granted = byProvider[group.provider] ?? new Set();
    if (groupSatisfied(group, granted)) continue;
    for (const value of preferredValues(group)) missing.add(value);
  }
  return Object.freeze([...missing].sort());
}

function approvedBaseScopes() {
  return [...APPROVED_BASE_SCOPES.github, ...APPROVED_BASE_SCOPES.cloudflare].sort();
}

export function planScopeRequest({ serviceId, grantedScopes = CURRENT_BASE_SCOPES } = {}) {
  const purpose = servicePurpose(serviceId);
  const granted = new Set(normalizedScopes(grantedScopes));
  const requirements = scopeRequirementsForService(serviceId, { grantedScopes: [...granted] });
  const selected = new Set();
  const missing = new Set();
  for (const requirement of requirements) {
    if (!requirement.satisfied) for (const value of requirement.preferred) missing.add(value);
    for (const value of requirement.preferred) selected.add(value);
  }

  const requested = new Set(approvedBaseScopes());
  for (const value of selected) requested.add(value);
  const requestedScopes = [...requested].sort();
  const newScopes = requestedScopes.filter(scope => !granted.has(scope));
  const unusedScopes = [...granted].filter(scope => !requested.has(scope)).sort();
  const baseAheadOfNeed = unusedScopes.filter(scope => {
    for (const provider of PROVIDERS) {
      const table = SCOPE_CATALOG[provider];
      if (Object.hasOwn(table, scope) && table[scope].tier !== 'launch_base') return true;
    }
    return false;
  });

  const payload = {
    v: SCOPE_POLICY_VERSION,
    kind: 'launch-and-own-scope-request',
    serviceId,
    purpose,
    requestedScopes,
    purposeScopes: requestedScopes.filter(scope => !approvedBaseScopes().includes(scope)).sort(),
    newScopes: [...newScopes].sort(),
    missingScopes: [...missing].sort(),
    unusedScopes,
    baseAheadOfNeed,
    providerConsentRequired: newScopes.length > 0,
    ownerConsentRequired: true
  };
  return deepFreeze({ ...payload, digest: digestOf(payload) });
}

export function scopeConsentCopy(serviceId, plan = planScopeRequest({ serviceId })) {
  const purpose = servicePurpose(serviceId);
  const action = CONSENT_ACTIONS[serviceId];
  if (!action) fail('scope_consent_missing', 'No owner consent copy exists for ' + serviceId);
  const scopes = plan.requestedScopes;
  return deepFreeze({
    v: SCOPE_POLICY_VERSION,
    kind: 'launch-and-own-scope-consent',
    serviceId,
    purpose,
    heading: 'Allow ' + serviceId.replace(/_/g, ' ') + ' in your own accounts?',
    body: 'Launch & Own will ' + action + '. It asks for only these permissions: ' + scopes.join(', ') +
      '. Nothing is created until you approve the exact site plan.',
    newScopes: plan.newScopes,
    requestedScopes: scopes,
    providerConsentRequired: plan.providerConsentRequired,
    ownerConsentRequired: true
  });
}

export function assertScopeRequest({ serviceId, requested, grantedScopes = CURRENT_BASE_SCOPES } = {}) {
  if (!Array.isArray(requested) || requested.length === 0) {
    fail('invalid_scope_request', 'A scope request must be a non-empty array');
  }
  const plan = planScopeRequest({ serviceId, grantedScopes });
  const allowed = new Set(plan.requestedScopes);
  const seen = new Set();
  for (const scope of requested) {
    if (typeof scope !== 'string' || !scope.trim()) {
      fail('invalid_scope_request', 'Every requested scope must be a non-empty string');
    }
    if (seen.has(scope)) fail('duplicate_scope', 'Scope ' + scope + ' is requested twice');
    seen.add(scope);
    if (providerOf(scope) === 'unknown') {
      fail('unknown_scope', 'Scope ' + scope + ' is not in the WS3 catalogue');
    }
    if (!allowed.has(scope)) {
      fail('scope_not_least_privilege',
        'Scope ' + scope + ' is not required for ' + serviceId + ' purpose ' + plan.purpose,
        { serviceId, scope, allowed: plan.requestedScopes });
    }
  }
  for (const required of plan.missingScopes) {
    if (!seen.has(required)) {
      fail('scope_missing', 'The request omits required scope ' + required, { missing: required });
    }
  }
  return true;
}

function providerOf(scope) {
  if (Object.hasOwn(SCOPE_CATALOG.github, scope)) return 'github';
  if (Object.hasOwn(SCOPE_CATALOG.cloudflare, scope)) return 'cloudflare';
  return 'unknown';
}

export function assertScopeGranted({ serviceId, grantedScopes, includeDependencies = true } = {}) {
  const missing = missingScopesForService(serviceId, grantedScopes, { includeDependencies });
  if (missing.length) {
    fail('scope_missing', 'The provider grant is missing required scope(s): ' + missing.join(', '),
      { serviceId, missing });
  }
  return true;
}

export function reviewGrantedScopes({ serviceId, grantedScopes, includeDependencies = true } = {}) {
  const granted = normalizedScopes(grantedScopes);
  const missing = missingScopesForService(serviceId, granted, { includeDependencies });
  const required = new Set(requiredScopesForService(serviceId, { includeDependencies }));
  const findings = [];
  for (const scope of granted) {
    if (required.has(scope)) continue;
    const provider = providerOf(scope);
    if (provider === 'unknown') {
      findings.push(Object.freeze({
        code: 'scope_unknown', scope, severity: 'high',
        detail: 'The grant contains a scope outside the WS3 catalogue.'
      }));
      continue;
    }
    const found = SCOPE_CATALOG[provider][scope];
    findings.push(Object.freeze({
      code: found.tier === 'launch_base' ? 'scope_unused_for_service' : 'scope_ahead_of_need',
      scope,
      severity: found.tier === 'current_base_optional' || found.tier === 'optional_incremental' ? 'high' : 'low',
      detail: found.note
    }));
  }
  for (const scope of missing) {
    findings.push(Object.freeze({
      code: 'scope_missing', scope, severity: 'high',
      detail: 'The operation cannot run without this scope.'
    }));
  }
  return deepFreeze({
    v: SCOPE_POLICY_VERSION,
    kind: 'launch-and-own-scope-grant-review',
    serviceId,
    grantedScopes: granted,
    requiredScopes: [...required].sort(),
    missingScopes: missing,
    findings,
    ok: missing.length === 0
  });
}

export function validateScopePolicy() {
  const problems = [];
  const add = (code, detail) => problems.push(Object.freeze({ code, detail }));

  for (const serviceId of SERVICE_IDS) {
    if (!PURPOSES.includes(SERVICE_PURPOSES[serviceId])) {
      add('service_purpose_missing', serviceId);
    }
    try {
      const groups = groupsFor(serviceId, true);
      if (groups.length === 0) add('service_has_no_scopes', serviceId);
    } catch (error) {
      add('service_scope_invalid', serviceId + ': ' + error.message);
    }
  }

  for (const provider of PROVIDERS) {
    for (const found of Object.values(SCOPE_CATALOG[provider])) {
      if (!SCOPE_TIERS.includes(found.tier)) add('invalid_scope_tier', provider + ':' + found.id);
      if (!PURPOSES.includes('sign_in') ||
          found.purposes.some(purpose => !PURPOSES.includes(purpose))) {
        add('invalid_scope_purpose', provider + ':' + found.id);
      }
      if (!Array.isArray(found.evidence) || found.evidence.length === 0) {
        add('scope_evidence_missing', provider + ':' + found.id);
      }
      if (found.leastPrivilege === 'narrowable' && found.tier === 'launch_base') {
        add('narrowable_scope_in_base', provider + ':' + found.id);
      }
    }
  }

  for (const provider of PROVIDERS) {
    for (const scope of APPROVED_BASE_SCOPES[provider]) {
      if (!CURRENT_BASE_SCOPES[provider].includes(scope)) {
        add('approved_base_not_current', provider + ':' + scope);
      }
      if (!SCOPE_CATALOG[provider][scope]) add('approved_base_unknown', provider + ':' + scope);
    }
    for (const scope of CURRENT_BASE_SCOPES[provider]) {
      if (!SCOPE_CATALOG[provider][scope]) add('current_base_unknown', provider + ':' + scope);
    }
  }

  if (JSON.stringify(CURRENT_BASE_SCOPES.cloudflare) !== JSON.stringify([...SCOPE_BASELINE.cloudflare.base].sort())) {
    add('current_base_drift', 'WS3 current Cloudflare base does not match WS1');
  }

  for (const found of Object.values(SCOPE_CATALOG.github)) {
    if (found.tier !== 'launch_base' && found.tier !== 'conditional' &&
        APPROVED_BASE_SCOPES.github.includes(found.id)) {
      add('incremental_scope_in_approved_base', 'github:' + found.id);
    }
  }
  for (const found of Object.values(SCOPE_CATALOG.cloudflare)) {
    if (found.tier !== 'launch_base' && found.tier !== 'conditional' &&
        APPROVED_BASE_SCOPES.cloudflare.includes(found.id)) {
      add('incremental_scope_in_approved_base', 'cloudflare:' + found.id);
    }
  }

  if (!SCOPE_CATALOG.github['repository_creation:write']) {
    add('preferred_alternative_missing', 'github:repository_creation:write');
  }
  const alternative = groupsFor('zip_launch', true).find(group => group.mode === 'any');
  if (!alternative || !alternative.values.includes(PREFERRED_ALTERNATIVE.github)) {
    add('preferred_alternative_not_in_group', 'github:repository_creation:write');
  }

  return Object.freeze(problems);
}
