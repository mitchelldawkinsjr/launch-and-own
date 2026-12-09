// WS10 extension SDK.
//
// An adapter built here is a *binding*, not a new pipeline. It owns no route,
// no provider client, no credential and no approval decision. Every phase is
// delegated to the injected WS5 lifecycle manager, which composes the WS4
// orchestration engine over the WS2 provisioning and WS3 security/cost
// contracts. The SDK adds only what an extension actually needs:
//
// - it refuses a site the registry says is not compatible;
// - it refuses a manifest that names a service or resource outside the
//   descriptor's reviewed scope;
// - it proves the registry entry is still aligned before the first phase;
// - it reports its availability honestly (`not_available` for every extension
//   except a fixture, which reports `fixture_only`).
//
// The adapter is created once at wiring time. The owner decision still arrives
// as a stored approval id; the SDK never fabricates one.

import {
  createServiceManifest,
  deepFreeze,
  digestOf,
  manifestDigest,
  validateManifest
} from '../../src/ws2-provisioning/index.mjs';
import {
  assertCompatible,
  assessCompatibility
} from './compatibility.mjs';
import { CatalogError, refuse } from './errors.mjs';
import { assertSiteProfile } from './sites.mjs';

export const ADAPTER_SDK_VERSION = 1;
export const ADAPTER_PHASES = Object.freeze(['begin', 'review', 'authorize', 'apply', 'verify']);

const PHASE_METHODS = Object.freeze([
  'beginActivation', 'reviewJob', 'authorizeJob', 'runJob', 'verifyJob'
]);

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
 * @param {object} options
 * @param {object} options.registry   registry built by createServiceRegistry()
 * @param {object} options.entry      an extension entry from that registry
 * @param {object} options.manager    the WS5 lifecycle manager
 * @param {(input: {manifest: object, site: object}) => Promise<object>} options.consentFor
 *   the trusted server consent builder; the SDK cannot invent consent
 * @param {(input: {site: object, kind: string}) => object} options.manifestFor
 *   reviewed manifest builder for the bound WS2 service
 * @param {(input: {base: object, baseApproval: object, dispositions?: object}) => object} [options.uninstallManifestFor]
 * @param {() => number} [options.now]
 */
