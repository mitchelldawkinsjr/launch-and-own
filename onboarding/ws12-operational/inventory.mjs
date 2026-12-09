// WS12 installed-service inventory.
//
// Builds one operational record per service the store proves was attempted
// for this exact tenant and site. The record is assembled from:
//
//   - the redacted WS4 checkpoints this site's jobs persisted;
//   - the WS2 receipts bound to those jobs' approvals;
//   - the reviewed WS2 catalogue (resource ownership, uninstall disposition);
//   - the reviewed WS3 cost policy (published limits, never a measured usage);
//   - the existing WS6 verified open/manage action table;
//   - an optional verified launch record for a foundation created by the
//     existing launch flow (no WS4 job exists for those sites).
//
// It never reads a credential, calls a provider, binds a route or claims a
// service is live from a project id, a branch head or the existence of a
// provider resource. `provisioned`, `connected` and `live verified` stay
// separate facts on every record.

import {
  deepFreeze,
  digestOf,
  siteNames,
  validateFence
} from '../../src/ws2-provisioning/index.mjs';
import { validateCheckpoint } from '../ws4-orchestration/checkpoints.mjs';
import {
  verifiedActions,
  verifiedLaunchEvidence
} from '../activation-shell/availability.mjs';
import {
  limitsViewFor,
  providersOf,
  serviceDescriptor,
  uninstallRiskFor
} from './catalog.mjs';
import { fail } from './errors.mjs';
import {
  INVENTORY_KIND,
  INVENTORY_VERSION,
  RECORD_KIND,
  RECORD_VERSION,
  STATUS_LABELS,
  STATUS_ORDER,
  assertRecord,
  mergePaths
} from './model.mjs';
import { servicePaths } from './paths.mjs';
import {
  activityFor,
  isRemovalEvent,
  levelsFor,
  mergeEvidence,
  mergeInstallEvidence,
  orderSummaries,
  summarizeJob
} from './status.mjs';

export const GIT_SHA40 = /^[a-f0-9]{40}$/i;

const PAGE_PATHS = Object.freeze({
  inventory: 'open the service inventory',
  board: 'add another service'
});

function checkedFence(fence) {
  try {
    return validateFence(fence);
  } catch {
    fail('invalid_inventory_fence',
      'The inventory needs the tenant fence built by the signed-in server session');
  }
}

function timeOf(now) {
  const value = now();
  if (!Number.isSafeInteger(value) || value < 1) {
    fail('invalid_inventory_time', 'The clock must return epoch seconds');
  }
  return value;
}

function entryFor(registry, serviceId) {
  try {
    return registry.get(serviceId);
  } catch {
    return null;
  }
}

// A launch is evidence only when the WS6 verifier accepts it for this exact
// tenant and site: owner id/login, Cloudflare account, site/repository/project
// identity, the live state and one full production commit SHA must all agree
// with the current fence. A launch-only record never existed without that
// check, so the raw row is not accepted as proof just because it carries a
// SHA-shaped string and a plausible timestamp.
//
// The open link is derived from the verified site identity (`siteNames`), not
// from a URL supplied with the evidence. WS6 permits a verified launch whose
// verification time was never stored; that record is kept with `verifiedAt:
// null` and the screens say the time is unknown.
function launchRecord({ evidence, fence, site, at, verifyLaunch }) {
  if (typeof verifyLaunch !== 'function') return null;
  let verified;
  try {
    verified = verifyLaunch({ evidence, fence, site, now: at });
  } catch {
    return null;
  }
  if (!verified || typeof verified !== 'object' || Array.isArray(verified)) return null;
  const commitSha = typeof verified.commitSha === 'string' ? verified.commitSha : null;
  if (!commitSha || !GIT_SHA40.test(commitSha)) return null;
  if (verified.siteId !== fence.site.id) return null;
  let verifiedAt = null;
  if (verified.verifiedAt !== undefined && verified.verifiedAt !== null) {
    if (!Number.isSafeInteger(verified.verifiedAt) || verified.verifiedAt < 1 ||
        verified.verifiedAt > at) return null;
    verifiedAt = verified.verifiedAt;
  }
  const href = 'https://' + siteNames(fence).hostname;
  if (verified.href !== undefined && verified.href !== null && verified.href !== href) return null;
  return deepFreeze({
    commitSha: commitSha.toLowerCase(),
    verifiedAt,
    href,
    sourceJobId: typeof verified.sourceJobId === 'string' ? verified.sourceJobId : null
  });
}

