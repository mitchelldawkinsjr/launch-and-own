// WS6 — the browser activation shell.
//
// The thin, route-less request surface that drives the WS5 lifecycle manager
// (which wraps the WS4 engine) for an owner in a browser:
//
//   board      service cards with truthful availability, per selected
//              discovered site
//   add        one Add click = one activation: build the manifest from the
//              signed-in principal, the discovered site and the closed input
//              list, begin + review, and render either the review or the
//              missing-provider-consent screen
//   recheck    the idempotent continuation after the owner allowed the
//              missing permission at their provider: cancel the blocked
//              pre-execution job, begin again against a fresh snapshot
//   approve    the owner's single decision, bound to the exact review
//   apply      run under the WS5 lifecycle guarantees, then verify; the
//              verified-live screen shows the open/manage actions
//   recover    resume, reconcile, re-review (reauthorize), cancel, and the
//              WS5 rollback of a failed run with its data-export gate
//
// Nothing here owns a route, a provider call, a credential or a second
// publishing path: the manager, store, snapshot collector, discovery,
// service inputs, consent inputs and clock are injected. The session record
// is the existing signed-in session; the principal comes from the existing
// `ownerPrincipalFromSession` and the sites from the existing discovery
// surface, never from browser input.

import { ownerPrincipalFromSession } from '../toolkit-current-sites.mjs';
import { OrchestrationError } from '../ws4-orchestration/errors.mjs';
import { buildConsentRecords } from '../ws4-orchestration/review.mjs';
import { isJobId, validateCheckpoint } from '../ws4-orchestration/checkpoints.mjs';
import {
  DEFAULT_MAX_EVIDENCE_AGE_SECONDS,
  SERVICE_IDS,
  createServiceManifest,
  deepFreeze,
  digestOf,
  getService,
  sameFence,
  validateCapabilitySnapshot
} from '../../src/ws2-provisioning/index.mjs';
import { SERVICE_COST_POLICY } from '../../src/ws3-security/index.mjs';
import { escape as defaultEscape } from '../ui.mjs';
import {
  EXTERNAL_SETUP_SERVICES,
  FOUNDATION_SERVICE,
  fenceForSite,
  serviceBoard,
  verifiedActions,
  verifiedHostnames,
  verifiedLaunchEvidence
} from './availability.mjs';
import { validateOwnerInputs } from './inputs.mjs';
import {
  SHELL_CSS,
  RESOURCE_LABELS,
  consentBody,
  emptyBoardBody,
  liveBody,
  lostContextBody,
  lostContextTitle,
  progressBody,
  refusalBody,
  reviewBody,
  rollbackBody,
  servicesBody,
  siteChooserBody,
  staleBody,
  HONEST_MESSAGES,
  honestMessageFor
} from './screens.mjs';

export const SHELL_VERSION = 1;

const DEFAULT_PATHS = Object.freeze({
  board: '/services',
  add: '/services/add',
  recheck: '/services/recheck',
  approve: '/services/approve',
  apply: '/services/apply',
  verify: '/services/verify',
  cancel: '/services/cancel',
  reconcile: '/services/reconcile',
  reauthorize: '/services/reauthorize',
  rollback: '/services/rollback',
  rollbackApprove: '/services/rollback-approve',
  export: '/services/export',
  job: jobId => '/services/job?job=' + encodeURIComponent(jobId),
  assistant: '/assistant-setup',
  launch: '/'
});

// Default ids: unguessable in-process values. The hosted wiring passes its
// own generator; the shapes are contract-checked either way.
function defaultIds() {
  const hex = bytes => [...crypto.getRandomValues(new Uint8Array(bytes))]
    .map(value => value.toString(16).padStart(2, '0')).join('');
  return {
    job: () => 'was-' + hex(8),
    click: () => 'click-' + hex(8),
    approval: () => hex(16)
  };
}

function defaultGrantPath({ provider, purpose = 'activation', returnTo }) {
  return '/connect/' + provider + '?purpose=' + encodeURIComponent(purpose) +
    (returnTo ? '&return_to=' + encodeURIComponent(returnTo) : '');
}

// The per-service fact defaults the WS2 catalogue policy already fixes for a
// provision decision. Retention and deletion plans mirror the catalogue's
// factPolicy; the shell never invents looser facts than the policy allows.
const FACTS_DEFAULTS = Object.freeze({
  forms: { providerPlan: 'free', retentionDays: 30, deletionPlan: 'time-bound' },
  assistant: { providerPlan: 'free', retentionDays: 30, deletionPlan: 'time-bound' }
});

// The server-side presentation drawer. The redacted checkpoint stays the only
// durable truth; this holds the exact envelopes the engine re-validates on
// every call (manifest, preflight, approval, consent, execution) in process
// memory. The hosted wiring backs it with the same sealed storage the other
// flows use — nothing here is ever rendered or sent to the browser.
export function createActivationContext() {
  const jobs = new Map();
  return deepFreeze({
    save(jobId, context) {
      jobs.set(jobId, deepFreeze({ ...jobs.get(jobId), ...context }));
      return jobs.get(jobId);
    },
    read(jobId) {
      return jobs.get(jobId) ?? null;
    },
    drop(jobId) {
      jobs.delete(jobId);
    }
  });
}

function stableError(error) {
  return error instanceof OrchestrationError ||
    (Boolean(error) && typeof error.code === 'string');
}

/**
 * @param {object} deps
 * @param {Function} deps.view worker-shaped view(title, body, status, headers, opts)
 * @param {Function} deps.fail worker-shaped fail(message, status)
 * @param {object} deps.manager the WS5 lifecycle manager
 * @param {object} deps.store the WS4 job store the manager uses
 * @param {Function} deps.now () => epoch seconds
 * @param {Function} deps.session () => the existing signed-in session record
 * @param {Function} deps.sites () => the existing discovery result
 * @param {Function} deps.snapshot ({fence, site}) => fresh capability snapshot
 *   for that exact fence, or null when it could not be read
 * @param {Function} deps.serviceInputs ({serviceId, fence, site}) => reviewed
 *   per-service resource defaults and artifact (trusted server)
 * @param {Function} [deps.launchEvidence] ({fence, site}) => the existing
 *   onboarding launch record / current publication summary for that exact
 *   tenant and site, or null. Only the verified, SHA-pinned form is used.
 * @param {Function} [deps.siteDomains] ({fence, site}) => hostnames already
 *   verified on that exact site (strings or {hostname, verified: true})
 * @param {Function} [deps.collectConsentInputs] trusted cost evidence source
 * @param {Function} [deps.grantPath] hosted provider allow-flow URL builder
 * @param {object} [deps.paths] the paths the wiring stream binds
 * @param {Function} [deps.csrfOf] (session) => the session's CSRF token
 * @param {object} [deps.jobContext] the presentation drawer
 * @param {object} [deps.ids] job/click/approval id generators
 */
