// WS10 compatible-site detection.
//
// A registry entry answers "may this service be added to this discovered
// site?". The answer is a closed state, never a boolean guess:
//
//   incompatible        a reviewed site rule fails (wrong site kind, existing
//                       file that must not be replaced, dynamic site)
//   needs_launch        the site has no verified repository/Pages project
//   needs_verification  the site has no verified commit pin yet
//   needs_site_detail   a required fact is unknown, so nothing is claimed
//   needs_dependency    a WS2 service dependency is not ready on this site
//   needs_permission    the owner's granted scopes do not cover the service
//   needs_plan          a required provider feature/plan is missing
//   needs_cost_review   the service's cost policy needs an acknowledgement
//   needs_manual_step   an owner dashboard step is still outstanding
//   needs_recheck       the capability snapshot is stale or absent
//   already_present     the service is already recorded for the site
//   external_setup      the owner uses the existing external surface
//   fixture_only        an SDK fixture passed every check (never live)
//   compatible          every known check passed
//
// The module reuses the WS2 dependency graph, the WS2 requirement declarations
// and the WS3 scope/cost policy. It does not invent a parallel permission or
// pricing model and it performs no I/O.

import {
  deepFreeze,
  getService,
  transitiveDependencies
} from '../../src/ws2-provisioning/index.mjs';
import {
  SERVICE_COST_POLICY,
  missingScopesForGrants
} from '../../src/ws3-security/index.mjs';
import { refuse } from './errors.mjs';
import { assertSiteProfile } from './sites.mjs';

export const COMPATIBILITY_VERSION = 1;
export const COMPATIBILITY_STATES = Object.freeze([
  'compatible',
  'already_present',
  'needs_dependency',
  'needs_permission',
  'needs_plan',
  'needs_cost_review',
  'needs_manual_step',
  'needs_recheck',
  'needs_site_detail',
  'needs_verification',
  'needs_launch',
  'external_setup',
  'fixture_only',
  'incompatible'
]);

const STATE_ORDER = Object.freeze({
  incompatible: 0,
  needs_launch: 1,
  needs_verification: 2,
  needs_site_detail: 3,
  needs_dependency: 4,
  needs_permission: 5,
  needs_plan: 6,
  needs_cost_review: 7,
  needs_manual_step: 8,
  needs_recheck: 9,
  already_present: 10,
  external_setup: 11,
  fixture_only: 12,
  compatible: 13
});

const MAX_SNAPSHOT_AGE_SECONDS = 15 * 60;

const reason = (code, message, kind = 'blocking') =>
  Object.freeze({ code, message, kind });

const isPlainObject = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

function requireNow(now) {
  if (!Number.isSafeInteger(now) || now < 1) {
    refuse('invalid_compatibility_time', 'now must be an epoch second');
  }
  return now;
}

function siteAssessment(entry, site) {
  const rules = entry.siteRules;
  const reasons = [];
  const unknown = [];
  if (rules.sourceKinds.length > 0) {
    if (site.sourceKind === 'unknown') {
      unknown.push('sourceKind');
      reasons.push(reason('source_kind_unknown',
        'Which onboarding flow created this site has not been verified',
        'unknown'));
    } else if (!rules.sourceKinds.includes(site.sourceKind)) {
      reasons.push(reason('unsupported_site_source',
        'This service supports ' + rules.sourceKinds.join(', ') + ' sites, not ' + site.sourceKind,
        'incompatible'));
    }
  }
  if (rules.requiresRepository && site.repository === null) {
    reasons.push(reason('needs_repository',
      'The site has no verified GitHub repository yet', 'missing'));
  }
  if (rules.requiresPagesProject && site.pagesProject === null) {
    reasons.push(reason('needs_pages_project',
      'The site has no connected Cloudflare Pages project yet', 'missing'));
  }
  if (rules.requiresVerifiedCommit && site.sourceKind !== 'unknown') {
    if (site.pins.baseCommitSha === null && site.pins.productionCommitSha === null) {
      reasons.push(reason('needs_verified_commit',
        'The site has no verified source commit yet', 'missing'));
    } else if (site.facts.commitVerified !== true) {
      reasons.push(reason('commit_unverified',
        'The selected source commit is not verified as the live deployment', 'missing'));
    }
  }
  if (rules.requiresStaticHosting) {
    if (site.facts.staticOnly === false) {
      reasons.push(reason('dynamic_site',
        'This service needs a static site; the detected source contains dynamic handlers',
        'incompatible'));
    } else if (site.facts.staticHosting === false) {
      reasons.push(reason('static_hosting_required',
        'This service needs a static site; the detected site is not static', 'incompatible'));
    } else if (site.facts.staticHosting !== true) {
      unknown.push('staticHosting');
      reasons.push(reason('static_hosting_unknown',
        'Whether the site is a static build has not been verified', 'unknown'));
    }
  }
  if (rules.requiresPublicIndexHtml) {
    if (site.facts.publicIndexHtml === false) {
      reasons.push(reason('public_index_required',
        'This service needs a public/index.html entry page', 'incompatible'));
    } else if (site.facts.publicIndexHtml !== true) {
      unknown.push('publicIndexHtml');
      reasons.push(reason('public_index_unknown',
        'The site entry page has not been verified', 'unknown'));
    }
  }
  if (rules.requiresHostname && site.hostnames.length === 0) {
    reasons.push(reason('needs_verified_hostname',
      'No verified hostname is recorded for this site', 'missing'));
  }
  for (const path of rules.forbidsExistingFiles) {
    if (site.files === null) {
      // The live-site store does not carry a source listing. Assuming the
      // file is absent would quietly overwrite the owner's configuration.
      if (!unknown.includes('files')) unknown.push('files');
      reasons.push(reason('file_listing_unknown',
        'The site file listing is unavailable, so ' + path + ' cannot be checked',
        'unknown'));
      break;
    }
    if (site.files.includes(path)) {
      reasons.push(reason('existing_file_present:' + path,
        'The site already has ' + path + '; this adapter never replaces an existing file',
        'incompatible'));
    }
  }
  const hasBlocking = reasons.some(item => item.kind === 'incompatible');
  const hasMissing = reasons.some(item => item.kind === 'missing');
  const hasUnknown = reasons.some(item => item.kind === 'unknown');
  return deepFreeze({
    state: hasBlocking ? 'incompatible'
      : hasMissing ? 'needs_site_evidence'
        : hasUnknown ? 'needs_site_detail' : 'pass',
    reasons: Object.freeze(reasons),
    unknownFacts: Object.freeze(unknown)
  });
}

