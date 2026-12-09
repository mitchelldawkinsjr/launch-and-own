// WS10 extension SDK.
//
// An adapter built here is a *binding*, not a new pipeline. It owns no route,
// no provider client, no credential and no approval decision. Every phase is
// delegated to the injected WS5 lifecycle manager, which composes the WS4
// orchestration engine over the WS2 provisioning and WS3 security/cost
// contracts. The SDK adds only what an extension actually needs:
//
// - it refuses a site the registry says is not compatible;
// - it proves the selected site is the tenant/site the manifest names and that
//   the capability snapshot belongs to that same fence before any job exists;
// - it refuses a manifest that names a service or resource outside the
//   descriptor's reviewed scope;
// - it proves the registry entry is still aligned before the first phase;
// - it **stops at review**. Authorization needs a separate owner decision that
//   was recorded against the exact review digest; this module never turns the
//   approval request it just built into a decision by itself.
//
// The adapter is created once at wiring time. In production the owner decision
// arrives from the trusted server after the owner clicks approve; in an
// offline rehearsal the fixture harness may record that decision explicitly.
// The SDK never fabricates one.

import {
  createServiceManifest,
  deepFreeze,
  digestOf,
  getService,
  isDigest,
  manifestDigest,
  sameFence,
  validateCapabilitySnapshot,
  validateManifest
} from '../../src/ws2-provisioning/index.mjs';
import { assessCompatibility } from './compatibility.mjs';
import { CatalogError, refuse } from './errors.mjs';
import { assertSiteProfile } from './sites.mjs';

export const ADAPTER_SDK_VERSION = 1;
export const ADAPTER_PHASES = Object.freeze(['begin', 'review', 'decide', 'authorize', 'apply', 'verify']);
export const OWNER_DECISION_VERSION = 1;
export const OWNER_DECISION_KIND = 'launch-and-own-owner-decision';

const PHASE_METHODS = Object.freeze([
  'beginActivation', 'reviewJob', 'authorizeJob', 'runJob', 'verifyJob', 'stateOf'
]);

const REPOSITORY = /^esp-([a-z0-9]+(?:-[a-z0-9]+)*)$/;

const isPlainObject = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

function requireRegistry(registry) {
  if (!registry || typeof registry.get !== 'function' || typeof registry.assertAligned !== 'function') {
    refuse('registry_required', 'A service registry with assertAligned() is required');
  }
  return registry;
}

function requireManager(manager) {
  if (!manager || typeof manager !== 'object' ||
      PHASE_METHODS.some(method => typeof manager[method] !== 'function')) {
    refuse('lifecycle_manager_required',
      'The shared WS5 lifecycle manager is required; an extension cannot dispatch a provider write itself');
  }
  return manager;
}

function requireEntry(registry, entry) {
  if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string') {
    refuse('extension_entry_required', 'A registry entry is required');
  }
  const registered = registry.get(entry.id);
  if (registered.digest !== entry.digest) {
    refuse('extension_entry_drift',
      'The supplied entry does not match the registry; rebuild it from registry.get()');
  }
  if (registered.kind !== 'extension') {
    refuse('extension_entry_required',
      'The SDK registers extension adapters; platform services use the wiring adapter');
  }
  return registered;
}

function responseOf(response) {
  if (!isPlainObject(response)) {
    refuse('invalid_lifecycle_response', 'The lifecycle manager returned an unexpected value');
  }
  if (response.status === 'duplicate') {
    refuse('journey_phase_unavailable',
      'The shared lifecycle already passed this phase for the job',
      { phase: response.code, checkpoint: response.checkpoint });
  }
  if (response.status !== 'applied') {
    refuse('lifecycle_phase_refused',
      'The shared lifecycle refused the phase', { status: response.status });
  }
  return response.result;
}

/**
 * The trusted, process-local record of owner decisions. The wiring stream can
 * supply its own durable implementation with the same `record`/`get` shape;
 * the default keeps decisions only for the life of the adapter instance.
 */
