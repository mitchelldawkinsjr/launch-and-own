// WS6 — truthful service availability for the browser activation shell.
//
// The service cards never invent status. Every card state is derived from
// three recorded sources, each of which is checked, not assumed:
//
//   liveServices   the WS4/WS5 store's own verified `live` jobs for the
//                  selected site (and, in the hosted wiring, the existing
//                  launch record for the same site)
//   openJobs       the store's in-flight activation checkpoints for the site
//                  (the WS5 activation gateway's gating semantics)
//   snapshot       the fresh, fenced capability snapshot the trusted server
//                  collected for the signed-in owner (WS2 preflight input)
//
// Missing provider permission is reported from the WS3 scope catalogue against
// the snapshot's recorded grants — the same derivation preflight uses — so a
// card never claims "ready" the engine would refuse a moment later, and never
// claims "not available" when the only missing thing is an allow-click the
// owner can give in their own provider account.
//
// Account and site identity are never re-asked: the fence is built from the
// existing signed-in principal and the discovered site record, exactly the
// way the toolkit does it. This module has no route, no provider call and no
// credential read.

import {
  getService,
  manualRequirements,
  siteNames,
  validateFence
} from '../../src/ws2-provisioning/index.mjs';
import { scopeRequirementsForService } from '../../src/ws3-security/index.mjs';
import { SERVICE_INPUTS, SLUG } from './inputs.mjs';

export const SHELL_STATES = Object.freeze([
  'live', 'in_flight', 'ready', 'needs_consent', 'needs_plan', 'needs_site',
  'needs_launch', 'stale', 'external_setup'
]);

// The foundation service is created by the existing launch flow, never by an
// Add card: a second publishing path is forbidden. When it is not live the
// dependent cards say so and the foundation card points at the launch flow.
export const FOUNDATION_SERVICE = 'zip_launch';

// The assistant keeps its own hosted wizard (assistant-setup.mjs). The card is
// truthful about availability but its action reuses that existing surface.
export const EXTERNAL_SETUP_SERVICES = Object.freeze(['assistant']);