function dependencyAssessment(entry, readyServices) {
  if (entry.foundation) return Object.freeze({ missing: Object.freeze([]) });
  const missing = transitiveDependencies(entry.service)
    .filter(id => !readyServices.includes(id));
  return Object.freeze({ missing: Object.freeze(missing) });
}

function normalizedGrants(grants) {
  if (grants === null) return null;
  if (!isPlainObject(grants)) {
    refuse('invalid_site_grants', 'grants must be an object keyed by provider');
  }
  const result = {};
  for (const provider of ['github', 'cloudflare']) {
    const source = grants[provider];
    const scopes = Array.isArray(source) ? source : source?.scopes;
    if (scopes !== undefined && (!Array.isArray(scopes) || scopes.some(item => typeof item !== 'string'))) {
      refuse('invalid_site_grants', 'grants.' + provider + ' must be an array of scopes');
    }
    result[provider] = Object.freeze({ scopes: Object.freeze([...(scopes ?? [])].sort()) });
  }
  return Object.freeze(result);
}

function snapshotEvidence(snapshot, now) {
  if (snapshot === null) return null;
  if (!isPlainObject(snapshot) || !isPlainObject(snapshot.providers)) {
    refuse('invalid_capability_snapshot', 'A capability snapshot needs providers');
  }
  const observedAt = snapshot.observedAt;
  const expiresAt = snapshot.expiresAt;
  if (!Number.isSafeInteger(observedAt) || !Number.isSafeInteger(expiresAt) ||
      expiresAt <= observedAt) {
    refuse('invalid_capability_snapshot', 'A capability snapshot needs a bounded observation window');
  }
  const providers = {};
  for (const provider of ['github', 'cloudflare']) {
    const raw = snapshot.providers[provider];
    if (!isPlainObject(raw)) {
      refuse('invalid_capability_snapshot', 'providers.' + provider + ' is required');
    }
    if (typeof raw.connected !== 'boolean') {
      refuse('invalid_capability_snapshot', 'providers.' + provider + '.connected must be boolean');
    }
    const features = raw.features ?? {};
    if (!isPlainObject(features)) {
      refuse('invalid_capability_snapshot', 'providers.' + provider + '.features must be an object');
    }
    for (const [key, value] of Object.entries(features)) {
      if (typeof value !== 'boolean') {
        refuse('invalid_capability_snapshot', 'providers.' + provider + '.features is invalid');
      }
    }
    providers[provider] = Object.freeze({
      connected: raw.connected,
      plan: raw.plan ?? 'unknown',
      scopes: Object.freeze(Array.isArray(raw.scopes) ? [...raw.scopes] : []),
      features: Object.freeze({ ...features })
    });
  }
  const stale = now - observedAt >= MAX_SNAPSHOT_AGE_SECONDS || expiresAt <= now || observedAt > now + 300;
  return Object.freeze({ observedAt, expiresAt, stale, providers: Object.freeze(providers) });
}