function receiptsFor(store, checkpoint) {
  const digests = [checkpoint.approvalDigest, ...(checkpoint.priorApprovalDigests ?? [])]
    .filter(Boolean);
  const seen = new Set();
  const receipts = [];
  for (const digest of digests) {
    let found;
    try {
      found = store.receiptsForApproval(digest);
    } catch {
      found = [];
    }
    for (const receipt of found ?? []) {
      if (!receipt || seen.has(receipt.receiptId)) continue;
      seen.add(receipt.receiptId);
      receipts.push(receipt);
    }
  }
  return receipts;
}

function readJobs({ store, fence }) {
  if (typeof store.snapshot !== 'function') {
    fail('inventory_store_unavailable',
      'The operational inventory needs a job store exposing snapshot()');
  }
  const snapshot = store.snapshot();
  if (!snapshot || !Array.isArray(snapshot.jobs)) {
    fail('inventory_store_unavailable', 'The job store snapshot has no jobs array');
  }
  const wantedFence = digestOf(fence);
  const byService = new Map();
  let ignoredJobs = 0;
  for (const stored of snapshot.jobs) {
    let checkpoint;
    try {
      checkpoint = validateCheckpoint(stored);
    } catch {
      ignoredJobs += 1;
      continue;
    }
    if (checkpoint.siteId !== fence.site.id || checkpoint.fenceDigest !== wantedFence) continue;
    let summary;
    try {
      summary = summarizeJob({
        checkpoint,
        receipts: receiptsFor(store, checkpoint),
        now: null
      });
    } catch {
      ignoredJobs += 1;
      continue;
    }
    const list = byService.get(checkpoint.service) ?? [];
    list.push(summary);
    byService.set(checkpoint.service, list);
  }
  for (const [serviceId, list] of byService) {
    // Newest first for display. The order itself comes from the lifecycle
    // ordering in status.mjs, never from the job id spelling.
    byService.set(serviceId, orderSummaries(list).reverse());
  }
  return { byService, ignoredJobs };
}

function genericProviderLinks(fence, providers) {
  const links = [];
  if (providers.includes('cloudflare')) {
    links.push({
      href: 'https://dash.cloudflare.com/' + fence.account.accountId,
      label: 'Open your Cloudflare account'
    });
  }
  if (providers.includes('github')) {
    links.push({
      href: 'https://github.com/' + encodeURIComponent(fence.owner.login),
      label: 'Open your GitHub account'
    });
  }
  return links;
}

// Only resources the verified read-back observed may unlock a service-specific
// WS6 manage link. A resource from an applied-but-unverified run is not proof
// that the service is manageable yet: until something is verified the owner
// gets the generic account dashboard, and an unverified update over a verified
// base keeps exactly the base's verified links.
function linksFor({ record, fence, launch, verifiedKeys }) {
  if (record.status === 'removed') return deepFreeze({ open: null, manage: Object.freeze([]) });
  const verified = verifiedActions({
    serviceId: record.service,
    fence,
    observedResourceKeys: verifiedKeys,
    foundationLive: record.service === 'zip_launch' &&
      Boolean(record.liveJobId || launch)
  });
  let manage = [...verified.manage];
  if (manage.length === 0) {
    manage = genericProviderLinks(fence, record.providers);
  }
  return deepFreeze({
    open: verified.open ? deepFreeze({ ...verified.open }) : null,
    manage: Object.freeze(manage.map(link => deepFreeze({ ...link })))
  });
}

function verifiedKeysFor(summaries) {
  const verifiedInstalls = summaries.filter(item =>
    item.liveVerified && item.decision !== 'uninstall');
  return mergeInstallEvidence(verifiedInstalls)
    .filter(resource => resource.recorded && resource.effect !== 'delete')
    .map(resource => resource.resourceKey);
}

