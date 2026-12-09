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
  validateFence
} from '../../src/ws2-provisioning/index.mjs';
import { validateCheckpoint } from '../ws4-orchestration/checkpoints.mjs';
import { verifiedActions } from '../activation-shell/availability.mjs';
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
  levelsFor,
  mergeEvidence,
  mergeInstallEvidence,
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

function launchRecord(evidence, fence, at) {
  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) return null;
  const commitSha = typeof evidence.commitSha === 'string' ? evidence.commitSha : null;
  if (!commitSha || !GIT_SHA40.test(commitSha)) return null;
  if (!Number.isSafeInteger(evidence.verifiedAt) || evidence.verifiedAt < 1 ||
      evidence.verifiedAt > at) return null;
  if (evidence.siteId !== undefined && evidence.siteId !== null &&
      evidence.siteId !== fence.site.id) return null;
  let href = null;
  if (typeof evidence.href === 'string') {
    try {
      const url = new URL(evidence.href);
      if (url.protocol === 'https:' && !url.username && !url.password) {
        href = url.pathname === '/' ? url.origin : url.origin + url.pathname;
      }
    } catch {
      href = null;
    }
  }
  return deepFreeze({
    commitSha: commitSha.toLowerCase(),
    verifiedAt: evidence.verifiedAt,
    href,
    sourceJobId: typeof evidence.sourceJobId === 'string' ? evidence.sourceJobId : null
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
  for (const list of byService.values()) {
    list.sort((a, b) => b.updatedAt - a.updatedAt || a.jobId.localeCompare(b.jobId));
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

function linksFor({ record, fence, launch }) {
  if (record.status === 'removed') return deepFreeze({ open: null, manage: Object.freeze([]) });
  const observed = record.resources
    .filter(resource => resource.recorded && resource.effect !== 'delete')
    .map(resource => resource.resourceKey);
  const verified = verifiedActions({
    serviceId: record.service,
    fence,
    observedResourceKeys: observed,
    foundationLive: record.service === 'zip_launch' &&
      Boolean(record.liveJobId || launch)
  });
  let open = verified.open;
  if (record.service === 'zip_launch' && launch?.href) {
    open = { href: launch.href, label: 'Open your website' };
  }
  let manage = [...verified.manage];
  if (manage.length === 0) {
    manage = genericProviderLinks(fence, record.providers);
  }
  return deepFreeze({
    open: open ? deepFreeze({ ...open }) : null,
    manage: Object.freeze(manage.map(link => deepFreeze({ ...link })))
  });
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

function buildFromJobs({ serviceId, summaries, fence, registry, paths, controller, at }) {
  const entry = entryFor(registry, serviceId);
  const service = serviceDescriptor(serviceId);
  const latest = summaries[0];
  const uninstallJob = summaries.find(item =>
    item.decision === 'uninstall' && item.phase === 'uninstalled') ?? null;
  const liveBase = summaries.find(item =>
    item.liveVerified && item.decision !== 'uninstall') ?? null;

  let status;
  if (latest.decision === 'uninstall' && latest.phase === 'uninstalled') status = 'removed';
  else if (liveBase) status = 'live_verified';
  else if (latest.status === 'removed') status = 'removed';
  else if (latest.status === 'failed') status = 'failed';
  else if (latest.status === 'connected' || latest.status === 'provisioned') status = latest.status;
  else if (latest.status === 'not_installed') status = 'not_installed';
  else status = 'in_flight';

  const activity = activityFor({ latest, liveBase: status === 'removed' ? null : liveBase, at });
  const attention = attentionFor({ status, activity, liveBase });
  const installResources = mergeInstallEvidence(summaries.filter(item =>
    item.decision !== 'uninstall' && item.status !== 'not_installed'));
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
    history: Object.freeze(summaries.map(item => deepFreeze({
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
  base.links = linksFor({ record: base, fence, launch: null });
  const actions = servicePaths({ record: base, controller, paths });
  return deepFreeze({ ...base, actions });
}

function buildFromLaunch({ serviceId, launch, fence, registry, paths, controller, at }) {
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
  base.links = linksFor({ record: base, fence, launch });
  const actions = servicePaths({ record: base, controller, paths });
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
 */
export function createOperationalInventory({
  registry, store, controller = null, now = () => Math.floor(Date.now() / 1000), paths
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

  function list({ fence, launchEvidence = null, includeRemoved = false } = {}) {
    const checked = checkedFence(fence);
    const at = timeOf(now);
    const { byService, ignoredJobs } = readJobs({ store, fence: checked });
    const launch = launchRecord(launchEvidence, checked, at);
    const records = [];
    for (const [serviceId, summaries] of byService) {
      const record = buildFromJobs({
        serviceId, summaries, fence: checked, registry, paths: boundPaths, controller, at
      });
      if (record.status === 'not_installed') continue;
      if (record.status === 'removed' && includeRemoved !== true) continue;
      records.push(record);
    }
    if (launch && !byService.has('zip_launch')) {
      records.push(buildFromLaunch({
        serviceId: 'zip_launch', launch, fence: checked, registry,
        paths: boundPaths, controller, at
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

  function detail({ serviceId, fence, launchEvidence = null } = {}) {
    if (typeof serviceId !== 'string' || !serviceId) {
      fail('invalid_service_id', 'A service id is required');
    }
    const inventory = list({ fence, launchEvidence, includeRemoved: true });
    return inventory.records.find(record => record.service === serviceId) ?? null;
  }

  function actionsFor(record) {
    assertRecord(record);
    return servicePaths({ record, controller, paths: boundPaths });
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