function featureRequirements(service) {
  const features = new Map();
  const collect = requirement => {
    if (requirement.kind === 'feature') {
      features.set(requirement.provider + ':' + requirement.value, requirement);
    }
  };
  service.requires.forEach(collect);
  service.resources.forEach(resource => resource.requires.forEach(collect));
  return [...features.values()];
}

function assess({
  entry, site, readyServices, grants, capabilitySnapshot,
  acknowledgedManualSteps, costReviewed, now
}) {
  const service = getService(entry.service);
  const checks = {};
  const reasons = [];
  const missing = {
    dependencies: [],
    scopes: [],
    features: [],
    manualSteps: []
  };

  const siteCheck = siteAssessment(entry, site);
  checks.site = siteCheck;
  reasons.push(...siteCheck.reasons);

  if (entry.kind === 'extension' && entry.availability === 'fixture_only') {
    checks.fixture = Object.freeze({ fixtureOnly: true });
  }

  const dependencies = dependencyAssessment(entry, readyServices);
  checks.dependencies = dependencies;
  if (dependencies.missing.length > 0) {
    missing.dependencies.push(...dependencies.missing);
    reasons.push(reason('needs_dependency',
      'Add the service this depends on first: ' + dependencies.missing.join(', ')));
  }

  const snapshot = snapshotEvidence(capabilitySnapshot, now);
  const evidence = snapshot;
  const normalized = normalizedGrants(grants);
  const granted = normalized ?? (snapshot === null ? null : Object.freeze({
    github: Object.freeze({ scopes: snapshot.providers.github.scopes }),
    cloudflare: Object.freeze({ scopes: snapshot.providers.cloudflare.scopes })
  }));

  if (evidence !== null) {
    checks.snapshot = evidence;
    if (evidence.stale) {
      reasons.push(reason('needs_recheck',
        'The provider evidence is stale; re-read it before adding a service'));
    }
    for (const provider of ['github', 'cloudflare']) {
      if (evidence.providers[provider].connected === false &&
          service.requires.some(item => item.kind === 'connection' && item.provider === provider)) {
        reasons.push(reason('provider_not_connected:' + provider,
          'The ' + provider + ' account is not connected'));
      }
    }
    const features = featureRequirements(service);
    for (const requirement of features) {
      const present = evidence.providers[requirement.provider]?.features[requirement.value] === true;
      if (!present) {
        missing.features.push(requirement.provider + ':' + requirement.value);
      }
    }
    if (missing.features.length > 0) {
      reasons.push(reason('needs_plan',
        'A required provider feature is not on the current plan: ' + missing.features.join(', ')));
    }
  } else {
    checks.snapshot = null;
  }

  if (granted === null) {
    checks.permissions = Object.freeze({ checked: false, missingScopes: Object.freeze([]) });
  } else {
    const missingScopes = missingScopesForGrants(entry.service, granted, { includeDependencies: true });
    checks.permissions = Object.freeze({ checked: true, missingScopes });
    if (missingScopes.length > 0) {
      missing.scopes.push(...missingScopes);
      reasons.push(reason('needs_permission',
        'The owner grant does not cover: ' + missingScopes.join(', ')));
    }
  }

  const cost = SERVICE_COST_POLICY[entry.service] ?? null;
  const needsCostReview = Boolean(cost && cost.review === 'reviewed' && costReviewed !== true);
  checks.cost = Object.freeze({
    review: cost?.review ?? 'unknown',
    acknowledged: costReviewed === true
  });
  if (needsCostReview) {
    reasons.push(reason('needs_cost_review',
      'Review the plan limits and cost acknowledgement for this service'));
  }

  const acknowledged = new Set(acknowledgedManualSteps);
  const outstanding = entry.ownerActions
    .filter(action => !acknowledged.has(action.id))
    .map(action => action.id);
  checks.manual = Object.freeze({
    outstanding: Object.freeze(outstanding),
    acknowledged: Object.freeze([...acknowledged].sort())
  });
  if (outstanding.length > 0) {
    missing.manualSteps.push(...outstanding);
    reasons.push(reason('needs_manual_step',
      'Owner dashboard steps remain: ' + outstanding.join(', ')));
  }

  let state;
  if (checks.site.state === 'incompatible') state = 'incompatible';
  else if (checks.site.state === 'needs_site_evidence') {
    const codes = checks.site.reasons.map(item => item.code);
    state = codes.some(code => code === 'needs_repository' || code === 'needs_pages_project')
      ? 'needs_launch'
      : codes.some(code => code === 'needs_verified_commit' || code === 'commit_unverified')
        ? 'needs_verification'
        : 'needs_site_detail';
  } else if (checks.site.state === 'needs_site_detail') state = 'needs_site_detail';
  else if (readyServices.includes(entry.service) || readyServices.includes(entry.id)) state = 'already_present';
  // Foundation services are created by the existing launch flow and external
  // surfaces by the owner's own setup; the activation shell never adds them,
  // so their unrelated grant state must not turn them into "not addable yet".
  else if (entry.foundation || entry.externalSetup) state = 'external_setup';
  else if (dependencies.missing.length > 0) state = 'needs_dependency';
  else if (evidence?.stale) state = 'needs_recheck';
  else if (service.requires.some(item => item.kind === 'connection') &&
      evidence !== null && ['github', 'cloudflare'].some(provider =>
        evidence.providers[provider].connected === false)) state = 'needs_permission';
  else if (missing.scopes.length > 0) state = 'needs_permission';
  else if (missing.features.length > 0) state = 'needs_plan';
  else if (needsCostReview) state = 'needs_cost_review';
  else if (outstanding.length > 0) state = 'needs_manual_step';
  else if (entry.kind === 'extension' && entry.availability === 'fixture_only') state = 'fixture_only';
  else state = 'compatible';

  if (!COMPATIBILITY_STATES.includes(state)) {
    refuse('invalid_compatibility_state', 'Unknown compatibility state ' + String(state));
  }

  // A foundation or external surface is not added through this path, so its
  // unrelated grant/cost/manual state is not a blocking reason for the owner.
  const finalReasons = state === 'external_setup'
    ? reasons.filter(item => ![
      'needs_dependency', 'needs_permission', 'needs_plan', 'needs_cost_review',
      'needs_manual_step', 'needs_recheck'
    ].includes(item.code))
    : reasons;

  return deepFreeze({
    v: COMPATIBILITY_VERSION,
    kind: 'launch-and-own-service-compatibility',
    serviceId: entry.id,
    boundService: entry.service,
    label: entry.label,
    availability: entry.availability,
    fixtureOnly: entry.kind === 'extension' && entry.availability === 'fixture_only',
    state,
    canAttempt: state === 'compatible' || state === 'fixture_only',
    verified: state === 'compatible' || state === 'fixture_only',
    reasons: Object.freeze(finalReasons),
    checks,
    missing,
    siteDigest: site.digest
  });
}