function attentionFor({ status, activity, liveBase }) {
  if (!activity) return null;
  if (activity.failed) {
    return deepFreeze({
      code: 'last_run_failed',
      severity: 'warning',
      jobId: activity.jobId,
      message: liveBase
        ? 'The last change stopped before finishing. Your previously verified version is still recorded live.'
        : 'The last run stopped before finishing. Open it to resume, reconcile or roll back what it created.'
    });
  }
  if (activity.awaitingDecision) {
    return deepFreeze({
      code: 'decision_pending',
      severity: 'info',
      jobId: activity.jobId,
      message: activity.kind === 'uninstall'
        ? 'A reviewed removal is waiting for your decision. Nothing has been deleted yet.'
        : 'A reviewed change is waiting for your decision. Nothing has been written yet.'
    });
  }
  if (activity.pendingVerification) {
    return deepFreeze({
      code: 'verification_pending',
      severity: 'info',
      jobId: activity.jobId,
      message: 'Every write is applied, but the provider has not been read back yet. Do not treat it as live until verification finishes.'
    });
  }
  if (activity.busy) {
    return deepFreeze({
      code: 'change_in_progress',
      severity: 'info',
      jobId: activity.jobId,
      message: activity.kind === 'uninstall'
        ? 'Removal is in progress. The service stays listed until the provider confirms the deletion.'
        : liveBase
          ? 'An approved change is running over your verified version.'
          : 'This activation is in progress.'
    });
  }
  if (activity.expired) {
    return deepFreeze({
      code: 'job_expired',
      severity: 'warning',
      jobId: activity.jobId,
      message: 'The last run expired before it finished. Start a fresh review.'
    });
  }
  return null;
}

// The current install window starts after the last confirmed removal. An
// install from before a removal is history, not a current live base: it must
// not make a removed service look live, and it must not be used as the base of
// a removal offered after a newer install began.
function lifecycleWindow(summaries) {
  const ordered = orderSummaries(summaries);
  let lastRemoval = -1;
  for (let index = 0; index < ordered.length; index += 1) {
    if (isRemovalEvent(ordered[index])) lastRemoval = index;
  }
  const removedNow = lastRemoval === ordered.length - 1;
  const window = lastRemoval < 0 ? ordered : ordered.slice(lastRemoval + 1);
  const installsOf = list => list.filter(item =>
    item.decision !== 'uninstall' && item.status !== 'not_installed');
  const lastVerified = list => [...list].reverse().find(item =>
    item.liveVerified && item.decision !== 'uninstall') ?? null;
  const beforeRemoval = lastRemoval < 0 ? [] : ordered.slice(0, lastRemoval);
  const liveBase = removedNow ? lastVerified(beforeRemoval) : lastVerified(window);
  return {
    ordered,
    latest: ordered[ordered.length - 1],
    removedNow,
    installs: installsOf(removedNow ? beforeRemoval : window),
    liveBase,
    // Links are only unlocked by the verified base of the current window.
    verifiedInstalls: (removedNow ? [] : installsOf(window)).filter(item => item.liveVerified)
  };
}

