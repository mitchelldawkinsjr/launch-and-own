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
  'beginActivation', 'reviewJob', 'authorizeJob', 'runJob', 'verifyJob'
]);

const DECIDED_BY = /^[A-Za-z0-9][A-Za-z0-9 .:@_-]{0,79}$/;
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
 * @param {object} [options.ownerDecisions] trusted record/get log for owner decisions
 * @param {() => number} [options.now]
 */
export function createExtensionAdapter({
  registry, entry, manager, consentFor, manifestFor, uninstallManifestFor,
  ownerDecisions = createOwnerDecisionLog(),
  now = () => Math.floor(Date.now() / 1000)
} = {}) {
  const activeRegistry = requireRegistry(registry);
  const activeEntry = requireEntry(activeRegistry, entry);
  const activeManager = requireManager(manager);
  const decisionLog = requireDecisionLog(ownerDecisions);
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

  // The owner decision is a separate, recorded artifact. It is bound to the
  // review digest, the exact approval envelope and the manifest, so a decision
  // for a different review can never authorize this job.
  function recordOwnerDecision({ jobId, manifest, review, decision = 'approved', decidedBy } = {}) {
    const normalized = assertManifestScope(manifest);
    if (!isPlainObject(review) || !isPlainObject(review.bundle) ||
        !isPlainObject(review.approvalRequest)) {
      refuse('review_required', 'A review from review() is required before an owner decision');
    }
    if (!['approved', 'rejected'].includes(decision)) {
      refuse('invalid_owner_decision', 'An owner decision is approved or rejected');
    }
    if (typeof decidedBy !== 'string' || !DECIDED_BY.test(decidedBy)) {
      refuse('invalid_owner_decision', 'The owner decision needs a valid decidedBy value');
    }
    if (!isPlainObject(review.checkpoint) || review.checkpoint.jobId !== jobId) {
      refuse('review_mismatch', 'The review belongs to a different lifecycle job');
    }
    const approval = requireApproval(review.approvalRequest);
    const bundle = review.bundle;
    if (bundle.manifestDigest !== manifestDigest(normalized)) {
      refuse('review_mismatch', 'The review covers a different manifest');
    }
    if (bundle.approvalId !== approval.approvalId ||
        bundle.approvalDigest !== approval.approvalDigest ||
        bundle.reviewDigest !== review.reviewDigest) {
      refuse('review_mismatch', 'The review and approval envelope are not the same decision');
    }
    const at = now();
    if (!Number.isSafeInteger(approval.expiresAt) || at >= approval.expiresAt) {
      refuse('owner_decision_expired', 'The reviewed approval has expired');
    }
    const payload = {
      v: OWNER_DECISION_VERSION,
      kind: OWNER_DECISION_KIND,
      decision,
      entry: activeEntry.id,
      service: activeEntry.service,
      jobId,
      manifestDigest: bundle.manifestDigest,
      reviewDigest: bundle.reviewDigest,
      approvalId: approval.approvalId,
      approvalDigest: approval.approvalDigest,
      expiresAt: approval.expiresAt,
      decidedBy,
      decidedAt: at
    };
    const record = deepFreeze({ ...payload, decisionId: digestOf(payload) });
    return decisionLog.record(record);
  }

  function requireOwnerDecision(decisionId, { jobId, manifest, approval }) {
    if (typeof decisionId !== 'string' || decisionId.length === 0) {
      refuse('owner_decision_required',
        'Record the owner decision for this review before authorizing');
    }
    const decision = decisionLog.get(decisionId);
    if (!decision) {
      refuse('untrusted_owner_decision',
        'No recorded owner decision covers this authorization');
    }
    if (decision.decision !== 'approved') {
      refuse('owner_decision_rejected', 'The owner rejected this review');
    }
    if (decision.entry !== activeEntry.id || decision.service !== activeEntry.service ||
        decision.jobId !== jobId) {
      refuse('owner_decision_mismatch', 'The owner decision belongs to another job or adapter');
    }
    if (decision.manifestDigest !== manifestDigest(manifest)) {
      refuse('owner_decision_mismatch', 'The owner decision covers a different manifest');
    }
    const envelope = requireApproval(approval);
    if (decision.approvalId !== envelope.approvalId ||
        decision.approvalDigest !== envelope.approvalDigest) {
      refuse('owner_decision_mismatch',
        'The owner decision does not cover this approval envelope');
    }
    if (now() >= decision.expiresAt) {
      refuse('owner_decision_expired', 'The recorded owner decision has expired');
    }
    return decision;
  }

  async function begin({ jobId, clickKey, site, snapshot, checks = {} } = {}) {
    assertSiteProfile(site);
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
    const beginResult = requireBegin(await activeManager.beginActivation({
      jobId, manifest, snapshot: checkedSnapshot, clickKey
    }));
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
    const base = baseManifest === undefined ? null : normalizeBaseManifest(baseManifest, assertManifestScope);
    const records = consent ?? await consentFor({ manifest: normalized, site: null });
    const response = await activeManager.reviewJob({
      jobId, manifest: normalized, preflight, approvalId, consent: records,
      ...(base ? { baseManifest: base, ...(baseApproval ? { baseApproval } : {}) } : {}),
      ...(expected ? { expected } : {})
    });
    const result = responseOf(response);
    return deepFreeze({ ...result, reviewDigest: result.bundle?.reviewDigest ?? null });
  }

  async function authorize({
    jobId, manifest, preflight, approval, decisionId, consent, expected,
    baseManifest, baseApproval
  } = {}) {
    const normalized = assertManifestScope(manifest);
    const base = baseManifest === undefined ? null : normalizeBaseManifest(baseManifest, assertManifestScope);
    requireOwnerDecision(decisionId, { jobId, manifest: normalized, approval });
    const records = consent ?? await consentFor({ manifest: normalized, site: null });

    let exportRecord = null;
    if (normalized.kind === 'uninstall' && typeof activeManager.exportObligationFor === 'function') {
      const obligation = activeManager.exportObligationFor({
        manifest: normalized, ...(base ? { baseManifest: base } : {})
      });
      if (obligation?.destructive === true) {
        if (typeof activeManager.runExport !== 'function') {
          refuse('data_export_required', 'This uninstall destroys customer data and needs an export');
        }
        exportRecord = (await activeManager.runExport({
          manifest: normalized, ...(base ? { baseManifest: base } : {}),
          resourceKeys: obligation.resourceKeys
        })).record;
      }
    }

    const response = await activeManager.authorizeJob({
      jobId, manifest: normalized, preflight, approval, consent: records,
      ...(base ? { baseManifest: base, ...(baseApproval ? { baseApproval } : {}) } : {}),
      ...(expected ? { expected } : {})
    });
    const result = responseOf(response);
    return exportRecord === null ? result : deepFreeze({ ...result, exportRecord });
  }

  async function apply({
    jobId, manifest, preflight, approval, execution, expected,
    baseManifest, baseApproval
  } = {}) {
    const normalized = assertManifestScope(manifest);
    const base = baseManifest === undefined ? null : normalizeBaseManifest(baseManifest, assertManifestScope);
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
        artifactDigest: digestOf(normalized.artifact),
        approvalDigest: baseApproval.approvalDigest,
        revision: 'rev-1'
      }
    });
  }

  // An uninstall is staged exactly like a provision: begin -> review, then a
  // separate owner decision, then authorize -> apply. This is deliberately not
  // a one-call helper, so no SDK method can delete a resource automatically.
  async function beginUninstall({
    jobId, clickKey, site, baseManifest, baseApproval, snapshot, dispositions = {},
    checks = {}
  } = {}) {
    if (!isPlainObject(baseApproval) || typeof baseApproval.approvalDigest !== 'string') {
      refuse('base_approval_required', 'An uninstall needs the live run approval as its base');
    }
    const base = normalizeBaseManifest(baseManifest, assertManifestScope);
    if (site !== null && site !== undefined) {
      assertSiteProfile(site);
      assertSiteBinding({ site, manifest: base });
    }
    const manifest = (uninstallManifestFor ?? defaultUninstallManifest)({
      base, baseApproval, dispositions
    });
    if (manifest.kind !== 'uninstall') {
      refuse('invalid_uninstall_manifest', 'beginUninstall() needs an uninstall manifest');
    }
    assertManifestScope(manifest);
    const checkedSnapshot = assertSnapshotBinding({ snapshot, manifest });
    let assessment = null;
    if (site !== null && site !== undefined) {
      const rest = assessmentChecks({ checks, site, snapshot: checkedSnapshot, manifest });
      assessment = assess({ site, ...rest, capabilitySnapshot: checkedSnapshot });
      if (assessment.state === 'incompatible') {
        refuse('site_not_compatible', 'The site no longer matches this adapter',
          { state: assessment.state, reasons: assessment.reasons });
      }
    }
    const begun = requireBegin(await activeManager.beginActivation({
      jobId, manifest, snapshot: checkedSnapshot, clickKey
    }));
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
    ownerDecisions: decisionLog,
    assess,
    begin,
    review,
    recordOwnerDecision,
    authorize,
    apply,
    verify,
    beginUninstall,
    assertManifestScope
  });
}

export { CatalogError };