/**
 * Assess one registry entry against a discovered site.
 *
 * `grants` and `capabilitySnapshot` are optional. Omitting them leaves the
 * permission and plan checks marked `checked: false` instead of assuming a
 * grant. `readyServices` names the WS2 services already present for the site.
 */
export function assessCompatibility({
  registry, serviceId, site, readyServices = [], grants = null,
  capabilitySnapshot = null, acknowledgedManualSteps = [], costReviewed = false,
  now = Math.floor(Date.now() / 1000)
} = {}) {
  if (!registry || typeof registry.get !== 'function') {
    refuse('registry_required', 'A service registry is required');
  }
  requireNow(now);
  assertSiteProfile(site);
  if (!Array.isArray(readyServices) || readyServices.some(item => typeof item !== 'string')) {
    refuse('invalid_ready_services', 'readyServices must be an array of service ids');
  }
  const entry = registry.get(serviceId);
  return assess({
    entry, site, readyServices, grants, capabilitySnapshot,
    acknowledgedManualSteps, costReviewed, now
  });
}

/** Every entry, most actionable first, for a site board. */
export function compatibleServices({ registry, site, ...rest } = {}) {
  if (!registry || typeof registry.list !== 'function') {
    refuse('registry_required', 'A service registry is required');
  }
  assertSiteProfile(site);
  return Object.freeze(registry.list().map(entry => assessCompatibility({
    registry, serviceId: entry.id, site, ...rest
  })).sort((a, b) => {
    const order = STATE_ORDER[a.state] - STATE_ORDER[b.state];
    return order !== 0 ? order : a.label.localeCompare(b.label);
  }));
}

/**
 * The inverse direction: which discovered sites can accept one service.
 * A blocked site keeps its full assessment so the caller can explain it.
 */
export function sitesForService({ registry, serviceId, sites, ...rest } = {}) {
  if (!Array.isArray(sites)) refuse('invalid_sites', 'sites must be an array of profiles');
  const compatible = [];
  const blocked = [];
  for (const site of sites) {
    const assessment = assessCompatibility({ registry, serviceId, site, ...rest });
    if (assessment.canAttempt) compatible.push(Object.freeze({ site, assessment }));
    else blocked.push(Object.freeze({ site, assessment }));
  }
  return deepFreeze({ compatible: Object.freeze(compatible), blocked: Object.freeze(blocked) });
}

export function assertCompatible(assessment) {
  if (!assessment || assessment.canAttempt !== true) {
    refuse('site_not_compatible',
      'This service is not compatible with the discovered site yet',
      { state: assessment?.state ?? 'unknown', reasons: assessment?.reasons ?? [] });
  }
  return assessment;
}