function buildFromJobs({ serviceId, summaries, fence, registry, paths, controller, at, providerConnections }) {
  const entry = entryFor(registry, serviceId);
  const service = serviceDescriptor(serviceId);
  const window = lifecycleWindow(summaries);
  const { latest, liveBase, removedNow } = window;

  let status;
  if (removedNow) status = 'removed';
  else if (liveBase) status = 'live_verified';
  else if (latest.status === 'removed') status = 'removed';
  else if (latest.status === 'failed') status = 'failed';
  else if (latest.status === 'connected' || latest.status === 'provisioned') status = latest.status;
  else if (latest.status === 'not_installed') status = 'not_installed';
  else status = 'in_flight';

  const activity = activityFor({ latest, liveBase: status === 'removed' ? null : liveBase, at });
  const attention = attentionFor({ status, activity, liveBase });
  const installResources = mergeInstallEvidence(window.installs);
  const merged = latest.decision === 'uninstall'
    ? mergeEvidence({ resources: installResources }, latest)
    : installResources;
  // A removed service keeps the last recorded install facts in its levels and
  // history. The resource table still shows the uninstall's deletion states,
  // so "Removed" and "was live verified before removal" never contradict.
  const levels = levelsFor({ resources: installResources, liveBase });
  const providers = providersOf(merged);
  const risk = uninstallRiskFor(serviceId);
  const pendingVerification = Boolean(latest.pendingVerification || activity?.pendingVerification);
  const jobId = status === 'removed' ? latest.jobId : (liveBase?.jobId ?? latest.jobId);
  const label = entry?.label ?? service?.label ?? serviceId;
  const summary = entry?.summary ?? service?.summary ?? '';

  const evidence = deepFreeze({
    source: 'lifecycle_job',
    serviceKnown: Boolean(service),
    jobId,
    latestJobId: latest.jobId,
    liveJobId: liveBase?.jobId ?? null,
    phase: latest.phase,
    decision: latest.decision,
    latestStatus: latest.status,
    lastCode: latest.lastCode,
    nextAction: latest.nextAction,
    issuedAt: latest.issuedAt,
    updatedAt: latest.updatedAt,
    expiresAt: latest.expiresAt,
    verifiedAt: liveBase?.verifiedAt ?? null,
    verification: status === 'removed' && liveBase
      ? 'previously_verified'
      : liveBase ? 'verified' : latest.verificationState,
    latestVerification: latest.verificationState,
    pendingVerification,
    approvalDigest: latest.approvalDigest,
    manifestDigest: latest.manifestDigest,
    executionId: latest.executionId,
    receiptCount: summaries.reduce((count, item) => count + item.receiptCount, 0),
    resources: merged,
    history: Object.freeze([...window.ordered].reverse().map(item => deepFreeze({
      jobId: item.jobId,
      decision: item.decision,
      phase: item.phase,
      status: item.status,
      updatedAt: item.updatedAt,
      verifiedAt: item.verifiedAt,
      lastCode: item.lastCode,
      nextAction: item.nextAction,
      provisionedKeys: item.provisionedKeys,
      connectedKeys: item.connectedKeys
    })))
  });

  const base = {
    v: RECORD_VERSION,
    kind: RECORD_KIND,
    service: serviceId,
    entryId: entry?.id ?? null,
    entryKind: entry?.kind ?? null,
    label,
    summary,
    releaseAvailability: entry?.availability ?? 'not_available',
    status,
    statusLabel: STATUS_LABELS[status],
    siteId: fence.site.id,
    fenceDigest: digestOf(fence),
    jobId,
    jobLink: paths.job(jobId),
    detailHref: paths.service(serviceId),
    latestJobId: latest.jobId,
    liveJobId: liveBase?.jobId ?? null,
    attention,
    activity,
    pendingVerification,
    levels,
    evidence,
    resources: merged,
    providers,
    limits: limitsViewFor(serviceId),
    uninstall: risk,
    links: null,
    actions: null,
    generatedAt: at
  };
  base.links = linksFor({
    record: base,
    fence,
    launch: null,
    verifiedKeys: verifiedKeysFor(window.verifiedInstalls)
  });
  const actions = servicePaths({ record: base, controller, paths, providerConnections });
  return deepFreeze({ ...base, actions });
}

function buildFromLaunch({
  serviceId, launch, fence, registry, paths, controller, at, providerConnections
}) {
  const entry = entryFor(registry, serviceId);
  const service = serviceDescriptor(serviceId);
  const levels = levelsFor({ resources: [], liveBase: null, launchVerified: launch });
  const risk = uninstallRiskFor(serviceId);
  const label = entry?.label ?? service?.label ?? serviceId;
  const summary = entry?.summary ?? service?.summary ?? '';
  const evidence = deepFreeze({
    source: 'verified_launch',
    serviceKnown: Boolean(service),
    jobId: launch.sourceJobId,
    latestJobId: null,
    liveJobId: null,
    phase: null,
    decision: null,
    latestStatus: 'live_verified',
    lastCode: null,
    nextAction: null,
    issuedAt: null,
    updatedAt: launch.verifiedAt,
    expiresAt: null,
    verifiedAt: launch.verifiedAt,
    verification: 'verified',
    latestVerification: 'verified',
    pendingVerification: false,
    approvalDigest: null,
    manifestDigest: null,
    executionId: null,
    receiptCount: 0,
    commitSha: launch.commitSha,
    resources: Object.freeze([]),
    history: Object.freeze([])
  });
  const base = {
    v: RECORD_VERSION,
    kind: RECORD_KIND,
    service: serviceId,
    entryId: entry?.id ?? null,
    entryKind: entry?.kind ?? null,
    label,
    summary,
    releaseAvailability: entry?.availability ?? 'not_available',
    status: 'live_verified',
    statusLabel: STATUS_LABELS.live_verified,
    siteId: fence.site.id,
    fenceDigest: digestOf(fence),
    jobId: null,
    jobLink: null,
    detailHref: paths.service(serviceId),
    latestJobId: null,
    liveJobId: null,
    attention: null,
    activity: null,
    pendingVerification: false,
    levels,
    evidence,
    resources: Object.freeze([]),
    providers: Object.freeze([]),
    limits: limitsViewFor(serviceId),
    uninstall: risk,
    links: null,
    actions: null,
    generatedAt: at
  };
  base.links = linksFor({ record: base, fence, launch, verifiedKeys: [] });
  const actions = servicePaths({ record: base, controller, paths, providerConnections });
  return deepFreeze({ ...base, actions });
}