// Owner-decided inputs only. Everything else a manifest needs is derived by
// the trusted server from the discovered site and the reviewed artifact, so
// the normal supported flow never re-asks for known account or site facts.
// Full input specs live in inputs.mjs; this module consumes their keys.
export function discoveredSlug(repositoryName) {
  if (typeof repositoryName !== 'string') return null;
  const match = /^esp-([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(repositoryName);
  return match ? match[1] : null;
}

// The tenant fence for one discovered site, built entirely from the signed-in
// principal and the discovered site record — the reuse contract of this shell.
export function fenceForSite(principal, site) {
  if (!principal || typeof principal.githubUserId !== 'number' ||
      typeof principal.githubLogin !== 'string' ||
      typeof principal.cloudflareAccountId !== 'string') {
    return null;
  }
  const slug = discoveredSlug(site?.repositoryName);
  if (!slug || typeof site.siteId !== 'string' || !site.siteId) return null;
  return validateFence({
    owner: { provider: 'github', id: principal.githubUserId, login: principal.githubLogin },
    account: { provider: 'cloudflare', accountId: principal.cloudflareAccountId },
    site: { id: site.siteId, slug }
  });
}

// The missing permissions one service still needs, from the recorded grants.
// A missing connection is a consent step too: the hosted provider connection
// is itself an owner allow-click, never a pasted token.
//
// One entry per provider, so the board names each missing permission once.
// Scope groups are evaluated provider-scoped (the same WS3 catalogue groups
// preflight walks) instead of pooling GitHub and Cloudflare grants.
export function missingConsentFor(serviceId, snapshot) {
  if (!snapshot || !snapshot.providers) return null;
  const missing = new Map();
  const entryFor = provider => {
    if (!missing.has(provider)) {
      missing.set(provider, { provider, connection: false, scopes: [], features: [] });
    }
    return missing.get(provider);
  };
  for (const provider of ['github', 'cloudflare']) {
    if (snapshot.providers[provider]?.connected !== true) {
      entryFor(provider).connection = true;
    }
  }
  for (const group of scopeRequirementsForService(serviceId, {
    includeDependencies: false
  })) {
    const granted = new Set(snapshot.providers[group.provider]?.scopes ?? []);
    const satisfied = group.mode === 'any'
      ? group.values.some(scope => granted.has(scope))
      : group.values.every(scope => granted.has(scope));
    if (!satisfied) {
      const entry = entryFor(group.provider);
      // For an `any` group, name the preferred alternative rather than every
      // acceptable scope, so the card never implies both are required.
      entry.scopes = [...new Set([...entry.scopes, ...(group.preferred ?? group.values)])].sort();
    }
  }
  for (const requirement of catalogueRequirements(serviceId)) {
    if (requirement.kind !== 'feature') continue;
    if (snapshot.providers[requirement.provider]?.features?.[requirement.value] === true) continue;
    const entry = entryFor(requirement.provider);
    entry.features = [...new Set([...entry.features, requirement.value])].sort();
  }
  return [...missing.values()]
    .filter(entry => entry.connection || entry.scopes.length || entry.features.length)
    .sort((a, b) => a.provider.localeCompare(b.provider))
    .map(entry => ({
      provider: entry.provider,
      connection: entry.connection,
      scopes: [...entry.scopes],
      features: [...entry.features]
    }));
}

function catalogueRequirements(serviceId) {
  const descriptor = getService(serviceId);
  return [
    ...descriptor.requires,
    ...descriptor.resources.flatMap(resource => resource.requires)
  ];
}

function cardAction(state, serviceId, { jobId = null } = {}) {
  if (state === 'live') return { kind: 'manage', label: 'Open & manage', jobId: null };
  if (state === 'in_flight') return { kind: 'continue', label: 'Continue', jobId };
  if (state === 'needs_launch') return { kind: 'launch', label: 'Launch your website first', jobId: null };
  if (state === 'needs_site') return { kind: 'none', label: null, jobId: null };
  if (state === 'needs_plan') return { kind: 'refresh', label: 'Check again', jobId: null };
  if (EXTERNAL_SETUP_SERVICES.includes(serviceId)) {
    return { kind: 'external', label: 'Open assistant setup', jobId: null };
  }
  return { kind: 'add', label: 'Add this service', jobId: null };
}

/**
 * @param {object} input
 * @param {Iterable<string>} [input.serviceIds] catalogue ids to board
 * @param {object|null} input.snapshot fresh capability snapshot (WS2 shape)
 * @param {Set<string>} [input.liveServices] verified live service ids
 * @param {Array<{service:string,jobId:string,phase:string,nextAction:string}>} [input.openJobs]
 *   in-flight (gating) activation checkpoints for this site
 * @param {object} [input.liveJobIds] the verified job per live service
 * @returns {Array<object>} card models for the board screen
 */
export function serviceBoard({
  serviceIds, snapshot, liveServices = new Set(), openJobs = [], liveJobIds = {}
} = {}) {
  const ids = [...(serviceIds ?? [
    'zip_launch', 'forms', 'domain', 'redirects', 'email_routing', 'analytics',
    'previews', 'assistant'
  ])];
  const openByService = new Map();
  for (const job of openJobs) openByService.set(job.service, job);

  return ids.map(serviceId => {
    const descriptor = getService(serviceId);
    const dependencies = descriptor.dependsOn.map(id => ({
      id, live: liveServices.has(id)
    }));
    const missingDeps = dependencies.filter(dep => !dep.live);
    const open = openByService.get(serviceId) ?? null;
    const manualSteps = manualRequirements(serviceId);
    const missing = snapshot ? missingConsentFor(serviceId, snapshot) : null;

    let state;
    if (liveServices.has(serviceId)) state = 'live';
    else if (open) state = 'in_flight';
    else if (serviceId === FOUNDATION_SERVICE) state = 'needs_launch';
    else if (missingDeps.length) state = 'needs_site';
    else if (!snapshot) state = 'stale';
    else if (missing?.some(item => item.connection || item.scopes.length)) state = 'needs_consent';
    else if (missing?.some(item => item.features.length)) state = 'needs_plan';
    else state = 'ready';

    return Object.freeze({
      id: serviceId,
      label: descriptor.label,
      summary: descriptor.summary,
      state,
      missingConsent: ['needs_consent', 'needs_plan'].includes(state)
        ? Object.freeze(missing ?? []) : Object.freeze([]),
      dependencies: Object.freeze(dependencies),
      manualSteps: Object.freeze(manualSteps),
      inputs: SERVICE_INPUTS[serviceId] ?? Object.freeze([]),
      liveJobId: liveJobIds[serviceId] ?? null,
      action: Object.freeze(cardAction(state, serviceId,
        { jobId: open?.jobId ?? null })),
      inFlight: open ? Object.freeze({
        jobId: open.jobId, phase: open.phase, nextAction: open.nextAction
      }) : null
    });
  });
}

// ------------------------------------------------------------- verified actions

/**
 * The open/manage actions for a service the engine verified live. Every href
 * is derived from the verified observation of this run plus the deterministic
 * site identity — the same names the receipts recorded — never from anything
 * the browser sent. Deep links use only dashboard paths this repository
 * already uses elsewhere; a service without a known-safe path gets copy, not
 * an invented URL.
 *
 * @param {object} input
 * @param {string} input.serviceId
 * @param {object} input.fence the tenant fence the run used
 * @param {Array<{resourceKey:string}>} input.observedResourceKeys keys the
 *   verification observed
 * @param {boolean} [input.foundationLive] the site's verified foundation
 * @returns {{open:{href:string,label:string}|null,manage:Array<{href:string,label:string}>}}
 */
export function verifiedActions({ serviceId, fence, observedResourceKeys, foundationLive = false }) {
  const names = siteNames(fence);
  const account = fence.account.accountId;
  const observed = new Set(observedResourceKeys);
  const pagesView = 'https://dash.cloudflare.com/' + account + '/pages/view/' + names.project;
  const manage = [];
  let open = null;

  if ((serviceId === 'zip_launch' || serviceId === 'domain' || serviceId === 'previews') &&
      (observed.has('pages_project') || observed.has('pages_domain') ||
        observed.has('preview_policy'))) {
    manage.push({ href: pagesView, label: 'Manage hosting in Cloudflare' });
  }
  if (serviceId === 'analytics' && observed.has('analytics_site')) {
    manage.push({
      href: 'https://dash.cloudflare.com/' + account + '/web-analytics',
      label: 'Manage visitor insights in Cloudflare'
    });
  }
  if (serviceId === 'forms' &&
      (observed.has('worker') || observed.has('database') || observed.has('turnstile_widget'))) {
    manage.push({
      href: 'https://dash.cloudflare.com/' + account + '/workers-and-pages',
      label: 'Manage the form in Cloudflare'
    });
  }
  if (serviceId === 'email_routing' && observed.has('email_rule')) {
    manage.push({
      href: 'https://dash.cloudflare.com/' + account + '/email/routing',
      label: 'Manage email routing in Cloudflare'
    });
  }
  if ((serviceId === 'zip_launch' || serviceId === 'redirects') &&
      (observed.has('repository') || observed.has('redirects_file'))) {
    manage.push({
      href: 'https://github.com/' + fence.owner.login + '/' + names.repo,
      label: 'Open your files on GitHub'
    });
  }
  if (foundationLive) {
    open = { href: 'https://' + names.hostname, label: 'Open your website' };
  }
  return Object.freeze({
    open,
    manage: Object.freeze(manage.map(entry => Object.freeze(entry)))
  });
}

export { SLUG };