export function createExtensionAdapter({
  registry, entry, manager, consentFor, manifestFor, uninstallManifestFor,
  now = () => Math.floor(Date.now() / 1000)
} = {}) {
  const activeRegistry = requireRegistry(registry);
  const activeEntry = requireEntry(activeRegistry, entry);
  const activeManager = requireManager(manager);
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

  async function begin({ jobId, clickKey, site, snapshot, checks = {} } = {}) {
    const assessment = assess({ site, ...checks });
    if (!assessment.canAttempt) {
      refuse('site_not_compatible',
        'The registry says this service cannot be added to the site yet',
        { state: assessment.state, reasons: assessment.reasons });
    }
    const manifest = assertManifestScope(manifestFor({ site, kind: 'provision' }));
    if (manifest.kind !== 'provision') {
      refuse('extension_manifest_invalid', 'begin() needs a provision manifest');
    }
    const beginResult = requireBegin(await activeManager.beginActivation({
      jobId, manifest, snapshot, clickKey
    }));
    return deepFreeze({
      status: beginResult.status,
      assessment,
      manifest,
      manifestDigest: manifestDigest(manifest),
      checkpoint: beginResult.checkpoint,
      report: beginResult.report,
      availability: 'not_available'
    });
  }

  async function review({ jobId, manifest, preflight, approvalId, consent, expected } = {}) {
    const normalized = assertManifestScope(manifest);
    const records = consent ?? await consentFor({ manifest: normalized, site: null });
    const response = await activeManager.reviewJob({
      jobId, manifest: normalized, preflight, approvalId, consent: records,
      ...(expected ? { expected } : {})
    });
    return responseOf(response);
  }

  async function authorize({
    jobId, manifest, preflight, approval, consent, expected
  } = {}) {
    const normalized = assertManifestScope(manifest);
    const response = await activeManager.authorizeJob({
      jobId, manifest: normalized, preflight, approval, consent,
      ...(expected ? { expected } : {})
    });
    return responseOf(response);
  }

  async function apply({ jobId, manifest, preflight, approval, execution, expected } = {}) {
    const normalized = assertManifestScope(manifest);
    const response = await activeManager.runJob({
      jobId, manifest: normalized, preflight, approval, execution,
      ...(expected ? { expected } : {})
    });
    return responseOf(response);
  }

  async function verify({ jobId, manifest, preflight, approval, execution, expected } = {}) {
    const normalized = assertManifestScope(manifest);
    const response = await activeManager.verifyJob({
      jobId, manifest: normalized, preflight, approval, execution,
      ...(expected ? { expected } : {})
    });
    return responseOf(response);
  }

  /**
   * Run the five shared phases with an owner approval that already exists.
   * This is a convenience for tests and demonstrations; in production the
   * browser stops after `review` until the owner decides, and the server
   * stores that decision before `authorize` runs.
   */
  async function journey({
    jobId, clickKey, site, snapshot, approvalId, consent, expected, checks = {}
  } = {}) {
    const started = await begin({ jobId, clickKey, site, snapshot, checks });
    if (started.status === 'existing') {
      refuse('journey_already_started',
        'This Add click already has a job; continue it from its checkpoint instead of starting a journey',
        { checkpoint: started.checkpoint });
    }
    const records = consent ?? await consentFor({ manifest: started.manifest, site });
    const reviewed = await review({
      jobId, manifest: started.manifest, preflight: started.report,
      approvalId, consent: records, expected
    });
    const approved = await authorize({
      jobId, manifest: started.manifest, preflight: started.report,
      approval: reviewed.approvalRequest, consent: records, expected
    });
    const ran = await apply({
      jobId, manifest: started.manifest, preflight: started.report,
      approval: reviewed.approvalRequest, execution: approved.execution, expected
    });
    const verification = await verify({
      jobId, manifest: started.manifest, preflight: started.report,
      approval: reviewed.approvalRequest, execution: approved.execution, expected
    });
    return deepFreeze({
      v: ADAPTER_SDK_VERSION,
      status: verification.verified === true ? 'verified' : 'applied',
      jobId,
      service: activeEntry.service,
      entry: activeEntry.id,
      phase: verification.checkpoint?.phase ?? ran.checkpoint?.phase ?? null,
      verified: verification.verified === true,
      assessment: started.assessment,
      manifest: started.manifest,
      preflight: started.report,
      approval: reviewed.approvalRequest,
      execution: approved.execution,
      checkpoint: verification.checkpoint ?? ran.checkpoint,
      observations: verification.observations ?? Object.freeze([]),
      dispatched: ran.dispatched ?? Object.freeze([]),
      availability: 'not_available',
      fixtureOnly: started.assessment.fixtureOnly === true
    });
  }

  function defaultUninstallManifest({ base, baseApproval, dispositions = {} } = {}) {
    const normalized = validateManifest(base);
    if (normalized.kind !== 'provision') {
      refuse('invalid_uninstall_base', 'An uninstall builds on a provision manifest');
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

  async function uninstall({
    jobId, clickKey, site, baseManifest, baseApproval, snapshot, approvalId,
    consent, expected, dispositions = {}, checks = {}
  } = {}) {
    if (site !== null && site !== undefined) {
      const assessment = assess({ site, ...checks });
      if (assessment.state === 'incompatible') {
        refuse('site_not_compatible', 'The site no longer matches this adapter',
          { state: assessment.state, reasons: assessment.reasons });
      }
    }
    const base = validateManifest(baseManifest);
    assertManifestScope(base);
    const manifest = (uninstallManifestFor ?? defaultUninstallManifest)({
      base, baseApproval, dispositions
    });
    if (manifest.kind !== 'uninstall') {
      refuse('invalid_uninstall_manifest', 'uninstall() needs an uninstall manifest');
    }
    assertManifestScope(manifest);
    const begun = requireBegin(await activeManager.beginActivation({
      jobId, manifest, snapshot, clickKey
    }));
    const reviewResponse = await activeManager.reviewJob({
      jobId, manifest, baseManifest: base, baseApproval,
      preflight: begun.report, approvalId,
      consent: consent ?? await consentFor({ manifest, site })
    });
    const reviewed = responseOf(reviewResponse);
    const exportObligation = reviewResponse.exportObligation ?? reviewed.exportObligation ?? null;
    let exportRecord = null;
    if (exportObligation?.destructive === true) {
      if (typeof activeManager.runExport !== 'function') {
        refuse('data_export_required', 'This uninstall destroys customer data and needs an export');
      }
      exportRecord = (await activeManager.runExport({
        manifest, baseManifest: base,
        resourceKeys: exportObligation.resourceKeys
      })).record;
    }
    const approved = responseOf(await activeManager.authorizeJob({
      jobId, manifest, baseManifest: base, baseApproval,
      preflight: begun.report, approval: reviewed.approvalRequest,
      consent: consent ?? await consentFor({ manifest, site }), expected
    }));
    const ran = responseOf(await activeManager.runJob({
      jobId, manifest, baseManifest: base, baseApproval,
      preflight: begun.report, approval: reviewed.approvalRequest,
      execution: approved.execution, expected
    }));
    return deepFreeze({
      v: ADAPTER_SDK_VERSION,
      status: ran.checkpoint.phase,
      jobId,
      service: manifest.service,
      entry: activeEntry.id,
      manifest,
      exportRecord,
      exportObligation,
      checkpoint: ran.checkpoint,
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
    authorize,
    apply,
    verify,
    journey,
    uninstall,
    assertManifestScope
  });
}

export { CatalogError };