function sortRecords(records) {
  return [...records].sort((a, b) => {
    const order = (STATUS_ORDER[a.status] ?? 99) - (STATUS_ORDER[b.status] ?? 99);
    return order || a.label.localeCompare(b.label) || a.service.localeCompare(b.service);
  });
}

/**
 * @param {object} options
 * @param {object} options.registry the WS10 registry the wiring built
 * @param {object} options.store the WS4 job store the lifecycle manager uses
 * @param {object|null} [options.controller] the shared lifecycle controller
 * @param {Function} [options.now]
 * @param {object} [options.paths] the paths the wiring binds
 * @param {Function} [options.verifyLaunch] the WS6 launch verifier; defaults to
 *   the one WS6 already uses (`verifiedLaunchEvidence`)
 * @param {string[]|null} [options.providerConnections] optional default for
 *   the signed-in owner's provider connections; `list()` can pass its own
 */
export function createOperationalInventory({
  registry, store, controller = null, now = () => Math.floor(Date.now() / 1000),
  paths, verifyLaunch = verifiedLaunchEvidence, providerConnections: boundConnections = null
} = {}) {
  if (!registry || typeof registry.get !== 'function' ||
      typeof registry.assertAligned !== 'function') {
    fail('registry_required',
      'The operational inventory reads the WS10 registry and proves it is aligned');
  }
  if (!store || typeof store.readJob !== 'function') {
    fail('inventory_store_required', 'The operational inventory reads the lifecycle job store');
  }
  if (typeof now !== 'function') fail('invalid_inventory_clock', 'The clock must be a function');
  const boundPaths = mergePaths(paths);
  registry.assertAligned();

  function list({
    fence, launchEvidence = null, site = null, includeRemoved = false,
    providerConnections: connections = boundConnections
  } = {}) {
    const checked = checkedFence(fence);
    const at = timeOf(now);
    const { byService, ignoredJobs } = readJobs({ store, fence: checked });
    const launch = launchRecord({
      evidence: launchEvidence, fence: checked, site, at, verifyLaunch
    });
    const records = [];
    for (const [serviceId, summaries] of byService) {
      const record = buildFromJobs({
        serviceId, summaries, fence: checked, registry, paths: boundPaths, controller, at,
        providerConnections: connections
      });
      if (record.status === 'not_installed') continue;
      if (record.status === 'removed' && includeRemoved !== true) continue;
      records.push(record);
    }
    if (launch && !byService.has('zip_launch')) {
      records.push(buildFromLaunch({
        serviceId: 'zip_launch', launch, fence: checked, registry,
        paths: boundPaths, controller, at, providerConnections: connections
      }));
    }
    return deepFreeze({
      v: INVENTORY_VERSION,
      kind: INVENTORY_KIND,
      siteId: checked.site.id,
      fenceDigest: digestOf(checked),
      generatedAt: at,
      records: Object.freeze(sortRecords(records)),
      ignoredJobs,
      releaseGoverned: true,
      paths: deepFreeze({
        inventory: boundPaths.inventory,
        board: boundPaths.board,
        update: boundPaths.update,
        uninstall: boundPaths.uninstall,
        revoke: boundPaths.revoke
      }),
      copy: deepFreeze(PAGE_PATHS)
    });
  }

  function detail({
    serviceId, fence, launchEvidence = null, site = null,
    providerConnections: connections = boundConnections
  } = {}) {
    if (typeof serviceId !== 'string' || !serviceId) {
      fail('invalid_service_id', 'A service id is required');
    }
    const inventory = list({
      fence, launchEvidence, site, includeRemoved: true, providerConnections: connections
    });
    return inventory.records.find(record => record.service === serviceId) ?? null;
  }

  function actionsFor(record, { providerConnections: connections = boundConnections } = {}) {
    assertRecord(record);
    return servicePaths({
      record, controller, paths: boundPaths, providerConnections: connections
    });
  }

  return deepFreeze({
    v: INVENTORY_VERSION,
    kind: INVENTORY_KIND,
    registryDigest: registry.digest ?? null,
    list,
    detail,
    actionsFor
  });
}