export function createOwnerDecisionLog() {
  const records = new Map();
  return deepFreeze({
    v: OWNER_DECISION_VERSION,
    kind: 'launch-and-own-owner-decision-log',
    record(record) {
      if (!isPlainObject(record) || typeof record.decisionId !== 'string') {
        refuse('invalid_owner_decision', 'An owner decision needs its recorded id');
      }
      const existing = records.get(record.decisionId);
      if (existing) return existing;
      records.set(record.decisionId, record);
      return record;
    },
    get(decisionId) {
      return typeof decisionId === 'string' ? records.get(decisionId) ?? null : null;
    }
  });
}

function requireDecisionLog(log) {
  if (!log || typeof log.record !== 'function' || typeof log.get !== 'function') {
    refuse('owner_decision_log_required',
      'The SDK needs a trusted owner-decision log to record and read the owner decision');
  }
  return log;
}

function normalizeBaseManifest(baseManifest, assertScope) {
  const base = validateManifest(baseManifest);
  if (base.kind !== 'provision') {
    refuse('invalid_uninstall_base', 'An uninstall builds on a provision manifest');
  }
  assertScope(base);
  return base;
}

/**
 * @param {object} options
 * @param {object} options.registry   registry built by createServiceRegistry()
 * @param {object} options.entry      an extension entry from that registry
 * @param {object} options.manager    the WS5 lifecycle manager
 * @param {(input: {manifest: object, site: object}) => Promise<object>} options.consentFor
 *   the trusted server consent builder; the SDK cannot invent consent
 * @param {(input: {site: object, kind: string}) => object} options.manifestFor
 *   reviewed manifest builder for the bound WS2 service
 * @param {(input: {base: object, baseApproval: object, dispositions?: object}) => object} [options.uninstallManifestFor]
 * @param {Function} options.readSite reads the owner-scoped site profile from server discovery
 * @param {Function} options.authenticateOwner resolves an authenticated server session
 * @param {object} [options.ownerDecisions] trusted record/get log for owner decisions
 * @param {() => number} [options.now]
 */