export function createActivationShell({
  view, fail, escape = defaultEscape,
  manager, store, now,
  session, sites, snapshot, serviceInputs, collectConsentInputs,
  launchEvidence, siteDomains,
  grantPath = defaultGrantPath, paths = DEFAULT_PATHS,
  csrfOf = record => record.csrf, jobContext = createActivationContext(),
  ids = defaultIds()
} = {}) {
  if (typeof view !== 'function' || typeof fail !== 'function') {
    throw new Error('The activation shell renders through the injected view/fail');
  }
  if (!manager || typeof manager.beginActivation !== 'function') {
    throw new Error('The activation shell wraps a WS5 lifecycle manager');
  }
  if (!store || typeof store.readJob !== 'function') {
    throw new Error('The activation shell reads the job store the manager uses');
  }
  for (const [name, value] of Object.entries({ session, sites, snapshot, serviceInputs })) {
    if (typeof value !== 'function') {
      throw new Error('The activation shell requires an injected ' + name + '()');
    }
  }
  if (typeof now !== 'function') throw new Error('A clock function is required');

  const time = () => {
    const value = now();
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new Error('The clock must return epoch seconds');
    }
    return value;
  };

  function shellView(title, body, opts = {}) {
    return view(title, body, opts.status ?? 200, undefined, {
      ...opts, css: SHELL_CSS + (opts.css ?? '')
    });
  }

  function assertCsrf(form, record) {
    if (!form || typeof form.get !== 'function' || !record ||
        form.get('csrf') !== csrfOf(record)) {
      throw new OrchestrationError('form_expired',
        'This form expired. Please reload the page and try again.');
    }
  }

  function sessionFacts() {
    const record = session();
    return {
      authorizationEpoch: record.authorization_epoch,
      sessionHash: record.hash
    };
  }

  function cardFor(serviceId) {
    // Availability may have gone stale for a service id the browser invented
    // (or inherited from Object.prototype). Rendering a refusal must never
    // throw because of it, so an unknown id gets neutral copy.
    try {
      const descriptor = getService(serviceId);
      return { id: serviceId, label: descriptor.label, summary: descriptor.summary };
    } catch {
      return { id: String(serviceId), label: 'That service', summary: '' };
    }
  }

  function isSupportedService(serviceId) {
    return typeof serviceId === 'string' && SERVICE_IDS.includes(serviceId);
  }

  // ------------------------------------------------------------ shared state

  function liveJobsFor(siteId, expectedFenceDigest) {
    const found = new Map();
    if (!expectedFenceDigest) return found;
    for (const job of store.snapshot?.().jobs ?? []) {
      let checkpoint;
      try {
        checkpoint = validateCheckpoint(job);
      } catch {
        continue;
      }
      // Site identity alone is not ownership: a checkpoint from the same site
      // under a different GitHub owner or Cloudflare account must never be
      // listed, opened or acted on.
      if (checkpoint.siteId === siteId && checkpoint.fenceDigest === expectedFenceDigest &&
          checkpoint.decision === 'provision' && checkpoint.phase === 'live') {
        found.set(checkpoint.service, checkpoint.jobId);
      }
    }
    return found;
  }

  function liveServicesFor(siteId, expectedFenceDigest) {
    return new Set(liveJobsFor(siteId, expectedFenceDigest).keys());
  }

  function openJobsFor(siteId, at, expectedFenceDigest) {
    const open = [];
    if (!expectedFenceDigest) return open;
    for (const job of store.snapshot?.().jobs ?? []) {
      let checkpoint;
      try {
        checkpoint = validateCheckpoint(job);
      } catch {
        continue;
      }
      if (checkpoint.siteId !== siteId || checkpoint.fenceDigest !== expectedFenceDigest ||
          checkpoint.decision !== 'provision') continue;
      if (['uninstalled', 'cancelled', 'expired', 'live'].includes(checkpoint.phase)) continue;
      if (checkpoint.phase === 'failed' && (at >= checkpoint.expiresAt ||
          checkpoint.nextAction === 'none')) continue;
      if (at >= checkpoint.expiresAt) continue;
      open.push({
        service: checkpoint.service,
        jobId: checkpoint.jobId,
        phase: checkpoint.phase,
        nextAction: checkpoint.nextAction
      });
    }
    return open;
  }

  function selectedSite(siteId) {
    const inventory = sites();
    if (!inventory || inventory.status !== 'ok') return { inventory, site: null };
    const site = inventory.sites.find(item => item.siteId === siteId) ??
      (inventory.sites.length === 1 ? inventory.sites[0] : null);
    return { inventory, site };
  }

  // Strict ownership lookup: never falls back to "the only site". Used before a
  // recorded job is shown or acted on, so a guessed job id from another tenant
  // cannot be read through this shell.
  function ownedSite(siteId) {
    const inventory = sites();
    if (!inventory || inventory.status !== 'ok') return null;
    return inventory.sites.find(item => item.siteId === siteId) ?? null;
  }

  function ownedJob(jobId) {
    const stored = store.readJob(jobId);
    if (!stored) return null;
    let checkpoint;
    try {
      checkpoint = validateCheckpoint(stored);
    } catch {
      return null;
    }
    const site = ownedSite(checkpoint.siteId);
    if (!site) return null;
    // The discovered site is only half of ownership. Rebuild the current fence
    // from the signed-in principal and this site, and require the checkpoint's
    // recorded digest to be exactly that fence before showing or acting on it.
    const principal = ownerPrincipalFromSession(session());
    const fence = principal ? fenceForSite(principal, site) : null;
    if (!fence || checkpoint.fenceDigest !== digestOf(fence)) return null;
    return { checkpoint, site, fence };
  }

  // A fresh snapshot for this exact fence. WS2 preflight refuses evidence that
  // is fenced to another tenant, future-dated, older than its maximum age or
  // past its own expiry; the board must use the same rules, or it would offer
  // an Add the preflight rejects a moment later.
  function currentSnapshot(fence, site = null) {
    if (!fence) return null;
    const value = snapshot({ fence, site });
    if (!value) return null;
    let normalized;
    try {
      normalized = validateCapabilitySnapshot(value, fence);
    } catch {
      return null;
    }
    if (!sameFence(normalized.fence, fence)) return null;
    const at = time();
    const age = at - normalized.observedAt;
    if (age < 0 || age >= DEFAULT_MAX_EVIDENCE_AGE_SECONDS || normalized.expiresAt <= at) {
      return null;
    }
    return normalized;
  }

  // The existing onboarding launch evidence for this exact tenant and site.
  // Anything less than a verified, SHA-pinned launch is not evidence, and a
  // reader failure is treated the same way: no claim is better than a guess.
  async function launchFor(fence, site) {
    if (!fence || !site || typeof launchEvidence !== 'function') return null;
    try {
      const raw = await launchEvidence({ fence, site, now: time() });
      return verifiedLaunchEvidence({ evidence: raw, fence, site, now: time() });
    } catch {
      return null;
    }
  }

  async function hostnamesFor(fence, site) {
    if (!fence || !site || typeof siteDomains !== 'function') return Object.freeze([]);
    try {
      return verifiedHostnames(await siteDomains({ fence, site, now: time() }));
    } catch {
      return Object.freeze([]);
    }
  }

  function principalOrRefusal() {
    const record = session();
    const principal = ownerPrincipalFromSession(record);
    if (!principal) return { refusal: fail('Connect GitHub and Cloudflare first.', 401) };
    return { record, principal };
  }

  // ------------------------------------------------------------- recovery

  function refusalScreen(error, { jobId = null, serviceId = null } = {}) {
    const honest = honestMessageFor(error.code);
    // For known codes the reviewed owner copy wins over the internal message:
    // engine text can name fences and epochs the owner should never have to
    // read to understand the next action.
    const known = Object.hasOwn(HONEST_MESSAGES, error.code);
    const record = session();
    const csrf = record ? csrfOf(record) : '';
    return shellView('That step could not continue', refusalBody({
      title: 'That step could not continue',
      message: known ? honest.message : (error.message || honest.message),
      code: error.code,
      csrf,
      paths,
      details: error.details ?? {},
      ...(jobId ? { jobId } : {}),
      ...(serviceId ? { cardLabel: cardFor(serviceId).label } : {})
    }), { status: 400 });
  }

  async function guard(work, { jobId = null, serviceId = null } = {}) {
    try {
      return await work();
    } catch (error) {
      if (stableError(error)) return refusalScreen(error, { jobId, serviceId });
      throw error;
    }
  }

  // ------------------------------------------------------------------ board

  async function board({ site: siteId } = {}) {
    const { refusal, record, principal } = principalOrRefusal();
    if (refusal) return refusal;
    const inventory = sites();
    const site = inventory?.status === 'ok' ? selectedSite(siteId).site : null;
    if (!site) {
      if (inventory?.status === 'ok' && inventory.sites.length > 1) {
        return shellView('Choose one of your websites', siteChooserBody({
          sites: inventory.sites, paths, principalLabel: '@' + principal.githubLogin
        }));
      }
      // Discovery answered and found nothing: that is an empty account, not a
      // failed read. Retrying would say the same thing, so point at the launch
      // flow instead of a loop.
      if (inventory?.status === 'ok') {
        return shellView('Your website services', emptyBoardBody({
          paths, principalLabel: '@' + principal.githubLogin
        }));
      }
      const code = inventory?.status === 'unavailable' ? ' (' + escape(inventory.code) + ')' : '';
      return shellView('Your website services',
        '<h2 class="was-head">Your website services</h2>' +
        '<p role="status">Your sites could not be re-read from your accounts right now' + code +
        '. Recorded activations are unchanged.</p>' +
        '<p class="was-actions-line"><a class="btn btn-secondary" href="' + escape(paths.board) +
        '">Try again</a></p>');
    }
    const at = time();
    const fence = fenceForSite(principal, site);
    const digest = fence ? digestOf(fence) : null;
    const fresh = currentSnapshot(fence, site);
    const launch = await launchFor(fence, site);
    const hostnames = await hostnamesFor(fence, site);
    const liveJobs = liveJobsFor(site.siteId, digest);
    const cards = serviceBoard({
      snapshot: fresh,
      liveServices: new Set(liveJobs.keys()),
      openJobs: openJobsFor(site.siteId, at, digest),
      liveJobIds: Object.fromEntries(liveJobs),
      verifiedSite: launch,
      knownHostnames: hostnames
    });
    return shellView('Your website services', servicesBody({
      site,
      cards,
      csrf: csrfOf(record),
      paths,
      principalLabel: '@' + principal.githubLogin,
      snapshotStale: !fresh
    }));
  }

  // The "continue" target for an in-flight activation: the screen its own
  // recorded checkpoint and review envelope say it is on.
  async function job({ job: jobId } = {}) {
    const { refusal } = principalOrRefusal();
    if (refusal) return refusal;
    if (!isJobId(jobId)) return fail('That activation does not exist.', 404);
    const owned = ownedJob(jobId);
    if (!owned) return fail('That activation no longer exists.', 404);
    const context = jobContext.read(jobId);
    const card = cardFor(owned.checkpoint.service);
    const launch = await launchFor(owned.fence, owned.site);
    return screenForJob({
      jobId, checkpoint: owned.checkpoint, context, card, site: owned.site, launch
    });
  }

  function screenForJob({ jobId, checkpoint, context, card, site = null, launch = null }) {
    const record = session();
    const csrf = record ? csrfOf(record) : '';
    if (context?.preflight &&
        ['stale_evidence', 'fence_mismatch'].includes(context.preflight.status)) {
      return shellView('Availability could not be re-checked',
        staleBody({ csrf, paths, jobId, cardLabel: card.label }));
    }
    if (checkpoint.phase === 'live') {
      return liveScreen({ jobId, checkpoint, context, card, csrf, site, launch });
    }
    if (checkpoint.phase === 'draft' && context?.preflight) {
      return consentScreenForReport({ jobId, card, report: context.preflight, csrf });
    }
    if (checkpoint.phase === 'awaiting_approval' && context?.bundle) {
      return shellView('Review: adding ' + card.label, reviewBody({
        card, site: context.site, bundle: context.bundle, checkpoint,
        csrf, paths, now: time(), jobId
      }));
    }
    if (context?.kind === 'rollback') {
      return shellView('Review: rolling back ' + card.label, rollbackBody({
        card, deletions: context.deletions, retained: context.retained,
        dataKeys: context.dataKeys, checkpoint, csrf, paths, jobId,
        now: time(), exported: context.exported === true,
        approvalId: context.approvalRequest?.approvalId ?? checkpoint.reviewApprovalId
      }));
    }
    if (!context) {
      // The reviewed envelopes are deliberately not durable. Live records are
      // reconstructable from the fence (handled above); anything else is not,
      // so say that instead of showing a progress screen that cannot continue.
      return shellView(lostContextTitle(card.label, checkpoint), lostContextBody({
        cardLabel: card.label, checkpoint, csrf, paths, now: time()
      }));
    }
    return shellView(card.label + ' activation', progressBody({
      card, checkpoint, csrf, paths, now: time(), rollbackOffered: true
    }));
  }

  // A POST to a job whose reviewed envelopes are gone. The job still exists
  // and is still owned, so "no longer exists" would be false; the lost-context
  // screen says what is actually true and offers the honest next action.
  function missingContext(owned) {
    const record = session();
    const card = cardFor(owned.checkpoint.service);
    return shellView(lostContextTitle(card.label, owned.checkpoint), lostContextBody({
      cardLabel: card.label,
      checkpoint: owned.checkpoint,
      csrf: record ? csrfOf(record) : '',
      paths,
      now: time()
    }));
  }

  function consentScreenForReport({ jobId, card, report, csrf }) {
    // Group by provider so each permission is named once. Preflight reports
    // one requirement per scope group; rendering them straight through would
    // repeat the same allow-click three times for one provider.
    const grouped = new Map();
    const entryFor = provider => {
      if (!grouped.has(provider)) {
        grouped.set(provider, { provider, connection: false, scopes: [], features: [] });
      }
      return grouped.get(provider);
    };
    for (const item of report.requirements) {
      if (item.state !== 'missing' && item.state !== 'unknown') continue;
      const entry = entryFor(item.provider ?? 'cloudflare');
      if (item.kind === 'connection') entry.connection = true;
      else if (item.kind === 'scope') {
        entry.scopes.push(...String(item.target ?? '').split(/\s*[|&]\s*/).filter(Boolean));
      } else if (item.kind === 'feature') {
        entry.features.push(String(item.target ?? ''));
      } else {
        // provider_unknown: the connection itself could not be confirmed.
        entry.connection = true;
      }
    }
    const missing = [...grouped.values()].map(entry => ({
      provider: entry.provider,
      connection: entry.connection,
      scopes: [...new Set(entry.scopes)].sort(),
      features: [...new Set(entry.features)].filter(Boolean).sort()
    }));
    // A plan feature is not a permission click: only a missing connection or
    // scope gets an allow link. The screen names the capability separately.
    const grantHrefs = missing
      .filter(item => item.connection || item.scopes.length)
      .map(item => ({
        href: grantPath({ provider: item.provider, purpose: card.id, returnTo: paths.job(jobId) }),
        label: item.provider === 'github' ? 'Allow in GitHub' : 'Allow in Cloudflare'
      }));
    return shellView('Allow ' + card.label + ' in your own account', consentBody({
      card, missing, grantHrefs, csrf, paths, jobId
    }));
  }

  function liveScreen({ jobId, checkpoint, context, card, csrf, site = null, launch = null, justVerified = false }) {
    // A verified live record created before this browser session (for
    // example, the site's original launch) still has a reviewed open/manage
    // action: the fence is rebuilt from the same signed-in principal and the
    // discovered site, exactly as the Add flow builds it. No context, no
    // invented URL.
    let fence = context?.manifest?.fence ?? null;
    if (!fence) {
      const principal = ownerPrincipalFromSession(session());
      const ownedSiteRecord = site ?? ownedSite(checkpoint.siteId);
      if (principal && ownedSiteRecord) fence = fenceForSite(principal, ownedSiteRecord);
    }
    const appliedKeys = checkpoint.steps
      .filter(step => ['applied', 'reused'].includes(step.state))
      .map(step => step.resourceKey);
    const foundationLive = checkpoint.service === FOUNDATION_SERVICE ||
      Boolean(launch) ||
      (fence ? liveServicesFor(fence.site.id, digestOf(fence)).has(FOUNDATION_SERVICE) : false);
    const actions = fence
      ? verifiedActions({
        serviceId: checkpoint.service, fence,
        observedResourceKeys: appliedKeys, foundationLive
      })
      : { open: null, manage: [] };
    // A fresh provider read-back may claim the moment it happened. A record
    // read back from the store shows its persisted verification time only when
    // that checkpoint has nothing pending (so `updatedAt` is the verify
    // advance), and otherwise omits the time rather than inventing one.
    const verifiedAt = justVerified ? time()
      : checkpoint.nextAction === 'none' && Number.isSafeInteger(checkpoint.updatedAt)
        ? checkpoint.updatedAt : null;
    return shellView(card.label + ' is live', liveBody({
      card, checkpoint, actions, csrf, paths, verifiedAt, justVerified,
      createdNames: context?.createdNames ?? []
    }));
  }

  // -------------------------------------------------------------------- add

  async function add({ form } = {}) {
    const { refusal, record, principal } = principalOrRefusal();
    if (refusal) return refusal;
    try {
      assertCsrf(form, record);
    } catch (error) {
      return fail(error.message, 400);
    }
    const { site } = selectedSite(form.get('site'));
    if (!site) return fail('Choose one of your discovered sites.', 400);
    const serviceId = form.get('service');
    // Resolve the service before anything else: availability, refusal copy and
    // card lookups all assume a catalogue id, and a crafted or inherited name
    // must be a controlled 400 rather than an internal failure.
    if (!isSupportedService(serviceId)) {
      return fail('That service is not supported here.', 400);
    }
    if (EXTERNAL_SETUP_SERVICES.includes(serviceId)) {
      // The existing wizard owns this surface; the board links to it and a
      // duplicate Add post is refused honestly, never forked.
      return fail(cardFor(serviceId).label +
        ' runs in its own setup wizard. Open it from your services.', 400);
    }
    if (serviceId === FOUNDATION_SERVICE) {
      return fail('Your website itself is launched by the launch flow. This board adds the services around it.', 400);
    }
    const fence = fenceForSite(principal, site);
    if (!fence) return fail('That site did not come back from your accounts in a usable form.', 400);
    const digest = digestOf(fence);
    const fresh = currentSnapshot(fence, site);
    if (!fresh) {
      return refusalScreen(new OrchestrationError('availability_stale',
        honestMessageFor('availability_stale').message), { serviceId });
    }

    // Email forwarding reuses a hostname already verified on this site; it is
    // never retyped. The destination inbox is the only genuinely new value.
    const knownHostnames = await hostnamesFor(fence, site);
    const validated = validateOwnerInputs({
      serviceId, submitted: Object.fromEntries(form), knownHostnames
    });
    if (validated.error) return fail(validated.error, 400);

    const at = time();
    const open = openJobsFor(site.siteId, at, digest).find(job => job.service === serviceId);
    if (open) {
      return guard(() => {
        throw new OrchestrationError('activation_active',
          'An activation for this service is already open.', {
            existingJobId: open.jobId, phase: open.phase
          });
      }, { serviceId });
    }
    if (liveServicesFor(site.siteId, digest).has(serviceId)) {
      return guard(() => {
        throw new OrchestrationError('activation_live',
          'This service is already live for the selected site.');
      }, { serviceId });
    }

    let manifest;
    try {
      const derived = serviceInputs({ serviceId, fence, site });
      manifest = createServiceManifest({
        service: serviceId,
        fence,
        resources: mergeResources(derived.resources, validated.params),
        artifact: derived.artifact,
        facts: {
          ...FACTS_DEFAULTS[serviceId],
          manualStepsAcknowledged: validated.acknowledged
        }
      });
    } catch (error) {
      if (stableError(error)) return refusalScreen(error, { serviceId });
      return fail('That service could not be prepared from your site record. Nothing was created.', 400);
    }

    const jobId = ids.job();
    const clickKey = ids.click();
    return guard(async () => beginAndReview({
      manifest, serviceId, site, fence, clickKey, jobId,
      acknowledged: validated.acknowledged, record, snapshotValue: fresh
    }), { jobId, serviceId });
  }

  // One shared begin→review step for the Add click and the re-check after a
  // provider allow: identical guarantees, one code path.
  async function beginAndReview({
    manifest, serviceId, site, fence, clickKey, jobId, acknowledged, record, snapshotValue
  }) {
    const begin = await manager.beginActivation({
      jobId, manifest, snapshot: snapshotValue, clickKey
    });
    if (!begin.report) {
      // A re-presented click that found the job already gone (or a replay)
      // never reaches the review on a stale report: surface the honest state.
      throw new OrchestrationError(begin.code ?? 'activation_state_unknown',
        'This activation moved on. Its current state is shown below.');
    }
    jobContext.save(jobId, {
      manifest, serviceId, site, clickKey, acknowledged, preflight: begin.report
    });
    const card = cardFor(serviceId);
    const csrf = csrfOf(record);

    // Stale evidence and a changed fence are not "missing permission": the
    // owner did not deny anything and there is nothing to allow. Show the
    // honest retry/bail-out instead of asking for a consent that is already
    // granted.
    if (begin.report.status === 'stale_evidence') {
      return shellView('Availability could not be re-checked',
        staleBody({ csrf, paths, jobId, cardLabel: card.label }));
    }
    if (begin.report.status === 'fence_mismatch') {
      return refusalScreen(new OrchestrationError('fence_mismatch',
        honestMessageFor('fence_mismatch').message), { jobId, serviceId });
    }
    if (begin.report.status === 'blocked') {
      return consentScreenForReport({ jobId, card, report: begin.report, csrf });
    }

    const consent = await buildConsent(manifest);
    const review = await manager.reviewJob({
      jobId, manifest, preflight: begin.report, approvalId: ids.approval(), consent
    });
    if (review.status !== 'applied') {
      return screenForJob({
        jobId, checkpoint: review.checkpoint, context: jobContext.read(jobId), card, site
      });
    }
    jobContext.save(jobId, {
      approvalRequest: review.result.approvalRequest,
      bundle: review.result.bundle,
      consent
    });
    return shellView('Review: adding ' + card.label, reviewBody({
      card, site, bundle: review.result.bundle,
      checkpoint: review.result.checkpoint, csrf, paths, now: time(), jobId
    }));
  }

  // Server-derived resource values win over anything submitted. The owner
  // decides only the closed input list (a destination inbox, a domain they
  // own, a hostname selected from verified domains); a value the trusted
  // server already derived can never be replaced by a crafted or retyped one.
  function mergeResources(derived, ownerParams) {
    const merged = {};
    const keys = new Set([
      ...Object.keys(derived ?? {}), ...Object.keys(ownerParams ?? {})
    ]);
    for (const resourceKey of keys) {
      const entry = { ...(ownerParams?.[resourceKey] ?? {}) };
      for (const [key, value] of Object.entries(derived?.[resourceKey] ?? {})) {
        entry[key] = value;
      }
      merged[resourceKey] = entry;
    }
    return merged;
  }

  async function buildConsent(manifest) {
    let inputs = null;
    if (SERVICE_COST_POLICY[manifest.service]?.review === 'reviewed') {
      if (typeof collectConsentInputs !== 'function') {
        throw new OrchestrationError('cost_review_required',
          'The server must collect cost evidence for this account');
      }
      inputs = await collectConsentInputs({ manifest });
    }
    return buildConsentRecords({
      manifest,
      now: time(),
      planEvidence: inputs?.planEvidence,
      usage: inputs?.usage,
      budgetAcknowledged: inputs?.budgetAcknowledged,
      costAcknowledgement: true,
      privacyAcknowledgement: true
    });
  }

  // ----------------------------------------------------------------- recheck

  // The owner allowed the missing permission at their provider and came
  // back. The blocked job never dispatched anything, so it is cancelled and
  // a fresh activation begins against the fresh snapshot — one honest job,
  // never a second one stacked on the first.
  async function recheck({ form } = {}) {
    const { refusal, record, principal } = principalOrRefusal();
    if (refusal) return refusal;
    try {
      assertCsrf(form, record);
    } catch (error) {
      return fail(error.message, 400);
    }
    const jobId = form.get('job');
    if (!isJobId(jobId)) return fail('That activation does not exist.', 404);
    const context = jobContext.read(jobId);
    const owned = ownedJob(jobId);
    if (!owned) return fail('That activation no longer exists.', 404);
    if (!context) return missingContext(owned);
    const { checkpoint, site } = owned;
    const card = cardFor(context.serviceId);
    if (context.site?.siteId !== site.siteId) {
      return fail('That activation no longer exists.', 404);
    }
    const fence = fenceForSite(principal, site);
    const fresh = fence ? currentSnapshot(fence, site) : null;
    if (!fresh) {
      return shellView('Availability could not be re-checked',
        staleBody({ csrf: csrfOf(record), paths, jobId, cardLabel: card.label }));
    }

    const cancellable = ['draft', 'preflight_ready', 'awaiting_approval'].includes(checkpoint.phase) &&
      checkpoint.executionId === null;
    if (!cancellable) {
      return screenForJob({ jobId, checkpoint, context, card, site });
    }
    return guard(async () => {
      await manager.cancelActivation({ jobId });
      jobContext.drop(jobId);
      return beginAndReview({
        manifest: context.manifest,
        serviceId: context.serviceId,
        site,
        fence,
        clickKey: ids.click(),
        jobId: ids.job(),
        acknowledged: context.acknowledged ?? [],
        record,
        snapshotValue: fresh
      });
    }, { jobId, serviceId: context.serviceId });
  }

  // ----------------------------------------------------------------- approve

  async function approve({ form } = {}) {
    const { refusal, record } = principalOrRefusal();
    if (refusal) return refusal;
    try {
      assertCsrf(form, record);
    } catch (error) {
      return fail(error.message, 400);
    }
    const jobId = form.get('job');
    if (!isJobId(jobId)) return fail('That activation does not exist.', 404);
    const context = jobContext.read(jobId);
    const owned = ownedJob(jobId);
    if (!owned) return fail('That activation no longer exists.', 404);
    if (!context) return missingContext(owned);
    if (context.site?.siteId !== owned.site.siteId) {
      return fail('That activation no longer exists.', 404);
    }
    if (!context.approvalRequest) {
      return fail('That activation has no review to approve. Start it again from the board.', 400);
    }
    const card = cardFor(context.serviceId);
    // The approval form names the exact review it was rendered from. A tab
    // that still shows a review which has since been replaced must not be
    // able to authorize the newer envelope it never displayed.
    const currentReview = owned.checkpoint.reviewApprovalId;
    const boundReview = typeof currentReview === 'string' &&
      form.get('review') === currentReview &&
      context.approvalRequest.approvalId === currentReview &&
      context.approvalRequest.approvalDigest === owned.checkpoint.reviewApprovalDigest;
    if (!boundReview) {
      if (currentReview && context.bundle?.approvalId === currentReview) {
        return shellView('Review: adding ' + card.label, reviewBody({
          card, site: context.site, bundle: context.bundle,
          checkpoint: owned.checkpoint, csrf: csrfOf(record), paths, now: time(),
          jobId, superseded: true
        }));
      }
      return refusalScreen(new OrchestrationError('review_superseded',
        honestMessageFor('review_superseded').message), { jobId, serviceId: context.serviceId });
    }
    return guard(async () => {
      const outcome = await manager.authorizeJob({
        jobId,
        manifest: context.manifest,
        preflight: context.preflight,
        approval: context.approvalRequest,
        consent: context.consent,
        expected: sessionFacts()
      });
      if (outcome.status !== 'applied') {
        return screenForJob({
          jobId, checkpoint: outcome.checkpoint, context, card, site: owned.site
        });
      }
      jobContext.save(jobId, { execution: outcome.result.execution });
      return shellView(card.label + ' activation', progressBody({
        card, checkpoint: outcome.result.checkpoint, csrf: csrfOf(record), paths, now: time()
      }));
    }, { jobId, serviceId: context.serviceId });
  }

  // ------------------------------------------------------- apply and verify

  async function apply({ form } = {}) {
    const { refusal, record } = principalOrRefusal();
    if (refusal) return refusal;
    try {
      assertCsrf(form, record);
    } catch (error) {
      return fail(error.message, 400);
    }
    const jobId = form.get('job');
    if (!isJobId(jobId)) return fail('That activation does not exist.', 404);
    const context = jobContext.read(jobId);
    const owned = ownedJob(jobId);
    if (!owned) return fail('That activation no longer exists.', 404);
    if (!context) return missingContext(owned);
    if (context.site?.siteId !== owned.site.siteId) {
      return fail('That activation no longer exists.', 404);
    }
    if (!context.execution) {
      const { checkpoint } = owned;
      if (['apply', 'resume'].includes(checkpoint.nextAction)) {
        return refusalScreen(new OrchestrationError('review_context_expired',
          honestMessageFor('review_context_expired').message), {
          jobId, serviceId: checkpoint.service
        });
      }
      return fail('That activation has no approved decision to run yet.', 400);
    }
    const card = cardFor(context.serviceId);
    return guard(async () => runApproved({ jobId, context, card, record }),
      { jobId, serviceId: context.serviceId });
  }

  async function runApproved({ jobId, context, card, record }) {
    const checkpoint = validateCheckpoint(store.readJob(jobId));
    // The run presents the session facts the owner's approval was bound to —
    // the checkpoint's own recorded facts, never a re-read of the current
    // session. If the world moved, the WS3 live fence says so honestly
    // (`session_mismatch`, `authorization_epoch_changed`) and the checkpoint
    // moves to its reauthorization recovery state instead of the shell
    // guessing at the live session.
    const approvingSession = {
      authorizationEpoch: checkpoint.sessionFacts.epoch,
      sessionHash: checkpoint.sessionFacts.sessionHash
    };
    const input = {
      jobId,
      manifest: context.manifest,
      preflight: context.preflight,
      approval: context.approvalRequest,
      execution: context.execution,
      expected: approvingSession
    };
    const outcome = checkpoint.nextAction === 'resume'
      ? await manager.resumeJob(input)
      : await manager.runJob(input);
    if (outcome.status !== 'applied') {
      return screenForJob({
        jobId, checkpoint: outcome.checkpoint, context, card, site: context.site ?? null
      });
    }
    const run = outcome.result;
    if (run.checkpoint.phase === 'pending_deployment') {
      const verified = await manager.verifyJob({
        jobId, manifest: context.manifest, preflight: context.preflight,
        approval: context.approvalRequest
      });
      if (verified.status === 'applied' && verified.result.verified === true) {
        const launch = await launchFor(context.manifest.fence, context.site ?? null);
        return liveAfterVerify({ jobId, context, card, record, launch,
          checkpoint: verified.result.checkpoint, observations: verified.result.observations });
      }
      const after = validateCheckpoint(store.readJob(jobId));
      return shellView(card.label + ' activation', progressBody({
        card, checkpoint: after, csrf: csrfOf(record), paths, now: time(), rollbackOffered: true
      }));
    }
    return shellView(card.label + ' activation', progressBody({
      card, checkpoint: run.checkpoint, csrf: csrfOf(record), paths, now: time(),
      rollbackOffered: run.checkpoint.phase === 'failed'
    }));
  }

  function liveAfterVerify({ jobId, context, card, record, checkpoint, observations, launch = null }) {
    const byKey = new Map((context.bundle?.planPreview.steps ?? [])
      .map(step => [step.resourceKey, step.providerName]));
    const createdNames = (observations ?? [])
      .map(observation => ({
        label: RESOURCE_LABELS[observation.resourceKey] ?? observation.resourceKey,
        name: byKey.get(observation.resourceKey) ?? ''
      }))
      .filter(entry => entry.name);
    jobContext.save(jobId, { observations, createdNames });
    return liveScreen({
      jobId, checkpoint, context: jobContext.read(jobId), card, csrf: csrfOf(record),
      site: context.site ?? null, launch, justVerified: true
    });
  }

  async function verify({ form } = {}) {
    const { refusal, record } = principalOrRefusal();
    if (refusal) return refusal;
    try {
      assertCsrf(form, record);
    } catch (error) {
      return fail(error.message, 400);
    }
    const jobId = form.get('job');
    if (!isJobId(jobId)) return fail('That activation does not exist.', 404);
    const context = jobContext.read(jobId);
    const owned = ownedJob(jobId);
    if (!owned) return fail('That activation no longer exists.', 404);
    if (!context) return missingContext(owned);
    if (context.site?.siteId !== owned.site.siteId) {
      return fail('That activation no longer exists.', 404);
    }
    const card = cardFor(context.serviceId);
    return guard(async () => {
      const verified = await manager.verifyJob({
        jobId, manifest: context.manifest, preflight: context.preflight,
        approval: context.approvalRequest
      });
      if (verified.status === 'applied' && verified.result.verified === true) {
        const launch = await launchFor(owned.fence, owned.site);
        return liveAfterVerify({ jobId, context, card, record, launch,
          checkpoint: verified.result.checkpoint, observations: verified.result.observations });
      }
      const after = validateCheckpoint(store.readJob(jobId));
      return screenForJob({ jobId, checkpoint: after, context, card, site: owned.site });
    }, { jobId, serviceId: context.serviceId });
  }

  // ----------------------------------------------------------------- cancel

  async function cancel({ form } = {}) {
    const { refusal, record } = principalOrRefusal();
    if (refusal) return refusal;
    try {
      assertCsrf(form, record);
    } catch (error) {
      return fail(error.message, 400);
    }
    const jobId = form.get('job');
    if (!isJobId(jobId)) return fail('That activation does not exist.', 404);
    if (!ownedJob(jobId)) return fail('That activation no longer exists.', 404);
    return guard(async () => {
      await manager.cancelActivation({ jobId });
      jobContext.drop(jobId);
      return shellView('Activation cancelled', refusalBody({
        title: 'Activation cancelled',
        message: 'This activation was closed before anything was written to your accounts. You can start it again whenever you want.',
        code: null, csrf: csrfOf(record), paths
      }));
    }, { jobId });
  }

  // ------------------------------------------------------- recovery actions

  async function reconcile({ form } = {}) {
    const { refusal, record } = principalOrRefusal();
    if (refusal) return refusal;
    try {
      assertCsrf(form, record);
    } catch (error) {
      return fail(error.message, 400);
    }
    const jobId = form.get('job');
    if (!isJobId(jobId)) return fail('That activation does not exist.', 404);
    const context = jobContext.read(jobId);
    const owned = ownedJob(jobId);
    if (!owned) return fail('That activation no longer exists.', 404);
    if (!context) return missingContext(owned);
    const card = cardFor(context.serviceId);
    return guard(async () => {
      if (context.kind === 'rollback') {
        await manager.reconcileRollback({
          jobId, manifest: context.manifest, preflight: context.preflight,
          approval: context.approvalRequest,
          baseManifest: context.source.manifest,
          baseApproval: context.source.approvalRequest
        });
      } else {
        await manager.reconcileJob({
          jobId, manifest: context.manifest, preflight: context.preflight,
          approval: context.approvalRequest
        });
      }
      const after = validateCheckpoint(store.readJob(jobId));
      return screenForJob({
        jobId, checkpoint: after, context: jobContext.read(jobId), card, site: owned.site
      });
    }, { jobId, serviceId: context.serviceId });
  }

  // A reauthorization is a re-review under the current sign-in: the same
  // owner-approved plan, a fresh approval envelope, carried provenance.
  async function reauthorize({ form } = {}) {
    const { refusal, record } = principalOrRefusal();
    if (refusal) return refusal;
    try {
      assertCsrf(form, record);
    } catch (error) {
      return fail(error.message, 400);
    }
    const jobId = form.get('job');
    if (!isJobId(jobId)) return fail('That activation does not exist.', 404);
    const context = jobContext.read(jobId);
    const owned = ownedJob(jobId);
    if (!owned) return fail('That activation no longer exists.', 404);
    if (!context) return missingContext(owned);
    if (context.site?.siteId !== owned.site.siteId) {
      return fail('That activation no longer exists.', 404);
    }
    const card = cardFor(context.serviceId);
    return guard(async () => {
      const consent = await buildConsent(context.manifest);
      const review = await manager.reviewJob({
        jobId, manifest: context.manifest, preflight: context.preflight,
        approvalId: ids.approval(), consent
      });
      if (review.status !== 'applied') {
        return screenForJob({
          jobId, checkpoint: review.checkpoint, context, card, site: owned.site
        });
      }
      jobContext.save(jobId, {
        approvalRequest: review.result.approvalRequest,
        bundle: review.result.bundle,
        consent,
        // The previous decision's execution is void the moment its review is
        // replaced; the owner must approve the current review before a run.
        execution: null
      });
      return shellView('Review: adding ' + card.label, reviewBody({
        card, site: context.site, bundle: review.result.bundle,
        checkpoint: review.result.checkpoint, csrf: csrfOf(record), paths, now: time(), jobId
      }));
    }, { jobId, serviceId: context.serviceId });
  }

  // ---------------------------------------------------------------- rollback

  async function rollback({ form } = {}) {
    const { refusal, record } = principalOrRefusal();
    if (refusal) return refusal;
    try {
      assertCsrf(form, record);
    } catch (error) {
      return fail(error.message, 400);
    }
    const jobId = form.get('job');
    if (!isJobId(jobId)) return fail('That activation does not exist.', 404);
    const context = jobContext.read(jobId);
    const owned = ownedJob(jobId);
    if (!owned) return fail('That activation has no recorded run to roll back.', 400);
    if (!context) return missingContext(owned);
    if (context.site?.siteId !== owned.site.siteId) {
      return fail('That activation has no recorded run to roll back.', 400);
    }
    if (!context.manifest || !context.approvalRequest) {
      return fail('That activation has no recorded run to roll back.', 400);
    }
    const fence = context.manifest.fence ?? fenceForSite(
      ownerPrincipalFromSession(session()), owned.site);
    const fresh = fence ? currentSnapshot(fence, owned.site) : null;
    if (!fresh) {
      return shellView('Availability could not be re-checked',
        staleBody({ csrf: csrfOf(record), paths, jobId, cardLabel: cardFor(context.serviceId).label }));
    }
    const card = cardFor(context.serviceId);
    return guard(async () => {
      const prepared = await manager.prepareRollback({
        jobId,
        manifest: context.manifest,
        approval: context.approvalRequest,
        snapshot: fresh,
        rollbackJobId: ids.job(),
        approvalId: ids.approval()
      });
      if (prepared.noWritesNeeded) {
        return shellView('Rollback complete', refusalBody({
          title: 'Rollback complete',
          message: 'Nothing this run created still needed removing — you had already changed or removed it yourself. The failed run is recorded as resolved.',
          code: null, csrf: csrfOf(record), paths
        }));
      }
      const rollbackJobId = prepared.rollbackJobId;
      jobContext.save(rollbackJobId, {
        kind: 'rollback',
        serviceId: context.serviceId,
        site: context.site,
        manifest: prepared.rollbackManifest,
        preflight: prepared.preflight,
        approvalRequest: prepared.approvalRequest,
        consent: prepared.consent,
        deletions: prepared.rollbackPlan.deletions.map(entry => entry.resourceKey),
        retained: prepared.rollbackPlan.retained,
        dataKeys: prepared.dataKeys,
        source: {
          jobId,
          manifest: context.manifest,
          approvalRequest: context.approvalRequest
        }
      });
      return shellView('Review: rolling back ' + card.label, rollbackBody({
        card,
        deletions: prepared.rollbackPlan.deletions.map(entry => entry.resourceKey),
        retained: prepared.rollbackPlan.retained,
        dataKeys: prepared.dataKeys,
        checkpoint: prepared.checkpoint,
        csrf: csrfOf(record), paths, jobId: rollbackJobId, now: time(),
        approvalId: prepared.approvalRequest.approvalId
      }));
    }, { jobId, serviceId: context.serviceId });
  }

  async function exportData({ form } = {}) {
    const { refusal, record } = principalOrRefusal();
    if (refusal) return refusal;
    try {
      assertCsrf(form, record);
    } catch (error) {
      return fail(error.message, 400);
    }
    const jobId = form.get('job');
    if (!isJobId(jobId)) return fail('That rollback does not exist.', 404);
    const owned = ownedJob(jobId);
    if (!owned) return fail('That rollback does not exist.', 404);
    const context = jobContext.read(jobId);
    if (context?.kind !== 'rollback') {
      // The rollback job exists but its envelopes are gone: it cannot be
      // exported from here, and saying so is better than a 404 for a record
      // the owner can still see on the board.
      return missingContext(owned);
    }
    const card = cardFor(context.serviceId);
    return guard(async () => {
      await manager.runExport({
        manifest: context.manifest,
        baseManifest: context.source.manifest,
        resourceKeys: context.dataKeys
      });
      jobContext.save(jobId, { exported: true });
      const checkpoint = validateCheckpoint(store.readJob(jobId));
      return shellView('Review: rolling back ' + card.label, rollbackBody({
        card,
        deletions: context.deletions,
        retained: context.retained,
        dataKeys: context.dataKeys,
        checkpoint,
        csrf: csrfOf(record), paths, jobId, now: time(), exported: true,
        approvalId: context.approvalRequest?.approvalId ?? checkpoint.reviewApprovalId
      }));
    }, { jobId, serviceId: context.serviceId });
  }

  async function rollbackApprove({ form } = {}) {
    const { refusal, record } = principalOrRefusal();
    if (refusal) return refusal;
    try {
      assertCsrf(form, record);
    } catch (error) {
      return fail(error.message, 400);
    }
    const jobId = form.get('job');
    if (!isJobId(jobId)) return fail('That rollback does not exist.', 404);
    const owned = ownedJob(jobId);
    if (!owned) return fail('That rollback does not exist.', 404);
    const context = jobContext.read(jobId);
    if (context?.kind !== 'rollback') return missingContext(owned);
    const card = cardFor(context.serviceId);
    // Same exact-review binding as the Add approval: a stale rollback tab may
    // only approve the review it rendered, never a replacement.
    const currentReview = owned.checkpoint.reviewApprovalId;
    if (typeof currentReview !== 'string' || form.get('review') !== currentReview ||
        context.approvalRequest?.approvalId !== currentReview ||
        context.approvalRequest?.approvalDigest !== owned.checkpoint.reviewApprovalDigest) {
      return refusalScreen(new OrchestrationError('review_superseded',
        honestMessageFor('review_superseded').message), { jobId, serviceId: context.serviceId });
    }
    // The in-process flag is only a fast path; the export ledger is the
    // durable record, so a server restart cannot turn a completed export
    // back into a refusal (or skip the gate when no export exists).
    const exported = context.exported === true || (context.dataKeys.length > 0 &&
      typeof manager.exportLedger?.recordFor === 'function' &&
      Boolean(manager.exportLedger.recordFor({
        manifest: context.manifest, resourceKeys: context.dataKeys, at: time()
      })));
    if (context.dataKeys.length && !exported &&
        form.get('ack_delete_data') !== 'yes') {
      return refusalScreen(new OrchestrationError('export_or_acknowledgement_required',
        'This rollback would destroy customer data. Export it first, or acknowledge its deletion on the rollback review.'),
      { jobId, serviceId: context.serviceId });
    }
    return guard(async () => {
      const authorized = await manager.authorizeRollback({
        jobId,
        manifest: context.manifest,
        preflight: context.preflight,
        approval: context.approvalRequest,
        consent: context.consent,
        expected: sessionFacts(),
        baseManifest: context.source.manifest
      });
      const run = await manager.runRollback({
        jobId,
        manifest: context.manifest,
        preflight: context.preflight,
        approval: context.approvalRequest,
        execution: authorized.execution,
        expected: sessionFacts(),
        baseManifest: context.source.manifest,
        baseApproval: context.source.approvalRequest,
        sourceJobId: context.source.jobId
      });
      if (run.checkpoint.phase === 'uninstalled') {
        jobContext.drop(jobId);
        return shellView('Rollback complete', refusalBody({
          title: 'Rollback complete',
          message: 'The resources this failed run created are removed. Everything you changed yourself stayed yours. You can add the service again whenever you want.',
          code: null, csrf: csrfOf(record), paths
        }));
      }
      return screenForJob({ jobId, checkpoint: run.checkpoint, context, card });
    }, { jobId, serviceId: context.serviceId });
  }

  return deepFreeze({
    v: SHELL_VERSION,
    board,
    job,
    add,
    recheck,
    approve,
    apply,
    verify,
    cancel,
    reconcile,
    reauthorize,
    rollback,
    rollbackApprove,
    exportData,
    jobContext
  });
}