export function createExtensionAdapter({
  registry, entry, manager, consentFor, manifestFor, uninstallManifestFor, readSite, authenticateOwner,
  ownerDecisions = createOwnerDecisionLog(),
  now = () => Math.floor(Date.now() / 1000)
} = {}) {
  const activeRegistry = requireRegistry(registry);
  const activeEntry = requireEntry(activeRegistry, entry);
  const activeManager = requireManager(manager);
  const decisionLog = requireDecisionLog(ownerDecisions);
  const jobs = new Map();
  if (typeof consentFor !== 'function') {
    refuse('consent_builder_required', 'The SDK needs the server-side consent builder');
  }
  if (typeof manifestFor !== 'function') {
    refuse('manifest_builder_required', 'The SDK needs a reviewed manifest builder for the service');
  }
  if (typeof now !== 'function') refuse('invalid_adapter_clock', 'The clock must be a function');
  activeRegistry.assertAligned();

  function assertManifestScope(manifest) {
    let normalized;
    try {
      normalized = validateManifest(manifest);
    } catch (error) {
      refuse('extension_manifest_invalid',
        'The reviewed manifest is not valid for the bound service',
        { code: error?.code ?? null, message: error?.message ?? null });
    }
    if (normalized.service !== activeEntry.service) {
      refuse('adapter_service_mismatch',
        'This adapter is bound to ' + activeEntry.service + ', not ' + normalized.service);
    }
    const outside = normalized.resources
      .map(entry => entry.key)
      .filter(key => !activeEntry.resourceKeys.includes(key));
    if (outside.length > 0) {
      refuse('adapter_resource_scope_violation',
        'The manifest names resources outside this adapter descriptor: ' + outside.join(', '),
        { allowed: activeEntry.resourceKeys, outside });
    }
    return normalized;
  }

  // The selected discovery profile and the WS2 manifest must describe the same
  // trusted tenant and site. Without this, a caller could review one site and
  // provision against another site's fence.
  function assertSiteBinding({ site, manifest }) {
    assertSiteProfile(site);
    const fence = manifest.fence;
    if (site.siteId !== fence.site.id) {
      refuse('site_manifest_mismatch',
        'The selected site is not the site this manifest names',
        { siteId: site.siteId, manifestSiteId: fence.site.id });
    }
    if (site.owner.githubUserId !== fence.owner.id) {
      refuse('site_owner_mismatch',
        'The selected site belongs to a different GitHub owner than the manifest',
        { siteOwnerId: site.owner.githubUserId, manifestOwnerId: fence.owner.id });
    }
    if (site.owner.githubLogin !== null &&
        site.owner.githubLogin.toLowerCase() !== fence.owner.login.toLowerCase()) {
      refuse('site_owner_mismatch',
        'The selected site login differs from the manifest owner');
    }
    if (site.owner.cloudflareAccountId !== fence.account.accountId) {
      refuse('site_account_mismatch',
        'The selected site belongs to a different Cloudflare account than the manifest');
    }
    if (site.repository !== null) {
      const match = REPOSITORY.exec(site.repository.name);
      if (!match || match[1] !== fence.site.slug) {
        refuse('site_manifest_mismatch',
          'The selected site repository does not match the manifest site slug');
      }
    }
  }

  async function trustedSite(site) {
    assertSiteProfile(site);
    if (typeof readSite !== 'function') {
      refuse('site_reader_required', 'The server must load the selected site');
    }
    const verified = await readSite(site.siteId);
    if (!verified || assertSiteProfile(verified).digest !== site.digest) {
      refuse('site_evidence_changed', 'The selected site differs from the current server record');
    }
    return verified;
  }

  function assertTargets(site, manifest, { checkEdits = true } = {}) {
    const service = getService(manifest.service);
    for (const resource of manifest.resources) {
      const { params } = resource;
      const operation = service.resources.find(item => item.key === resource.key).operations.apply;
      const hostnames = params.domains ?? (params.hostname ? [params.hostname] : []);
      if (hostnames.some(hostname => !site.hostnames.includes(hostname))) {
        refuse('site_target_mismatch', 'The manifest names a hostname outside the selected site');
      }
      if (checkEdits && operation === 'github.files.commit' &&
          (!site.repository || !site.facts.commitVerified ||
           params.branch !== site.productionBranch || params.expectedHeadOid !== site.pins.baseCommitSha)) {
        refuse('site_target_mismatch', 'The manifest must edit the selected verified repository revision');
      }
      if (checkEdits && operation === 'cloudflare.pages.project.create' &&
          params.productionBranch !== site.productionBranch) {
        refuse('site_target_mismatch', 'The Pages branch differs from the selected site');
      }
    }
  }

  function assertUninstallBase(manifest, base, approval) {
    if (manifest.kind !== 'uninstall') return;
    if (!base || !approval || !sameFence(base.fence, manifest.fence) ||
        manifest.base.manifestDigest !== manifestDigest(base) ||
        manifest.base.artifactDigest !== (base.artifact.digest ?? digestOf(base.artifact)) ||
        manifest.base.approvalDigest !== approval.approvalDigest ||
        approval.decision !== base.kind ||
        approval.manifestDigest !== manifest.base.manifestDigest ||
        !approval.fence || !sameFence(base.fence, approval.fence)) {
      refuse('uninstall_base_mismatch', 'The uninstall must use the reviewed base manifest and approval for this site');
    }
    const { approvalDigest, ...payload } = approval;
    if (digestOf(payload) !== approvalDigest) {
      refuse('uninstall_base_mismatch', 'The base approval envelope does not match its digest');
    }
  }

  function rememberBegin(checkpoint, manifest, site) {
    const existing = jobs.get(checkpoint.jobId);
    const digest = manifestDigest(manifest);
    if (checkpoint.manifestDigest !== digest || (existing && existing.digest !== digest)) {
      refuse('job_manifest_mismatch', 'The lifecycle job belongs to another manifest');
    }
    if (!existing) jobs.set(checkpoint.jobId, { digest, site, review: null, decisionId: null });
  }

  function jobFor(jobId, manifest) {
    const job = jobs.get(jobId);
    if (job?.digest !== manifestDigest(manifest)) {
      refuse('job_manifest_mismatch', 'Start the lifecycle job for the selected site before continuing');
    }
    return job;
  }

  // Capability evidence is provider evidence for one exact fence. It must be
  // well-formed and belong to the manifest's fence before the lifecycle sees it.
  function assertSnapshotBinding({ snapshot, manifest }) {
    let normalized;
    try {
      normalized = validateCapabilitySnapshot(snapshot, manifest.fence);
    } catch (error) {
      refuse(error?.code ?? 'invalid_capability_snapshot',
        error?.message ?? 'The capability snapshot is invalid',
        error?.details ?? null);
    }
    if (!sameFence(normalized.fence, manifest.fence)) {
      refuse('snapshot_fence_mismatch',
        'The capability snapshot belongs to a different tenant than the manifest');
    }
    return normalized;
  }

  // `checks` may carry assessment inputs, but never a second site or a second
  // snapshot. The site the manifest was built for and the snapshot WS5 will
  // receive are the only ones this assessment may use.
  function assessmentChecks({ checks, site, snapshot, manifest }) {
    if (checks === undefined || checks === null) return {};
    if (!isPlainObject(checks)) {
      refuse('assessment_checks_invalid', 'Assessment checks must be an object');
    }
    const { site: suppliedSite, capabilitySnapshot: suppliedSnapshot, ...rest } = checks;
    if (suppliedSite !== undefined) {
      assertSiteProfile(suppliedSite);
      if (suppliedSite.digest !== site.digest) {
        refuse('assessment_site_conflict',
          'The assessment site differs from the site the manifest was built for');
      }
    }
    if (suppliedSnapshot !== undefined) {
      const normalized = assertSnapshotBinding({ snapshot: suppliedSnapshot, manifest });
      if (digestOf(normalized) !== digestOf(snapshot)) {
        refuse('assessment_snapshot_conflict',
          'The assessment snapshot differs from the snapshot the lifecycle will receive');
      }
    }
    return rest;
  }

  function assess(input = {}) {
    const site = input.site;
    assertSiteProfile(site);
    const checked = assessCompatibility({
      registry: activeRegistry,
      serviceId: activeEntry.id,
      site,
      readyServices: input.readyServices ?? [],
      grants: input.grants ?? null,
      capabilitySnapshot: input.capabilitySnapshot ?? null,
      acknowledgedManualSteps: input.acknowledgedManualSteps ?? [],
      costReviewed: input.costReviewed ?? false,
      now: now()
    });
    return checked;
  }

  function requireBegin(response) {
    if (!isPlainObject(response) || !['created', 'existing'].includes(response.status)) {
      refuse('invalid_lifecycle_response', 'The lifecycle manager did not create or reuse the job');
    }
    if (response.status === 'existing' && response.code === 'capability_changed') {
      refuse('capability_changed',
        'The provider evidence changed; re-read it before continuing this job',
        { checkpoint: response.checkpoint });
    }
    return response;
  }

  function requireApproval(approval) {
    if (!isPlainObject(approval) || typeof approval.approvalId !== 'string' ||
        typeof approval.approvalDigest !== 'string') {
      refuse('approval_required',
        'Authorization needs the exact approval envelope the owner reviewed');
    }
    return approval;
  }

  async function ownerFor(authContext, manifest) {
    const principal = typeof authenticateOwner === 'function'
      ? await authenticateOwner(authContext)
      : null;
    if (!principal || principal.githubUserId !== manifest.fence.owner.id ||
        principal.cloudflareAccountId !== manifest.fence.account.accountId) {
      refuse('owner_authentication_required', 'An authenticated owner of the selected account must make this decision');
    }
    return principal.githubUserId;
  }

  async function currentReview(job, jobId) {
    const review = job.review;
    if (!review) refuse('review_required', 'The lifecycle manager must review this job first');
    const checkpoint = await activeManager.stateOf(jobId);
    const approval = review.approvalRequest;
    if (job.review !== review || !checkpoint || checkpoint.executionId !== null ||
        checkpoint.manifestDigest !== job.digest ||
        checkpoint.reviewApprovalId !== approval.approvalId ||
        checkpoint.reviewApprovalDigest !== approval.approvalDigest ||
        checkpoint.reviewExpiresAt !== approval.expiresAt ||
        digestOf(checkpoint.consentDigests) !== digestOf(review.checkpoint.consentDigests)) {
      refuse('review_mismatch', 'The recorded lifecycle review has changed');
    }
    if (now() >= Math.min(approval.expiresAt, checkpoint.expiresAt)) {
      refuse('owner_decision_expired', 'The reviewed approval has expired');
    }
    return review;
  }

  async function recordOwnerDecision({ jobId, manifest, reviewDigest, decision, authContext } = {}) {
    if (!['approved', 'rejected'].includes(decision)) {
      refuse('invalid_owner_decision', 'Choose approved or rejected explicitly');
    }
    const normalized = assertManifestScope(manifest);
    const job = jobFor(jobId, normalized);
    const decidedBy = await ownerFor(authContext, normalized);
    const review = await currentReview(job, jobId);
    if (!isDigest(reviewDigest) || review.reviewDigest !== reviewDigest) {
      refuse('review_mismatch', 'The decision must name the digest of the current server review');
    }
    const approval = review.approvalRequest;
    const payload = {
      v: OWNER_DECISION_VERSION,
      kind: OWNER_DECISION_KIND,
      decision,
      entry: activeEntry.id,
      service: activeEntry.service,
      jobId,
      manifestDigest: job.digest,
      reviewDigest,
      approvalId: approval.approvalId,
      approvalDigest: approval.approvalDigest,
      expiresAt: approval.expiresAt,
      decidedBy,
      decidedAt: now()
    };
    const record = deepFreeze({ ...payload, decisionId: digestOf(payload) });
    await decisionLog.record(record);
    if (job.review !== review) refuse('review_mismatch', 'The recorded lifecycle review has changed');
    job.decisionId = record.decisionId;
    return record;
  }

  async function requireOwnerDecision(decisionId, { jobId, manifest, approval, authContext }) {
    if (!isDigest(decisionId)) {
      refuse('owner_decision_required', 'Record the owner decision for this review before continuing');
    }
    const job = jobFor(jobId, manifest);
    const owner = await ownerFor(authContext, manifest);
    const decision = await decisionLog.get(decisionId);
    if (!decision || job.decisionId !== decisionId) {
      refuse('untrusted_owner_decision', 'No current owner decision covers this authorization');
    }
    const review = await currentReview(job, jobId);
    const { decisionId: storedId, ...payload } = decision;
    if (storedId !== decisionId || digestOf(payload) !== decisionId || job.decisionId !== decisionId || decision.decidedBy !== owner ||
        decision.reviewDigest !== review.reviewDigest || decision.jobId !== jobId ||
        decision.manifestDigest !== job.digest || decision.entry !== activeEntry.id ||
        decision.approvalDigest !== review.approvalRequest.approvalDigest ||
        digestOf(requireApproval(approval)) !== digestOf(review.approvalRequest)) {
      refuse('owner_decision_mismatch', 'The owner decision does not cover this exact review and approval');
    }
    if (decision.decision !== 'approved') {
      refuse('owner_decision_rejected', 'The owner rejected this review');
    }
    return { job, review };
  }

  async function begin({ jobId, clickKey, site: selectedSite, snapshot, checks = {} } = {}) {
    const site = await trustedSite(selectedSite);
    const manifest = assertManifestScope(manifestFor({ site, kind: 'provision' }));
    if (manifest.kind !== 'provision') {
      refuse('extension_manifest_invalid', 'begin() needs a provision manifest');
    }
    // The selected discovery profile, the manifest fence and the provider
    // snapshot must all describe the same tenant before a lifecycle job starts.
    assertSiteBinding({ site, manifest });
    const checkedSnapshot = assertSnapshotBinding({ snapshot, manifest });
    const rest = assessmentChecks({ checks, site, snapshot: checkedSnapshot, manifest });
    const assessment = assess({ site, ...rest, capabilitySnapshot: checkedSnapshot });
    if (!assessment.canAttempt) {
      refuse('site_not_compatible',
        'The registry says this service cannot be added to the site yet',
        { state: assessment.state, reasons: assessment.reasons });
    }
    assertTargets(site, manifest);
    const beginResult = requireBegin(await activeManager.beginActivation({
      jobId, manifest, snapshot: checkedSnapshot, clickKey
    }));
    rememberBegin(beginResult.checkpoint, manifest, site);
    return deepFreeze({
      status: beginResult.status,
      site,
      assessment,
      manifest,
      manifestDigest: manifestDigest(manifest),
      checkpoint: beginResult.checkpoint,
      report: beginResult.report,
      availability: 'not_available'
    });
  }

  async function review({ jobId, manifest, preflight, approvalId, consent, expected, baseManifest, baseApproval } = {}) {
    const normalized = assertManifestScope(manifest);
    const job = jobFor(jobId, normalized);
    const base = baseManifest === undefined ? null : normalizeBaseManifest(baseManifest, assertManifestScope);
    assertUninstallBase(normalized, base, baseApproval);
    const records = consent ?? await consentFor({ manifest: normalized, site: job.site });
    const response = await activeManager.reviewJob({
      jobId, manifest: normalized, preflight, approvalId, consent: records,
      ...(base ? { baseManifest: base, baseApproval } : {}),
      ...(expected ? { expected } : {})
    });
    const result = responseOf(response);
    const reviewDigest = result.bundle?.reviewDigest;
    const approval = requireApproval(result.approvalRequest);
    if (!isDigest(reviewDigest) || result.bundle.manifestDigest !== job.digest ||
        result.bundle.approvalDigest !== approval.approvalDigest ||
        result.bundle.approvalId !== approval.approvalId ||
        result.checkpoint?.jobId !== jobId) {
      refuse('invalid_lifecycle_response', 'The lifecycle review does not cover this job');
    }
    const reviewed = deepFreeze({
      ...result, reviewDigest, ...(response.exportObligation ? { exportObligation: response.exportObligation } : {})
    });
    job.review = reviewed;
    job.decisionId = null;
    return reviewed;
  }

  async function authorize({
    jobId, manifest, preflight, approval, decisionId, authContext, consent, expected,
    baseManifest, baseApproval
  } = {}) {
    const normalized = assertManifestScope(manifest);
    const base = baseManifest === undefined ? null : normalizeBaseManifest(baseManifest, assertManifestScope);
    assertUninstallBase(normalized, base, baseApproval);
    const { job, review } = await requireOwnerDecision(decisionId, {
      jobId, manifest: normalized, approval, authContext
    });
    const records = consent ?? await consentFor({ manifest: normalized, site: job.site });
    if (job.review !== review || job.decisionId !== decisionId) {
      refuse('review_mismatch', 'The recorded decision has changed');
    }
    const response = await activeManager.authorizeJob({
      jobId, manifest: normalized, preflight, approval, consent: records,
      ...(base ? { baseManifest: base, baseApproval } : {}),
      ...(expected ? { expected } : {})
    });
    return responseOf(response);
  }

  async function exportUninstallData({
    jobId, manifest, preflight, approval, decisionId, authContext, baseManifest, baseApproval
  } = {}) {
    const normalized = assertManifestScope(manifest);
    if (normalized.kind !== 'uninstall') {
      refuse('invalid_uninstall_manifest', 'Only an uninstall review can request this export');
    }
    const base = normalizeBaseManifest(baseManifest, assertManifestScope);
    assertUninstallBase(normalized, base, baseApproval);
    if (typeof activeManager.runReviewedExport !== 'function') {
      refuse('data_export_unavailable', 'The shared lifecycle cannot export this service');
    }
    const { job, review } = await requireOwnerDecision(decisionId, {
      jobId, manifest: normalized, approval, authContext
    });
    return activeManager.runReviewedExport({
      jobId, manifest: normalized, preflight, approval, baseManifest: base, baseApproval,
      reviewedCheckpoint: review.checkpoint,
      isCurrent: () => job.review === review && job.decisionId === decisionId
    });
  }

  async function apply({
    jobId, manifest, preflight, approval, execution, expected,
    baseManifest, baseApproval
  } = {}) {
    const normalized = assertManifestScope(manifest);
    const base = baseManifest === undefined ? null : normalizeBaseManifest(baseManifest, assertManifestScope);
    jobFor(jobId, normalized);
    assertUninstallBase(normalized, base, baseApproval);
    const response = await activeManager.runJob({
      jobId, manifest: normalized, preflight, approval, execution,
      ...(base ? { baseManifest: base, ...(baseApproval ? { baseApproval } : {}) } : {}),
      ...(expected ? { expected } : {})
    });
    return responseOf(response);
  }

  async function verify({
    jobId, manifest, preflight, approval, execution, expected,
    baseManifest, baseApproval
  } = {}) {
    const normalized = assertManifestScope(manifest);
    const base = baseManifest === undefined ? null : normalizeBaseManifest(baseManifest, assertManifestScope);
    jobFor(jobId, normalized);
    assertUninstallBase(normalized, base, baseApproval);
    const response = await activeManager.verifyJob({
      jobId, manifest: normalized, preflight, approval, execution,
      ...(base ? { baseManifest: base, ...(baseApproval ? { baseApproval } : {}) } : {}),
      ...(expected ? { expected } : {})
    });
    return responseOf(response);
  }

  function defaultUninstallManifest({ base, baseApproval, dispositions = {} } = {}) {
    const normalized = validateManifest(base);
    if (normalized.kind !== 'provision') {
      refuse('invalid_uninstall_base', 'An uninstall builds on a provision manifest');
    }
    if (!isPlainObject(baseApproval) || typeof baseApproval.approvalDigest !== 'string') {
      refuse('base_approval_required', 'An uninstall needs the live run approval as its base');
    }
    return createServiceManifest({
      service: normalized.service,
      kind: 'uninstall',
      fence: normalized.fence,
      resources: dispositions,
      facts: {
        ...normalized.facts,
        deleteData: false
      },
      base: {
        manifestDigest: manifestDigest(normalized),
        artifactDigest: normalized.artifact.digest ?? digestOf(normalized.artifact),
        approvalDigest: baseApproval.approvalDigest,
        revision: 'rev-1'
      }
    });
  }

  // An uninstall is staged exactly like a provision: begin -> review, then a
  // separate owner decision, then authorize -> apply. This is deliberately not
  // a one-call helper, so no SDK method can delete a resource automatically.
  async function beginUninstall({
    jobId, clickKey, site: selectedSite, baseManifest, baseApproval, snapshot, dispositions = {},
    checks = {}
  } = {}) {
    if (!isPlainObject(baseApproval) || typeof baseApproval.approvalDigest !== 'string') {
      refuse('base_approval_required', 'An uninstall needs the live run approval as its base');
    }
    const base = normalizeBaseManifest(baseManifest, assertManifestScope);
    const site = await trustedSite(selectedSite);
    assertSiteBinding({ site, manifest: base });
    assertTargets(site, base, { checkEdits: false });
    const manifest = assertManifestScope((uninstallManifestFor ?? defaultUninstallManifest)({
      base, baseApproval, dispositions
    }));
    if (manifest.kind !== 'uninstall') {
      refuse('invalid_uninstall_manifest', 'beginUninstall() needs an uninstall manifest');
    }
    assertUninstallBase(manifest, base, baseApproval);
    const checkedSnapshot = assertSnapshotBinding({ snapshot, manifest });
    const rest = assessmentChecks({ checks, site, snapshot: checkedSnapshot, manifest });
    const assessment = assess({ site, ...rest, capabilitySnapshot: checkedSnapshot });
    if (assessment.state === 'incompatible') {
      refuse('site_not_compatible', 'The site no longer matches this adapter',
        { state: assessment.state, reasons: assessment.reasons });
    }
    const begun = requireBegin(await activeManager.beginActivation({
      jobId, manifest, snapshot: checkedSnapshot, clickKey
    }));
    rememberBegin(begun.checkpoint, manifest, site);
    const exportObligation = typeof activeManager.exportObligationFor === 'function'
      ? activeManager.exportObligationFor({ manifest, baseManifest: base })
      : null;
    return deepFreeze({
      status: begun.status,
      site: site ?? null,
      baseManifest: base,
      manifest,
      assessment,
      exportObligation,
      checkpoint: begun.checkpoint,
      report: begun.report,
      availability: 'not_available'
    });
  }

  return deepFreeze({
    v: ADAPTER_SDK_VERSION,
    id: activeEntry.id,
    service: activeEntry.service,
    availability: activeEntry.availability,
    fixtureOnly: activeEntry.kind === 'extension' && activeEntry.availability === 'fixture_only',
    phases: ADAPTER_PHASES,
    assess,
    begin,
    review,
    recordOwnerDecision,
    authorize,
    apply,
    verify,
    beginUninstall,
    exportUninstallData,
    assertManifestScope
  });
}

export { CatalogError };
